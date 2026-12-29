# Anything2Context

**Turn anything into context.**

*Open-source context engineering tools for AI agents.*

Anything2Context (A2C) is an open-source, local-first context engineering platform for AI coding agents. Organize, develop, validate, and reuse your Markdown instructions, project context, and skills across different AI coding tools.

Bring your own AI. Own your context. Use any agent.

**Alpha preview.** The current source targets `0.4.0-alpha.2`. Check the [npm package](https://www.npmjs.com/package/anything2context) for available versions. Windows and Linux are supported by the package. macOS is currently excluded.

## Features

- **Context Management** — Manage project instructions and open Markdown directly from the sidebar.
- **Visual Editor** — Edit context in Preview or Markdown mode. Review a diff before saving.
- **Context Inheritance** — Inherit global context and settings with explicit overrides.
- **Context Profiles** — Switch between context configurations for different workflows.
- **Reusable Context** — Share versioned context blocks across projects.
- **Skills Management** — Discover sources, search packages, edit skill Markdown, and review ZIP conflicts.
- **Context Validation** — Detect duplicate instructions, ambiguous overrides, and overlapping content.
- **Ask AI** — Revise Context in your editor using your preferred AI provider, with request approval and a diff before saving.
- **Backup & Restore** — Move one project or an entire portable A2C installation with a reviewed ZIP restore.
- **Offline Handoff** — Generate a Markdown handoff from approved text and local Git status.
- **Agent Instructions** — Discover and edit native project guidance such as AGENTS.md and CLAUDE.md. Review changes before applying them. See the [Instructions guide](docs/22-agent-instructions.md).
- **MCP Server** — Give local MCP clients read access to registered projects, resolved context, and project skills. Enable [Project to Context](docs/18-mcp.md#project-to-context) for one repository and review the generated Markdown before saving.
- **Privacy & Security** — Keep context local, protect credentials, and review what AI providers receive.

## Getting Started

### Install from npm

For stable releases, run `npm install -g anything2context`.

Requires Node.js 26.13.0 or newer within the 26.x line. Once the `alpha` tag is available on npm:

```sh
npm install -g anything2context@alpha
a2c --version
a2c setup
cd my-project
a2c init
a2c ui
```

Open the local URL printed in the terminal. Both `a2c` and `anything2context` run the same CLI. Upgrading from Contextant? Follow the [migration guide](docs/16-migrate-from-contextant.md).

### Run from source

Requirements:

- Node.js (version specified in `.node-version`)
- pnpm (version specified in `packageManager`)

```sh
git clone https://github.com/nbintang/anything2context.git
cd anything2context
pnpm install --frozen-lockfile
pnpm --filter anything2context... run build
node packages/anything2context/dist/cli.js setup
node packages/anything2context/dist/cli.js ui
```

Use **Projects → Add Project** to register or initialize a local directory.

## Context Structure

Context documents live directly in each scope's A2C directory. The shared home also holds libraries and settings.

### Global

```text
~/.a2c/
├── preferences.md
├── config.toml
├── templates/
├── blocks/
├── registries.toml
├── projects.toml
└── cache/
```

The shared home stores project registration, reusable blocks, templates, skills, and default settings.

### Project

```text
<project>/
├── .a2c/
│   ├── project.md
│   ├── backend/api.md
│   ├── config.toml
│   └── profiles/
└── .agents/
    └── skills/
        └── review/SKILL.md
```

Expand **Context** in the project sidebar to open documents or create files and folders. Organize project Markdown at any depth under `.a2c/`. A document link uses `/projects/<project-id>/context?file=backend%2Fapi.md`. Renaming or relocating the project preserves the link.

Plain UTF-8 Markdown works in Context and is eligible for export.

Use the trailing three-dot button, right-click, or press `Shift+F10` on a focused project, Context item, or skill resource to see its actions. Press `F2` to rename a focused file or folder where supported. Context document copies get independent IDs. After confirmation, **Move to Trash** stores Context items in `.a2c/private/trash/`. Move an item back to its original path to restore it.

**Move to...** lists valid folders within the same Context tree or skill package. Open the Explorer header menu to expand, collapse, sort, or refresh the tree. The root `SKILL.md` remains editable and its menu offers **Open** and **Copy Path**.

Use **+ Insert** or type `/` at the start of a block or after a space to insert content in the visual editor. Select text for quick formatting, or press `Alt+F10` to reach the formatting controls with the keyboard.

## Context Resolution

Projects inherit global context and settings by default. Project skills resolve from the project source selection. The shared home has its own skills library.

- Project settings override matching global settings.
- Documents with different IDs coexist.
- Duplicate document IDs in project Context are reported as errors.
- Identical documents are deduplicated.
- Ambiguous overrides and repeated instructions are reported through diagnostics.

Example configuration:

```yaml
schema_version: 1
inherit_global: true

settings:
  editor:
    indent: 2

skills:
  review:
    enabled: true
    version: 1.0.0
```

Set `inherit_global: false` to use project context and settings alone. Any reusable blocks explicitly pinned by project documents still resolve.

## Profiles & Reusable Context

Use context profiles to organize instructions for different workflows, such as development, debugging, testing, and code review.

In the local UI, choose the active profile under the project's **Settings → General → Context profile**.

```sh
a2c profile use debugging
a2c resolve --profile testing
```

Documents can be assigned to specific profiles:

```yaml
profiles:
  - debugging
  - testing
```

Documents without profile assignments apply to every profile.

Reusable context blocks can be shared across projects through versioned references.

## Skills Management

Open **Skills Library → My Skills** to manage packages owned by A2C.

Create a package, edit its files with diff review, or import selected packages from a ZIP, a local folder, or a public GitHub repository. Use the inventory to validate, export, and organize individual packages or a selection. Deleted packages can be restored from **Trash**.

Managed packages live in the A2C home under `skills/`, including imports from GitHub and Agent Sources. My Skills lists those packages alongside skills from all registered projects and the resolver's configured global source. Open a project package to edit it in its project. Managed export and Trash actions apply to packages in A2C home.

Open **Skills Library → Agent Sources** to find skills in known local agent directories or add a dedicated folder through **Manage Sources**. Browse files in a read-only preview, select packages, and review imports into My Skills.

Discovery works offline and without signing in to an agent. **Rescan** refreshes the inventory. Imports copy package files and leave their original directories alone.

My Skills and Agent Sources load inventory pages as you scroll. Search, filters, and bulk selection use the full inventory index.

Open **Skills Library → Discover** to search and filter an indexed catalog of public skills. After the first sync, catalog browsing works offline. Preview package files and review imports from the indexed GitHub revision. Search queries stay on the local dashboard.

The public registry is awaiting publication. Developers can browse a live-generated local catalog by setting `A2C_DEV_REGISTRY_DIR` to its `registry/` directory before launching the dashboard. See the [registry generator](tools/a2c-registry/README.md).

Project **Skills** discovers packages in project-root agent directories such as `.claude/skills` and in custom sources. A package contains `SKILL.md` with a name and description, plus any scripts, references, assets, or templates it needs. Search, filter by status or source, and sort packages before opening the editor. Review a diff before saving skill Markdown.

Use the editor's **Explorer** to browse the package. Right-click a row or open its three-dot menu to see available actions. Use arrow keys to navigate, Enter to open or toggle a row, and F2 to rename where supported. **Refresh** picks up disk changes and keeps your draft. Folder changes in project skills and file or folder changes in **My Skills** require review before they reach disk.

Choose **Use Single Source** to select one directory in place. Choose **Merge Sources** to copy all sources, selected sources, or individual packages to `.agents/skills/`. Choose **Skip Skills** to leave project skills out of resolution.

Preview shows full-package duplicates, conflicts, invalid packages, copy paths, and affected files. Apply saves the reviewed selection or copies. A replacement backs up the existing package first. Global skills use a separate, explicitly configured `settings.skill_source` directory. Existing shared-home skills remain readable.

Discovery paths are candidates. Verify the directories supported by the agent you use. A2C only reads or copies packages. It never runs scripts or installs dependencies.

On the project **Skills** page, choose **Add Skills** to import a ZIP or create a skill. The ZIP drop area appears in the import dialog and on an empty Skills page. If any package conflicts, review the entire batch before changes are written. **Overwrite** previews the Markdown and supporting files and keeps a private backup when replacement is available. **Add Duplicate** imports under a unique name and leaves the copy inactive. If the ZIP or a package changes during review, select the ZIP again.

## Ask AI

Anything2Context supports OpenAI-compatible AI providers, including local and external endpoints.

Ask AI is optional and uses your own provider, model, and API key.

Open **Project Settings → AI Providers** to configure the endpoint, test the connection, list models, and choose the project's model.

Projects can inherit a global provider or use their own configuration. A project API key is stored separately from TOML and only used for its saved endpoint. AI is disabled by default. Choose a privacy policy before enabling it.

Open a project's Context document in **Preview**. Select the text to revise, or select all to revise the whole document. Open **Ask AI** from the selection toolbar or **+ Insert**, then choose **Improve writing** or enter your own prompt. Review the outgoing prompt before sending it. The preview can include surrounding text, code, and links. Accept the reply into the draft, then review the Markdown diff to save it.

## Download & Import

Use **Settings → Backup & Restore** for project backups and full application migration. Review the ZIP inventory, remap repository paths, then confirm the restore. See the [backup and migration guide](docs/14-backup-restore.md).

In **Project Settings → Backup & Restore**, preview and download the current project's backup ZIP. Use the same tab to restore a backup. The Projects menu can import legacy resource ZIPs.

```sh
a2c export --context-only --output context.zip
a2c export --skills-only --output skills.zip
a2c export --include-skills --output project.zip
a2c skills export --destination ../other-project
```

Run the destination export again with `--apply <token>` to copy the reviewed skills into the destination's `.agents/skills/`. Existing differing packages block the copy. For compatibility, `a2c export` without a mode downloads project Markdown, including README and documentation, while excluding skill packages.

Archives exclude possible secrets and skip unsafe paths. A skill with an excluded or secret-bearing resource is omitted as a whole.

## Migrate an existing project

Run `a2c migrate --dir <project> --dry-run` and apply the reviewed token to copy the legacy storage. For the older nested layout, add `--layout` to preview and apply. See the [migration guide](docs/16-migrate-from-contextant.md).

If a legacy package needs a conflict decision, pass a JSON file with `--plan <file>` on both runs. See the [data model](docs/04-data-model.md) for the fields.

To convert application YAML, review `a2c migrate --toml --global` or `a2c migrate --toml --dir <project>`. Apply with the reviewed `--apply <token>`. The original YAML remains available for recovery and TOML takes precedence.

Cleanup is optional. Preview `a2c migrate --cleanup` and use its token to move reviewed legacy directories to local Trash.

## CLI Reference

| Command | Description |
|---|---|
| `a2c setup` | Initialize the shared home for projects, skills, and settings |
| `a2c init` | Initialize and register a project |
| `a2c status` | Display project status |
| `a2c resolve` | Resolve project context |
| `a2c resolve --project-only` | Resolve project context without shared context and settings |
| `a2c resolve --global` | Resolve global context |
| `a2c lint` | Validate context |
| `a2c skills scan` | Discover project skill sources and packages |
| `a2c skills use <source>` | Preview a single source selection |
| `a2c skills merge [source...]` | Preview consolidation into `.agents/skills/` |
| `a2c projects` | List registered projects |
| `a2c profile use <name>` | Activate a context profile |
| `a2c export` | Export project Markdown |
| `a2c backup project` | Back up a registered project to ZIP |
| `a2c backup full` | Back up global data and registered projects to ZIP |
| `a2c backup inspect <zip>` | Validate and inspect a backup |
| `a2c restore <zip> --plan <json>` | Preview restore. Apply with the reviewed token |
| `a2c migrate` | Preview legacy context migration |
| `a2c handoff` | Print an offline Markdown handoff |
| `a2c ui` | Launch the local web interface |

Run `a2c --help` for flags such as `--home`, `--dir`, and `--port`. Set `A2C_HOME` to use a different shared home across commands.

## Privacy & Security

Anything2Context is designed around user-owned, local-first data.

- No mandatory cloud service.
- No mandatory AI provider or API key.
- Local web server bound to `127.0.0.1`.
- Secret scanning before eligible Markdown exports.
- Explicit approval before AI enhancement requests.
- Credentials stored separately from shared configuration.

## Development

```sh
pnpm lint
pnpm typecheck
pnpm test
pnpm build
pnpm test:ui
```

Browser tests require an installed Playwright browser.

## Documentation

- [Architecture](docs/03-architecture.md)
- [Features](docs/02-features.md)
- [Data Model](docs/04-data-model.md)
- [Roadmap](docs/06-roadmap.md)
- [Setup](docs/10-setup.md)
- [Release engineering](docs/17-release.md)
- [Package changelog](packages/anything2context/CHANGELOG.md)
- [Hybrid Architecture](docs/12-hybrid-refactor.md)

## License

MIT
