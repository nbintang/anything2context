import { readFile, mkdir, writeFile, unlink } from "node:fs/promises";
import { dirname, join } from "node:path";
import { renderDiff, scanSecrets } from "@contextant/core";
import { safePath, exists } from "./workspace.js";
import { writeFileAtomic } from "./files.js";

const start = "<!-- contextant:start -->";
const end = "<!-- contextant:end -->";
export interface ExportChange {
  path: string;
  before?: string;
  content: string;
  diff: string;
}
export async function planExport(
  root: string,
  files: readonly { path: string; content: string }[],
): Promise<ExportChange[]> {
  const plan: ExportChange[] = [];
  const seen = new Set<string>();
  for (const file of files) {
    const path = await safePath(root, join(root, file.path));
    if (seen.has(path)) throw new Error(`Conflicting output: ${file.path}`);
    seen.add(path);
    if (scanSecrets(file.content).length)
      throw new Error("Secret terdeteksi; export cancelled");
    const before = (await exists(path))
      ? await readFile(path, "utf8")
      : undefined;
    let content = file.content;
    if (file.path.endsWith(".md")) {
      const block = `${start}\n${file.content.trim()}\n${end}\n`;
      if (before?.includes(start) || before?.includes(end)) {
        const first = before.indexOf(start),
          last = before.indexOf(end);
        if (
          first < 0 ||
          last < first ||
          before.indexOf(start, first + start.length) >= 0 ||
          before.indexOf(end, last + end.length) >= 0
        )
          throw new Error("Invalid managed export markers");
        content =
          before.slice(0, first) +
          block.trimEnd() +
          before.slice(last + end.length);
      } else
        content = before
          ? before + (before.endsWith("\n") ? "\n" : "\n\n") + block
          : block;
    } else if (
      before !== undefined &&
      before !== file.content &&
      !before.includes("description: Contextant exported context")
    )
      throw new Error(`Unmanaged file: ${path}; choose a different target`);
    if (before !== content)
      plan.push({
        path,
        before,
        content,
        diff: renderDiff(before ?? "", content),
      });
  }
  return plan;
}
export async function applyExport(root: string, plan: ExportChange[]) {
  await safePath(root);
  await mkdir(root, { recursive: true });
  const lock = join(root, ".contextant-export.lock");
  await safePath(root, lock);
  await writeFile(lock, "", { flag: "wx" });
  try {
    for (const item of plan) {
      await safePath(root, item.path);
      const current = (await exists(item.path))
        ? await readFile(item.path, "utf8")
        : undefined;
      if (current !== item.before)
        throw new Error(`Destination changed since preview: ${item.path}`);
    }
    for (const item of plan) {
      await safePath(root, item.path);
      await writeFileAtomic(item.path, item.content);
    }
  } finally {
    await unlink(lock);
  }
}
