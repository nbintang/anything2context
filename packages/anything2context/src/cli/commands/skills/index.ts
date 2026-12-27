import { readFile } from "node:fs/promises";
import { basename } from "node:path";
import {
  applyProjectSkills,
  discoverProject,
  distributeProjectSkills,
  findRegisteredProject,
  loadWorkspace,
  previewProjectSkills,
  recordWorkspaceActivity,
  resolveContextHome,
  scanProjectSkills,
} from "@anything2context/storage";
import { exportProjectZip } from "@/cli/shared/project-export";
import { writeJson } from "@/cli/shared/io";
import type {
  CommandHandler,
  CommandOptions,
} from "@/cli/shared/command-types";
import { withSpinner } from "@/cli/shared/spinner";

export const runSkillList: CommandHandler = async (args, { io }) => {
  const workspace = await withSpinner("Loading skills…", () =>
    loadWorkspace(args),
  );
  writeJson(io, workspace.skills);
  return 0;
};

function requireProjectScope(args: CommandOptions) {
  if (args.global)
    throw new Error("Select a project to manage project skills.");
}

async function findProject(
  args: CommandOptions,
  home = resolveContextHome(args.home),
) {
  const project = await discoverProject(args.dir, home);
  if (!project) throw new Error("Initialize a project before managing skills.");
  return project;
}

export const runSkillScan =
  (action: "scan" | "sources" | "conflicts"): CommandHandler =>
  async (args, { io }) => {
    requireProjectScope(args);
    const project = await findProject(args);
    const scanned = await withSpinner("Scanning project skills…", () =>
      scanProjectSkills(project, args.custom),
    );
    const data =
      action === "sources"
        ? scanned.sources
        : action === "conflicts"
          ? scanned.skills.filter((item) => item.status === "conflicting")
          : scanned;
    writeJson(io, data);
    return 0;
  };

export const runSkillSelection =
  (action: "use" | "merge" | "skip"): CommandHandler<[sources: string[]]> =>
  async (args, { io }, sources) => {
    requireProjectScope(args);
    const home = resolveContextHome(args.home);
    const project = await findProject(args, home);
    const scanned = await withSpinner("Scanning project skills…", () =>
      scanProjectSkills(project, args.custom),
    );
    const plan = args.plan ? JSON.parse(await readFile(args.plan, "utf8")) : {};
    const input = {
      consolidate: action === "merge" || args.consolidate,
      custom: [...(scanned.policy?.custom ?? []), ...args.custom],
      sources: sources.length ? sources : undefined,
      ...plan,
      mode: action === "use" ? "single" : action,
    };
    const token = args.apply;
    const data = await withSpinner(
      token ? "Applying skill selection…" : "Preparing skill selection…",
      () =>
        token
          ? applyProjectSkills(project, input, token)
          : previewProjectSkills(project, input),
    );
    if (token && data.copies.length) {
      const record = await findRegisteredProject(home, { path: project });
      if (record)
        await recordWorkspaceActivity(
          home,
          "skill-imported",
          record,
          data.copies.map((copy) => basename(copy.destination)),
        );
    }
    writeJson(io, data);
    return 0;
  };

export const runSkillExport: CommandHandler = async (args, { io }) => {
  requireProjectScope(args);
  const destination = args.destination;
  if (!destination) return exportProjectZip(io, { ...args, mode: "skills" });
  const project = await findProject(args);
  if (args.output)
    throw new Error("Choose a ZIP output or a destination project.");
  writeJson(
    io,
    await withSpinner("Preparing destination skills…", () =>
      distributeProjectSkills(
        project,
        destination,
        args.includePrivate,
        args.apply,
      ),
    ),
  );
  return 0;
};
