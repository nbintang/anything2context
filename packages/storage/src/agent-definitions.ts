import { constants } from "node:fs";
import { access, stat } from "node:fs/promises";
import { delimiter, isAbsolute, join } from "node:path";

export const agentDefinitions = [
  {
    id: "claude",
    name: "Claude Code",
    executables: ["claude"],
    native: [".local", "bin", "claude"],
  },
  { id: "codex", name: "Codex CLI", executables: ["codex"] },
  {
    id: "cursor",
    name: "Cursor",
    executables: ["cursor", "cursor-agent"],
    native: [".local", "bin", "cursor-agent"],
  },
  { id: "gemini", name: "Gemini CLI", executables: ["gemini"] },
  { id: "copilot", name: "GitHub Copilot CLI", executables: ["copilot"] },
  { id: "opencode", name: "OpenCode", executables: ["opencode"] },
  { id: "shared", name: "Shared Agent Skills", executables: [] },
] as const;

export function localAbsolute(path: string) {
  return (
    isAbsolute(path) &&
    (process.platform !== "win32" || /^[a-z]:[\\/]/i.test(path))
  );
}

export function agentDirectories(home: string, env: NodeJS.ProcessEnv) {
  const override = (key: string, fallback: string) => {
    const path = env[key];
    return path && localAbsolute(path) ? path : join(home, fallback);
  };
  return [
    {
      name: "Claude Code skills",
      agentIds: ["claude", "opencode"],
      path: join(home, ".claude", "skills"),
      method: "convention",
    },
    {
      name: "Codex CLI skills",
      agentIds: ["codex"],
      path: join(override("CODEX_HOME", ".codex"), "skills"),
      method: "compatibility",
    },
    {
      name: "Cursor skills",
      agentIds: ["cursor"],
      path: join(home, ".cursor", "skills"),
      method: "compatibility",
    },
    {
      name: "Gemini CLI skills",
      agentIds: ["gemini"],
      path: join(override("GEMINI_CLI_HOME", "."), ".gemini", "skills"),
      method: "convention",
    },
    {
      name: "GitHub Copilot CLI skills",
      agentIds: ["copilot"],
      path: join(home, ".copilot", "skills"),
      method: "convention",
    },
    {
      name: "OpenCode skills",
      agentIds: ["opencode"],
      path: join(override("XDG_CONFIG_HOME", ".config"), "opencode", "skills"),
      method: "convention",
    },
    {
      name: "Shared Agent Skills",
      agentIds: ["shared", "codex", "gemini", "copilot", "opencode"],
      path: join(home, ".agents", "skills"),
      method: "shared",
    },
  ];
}

export async function detectAgents(home: string, env: NodeJS.ProcessEnv) {
  const path = (env.PATH ?? "")
    .split(delimiter)
    .map((part) => part.replace(/^"(.*)"$/, "$1"))
    .filter(localAbsolute)
    .slice(0, 128);
  const windows = process.platform === "win32";
  const extensions = windows ? [".exe", ".com", ".cmd", ".bat"] : [""];
  const detectedAt = new Date().toISOString();
  return Promise.all(
    agentDefinitions.map(async (definition) => {
      const { id, name, executables } = definition;
      const agent = { id, name, detectedAt };
      if (!executables.length) return { ...agent, status: "Not applicable" };
      if (!["win32", "linux", "darwin"].includes(process.platform))
        return { ...agent, status: "Unknown" };
      const candidates = path.flatMap((directory) =>
        executables.flatMap((exe) =>
          extensions.map((extension) => ({
            executable: join(directory, exe + extension),
            method: "PATH",
          })),
        ),
      );
      if ("native" in definition && (!windows || id === "claude")) {
        const executable =
          join(home, ...definition.native) + (windows ? ".exe" : "");
        candidates.push({ executable, method: "Known installation location" });
      }
      let error = false;
      for (const { executable, method } of candidates) {
        try {
          if (!(await stat(executable)).isFile()) continue;
          await access(executable, windows ? constants.F_OK : constants.X_OK);
          return { ...agent, status: "Installed", executable, method };
        } catch (cause) {
          if (
            !["ENOENT", "ENOTDIR"].includes(
              (cause as NodeJS.ErrnoException).code ?? "",
            )
          )
            error = true;
        }
      }
      return error
        ? {
            ...agent,
            status: "Detection error",
            diagnostic: "An executable candidate could not be accessed.",
          }
        : { ...agent, status: "Not detected" };
    }),
  );
}
