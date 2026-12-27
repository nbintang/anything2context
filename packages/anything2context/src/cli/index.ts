#!/usr/bin/env node
import { dashboardAccess, startUiServer } from "@anything2context/server";
import {
  resolveContextHome, configuredContextHome, projectContextHome, migrateContextDirectory, contextDirectory, legacyContextDirectory,
  setProjectProfile,
  loadWorkspace,
  registeredProjects,
  registerProject,
  findRegisteredProject,
  recordWorkspaceActivity,
  migrate, buildHandoff, discoverProject,
  scanProjectSkills, previewProjectSkills, applyProjectSkills,
  type ResourceMode,
  cleanLegacyLayout,
  distributeProjectSkills,
} from "@anything2context/storage";
import { contextProfiles, renderContextMarkdown } from "@anything2context/core";
import { validateWorkspace } from "@anything2context/storage";
import { basename, dirname, resolve } from "node:path";
import { homedir } from "node:os";
import { access, readFile } from "node:fs/promises";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import manifest from "../../package.json" with { type: "json" };
import type { Io } from "./io.js";
import { runInit } from "./init.js";
import { runExport } from "./export.js";
import { runBackupCommand } from "./backup.js";
import { runDashboardAuth } from "./auth.js";

const USAGE = `Usage: a2c <command> [options]

Anything2Context — Turn anything into context.

Commands:
  setup     Initialize global configuration
  init      Initialize project (.a2c/); --global aliases setup
  profile   List profiles or select one with profile use <name>
  status    Inspect scopes, settings, sources and diagnostics
  resolve   Show resolved project context
  lint      Validate context and report conflicts
  skills    List skills; scan | sources | use | merge | conflicts | skip | export
  projects  List registered projects; --dir registers a project
  migrate   Preview legacy storage migration; apply using the reviewed token
  export    Save project Markdown as a ZIP archive
  backup    Save or inspect a project or full backup ZIP
  restore   Review or apply a backup restore
  handoff   Print offline Markdown handoff (--objective and --summary accept approved text)
  auth      Dashboard password and session management (auth status for current settings)
  ui        Jalankan editor konteks di browser lokal

Options:
  --home <path>      Direktori sumber (default: ~/.a2c)
  --dir <path>       Project root
  --output <zip>     Destination for the export archive
  --global          Global scope only
  --project-only    Exclude shared settings and skills
  --context-only | --skills-only | --include-skills   Select ZIP resources
  --custom <path>    Add a project-relative skill source (repeatable)
  --plan <json>      Skill selection, choices, and renames from a JSON file
  --apply <token>    Apply the reviewed preview
  --destination <path> Copy selected skills to another project
  --cleanup          Preview moving preserved legacy directories to local Trash
  --consolidate      Copy the selected single source into .agents/skills/
  --include-private Explicitly include private context in export
  --include-dependencies Include pinned shared blocks in project backups
  --allow-partial   Allow a full backup with unavailable projects
  --dry-run         Preview a migration, backup or restore
  --layout          Migrate the older nested Context and skills layout
  --port <number>    Port server ui (default: 3210)
  --yes              Tulis tanpa konfirmasi (tetap menampilkan diff)
  --help             Tampilkan bantuan ini
  --version          Tampilkan versi
`;

