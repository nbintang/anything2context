import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { createServer } from "@/server";

export async function runMcpStdio(home: string, version: string) {
  const { stdin, stdout } = process;
  let stop!: () => void;
  const stopped = new Promise<void>((resolve) => {
    stop = resolve;
  });
  const onError = () => stop();
  stdin.once("end", stop);
  stdin.once("close", stop);
  stdout.once("error", onError);
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  try {
    const handle = serveStdio(() => createServer(home, version), {
      onerror: () =>
        process.stderr.write(
          "Anything2Context MCP transport or protocol error.\n",
        ),
    });
    try {
      await stopped;
    } finally {
      await handle.close();
    }
  } finally {
    stdin.off("end", stop);
    stdin.off("close", stop);
    stdout.off("error", onError);
    process.off("SIGINT", stop);
    process.off("SIGTERM", stop);
  }
}
