import { z } from "@/schema/validator";
import {
  isExcludedArchiveSegment,
  isUnsafeArchiveSegment,
} from "@/skills/archive/path-policy";

export function safeInstructionPath(path: string) {
  return (
    path.length <= 1024 &&
    path
      .split("/")
      .every(
        (part) =>
          part !== "." &&
          part !== ".." &&
          !isExcludedArchiveSegment(part) &&
          !isUnsafeArchiveSegment(part) &&
          !/^\.(?:a2c|contextant|agents|codex|gemini)$/i.test(part) &&
          !/\.(?:pem|key|pfx|p12)$/i.test(part),
      )
  );
}

const markdown = /\.(?:md|mdc)$/;
export function nativeInstruction(
  path: string,
  custom: readonly string[] = [],
) {
  if (!safeInstructionPath(path)) return;
  const base = path.split("/").at(-1)!;
  const local = base.toLowerCase() === "claude.local.md";
  const agentIds =
    local || base === "CLAUDE.md" || /^\.claude\/rules\/.+\.md$/.test(path)
      ? ["claude"]
      : base === "AGENTS.md"
        ? ["codex", "cursor", "opencode"]
        : base === "AGENTS.override.md"
          ? ["codex"]
          : base === "GEMINI.md"
            ? ["gemini"]
            : /^\.cursor\/rules\/.+\.mdc$/.test(path)
              ? ["cursor"]
              : path === ".github/copilot-instructions.md" ||
                  /^\.github\/instructions\/.+\.instructions\.md$/.test(path)
                ? ["copilot"]
                : custom.includes(path) && markdown.test(path)
                  ? ["custom"]
                  : [];
  if (agentIds.length)
    return {
      path,
      agentIds,
      local,
      scope: path.includes("/") ? ("directory" as const) : ("root" as const),
      format: base.endsWith(".mdc") ? ("mdc" as const) : ("markdown" as const),
    };
}

export function portableInstruction(path: string) {
  const native = nativeInstruction(path);
  return Boolean(native && !native.local);
}

export const instructionTargets = [
  "AGENTS.md",
  "AGENTS.override.md",
  "CLAUDE.md",
  "CLAUDE.local.md",
  "GEMINI.md",
  ".github/copilot-instructions.md",
] as const;

export const instructionProposal = z.strictObject({
  path: z.string().min(1).max(1024),
  content: z.string().max(256 * 1024),
  revision: z
    .string()
    .regex(/^[a-f0-9]{64}$/)
    .nullable(),
  sharedFrom: z.string().min(1).max(1024).optional(),
  token: z
    .string()
    .regex(/^[a-f0-9]{64}$/)
    .optional(),
});

export function instructionForAgent(text: string) {
  return text.replace(
    /^<!-- (?:a2c:shared-instructions [a-f0-9]{64}|\/a2c:shared-instructions) -->[\t ]*(?=\r?$)/gm,
    "",
  );
}
