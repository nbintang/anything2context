import { access } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dashboardAccess, startUiServer } from "@anything2context/server";
import { resolveContextHome } from "@anything2context/storage";
import type { CommandHandler } from "@/cli/shared/command-types";

export const runUi: CommandHandler = async (args, { io, version }) => {
  const accessMode = dashboardAccess();
  const option = args.port ?? "3210";
  const port = Number(option);
  if (!/^\d+$/.test(option) || port > 65535) {
    io.stderr("Port harus berupa bilangan bulat antara 0 dan 65535.\n");
    return 1;
  }
  const uiRoot = new URL("./ui/", import.meta.url);
  await access(new URL("index.html", uiRoot)).catch(() => {
    throw new Error(
      "Aset UI tidak tersedia. Jalankan pnpm build dari checkout repo atau instal ulang Anything2Context.",
    );
  });
  const actualPort = await startUiServer(
    resolveContextHome(args.home),
    fileURLToPath(uiRoot),
    port,
    accessMode,
    version,
  );
  io.stdout(
    `Anything2Context tersedia di ${accessMode.origin ?? `http://127.0.0.1:${actualPort}`}\n`,
  );
  return 0;
};
