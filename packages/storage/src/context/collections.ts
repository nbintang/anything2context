import { ContextStoreError } from "@/filesystem/errors";
import {
  findMarkdownFiles,
  writeFileAtomic,
} from "@/filesystem/file-operations";
import { exists, safePath } from "@/filesystem/paths";
import { globalSkillDirectory } from "@/skills/configured-source";
import { parseContext, parseSkill, scanSecrets } from "@anything2context/core";
import { lstat, mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, relative, sep } from "node:path";

export type Collection = "skills" | "templates";

export function collectionKind(value: unknown): Collection {
  if (value === "skills" || value === "templates") return value;
  throw new ContextStoreError(400, "Unknown collection.");
}

export function createCollectionStore(
  root: string,
  project: boolean,
  kind: Collection,
) {
  if (kind === "templates" && project)
    throw new ContextStoreError(400, "Unsupported collection for this scope.");
  const directory = () =>
    kind === "templates"
      ? Promise.resolve(join(root, kind))
      : project
        ? Promise.resolve(join(dirname(root), ".agents", "skills"))
        : globalSkillDirectory(root);
  async function pathFor(name: string) {
    const valid =
      kind === "skills"
        ? /^[a-z0-9]+(?:-[a-z0-9]+)*\/SKILL\.md$/
        : /^[a-zA-Z0-9_-]+\.md$/;
    if (
      !valid.test(name) ||
      /^(con|prn|aux|nul|com[0-9]|lpt[0-9])[./]/i.test(name)
    )
      throw new ContextStoreError(
        400,
        "Use a simple Markdown filename, or skill-name/SKILL.md.",
      );
    const folder = await directory();
    if (!folder)
      throw new ContextStoreError(
        404,
        "Configure a global skill source first.",
      );
    return safePath(folder, join(folder, name));
  }
  async function read(name: string) {
    const path = await pathFor(name);
    if (!(await exists(path)))
      throw new ContextStoreError(404, "File no longer exists.");
    const stat = await lstat(path);
    if (!stat.isFile() || stat.size > 512 * 1024)
      throw new ContextStoreError(
        413,
        "This editor supports Markdown files up to 512 KiB.",
      );
    return readFile(path, "utf8");
  }
  return {
    async list() {
      const folder = await directory();
      if (!folder) return [];
      const files = await findMarkdownFiles(await safePath(folder));
      return files
        .map((path) => relative(folder, path).split(sep).join("/"))
        .filter((name) =>
          kind === "skills"
            ? /^[^/]+\/SKILL\.md$/.test(name)
            : !name.includes("/"),
        );
    },
    read,
    async save(name: string, source: string, before: string | null) {
      const folder = await directory();
      if (
        !project &&
        kind === "skills" &&
        folder === join(root, "skills") &&
        before === null
      )
        throw new ContextStoreError(
          422,
          "Configure a global skill source outside the Anything2Context home.",
        );
      const path = await pathFor(name);
      if (Buffer.byteLength(source) > 512 * 1024)
        throw new ContextStoreError(413, "File exceeds 512 KiB.");
      if (scanSecrets(source).length)
        throw new ContextStoreError(422, "Remove credentials before saving.");
      try {
        if (kind === "skills")
          parseSkill(source, path, project ? "project" : "global");
        else if (parseContext(source).frontmatter.scope !== "project")
          throw new Error("Project templates require scope: project.");
      } catch (error) {
        throw new ContextStoreError(
          422,
          error instanceof Error ? error.message : "Invalid Markdown metadata.",
        );
      }
      if (before === null) {
        await mkdir(dirname(path), { recursive: true });
        try {
          await writeFile(path, source, { flag: "wx", mode: 0o600 });
        } catch (e) {
          if (e && typeof e === "object" && "code" in e && e.code === "EEXIST")
            throw new ContextStoreError(
              412,
              "Filename already exists. Choose another name.",
            );
          throw e;
        }
      } else {
        if ((await read(name)) !== before)
          throw new ContextStoreError(
            412,
            "File changed on disk. Reload before editing.",
          );
        await writeFileAtomic(path, source, (await lstat(path)).mode & 0o777);
      }
    },
  };
}
