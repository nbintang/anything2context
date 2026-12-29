import {
  instructionTargets,
  portableInstruction,
  legacyPrivateMarkdown,
  nativeInstruction,
  parseConfiguration,
  renderDiff,
} from "@anything2context/core";
import {
  estimateContextTokens,
  safeProjectText,
} from "@anything2context/core/project-context";
import { ContextStoreError } from "@/filesystem/errors";
import { exists, safePath } from "@/filesystem/paths";
import { readApplicationFile } from "@/filesystem/application-file";
import { writeFileAtomic } from "@/filesystem/file-operations";
import { projectContextHome } from "@/workspace/context-home";
import { registeredProjects } from "@/projects/registry/store";
import { withFileLock } from "@/projects/registry/lock";
import {
  digest,
  inventoryRepository,
  readRepositoryText,
} from "@/projects/conversion/repository";
import { dirname, isAbsolute, join, relative, sep } from "node:path";
import { randomUUID } from "node:crypto";
import { lstat, mkdir, readFile, rename, link, unlink } from "node:fs/promises";
import ignore from "ignore";

function encodeInstruction(text: string, encoding = "utf-8") {
  if (encoding === "utf-8") return Buffer.from(text);
  const bytes = Buffer.from(text, "utf16le");
  return encoding === "utf-16be" ? bytes.swap16() : bytes;
}

const stale = () =>
  new ContextStoreError(412, "Instructions changed. Review a fresh diff.");
const restricted = () =>
  new ContextStoreError(
    403,
    "This instruction is outside the permitted project sources or is unavailable.",
  );
const isBelow = (root: string, path: string) => {
  const rel = relative(root, path);
  return !isAbsolute(rel) && rel !== ".." && !rel.startsWith(".." + sep);
};

