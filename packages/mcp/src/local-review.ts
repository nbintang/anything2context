import {
  restrictPrivateDirectory,
  safePath,
  type ProjectContextReview,
} from "@anything2context/storage";
import { projectContextLimits } from "@anything2context/core/project-context";
import { randomBytes } from "node:crypto";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import { createConnection, createServer, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { z } from "zod";

const timeoutMs = 5 * 60_000;
const locator = z.strictObject({
  schema_version: z.literal(1),
  endpoint: z.string().min(1).max(1024),
  token: z.string().regex(/^[a-f0-9]{64}$/),
});
const identifier = z.string().regex(/^[a-f0-9]{32}$/);

async function readLine(socket: Socket, maximum: number) {
  // Pause between frames so a sender cannot queue unbounded data while review is waiting.
  return new Promise<string>((resolve, reject) => {
    let text = "";
    const stop = () => {
      socket.pause();
      socket.off("data", data);
      socket.off("error", fail);
      socket.off("close", closed);
    };
    const fail = (error: Error) => {
      stop();
      reject(error);
    };
    const closed = () => fail(new Error("Review connection closed."));
    const data = (chunk: string) => {
      text += chunk;
      if (
        Buffer.byteLength(text) > maximum ||
        (text.includes("\n") && !/^[^\n]*\n$/.test(text))
      )
        return fail(new Error("Invalid review message."));
      if (text.endsWith("\n")) {
        stop();
        resolve(text.slice(0, -1));
      }
    };
    socket.setEncoding("utf8");
    socket.on("data", data);
    socket.once("error", fail);
    socket.once("close", closed);
    socket.resume();
  });
}

const send = (socket: Socket, data: unknown) =>
  socket.write(JSON.stringify(data) + "\n");

async function locatorPath(home: string, id: string) {
  return safePath(
    home,
    join(home, "private", "context-reviews", identifier.parse(id) + ".json"),
  );
}

export async function serveLocalReview(
  home: string,
  review: ProjectContextReview,
  lifetime: AbortSignal,
) {
  const id = randomBytes(16).toString("hex");
  const token = randomBytes(32).toString("hex");
  const directory = await safePath(
    home,
    join(home, "private", "context-reviews"),
  );
  await mkdir(directory, { recursive: true, mode: 0o700 });
  await restrictPrivateDirectory(directory);
  const path = await locatorPath(home, id);
  // The shared secret in the private locator authenticates this one review on Windows named pipes too.
  const endpoint =
    process.platform === "win32"
      ? "\\\\.\\pipe\\a2c-review-" + id
      : join(await safePath(tmpdir()), "a2c-review-" + id + ".sock");
  const signal = AbortSignal.any([lifetime, AbortSignal.timeout(timeoutMs)]);
  const sockets = new Set<Socket>();
  let claimed = false;
  const server = createServer(async (socket) => {
    let owner = false;
    socket.on("error", () => undefined);
    sockets.add(socket);
    socket.once("close", () => sockets.delete(socket));
    socket.setTimeout(timeoutMs, () => socket.destroy());
    try {
      if (
        signal.aborted ||
        claimed ||
        JSON.parse(await readLine(socket, 128)) !== token
      ) {
        socket.destroy();
        return;
      }
      if (claimed) {
        socket.destroy();
        return;
      }
      claimed = true;
      owner = true;
      const answer = readLine(socket, 256);
      send(socket, { token, digest: review.digest, review: review.review });
      const decision = JSON.parse(await answer);
      if (decision !== review.digest) {
        socket.end(JSON.stringify({ status: "cancelled" }) + "\n");
        return;
      }
      const disconnected = new AbortController();
      socket.once("close", () => disconnected.abort());
      const result = await review.apply(
        review.digest,
        AbortSignal.any([signal, disconnected.signal]),
      );
      socket.end(JSON.stringify(result) + "\n");
    } catch {
      socket.end(
        JSON.stringify({
          status: "failed",
          message:
            "Review could not be applied. Start a fresh analysis and check for interrupted conversion.",
        }) + "\n",
      );
    } finally {
      if (owner) stop();
    }
  });
  server.maxConnections = 4;
  let stopped = false;
  function stop() {
    if (stopped) return;
    stopped = true;
    signal.removeEventListener("abort", stop);
    server.close();
    // End outstanding connections after any buffered result has been sent.
    for (const socket of sockets) socket.end();
    void unlink(path).catch(() => undefined);
  }
  server.listen(endpoint);
  await once(server, "listening");
  signal.addEventListener("abort", stop, { once: true });
  try {
    if (process.platform !== "win32") {
      const { chmod } = await import("node:fs/promises");
      await chmod(endpoint, 0o600);
    }
    signal.throwIfAborted();
    await writeFile(
      path,
      JSON.stringify({ schema_version: 1, endpoint, token }),
      { flag: "wx", mode: 0o600 },
    );
    signal.throwIfAborted();
    return { id, close: stop };
  } catch (error) {
    stop();
    throw error;
  }
}

export async function reviewWithTerminal(
  home: string,
  id: string,
  confirm: (diff: string) => Promise<boolean>,
) {
  const details = locator.parse(
    JSON.parse(await readFile(await locatorPath(home, id), "utf8")),
  );
  const socket = createConnection(details.endpoint);
  socket.on("error", () => undefined);
  socket.setTimeout(timeoutMs, () => socket.destroy());
  try {
    await once(socket, "connect");
    const preview = readLine(socket, projectContextLimits.reviewBytes * 3);
    send(socket, details.token);
    const result = z
      .strictObject({
        token: z.literal(details.token),
        digest: z.string().regex(/^[a-f0-9]{64}$/),
        review: z.string(),
      })
      .parse(JSON.parse(await preview));
    const approved = await confirm(result.review);
    if (socket.destroyed) throw new Error("Review expired.");
    const answer = readLine(socket, 32 * 1024);
    send(socket, approved ? result.digest : null);
    return z
      .object({ status: z.string(), message: z.string().optional() })
      .passthrough()
      .parse(JSON.parse(await answer));
  } finally {
    socket.destroy();
  }
}
