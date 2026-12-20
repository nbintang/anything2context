# 03 — Architecture

## Ownership

CLI and server share `storage`, which depends on pure `core`. Core never imports another workspace package. UI talks only to the loopback server.

TanStack Router drives the static React SPA through browser history. Hono serves the same HTML entry point for browser navigation to nested URLs. API and asset misses retain their own HTTP errors. Project routes use the registry ID, so renaming or relocating a project preserves its links. The workspace root always opens Overview.

- `core/config.ts`: YAML/config validation and deterministic recursive settings merge.
- `core/layering/resolve-context.ts`: ordered layers, explicit document override, provenance and diagnostics.
- `core/skills.ts`: skill validation and scoped activation/version resolution.
- `storage/context-home.ts`: explicit override, environment, platform home resolution.
- `storage/workspace.ts`: project discovery, file loading, initialization, registration, migration and context lint.
- `storage/project-archive.ts`: project Markdown collection, visibility and secret checks, bounded ZIP generation.
- `storage/ai-provider.ts`: Contextant-owned provider interface backed by the Vercel AI SDK OpenAI-compatible adapter. Model listing stays a bounded direct `/models` request. The adapter uses the configured endpoint and refuses redirects.
- `server`: scoped APIs, preview authorization and local HTTP boundary.

## Pipeline

The resolver loads project Context documents and combines project settings and skills with shared defaults when inheritance is enabled. Downloads use a separate file-first pipeline that reads eligible Markdown from the selected project, applies visibility and secret checks, and creates a ZIP without rewriting its contents. CLI and UI share the archive builder.

`ContextLayer` contains scope, configuration and entries. Each entry keeps its source path, scope and parsed document. `Resolution` contains entries, documents, overridden entries, diagnostics and merged settings. The workspace loader reads shared configuration and project Context. Folders group project documents under the same scope.

Settings merge recursively, project values take precedence, and arrays replace. Documents with distinct IDs coexist. Project Context requires unique IDs. The canonical directory takes precedence over legacy root copies with the same ID. Identical document content is deduplicated; repeated instruction lines and overlapping headings generate diagnostics. Context lint reports ambiguous conflicts and repeated instructions. Detection is lexical; arbitrary natural-language contradictions need user review. `inherit_global: false` and `--project-only` omit shared settings and skills. Explicit reusable-block pins still resolve.

## I/O and security

Global configuration resides under `~/.contextant/`; projects optionally own `.contextant/`. Source and output directories are independent. Symbolic links/junctions are refused along existing path components. Project API identity must be registered and still initialized. Server binds to `127.0.0.1`, checks Host and Origin, and retains revision checks on editor saves.

Downloads exclude private Markdown by default and skip linked files, credential directories, dependency directories, and nested registered projects. ZIP paths are relative to the project root. CLI writes only the requested archive and refuses to overwrite it.

Writes use cooperative locks where needed and atomic replacement per file. Original legacy files remain intact during migration. Configuration edits and project registration retain backups.

The server binds AI pre-flight approval to the project, source revision, endpoint, model, settings, and messages. Core owns the copy-edit prompts, Zod response schema, Markdown checks, and jsdiff previews. An opted-in model uses native JSON Schema. Other models return JSON text validated against the same schema. The server collects and validates a complete response before allowing review. Suggestions and diagnostics are never included in the save operation. Partial approval reconstructs the document from server-owned edits and checks the revision before writing. Core has no AI SDK or network dependency.

## Existing and future integrations

The original single-layer `resolveProjectContext` and `resolveGlobalContext` exports remain available. No bidirectional sync or MCP implementation existed to preserve. Future MCP callers can use `loadWorkspace` with explicit project identity and consume the same source-aware resolution and skills. Authentication for remote access, automatic registry downloads, versioned skill dependency installation, Git integration and remaining scope layers are not implemented.
