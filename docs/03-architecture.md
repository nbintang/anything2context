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
- `storage/ai-provider.ts`: Anything2Context-owned provider interface backed by the Vercel AI SDK OpenAI-compatible adapter. Model listing stays a bounded direct `/models` request. The adapter uses the configured endpoint and refuses redirects.
- `server`: scoped APIs, preview authorization and local HTTP boundary.

The dashboard server composes authentication, domain routes, and the static SPA in `app.ts`. Routes handle HTTP input and output. Application services coordinate project, Context, AI, and skill operations through storage and core. The workspace export `@anything2context/server/services` exposes those operations to trusted adapters. Each adapter owns its caller authorization and project boundaries. See the [server module and endpoint map](19-server-architecture.md).

## Pipeline

The shared Backup & Restore pipeline validates manifests in `core`. Storage collects portable files, inspects ZIPs, resolves destinations, and applies reviewed plans with snapshots. The CLI and dashboard use the same storage entry points. Backup routes run behind dashboard authentication and origin checks. See the [backup and migration guide](14-backup-restore.md).

The resolver loads global and project context and settings according to inheritance. Skills resolve from project source selections or the global library in global scope. CLI and UI share discovery, preview, consolidation, and the archive builder. ZIP modes select context, skills, or both, preserving their sibling storage paths.

`ContextLayer` contains scope, configuration and entries. Each entry keeps its source path, scope and parsed document. `Resolution` contains entries, documents, overridden entries, diagnostics and merged settings. The workspace loader reads shared configuration and project Context. Folders group project documents under the same scope.

Settings merge recursively, project values take precedence, and arrays replace. Documents with distinct IDs coexist. Project Context requires unique IDs. An identical legacy copy at the corresponding path is loaded once. Layout migration marks completed legacy paths inactive. Identical document content is deduplicated; repeated instruction lines and overlapping headings generate diagnostics. Context lint reports ambiguous conflicts and repeated instructions. Detection is lexical; arbitrary natural-language contradictions need user review. `inherit_global: false` and `--project-only` omit shared context and settings. Explicit reusable-block pins still resolve.

## Agent Instructions

The core classifies native instruction paths. Storage owns discovery, revision checks, reviewed writes and private recovery. The authenticated Dashboard and local CLI share the service. MCP delivers instructions separately from Context.

## Project to Context

The STDIO server exposes repository analysis and reviewed persistence when launched with one authorized project root. Storage owns bounded discovery, session state, evidence validation, project registration, and reviewed context batches. The built-in skill guides the connected agent's interpretation and writing. The existing Dashboard reads the generated Markdown through the normal Context store. See [the MCP guide](18-mcp.md#project-to-context).

## I/O and security

Global configuration resides under `~/.a2c/`; projects optionally own `.a2c/`. Source and output directories are independent. Symbolic links/junctions are refused along existing path components. Project API identity must be registered and still initialized. The server binds to `127.0.0.1` by default, checks Host and Origin, and retains revision checks on editor saves.

The server owns dashboard access and session enforcement. The CLI and server share the private password store in `storage`; the browser only receives sanitized auth status. See [dashboard security](13-dashboard-security.md) for local and reverse-proxy deployments.

Downloads skip linked files, credential directories, dependency directories, and nested registered projects. Skill packages with unsafe resources or possible credentials are rejected for consolidation or omitted from export. ZIP paths are relative to the project root. CLI writes only the requested archive and refuses to overwrite it.

Writes use cooperative locks where needed and atomic replacement for policy files. Skill preview tokens bind source and destination content to the requested decisions. Copies use exclusive creation and preserve source packages. Reviewed replacements move the existing package to a private backup. Multi-package operations report completed paths if interrupted.

The server binds AI pre-flight approval to the project, source revision, endpoint, model, settings, and messages. Core owns the copy-edit prompts, Zod response schema, Markdown checks, and jsdiff previews. An opted-in model uses native JSON Schema. Other models return JSON text validated against the same schema. The server collects and validates a complete response before allowing review. Suggestions and diagnostics are never included in the save operation. Partial approval reconstructs the document from server-owned edits and checks the revision before writing. Core has no AI SDK or network dependency.

## Existing and future integrations

The original single-layer `resolveProjectContext` and `resolveGlobalContext` exports remain available. The bundled [MCP server](18-mcp.md) verifies registered project IDs and uses `loadWorkspace` for source-aware context and skills. Its read-only STDIO interface checks project boundaries and detects possible secrets. Agent directories are discovery candidates. Distribution writes the shared package convention.

## My Skills

The dashboard's Skills Library lists managed packages under `skills/`, the active project's skill inventory, and the configured global source. Configured packages have a read-only preview. The project resolver and dashboard share source discovery. Organization and provenance use versioned files under
`managed-skill-metadata/`. Reviewed deletions go to `managed-skill-trash/`.
Replaced packages and removed resources are retained under
`managed-skill-recovery/`. These directories are reserved from context loading.

Configured external global sources continue to serve resolution. My Skills
imports copy selected packages into managed storage. Full backups distinguish
managed packages from configured external packages. Restore keeps recovered
external copies under `managed-skill-recovery/external-skills/`.

ZIP, folder, and public GitHub import supply candidates to the same validation,
conflict review, and managed storage code. GitHub imports pin the fetched ZIP to
a resolved commit and require no credentials. Validation reports structural,
file, and content findings. Imported scripts remain passive files.

## Agent Sources

Agent Sources starts discovery when its tab opens. Storage probes executable
paths without running agents. A separate bounded scan reads manifests and
stats supporting files. It reads package contents for preview, comparison when
needed, and reviewed import. The detected inventory compares canonical
locations against managed packages, the active project's skills, and the
configured global source.

Custom paths and disabled sources live in the local, versioned
`agent-sources.toml` preferences file. Package reads accept IDs from the latest
scan and revalidate the source. The existing managed import API accepts these
IDs, rereads their contents when applying a review, and writes through the
same validation, revision checks, and replacement backups used for ZIP and
folder imports. Local source paths stay out of portable provenance.

The definition registry recognizes Claude Code, Codex CLI, Cursor, Gemini CLI,
GitHub Copilot CLI, and OpenCode by executable evidence. It treats
`~/.agents/skills` as shared, and the Codex legacy and Cursor user directories as
compatibility candidates. Scans respect local absolute overrides for
`CODEX_HOME`, `GEMINI_CLI_HOME`, and `XDG_CONFIG_HOME`. A directory can remain
available after its agent has been removed.

## Discover

The manual GitHub Actions workflow verifies approved pinned sources and publishes
a versioned manifest and content-addressed JSON snapshot to GitHub Pages. Core owns the shared
schema, path rules, and skill parser. The local dashboard validates catalog
metadata, size, and checksum before replacing `cache/discover.snapshot`
atomically. Storage builds a MiniSearch index once per loaded catalog version.
Manifest ETags are scoped to the configured source. Failed updates retain the
validated catalog for offline search. Relationship checks use managed inventory.
Reviewed imports record the catalog version in managed provenance.

Discover uses the managed skills API under the existing dashboard access
controls. A catalog ID and commit identify the package to retrieve. Storage
resolves the reference from the validated cache and hands the pinned archive
candidate to the same review, validation, and persistence pipeline as manual
GitHub imports. The registry catalog and search index are derived data.
