# Contextant

*Bring your own AI. Own your context. Use any agent.*

Contextant is an open-source, local-first context manager for AI coding agents. Organize, maintain, and reuse your Markdown context, instructions, and skills across projects without being locked into a specific AI provider or coding tool.

## Features

- **Context Management** — Manage project instructions and open Markdown directly from the sidebar.
- **Visual Editor** — Create and edit context documents through a local web interface.
- **Context Inheritance** — Share skills and settings across projects with explicit overrides.
- **Context Profiles** — Switch between context configurations for different workflows.
- **Reusable Context** — Share versioned context blocks across projects.
- **Skills Management** — Organize, inspect, and activate global and project skills.
- **Context Validation** — Detect duplicate instructions, ambiguous overrides, and overlapping content.
- **AI Enhancement** — Improve context using your preferred AI provider, with request approval and diff previews.
- **Import & Export** — Import and export project Markdown as ZIP archives.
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

Context documents live in each project. The shared home holds libraries and settings.

### Global

```text
~/.contextant/
├── config.yaml
├── skills/
├── templates/
├── blocks/
├── registries.yaml
├── projects.yaml
└── cache/
```

The shared home stores project registration, reusable blocks, templates, skills, and default settings.

### Project

```text
<project>/.contextant/
├── config.yaml
├── context/
│   ├── project.md
│   └── backend/api.md
├── skills/
└── .gitignore
```

Project Context stores Markdown alongside project skills and configuration. Expand **Context** in a project's sidebar to open a file or create a document or folder. Create one level of folders under `context/`.

The workspace opens at `/`. Bookmark any project view or Markdown document. A document link uses `/projects/<project-id>/context?file=context%2Fbackend%2Fapi.md`. Renaming or relocating the project preserves the link. Browser Back and Forward use the same draft protection as the sidebar.

Plain UTF-8 Markdown in `context/` opens and resolves as private project Context. Include private Markdown when exporting these files to ZIP.

Open the three-dot menu beside a document or folder to rename or delete it. Rename changes the path and preserves the Markdown contents. After you confirm Delete, Contextant moves the item to `.contextant/private/trash/`. Move the item back to its original path to restore it.

## Context Resolution

Resolved Context uses project documents. Projects inherit shared settings and skills by default. Legacy Global Context and Rules files remain on disk outside the active workflow.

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

Set `inherit_global: false` to use project settings and skills. Any reusable blocks explicitly pinned by project documents still resolve.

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

Skills are stored in global or project-level `skills/` directories. Each skill requires a `SKILL.md` file containing `name` and `description` metadata.

Project skills override global skills with matching names. Skills must be explicitly enabled through configuration.

Registry downloads and automatic dependency installation are not currently supported.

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

Export project Markdown through the local interface or CLI:

```sh
ctxt export
```

Specify a custom output location:

```sh
ctxt export --output project-context.zip
```

The ZIP archive preserves project Markdown files and their directory structure, including context, skills, README, and documentation. Legacy `.contextant/rules/` stays outside the ZIP.

Private Markdown is excluded by default. Credentials, dependencies, caches, and build artifacts are excluded.

Existing ZIP archives can be imported through **Projects → Import ZIP**.

## CLI Reference

| Command | Description |
|---|---|
| `ctxt setup` | Initialize the shared home for projects, skills, and settings |
| `ctxt init` | Initialize and register a project |
| `ctxt status` | Display project status |
| `ctxt resolve` | Resolve project context |
| `ctxt resolve --project-only` | Resolve Context without shared settings and skills |
| `ctxt lint` | Validate context |
| `ctxt skills` | Inspect available skills |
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
