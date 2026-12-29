import { ContextStoreError } from "@/filesystem/errors";
import { exists, safePath } from "@/filesystem/paths";
import {
  isExcludedArchiveSegment,
  nativeInstruction,
  isUnsafeArchiveSegment,
  parseConfigurationData,
} from "@anything2context/core";
import {
  classifyProjectFile,
  projectContextLimits as limits,
  safeProjectText,
} from "@anything2context/core/project-context";
import { createHash } from "node:crypto";
import { constants, type BigIntStats } from "node:fs";
import { lstat, open, opendir } from "node:fs/promises";
import { join } from "node:path";
import ignore, { type Ignore } from "ignore";

export const digest = (value: string | Uint8Array) =>
  createHash("sha256").update(value).digest("hex");

const denied =
  /^(?:\.env|\.contextant$|\.a2c$|\.agents$|\.codex$|\.claude$|\.gemini$|\.idea$|\.vscode$|\.venv$|venv$|target$|vendor$|\.npmrc$|\.pypirc$|\.netrc$|\.git-credentials$|id_(?:rsa|ed25519|ecdsa|dsa)|.*\.(?:pem|key|p12|pfx|jks|keystore|kdbx)$)/i;
const excluded = (name: string) =>
  denied.test(name) ||
  isExcludedArchiveSegment(name) ||
  isUnsafeArchiveSegment(name) ||
  !safeProjectText(name);
const changed = () =>
  new ContextStoreError(412, "Repository changed. Start a fresh analysis.");
