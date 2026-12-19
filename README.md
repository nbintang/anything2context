# Contextant

_Keep your context, for you and your AI agents endlessly._

Contextant manages local Markdown context for any coding agent. Keep personal defaults globally, customize each project, and download the project's Markdown as a ZIP.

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

Open **Settings / General** in the local UI to manage context inheritance and skill activation. Open **AI Providers** in global Settings to register providers and set defaults, or in project Settings to choose a provider, model, and privacy policy. Use **Review changes** to inspect each change before saving. Contextant saves the settings to local YAML and preserves custom keys.

In the project's **Settings / AI Providers**, save the provider selection and enter the API key under **Project API key**. The key takes effect immediately for that project and endpoint. Contextant stores it under `private/` in the Contextant home directory, outside the YAML configuration. Existing global environment references still work for projects without a matching local key.

**Enhance document** opens a preview of the exact messages. Select **Approve and send** to submit the request and **Apply reviewed changes** to save the returned diff. Model listing only checks the provider's `/models` endpoint.

Enhance edits the wording of the selected Markdown or document. When enhancing a document with headings, Contextant sends the editable sections in a single request and reassembles the reply around the original headings. It rejects changes to the heading structure. Review the diff to verify that the proposed wording preserves the original meaning.

For a local 9Router endpoint, Enhance sends `X-9Router-Token-Saver: off` so modes such as Caveman and Ponytail do not rewrite the approved request.

Global context supplies defaults. Project configuration recursively overrides matching settings; arrays replace arrays. Different document IDs coexist. Matching IDs require project frontmatter `merge: replace` or `merge: append`; ambiguous overrides are reported by context lint. Replace keeps the project document; append keeps both entries with independent source attribution. Identical documents are deduplicated. Repeated instruction lines and overlapping headings produce diagnostics. Detection is lexical, not a complete natural-language contradiction detector.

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

Set `inherit_global: false` to disable context/settings inheritance. `resolve` reports source paths, scopes, overridden entries, merged settings, and diagnostics through the shared engine. The CLI and server use the same storage loader and pure core resolver.

Place reusable skills in global `skills/`, or project skills in `.contextant/skills/`. Each needs `SKILL.md` with `name` and `description`. Project names override matching global names. Skills remain inactive unless config explicitly enables them; `enabled: false` deactivates them. Optional version pins compare exact metadata versions. Unknown metadata, versions and dependencies remain intact. Skills are discovered and inspectable. The project download includes their Markdown files, including inactive skills. Registry downloads and dependency installation are not implemented.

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
ctxt export --dir /path/to/project --output /path/to/project-context.zip
ctxt export --include-private
ctxt ui --port 3210
```

## Download project Markdown

Open the project's **Settings / Export** and click **Download ZIP**. The archive contains the project's Markdown, including context, rules, skills, README, and docs, with original paths and contents. It includes saved project files across profiles and excludes the separate global library. Downloading leaves the project files untouched.

`ctxt export` saves the same archive as `<project>-context.zip` in the working directory. Use `--dir` to select a project and `--output` to choose a different ZIP path. An existing ZIP is never overwritten.

Private Markdown is excluded by default. Select **Include private Markdown** or pass `--include-private` to include files with `visibility: private`. The ZIP excludes link targets, other registered projects nested in the selected directory, private and credential directories, dependencies, caches, and build output. A possible secret in eligible Markdown blocks the download. Archived Markdown must be UTF-8 or UTF-16 with a BOM. The download is capped at 5,000 Markdown files and 64 MiB of source data.

Agent target settings in older YAML are ignored and retained on disk. Existing agent Markdown is included as ordinary source Markdown when otherwise eligible.

To reopen a ZIP in Contextant, select **+ / Import ZIP** in the Projects sidebar, choose the archive, and select **Import and open**. Imports create separate projects in `imported-projects/` under the Contextant home. Contextant preserves the archived Markdown and initializes fresh project settings with global inheritance disabled.

## One local UI

`ctxt ui` serves a local interface for project selection, context and skill editing, profile settings, and downloads. The server binds to `127.0.0.1`, validates the project identity, checks host and origin, and retains revision checks when editing files.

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
