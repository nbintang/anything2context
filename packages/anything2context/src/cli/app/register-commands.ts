import { Option, type Command } from "commander";
import { runAuth } from "@/cli/commands/auth";
import {
  runBackup,
  runBackupInspection,
  runRestore,
  runRestoreRecovery,
} from "@/cli/commands/backup";
import { runLint } from "@/cli/commands/context/lint";
import { runResolve } from "@/cli/commands/context/resolve";
import { runStatus } from "@/cli/commands/context/status";
import { runExport } from "@/cli/commands/export";
import { runInstructions } from "@/cli/commands/instructions";
import { runHandoff } from "@/cli/commands/handoff";
import { runInit, runSetup } from "@/cli/commands/init";
import {
  runMcp,
  runContextReview,
  runContextRecovery,
} from "@/cli/commands/mcp";
import { runMigrate } from "@/cli/commands/migrate";
import { runProfile } from "@/cli/commands/profile";
import { runProjects } from "@/cli/commands/projects";
import {
  runSkillExport,
  runSkillList,
  runSkillScan,
  runSkillSelection,
} from "@/cli/commands/skills";
import { runUi } from "@/cli/commands/ui";
import type {
  CommandContext,
  CommandHandler,
  CommandOptions,
} from "@/cli/shared/command-types";
import { style } from "@/cli/shared/output";

const restoreModes = [
  ["--as-new-project", "new", "Restore as a new project"],
  ["--fresh", "fresh", "Restore into an empty destination"],
  ["--merge", "merge", "Merge with existing files (default)"],
  ["--replace", "replace", "Replace reviewed files"],
] as const;

interface CliOptions extends Omit<
  CommandOptions,
  "mode" | "restoreMode" | "assumeYes"
> {
  yes?: boolean;
  contextOnly?: boolean;
  skillsOnly?: boolean;
  instructionsOnly?: boolean;
  includeSkills?: boolean;
}

