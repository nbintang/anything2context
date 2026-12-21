# 03 — Architecture

## Ownership

CLI and server share `storage`, which depends on pure `core`. Core never imports another workspace package. The UI talks to its same-origin server.

TanStack Router drives the static React SPA through browser history. Hono serves the same HTML entry point for browser navigation to nested URLs. API and asset misses retain their own HTTP errors. Project routes use the registry ID, so renaming or relocating a project preserves its links. The workspace root always opens Overview.

- `core/config.ts`: YAML/config validation and deterministic recursive settings merge.
- `core/layering/resolve-context.ts`: ordered layers, explicit document override, provenance and diagnostics.
- `core/skills.ts`: skill validation, package classification, and scoped activation/version resolution.
- `storage/context-home.ts`: explicit override, environment, platform home resolution.
- `storage/workspace.ts`: project discovery, file loading, initialization, registration, migration and context lint.
- `storage/project-context-source.ts`: shared document layout, reserved directories, and legacy discovery.
- `storage/project-skills.ts`: project source inventory, package digests, reviewed editing, activation checks, package operations, consolidation, and distribution.
- `storage/project-archive.ts` and `project-import.ts`: independent context and skill ZIP resources with bounded I/O and validation.
- `storage/ai-provider.ts`: Contextant-owned provider interface backed by the Vercel AI SDK OpenAI-compatible adapter. Model listing stays a bounded direct `/models` request. The adapter uses the configured endpoint and refuses redirects.
- `server`: scoped APIs, preview authorization and local HTTP boundary.

## Pipeline

The shared Backup & Restore pipeline validates manifests in `core`. Storage collects portable files, inspects ZIPs, resolves destinations, and applies reviewed plans with snapshots. The CLI and dashboard use the same storage entry points. Backup routes run behind dashboard authentication and origin checks. See the [backup and migration guide](14-backup-restore.md).

The resolver loads global and project context and settings according to inheritance. Skills resolve from project source selections or the global library in global scope. CLI and UI share discovery, preview, consolidation, and the archive builder. ZIP modes select context, skills, or both, preserving their sibling storage paths.

`ContextLayer` contains scope, configuration and entries. Each entry keeps its source path, scope and parsed document. `Resolution` contains entries, documents, overridden entries, diagnostics and merged settings. The workspace loader reads shared configuration and project Context. Folders group project documents under the same scope.

Settings merge recursively, project values take precedence, and arrays replace. Documents with distinct IDs coexist. Project Context requires unique IDs. An identical legacy copy at the corresponding path is loaded once. Layout migration marks completed legacy paths inactive. Identical document content is deduplicated; repeated instruction lines and overlapping headings generate diagnostics. Context lint reports ambiguous conflicts and repeated instructions. Detection is lexical; arbitrary natural-language contradictions need user review. `inherit_global: false` and `--project-only` omit shared context and settings. Explicit reusable-block pins still resolve.

## I/O and security

Global configuration resides under `~/.contextant/`; projects optionally own `.contextant/`. Source and output directories are independent. Symbolic links/junctions are refused along existing path components. Project API identity must be registered and still initialized. The server binds to `127.0.0.1` by default, checks Host and Origin, and retains revision checks on editor saves.

The server owns dashboard access and session enforcement. The CLI and server share the private password store in `storage`; the browser only receives sanitized auth status. See [dashboard security](13-dashboard-security.md) for local and reverse-proxy deployments.

Downloads exclude private Markdown by default and skip linked files, credential directories, dependency directories, and nested registered projects. Skill packages with unsafe resources or possible credentials are rejected for consolidation or omitted from export. ZIP paths are relative to the project root. CLI writes only the requested archive and refuses to overwrite it.

Writes use cooperative locks where needed and atomic replacement for policy files. Skill preview tokens bind source and destination content to the requested decisions. Copies use exclusive creation and preserve source packages. Reviewed replacements move the existing package to a private backup. Multi-package operations report completed paths if interrupted.

The server binds AI pre-flight approval to the project, source revision, endpoint, model, settings, and messages. Core owns the copy-edit prompts, Zod response schema, Markdown checks, and jsdiff previews. An opted-in model uses native JSON Schema. Other models return JSON text validated against the same schema. The server collects and validates a complete response before allowing review. Suggestions and diagnostics are never included in the save operation. Partial approval reconstructs the document from server-owned edits and checks the revision before writing. Core has no AI SDK or network dependency.

## Existing and future integrations

The original single-layer `resolveProjectContext` and `resolveGlobalContext` exports remain available. No bidirectional sync or MCP implementation existed to preserve. Future MCP callers can use `loadWorkspace` with explicit project identity and consume the same source-aware resolution and skills. Authentication for remote access, automatic registry downloads, versioned skill dependency installation, Git integration and remaining scope layers are not implemented. Agent directories are discovery candidates. Distribution writes the shared package convention without assuming native support in any given agent version.
