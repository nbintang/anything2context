import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it, expect } from "vitest";
import { buildHandoff } from "../src/index.js";
it("builds an offline handoff with Git status when available", async () => {
  const root = await mkdtemp(join(tmpdir(), "anything2context-handoff-"));
  try {
    expect(await buildHandoff(root)).toContain("Git unavailable");
    execFileSync("git", ["init", "-q"], { cwd: root });
    await writeFile(join(root, "Dockerfile"), "fixture");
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
