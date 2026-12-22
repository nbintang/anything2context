# Contextant

*Bring your own AI. Own your context. Use any agent.*

Contextant is an open-source, local-first context manager for AI coding agents. Organize and reuse your Markdown instructions, project context, and skills across coding tools.

**Alpha preview.** The current source targets `0.4.0-alpha.0`. Check the [npm package](https://www.npmjs.com/package/contextant) for available versions. Windows and Linux are supported by the package. macOS is currently excluded.

## Features

- **Context Management** — Manage project instructions and open Markdown directly from the sidebar.
- **Visual Editor** — Edit context in Visual or Markdown mode. Review a diff before saving.
- **Context Inheritance** — Inherit global context and settings with explicit overrides.
- **Context Profiles** — Switch between context configurations for different workflows.
- **Reusable Context** — Share versioned context blocks across projects.
- **Skills Management** — Discover sources, search packages, edit skill Markdown, and review ZIP conflicts.
- **Context Validation** — Detect duplicate instructions, ambiguous overrides, and overlapping content.
- **AI Enhancement** — Improve context using your preferred AI provider, with request approval and diff previews.
- **Backup & Restore** — Move one project or an entire portable Contextant installation with a reviewed ZIP restore.
- **Repository Evidence & Handoff** — Draft a Memory Bank update from local evidence or generate an offline Markdown handoff.
- **Privacy & Security** — Keep context local, protect credentials, and control private content.

## Getting Started

### Install the npm alpha

Requires Node.js 26.13.0 or newer within the 26.x line. Once the `alpha` tag is available on npm:

```sh
npm install -g contextant@alpha
ctxt --version
ctxt setup
cd my-project
ctxt init
ctxt ui
```

Open the local URL printed in the terminal. Both `ctxt` and `contextant` run the same CLI.

### Run from source

Requirements:

- Node.js (version specified in `.node-version`)
- pnpm (version specified in `packageManager`)

```sh
git clone https://github.com/nbintang/contextant.git
cd contextant
pnpm install --frozen-lockfile
pnpm --filter contextant... run build
node packages/contextant/dist/cli.js setup
node packages/contextant/dist/cli.js ui
```

Use **Projects → Add Project** to register or initialize a local directory.

## Context Structure

Context documents live directly in each scope's Contextant directory. The shared home also holds libraries and settings.

### Global

```text
~/.contextant/
├── preferences.md
├── config.yaml
├── templates/
├── blocks/
├── registries.yaml
├── projects.yaml
└── cache/
```

The shared home stores project registration, reusable blocks, templates, skills, and default settings.

### Project

```text
<project>/
├── .contextant/
│   ├── project.md
│   ├── backend/api.md
│   ├── config.yaml
│   └── profiles/
└── .agents/
    └── skills/
        └── review/SKILL.md
```

Expand **Context** in the project sidebar to open documents or create files and folders. Organize project Markdown at any depth under `.contextant/`. A document link uses `/projects/<project-id>/context?file=backend%2Fapi.md`. Renaming or relocating the project preserves the link.

Plain UTF-8 Markdown defaults to private visibility. Include private Markdown explicitly when exporting it.

Open the three-dot menu beside a document or folder to rename or delete it. Create and Rename format names automatically. For example, `Design Notes.MD` becomes `design-notes.md`. Rename preserves the Markdown contents and rejects conflicts. After you confirm Delete, Contextant moves the item to `.contextant/private/trash/`. Move the item back to its original path to restore it.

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
ctxt profile use debugging
ctxt resolve --profile testing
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

Open **Skills Library → My Skills** to manage packages owned by Contextant.
Create a package, edit its files with diff review, or import selected packages
from a ZIP, a local folder, or a public GitHub repository. Use the inventory
to validate, export, and organize individual packages or a selection. Deleted
packages can be restored from **Trash**. Managed packages live in the
Contextant home under `skills/`. My Skills also lists packages from
the active project and the resolver’s configured global source in the same inventory. Open a project package to edit it in its
project. Managed export and Trash actions apply to packages in Contextant home.

Open **Skills Library → Agent Sources** to find skills in known local agent
directories or add a dedicated folder through **Manage Sources**. Browse files
in a read-only preview, select packages, and review imports into My Skills.
Discovery works offline and without signing in to an agent. **Rescan** refreshes
the inventory. Imports copy package files and leave their original directories alone.

My Skills and Agent Sources load inventory pages as you scroll. Search,
filters, and bulk selection use the full inventory index.

Open **Skills Library → Discover** to search and filter an indexed catalog of
public skills. After the first sync, catalog browsing works offline. Preview
package files and review imports from the indexed GitHub revision. Search
queries stay on the local dashboard. The public registry is awaiting
publication. Developers can browse a live-generated local catalog by setting
`CONTEXTANT_DEV_REGISTRY_DIR` to its `registry/` directory before launching
the dashboard. See the [registry generator](tools/contextant-registry/README.md).

Project **Skills** discovers packages in project-root agent directories such as `.claude/skills` and in custom sources. A package contains `SKILL.md` with a name and description, plus any scripts, references, assets, or templates it needs. Search, filter by status or source, and sort packages before opening the editor. Review a diff before saving skill Markdown.

Choose **Use Single Source** to select one directory in place. Choose **Merge Sources** to copy all sources, selected sources, or individual packages to `.agents/skills/`. Choose **Skip Skills** to leave project skills out of resolution. Preview shows full-package duplicates, conflicts, invalid packages, copy paths, and affected files. Apply saves the reviewed selection or copies. A replacement backs up the existing package first. Global skills use a separate, explicitly configured `settings.skill_source` directory. Existing shared-home skills remain readable.

Discovery paths are candidates. Verify the directories supported by the agent you use. Contextant only reads or copies packages. It never runs scripts or installs dependencies.

Drop a skill ZIP on the **Skills** page or choose **Browse files**. If any package conflicts, review the entire batch before changes are written. **Overwrite** previews the Markdown and supporting files and keeps a private backup when replacement is available. **Add Duplicate** imports under a unique name and leaves the copy inactive. If the ZIP or a package changes during review, select the ZIP again.

## AI Enhancement

Contextant supports OpenAI-compatible AI providers, including local and external endpoints.

AI enhancement is optional and uses your own provider, model, and API key.

The enhancement workflow includes:

- Provider and model configuration.
- Privacy controls and request approval.
- Context enhancement with diff previews.
- Selective approval of proposed changes.
- Preservation of document headings, Markdown code, and links. Enhance withholds protected code and links from the provider and restores the originals before review.

Open **Project Settings → AI Providers** to configure the endpoint, test the connection, list models, and choose the project's model. Projects can inherit a global provider or use their own configuration. A project API key is stored separately from YAML and only used for its saved endpoint. AI is disabled by default. Choose a privacy policy before enabling it.

Choose **Enhance Project Context** from the project's Context menu to review root and nested documents in order. Approve each request before sending it, then review the diff before applying changes. You can skip any document.

## Download & Import

Use **Settings → Backup & Restore** for project backups and full application migration. Review the ZIP inventory, remap repository paths, then confirm the restore. See the [backup and migration guide](docs/14-backup-restore.md).

In **Project Settings → Backup & Restore**, preview and download the current project's backup ZIP. Use the same tab to restore a backup. **Import Context** in **Project Settings → General** copies selected local agent instructions into `.contextant/` after preview. The Projects menu can still import legacy resource ZIPs.

```sh
ctxt export --context-only --output context.zip
ctxt export --skills-only --output skills.zip
ctxt export --include-skills --output project.zip
ctxt skills export --destination ../other-project
```

Run the destination export again with `--apply <token>` to copy the reviewed skills into the destination's `.agents/skills/`. Existing differing packages block the copy. For compatibility, `ctxt export` without a mode downloads project Markdown, including README and documentation, while excluding skill packages.

Private context requires opt-in. Archives exclude possible secrets and skip unsafe paths. A skill with an excluded or secret-bearing resource is omitted as a whole.

## Migrate an existing project

Preview `ctxt migrate --dir <project>` or use **Preview Legacy Migration** in Settings. Re-run with `--apply <token>` to copy the reviewed layout. Contextant retains legacy originals and records the layout version to keep them out of resolution. If a legacy package needs a conflict decision, pass a JSON file with `--plan <file>` on both runs. See the [data model](docs/04-data-model.md) for the fields. Cleanup is optional. Preview `ctxt migrate --cleanup` and use its token to move reviewed legacy directories to local Trash.

## CLI Reference

| Command | Description |
|---|---|
| `ctxt setup` | Initialize the shared home for projects, skills, and settings |
| `ctxt init` | Initialize and register a project |
| `ctxt status` | Display project status |
| `ctxt resolve` | Resolve project context |
| `ctxt resolve --project-only` | Resolve project context without shared context and settings |
| `ctxt resolve --global` | Resolve global context |
| `ctxt lint` | Validate context |
| `ctxt skills scan` | Discover project skill sources and packages |
| `ctxt skills use <source>` | Preview a single source selection |
| `ctxt skills merge [source...]` | Preview consolidation into `.agents/skills/` |
| `ctxt import [path...]` | Preview importing local agent instructions |
| `ctxt projects` | List registered projects |
| `ctxt profile use <name>` | Activate a context profile |
| `ctxt export` | Export project Markdown |
| `ctxt backup project` | Back up a registered project to ZIP |
| `ctxt backup full` | Back up global data and registered projects to ZIP |
| `ctxt backup inspect <zip>` | Validate and inspect a backup |
| `ctxt restore <zip> --plan <json>` | Preview restore. Apply with the reviewed token |
| `ctxt migrate` | Preview legacy context migration |
| `ctxt handoff` | Print an offline Markdown handoff |
| `ctxt ui` | Launch the local web interface |

Run `ctxt --help` for flags such as `--home`, `--dir`, and `--port`. Set `CONTEXTANT_HOME` to use a different shared home across commands.

## Privacy & Security

Contextant is designed around user-owned, local-first data.

- No mandatory cloud service.
- No mandatory AI provider or API key.
- Local web server bound to `127.0.0.1`.
- Secret scanning before eligible Markdown exports.
- Private content excluded from exports by default.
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
- [Setup and release](docs/10-setup.md)
- [Package changelog](packages/contextant/CHANGELOG.md)
- [Hybrid Architecture](docs/12-hybrid-refactor.md)

## License

MIT
