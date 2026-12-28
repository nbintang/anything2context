import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, resolve } from "node:path";
import {
  cleanLegacyLayout,
  configuredContextHome,
  contextDirectory,
  discoverProject,
  legacyContextDirectory,
  migrate,
  migrateContextDirectory,
  migrateToml,
  projectContextHome,
  resolveContextHome,
} from "@anything2context/storage";
import type { CommandHandler } from "@/cli/shared/command-types";

export const runMigrate: CommandHandler = async (args, { io }) => {
  const home = resolveContextHome(args.home);
  const project = args.global
    ? undefined
    : await discoverProject(args.dir, home);
  const scope = args.global ? "global" : "project";
  if (args.dryRun && (args.apply || args.assumeYes))
    throw new Error("Choose preview or apply.");
  if (args.toml) {
    if (args.layout || args.cleanup || args.plan || args.assumeYes)
      throw new Error(
        "Use --toml with --global or --dir and a reviewed --apply token.",
      );
    if (!args.global && !project)
      throw new Error("Select a project to migrate configuration files.");
    const result = await migrateToml(
      project ? projectContextHome(project) : home,
      scope,
      args.apply,
    );
    io.stdout(JSON.stringify(result, null, 2) + "\n");
    return result.conflicts.length ? 1 : 0;
  }
  const configured = args.global ? configuredContextHome(args.home) : undefined;
  const standardName =
    configured &&
    [contextDirectory, legacyContextDirectory].includes(basename(configured));
  if (
    !(args.layout || args.cleanup || args.plan || args.assumeYes) &&
    (!configured || standardName)
  ) {
    const parent = args.global
      ? configured
        ? dirname(configured)
        : homedir()
      : (project ?? resolve(args.dir ?? process.cwd()));
    const result = await migrateContextDirectory(parent, scope, args.apply);
    io.stdout(JSON.stringify(result, null, 2) + "\n");
    return result.status === "conflict" ? 1 : 0;
  }
  if (!args.global && !project)
    throw new Error("Select a project to migrate Context files.");
  const root = project ? projectContextHome(project) : home;
  if (args.cleanup) {
    io.stdout(
      JSON.stringify(
        await cleanLegacyLayout(root, args.apply, scope),
        null,
        2,
      ) + "\n",
    );
    return 0;
  }
  const decisions = args.plan
    ? JSON.parse(await readFile(args.plan, "utf8"))
    : undefined;
  const preview = await migrate(root, false, undefined, scope, decisions);
  io.stdout(JSON.stringify(preview, null, 2) + "\n");
  const token = args.apply ?? (args.assumeYes ? preview.token : undefined);
  if (token)
    io.stdout(
      JSON.stringify(
        await migrate(root, true, token, scope, decisions),
        null,
        2,
      ) + "\n",
    );
  return 0;
};