function parseArgs(args: string[]): {
  command?: string;
  operands: string[];
  custom: string[];
  mode?: ResourceMode;
  apply?: string;
  plan?: string;
  destination?: string;
  cleanup: boolean;
  layout: boolean;
  consolidate: boolean;
  objective?:string;
  summary?:string;
  dir?: string;
  home?: string;
  port?: string;
  output?: string;
  profile?: string;
  useProfile?: string;
  assumeYes: boolean;
  help: boolean;
  version: boolean;
  includeDependencies?: boolean;
  allowPartial?: boolean;
  dryRun?: boolean;
  restoreMode?: "new" | "fresh" | "merge" | "replace";
  global: boolean;
  projectOnly: boolean;
  includePrivate: boolean;
} {
  const result = {
    operands: [] as string[],
    custom: [] as string[],
    mode: undefined as ResourceMode | undefined,
    apply: undefined as string | undefined,
    plan: undefined as string | undefined,
    destination: undefined as string | undefined,
    cleanup: false,
    layout: false,
    consolidate: false,
    objective:undefined as string|undefined,
    summary:undefined as string|undefined,
    command: undefined as string | undefined,
    profile: undefined as string | undefined,
    useProfile: undefined as string | undefined,
    dir: undefined as string | undefined,
    home: undefined as string | undefined,
    port: undefined as string | undefined,
    output: undefined as string | undefined,
    assumeYes: false,
    help: false,
    version: false,
    includeDependencies: false,
    allowPartial: false,
    dryRun: false,
    restoreMode: undefined as "new" | "fresh" | "merge" | "replace" | undefined,
    global: false,
    projectOnly: false,
    includePrivate: false,
  };
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    if(arg==="--objective" || arg==="--summary"){const value=args[++i];if(!value || value.startsWith("--"))throw new Error("Missing handoff text"); result[arg==="--objective"?"objective":"summary"]=value;}
    else if (arg === "--context-only" || arg === "--skills-only" || arg === "--include-skills") {
      if (result.mode) throw new Error("Choose one export mode.");
      result.mode = arg === "--context-only" ? "context" : arg === "--skills-only" ? "skills" : "both";
    } else if (arg === "--plan" || arg === "--custom" || arg === "--apply" || arg === "--destination") {
      const value = args[++i];
      if (!value || value.startsWith("--")) throw new Error("Value required for " + arg);
      if (arg === "--plan") result.plan = value;
      if (arg === "--apply") result.apply = value;
      if (arg === "--destination") result.destination = value;
      if (arg === "--custom") result.custom.push(value);
    } else if (arg === "--layout" && result.command === "migrate") result.layout = true;
    else if (arg === "--cleanup") result.cleanup = true;
    else if (arg === "--consolidate") result.consolidate = true;
    else if (arg === "use" && result.command === "profile" && !result.useProfile) {
      const value = args[++i];
      if (!value || value.startsWith("-")) throw new Error("Profile name required");
      result.useProfile = value;
    } else if (arg === "--profile") {
      const value = args[++i];
      if (!value || value.startsWith("-")) throw new Error("Profile name required");
      result.profile = value;
    } else if (arg === "--help" || arg === "-h") result.help = true;
    else if (arg === "--version" || arg === "-v") result.version = true;
    else if (arg === "--yes" || arg === "-y") result.assumeYes = true;
    else if (arg === "--global") result.global = true;
    else if (arg === "--project-only") result.projectOnly = true;
    else if (arg === "--include-private") result.includePrivate = true;
    else if (arg === "--include-dependencies" && result.command === "backup") result.includeDependencies = true;
    else if (arg === "--allow-partial" && result.command === "backup") result.allowPartial = true;
    else if (arg === "--dry-run" && ["backup", "restore", "migrate"].includes(result.command ?? "")) result.dryRun = true;
    else if (result.command === "restore" && ["--as-new-project", "--fresh", "--merge", "--replace"].includes(arg)) {
      if (result.restoreMode) throw new Error("Choose one restore mode.");
      result.restoreMode = arg === "--as-new-project" ? "new" : arg === "--fresh" ? "fresh" : arg === "--replace" ? "replace" : "merge";
    }
    else if (
      arg === "--home" ||
      arg.startsWith("--home=") ||
      arg === "--dir" ||
      arg.startsWith("--dir=") ||
      arg === "--port" ||
      arg.startsWith("--port=") ||
      arg === "--output" ||
      arg.startsWith("--output=")
    ) {
      const equals = arg.indexOf("=");
      const option = equals === -1 ? arg : arg.slice(0, equals);
      const value = equals === -1 ? args[++i] : arg.slice(equals + 1);
      if (!value?.trim() || (equals === -1 && value.startsWith("-"))) {
        throw new Error(`Nilai diperlukan untuk ${option}`);
      }
      if (option === "--dir") result.dir = value;
      else if (option === "--home") result.home = value;
      else if (option === "--port") result.port = value;
      else result.output = value;
    } else if (!arg.startsWith("-") && !result.command) {
      result.command = arg;
    } else if (!arg.startsWith("-") && ["skills", "auth", "backup", "restore"].includes(result.command ?? "")) {
      result.operands.push(arg);
    } else {
      if (result.command === "auth")
        throw new Error("Invalid auth option. Passwords are read from the terminal.");
      throw new Error(`Argumen tidak dikenal: ${arg}`);
    }
  }
  return result;
}

