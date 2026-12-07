import { spawnSync } from "node:child_process";
import {
  mkdtempSync,
  readFileSync,
  existsSync,
  mkdirSync,
  rmdirSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import manifest from "../package.json" with { type: "json" };

const entry = fileURLToPath(new URL("../dist/cli.js", import.meta.url));

function runCli(args: string[], cwd?: string, input?: string) {
  return spawnSync(process.execPath, [entry, ...args], {
    encoding: "utf8",
    cwd,
    input,
    timeout: 5_000,
  });
}

it("prints the package version", () => {
  const result = runCli(["--version"]);

  expect(result.status).toBe(0);
  expect(result.stdout.trim()).toBe(manifest.version);
});

it("prints usage with --help", () => {
  const result = runCli(["--help"]);

  expect(result.status).toBe(0);
  expect(result.stdout).toMatch(/^Usage: contextant/);
  expect(result.stdout).toMatch(/^  ui\s/m);
});

it.each(["abc", "65536", "1.5"])("rejects invalid UI port %s", (port) => {
  const result = runCli(["ui", "--port", port]);
  expect(result.status).toBe(1);
  expect(result.stderr).toContain("Port harus berupa bilangan bulat");
});

it("prints usage and fails with no args", () => {
  const result = runCli([]);

  expect(result.status).toBe(1);
  expect(result.stdout).toMatch(/^Usage: contextant/);
});

it("rejects unrecognized commands", () => {
  const result = runCli(["bogus"]);

  expect(result.status).toBe(1);
  expect(result.stderr + result.stdout).toMatch(/tidak dikenal/);
});

it("init creates .contextant/context.md and updates .gitignore", () => {
  const dir = mkdtempSync(join(tmpdir(), "contextant-init-"));
  const result = runCli(["init", "--dir", dir]);

  expect(result.status).toBe(0);
  const contextPath = join(dir, ".contextant", "context.md");
  expect(existsSync(contextPath)).toBe(true);
  const content = readFileSync(contextPath, "utf8");
  expect(content).toMatch(/^---\n/);
  expect(content).toContain("schema_version: 1");
  expect(readFileSync(join(dir, ".gitignore"), "utf8")).toContain(
    ".contextant/",
  );
});

it("init does not overwrite an existing context file", () => {
  const dir = mkdtempSync(join(tmpdir(), "contextant-init-"));
  mkdirSync(join(dir, ".contextant"), { recursive: true });
  const contextPath = join(dir, ".contextant", "context.md");
  writeFileSync(contextPath, "custom\n");

  const result = runCli(["init", "--dir", dir]);

  expect(result.status).toBe(0);
  expect(readFileSync(contextPath, "utf8")).toBe("custom\n");
});

it("export writes AGENTS.md, CLAUDE.md and cursor rules with --yes", () => {
  const dir = mkdtempSync(join(tmpdir(), "contextant-export-"));
  mkdirSync(join(dir, ".contextant"), { recursive: true });
  writeFileSync(
    join(dir, ".contextant", "context.md"),
    `---
id: demo
type: context
scope: project
visibility: private
schema_version: 1
updated_at: "2026-12-07"
---

# Demo

Hello agent.
`,
  );

  const result = runCli(["export", "--dir", dir, "--yes"]);

  expect(result.status).toBe(0);
  expect(result.stdout).toContain("AGENTS.md");
  expect(existsSync(join(dir, "AGENTS.md"))).toBe(true);
  expect(existsSync(join(dir, "CLAUDE.md"))).toBe(true);
  expect(existsSync(join(dir, ".cursor", "rules", "demo.mdc"))).toBe(true);
  expect(readFileSync(join(dir, "AGENTS.md"), "utf8")).toContain(
    "Hello agent.",
  );
});

it("export aborts when secrets are detected", () => {
  const dir = mkdtempSync(join(tmpdir(), "contextant-secret-"));
  mkdirSync(join(dir, ".contextant"), { recursive: true });
  writeFileSync(
    join(dir, ".contextant", "leak.md"),
    `---
id: leak
type: context
scope: project
visibility: private
schema_version: 1
updated_at: "2026-12-07"
---

api_key = "sk-proj-abcdefghijklmnopqrstuvwxyz123456"
`,
  );

  const result = runCli(["export", "--dir", dir, "--yes"]);

  expect(result.status).toBe(1);
  expect(result.stderr).toMatch(/Secret terdeteksi/);
  expect(existsSync(join(dir, "AGENTS.md"))).toBe(false);
});

it("export reports no changes when run twice", () => {
  const dir = mkdtempSync(join(tmpdir(), "contextant-reexport-"));
  mkdirSync(join(dir, ".contextant"), { recursive: true });
  writeFileSync(
    join(dir, ".contextant", "context.md"),
    `---
id: demo
type: context
scope: project
visibility: private
schema_version: 1
updated_at: "2026-12-07"
---

# Demo
`,
  );

  expect(runCli(["export", "--dir", dir, "--yes"]).status).toBe(0);
  const second = runCli(["export", "--dir", dir, "--yes"]);
  expect(second.status).toBe(0);
  expect(second.stdout).toContain("Tidak ada perubahan");
});

it("exports in an existing project and confirms before overwriting", () => {
  const dir = mkdtempSync(join(tmpdir(), "contextant-existing-"));
  const agents = join(dir, "AGENTS.md");
  const old = "# Existing instructions\n";
  writeFileSync(agents, old);
  writeFileSync(join(dir, "README.md"), "# README\n");
  expect(runCli(["init"], dir).status).toBe(0);
  const args = ["export", "--targets", "agents-md"];

  const declined = runCli(args, dir, "n\n");
  expect(declined.stdout).toContain("-# Existing instructions");
  expect(declined.stdout).toContain("[y/N]");
  expect(declined.status).toBe(1);
  expect(readFileSync(agents, "utf8")).toBe(old);

  expect(runCli(args, dir, "y\n").status).toBe(0);
  expect(readFileSync(agents, "utf8")).toContain("# Project Context");
  expect(readFileSync(join(dir, "README.md"), "utf8")).toBe("# README\n");
  expect(existsSync(join(dir, "CLAUDE.md"))).toBe(false);
});

it("can retry export after removing an invalid destination", () => {
  const dir = mkdtempSync(join(tmpdir(), "contextant-retry-"));
  const claude = join(dir, "CLAUDE.md");
  expect(runCli(["init"], dir).status).toBe(0);
  mkdirSync(claude);
  expect(runCli(["export", "--yes"], dir).status).toBe(1);
  expect(existsSync(join(dir, "AGENTS.md"))).toBe(false);
  rmdirSync(claude);
  expect(runCli(["export", "--yes"], dir).status).toBe(0);
  expect(readFileSync(claude, "utf8")).toContain("# Project Context");
});

it.each([
  ["--targets"],
  ["--targets="],
  ["--targets=,"],
  ["--dir"],
  ["--dir="],
])("rejects %s without a value before writing", (option) => {
  const dir = mkdtempSync(join(tmpdir(), "contextant-options-"));
  expect(runCli(["init"], dir).status).toBe(0);
  const result = runCli(["export", "--yes", option], dir);
  expect(result.status).toBe(1);
  expect(result.stderr).toContain("Nilai diperlukan");
  expect(existsSync(join(dir, "AGENTS.md"))).toBe(false);
});