export const stamp = (stat: BigIntStats) =>
  [stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join(":");

export async function rootIdentity(root: string) {
  const stat = await lstat(await safePath(root), { bigint: true });
  if (!stat.isDirectory()) throw changed();
  return [stat.dev, stat.ino].join(":");
}

interface ReadBudget {
  bytes: number;
  reads: number;
}

export async function readRepositoryText(
  root: string,
  path: string,
  budget: ReadBudget,
  allowUtf16 = false,
) {
  const target = await safePath(root, join(root, path));
  const before = await lstat(target, { bigint: true });
  const size = Number(before.size);
  if (
    !before.isFile() ||
    before.nlink !== 1n ||
    size > limits.fileBytes ||
    size + budget.bytes > limits.readBytes ||
    budget.reads >= 512
  )
    return;
  budget.bytes += size;
  budget.reads++;
  const handle = await open(
    target,
    constants.O_RDONLY |
      (constants.O_NOFOLLOW ?? 0) |
      (constants.O_NONBLOCK ?? 0),
  );
  try {
    const info = await handle.stat({ bigint: true });
    if (stamp(before) !== stamp(info) || !info.isFile() || info.nlink !== 1n)
      throw changed();
    const bytes = Buffer.alloc(size);
    let offset = 0;
    while (offset < size) {
      const { bytesRead } = await handle.read(
        bytes,
        offset,
        size - offset,
        offset,
      );
      if (!bytesRead) throw changed();
      offset += bytesRead;
    }
    const current = await lstat(await safePath(root, target), { bigint: true });
    if (
      !current.isFile() ||
      current.nlink !== 1n ||
      stamp(info) !== stamp(current) ||
      stamp(info) !== stamp(await handle.stat({ bigint: true }))
    )
      throw changed();
    const encoding =
      allowUtf16 && bytes[0] === 255 && bytes[1] === 254
        ? "utf-16le"
        : allowUtf16 && bytes[0] === 254 && bytes[1] === 255
          ? "utf-16be"
          : "utf-8";
    let text;
    try {
      text = new TextDecoder(encoding, { fatal: true, ignoreBOM: true }).decode(
        bytes,
      );
    } catch {
      return;
    }
    if (safeProjectText(text))
      return { text, encoding, fingerprint: digest(bytes), stamp: stamp(info) };
  } finally {
    await handle.close();
  }
}

type Classification =
  | NonNullable<ReturnType<typeof classifyProjectFile>>
  | { kind: "instruction"; priority: number; technology?: undefined };
export type Candidate = Classification & { path: string; stamp: string };
interface Rules {
  prefix: string;
  matcher: Ignore;
}

export async function inventoryRepository(
  root: string,
  nested: ReadonlySet<string>,
  budget: ReadBudget,
  signal?: AbortSignal,
  instructions?: {
    only: boolean;
    custom: readonly string[];
    includeLocal: boolean;
  },
) {
  const files: Candidate[] = [];
  const directories: string[] = [];
  const gaps = new Set<string>();
  const ruleHashes: string[] = [];
  let visited = 0;

  async function walk(prefix: string, parents: Rules[], depth: number) {
    signal?.throwIfAborted();
    if (depth > limits.depth) {
      gaps.add("depth_limit");
      return;
    }
    const directory = await safePath(root, join(root, prefix));
    const before = await lstat(directory, { bigint: true });
    if (!before.isDirectory()) throw changed();
    if (
      depth > 0 &&
      ((await exists(join(directory, ".a2c"))) ||
        (await exists(join(directory, ".contextant"))) ||
        (await exists(join(directory, ".git"))))
    )
      return;
    if (depth === 1) directories.push(prefix.slice(0, -1));
    const rulePath = prefix + ".gitignore";
    const rules = [...parents];
    if (await exists(join(root, rulePath))) {
      let rule;
      try {
        rule = await readRepositoryText(root, rulePath, budget);
      } catch {
        signal?.throwIfAborted();
      }
      if (!rule) {
        gaps.add("ignore_file_unavailable");
        return;
      }
      ruleHashes.push(rulePath + ":" + rule.fingerprint);
      rules.push({
        prefix,
        matcher: ignore({ ignorecase: false }).add(rule.text),
      });
    }
    const entries = [];
    for await (const entry of await opendir(directory)) {
      signal?.throwIfAborted();
      if (visited === limits.entries) {
        gaps.add("entry_limit");
        break;
      }
      visited++;
      entries.push(entry);
    }
    for (const entry of entries.sort((a, b) =>
      a.name < b.name ? -1 : a.name > b.name ? 1 : 0,
    )) {
      signal?.throwIfAborted();
      const path = prefix + entry.name;
      if (
        (excluded(entry.name) &&
          !(entry.isDirectory() && path === ".claude")) ||
        (entry.isDirectory() &&
          prefix === ".claude/" &&
          entry.name !== "rules") ||
        (entry.isDirectory() &&
          prefix === ".cursor/" &&
          entry.name !== "rules") ||
        nested.has(process.platform === "win32" ? path.toLowerCase() : path) ||
        (!entry.isDirectory() && !entry.isFile())
      )
        continue;
      let ignored = false;
      for (const rule of rules) {
        const result = rule.matcher.test(
          path.slice(rule.prefix.length) + (entry.isDirectory() ? "/" : ""),
        );
        if (result.ignored || result.unignored) ignored = result.ignored;
      }
      if (ignored) continue;
      if (entry.isDirectory()) {
        if (visited < limits.entries) await walk(path + "/", rules, depth + 1);
        else gaps.add("entry_limit");
      } else {
        const instruction = nativeInstruction(path, instructions?.custom);
        if (instruction?.local && !instructions?.includeLocal) continue;
        const kind: Classification | undefined = instruction
          ? { kind: "instruction", priority: 1 }
          : instructions?.only || /^\.(?:claude|cursor)\//.test(path)
            ? undefined
            : classifyProjectFile(path);
        if (!kind) continue;
        const stat = await lstat(join(directory, entry.name), {
          bigint: true,
        });
        if (
          !stat.isFile() ||
          stat.nlink !== 1n ||
          stat.size > limits.fileBytes
        ) {
          gaps.add("restricted_or_oversized_files");
          continue;
        }
        files.push({ ...kind, path, stamp: stamp(stat) });
      }
    }
    const after = await lstat(await safePath(root, directory), {
      bigint: true,
    });
    if (!after.isDirectory() || stamp(before) !== stamp(after)) throw changed();
  }
  await walk("", [], 0);
  files.sort(
    (a, b) =>
      a.priority - b.priority ||
      a.path.split("/").length - b.path.split("/").length ||
      (a.path < b.path ? -1 : 1),
  );
  return {
    files,
    directories,
    visited,
    gaps: [...gaps],
    ignoreDigest: digest(JSON.stringify(ruleHashes.sort())),
  };
}

export function manifestFacts(path: string, source: string) {
  if (
    path.endsWith("/package.json") ||
    path === "package.json" ||
    /(?:^|\/)composer\.json$/.test(path)
  ) {
    try {
      const data: unknown = JSON.parse(source);
      if (!data || typeof data !== "object" || Array.isArray(data)) return {};
      const fields = data as Record<string, unknown>;
      const names = (value: unknown) =>
        value && typeof value === "object" && !Array.isArray(value)
          ? Object.keys(value)
              .filter(
                (name) =>
                  /^[\w@./-]{1,100}$/.test(name) && safeProjectText(name),
              )
              .sort()
              .slice(0, 24)
          : [];
      return {
        name:
          typeof fields.name === "string" &&
          /^[\w@./-]{1,100}$/.test(fields.name)
            ? fields.name
            : undefined,
        dependencies: [
          ...new Set([
            ...names(fields.dependencies),
            ...names(fields.require),
            ...names(fields.devDependencies),
          ]),
        ].slice(0, 24),
        scripts: names(fields.scripts),
      };
    } catch {
      return {};
    }
  }
  const declarations = source
    .split(/\r?\n/)
    .flatMap((line) => {
      const value =
        /^\s*(?:module\s+([\w./-]+)|(?:name|artifactId|rootProject\.name)\s*=\s*["']([\w./-]+)["'])/.exec(
          line,
        );
      const name = value?.[1] ?? value?.[2];
      return name ? [name] : [];
    })
    .slice(0, 8);
  if (/(?:^|\/)(?:cargo|pyproject)\.toml$/i.test(path)) {
    try {
      const manifest = parseConfigurationData(source, "toml") as {
        package?: { name?: unknown };
        project?: { name?: unknown; dependencies?: unknown };
        dependencies?: unknown;
      };
      const name = manifest.package?.name ?? manifest.project?.name;
      const dependencies = Array.isArray(manifest.project?.dependencies)
        ? manifest.project.dependencies.flatMap((value) =>
            typeof value === "string" ? [/^[\w.-]+/.exec(value)?.[0]] : [],
          )
        : manifest.dependencies && typeof manifest.dependencies === "object"
          ? Object.keys(manifest.dependencies)
          : [];
      return {
        name:
          typeof name === "string" && /^[\w.-]{1,100}$/.test(name)
            ? name
            : undefined,
        dependencies: dependencies
          .filter(
            (value): value is string =>
              typeof value === "string" && /^[\w.-]{1,100}$/.test(value),
          )
          .slice(0, 24),
      };
    } catch {
      return {};
    }
  }
  return { declarations };
}
