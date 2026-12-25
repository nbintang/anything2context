import { execFile } from "node:child_process";
import { argon2, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { lstat, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { setTimeout } from "node:timers/promises";
import { promisify } from "node:util";
import {
  dashboardPasswordError,
  defaultSessionMinutes,
  validDashboardSecret,
  validSessionMinutes,
} from "@anything2context/core";
import { exists, safePath, writeFileAtomic } from "./files.js";

interface PasswordRecord {
  algorithm: "argon2id";
  salt: string;
  hash: string;
}

interface AuthState {
  schema_version: 1;
  revision: string;
  enabled: boolean;
  password: PasswordRecord | null;
  sessionMinutes: number;
}

const initial: AuthState = {
  schema_version: 1,
  revision: "",
  enabled: false,
  password: null,
  sessionMinutes: defaultSessionMinutes,
};

export class DashboardAuthError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 401 | 409 = 400,
  ) {
    super(message);
  }
}

function parseState(source: string): AuthState {
  let state: AuthState | null;
  try {
    state = JSON.parse(source);
  } catch {
    throw new Error("Invalid dashboard auth state.");
  }
  if (
    !state ||
    state.schema_version !== 1 ||
    !/^[0-9a-f-]{36}$/.test(state.revision) ||
    typeof state.enabled !== "boolean" ||
    !validSessionMinutes(state.sessionMinutes) ||
    !(
      state.password === null ||
      (state.password?.algorithm === "argon2id" &&
        /^[0-9a-f]{32}$/.test(state.password.salt) &&
        /^[0-9a-f]{64}$/.test(state.password.hash))
    )
  ) {
    throw new Error("Invalid dashboard auth state.");
  }
  return state;
}

const derive = promisify(argon2);

function hashPassword(password: string, salt: string) {
  return derive("argon2id", {
    message: password,
    nonce: Buffer.from(salt, "hex"),
    parallelism: 1,
    tagLength: 32,
    memory: 19_456,
    passes: 2,
  });
}

export async function verifyDashboardPassword(
  state: AuthState,
  candidate: unknown,
) {
  if (!state.password || !validDashboardSecret(candidate)) return false;
  const hash = await hashPassword(candidate, state.password.salt);
  return timingSafeEqual(hash, Buffer.from(state.password.hash, "hex"));
}

const run = promisify(execFile);
const windowsPermissions = `
$ErrorActionPreference = 'Stop'
$path = $env:A2C_AUTH_ACL_DIRECTORY
$identity = [Security.Principal.WindowsIdentity]::GetCurrent()
$user = $identity.User
$acl = [IO.Directory]::GetAccessControl($path)
$owner = $acl.GetOwner([Security.Principal.SecurityIdentifier])
# Elevated Windows tokens can create directories owned by BUILTIN\Administrators.
if ($owner -ne $user) {
  if ($owner.Value -ne 'S-1-5-32-544' -or $owner -ne $identity.Owner) { throw 'Unexpected auth directory owner' }
  $acl.SetOwner($user)
}
$acl.SetAccessRuleProtection($true, $false)
foreach ($rule in $acl.GetAccessRules($true, $false, [Security.Principal.SecurityIdentifier])) {
  $acl.RemoveAccessRuleSpecific($rule)
}
$rule = [Security.AccessControl.FileSystemAccessRule]::new($user, 'FullControl', 'ContainerInherit, ObjectInherit', 'None', 'Allow')
$acl.SetAccessRule($rule)
[IO.Directory]::SetAccessControl($path, $acl)
`;

export async function restrictPrivateDirectory(directory: string) {
  if (process.platform === "win32") {
    await run(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-Command", windowsPermissions],
      {
        windowsHide: true,
        env: { ...process.env, A2C_AUTH_ACL_DIRECTORY: directory },
      },
    );
  } else {
    const info = await lstat(directory);
    if (info.uid !== process.getuid?.() || (info.mode & 0o077) !== 0)
      throw new Error("Private state requires an owner-only directory.");
  }
}

export function createDashboardAuthStore(home: string) {
  const directory = join(home, "private", "dashboard-auth");
  const file = join(directory, "auth.json");
  const lock = join(directory, "write.lock");
  let permissionCheck: Promise<void> | undefined;

  async function checkHome() {
    for (let folder = resolve(home); ; folder = dirname(folder)) {
      if (await exists(join(folder, ".git")))
        throw new DashboardAuthError(
          "Use an Anything2Context home outside the Git worktree for dashboard authentication.",
        );
      if (folder === dirname(folder)) return;
    }
  }

  async function checkDirectory() {
    await safePath(home, directory);
    permissionCheck ??= restrictPrivateDirectory(directory).catch((error: unknown) => {
      permissionCheck = undefined;
      throw error;
    });
    await permissionCheck;
  }

  async function read(): Promise<AuthState> {
    await safePath(home, file);
    if (!(await exists(directory))) return { ...initial };
    await checkDirectory();
    if (!(await exists(file))) return { ...initial };
    const info = await lstat(file);
    if (
      !info.isFile() ||
      info.nlink !== 1 ||
      info.size > 4096 ||
      (process.platform !== "win32" &&
        (info.uid !== process.getuid?.() || (info.mode & 0o077) !== 0))
    )
      throw new Error("Dashboard auth state is not a private regular file.");
    return parseState(await readFile(file, "utf8"));
  }

  async function update(
    expected: AuthState,
    changes: Partial<
      Pick<AuthState, "password" | "enabled" | "sessionMinutes">
    >,
  ) {
    await safePath(home, file);
    await checkHome();
    await mkdir(directory, { recursive: true, mode: 0o700 });
    await checkDirectory();
    for (let attempt = 0; ; attempt++) {
      try {
        await writeFile(lock, "", { flag: "wx", mode: 0o600 });
        break;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
        if (attempt === 9)
          throw new DashboardAuthError(
            "Authentication state is busy. Retry shortly.",
            409,
          );
        await setTimeout(50);
      }
    }
    try {
      const current = await read();
      if (current.revision !== expected.revision)
        throw new DashboardAuthError(
          "Authentication state changed. Try again.",
          409,
        );
      const next = { ...current, ...changes, revision: randomUUID() };
      await writeFileAtomic(file, JSON.stringify(next) + "\n", 0o600);
      return next;
    } finally {
      await rm(lock);
    }
  }

  async function setPassword(expected: AuthState, password: string) {
    const error = dashboardPasswordError(password);
    if (error) throw new DashboardAuthError(error);
    const salt = randomBytes(16).toString("hex");
    const hash = (await hashPassword(password, salt)).toString("hex");
    return update(expected, {
      enabled: true,
      password: { algorithm: "argon2id", salt, hash },
    });
  }

  return { read, update, setPassword };
}
