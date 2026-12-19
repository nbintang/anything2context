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
import { beforeEach, expect, it } from "vitest";
import manifest from "../package.json" with { type: "json" };

const entry = fileURLToPath(new URL("../dist/cli.js", import.meta.url));
let userHome: string;

beforeEach(() => {
  userHome = mkdtempSync(join(tmpdir(), "contextant-home-"));
});

function runCli(args: string[], cwd?: string, input?: string) {
  return spawnSync(process.execPath, [entry, ...args], {
    encoding: "utf8",
    cwd,
    input,
    timeout: 5_000,
    env: {
      ...process.env,
      CONTEXTANT_HOME: join(userHome, ".contextant"),
      HOME: userHome,
      USERPROFILE: userHome,
    },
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

it("setup uses the user home from any cwd without changing the project", () => {
  const dir = mkdtempSync(join(tmpdir(), "contextant-init-"));
  writeFileSync(join(dir, ".gitignore"), "keep\n");
  const result = runCli(["setup"], dir);

  expect(result.status).toBe(0);
  const contextPath = join(
    userHome,
    ".contextant",
    "context",
    "preferences.md",
  );
  expect(existsSync(contextPath)).toBe(true);
  const content = readFileSync(contextPath, "utf8");
  expect(content).toMatch(/^---\n/);
  expect(content).toContain("schema_version: 1");
  expect(content).toContain("scope: global");
  expect(existsSync(join(dir, ".contextant"))).toBe(false);
  expect(readFileSync(join(dir, ".gitignore"), "utf8")).toBe("keep\n");
  const another = mkdtempSync(join(tmpdir(), "contextant-another-"));
  expect(runCli(["setup"], another).stdout).toContain("Sudah ada");
  expect(existsSync(join(another, ".contextant"))).toBe(false);
});

it("init does not overwrite an existing context file", () => {
  const dir = mkdtempSync(join(tmpdir(), "contextant-init-"));
  mkdirSync(join(dir, "global"), { recursive: true });
  const contextPath = join(dir, "global", "context.md");
  writeFileSync(contextPath, "custom\n");

  const result = runCli(["setup", "--home", dir]);

  expect(result.status).toBe(0);
  expect(readFileSync(contextPath, "utf8")).toBe("custom\n");
});

it("initializes a project, resolves nested scopes, and excludes private global context", () => {
  const dir = mkdtempSync(join(tmpdir(), "contextant-project-"));
  expect(runCli(["setup"], dir).status).toBe(0);
  expect(runCli(["init"], dir).status).toBe(0);
  expect(existsSync(join(dir, ".contextant", "context", "project.md"))).toBe(
    true,
  );
  const nested = join(dir, "src", "nested");
  mkdirSync(nested, { recursive: true });
  const resolution = runCli(["resolve"], nested);
  expect(resolution.status).toBe(0);
  expect(resolution.stdout).toContain("Global Context");
  expect(resolution.stdout).toContain("Project Context");
  expect(runCli(["resolve", "--project-only"], nested).stdout).not.toContain(
    "Global Context",
  );
  expect(runCli(["export", "--yes"], nested).status).toBe(0);
  expect(readFileSync(join(dir, "AGENTS.md"), "utf8")).not.toContain(
    "personal preferences",
  );
  expect(existsSync(join(nested, "AGENTS.md"))).toBe(false);
  expect(runCli(["projects"], nested).stdout).toContain(
    dir.replaceAll("\\", "\\\\"),
  );
  expect(runCli(["export", "--global", "--yes"], nested).status).toBe(1);
});

it("export writes AGENTS.md, CLAUDE.md and cursor rules with --yes", () => {
  const dir = mkdtempSync(join(tmpdir(), "contextant-export-"));
  mkdirSync(join(userHome, ".contextant", "global"), { recursive: true });
  writeFileSync(
    join(userHome, ".contextant", "global", "context.md"),
    `---
id: demo
type: context
scope: global
visibility: private
schema_version: 1
updated_at: "2026-12-07"
---

# Demo

Hello agent.
`,
  );

  const result = runCli(["export", "--include-private", "--dir", dir, "--yes"]);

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
  mkdirSync(join(userHome, ".contextant", "global"), { recursive: true });
  writeFileSync(
    join(userHome, ".contextant", "global", "leak.md"),
    `---
id: leak
type: context
scope: global
visibility: private
schema_version: 1
updated_at: "2026-12-07"
---

api_key = "sk-proj-abcdefghijklmnopqrstuvwxyz123456"
`,
  );

  const result = runCli(["export", "--include-private", "--dir", dir, "--yes"]);

  expect(result.status).toBe(1);
  expect(result.stderr).toMatch(/Secret terdeteksi/);
  expect(existsSync(join(dir, "AGENTS.md"))).toBe(false);
});

it("exports the same global source into different projects and ignores unrelated sources", () => {
  const first = mkdtempSync(join(tmpdir(), "contextant-first-"));
  const second = mkdtempSync(join(tmpdir(), "contextant-second-"));
  expect(runCli(["setup"], first).status).toBe(0);
  // No local project in this global-only case.
  for (const folder of ["projects/demo", "skills/demo"]) {
    const source = join(userHome, ".contextant", folder);
    mkdirSync(source, { recursive: true });
    writeFileSync(join(source, "notes.md"), "Not a global context document");
  }
  expect(runCli(["export", "--include-private", "--yes"], first).status).toBe(
    0,
  );
  expect(runCli(["export", "--include-private", "--yes"], second).status).toBe(
    0,
  );
  expect(readFileSync(join(first, "AGENTS.md"), "utf8")).toBe(
    readFileSync(join(second, "AGENTS.md"), "utf8"),
  );
  expect(existsSync(join(second, ".contextant"))).toBe(false);
});

it("supports an explicit source home separate from the export destination", () => {
  const source = mkdtempSync(join(tmpdir(), "contextant-source-"));
  const destination = mkdtempSync(join(tmpdir(), "contextant-destination-"));
  expect(runCli(["setup", "--home", source]).status).toBe(0);
  expect(
    runCli([
      "export",
      "--include-private",
      "--home",
      source,
      "--dir",
      destination,
      "--yes",
    ]).status,
  ).toBe(0);
  expect(existsSync(join(source, "context", "preferences.md"))).toBe(true);
  expect(existsSync(join(destination, "AGENTS.md"))).toBe(true);
  expect(existsSync(join(source, "AGENTS.md"))).toBe(false);
  expect(existsSync(join(userHome, ".contextant"))).toBe(false);
});

it("exports in an existing project and confirms before overwriting", () => {
  const dir = mkdtempSync(join(tmpdir(), "contextant-existing-"));
  const agents = join(dir, "AGENTS.md");
  const old = "# Existing instructions\n";
  writeFileSync(agents, old);
  writeFileSync(join(dir, "README.md"), "# README\n");
  expect(runCli(["setup"], dir).status).toBe(0);
  const args = ["export", "--include-private", "--targets", "agents-md"];

  const declined = runCli(args, dir, "n\n");
  expect(declined.stdout).toContain("# Existing instructions");
  expect(declined.stdout).toContain("[y/N]");
  expect(declined.status).toBe(1);
  expect(readFileSync(agents, "utf8")).toBe(old);

  expect(runCli(args, dir, "y\n").status).toBe(0);
  expect(readFileSync(agents, "utf8")).toContain("# Global Context");
  expect(readFileSync(join(dir, "README.md"), "utf8")).toBe("# README\n");
  expect(existsSync(join(dir, "CLAUDE.md"))).toBe(false);
});

it("can retry export after removing an invalid destination", () => {
  const dir = mkdtempSync(join(tmpdir(), "contextant-retry-"));
  const claude = join(dir, "CLAUDE.md");
  expect(runCli(["setup"], dir).status).toBe(0);
  mkdirSync(claude);
  expect(runCli(["export", "--include-private", "--yes"], dir).status).toBe(1);
  expect(existsSync(join(dir, "AGENTS.md"))).toBe(false);
  rmdirSync(claude);
  expect(runCli(["export", "--include-private", "--yes"], dir).status).toBe(0);
  expect(readFileSync(claude, "utf8")).toContain("# Global Context");
});

it.each([
  ["--targets"],
  ["--targets="],
  ["--targets=,"],
  ["--dir"],
  ["--dir="],
  ["--home"],
  ["--home="],
])("rejects %s without a value before writing", (option) => {
  const dir = mkdtempSync(join(tmpdir(), "contextant-options-"));
  expect(runCli(["setup"], dir).status).toBe(0);
  const result = runCli(["export", "--include-private", "--yes", option], dir);
  expect(result.status).toBe(1);
  expect(result.stderr).toContain("Nilai diperlukan");
  expect(existsSync(join(dir, "AGENTS.md"))).toBe(false);
});
it("persists a worktree profile and supports a one-off override", () => {
  const root = join(userHome, "worktree");
  mkdirSync(root);
  expect(runCli(["init"], root).status).toBe(0);
  expect(runCli(["profile","use","debugging"],root).status).toBe(0);
  expect(JSON.parse(runCli(["profile"],root).stdout).active).toBe("debugging");
  expect(JSON.parse(runCli(["profile","--profile","testing"],root).stdout).active).toBe("testing");
  expect(JSON.parse(runCli(["profile"],root).stdout).active).toBe("debugging");
  expect(runCli(["profile","use","missing"],root).status).toBe(1);
});
