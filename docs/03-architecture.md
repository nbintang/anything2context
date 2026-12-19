# 03 — Architecture

## Ownership

CLI and server share `storage`, which depends on pure `core`. Core never imports another workspace package. UI talks only to the loopback server.

- `core/config.ts`: YAML/config validation and deterministic recursive settings merge.
- `core/layering/resolve-context.ts`: ordered layers, explicit document override, provenance and diagnostics.
- `core/skills.ts`: skill validation and scoped activation/version resolution.
- `storage/context-home.ts`: explicit override, environment, platform home resolution.
- `storage/workspace.ts`: project discovery, file loading, initialization, registration, migration and context lint.
- `storage/project-archive.ts`: project Markdown collection, visibility and secret checks, bounded ZIP generation.
- `server`: scoped APIs, preview authorization and local HTTP boundary.

## Pipeline

The resolver loads global and project layers for inspection. Downloads use a separate file-first pipeline that reads eligible Markdown from the selected project, applies visibility and secret checks, and creates a ZIP without rewriting its contents. CLI and UI share the archive builder.

`ContextLayer` contains scope, configuration and entries. Each entry keeps its source path, scope and parsed document. `Resolution` contains entries, documents, overridden entries, diagnostics and merged settings. The current loader supports Global and Project. Workspace, Folder and Task remain future loader work; no placeholder packages or services were added.

Settings merge recursively, project values take precedence, and arrays replace. Documents with distinct IDs coexist. Matching IDs require explicit `merge: replace` or `append`. Identical document content is deduplicated; repeated instruction lines and overlapping headings generate diagnostics. Context lint reports ambiguous conflicts and repeated instructions. Detection is lexical; arbitrary natural-language contradictions need user review. `inherit_global: false` and `--project-only` remove inherited context/settings.

## I/O and security

Global configuration resides under `~/.contextant/`; projects optionally own `.contextant/`. Source and output directories are independent. Symbolic links/junctions are refused along existing path components. Project API identity must be registered and still initialized. Server binds to `127.0.0.1`, checks Host and Origin, and retains revision checks on editor saves.

Downloads exclude private Markdown by default and skip linked files, credential directories, dependency directories, and nested registered projects. ZIP paths are relative to the project root. CLI writes only the requested archive and refuses to overwrite it.

Writes use cooperative locks where needed and atomic replacement per file. Original legacy files remain intact during migration. Configuration edits and project registration retain backups.

## Existing and future integrations

The original single-layer `resolveProjectContext` and `resolveGlobalContext` exports remain available. No bidirectional sync or MCP implementation existed to preserve. Future MCP callers can use `loadWorkspace` with explicit project identity and consume the same source-aware resolution and skills. Authentication for remote access, automatic registry downloads, versioned skill dependency installation, Git integration and remaining scope layers are not implemented.
