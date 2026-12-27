import {
  layoutMarker,
  legacyContext,
  projectContextSources,
  readProjectContextSource,
} from "@/context/sources";
import { rememberArchivePath } from "@/filesystem/archive-paths";
import { ContextStoreError } from "@/filesystem/errors";
import { exists, safePath } from "@/filesystem/paths";
import {
  applyProjectSkills,
  previewProjectSkills,
} from "@/skills/project/consolidation";
import { legacySkillSources } from "@/skills/project/discovery";
import {
  contextFolder,
  object,
  scanSecrets,
  serializeYaml,
} from "@anything2context/core";
import { createHash } from "node:crypto";
import {
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rename,
  utimes,
  writeFile,
} from "node:fs/promises";
import { basename, dirname, join, relative, sep } from "node:path";

export async function migrate(
  home: string,
  apply = false,
  reviewed?: string,
  scope: "project" | "global" = "project",
  skillDecisions?: unknown,
) {
  const marker = await safePath(home, join(home, layoutMarker));
  const { canonical, legacy } = await projectContextSources(home);
  const operations = [];
  const conflicts: string[] = [];
  const paths = new Map<string, string>();
  const ids = new Map<string, string>();
  for (const source of canonical) {
    const name = relative(home, source).split(sep).join("/");
    const { mtime } = await lstat(await safePath(home, source));
    const { document } = readProjectContextSource(
      await readFile(source),
      name,
      mtime,
      scope,
    );
    ids.set(document.frontmatter.id, source);
  }
  for (const source of legacy) {
    const name = relative(join(home, legacyContext), source);
    const destination = await safePath(home, join(home, name));
    if (
      name
        .split(sep)
        .slice(0, -1)
        .some(
          (part) =>
            !contextFolder(part) || part.toLowerCase() === legacyContext,
        )
    ) {
      conflicts.push(destination);
      continue;
    }
    const bytes = await readFile(await safePath(home, source));
    const { mtime } = await lstat(source);
    const { document } = readProjectContextSource(
      bytes,
      "context/" + name.split(sep).join("/"),
      mtime,
      scope,
    );
    const prior = ids.get(document.frontmatter.id);
    if (prior && prior !== destination)
      conflicts.push("Duplicate context ID: " + document.frontmatter.id);
    ids.set(document.frontmatter.id, destination);
    try {
      rememberArchivePath(paths, name.split(sep));
    } catch {
      conflicts.push(destination);
    }
    if (scanSecrets(bytes.toString("utf8")).length) {
      conflicts.push("Possible secret: " + source);
      continue;
    }
    let parent = home;
    let collision = false;
    for (const segment of name.split(sep)) {
      const names = await readdir(parent).catch((error) => {
        if (error.code === "ENOENT") return [];
        if (error.code === "ENOTDIR") {
          collision = true;
          return [];
        }
        throw error;
      });
      if (
        names.some(
          (entry) =>
            entry !== segment &&
            entry.normalize("NFC").toLowerCase() ===
              segment.normalize("NFC").toLowerCase(),
        )
      )
        collision = true;
      parent = join(parent, segment);
    }
    const present = !collision && (await exists(destination));
    if (
      collision ||
      (present &&
        (!(await lstat(destination)).isFile() ||
          !bytes.equals(await readFile(destination))))
    )
      conflicts.push(destination);
    operations.push({ source, destination, bytes, mtime, present, collision });
  }
  const project = dirname(home);
  const sources: string[] = [];
  if (scope === "project" && !(await exists(marker))) {
    for (const path of legacySkillSources.filter((path) =>
      path.startsWith(basename(home) + "/"),
    )) {
      const folder = await safePath(project, join(project, path));
      if (await exists(folder)) sources.push(path);
    }
  }
  const decisions = skillDecisions === undefined ? {} : object(skillDecisions);
  const input = {
    mode: "merge",
    sources,
    consolidate: true,
    choices: decisions.choices,
    renames: decisions.renames,
  };
  const skills = sources.length
    ? await previewProjectSkills(project, input, true)
    : undefined;
  const token = createHash("sha256")
    .update(
      JSON.stringify([
        home,
        operations.map(
          ({ source, destination, bytes, mtime, present, collision }) => [
            source,
            destination,
            createHash("sha256").update(bytes).digest("hex"),
            mtime,
            present,
            collision,
          ],
        ),
        conflicts,
        skills?.token,
      ]),
    )
    .digest("hex");
  const files = operations
    .filter((item) => !item.present)
    .map(({ source, destination }) => ({ source, destination }));
  const preview = { files, conflicts, skills, token };
  if (!apply) return preview;
  if (reviewed !== token)
    throw new ContextStoreError(
      412,
      "Migration changed. Review a fresh preview.",
    );
  if (
    conflicts.length ||
    skills?.conflicts.length ||
    skills?.invalid.some((item) => sources.includes(item.source))
  )
    throw new ContextStoreError(
      422,
      "Resolve migration conflicts or invalid packages before applying.",
    );
  const applied: string[] = [];
  try {
    for (const { source, destination, bytes, mtime, present } of operations) {
      if (present) continue;
      await safePath(home, destination);
      if (!bytes.equals(await readFile(await safePath(home, source))))
        throw new Error("Context source changed: " + source);
      await mkdir(dirname(destination), { recursive: true });
      await writeFile(destination, bytes, { flag: "wx", mode: 0o600 });
      applied.push(destination);
      await utimes(destination, mtime, mtime);
    }
    if (skills) await applyProjectSkills(project, input, skills.token, true);
    if (!(await exists(marker)))
      await writeFile(marker, serializeYaml({ schema_version: 1, layout: 2 }), {
        flag: "wx",
      });
  } catch (error) {
    throw new ContextStoreError(
      422,
      `Migration interrupted. Copied: ${applied.join(", ") || "none"}. ${error instanceof Error ? error.message : error}`,
    );
  }
  return { ...preview, applied };
}

