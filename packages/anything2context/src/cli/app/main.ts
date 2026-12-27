import manifest from "../../../package.json" with { type: "json" };
import { CommanderError } from "commander";
import { createProgram } from "@/cli/app/program";
import { errorMessage } from "@/cli/shared/errors";
import { terminalIo } from "@/cli/shared/io";
import { style } from "@/cli/shared/output";
import { PromptCancelled } from "@/cli/shared/prompts";

export async function runCli(argv: string[]): Promise<void> {
  let exitCode = 0;
  const program = createProgram(
    { io: terminalIo, version: manifest.version },
    (code) => {
      exitCode = code;
    },
  );
  try {
    await program.parseAsync(argv, { from: "user" });
  } catch (error) {
    if (error instanceof CommanderError) {
      exitCode = error.exitCode;
    } else if (error instanceof PromptCancelled) {
      exitCode = 0;
    } else {
      terminalIo.stderr(
        style(process.stderr, "error", `${errorMessage(error)}\n`),
      );
      exitCode = 1;
    }
  }
  process.exitCode = exitCode;
}
