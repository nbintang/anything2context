import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { initialize, createDashboardAuthStore } from "@anything2context/storage";
import { afterEach, expect, it } from "vitest";
import { createApp } from "../src/index.js";

const origin = "http://127.0.0.1:3210";
let root: string;
afterEach(async () => {
  if (root) await rm(root, { recursive: true, force: true });
});

it("protects backup and restore APIs with dashboard auth and keeps the destination session", async () => {
  root = await mkdtemp(join(tmpdir(), "anything2context-backup-api-"));
  const home = join(root, "home");
  await mkdir(root, { recursive: true });
  await initialize(home, "global");
  const auth = createDashboardAuthStore(home);
  const password = "Fixture password for backup testing";
  const state = await auth.setPassword(await auth.read(), password);
  const app = createApp(home, root, undefined, "0.4.0-api");
  const json = (body: unknown, cookie = "") => ({
    method: "POST",
    body: JSON.stringify(body),
    headers: {
      "content-type": "application/json",
      origin,
      ...(cookie && { cookie }),
    },
  });
  const ask = (path: string, init: RequestInit) =>
    app.request(origin + path, init);
  expect((await ask("/api/backup", json({ type: "full" }))).status).toBe(401);
  expect((await ask("/api/restore", json({}))).status).toBe(401);
  expect(
    (await ask("/api/restore/inspect", { method: "POST", headers: { origin } }))
      .status,
  ).toBe(401);
  const login = await ask("/api/auth/login", json({ password }));
  expect(login.status).toBe(200);
  const cookie = login.headers.get("set-cookie")!.split(";")[0]!;
  const options = json({ type: "full", includeEnhancementHistory: true }, cookie);
  const preview = await ask("/api/backup", options);
  expect(preview.status).toBe(200);
  const approved = await preview.json();
  expect(approved.manifest.app_version).toBe("0.4.0-api");
  expect(JSON.stringify(approved)).not.toContain(state.password!.hash);
  const archive = await ask("/api/backup?download=1", {
    ...options,
    headers: { ...options.headers, "if-match": approved.token },
  });
  expect(archive.status).toBe(200);
  const zip = await archive.blob();
  expect(
    (
      await ask("/api/restore/inspect", {
        method: "POST",
        headers: { "content-type": "application/zip", origin, cookie },
        body: zip,
      })
    ).status,
  ).toBe(200);
  const body = new FormData();
  body.set("archive", zip, "anything2context.zip");
  body.set("options", JSON.stringify({ mode: "replace", destinations: {} }));
  const restore = await ask("/api/restore", {
    method: "POST",
    headers: { origin, cookie },
    body,
  });
  expect(restore.status).toBe(200);
  const plan = await restore.json();
  expect(
    (
      await ask("/api/restore", {
        method: "PUT",
        headers: { origin, cookie },
        body,
      })
    ).status,
  ).toBe(428);
  expect(
    (
      await ask("/api/restore", {
        method: "PUT",
        headers: { origin, cookie, "if-match": plan.token },
        body,
      })
    ).status,
  ).toBe(200);
  expect(
    JSON.parse(
      await readFile(
        join(home, "private", "dashboard-auth", "auth.json"),
        "utf8",
      ),
    ),
  ).toEqual(state);
});
