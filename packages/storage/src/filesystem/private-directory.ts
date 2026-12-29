import { execFile } from "node:child_process";
import { lstat } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";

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
      join(
        process.env.SystemRoot ?? "C:\\Windows",
        "System32",
        "WindowsPowerShell",
        "v1.0",
        "powershell.exe",
      ),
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
