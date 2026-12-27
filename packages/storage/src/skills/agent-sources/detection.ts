import {
  agentDefinitions,
  localAbsolute,
} from "@/skills/agent-sources/definitions";
import { constants } from "node:fs";
import { access, stat } from "node:fs/promises";
import { delimiter, join } from "node:path";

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
