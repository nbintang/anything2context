# Contextant

*Bring your own AI. Own your context. Use any agent.*

Contextant is an open-source, local-first context manager for AI coding agents. Organize, maintain, and reuse your Markdown context, instructions, and skills across projects without being locked into a specific AI provider or coding tool.

## Features

- **Context Management** — Manage project instructions and open Markdown directly from the sidebar.
- **Visual Editor** — Create and edit context documents through a local web interface.
- **Context Inheritance** — Inherit global context and settings with explicit overrides.
- **Context Profiles** — Switch between context configurations for different workflows.
- **Reusable Context** — Share versioned context blocks across projects.
- **Skills Management** — Organize, inspect, and activate global and project skills.
- **Context Validation** — Detect duplicate instructions, ambiguous overrides, and overlapping content.
- **AI Enhancement** — Improve context using your preferred AI provider, with request approval and diff previews.
- **Import & Export** — Import and export context and skill packages as independent resources.
- **Privacy & Security** — Keep context local, protect credentials, and control private content.

## Getting Started

### Run from source

Requirements:

- Node.js (version specified in `.node-version`)
- pnpm (version specified in `packageManager`)

```sh
pnpm install --frozen-lockfile
pnpm --filter contextant... run build
node packages/contextant/dist/cli.js setup
pnpm ui
```

Open the local URL displayed in your terminal.

### Install via npm

Once the updated CLI is published:

```sh
npm install -g contextant
ctxt setup
```

Initialize a project:

```sh
cd my-project
ctxt init
ctxt ui
```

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

Open the three-dot menu beside a document or folder to rename or delete it. Rename changes the path and preserves the Markdown contents. After you confirm Delete, Contextant moves the item to `.contextant/private/trash/`. Move the item back to its original path to restore it.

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

Project **Skills** discovers packages in project-root agent directories and custom sources such as `.clauder/skills`. A package contains `SKILL.md` with a name and description, plus any scripts, references, assets, or templates it needs.

Choose **Use Single Source** to select one directory in place. Choose **Merge Sources** to copy all sources, selected sources, or individual packages to `.agents/skills/`. Choose **Skip Skills** to leave project skills out of resolution. Preview shows full-package duplicates, conflicts, invalid packages, copy paths, and affected files. Apply saves the reviewed selection or copies. A replacement backs up the existing package first. Global skills use a separate, explicitly configured `settings.skill_source` directory. Existing shared-home skills remain readable.

Discovery paths are candidates. Verify the directories supported by the agent you use. Contextant only reads or copies packages. It never runs scripts or installs dependencies.

## AI Enhancement

Contextant supports OpenAI-compatible AI providers, including local and external endpoints.

AI enhancement is optional and uses your own provider, model, and API key.

The enhancement workflow includes:

- Provider and model configuration.
- Privacy controls and request approval.
- Context enhancement with diff previews.
- Selective approval of proposed changes.
- Preservation of document headings, Markdown code, and links. Enhance withholds protected code and links from the provider and restores the originals before review.

Global provider settings can be inherited or overridden by individual projects. API keys are stored separately from YAML configuration.

Choose **Enhance Project Context** from the project's Context menu to review root and nested documents in order. Approve each request before sending it, then review the diff before applying changes. You can skip any document.

## Import & Export

In **Settings → Export**, select **Context**, **Skills**, or both. The portable ZIP stores managed context in `.contextant/` and complete selected packages in `.agents/skills/`. Import a ZIP through the **Projects** menu and select the resources to restore. **Import Context** in Settings copies selected local agent instructions into `.contextant/` after preview.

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
| `ctxt migrate` | Preview legacy context migration |
| `ctxt ui` | Launch the local web interface |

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
- [Data Model](docs/04-data-model.md)
- [Roadmap](docs/06-roadmap.md)
- [Hybrid Architecture](docs/12-hybrid-refactor.md)

## License

MIT
