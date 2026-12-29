import { Command, InvalidArgumentError, Option } from "commander";
import { registerCommands } from "@/cli/app/register-commands";
import type { CommandContext } from "@/cli/shared/command-types";
import { style } from "@/cli/shared/output";

export function requiredValue(flag: string, allowSingleDash = false) {
  return (value: string) => {
    if (
      !(allowSingleDash ? value : value.trim()) ||
      value.startsWith(allowSingleDash ? "--" : "-")
    )
      throw new InvalidArgumentError(`Nilai diperlukan untuk ${flag}`);
    return value;
  };
}

export function createProgram(
  context: CommandContext,
  setExitCode: (code: number) => void,
) {
  const { io, version } = context;
  const program = new Command()
    .name("a2c")
    .description("Anything2Context — Turn anything into context.")
    .usage("<command> [options]")
    .version(version, "-v, --version", "Tampilkan versi")
    .helpOption("-h, --help", "Tampilkan bantuan")
    .exitOverride()
    .configureHelp({ showGlobalOptions: true })
    .configureOutput({
      writeOut: io.stdout,
      writeErr: io.stderr,
      outputError(message, write) {
        const localized = message
          .replace(
            /^error: unknown option '([^']+)'/,
            "Argumen tidak dikenal: $1",
          )
          .replace(
            /^error: option '([^']+)' argument missing\n$/,
            "Nilai diperlukan untuk $1\n",
          );
        write(style(process.stderr, "error", localized));
      },
    })
    .showHelpAfterError()
    // These options were accepted before and after command names.
    .option(
      "--home <path>",
      "Direktori sumber (default: ~/.a2c)",
      requiredValue("--home"),
    )
    .option("--include-instructions", "Include portable native instructions in exports or backups")
    .option("--instructions-only", "Export native instructions only")
    .option("--dir <path>", "Project root", requiredValue("--dir"))
    .option(
      "--output <zip>",
      "Destination for the export or backup archive",
      requiredValue("--output"),
    )
    .option(
      "--port <number>",
      "Port server ui (default: 3210)",
      requiredValue("--port"),
    )
    .option(
      "--profile <name>",
      "Use a context profile for this invocation",
      requiredValue("--profile"),
    )
    .addOption(
      new Option("--global", "Global scope only").conflicts("projectOnly"),
    )
    .option("--project-only", "Exclude shared settings and skills")
    .option("-y, --yes", "Tulis tanpa konfirmasi (tetap menampilkan diff)")
    .option(
      "--include-enhancement-history",
      "Include AI enhancement history in a backup",
    )
    .addOption(
      new Option("--context-only", "Export context only").conflicts([
        "skillsOnly",
        "includeSkills",
      ]),
    )
    .addOption(
      new Option("--skills-only", "Export skills only").conflicts(
        "includeSkills",
      ),
    )
    .option("--include-skills", "Export context and skills")
    .option(
      "--custom <path>",
      "Add a project-relative skill source (repeatable)",
      (value, paths: string[]) => [
        ...paths,
        requiredValue("--custom", true)(value),
      ],
      [],
    )
    .option(
      "--plan <json>",
      "Read reviewed choices from a JSON file",
      requiredValue("--plan", true),
    )
    .option(
      "--apply <token>",
      "Apply the reviewed preview",
      requiredValue("--apply", true),
    )
    .option(
      "--destination <path>",
      "Copy selected skills to another project",
      requiredValue("--destination", true),
    )
    .option(
      "--cleanup",
      "Preview moving preserved legacy directories to local Trash",
    )
    .option(
      "--consolidate",
      "Copy the selected single source into .agents/skills/",
    )
    .option(
      "--objective <text>",
      "Approved objective for handoff",
      requiredValue("--objective", true),
    )
    .option(
      "--summary <text>",
      "Approved summary for handoff",
      requiredValue("--summary", true),
    )
    .argument("[command]")
    .action((unknownCommand?: string) => {
      if (unknownCommand)
        program.error(`Perintah tidak dikenal: ${unknownCommand}`);
      program.outputHelp();
      setExitCode(1);
    });

  registerCommands(program, context, setExitCode);
  return program;
}
