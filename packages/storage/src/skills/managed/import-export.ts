import {
  decodeMarkdown,
  isExcludedArchiveSegment,
  isUnsafeArchiveSegment,
  maxArchiveFiles,
} from "@/filesystem/archive-paths";
import { ContextStoreError } from "@/filesystem/errors";
import { readBoundedBody } from "@/filesystem/file-operations";
import { safePath } from "@/filesystem/paths";
import {
  maxProjectImportBytes,
  readLegacyProjectArchive,
} from "@/projects/archive/legacy";
import { checkManagedReferences } from "@/skills/managed/editor";
import {
  type ManagedOrganization,
  managedOrganization,
  putManagedOrganization,
} from "@/skills/managed/metadata";
import {
  managedDigest,
  managedError,
  managedLock,
  managedName,
  managedPackagePath,
  managedRelative,
  managedRoot,
  managedStale,
} from "@/skills/managed/paths";
import { stageManagedPackage } from "@/skills/managed/publish";
import {
  type SkillResources,
  exportableManagedPackage,
  renameManagedResources,
  validateManagedPackage,
} from "@/skills/managed/validation";
import {
  readPackageResources,
  resourceRevision,
  skillResourceHasSecret,
} from "@/skills/package-resources";
import { classifySkills, parseSkill } from "@anything2context/core";
import { renderDiff } from "@anything2context/core/diff";
import {
  DownloadError,
  githubCommitZip,
} from "@anything2context/core/github-zip";
import {
  githubZipRoot,
  skillZipPackages,
  ZipError,
} from "@anything2context/core/skill-zip";
import { type Zippable, zipSync } from "fflate";
import { randomUUID } from "node:crypto";
import { lstat, readdir } from "node:fs/promises";
import { basename, isAbsolute, join, parse } from "node:path";

type Origin = NonNullable<ManagedOrganization["origin"]>;

export interface SkillCandidate {
  id: string;
  name: string;
  resources: SkillResources;
  origin: Origin;
}

function candidate(
  name: string,
  path: string,
  resources: SkillResources,
  origin: Origin,
): SkillCandidate {
  return {
    id: managedDigest(path),
    name,
    resources,
    origin: { ...origin, path, digest: resourceRevision(resources) },
  };
}

export function archiveSkillCandidates(
  archive: Uint8Array,
  origin: Origin = { type: "zip" },
  subdirectory = "",
) {
  if (archive.byteLength > maxProjectImportBytes)
    throw new ContextStoreError(413, "The ZIP exceeds 72 MiB.");
  return discoverArchivedSkills(
    readLegacyProjectArchive(archive, "managed"),
    origin,
    subdirectory,
  );
}

function discoverArchivedSkills(
  {
    files,
    directories,
    modes,
  }: Pick<
    ReturnType<typeof readLegacyProjectArchive>,
    "files" | "directories" | "modes"
  >,
  origin: Origin,
  subdirectory: string,
  wrapper?: string,
) {
  return [...skillZipPackages(files.keys(), directories, subdirectory)].map(
    (group) => {
      const root = group.path;
      const prefix = root ? root + "/" : "";
      const name = basename(root) || "imported-skill";
      const resources: SkillResources = {
        files: group.files.map((path) => ({
          path: path.slice(prefix.length),
          bytes: Buffer.from(files.get(path)!),
          mode: 0o644 | (modes.get(path) ?? 0),
        })),
        directories: group.directories.map((path) => path.slice(prefix.length)),
      };
      const parents = new Set(resources.directories);
      for (const path of [
        ...resources.files.map((file) => file.path),
        ...parents,
      ]) {
        let parent = path;
        while (parent.includes("/")) {
          parent = parent.slice(0, parent.lastIndexOf("/"));
          parents.add(parent);
        }
      }
      resources.directories = [...parents].sort();
      resources.files.sort((a, b) =>
        a.path < b.path ? -1 : a.path > b.path ? 1 : 0,
      );
      if (!root || root === wrapper) {
        try {
          const manifest = resources.files.find(
            (file) => file.path === "SKILL.md",
          )!;
          return candidate(
            parseSkill(decodeMarkdown(manifest.bytes), manifest.path, "global")
              .name,
            root,
            resources,
            origin,
          );
        } catch {
          return candidate(name, root, resources, origin);
        }
      }
      return candidate(name, root, resources, origin);
    },
  );
}