export async function instructionStore(home: string, root: string) {
  const folder = projectContextHome(root);
  const config = await readApplicationFile(
    root,
    join(folder, "config.toml"),
    512 * 1024,
  );
  const settings = parseConfiguration(config.source, config.format).settings
    .instructions;
  const configured =
    settings && typeof settings === "object" && !Array.isArray(settings)
      ? settings.paths
      : [];
  const custom = Array.isArray(configured)
    ? configured
        .filter((value): value is string => typeof value === "string")
        .slice(0, 50)
    : [];
  const nested = (await registeredProjects(home)).filter(
    (path) => relative(root, path) !== "" && isBelow(root, path),
  );
  if (relative(root, home) && isBelow(root, home)) nested.push(home);

  async function access(path: string) {
    const entry = nativeInstruction(path, custom);
    if (!entry) throw restricted();
    const target = await safePath(root, join(root, path)).catch(() => {
      throw restricted();
    });
    if (nested.some((other) => isBelow(other, target))) throw restricted();
    const parts = path.split("/");
    const rules = [];
    const budget = { reads: 0, bytes: 0 };
    for (let depth = 0; depth < parts.length; depth++) {
      const directory = join(root, ...parts.slice(0, depth));
      if (
        depth &&
        (
          await Promise.all(
            [".a2c", ".contextant", ".git"].map((marker) =>
              exists(join(directory, marker)),
            ),
          )
        ).some(Boolean)
      )
        throw restricted();
      const prefix = parts.slice(0, depth).join("/");
      const rulePath = (prefix ? prefix + "/" : "") + ".gitignore";
      if (await exists(join(root, rulePath))) {
        const source = await readRepositoryText(root, rulePath, budget);
        if (!source) throw restricted();
        rules.push({
          depth,
          matcher: ignore({ ignorecase: false }).add(source.text),
        });
      }
      let ignored = false;
      for (const rule of rules) {
        const match = rule.matcher.test(
          parts.slice(rule.depth, depth + 1).join("/") +
            (depth + 1 < parts.length ? "/" : ""),
        );
        if (match.ignored || match.unignored) ignored = match.ignored;
      }
      if (ignored) throw restricted();
    }
    return { entry, target };
  }

  async function read(path: string, publicOnly = false) {
    const { entry, target } = await access(path);
    if (publicOnly && entry.local) throw restricted();
    if (!(await exists(target)))
      throw new ContextStoreError(404, "Instruction file does not exist.");
    const value = await readRepositoryText(
      root,
      path,
      { bytes: 0, reads: 0 },
      true,
    );
    if (!value) throw restricted();
    if (publicOnly && legacyPrivateMarkdown(value.text)) throw restricted();
    const bom = value.text.startsWith("\uFEFF") ? "\uFEFF" : "";
    const content = value.text.slice(bom.length);
    return {
      ...entry,
      content,
      revision: value.fingerprint,
      estimatedTokens: estimateContextTokens(content),
      bom,
      encoding: value.encoding,
    };
  }

  async function preview(
    path: string,
    content: string,
    revision: string | null,
    sharedFrom?: string,
  ) {
    const { target, entry } = await access(path);
    const current = (await exists(target)) ? await read(path) : undefined;
    if ((current?.revision ?? null) !== revision) throw stale();
    let sharedRevision;
    if (sharedFrom !== undefined) {
      if (
        path === sharedFrom ||
        entry.local ||
        !instructionTargets.includes(
          path as (typeof instructionTargets)[number],
        )
      )
        throw new ContextStoreError(
          422,
          "Choose a different supported shared instruction target.",
        );
      const source = await read(sharedFrom, true);
      if (source.scope !== "root" || source.format !== "markdown")
        throw new ContextStoreError(
          422,
          "Choose a root-level Markdown source.",
        );
      sharedRevision = source.revision;
      const start = "<!-- a2c:shared-instructions ";
      const end = "<!-- /a2c:shared-instructions -->";
      const body = source.content
        .replace(/^\uFEFF?---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/, "")
        .trim();
      if (!body || body.includes(start) || body.includes(end))
        throw new ContextStoreError(
          422,
          "Choose a nonempty shared source without managed blocks.",
        );
      const original = current?.content ?? "";
      const from = original.indexOf(start);
      const to = original.indexOf(end);
      if (
        from < 0 !== to < 0 ||
        (from >= 0 &&
          (to < from ||
            original.indexOf(start, from + start.length) >= 0 ||
            original.indexOf(end, to + end.length) >= 0))
      )
        throw new ContextStoreError(
          422,
          "Resolve invalid managed block markers first.",
        );
      // Managed blocks keep existing target text and agent-specific frontmatter.
      const hash = (value: string) => digest(value.replaceAll("\r\n", "\n"));
      const generated = start + hash(body) + " -->\n" + body + "\n" + end;
      if (from >= 0) {
        const marker =
          /^<!-- a2c:shared-instructions ([a-f0-9]{64}) -->\r?\n/.exec(
            original.slice(from),
          );
        const managed =
          marker &&
          original.slice(from + marker[0].length, to).replace(/\r?\n$/, "");
        if (!marker || managed === null || hash(managed) !== marker[1])
          throw new ContextStoreError(
            412,
            "The managed block was edited. Reconcile it in the independent editor before syncing.",
          );
      }
      content =
        from < 0
          ? original +
            (original ? (original.endsWith("\n") ? "\n" : "\n\n") : "") +
            generated +
            "\n"
          : original.slice(0, from) +
            generated +
            original.slice(to + end.length);
    }
    if (current?.content.includes("\r\n"))
      content = content.replace(/\r?\n/g, "\r\n");
    if (
      !content.trim() ||
      Buffer.byteLength(content) > 256 * 1024 ||
      !safeProjectText(content)
    )
      throw new ContextStoreError(
        422,
        "Instruction text is empty, restricted, or larger than 256 KiB.",
      );
    if (
      entry.format === "mdc" &&
      /^---\r?\n/.test(content) &&
      !/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/.test(content)
    )
      throw new ContextStoreError(
        422,
        "Close the MDC frontmatter block before saving.",
      );
    const diff = renderDiff(current?.content ?? "", content);
    const token = digest(
      JSON.stringify([
        root,
        path,
        revision,
        content,
        sharedFrom,
        sharedRevision,
      ]),
    );
    return {
      path,
      diff,
      token,
      revision,
      content,
      changed: content !== current?.content,
    };
  }
  function trashRoot(id: string) {
    if (!/^[a-f0-9-]{36}$/.test(id)) throw restricted();
    return safePath(folder, join(folder, "private", "instruction-trash", id));
  }

  async function recovery(id: string) {
    const directory = await trashRoot(id);
    const record: unknown = JSON.parse(
      await readFile(
        await safePath(directory, join(directory, "manifest.json")),
        "utf8",
      ),
    );
    if (
      !record ||
      typeof record !== "object" ||
      !("schema_version" in record) ||
      record.schema_version !== 1 ||
      !("path" in record) ||
      typeof record.path !== "string" ||
      !("revision" in record) ||
      typeof record.revision !== "string"
    )
      throw restricted();
    const { target } = await access(record.path);
    const value = await readRepositoryText(
      directory,
      "instruction",
      { bytes: 0, reads: 0 },
      true,
    );
    if (
      !value ||
      value.fingerprint !== record.revision ||
      (await exists(target))
    )
      throw stale();
    const token = digest(
      JSON.stringify([root, id, record.path, value.fingerprint]),
    );
    return {
      path: record.path,
      directory,
      target,
      token,
      diff: renderDiff("", value.text),
    };
  }

  return {
    read,
    async trash(path: string, revision: string) {
      return withFileLock(
        folder,
        "instructions.lock",
        async () => {
          const fresh = await instructionStore(home, root);
          const file = await fresh.read(path);
          if (file.revision !== revision) throw stale();
          const { target } = await fresh.check(path);
          const id = randomUUID();
          const directory = await trashRoot(id);
          await mkdir(directory, { recursive: true, mode: 0o700 });
          await writeFileAtomic(
            join(directory, "manifest.json"),
            JSON.stringify({
              schema_version: 1,
              path,
              revision,
            }),
            0o600,
            undefined,
            undefined,
            true,
          );
          if ((await fresh.read(path)).revision !== revision) throw stale();
          await rename(target, join(directory, "instruction"));
          return { path, recoveryId: id };
        },
        true,
      );
    },
    previewRecovery: recovery,
    async restore(id: string, token: string) {
      return withFileLock(
        folder,
        "instructions.lock",
        async () => {
          const item = await recovery(id);
          if (item.token !== token) throw stale();
          const source = await safePath(
            item.directory,
            join(item.directory, "instruction"),
          );
          await mkdir(dirname(item.target), { recursive: true });
          const checked = await recovery(id);
          if (checked.token !== token) throw stale();
          await link(source, item.target);
          await unlink(source);
          return { path: item.path };
        },
        true,
      );
    },
    check: access,
    async list(publicOnly = false) {
      const scan = await inventoryRepository(
        root,
        new Set(
          nested.map((path) => {
            const name = relative(root, path).split(sep).join("/");
            return process.platform === "win32" ? name.toLowerCase() : name;
          }),
        ),
        { bytes: 0, reads: 0 },
        undefined,
        { only: true, custom, includeLocal: !publicOnly },
      );
      const files = scan.files.map(({ path }) =>
        nativeInstruction(path, custom)!,
      );
      return {
        files,
        gaps: scan.gaps,
        targets: publicOnly ? [] : [...instructionTargets, ...custom],
      };
    },
    preview,
    async apply(
      path: string,
      content: string,
      revision: string | null,
      token: string,
      sharedFrom?: string,
    ) {
      // Project instruction writes share one lock across the Dashboard and CLI.
      return withFileLock(
        folder,
        "instructions.lock",
        async () => {
          const fresh = await instructionStore(home, root);
          const proposal = await fresh.preview(
            path,
            content,
            revision,
            sharedFrom,
          );
          if (proposal.token !== token) throw stale();
          if (!proposal.changed) return { path, changed: false };
          const { target } = await access(path);
          const current = revision ? await fresh.read(path) : undefined;
          const mode = revision ? (await lstat(target)).mode & 0o777 : 0o600;
          await writeFileAtomic(
            target,
            encodeInstruction(
              (current?.bom ?? "") + proposal.content,
              current?.encoding,
            ),
            mode,
            async () => {
              const checked = await (
                await instructionStore(home, root)
              ).preview(path, content, revision, sharedFrom);
              if (checked.token !== token) throw stale();
            },
            undefined,
            revision === null,
          );
          return { path, changed: true };
        },
        true,
      );
    },
  };
}

export async function portableInstructions(home: string, project: string) {
  const store = await instructionStore(home, project);
  const { files } = await store.list(true);
  const documents = [];
  let omitted = 0;
  let bytes = 0;
  for (const file of files.filter(({ path }) => portableInstruction(path))) {
    if (documents.length >= 256 || bytes >= 8 * 1024 * 1024)
      throw new ContextStoreError(
        413,
        "Native instruction export exceeds its file or byte limit.",
      );
    try {
      const document = await store.read(file.path, true);
      const content = encodeInstruction(
        document.bom + document.content,
        document.encoding,
      );
      bytes += content.length;
      documents.push({ path: document.path, bytes: content });
    } catch {
      omitted++;
    }
  }
  return { documents, omitted };
}
