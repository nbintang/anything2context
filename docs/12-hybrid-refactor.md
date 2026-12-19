# 12 — Hybrid Refactor: Audit and Implementation

> Catatan historis. Ekspor per agent telah digantikan oleh unduhan ZIP Markdown proyek dari Settings dan CLI.

## Original state

The repository contained core Markdown/YAML parsing, single-layer project/global resolvers, a secret scanner, three export adapters, a bundled CLI, filesystem editor storage, a loopback Hono server, and a React visual/Markdown/form editor. There was no MCP server, skills manager, registry downloader, bidirectional synchronization, database, or hierarchical context engine.

The immediately preceding change made source storage global-only under `~/.contextant/global/`, while exports still targeted cwd. Project discovery, configuration merging, skills resolution and project selection were absent. Source paths were coupled to one editor root, export replaced entire authored files, and visibility was retained as metadata without excluding private content.

Baseline verification: 59 tests in 9 files passed before this refactor.

## Implemented system

The installation location is independent of source data. `setup` initializes global source/configuration; `init` initializes and registers a project. Explicit `--home` overrides `CONTEXTANT_HOME`, which overrides platform home lookup. Project discovery finds the nearest initialized ancestor, excluding global data directories.

Core resolves ordered, source-aware layers without disk access. The loader supplies Global and Project. Configuration merges recursively; project values replace matching scalar/array values. Markdown conflicts require explicit document `merge: replace` or `append`. Resolution records sources, scopes, overridden entries and lexical diagnostics. Exact document duplicates are omitted; repeated instruction lines and overlapping sections require review. Global inheritance can be disabled.

Skills are parsed from both scopes. Metadata is retained, project names override global names, duplicate names in one scope fail, activation is explicit, and exact version pins are checked. Skills remain untrusted content and are neither executed nor automatically inserted into context output.

Five independent adapters render canonical resolved documents. Export validates source secrets, filters private documents unless authorized, respects declared separately loaded agent globals, and produces managed Markdown updates with diffs. Authored text outside markers remains intact. Unmanaged Cursor replacements fail. Explicit global export never automatically chooses another agent home.

Storage checks path boundaries and rejects symbolic links/junctions. Export plans recheck destination contents after preview and serialize cooperating writes with an exclusive lock. Each output file is replaced atomically. UI configuration writes retain a backup and reject stale revisions. Project registration uses an exclusive lock and preserves its original registry backup.

One loopback UI manages registered project roots and global data. It supports source editing, project registration/selection, JSON inspection of provenance/inheritance/skills, raw configuration editing with diff review, and confirmed project export. Unknown or no-longer-initialized projects are refused by scoped API operations. Unsaved context/settings prevent changing scope.

## Usage and structure

See [README](../README.md) for the complete directory layout, configuration examples, CLI examples and migration commands. `init` changes meaning to project initialization; global setup is available as `setup` or `init --global`. Existing parser/single-layer exports remain available for internal callers.

Global canonical Markdown is under `~/.contextant/context/`; project canonical Markdown is under `<project>/.contextant/context/`. Both scopes have independent configuration and skills. Global registry/project configuration and cache remain outside shared project sources.

## Migration

Root Markdown and legacy `global/` sources remain readable when canonical `context/` is empty. `migrate --global` or `migrate --dir <project>` previews each source/destination. `--yes` copies without deleting or rewriting originals. Original files therefore remain the backup. Existing identical copies are skipped; conflicting targets fail before copies begin. Migration preserves v1 metadata, body bytes and document scope. No automatic private/project-to-global reclassification occurs. Skills remain in their original scope directories.

## Verification and environment

Verification: 72 tests across 11 files pass; lint, typecheck and build pass. One Edge browser scenario passes, covering project registration/selection, configuration diff/confirmation, confirmed project export, visual/Markdown/form editing and unchanged source bytes before confirmation. Tests cover idempotent setup, home overrides, nearest project discovery, project-only/global-only resolution, settings merging, explicit overrides, duplicate/conflict reporting, disabled inheritance, private filtering, source scanning, scoped/pinned skills, modular adapter snapshots, preserved authored output, stale export previews, link/path rejection, migration conflicts, registry isolation, UI configuration concurrency and multi-project export authorization.