export async function folderSkillCandidates(input: string) {
  if (
    !isAbsolute(input) ||
    (process.platform === "win32" && !/^[a-z]:[\\/]/i.test(input))
  )
    throw managedError("Select an absolute local folder path.");
  const root = await safePath(input);
  if (root === parse(root).root)
    throw managedError(
      "Select a specific folder instead of a filesystem root.",
    );
  if (!(await lstat(root)).isDirectory())
    throw managedError("Select a folder.");
  let entries = 0;
  const budget = { files: 0, bytes: 0 };
  const candidates: SkillCandidate[] = [];
  async function walk(path: string, relativePath = "", depth = 0) {
    if (depth > 64) throw managedError("Folder nesting exceeds 64 levels.");
    const children = await readdir(path, { withFileTypes: true });
    entries += children.length;
    if (entries > maxArchiveFiles * 2)
      throw managedError("Folder has too many entries.");
    if (children.some((child) => child.name === "SKILL.md")) {
      const resources = await readPackageResources(root, relativePath, budget);
      const base = relativePath || basename(root);
      const discovered = discoverArchivedSkills(
        {
          files: new Map(
            resources.files.map((file) => [base + "/" + file.path, file.bytes]),
          ),
          directories: resources.directories.map(
            (directory) => base + "/" + directory + "/",
          ),
          modes: new Map(
            resources.files.map((file) => [
              base + "/" + file.path,
              file.mode & 0o111,
            ]),
          ),
        },
        { type: "folder", source: root },
        "",
      );
      candidates.push(
        ...discovered.map((item) => ({
          ...item,
          origin: {
            ...item.origin,
            path: relativePath
              ? item.origin.path
              : item.origin.path?.split("/").slice(1).join("/"),
          },
        })),
      );
      return;
    }
    for (const child of children) {
      if (isExcludedArchiveSegment(child.name)) continue;
      if (child.isSymbolicLink()) continue;
      if (child.isDirectory()) {
        if (isUnsafeArchiveSegment(child.name))
          throw managedError("Unsafe folder entry.");
        await walk(
          await safePath(root, join(path, child.name)),
          relativePath ? relativePath + "/" + child.name : child.name,
          depth + 1,
        );
      }
    }
  }
  await walk(root);
  return candidates;
}