let rl: ReturnType<typeof createInterface> | undefined;
function createIo(): Io {
  let lines: ReturnType<ReturnType<typeof createInterface>[typeof Symbol.asyncIterator]> | undefined;
  return {
    stdout: (text) => process.stdout.write(text),
    stderr: (text) => process.stderr.write(text),
    readLine: async () => {
      rl ??= createInterface({ input: process.stdin, terminal: false });
      lines ??= rl[Symbol.asyncIterator]();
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
  if (args.output !== undefined && args.command !== "backup" && args.command !== "export" && !(args.command === "skills" && args.operands[0] === "export"))
    throw new Error("--output is only available for export.");
  if (args.port !== undefined && args.command !== "ui") {
    io.stderr("--port hanya berlaku untuk perintah ui.\n");
    return 1;
  }
  if (args.global && args.projectOnly)
    throw new Error("--global and --project-only are mutually exclusive");

  switch (args.command) {
    case "backup":
    case "restore":
      return runBackupCommand(io, args, manifest.version);
    case "auth": {
      if (args.operands.length > 1)
        throw new Error("Pass only an auth command. Passwords are read from the terminal.");
      const action = args.operands[0];
      const needsMode = action === "status" || action === "enable" || action === "disable";
      return runDashboardAuth(action, resolveContextHome(args.home), needsMode && Boolean(dashboardAccess().origin), io);
    }
    case "handoff": {
      const root=await discoverProject(args.dir,resolveContextHome(args.home));
      if(!root)throw new Error("Initialize a project before handoff.");
      io.stdout(await buildHandoff(root,args.objective,args.summary)); return 0;
    }
    case "profile": {
      if (args.useProfile) await setProjectProfile(args.dir, resolveContextHome(args.home), args.useProfile);
      const workspace = await loadWorkspace(args);
      io.stdout(JSON.stringify({ active: workspace.profile, profiles: contextProfiles }) + "\n");
      return 0;
    }
    case "setup":
      return runInit(io, { ...args, global: true });
    case "init":
      return runInit(io, args);
    case "projects": {
      const home = resolveContextHome(args.home);
      if (args.dir) await registerProject(home, args.dir);
      io.stdout(JSON.stringify(await registeredProjects(home), null, 2) + "\n");
      return 0;
    }
    case "migrate": {
      const home = resolveContextHome(args.home);
      const project = args.global ? undefined : await discoverProject(args.dir, home);
      const scope = args.global ? "global" : "project";
      if (args.dryRun && (args.apply || args.assumeYes)) throw new Error("Choose preview or apply.");
      const configured = args.global ? configuredContextHome(args.home) : undefined;
      const standardName = configured && [contextDirectory, legacyContextDirectory].includes(basename(configured));
      if (!(args.layout || args.cleanup || args.plan || args.assumeYes) && (!configured || standardName)) {
        const parent = args.global ? (configured ? dirname(configured) : homedir()) : project ?? resolve(args.dir ?? process.cwd());
        const result = await migrateContextDirectory(parent, scope, args.apply);
        io.stdout(JSON.stringify(result, null, 2) + "\n");
        return result.status === "conflict" ? 1 : 0;
      }
      if (!args.global && !project) throw new Error("Select a project to migrate Context files.");
      const root = project ? projectContextHome(project) : home;
      if (args.cleanup) {
        io.stdout(JSON.stringify(await cleanLegacyLayout(root, args.apply, scope), null, 2) + "\n");
        return 0;
      }
      const decisions = args.plan ? JSON.parse(await readFile(args.plan, "utf8")) : undefined;
      const preview = await migrate(root, false, undefined, scope, decisions);
      io.stdout(JSON.stringify(preview, null, 2) + "\n");
      const token = args.apply ?? (args.assumeYes ? preview.token : undefined);
      if (token) io.stdout(JSON.stringify(await migrate(root, true, token, scope, decisions), null, 2) + "\n");
      return 0;
    }
    case "status":
    case "resolve":
    case "lint":
    case "skills": {
      if (args.command === "skills" && args.operands.length) {
        const [action, ...sources] = args.operands;
        if (args.global) throw new Error("Select a project to manage project skills.");
        if (action === "export" && !args.destination) return runExport(io, { ...args, mode: "skills" });
        const home = resolveContextHome(args.home);
        const project = await discoverProject(args.dir, home);
        if (!project) throw new Error("Initialize a project before managing skills.");
        if (action === "export" && args.destination) {
          if (args.output) throw new Error("Choose a ZIP output or a destination project.");
          io.stdout(JSON.stringify(await distributeProjectSkills(project, args.destination, args.includePrivate, args.apply), null, 2) + "\n");
          return 0;
        }
        const scanned = await scanProjectSkills(project, args.custom);
        if (action === "scan" || action === "sources" || action === "conflicts") {
          const data = action === "sources" ? scanned.sources : action === "conflicts"
            ? scanned.skills.filter(item => item.status === "conflicting") : scanned;
          io.stdout(JSON.stringify(data, null, 2) + "\n");
          return 0;
        }
        if (action !== "use" && action !== "merge" && action !== "skip")
          throw new Error("Unknown skills action: " + action);
        const plan = args.plan ? JSON.parse(await readFile(args.plan, "utf8")) : {};
        const input = { consolidate: action === "merge" || args.consolidate,
          custom: [...(scanned.policy?.custom ?? []), ...args.custom],
          sources: sources.length ? sources : undefined, ...plan,
          mode: action === "use" ? "single" : action === "merge" ? "merge" : "skip" };
        const data = args.apply ? await applyProjectSkills(project, input, args.apply)
          : await previewProjectSkills(project, input);
        if (args.apply && data.copies.length) {
          const record = await findRegisteredProject(home, { path: project });
          if (record)
            await recordWorkspaceActivity(
              home,
              "skill-imported",
              record,
              data.copies.map((copy) => basename(copy.destination)),
            );
        }
        io.stdout(JSON.stringify(data, null, 2) + "\n");
        return 0;
      }
      const needsProject = !args.global && (args.command === "resolve" || args.command === "lint");
      const workspace = await loadWorkspace(args);
      if (needsProject && !workspace.project)
        throw new Error("Context now requires a project. Select a project with --dir.");
      if (args.command === "lint") {
        validateWorkspace(workspace);
        const project = workspace.project
          ? await findRegisteredProject(workspace.home, {
              path: workspace.project,
            })
          : undefined;
        if (project || !workspace.project)
          await recordWorkspaceActivity(
            workspace.home,
            "validation-completed",
            project,
          );
      }
      if (args.command === "resolve")
        io.stdout(
          renderContextMarkdown(workspace.resolution) +
            "\n" +
            JSON.stringify(
              {
                entries: workspace.resolution.entries.map(
                  ({ source, scope }) => ({ source, scope }),
                ),
                diagnostics: workspace.resolution.diagnostics,
                settings: workspace.resolution.settings,
              },
              null,
              2,
            ) +
            "\n",
        );
      else
        io.stdout(
          JSON.stringify(
            args.command === "skills" ? workspace.skills : workspace,
            null,
            2,
          ) + "\n",
        );
      return args.command === "lint" && workspace.resolution.diagnostics.length
        ? 1
        : 0;
    }
    case "export":
      if (args.global || args.projectOnly || args.profile || args.assumeYes)
        throw new Error("Export takes a project, an optional --output, and an optional --include-private flag.");
      return runExport(io, args);
    case "ui": {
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
        manifest.version,
      );
      io.stdout(`Anything2Context tersedia di ${accessMode.origin ?? `http://127.0.0.1:${actualPort}`}\n`);
      return 0;
    }
    default:
      io.stderr(`Perintah tidak dikenal: ${args.command}\n`);
      io.stderr(USAGE);
      return 1;
  }
}

const io = createIo();
try {
  process.exitCode = await main(process.argv.slice(2), io);
} catch (error) {
  io.stderr(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
} finally {
  rl?.close();
}
