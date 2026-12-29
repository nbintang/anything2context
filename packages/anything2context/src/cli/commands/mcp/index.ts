import {
  conversionRoot,
  createContextStore,
  projectContextHome,
  resolveContextHome,
} from "@anything2context/storage";
import { confirm, isCancel } from "@clack/prompts";
import { restrictedDisplayCharacter } from "@anything2context/core/project-context";
import type { CommandHandler } from "@/cli/shared/command-types";

export const runMcp: CommandHandler = async (args, { version }) => {
  if (
    args.dir !== undefined ||
    args.global ||
    args.projectOnly ||
    args.includeEnhancementHistory ||
    args.profile !== undefined
  )
    throw new Error(
      "a2c mcp uses the selected home registry. Project, scope, and profile flags are unsupported.",
    );
  if (args.clientReview && args.projectRoot === undefined)
    throw new Error("--client-review requires --project-root.");
  const { runMcpStdio } = await import("@anything2context/mcp");
  const home = resolveContextHome(args.home);
  const options =
    args.projectRoot === undefined
      ? undefined
      : {
          root: await conversionRoot(home, args.projectRoot),
          clientReview: args.clientReview === true,
        };
  await runMcpStdio(home, version, options);
  return 0;
};

export function requireTerminal() {
  if (!process.stdin.isTTY || !process.stderr.isTTY || process.env.CI)
    throw new Error("Context review requires an interactive terminal.");
}

export async function approve(diff: string) {
  const visible = Array.from(diff.replaceAll("\r\n", "\n"), (character) =>
    restrictedDisplayCharacter(character)
      ? "\\u" + character.charCodeAt(0).toString(16).padStart(4, "0")
      : character,
  ).join("");
  process.stderr.write(visible + "\n\n");
  const result = await confirm({
    message: "Apply the reviewed changes?",
    initialValue: false,
    output: process.stderr,
  });
  return !isCancel(result) && result;
}

export const runContextReview: CommandHandler<[string]> = async (
  args,
  { io },
  proposal,
) => {
  requireTerminal();
  const { reviewWithTerminal } = await import("@anything2context/mcp");
  const result = await reviewWithTerminal(
    resolveContextHome(args.home),
    proposal,
    approve,
  );
  io.stdout(JSON.stringify(result) + "\n");
  return result.status === "failed" ? 1 : 0;
};

export const runContextRecovery: CommandHandler = async (args, { io }) => {
  requireTerminal();
  if (!args.dir)
    throw new Error("Supply the absolute project path with --dir.");
  const root = await conversionRoot(resolveContextHome(args.home), args.dir);
  const store = createContextStore(projectContextHome(root));
  const preview = await store.previewBatchRecovery();
  if (
    await approve(
      "Recover interrupted context save\n" + root + "\n\n" + preview.diff,
    )
  ) {
    await store.recoverBatch(preview.revision);
    io.stdout("Interrupted context save recovered.\n");
  }
  return 0;
};
