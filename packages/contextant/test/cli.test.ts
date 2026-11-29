import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import manifest from "../package.json" with { type: "json" };

const entry = fileURLToPath(new URL("../src/cli/index.ts", import.meta.url));

it("prints the package version", () => {
  const result = spawnSync(process.execPath, [entry, "--version"], {
    encoding: "utf8",
  });

  expect(result.status).toBe(0);
  expect(result.stdout.trim()).toBe(manifest.version);
});

it("prints usage with no args or --help", () => {
  for (const args of [[], ["--help"]]) {
    const result = spawnSync(process.execPath, [entry, ...args], {
      encoding: "utf8",
    });

    expect(result.status).toBe(0);
    expect(result.stdout).toMatch(/^Usage: contextant/);
  }
});

it("rejects unrecognized commands", () => {
  const result = spawnSync(process.execPath, [entry, "init"], {
    encoding: "utf8",
  });

  expect(result.status).toBe(1);
  expect(result.stderr).toMatch(/^Usage: contextant/);
});