export async function cleanLegacyLayout(
  home: string,
  token?: string,
  scope: "project" | "global" = "project",
) {
  if (!(await exists(await safePath(home, join(home, layoutMarker)))))
    throw new ContextStoreError(
      422,
      "Apply the layout migration before cleanup.",
    );
  const candidates =
    scope === "global"
      ? [legacyContext]
      : [
          legacyContext,
          ...new Set(
            legacySkillSources
              .map((path) => path.slice(path.indexOf("/") + 1))
              .filter((path) => !path.startsWith("context/")),
          ),
        ];
  const sources = [];
  for (const name of candidates) {
    const path = await safePath(home, join(home, name));
    if (await exists(path)) {
      const stat = await lstat(path, { bigint: true });
      if (stat.isDirectory())
        sources.push({
          name,
          path,
          version: String(stat.ino) + ":" + String(stat.mtimeNs),
        });
    }
  }
  const trash = await safePath(home, join(home, "private/trash"));
  const revision = createHash("sha256")
    .update(JSON.stringify([home, sources]))
    .digest("hex");
  const preview = {
    token: revision,
    sources: sources.map(({ path }) => path),
    destination: trash,
  };
  if (token === undefined || !sources.length) return preview;
  if (token !== revision)
    throw new ContextStoreError(
      412,
      "Legacy paths changed. Review cleanup again.",
    );
  await mkdir(trash, { recursive: true, mode: 0o700 });
  const moved = [];
  try {
    for (const { name, path } of sources) {
      const batch = await mkdtemp(join(trash, "legacy-"));
      const target = join(batch, name.split("/").at(-1)!);
      await rename(await safePath(home, path), await safePath(home, target));
      moved.push({ source: path, destination: target });
    }
  } catch (error) {
    throw new ContextStoreError(
      422,
      `Cleanup interrupted. Moved: ${moved.map((item) => item.destination).join(", ")}. ${error instanceof Error ? error.message : error}`,
    );
  }
  return { ...preview, moved };
}
