import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { open, lstat, opendir } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { scanSecrets } from "@contextant/core";
import { safePath } from "./workspace.js";

const manifests = [
  "package.json",
  "pyproject.toml",
  "requirements.txt",
  "Cargo.toml",
  "go.mod",
  "pom.xml",
  "build.gradle",
  "Gemfile",
  "composer.json",
  "pnpm-lock.yaml",
  "package-lock.json",
  "yarn.lock",
  "uv.lock",
  "Cargo.lock",
  "go.sum",
  "Dockerfile",
  "compose.yaml",
  "docker-compose.yml",
  ".gitlab-ci.yml",
];
export interface Evidence {
  path: string;
  digest: string;
  valid: boolean;
}
export async function scanRepository(root: string): Promise<Evidence[]> {
  const paths = [...manifests];
  const workflows = await safePath(root, join(root, ".github", "workflows"));
  try {
    const dir = await opendir(workflows);
    let visited = 0;
    for await (const item of dir) {
      if (++visited > 128) throw new Error("Workflow scan limit exceeded");
      if (item.isFile() && /^[\w.-]+\.ya?ml$/.test(item.name))
        paths.push(".github/workflows/" + item.name);
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  const facts: Evidence[] = [];
  for (const path of [...paths, "src", "tests"].sort()) {
    const target = await safePath(root, join(root, path));
    const stat = await lstat(target).catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return undefined;
      throw error;
    });
    if (!stat) continue;
    if (stat.isDirectory() && ["src", "tests"].includes(path)) {
      facts.push({ path, digest: "directory", valid: true });
      continue;
    }
    if (!stat.isFile() || stat.size > 1024 * 1024) {
      facts.push({ path, digest: "unsupported", valid: false });
      continue;
    }
    const file = await open(target, "r");
    try {
      const buffer = Buffer.alloc(stat.size + 1);
      const { bytesRead } = await file.read(buffer);
      if (bytesRead !== stat.size)
        throw new Error("Evidence changed during scan");
      const bytes = buffer.subarray(0, bytesRead);
      let valid = true;
      if (path.endsWith(".json")) {
        try {
          const data = JSON.parse(bytes.toString());
          valid = !!data && typeof data === "object" && !Array.isArray(data);
        } catch {
          valid = false;
        }
      }
      facts.push({
        path,
        digest: createHash("sha256").update(bytes).digest("hex"),
        valid,
      });
    } finally {
      await file.close();
    }
  }
  const changes = await gitChanges(root);
  if (changes !== undefined)
    facts.push({
      path: "Git status",
      digest: createHash("sha256").update(changes).digest("hex"),
      valid: true,
    });
  return facts;
}

async function gitChanges(root: string) {
  try {
    const result = await promisify(execFile)(
      "git",
      [
        "-c",
        "core.fsmonitor=false",
        "-c",
        "core.untrackedCache=false",
        "--no-optional-locks",
        "status",
        "--porcelain=v1",
        "--untracked-files=normal",
        "--ignore-submodules=all",
        "--",
        ".",
        ":(exclude).contextant",
      ],
      { cwd: root, timeout: 5000, maxBuffer: 65536, windowsHide: true },
    );
    return result.stdout.trimEnd();
  } catch {
    return undefined;
  }
}
export async function buildHandoff(root: string, objective = "", summary = "") {
  await safePath(root);
  const changes = await gitChanges(root);
  const files =
    changes === undefined ? "Git unavailable" : changes || "No changes";
  const sections = [
    ["Objective", objective],
    ["Completed", summary],
    ["Current Status", ""],
    ["Modified Files", files],
    ["Decisions", ""],
    ["Known Issues", ""],
    ["Next Steps", ""],
  ];
  const markdown =
    sections
      .map(
        ([title, value]) => "## " + title + "\n\n" + (value || "Not supplied"),
      )
      .join("\n\n") + "\n";
  if (scanSecrets(markdown).length)
    throw new Error("Secret detected in handoff");
  return markdown;
}
