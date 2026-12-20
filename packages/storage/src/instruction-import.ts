import { createHash } from "node:crypto";
import { lstat, readFile, writeFile } from "node:fs/promises";
import { join, posix } from "node:path";
import { scanSecrets, serializeYaml } from "@contextant/core";
import { ContextStoreError, createContextStore } from "./context-store.js";
import {
  decodeMarkdown,
  exists,
  findMarkdownFiles,
  safePath,
} from "./files.js";

const names = [
  "AGENTS.md",
  "CLAUDE.md",
  "GEMINI.md",
  ".github/copilot-instructions.md",
];

export async function importInstructions(
  project: string,
  selected?: unknown,
  token?: string,
) {
  if (
    selected !== undefined &&
    (!Array.isArray(selected) ||
      selected.some((path) => typeof path !== "string"))
  )
    throw new ContextStoreError(400, "Select instruction files to import.");
  const context = join(project, ".contextant");
  const rules = await safePath(project, join(project, ".cursor/rules"));
  const candidates = [
    ...names,
    ...(await findMarkdownFiles(rules, /\.(?:md|mdc)$/i).then((paths) =>
      paths.map((path) => path.slice(project.length + 1).replaceAll("\\", "/")),
    )),
  ];
  const files = [];
  for (const source of candidates) {
    const path = await safePath(project, join(project, source));
    if (!(await exists(path))) continue;
    const info = await lstat(path);
    if (!info.isFile() || info.size > 480 * 1024) continue;
    const body = decodeMarkdown(await readFile(path));
    const destination =
      "import-" +
      source
        .toLowerCase()
        .replace(/\.(?:md|mdc)$/, "")
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "") +
      ".md";
    const target = await safePath(context, join(context, destination));
    const text =
      "---\n" +
      serializeYaml({
        id: destination.slice(0, -3),
        scope: "project",
        type: "context",
        visibility: "private",
        schema_version: 1,
        updated_at: info.mtime.toISOString(),
        imported_from: source,
      }) +
      "---\n" +
      body;
    const present = await exists(target);
    const status = scanSecrets(body).length
      ? "possible secret"
      : present
        ? (await lstat(target)).isFile() &&
          (await readFile(target, "utf8")) === text
          ? "already present"
          : "conflict"
        : "new";
    files.push({
      source,
      destination: posix.join(".contextant", destination),
      text,
      status,
    });
  }
  const active = files.filter(
    (item) => Array.isArray(selected) && selected.includes(item.source),
  );
  const revision = createHash("sha256")
    .update(JSON.stringify([project, active]))
    .digest("hex");
  const preview = {
    token: revision,
    files: files.map(({ source, destination, status }) => ({
      source,
      destination,
      status,
    })),
  };
  if (token === undefined) return preview;
  if (token !== revision)
    throw new ContextStoreError(
      412,
      "Instructions changed. Review a fresh preview.",
    );
  if (!active.length || active.length !== new Set(selected as string[]).size)
    throw new ContextStoreError(422, "Select available instruction files.");
  if (
    active.some(
      (item) => item.status !== "new" && item.status !== "already present",
    )
  )
    throw new ContextStoreError(
      422,
      "Resolve instruction conflicts and remove secrets before importing.",
    );
  const paths = new Set(
    (await createContextStore(context).list()).files.map((path) =>
      path.toLowerCase(),
    ),
  );
  const copied: string[] = [];
  try {
    for (const item of active) {
      if (item.status === "already present") continue;
      const file = item.destination.slice(".contextant/".length);
      if (paths.has(file))
        throw new Error("Context destination already exists: " + file);
      await writeFile(await safePath(context, join(context, file)), item.text, {
        flag: "wx",
        mode: 0o600,
      });
      paths.add(file);
      copied.push(item.destination);
    }
  } catch (error) {
    throw new ContextStoreError(
      422,
      "Context import interrupted. Copied " +
        copied.join(", ") +
        ". " +
        (error instanceof Error ? error.message : error),
    );
  }
  return { ...preview, copied };
}