export async function githubSkillCandidates(
  input: {
    url: string;
    kind?: "branch" | "tag" | "commit";
    ref?: string;
    directory?: string;
  },
  fetcher = fetch,
) {
  const match =
    /^https:\/\/github\.com\/([A-Za-z0-9-]+)\/([A-Za-z0-9_.-]+)\/?$/i.exec(
      input.url,
    );
  if (!match || !match[2] || isUnsafeArchiveSegment(match[2]))
    throw managedError(
      "Enter a public https://github.com/owner/repository URL.",
    );
  const owner = match[1]!;
  const repo = match[2].replace(/\.git$/i, "");
  if (!repo || isUnsafeArchiveSegment(repo))
    throw managedError("Invalid repository name.");
  if (
    input.ref &&
    (!/^[A-Za-z0-9._/-]{1,255}$/.test(input.ref) ||
      input.ref.split("/").some(isUnsafeArchiveSegment) ||
      (input.kind === "commit" && !/^[a-f0-9]{7,40}$/i.test(input.ref)))
  )
    throw managedError("Invalid branch, tag, or commit.");
  const directory = input.directory ? managedRelative(input.directory) : "";
  const source = "https://github.com/" + owner + "/" + repo;
  const api = "https://api.github.com/repos/" + owner + "/" + repo;
  const signal = AbortSignal.timeout(30_000);
  async function get(url: string, acceptsRedirect = false) {
    let response: Response;
    try {
      response = await fetcher(url, {
        signal,
        redirect: "manual",
        credentials: "omit",
        headers: { "User-Agent": "Anything2Context" },
      });
    } catch {
      throw managedError("Could not reach GitHub. Try again.");
    }
    if (response.ok || (acceptsRedirect && response.status === 302))
      return response;
    await response.body?.cancel();
    if (response.status === 403 || response.status === 429)
      throw managedError(
        "GitHub refused the request or rate-limited this connection.",
      );
    if (response.status === 404)
      throw new ContextStoreError(
        404,
        "Public repository or revision not found.",
      );
    throw managedError("GitHub request failed (" + response.status + ").");
  }
  let ref = input.ref;
  if (!ref) {
    const repository = JSON.parse(
      (await readBoundedBody(await get(api), 256 * 1024)).toString(),
    );
    if (
      repository.private !== false ||
      typeof repository.default_branch !== "string"
    )
      throw managedError(
        "A public repository with a default branch is required.",
      );
    ref = repository.default_branch as string;
  }
  const qualified =
    input.ref && input.kind === "tag"
      ? "tags/" + ref
      : !input.ref || input.kind === "branch"
        ? "heads/" + ref
        : ref;
  const data = JSON.parse(
    (
      await readBoundedBody(
        await get(api + "/commits/" + encodeURIComponent(qualified)),
        4 * 1024 * 1024,
      )
    ).toString(),
  );
  if (typeof data.sha !== "string" || !/^[a-f0-9]{40}$/i.test(data.sha))
    throw managedError("GitHub did not return a commit SHA.");
  if (
    input.kind === "commit" &&
    ref?.length === 40 &&
    data.sha.toLowerCase() !== ref.toLowerCase()
  )
    throw managedError("GitHub did not return the requested commit.");
  let wrapper: string;
  let contents: ReturnType<typeof readLegacyProjectArchive>;
  try {
    const archive = await githubCommitZip(
      owner + "/" + repo,
      data.sha,
      (url, type) => get(url, type === "ticket"),
    );
    contents = readLegacyProjectArchive(
      await readBoundedBody(archive, maxProjectImportBytes),
      "managed",
    );
    wrapper = githubZipRoot(contents.files.keys());
  } catch (error) {
    if (error instanceof DownloadError || error instanceof ZipError)
      throw new ContextStoreError(error.status, error.message);
    throw error;
  }
  const scope = wrapper + (directory ? "/" + directory : "");
  return discoverArchivedSkills(
    contents,
    { type: "github", source, ref, commit: data.sha },
    scope,
    wrapper,
  ).map((item) => ({
    ...item,
    origin: {
      ...item.origin,
      path: item.origin.path?.split("/").slice(1).join("/"),
    },
  }));
}

export const contentDigest = (resources: SkillResources) =>
  managedDigest(
    JSON.stringify([
      [...resources.directories].sort(),
      resources.files
        .map((file) => [file.path, managedDigest(file.bytes)])
        .sort(),
    ]),
  );

export const normalizedDigest = (resources: SkillResources) => {
  try {
    return contentDigest(renameManagedResources(resources, "package"));
  } catch {
    return undefined;
  }
};

