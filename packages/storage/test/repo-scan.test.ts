import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it, expect } from "vitest";
import { scanRepository, buildHandoff } from "../src/index.js";
it("scans bounded named repository evidence and builds an offline handoff", async () => {
  const root = await mkdtemp(join(tmpdir(), "contextant-builder-"));
  try {
    await mkdir(join(root, ".github/workflows"), { recursive: true });
    for (const path of [
      "pyproject.toml",
      "Dockerfile",
      "pnpm-lock.yaml",
      ".github/workflows/check.yml",
      "unknown.txt",
    ])
      await writeFile(join(root, path), "fixture");
    await writeFile(join(root, "package.json"), "{");
    const facts = await scanRepository(root);
    expect(facts.map((f) => f.path)).toEqual([
      ".github/workflows/check.yml",
      "Dockerfile",
      "package.json",
      "pnpm-lock.yaml",
      "pyproject.toml",
    ]);
    expect(facts.find((f) => f.path === "package.json")?.valid).toBe(false);
    expect(await buildHandoff(root)).toContain("Git unavailable");
    execFileSync("git", ["init", "-q"], { cwd: root });
    const withGit = await scanRepository(root);
    expect(withGit.some((f) => f.path === "Git status")).toBe(true);
    expect(await buildHandoff(root, "Ship", "Checked")).toContain(
      "?? Dockerfile",
    );
    await expect(
      buildHandoff(root, "task", "password=not-for-export"),
    ).rejects.toThrow("Secret");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
