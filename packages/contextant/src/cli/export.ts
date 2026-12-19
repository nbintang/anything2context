import { resolve } from "node:path";
import {
  loadWorkspace,
  validateExport,
  planExport,
  applyExport,
} from "@contextant/storage";
import { exportAdapters, renderTargets } from "@contextant/adapters";
import type { Io } from "./io.js";
export interface ExportOptions {
  home?: string;
  dir?: string;
  global?: boolean;
  projectOnly?: boolean;
  profile?: string;
  includePrivate?: boolean;
  targets?: readonly string[];
  assumeYes?: boolean;
}
export async function runExport(
  io: Io,
  options: ExportOptions = {},
): Promise<number> {
  const workspace = await loadWorkspace(options);
  if (options.global && !options.dir)
    throw new Error(
      "Global export requires explicit --dir destination and confirmation",
    );
  const root = resolve(options.dir ?? workspace.project ?? process.cwd());
  const resolved = validateExport(workspace, options.includePrivate);
  const targets =
    options.targets ??
    (workspace.targets.length
      ? workspace.targets
      : exportAdapters.map((a) => a.id));
  if (targets.some((id) => !exportAdapters.some((a) => a.id === id)))
    throw new Error("Target tidak dikenal");
  const files = renderTargets(resolved, targets, options.global);
  const plan = await planExport(root, files);
  if (!plan.length) {
    io.stdout("Tidak ada perubahan.\n");
    return 0;
  }
  for (const item of plan) io.stdout(`\n=== ${item.path} ===\n${item.diff}\n`);
  if (!options.assumeYes) {
    io.stdout(`Tulis ${plan.length} file? [y/N] `);
    if (!["y", "yes"].includes((await io.readLine()).trim().toLowerCase())) {
      io.stdout("Dibatalkan. Tidak ada file yang ditulis.\n");
      return 1;
    }
  }
  await applyExport(root, plan);
  for (const item of plan) io.stdout(`Ditulis ${item.path}\n`);
  return 0;
}