export async function previewManagedImport(
  home: string,
  candidates: SkillCandidate[],
) {
  const root = await managedRoot(home);
  const current: {
    name: string;
    hash: string;
    normalized?: string;
    resources: SkillResources;
    origin?: Origin;
  }[] = [];
  const names = await readdir(root).catch((error) => {
    if (error.code === "ENOENT") return [];
    throw error;
  });
  const budget = { files: 0, bytes: 0 };
  for (const name of names) {
    try {
      const path = await managedPackagePath(root, name);
      if (!(await lstat(path)).isDirectory()) continue;
      const resources = await readPackageResources(root, name, budget);
      current.push({
        name,
        resources,
        hash: resourceRevision(resources),
        normalized: normalizedDigest(resources),
        origin: (await managedOrganization(home, name)).origin,
      });
    } catch (error) {
      if (budget.files >= maxArchiveFiles) throw error;
    }
  }
  const key = (name: string) => name.normalize("NFC").toLowerCase();
  const results = classifySkills([
    ...current.map((item) => ({
      name: key(item.name),
      hash: contentDigest(item.resources),
      present: true,
    })),
    ...candidates.map((item) => ({
      name: key(item.name),
      hash: contentDigest(item.resources),
      present: false,
    })),
  ]).slice(current.length);
  const seen = new Set(names.map(key));
  const rows = candidates.map((item, index) => {
    const existing = current.find(
      (entry) => key(entry.name) === key(item.name),
    );
    const hash = contentDigest(item.resources);
    const normalized = normalizedDigest(item.resources);
    const identical =
      (existing && contentDigest(existing.resources) === hash) ||
      (normalized && current.some((entry) => entry.normalized === normalized));
    const modified =
      item.origin.type === "github" &&
      current.some(
        (entry) =>
          entry.origin?.source === item.origin.source &&
          entry.origin?.path === item.origin.path &&
          entry.origin?.digest !== item.origin.digest,
      );
    const status = identical
      ? "duplicate"
      : existing || seen.has(key(item.name)) || results[index] === "conflicting"
        ? "conflict"
        : results[index] === "identical duplicate"
          ? "duplicate"
          : modified
            ? "modified source"
            : "new";
    const validation = validateManagedPackage(item.name, item.resources);
    const before = new Map(
      existing?.resources.files.map((file) => [
        file.path,
        managedDigest(file.bytes),
      ]),
    );
    const after = new Map(
      item.resources.files.map((file) => [
        file.path,
        managedDigest(file.bytes),
      ]),
    );
    const files = [...new Set([...before.keys(), ...after.keys()])].map(
      (path) => ({
        path,
        change: !before.has(path)
          ? "added"
          : !after.has(path)
            ? "removed"
            : before.get(path) === after.get(path)
              ? "unchanged"
              : "changed",
      }),
    );
    const previousManifest = existing?.resources.files.find(
      (file) => file.path === "SKILL.md",
    );
    const incomingManifest = item.resources.files.find(
      (file) => file.path === "SKILL.md",
    );
    const manifestDiff =
      previousManifest &&
      incomingManifest &&
      previousManifest.bytes.length <= 65536 &&
      incomingManifest.bytes.length <= 65536 &&
      !skillResourceHasSecret(previousManifest.bytes) &&
      !skillResourceHasSecret(incomingManifest.bytes)
        ? renderDiff(
            previousManifest.bytes.toString("utf8"),
            incomingManifest.bytes.toString("utf8"),
          ).slice(0, 32768)
        : undefined;
    seen.add(key(item.name));
    return {
      id: item.id,
      name: item.name,
      origin: item.origin,
      status,
      validation,
      files,
      manifestDiff,
      canImport:
        !identical && !names.some((name) => key(name) === key(item.name)),
      overwrite: existing?.name === item.name && status === "conflict",
      previous: existing?.hash,
    };
  });
  return {
    rows,
    token: managedDigest(
      JSON.stringify([
        rows.map(({ id, previous, status }) => [id, previous, status]),
        candidates.map((item) => [
          resourceRevision(item.resources),
          item.origin,
        ]),
        names.sort(),
      ]),
    ),
  };
}

export type ImportDecision = {
  id: string;
  action: "skip" | "import" | "duplicate" | "overwrite";
  name?: string;
};

