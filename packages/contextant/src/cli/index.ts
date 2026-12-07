#!/usr/bin/env node
import { createInterface } from "node:readline";
import manifest from "../../package.json" with { type: "json" };
import type { Io } from "./io.js";
import { runInit } from "./init.js";
import { runExport } from "./export.js";

const USAGE = `Usage: contextant <command> [options]

Commands:
  init      Buat .contextant/context.md dan daftarkan di .gitignore
  export    Kompilasi konteks ke AGENTS.md, CLAUDE.md, .cursor/rules/*.mdc

Options:
  --dir <path>       Direktori root proyek (default: cwd)
  --targets <ids>    Adapter export, koma-separated: agents-md,claude-md,cursor
  --yes              Tulis tanpa konfirmasi (tetap menampilkan diff)
  --help             Tampilkan bantuan ini
  --version          Tampilkan versi
`;

function parseArgs(args: string[]): {
  command?: string;
  dir?: string;
  targets?: string[];
  assumeYes: boolean;
  help: boolean;
  version: boolean;
} {
  const result = {
    command: undefined as string | undefined,
    dir: undefined as string | undefined,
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

  switch (args.command) {
    case "init":
      return runInit(io, { dir: args.dir, assumeYes: args.assumeYes });
    case "export":
      return runExport(io, {
        dir: args.dir,
        targets: args.targets,
        assumeYes: args.assumeYes,
      });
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
