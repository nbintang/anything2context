import { lstatSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

export const contextDirectory = ".a2c";

export const legacyContextDirectory = ".contextant";

export function localEntryExists(path: string): boolean {
  try {
    lstatSync(path);
    return true;
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT")
      return false;
    throw error;
  }
}

export function contextEnvironment(name: string, env = process.env) {
  return env["A2C_" + name] ?? env["CONTEXTANT_" + name];
}

export function configuredContextHome(home?: string): string | undefined {
  const selected = home ?? contextEnvironment("HOME");
  return selected === undefined ? undefined : resolve(selected);
}

export function projectContextHome(root: string): string {
  const current = join(root, contextDirectory);
  const legacy = join(root, legacyContextDirectory);
  return !localEntryExists(current) && localEntryExists(legacy)
    ? legacy
    : current;
}

export function resolveContextHome(home?: string): string {
  return configuredContextHome(home) ?? projectContextHome(homedir());
}