export async function applyManagedImport(
  home: string,
  candidates: SkillCandidate[],
  decisions: ImportDecision[],
  token: string,
) {
  return managedLock(home, async (root) => {
    const preview = await previewManagedImport(home, candidates);
    if (preview.token !== token) throw managedStale();
    const result: {
      name: string;
      status: "completed" | "skipped" | "failed";
      error?: string;
    }[] = [];
    const names = new Set<string>();
    const plans = [];
    for (const item of candidates) {
      const row = preview.rows.find((entry) => entry.id === item.id)!;
      const decision = decisions.find((entry) => entry.id === item.id);
      if (!decision || decision.action === "skip") {
        result.push({ name: item.name, status: "skipped" });
        continue;
      }
      try {
        const name =
          decision.action === "duplicate"
            ? managedName(decision.name ?? "")
            : item.name;
        if (
          row.validation.status === "invalid" ||
          (decision.action === "import" && !row.canImport) ||
          (decision.action === "overwrite" && !row.overwrite) ||
          names.has(name)
        )
          throw managedError(
            "The import decision conflicts with this preview.",
          );
        const previous =
          decision.action === "overwrite" ? row.previous : undefined;
        if (previous)
          await checkManagedReferences(
            home,
            name,
            row.validation.skill?.metadata.version,
            true,
          );
        else {
          await managedPackagePath(root, name, false);
          await checkManagedReferences(home, name);
        }
        names.add(name);
        plans.push({
          item,
          name,
          previous,
          resources:
            name === item.name
              ? item.resources
              : renameManagedResources(item.resources, name),
        });
      } catch (error) {
        result.push({
          name: item.name,
          status: "failed",
          error: (error as Error).message,
        });
      }
    }
    for (const plan of plans) {
      try {
        const metadata = plan.previous
          ? await managedOrganization(home, plan.name)
          : { id: randomUUID() };
        await stageManagedPackage(
          home,
          root,
          plan.name,
          plan.resources,
          plan.previous,
          () =>
            putManagedOrganization(home, plan.name, {
              ...metadata,
              added: new Date().toISOString(),
              origin: plan.item.origin,
            }),
        );
        result.push({ name: plan.name, status: "completed" });
      } catch (error) {
        result.push({
          name: plan.name,
          status: "failed",
          error: (error as Error).message,
        });
      }
    }
    return result;
  });
}

export async function exportManagedSkills(
  home: string,
  selected?: string[],
  includeProvenance = false,
) {
  const root = await managedRoot(home);
  const names =
    selected ??
    (await readdir(root).catch((error) => {
      if (error.code === "ENOENT") return [];
      throw error;
    }));
  const files: Zippable = Object.create(null);
  const omitted: string[] = [];
  const provenance: Record<string, Origin> = Object.create(null);
  const budget = { files: 0, bytes: 0 };
  for (const name of new Set(names)) {
    try {
      await managedPackagePath(root, name);
      const resources = await readPackageResources(root, name, budget);
      if (
        validateManagedPackage(name, resources).status === "invalid" ||
        !exportableManagedPackage(resources)
      )
        throw managedError("Private, invalid, or unsafe package.");
      if (includeProvenance) {
        const origin = (await managedOrganization(home, name)).origin;
        if (origin) {
          const portable = { ...origin };
          if (
            origin.type === "agent-source" ||
            origin.type === "custom-source"
          ) {
            delete portable.source;
            delete portable.path;
            delete portable.sourceId;
          }
          if (portable.type !== "github") delete portable.source;
          provenance[name] = portable;
        }
      }
      for (const directory of resources.directories)
        files[name + "/" + directory + "/"] = new Uint8Array();
      for (const file of resources.files)
        files[name + "/" + file.path] = [
          file.bytes,
          { attrs: (0o100000 | file.mode) << 16 },
        ];
    } catch {
      omitted.push(name);
    }
  }
  if (includeProvenance && Object.keys(provenance).length)
    files["anything2context-provenance.json"] = Buffer.from(
      JSON.stringify({ schema_version: 1, packages: provenance }, null, 2),
    );
  return { zip: zipSync(files), omitted };
}