export function registerCommands(
  program: Command,
  context: CommandContext,
  setExitCode: (code: number) => void,
) {
  bind(
    program
      .command("instructions [action] [path] [source]")
      .description("List, lint, show, edit, sync, trash, or recover native instructions")
      .option("--dry-run", "Preview changes without writing"),
    runInstructions,
  );
  const restoreOptions = restoreModes.map(([flag, mode, description]) => ({
    option: new Option(flag, description),
    mode,
  }));

  function bind<Operands extends unknown[]>(
    command: Command,
    run: CommandHandler<Operands>,
  ) {
    command.action(async () => {
      const { yes, contextOnly, skillsOnly, includeSkills, instructionsOnly, ...options } =
        command.optsWithGlobals<CliOptions>();
      const restoreMode =
        command === restore
          ? restoreOptions.find(({ option }) =>
              command.getOptionValue(option.attributeName()),
            )?.mode
          : undefined;
      setExitCode(
        await run(
          {
            ...options,
            assumeYes: yes,
            mode: instructionsOnly ? "instructions" : contextOnly
              ? "context"
              : skillsOnly
                ? "skills"
                : includeSkills
                  ? "both"
                  : undefined,
            restoreMode,
          },
          context,
          ...(command.processedArgs as Operands),
        ),
      );
    });
  }

  program.hook("preAction", (_, command) => {
    const { output, port } = command.optsWithGlobals<CliOptions>();
    if (
      output !== undefined &&
      command !== exportCommand &&
      command !== skillExport &&
      command.parent !== backup
    )
      throw new Error("--output is only available for export.");
    if (port !== undefined && command !== ui)
      throw new Error("--port hanya berlaku untuk perintah ui.");
  });

  bind(
    program.command("setup").description("Initialize global configuration"),
    runSetup,
  );
  bind(
    program
      .command("init")
      .description("Initialize project (.a2c/); --global aliases setup"),
    runInit,
  );
  bind(
    program
      .command("status")
      .description("Inspect scopes, settings, sources and diagnostics"),
    runStatus,
  );
  bind(
    program.command("resolve").description("Show resolved project context"),
    runResolve,
  );
  bind(
    program
      .command("lint")
      .description("Validate context and report conflicts"),
    runLint,
  );
  bind(
    program
      .command("projects")
      .description("List registered projects; --dir registers a project"),
    runProjects,
  );

  const profile = program
    .command("profile")
    .description("List or activate context profiles");
  bind(profile, runProfile);
  bind(
    profile.command("use <name>").description("Activate a context profile"),
    runProfile,
  );

  const skills = program
    .command("skills")
    .description("List or manage project skills");
  bind(skills, runSkillList);
  const skillScanActions = [
    ["scan", "Scan project skill sources"],
    ["sources", "List discovered skill sources"],
    ["conflicts", "List conflicting skills"],
  ] as const;
  for (const [action, description] of skillScanActions)
    bind(skills.command(action).description(description), runSkillScan(action));

  const skillSelectionActions = [
    ["use", "Select a single skill source"],
    ["merge", "Merge skill sources"],
    ["skip", "Skip project skill sources"],
  ] as const;
  for (const [action, description] of skillSelectionActions)
    bind(
      skills.command(`${action} [source...]`).description(description),
      runSkillSelection(action),
    );
  const skillExport = skills
    .command("export")
    .description("Export skills to ZIP or another project");
  bind(skillExport, runSkillExport);

  bind(
    program
      .command("migrate")
      .description(
        "Preview legacy storage migration; apply using the reviewed token",
      )
      .option("--dry-run", "Preview migration")
      .option("--layout", "Migrate the older nested Context and skills layout")
      .option("--toml", "Migrate application YAML files to TOML"),
    runMigrate,
  );
  const exportCommand = program
    .command("export")
    .description("Save project Markdown as a ZIP archive");
  bind(exportCommand, runExport);

  const backup = program
    .command("backup")
    .description("Save or inspect a project or full backup ZIP")
    .option(
      "--include-dependencies",
      "Include pinned shared blocks in project backups",
    )
    .option("--allow-partial", "Allow a full backup with unavailable projects")
    .option("--dry-run", "Preview backup");
  bind(
    backup
      .command("project [id-or-name]")
      .description("Back up a registered project"),
    runBackup("project"),
  );
  bind(
    backup
      .command("full")
      .description("Back up global data and registered projects"),
    runBackup("full"),
  );
  bind(
    backup
      .command("inspect <zip>")
      .description("Validate and inspect a backup ZIP"),
    runBackupInspection,
  );

  const restore = program
    .command("restore [zip]")
    .description("Review or apply a backup restore")
    .option("--dry-run", "Preview restore");
  for (const { option } of restoreOptions)
    restore.addOption(
      option.conflicts(
        restoreOptions
          .filter((other) => other.option !== option)
          .map((other) => other.option.attributeName()),
      ),
    );
  bind(restore, runRestore);
  bind(
    restore
      .command("recover <id>")
      .description("Recover a restore journal using --apply <id>"),
    runRestoreRecovery,
  );

  bind(
    program.command("handoff").description("Print offline Markdown handoff"),
    runHandoff,
  );

  const auth = program
    .command("auth")
    .description("Manage dashboard passwords and sessions")
    .configureOutput({
      // Commander includes unrecognized arguments in errors. A user may have typed a password.
      outputError: (_message, write) =>
        write(
          style(
            process.stderr,
            "error",
            "Invalid auth command or option. Passwords are read from the terminal.\n",
          ),
        ),
    });
  const authActions = [
    ["status", "Show dashboard access settings"],
    ["set-password", "Set the initial dashboard password"],
    ["change-password", "Change the dashboard password"],
    ["reset-password", "Reset the dashboard password"],
    ["enable", "Enable dashboard password protection"],
    ["disable", "Disable local password protection"],
    ["revoke-sessions", "Revoke dashboard sessions"],
  ] as const;
  for (const [action, description] of authActions)
    bind(auth.command(action).description(description), runAuth(action));

  const ui = program
    .command("ui")
    .description("Jalankan editor konteks di browser lokal");
  bind(ui, runUi);
  bind(
    program
      .command("mcp")
      .description("Serve registered project context and skills over STDIO")
      .option(
        "--project-root <path>",
        "Authorize Project to Context for one absolute repository root",
      )
      .option(
        "--client-review",
        "Enable in-client review for a verified interactive MCP host",
      ),
    runMcp,
  );
  bind(
    program
      .command("review <proposal-id>")
      .description("Review a pending Project to Context proposal locally"),
    runContextReview,
  );
  bind(
    program
      .command("recover-context")
      .description("Review recovery of an interrupted Project to Context save"),
    runContextRecovery,
  );
}
