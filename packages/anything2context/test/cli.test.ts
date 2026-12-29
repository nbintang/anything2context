import { spawnSync } from "node:child_process";
import {
  mkdtempSync,
  readFileSync,
  realpathSync,
  existsSync,
  mkdirSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { archiveText } from "../../storage/test/archive-fixture.js";
import { fileURLToPath } from "node:url";
import { beforeEach, expect, it } from "vitest";
import manifest from "../package.json" with { type: "json" };

const entry = fileURLToPath(new URL("../dist/cli.js", import.meta.url));
let userHome: string;

beforeEach(() => {
  userHome = mkdtempSync(join(tmpdir(), "anything2context-home-"));
});

function runCli(
  args: string[],
  cwd?: string,
  input?: string,
  nodeArgs: string[] = [],
) {
  return spawnSync(process.execPath, [...nodeArgs, entry, ...args], {
    encoding: "utf8",
    cwd,
    input,
    timeout: 5_000,
    env: {
      ...process.env,
      A2C_HOME: join(userHome, ".a2c"),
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

it("previews native instructions without writing and exports them separately", () => {
  const project = join(userHome, "repo");
  const draft = join(userHome, "draft.md");
  const zip = join(userHome, "instructions.zip");
  mkdirSync(project);
  expect(runCli(["init"], project).status).toBe(0);
  const file = join(project, "AGENTS.md");
  writeFileSync(file, "# Before\n");
  writeFileSync(draft, "# After\n");
  const preview = runCli(["instructions", "edit", "AGENTS.md", draft, "--dry-run"], project);
  expect(preview.status, preview.stderr).toBe(0);
  expect(JSON.parse(preview.stdout).diff).toContain("+# After");
  expect(readFileSync(file, "utf8")).toBe("# Before\n");
  const exported = runCli(["export", "--instructions-only", "--output", zip], project);
  expect(exported.status, exported.stderr).toBe(0);
  expect(archiveText(readFileSync(zip))).toEqual({ "AGENTS.md": "# Before\n" });
});

it("prints usage with --help", () => {
  const result = runCli(["--help"]);

  expect(result.status).toBe(0);
  expect(result.stdout).toMatch(/^Usage: a2c/m);
  expect(result.stdout).toMatch(/^  ui\s/m);
  expect(result.stdout).not.toMatch(/^  import\s/m);
});

it("prints nested help and accepts the legacy version flag", () => {
  const help = runCli(["backup", "project", "--help"]);
  expect(help.status).toBe(0);
  expect(help.stdout).toMatch(/^Usage: a2c backup project .*\[id-or-name\]/m);
  expect(help.stdout).toContain("--dry-run");
  const version = runCli(["profile", "use", "-v"]);
  expect(version.status).toBe(0);
  expect(version.stdout.trim()).toBe(manifest.version);
});

it("validates nested operands and conflicting options", () => {
  const missing = runCli(["backup", "inspect"]);
  expect(missing.status).toBe(1);
  expect(missing.stderr).toContain("missing required argument 'zip'");

  const recover = runCli(["restore", "recover", "journal-id"]);
  expect(recover.status).toBe(1);
  expect(recover.stderr).toContain("--apply <id>");

  for (const args of [
    ["restore", "archive.zip", "--merge", "--replace"],
    ["export", "--context-only", "--skills-only"],
    ["status", "--global", "--project-only"],
  ]) {
    const conflict = runCli(args);
    expect(conflict.status).toBe(1);
    expect(conflict.stderr).toContain("cannot be used with");
  }
});

it("uses a leading global option and keeps piped backup preview as JSON", () => {
  const result = runCli(
    ["--home", userHome, "backup", "--dry-run", "full"],
    userHome,
  );
  expect(result.status).toBe(0);
  expect(JSON.parse(result.stdout)).toMatchObject({ backup_type: "full" });
  expect(result.stderr).toBe("");
  expect(existsSync(join(userHome, "anything2context-backup.zip"))).toBe(false);
});

it("previews and applies YAML to TOML migration through the CLI", () => {
  const home = join(userHome, ".a2c");
  mkdirSync(home);
  const original = "schema_version: 1\ninherit_global: false\n";
  const yaml = join(home, "config.yaml");
  const toml = join(home, "config.toml");
  writeFileSync(yaml, original);
  const command = ["migrate", "--toml", "--global"];
  const preview = runCli(command);
  expect(preview.status).toBe(0);
  expect(existsSync(toml)).toBe(false);
  const { token } = JSON.parse(preview.stdout);
  expect(runCli([...command, "--apply", token]).status).toBe(0);
  expect(readFileSync(toml, "utf8")).toContain("inherit_global = false");
  expect(readFileSync(yaml, "utf8")).toBe(original);
});

it("creates, inspects and restores a backup through the bundled CLI", () => {
  const source = join(userHome, "source");
  const target = join(userHome, "target");
  const zip = join(userHome, "backup.zip");
  expect(runCli(["setup", "--home", source]).status).toBe(0);
  expect(
    runCli(["backup", "full", "--home", source, "--output", zip]).status,
  ).toBe(0);

  const inspection = runCli(["backup", "inspect", zip]);
  expect(inspection.status).toBe(0);
  expect(JSON.parse(inspection.stdout)).toMatchObject({
    manifest: { backup_type: "full" },
    legacy: false,
  });

  const restore = ["restore", zip, "--home", target, "--merge"];
  const preview = runCli([...restore, "--dry-run"]);
  expect(preview.status).toBe(0);
  const { token, canApply } = JSON.parse(preview.stdout);
  expect(canApply).toBe(true);
  expect(existsSync(join(target, "config.toml"))).toBe(false);

  const applied = runCli([...restore, "--apply", token]);
  expect(applied.status).toBe(0);
  expect(existsSync(join(target, "config.toml"))).toBe(true);
});

it("rejects piped and positional dashboard passwords without displaying them", () => {
  const secret = "example password input";
  const piped = runCli(["auth", "set-password"], userHome, secret + "\n");
  expect(piped.status).toBe(1);
  expect(piped.stderr).toContain(
    "Password input requires an interactive terminal.",
  );
  expect(piped.stdout + piped.stderr).not.toContain(secret);

  for (const extra of [secret, "--password=" + secret]) {
    const invalid = runCli(["auth", "set-password", extra], userHome);
    expect(invalid.status).toBe(1);
    expect(invalid.stderr).toContain("Passwords are read from the terminal.");
    expect(invalid.stdout + invalid.stderr).not.toContain(secret);
  }
});

it("cancels a Clack password prompt on Ctrl+C without saving credentials", () => {
  // Clack uses readline keypress events. Simulate terminal capabilities over
  // the subprocess pipes so CI can drive the bundled prompt on all platforms.
  const terminal = `
    delete process.env.CI;
    process.stdin.isTTY = true;
    process.stdin.setRawMode = () => process.stdin;
    process.stderr.isTTY = true;
  `;
  const result = runCli(["auth", "set-password"], userHome, "\u0003", [
    "--import",
    "data:text/javascript," + encodeURIComponent(terminal),
  ]);
  expect(result.status).toBe(0);
  expect(result.stdout).toBe("");
  expect(result.stderr).toContain("Password input cancelled.");

  const status = runCli(["auth", "status"], userHome);
  expect(status.status).toBe(0);
  expect(status.stdout).toContain("Password: unset");
});

it("rejects the retired instruction import command", () => {
  const result = runCli(["import"]);
  expect(result.status).toBe(1);
  expect(result.stderr).toContain("Perintah tidak dikenal: import");
});

it.each(["abc", "65536", "1.5"])("rejects invalid UI port %s", (port) => {
  const result = runCli(["ui", "--port", port]);
  expect(result.status).toBe(1);
  expect(result.stderr).toContain("Port harus berupa bilangan bulat");
});

it("prints usage and fails with no args", () => {
  const result = runCli([]);

  expect(result.status).toBe(1);
  expect(result.stdout).toMatch(/^Usage: a2c/m);
});

it("rejects unrecognized commands", () => {
  const result = runCli(["bogus"]);

  expect(result.status).toBe(1);
  expect(result.stderr + result.stdout).toMatch(/tidak dikenal/);
});

it("records project initialization and successful validation from the CLI", () => {
  const dir = join(userHome, "project");
  mkdirSync(dir);
  expect(runCli(["init"], dir).status).toBe(0);
  expect(runCli(["init"], dir).status).toBe(0);
  expect(runCli(["lint"], dir).status).toBe(0);
  writeFileSync(join(dir, ".a2c", "project.md"), "---\n");
  expect(runCli(["lint"], dir).status).toBe(1);
  const history = JSON.parse(
    readFileSync(
      join(userHome, ".a2c", "private", "workspace-activity.json"),
      "utf8",
    ),
  );
  expect(history.entries).toMatchObject([
    { kind: "validation-completed", project: { name: "project" } },
    { kind: "project-initialized", project: { name: "project" } },
  ]);
});

it("setup uses the user home from any cwd without changing the project", () => {
  const dir = mkdtempSync(join(tmpdir(), "anything2context-init-"));
  writeFileSync(join(dir, ".gitignore"), "keep\n");
  const result = runCli(["setup"], dir);

  expect(result.status).toBe(0);
  const contextPath = join(userHome, ".a2c", "context", "preferences.md");
  expect(existsSync(contextPath)).toBe(false);
  expect(existsSync(join(userHome, ".a2c", "projects.toml"))).toBe(true);
  expect(existsSync(join(dir, ".a2c"))).toBe(false);
  expect(readFileSync(join(dir, ".gitignore"), "utf8")).toBe("keep\n");
  const another = mkdtempSync(join(tmpdir(), "anything2context-another-"));
  expect(runCli(["setup"], another).stdout).toContain("Sudah ada");
  expect(existsSync(join(another, ".a2c"))).toBe(false);
});

it("init does not overwrite an existing context file", () => {
  const dir = mkdtempSync(join(tmpdir(), "anything2context-init-"));
  mkdirSync(join(dir, "global"), { recursive: true });
  const contextPath = join(dir, "global", "context.md");
  writeFileSync(contextPath, "custom\n");

  const result = runCli(["setup", "--home", dir]);

  expect(result.status).toBe(0);
  expect(readFileSync(contextPath, "utf8")).toBe("custom\n");
});

it("initializes a project, resolves nested scopes, and resolves global context", () => {
  const dir = mkdtempSync(join(tmpdir(), "anything2context-project-"));
  expect(runCli(["setup"], dir).status).toBe(0);
  expect(runCli(["init"], dir).status).toBe(0);
  expect(existsSync(join(dir, ".a2c", "project.md"))).toBe(true);
  expect(existsSync(join(dir, ".a2c", "context"))).toBe(false);
  expect(existsSync(join(dir, ".a2c", "skills"))).toBe(false);
  const nested = join(dir, "src", "nested");
  mkdirSync(nested, { recursive: true });
  const resolution = runCli(["resolve"], nested);
  expect(resolution.status).toBe(0);
  expect(resolution.stdout).not.toContain("Global Context");
  const global = runCli(["resolve", "--global"], nested);
  expect(global.status).toBe(0);
  expect(global.stdout).not.toContain("Project Context");
  expect(resolution.stdout).toContain("Project Context");
  expect(runCli(["resolve", "--project-only"], nested).stdout).not.toContain(
    "Global Context",
  );
  expect(runCli(["export"], nested).status).toBe(0);
  expect(
    Object.keys(
      archiveText(readFileSync(join(nested, basename(dir) + "-context.zip"))),
    ),
  ).toEqual([".a2c/project.md"]);
  expect(existsSync(join(dir, "AGENTS.md"))).toBe(false);
  expect(existsSync(join(nested, "AGENTS.md"))).toBe(false);
  expect(JSON.parse(runCli(["projects"], nested).stdout)).toContain(
    realpathSync.native(dir),
  );
  expect(runCli(["export", "--global"], nested).status).toBe(1);
});

it("exports project Markdown to an explicit ZIP, never overwrites, and leaves agent files alone", () => {
  const root = mkdtempSync(join(tmpdir(), "anything2context-export-"));
  const output = join(userHome, "project.zip");
  expect(runCli(["init"], root).status).toBe(0);
  writeFileSync(join(root, "AGENTS.md"), "# Existing instructions\n");
  writeFileSync(join(root, "README.md"), "# README\n");
  const large =
    "# Detailed notes\n" + "Project reference data.\n".repeat(10_000);
  writeFileSync(join(root, "details.md"), large);
  writeFileSync(
    join(root, "personal.md"),
    "---\nvisibility: private\n---\nPrivate notes\n",
  );
  expect(
    runCli(["export", "--dir", root, "--output", output], userHome).status,
  ).toBe(0);
  const bytes = readFileSync(output);
  const entries = archiveText(bytes);
  expect(Object.keys(entries).sort()).toEqual([
    ".a2c/project.md",
    "AGENTS.md",
    "README.md",
    "details.md",
    "personal.md",
  ]);
  expect(entries["details.md"]).toBe(large);
  expect(entries["AGENTS.md"]).toBe("# Existing instructions\n");
  const repeated = runCli(["export", "--output", output], root);
  expect(repeated.status).toBe(1);
  expect(repeated.stderr).toContain("ZIP already exists");
  expect(readFileSync(output)).toEqual(bytes);
  expect(readFileSync(join(root, "AGENTS.md"), "utf8")).toBe(
    "# Existing instructions\n",
  );
  expect(existsSync(join(root, "CLAUDE.md"))).toBe(false);

  expect(entries["personal.md"]).toContain("Private notes");
});

it("exports safe Markdown and warns about files with possible secrets", () => {
  const dir = mkdtempSync(join(tmpdir(), "anything2context-secret-"));
  expect(runCli(["init"], dir).status).toBe(0);
  writeFileSync(
    join(dir, "leak.md"),
    'api_key = "sk-proj-abcdefghijklmnopqrstuvwxyz123456"',
  );
  const result = runCli(["export"], dir);
  expect(result.status).toBe(0);
  expect(result.stderr).toContain(
    "Skipped 1 Markdown file with possible secrets.",
  );
  expect(result.stderr).not.toContain("sk-proj-");
  const files = archiveText(
    readFileSync(join(dir, basename(dir) + "-context.zip")),
  );
  expect(files[".a2c/project.md"]).toBeDefined();
  expect(files["leak.md"]).toBeUndefined();
});

it.each(["--output", "--output=", "--dir", "--dir=", "--home", "--home="])(
  "requires a value for %s",
  (option) => {
    const result = runCli(["export", option], userHome);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("Nilai diperlukan");
  },
);

it("rejects retired adapter targets", () => {
  const result = runCli(["export", "--targets", "agents-md"], userHome);
  expect(result.status).toBe(1);
  expect(result.stderr).toContain("Argumen tidak dikenal: --targets");
});

it("persists a worktree profile and supports a one-off override", () => {
  const root = join(userHome, "worktree");
  mkdirSync(root);
  expect(runCli(["init"], root).status).toBe(0);
  expect(runCli(["profile", "use", "debugging"], root).status).toBe(0);
  expect(JSON.parse(runCli(["profile"], root).stdout).active).toBe("debugging");
  expect(
    JSON.parse(runCli(["profile", "--profile", "testing"], root).stdout).active,
  ).toBe("testing");
  expect(JSON.parse(runCli(["profile"], root).stdout).active).toBe("debugging");
  expect(runCli(["profile", "use", "missing"], root).status).toBe(1);
});

it("previews and applies the legacy directory migration with a reviewed token", () => {
  const project = mkdtempSync(join(userHome, "project-"));
  mkdirSync(join(project, ".contextant"));
  writeFileSync(join(project, ".contextant", "project.md"), "# Old context");
  const migration = ["migrate", "--dir", project];
  const dry = runCli([...migration, "--dry-run"]);
  expect(dry.status).toBe(0);
  expect(existsSync(join(project, ".a2c"))).toBe(false);

  const preview = JSON.parse(dry.stdout);
  expect(preview.status).toBe("ready");
  expect(runCli([...migration, "--apply", preview.token]).status).toBe(0);
  expect(readFileSync(join(project, ".a2c", "project.md"), "utf8")).toBe(
    "# Old context",
  );
  expect(existsSync(join(project, ".contextant", "project.md"))).toBe(true);
}, 15_000);
