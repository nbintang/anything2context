# Agent Instructions

Project Instructions describe how agents work. Context documents describe what agents need to know. Skills provide reusable procedures. Each resource has its own discovery and delivery.

## Native files

| Agent | Paths recognized by A2C | Runtime behavior |
| --- | --- | --- |
| Codex | AGENTS.md and AGENTS.override.md, including nested files | Discovers guidance along the project path. An override takes precedence in its directory. [Codex documentation](https://learn.chatgpt.com/docs/agent-configuration/agents-md) |
| Claude Code | CLAUDE.md, CLAUDE.local.md, and Markdown under .claude/rules/ | Loads memory and rules by directory and scope. A2C excludes CLAUDE.local.md from MCP and portable data. [Claude Code documentation](https://code.claude.com/docs/en/memory) |
| Gemini CLI | Root and nested GEMINI.md | Loads hierarchical context. Configurable filenames can be added as custom A2C sources. [Gemini CLI documentation](https://geminicli.com/docs/cli/gemini-md/) |
| Cursor | AGENTS.md and MDC files under .cursor/rules/ | MDC frontmatter controls rule application. [Cursor rules](https://cursor.com/docs/context/rules) |
| GitHub Copilot | .github/copilot-instructions.md and .github/instructions/**/*.instructions.md | Product surfaces vary in support. Path-specific instructions use applyTo. [GitHub documentation](https://docs.github.com/en/copilot/how-tos/copilot-on-github/customize-copilot/add-custom-instructions/add-repository-instructions) |
| OpenCode | AGENTS.md | Loads its rules and can use configured instruction files. A2C supports explicit local custom paths. [OpenCode rules](https://opencode.ai/docs/rules/) |

A2C discovers files in one project. The target agent determines runtime loading, imports, precedence and matching globs. A2C treats instruction text as project data. It does not execute or expand embedded commands, imports or remote links.

Add project-relative Markdown or MDC custom sources through the existing project configuration.

~~~toml
[settings.instructions]
paths = ["docs/agent-guide.md"]
~~~

Custom-only paths stay outside portable archives. A2C skips nested repositories, ignored files, symbolic links, junctions, hard-linked files, credential-bearing files, and oversized contents.

## Editing and synchronization

Open **Instructions** in a project to see detected files. Select a row, then choose **Edit**. Edit the document visually in **Preview** or switch to **Markdown** to edit the full source, including frontmatter. If the visual editor cannot preserve the original syntax, use Markdown. Choose **Save**, check the diff, then confirm with **Save to disk**. Edits preserve native paths, UTF-8 or BOM-marked UTF-16 encoding, and the file's line-ending convention.

Choose **New instruction** and select a **Format**. For native files such as `AGENTS.md`, use **File path** and keep the agent's required filename. For formats such as **Claude rule**, **Cursor rule**, and **Copilot rule**, enter a **File name** and check the destination below it. Configured custom paths are also available. Choose **Create**, then confirm the diff with **Create file**.

From a file's detail page, choose **Delete**, review the removal, and confirm **Move to Trash**. Use the recovery ID in the notification with `a2c instructions recover RECOVERY_ID --dir /project`.

Use **Detect** to refresh the list after changing files on disk. **Export ZIP** downloads the project's portable instructions.

~~~sh
a2c instructions list --dir /project
a2c instructions lint --dir /project
a2c instructions show AGENTS.md --dir /project
a2c instructions edit CLAUDE.md ./draft.md --dry-run --dir /project
a2c instructions sync CLAUDE.md AGENTS.md --dir /project
a2c instructions trash CLAUDE.local.md --dir /project
a2c instructions recover RECOVERY_ID --dir /project
~~~

Use the CLI to synchronize a shared block in one target per review. Text around the block and target frontmatter remain in place. Source and target revisions bind the review. If the block was manually changed, reconcile it in Markdown. Trash retains recoverable bytes in private project storage. Recovery refuses to replace an occupied target.

Project to Context requires the intended absolute repository root. It can draft a native instruction from disclosed evidence for separate review. Generation creates new native instructions. Use the file's detail page to incorporate suggestions into an existing file. MCP provides paged reads and scoped reviewed generation.

## Portability

Use `a2c export --instructions-only` to export only instructions. Add `--include-instructions` to combine them with other selected resources. The Dashboard has an instruction ZIP download and a native-instructions selection in the project import dialog. ZIP import creates a new project and preserves relative paths.

Project and full application backups can opt into native instructions. These backups use manifest version 4. Earlier backup versions remain readable. Restore can omit instructions, can remap a project, and reviews conflicts through the existing restore flow. Native files absent from the archive remain in place. Local-only, private and credential-bearing instructions are excluded. Credentials and private recovery state stay outside portable data.
