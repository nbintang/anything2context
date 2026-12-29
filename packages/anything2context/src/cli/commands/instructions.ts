import {
  discoverProject,
  instructionStore,
  resolveContextHome,
} from "@anything2context/storage";
import { readFile } from "node:fs/promises";
import type { CommandHandler } from "@/cli/shared/command-types";
import { approve, requireTerminal } from "@/cli/commands/mcp/index";

export const runInstructions: CommandHandler<
  [string?, string?, string?]
> = async (args, { io }, action = "list", path, source) => {
  const home = resolveContextHome(args.home);
  const root = await discoverProject(args.dir, home);
  if (!root) throw new Error("Initialize a project or select it with --dir.");
  const store = await instructionStore(home, root);
  if (action === "list" || action === "lint") {
    const inventory = await store.list();
    if (action === "list") {
      io.stdout(JSON.stringify(inventory, null, 2) + "\n");
      return 0;
    }
    const diagnostics = [];
    const identical = new Map<string, string>();
    for (const entry of inventory.files.slice(0, 100)) {
      try {
        const document = await store.read(entry.path);
        await store.preview(entry.path, document.content, document.revision);
        const previous = identical.get(document.revision);
        if (previous)
          diagnostics.push({ path: entry.path, duplicateOf: previous });
        identical.set(document.revision, entry.path);
      } catch {
        diagnostics.push({
          path: entry.path,
          message: "Unreadable, restricted, or invalid instruction.",
        });
      }
    }
    io.stdout(
      JSON.stringify(
        {
          diagnostics,
          incomplete: inventory.files.length > 100 || inventory.gaps.length > 0,
        },
        null,
        2,
      ) + "\n",
    );
    return diagnostics.length ? 1 : 0;
  }
  if (!path) throw new Error("Supply a project-relative instruction path.");
  if (action === "trash") {
    const file = await store.read(path);
    const diff =
      "--- " +
      path +
      "\n" +
      file.content
        .split("\n")
        .map((line) => "-" + line)
        .join("\n");
    if (args.dryRun) {
      io.stdout(diff + "\n");
      return 0;
    }
    requireTerminal();
    if (!(await approve(diff))) return 1;
    io.stdout(JSON.stringify(await store.trash(path, file.revision)) + "\n");
    return 0;
  }
  if (action === "recover") {
    const preview = await store.previewRecovery(path);
    if (args.dryRun) {
      io.stdout(preview.diff + "\n");
      return 0;
    }
    requireTerminal();
    if (!(await approve(preview.path + "\n\n" + preview.diff))) return 1;
    io.stdout(JSON.stringify(await store.restore(path, preview.token)) + "\n");
    return 0;
  }
  if (action === "show") {
    io.stdout((await store.read(path)).content);
    return 0;
  }
  if (action !== "edit" && action !== "sync")
    throw new Error("Choose list, lint, show, edit, sync, trash, or recover.");
  if (!source)
    throw new Error(
      "Supply a draft Markdown file for edit or a project-relative shared instruction for sync.",
    );
  const current = await store.read(path).catch((error) => {
    if (
      error &&
      typeof error === "object" &&
      "status" in error &&
      error.status === 404
    )
      return;
    throw error;
  });
  const content =
    action === "sync"
      ? ""
      : (await readFile(source, "utf8")).replace(/^\uFEFF/, "");
  const sharedFrom = action === "sync" ? source : undefined;
  const revision = current?.revision ?? null;
  const review = await store.preview(path, content, revision, sharedFrom);
  if (!review.changed || args.dryRun) {
    io.stdout(JSON.stringify(review) + "\n");
    return 0;
  }
  requireTerminal();
  if (!(await approve(path + "\n\n" + review.diff))) return 1;
  io.stdout(
    JSON.stringify(
      await store.apply(path, content, revision, review.token, sharedFrom),
    ) + "\n",
  );
  return 0;
};
