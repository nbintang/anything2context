import { open, rm } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { restoreOptionsSchema, type RestoreOptions } from "@anything2context/core";
import {
  applyRestore,
  backupName,
  collectBackup,
  discoverProject,
  inspectBackup,
  maxBackupUploadBytes,
  previewRestore,
  projectRecords,
  recoverRestore,
  resolveContextHome,
  safePath,
} from "@anything2context/storage";
import type { Io } from "./io.js";

interface Options {
  command?: string;
  operands: string[];
  output?: string;
  home?: string;
  dir?: string;
  includePrivate?: boolean;
  includeDependencies?: boolean;
  allowPartial?: boolean;
  plan?: string;
  apply?: string;
  dryRun?: boolean;
  restoreMode?: RestoreOptions["mode"];
}

async function readBounded(name: string, limit: number) {
  const path = await safePath(resolve(name));
  const file = await open(path, "r");
  try {
    const stat = await file.stat();
    if (!stat.isFile() || stat.size > limit)
      throw new Error(
        "Input exceeds the supported size or is not an ordinary file.",
      );
    const bytes = Buffer.alloc(stat.size + 1);
    let offset = 0;
    while (offset < bytes.length) {
      const { bytesRead } = await file.read(
        bytes,
        offset,
        bytes.length - offset,
        offset,
      );
      if (!bytesRead) break;
      offset += bytesRead;
    }
    if (offset !== stat.size) throw new Error("Input changed while reading.");
    return bytes.subarray(0, offset);
  } finally {
    await file.close();
  }
}

export async function writeNewZip(path: string, zip: Uint8Array) {
  const output = resolve(path);
  if (!/\.zip$/i.test(output))
    throw new Error("Use a .zip extension for --output.");
  await safePath(dirname(output), output);
  const file = await open(output, "wx", 0o600).catch((error) => {
    if (error.code === "EEXIST")
      throw new Error("ZIP already exists. Choose a new path with --output.");
    throw error;
  });
  try {
    try {
      await file.writeFile(zip);
    } finally {
      await file.close();
    }
  } catch (error) {
    await rm(output, { force: true });
    throw error;
  }
  return output;
}

export async function runBackupCommand(io: Io, args: Options, version: string) {
  const home = resolveContextHome(args.home);
  const [first, second, extra] = args.operands;
  const print = (value: unknown) =>
    io.stdout(JSON.stringify(value, null, 2) + "\n");

  if (args.command === "backup") {
    if (first === "inspect" && second && !extra) {
      const { manifest, legacy } = inspectBackup(
        await readBounded(second, maxBackupUploadBytes),
      );
      print({ manifest, legacy });
      return 0;
    }
    if (
      (first !== "project" && first !== "full") ||
      extra ||
      (first === "full" && second)
    )
      throw new Error(
        "Use a2c backup project [id|name], backup full, or backup inspect <zip>.",
      );
    let project;
    if (first === "project") {
      const rows = await projectRecords(home);
      const current = second
        ? undefined
        : await discoverProject(args.dir, home);
      const matches = second
        ? rows.filter((row) => row.id === second || row.name === second)
        : rows.filter((row) => row.path === current);
      if (matches.length !== 1)
        throw new Error("Select one registered project by ID or unique name.");
      project = matches[0]!.id;
    }
    const result = await collectBackup(
      home,
      {
        type: first,
        project,
        includePrivate: args.includePrivate,
        includeDependencies: args.includeDependencies,
        allowPartial: args.allowPartial,
      },
      version,
    );
    print(result.manifest);
    if (!result.canDownload) {
      io.stderr(
        "Backup contains unavailable projects. Review the manifest. Use --allow-partial to proceed with a partial full backup.\n",
      );
      return 1;
    }
    if (args.dryRun) return 0;
    if (args.includePrivate)
      io.stderr("The ZIP can contain private files and is not encrypted.\n");
    const path = await writeNewZip(
      args.output ?? (project ? project + ".a2c.zip" : backupName),
      result.archive(),
    );
    io.stderr("Saved " + path + "\n");
    return 0;
  }

  if (first === "recover" && second && !extra && args.apply === second) {
    print(await recoverRestore(home, second));
    return 0;
  }
  if (!first || second || (args.apply && args.dryRun))
    throw new Error(
      "Use a2c restore <zip> --plan <json> [--apply <token>] or restore recover <id> --apply <id>.",
    );
  const zip = await readBounded(first, maxBackupUploadBytes);
  const { manifest } = inspectBackup(zip);
  let input: unknown = {};
  if (args.plan)
    input = JSON.parse(
      (await readBounded(args.plan, 256 * 1024)).toString("utf8"),
    );
  if (!input || typeof input !== "object" || Array.isArray(input))
    throw new Error("Restore plan options must be a JSON object.");
  const { mode, destinations, conflicts } = input as Partial<RestoreOptions>;
  const options = restoreOptionsSchema.parse({
    mode: args.restoreMode ?? mode ?? "merge",
    destinations:
      args.dir && manifest.projects.length === 1
        ? { ...destinations, [manifest.projects[0]!.id]: resolve(args.dir) }
        : (destinations ?? {}),
    conflicts,
  });
  if (args.apply) print(await applyRestore(home, zip, options, args.apply));
  else print(await previewRestore(home, zip, options));
  return 0;
}
