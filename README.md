# Contextant

_Keep your context, for you and your AI agents endlessly._

Contextant manages local Markdown context for any coding agent. Install once, keep personal defaults globally, customize each project, and export resolved instructions.

## Run locally

Use Node.js matching `.node-version` (26) and pnpm matching `packageManager`.

```powershell
pnpm install --frozen-lockfile
pnpm --filter contextant... run build
node packages/contextant/dist/cli.js setup
pnpm ui
```

Open the printed loopback URL. Setup creates `~/.contextant/` without requiring a project. On Windows this is `%USERPROFILE%\.contextant`. Source data remains local for npm global installs, npx, and checkout runs.

```sh
npm install -g contextant
ctxt setup
cd my-project
ctxt init
ctxt resolve
ctxt export
ctxt ui
```

These changes must be released before the npm package provides the new commands. Use the local build meanwhile.

## Sources and scope

```text
~/.contextant/
  config.yaml
  context/preferences.md
  skills/<name>/SKILL.md
  templates/
  registries.yaml
  projects.yaml
  cache/

<project>/.contextant/
  config.yaml
  context/project.md
  skills/<name>/SKILL.md
  rules/
  .gitignore
```

`setup` initializes global files. `init` initializes and registers the selected project; it no longer means global setup. `init --global` aliases setup. Both are idempotent and preserve existing files. Project context/configuration can be committed. Keep credentials under ignored `private/` or outside this directory; never put secrets in shared files.

Home precedence: `--home <directory>`, `CONTEXTANT_HOME`, then `~/.contextant/`. Project discovery searches parent directories from cwd or `--dir`, choosing the nearest project. Global data directories are excluded from discovery. Global operations work outside projects.

## Resolution and configuration

Global context supplies defaults. Project configuration recursively overrides matching settings; arrays replace arrays. Different document IDs coexist. Matching IDs require project frontmatter `merge: replace` or `merge: append`; ambiguous overrides are reported and block export. Replace keeps the project document; append keeps both entries with independent source attribution. Identical documents are deduplicated. Repeated instruction lines and overlapping headings produce diagnostics. Detection is lexical, not a complete natural-language contradiction detector.

```yaml
schema_version: 1
inherit_global: true
targets: [agents-md, claude-md, cursor]
settings:
  editor:
    indent: 2
  # Declare targets whose agents already load separately exported global files.
  agent_global_targets: []
skills:
  review:
    enabled: true
    version: 1.0.0
```

Set `inherit_global: false` to disable context/settings inheritance. `resolve` reports source paths, scopes, overridden entries, merged settings, and diagnostics through the shared engine. The CLI and server use the same storage loader and pure core resolver.

Place reusable skills in global `skills/`, or project skills in `.contextant/skills/`. Each needs `SKILL.md` with `name` and `description`. Project names override matching global names. Skills remain inactive unless config explicitly enables them; `enabled: false` deactivates them. Optional version pins compare exact metadata versions. Unknown metadata, versions and dependencies remain intact. Skills are discovered and inspectable; they are not executed or automatically injected into exports. Registry downloads and dependency installation are not implemented.

## CLI

```sh
ctxt setup
ctxt init --dir /path/to/project
ctxt status
ctxt resolve
ctxt resolve --global
ctxt resolve --project-only
ctxt lint
ctxt skills
ctxt skills --global
ctxt projects
ctxt projects --dir /path/to/existing-project
ctxt export
ctxt export --project-only
ctxt export --targets agents-md,gemini,copilot
ctxt export --include-private
ctxt export --global --dir /explicit/agent/configuration/directory --include-private
ctxt ui --port 3210
```

Export targets: `agents-md` (`AGENTS.md`), `claude-md` (`CLAUDE.md`), `cursor` (`.cursor/rules/*.mdc`), `gemini` (`GEMINI.md`), and `copilot` (`.github/copilot-instructions.md`). Default setup selects the original three. `--dir` chooses an explicit project/export destination; without it, export uses the discovered project root or cwd.

Export scans source frontmatter and bodies, blocks unresolved conflicts/repeated instructions, and excludes private documents by default. `--include-private` explicitly authorizes including private content in output that may be committed. `--yes` authorizes writing the displayed diff; it does not enable private content. Global export requires `--global` and an explicit destination; no agent home is modified implicitly. Choose only the intended directory, such as `~/.claude` for `CLAUDE.md`; Contextant never takes ownership of the agent directory.

When agents already load their global files, configure `settings.agent_global_targets` with those adapter IDs or use `--project-only`. Those adapters omit inherited global documents during project export. Global export still renders global documents.

Markdown exports preserve user-authored text outside `contextant:start` / `contextant:end` markers. Existing unmanaged Cursor rules are refused rather than overwritten. Previewed destinations are checked again before writing. Symlinks/junctions and paths outside the authorized root are rejected. Multi-file exports use a cooperative lock and atomic writes per file; they are not a filesystem transaction against external editors.

## One local UI

`ctxt ui` serves a single local interface. Select Global Context or a registered project, register initialized projects, edit Markdown/visual/form content, inspect resolution/source attribution and skills, edit YAML settings after review, and preview/confirm project export. Dirty context/settings prevent scope switching. API requests validate registered project identity. The server binds to `127.0.0.1`, checks host/origin and keeps optimistic concurrency protection.

Global agent-home export is intentionally explicit through the CLI. Templates and registry definitions are file-managed; dedicated library screens are not implemented. Context inspection is currently structured JSON rather than a graphical inheritance tree.

## Existing data and migration

Legacy `<source>/global/**/*.md` and `<source>/*.md` remain readable when canonical `context/` has no Markdown. Setup does not add a new example document over legacy content. Migration preserves bytes and scope; it does not reclassify project-specific instructions as global.

```sh
ctxt migrate --global                    # preview global legacy copies
ctxt migrate --global --yes              # copy into context/, keep originals
ctxt migrate --dir /path/to/project      # preview project migration
ctxt migrate --dir /path/to/project --yes
```

Originals are retained as backups. Destination conflicts fail before writes; matching copies are idempotent. Review all planned files before applying. Once canonical files exist, they take precedence over legacy files. Existing configuration edits through the UI keep a `.bak`; project registration keeps `projects.yaml.bak`. No legacy files or skills are deleted.

## Development

```sh
pnpm lint
pnpm typecheck
pnpm test
pnpm build
pnpm test:ui
```

Browser tests require an installed Playwright browser. Existing Edge can be selected with `CONTEXTANT_BROWSER_CHANNEL=msedge`. Tests isolate home/project paths with temporary directories.

See [architecture](docs/03-architecture.md), [data model](docs/04-data-model.md), [roadmap](docs/06-roadmap.md), and [hybrid implementation notes](docs/12-hybrid-refactor.md).

## License

MIT.

### Project profiles and reusable context

Open **Add Project** in the editor sidebar to browse or enter a local directory. Inspect it, then register the existing project or confirm initialization. Rename changes the registry label. Relocate points the same record to its new directory. Remove forgets the registration and preserves the files.

Use the **Context profile** selector or run `ctxt profile use debugging`. Documents can declare `profiles: [debugging, testing]`; untagged documents apply to every profile. For one invocation, use `ctxt resolve --profile testing`. Reusable blocks use exact versions in an `includes` list. See the [data model](docs/04-data-model.md#profiles-and-reusable-blocks) for the library layout and visibility rules.
