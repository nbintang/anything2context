# 03 — Architecture

## Ownership

CLI and server compose `storage` and agent `adapters`; both depend on pure `core`. Core never imports another workspace package. UI talks only to the loopback server.

- `core/config.ts`: YAML/config validation and deterministic recursive settings merge.
- `core/layering/resolve-context.ts`: ordered layers, explicit document override, provenance and diagnostics.
- `core/skills.ts`: skill validation and scoped activation/version resolution.
- `storage/context-home.ts`: explicit override, environment, platform home resolution.
- `storage/workspace.ts`: project discovery, file loading, initialization, registration, migration and export validation.
- `storage/export-plan.ts`: bounded output paths, managed Markdown preservation, preview, stale destination checks and atomic file writes.
- `adapters`: independent AGENTS, Claude, Cursor, Gemini and Copilot renderers; declared global-target capabilities suppress repeated global content.
- `server`: scoped APIs, preview authorization and local HTTP boundary.

## Pipeline

Discover project and global home, load validated layers, resolve in core, scan sources and apply visibility, render adapters, preview output, then confirm writes. CLI and UI share the loader, resolver and export planner.

`ContextLayer` contains scope, configuration and entries. Each entry keeps its source path, scope and parsed document. `Resolution` contains entries, documents, overridden entries, diagnostics and merged settings. The current loader supports Global and Project. Workspace, Folder and Task remain future loader work; no placeholder packages or services were added.

Settings merge recursively, project values take precedence, and arrays replace. Documents with distinct IDs coexist. Matching IDs require explicit `merge: replace` or `append`. Identical document content is deduplicated; repeated instruction lines and overlapping headings generate diagnostics. Ambiguous conflicts and repeated instructions block export. Detection is lexical; arbitrary natural-language contradictions need user review. `inherit_global: false` and `--project-only` remove inherited context/settings.

## I/O and security

Global configuration resides under `~/.contextant/`; projects optionally own `.contextant/`. Source and output directories are independent. Symbolic links/junctions are refused along existing path components. Project API identity must be registered and still initialized. Server binds to `127.0.0.1`, checks Host and Origin, and retains revision checks on editor saves.

Export defaults to non-private documents, scans source frontmatter/body before rendering, preserves authored Markdown outside managed blocks, and refuses unmanaged Cursor replacements. Global agent export requires explicit destination and user authorization. Declared `settings.agent_global_targets` avoids exporting inherited global content to agents which already load it. No agent directory is taken over.

Writes use cooperative locks where needed and atomic replacement per file. A multi-file export is not a transaction against arbitrary external filesystem writers; stale destination changes detected before writing cancel the operation. Original legacy files remain intact during migration. Configuration edits and project registration retain backups.

## Existing and future integrations

The original single-layer `resolveProjectContext` and `resolveGlobalContext` exports remain available. No bidirectional sync or MCP implementation existed to preserve. Future MCP callers can use `loadWorkspace` with explicit project identity and consume the same source-aware resolution and skills. Authentication for remote access, automatic registry downloads, versioned skill dependency installation, Git integration and remaining scope layers are not implemented.
