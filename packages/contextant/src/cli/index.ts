#!/usr/bin/env node
import { startUiServer } from "@contextant/server";
import { access } from "node:fs/promises";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import manifest from "../../package.json" with { type: "json" };
import type { Io } from "./io.js";
import { runInit } from "./init.js";
import { runExport } from "./export.js";

const USAGE = `Usage: contextant <command> [options]

Commands:
  init      Buat .contextant/context.md dan daftarkan di .gitignore
  export    Kompilasi konteks ke AGENTS.md, CLAUDE.md, .cursor/rules/*.mdc
  ui        Jalankan editor konteks di browser lokal

Options:
  --dir <path>       Direktori root proyek (default: cwd)
  --port <number>    Port server ui (default: 3210)
  --targets <ids>    Adapter export, koma-separated: agents-md,claude-md,cursor
  --yes              Tulis tanpa konfirmasi (tetap menampilkan diff)
  --help             Tampilkan bantuan ini
  --version          Tampilkan versi
`;

function parseArgs(args: string[]): {
  command?: string;
  dir?: string;
  port?: string;
  targets?: string[];
  assumeYes: boolean;
  help: boolean;
  version: boolean;
} {
  const result = {
    command: undefined as string | undefined,
    dir: undefined as string | undefined,
    port: undefined as string | undefined,
    targets: undefined as string[] | undefined,
    assumeYes: false,
    help: false,
    version: false,
  };
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    if (arg === "--help" || arg === "-h") result.help = true;
    else if (arg === "--version" || arg === "-v") result.version = true;
    else if (arg === "--yes" || arg === "-y") result.assumeYes = true;
    else if (
      arg === "--dir" ||
      arg.startsWith("--dir=") ||
      arg === "--port" ||
      arg.startsWith("--port=") ||
      arg === "--targets" ||
      arg.startsWith("--targets=")
    ) {
      const equals = arg.indexOf("=");
      const option = equals === -1 ? arg : arg.slice(0, equals);
      const value = equals === -1 ? args[++i] : arg.slice(equals + 1);
      if (!value?.trim() || (equals === -1 && value.startsWith("-"))) {
        throw new Error(`Nilai diperlukan untuk ${option}`);
      }
      if (option === "--dir") result.dir = value;
      else if (option === "--port") result.port = value;
      else {
        result.targets = value
          .split(",")
          .map((id) => id.trim())
          .filter(Boolean);
        if (result.targets.length === 0) {
          throw new Error(`Nilai diperlukan untuk ${option}`);
        }
      }
    } else if (!arg.startsWith("-") && !result.command) {
      result.command = arg;
    } else {
      throw new Error(`Argumen tidak dikenal: ${arg}`);
    }
  }
  return result;
}

function createIo(rl: ReturnType<typeof createInterface>): Io {
  const lines = rl[Symbol.asyncIterator]();
  return {
    stdout: (text) => process.stdout.write(text),
    stderr: (text) => process.stderr.write(text),
    readLine: async () => {
      const next = await lines.next();
      return next.done ? "" : next.value;
    },
  };
}

async function main(argv: string[], io: Io): Promise<number> {
  let args;
  try {
    args = parseArgs(argv);
  } catch (error) {
    io.stderr(`${error instanceof Error ? error.message : String(error)}\n`);
    io.stderr(USAGE);
    return 1;
  }

  if (args.version) {
    io.stdout(`${manifest.version}\n`);
    return 0;
  }
  if (args.help || !args.command) {
    io.stdout(USAGE);
    return args.help ? 0 : 1;
  }
  if (args.port !== undefined && args.command !== "ui") {
    io.stderr("--port hanya berlaku untuk perintah ui.\n");
    return 1;
  }

  switch (args.command) {
    case "init":
      return runInit(io, { dir: args.dir, assumeYes: args.assumeYes });
    case "export":
      return runExport(io, {
        dir: args.dir,
        targets: args.targets,
        assumeYes: args.assumeYes,
      });
    case "ui": {
      const option = args.port ?? "3210";
      const port = Number(option);
      if (!/^\d+$/.test(option) || port > 65535) {
        io.stderr("Port harus berupa bilangan bulat antara 0 dan 65535.\n");
        return 1;
      }
      const uiRoot = new URL("./ui/", import.meta.url);
      await access(new URL("index.html", uiRoot)).catch(() => {
        throw new Error(
          "Aset UI tidak tersedia. Jalankan pnpm build dari checkout repo atau instal ulang Contextant.",
        );
      });
      const actualPort = await startUiServer(
        args.dir ?? process.cwd(),
        fileURLToPath(uiRoot),
        port,
      );
      io.stdout(`Contextant tersedia di http://127.0.0.1:${actualPort}\n`);
      return 0;
    }
    default:
      io.stderr(`Perintah tidak dikenal: ${args.command}\n`);
      io.stderr(USAGE);
      return 1;
  }
}

const rl = createInterface({ input: process.stdin, terminal: false });
const io = createIo(rl);
try {
  process.exitCode = await main(process.argv.slice(2), io);
} catch (error) {
  io.stderr(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
} finally {
  rl.close();
}
