import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import {
  collectBackup,
  createDashboardAuthStore,
  createProjectArchive,
  verifyDashboardPassword,
} from "../src/index.js";
import { archiveText } from "./archive-fixture.js";

let root: string;
const password = "test only long password";

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "anything2context-auth-store-"));
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

it("writes private versioned state and rejects competing updates to an obsolete revision", async () => {
  const first = createDashboardAuthStore(root);
  const second = createDashboardAuthStore(root);
  const initial = await first.read();
  await first.setPassword(initial, password);
  const state = await second.read();
  expect(state.schema_version).toBe(1);
  expect(await verifyDashboardPassword(state, password)).toBe(true);
  if (process.platform === "win32") {
    const result = execFileSync("powershell.exe", [
      "-NoProfile", "-NonInteractive", "-Command", `
$ErrorActionPreference = 'Stop'
$user = [Security.Principal.WindowsIdentity]::GetCurrent().User
$acl = [IO.Directory]::GetAccessControl($env:A2C_TEST_AUTH_DIR)
$rules = $acl.GetAccessRules($true, $true, [Security.Principal.SecurityIdentifier])
if ($acl.GetOwner([Security.Principal.SecurityIdentifier]) -ne $user -or !$acl.AreAccessRulesProtected -or $rules.Count -ne 1 -or $rules[0].IdentityReference -ne $user) {
  throw 'Expected an owner-only ACL'
}
`,
    ], { encoding: "utf8", env: { ...process.env, A2C_TEST_AUTH_DIR: join(root, "private", "dashboard-auth") } });
    expect(result.trim()).toBe("");
  }
  const updates = await Promise.allSettled([
    first.update(state, { sessionMinutes: 30 }),
    second.update(state, { sessionMinutes: 60 }),
  ]);
  expect(updates.map((result) => result.status).sort()).toEqual([
    "fulfilled",
    "rejected",
  ]);
  expect(updates.find((result) => result.status === "rejected")).toMatchObject({
    reason: { status: 409 },
  });
  expect([30, 60]).toContain((await first.read()).sessionMinutes);
  await first.setPassword(await first.read(), password);
  expect((await first.read()).password?.salt).not.toBe(state.password?.salt);
}, 20_000);

it("fails closed for unreadable or invalid state instead of silently disabling authentication", async () => {
  const store = createDashboardAuthStore(root);
  await store.setPassword(await store.read(), password);
  const file = join(root, "private", "dashboard-auth", "auth.json");
  await writeFile(file, '{"schema_version":2}');
  await expect(store.read()).rejects.toThrow("Invalid dashboard auth state");
}, 20_000);

it("does not create dashboard auth state within a Git worktree", async () => {
  await mkdir(join(root, ".git"));
  const store = createDashboardAuthStore(join(root, ".a2c"));
  await expect(store.setPassword(await store.read(), password)).rejects.toThrow(
    "outside the Git worktree",
  );
  expect((await store.read()).enabled).toBe(false);
}, 20_000);

it("keeps authentication state outside portable backups and project exports", async () => {
  const home = join(root, ".a2c");
  const store = createDashboardAuthStore(home);
  await store.setPassword(await store.read(), password);
  const { password: record } = await store.read();
  await mkdir(home, { recursive: true });
  await writeFile(join(home, "preferences.md"), "# Safe preferences");
  const backup = await collectBackup(
    home,
    { type: "full", includeEnhancementHistory: true },
    "0.0.0",
  );
  const projectArchive = await createProjectArchive(root, {
    includeEnhancementHistory: true,
    mode: "context",
  });
  for (const zip of [backup.archive(), projectArchive.zip]) {
    const archive = archiveText(zip);
    expect(Object.keys(archive)).not.toEqual([]);
    for (const path of Object.keys(archive))
      expect(path).not.toMatch(/dashboard-auth|auth\.json|write\.lock/);
    expect(Object.values(archive).join("\n")).not.toContain(record!.hash);
  }
}, 20_000);
