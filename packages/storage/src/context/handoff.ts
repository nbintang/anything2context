import { safePath } from "@/filesystem/paths";
import { scanSecrets } from "@anything2context/core";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

async function gitChanges(root: string) {
  try {
    const result = await promisify(execFile)(
      "git",
      [
        "-c",
        "core.fsmonitor=false",
        "-c",
        "core.untrackedCache=false",
        "--no-optional-locks",
        "status",
        "--porcelain=v1",
        "--untracked-files=normal",
        "--ignore-submodules=all",
        "--",
        ".",
        ":(exclude).a2c",
        ":(exclude).contextant",
        ":(exclude).a2c-migration-*",
      ],
      { cwd: root, timeout: 5000, maxBuffer: 65536, windowsHide: true },
    );
    return result.stdout.trimEnd();
  } catch {
    return undefined;
  }
}

export async function buildHandoff(root: string, objective = "", summary = "") {
  await safePath(root);
  const changes = await gitChanges(root);
  const files =
    changes === undefined ? "Git unavailable" : changes || "No changes";
  const sections = [
    ["Objective", objective],
    ["Completed", summary],
    ["Current Status", ""],
    ["Modified Files", files],
    ["Decisions", ""],
    ["Known Issues", ""],
    ["Next Steps", ""],
  ];
  const markdown =
    sections
      .map(
        ([title, value]) => "## " + title + "\n\n" + (value || "Not supplied"),
      )
      .join("\n\n") + "\n";
  if (scanSecrets(markdown).length)
    throw new Error("Secret detected in handoff");
  return markdown;
}