Tests use temporary homes and project directories. This environment runs Windows with Node 24.1.0, while the repository declares Node ^26.13.0; checks emit the existing engine warning. Node 26 and macOS/Linux execution still require their respective CI/runtime checks. Browser verification uses installed Microsoft Edge. Existing editor lint warnings and Vite bundle-size warnings are not introduced by this architecture change.

## Known limits and remaining work

- Workspace, Folder and Task loaders are not implemented. The core layer model can be extended without introducing another resolver.
- Contradiction detection is lexical and conservative, not complete natural-language inference.
- Skills are discovered/activated in the resolved workspace; registry downloads, dependency installation and automatic skill export are not implemented.
- Templates and registry definitions remain file-managed. The UI does not yet have dedicated library screens or a graphical inheritance tree.
- `rules/` is reserved; the current context parser accepts `type: context`, not generalized rule/template documents.
- Global agent-home export is CLI-only and requires an explicit destination; there is no implicit home-directory takeover.
- The API is local-only. Remote authentication and MCP transport remain future work; future MCP code should validate exact project identity before using the shared loader.
- File guards and cooperative locks do not create an OS-wide filesystem transaction against arbitrary external writers. A process crash during a multi-file export can leave some outputs written; sources remain intact. A stale export/registry lock requires inspection and manual removal.
- Existing unmanaged Cursor rules are refused. Existing legacy generated Markdown without managed markers is preserved as authored text; review the first export for old generated duplication before adopting managed blocks.
- No new external dependency was added. The server now depends on the existing workspace adapters package to share the export renderers.

## Changed files

The list includes preceding global-storage changes that this refactor builds upon. The obsolete `packages/contextant/src/cli/fs.ts` helper file was removed; its unused template/path helpers no longer own storage behavior. The core diff formatter now has a browser-safe public subpath to avoid loading schema initialization in the UI under CSP.

- `.changeset/global-context-home.md`
- `docs/01-overview.md`
- `docs/02-features.md`
- `docs/03-architecture.md`
- `docs/04-data-model.md`
- `docs/06-roadmap.md`
- `docs/09-project-structure.md`
- `docs/10-setup.md`
- `docs/12-hybrid-refactor.md`
- `packages/adapters/src/copilot.ts`
- `packages/adapters/src/gemini.ts`
- `packages/adapters/src/index.ts`
- `packages/adapters/test/__snapshots__/adapters.test.ts.snap`
- `packages/adapters/test/adapters.test.ts`
- `packages/contextant/README.md`
- `packages/contextant/src/cli/export.ts`
- `packages/contextant/src/cli/fs.ts`
- `packages/contextant/src/cli/index.ts`
- `packages/contextant/src/cli/init.ts`
- `packages/contextant/test/cli.test.ts`
- `packages/core/package.json`
- `packages/core/src/config.ts`
- `packages/core/src/index.ts`
- `packages/core/src/layering/resolve-context.ts`
- `packages/core/src/layering/resolve-project-context.ts`
- `packages/core/src/skills.ts`
- `packages/core/test/hybrid.test.ts`
- `packages/core/test/resolve-project-context.test.ts`
- `packages/server/package.json`
- `packages/server/src/index.ts`
- `packages/server/test/context-api.test.ts`
- `packages/storage/src/context-home.ts`
- `packages/storage/src/context-store.ts`
- `packages/storage/src/export-plan.ts`
- `packages/storage/src/index.ts`
- `packages/storage/src/workspace.ts`
- `packages/storage/test/workspace.test.ts`
- `packages/ui/src/App.tsx`
- `packages/ui/src/ContextEditor.tsx`
- `packages/ui/src/Management.tsx`
- `packages/ui/test/context-editor.e2e.ts`
- `pnpm-lock.yaml`
- `README.md`
