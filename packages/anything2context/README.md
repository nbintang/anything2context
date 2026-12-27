# Anything2Context

_Turn anything into context._

An open-source, local-first context engineering platform for AI agents.

Anything2Context manages AI coding context and skills as Markdown files on your machine. The npm package includes the CLI, local web server, and browser editor.

## Install the alpha

The `0.4.0-alpha.2` preview requires Node.js 26.13.0 or newer in the 26.x line. The package supports Windows and Linux. macOS is currently excluded.

After the `alpha` dist-tag is published, install it explicitly:

```sh
npm install -g anything2context@alpha
a2c --version
a2c setup
cd my-project
a2c init
a2c ui
```

Open the URL printed by `a2c ui`. The local server binds to `127.0.0.1` and uses port 3210 by default. Use `a2c ui --port 4000` to choose another port. Both `anything2context` and `a2c` run the same CLI.

Use `a2c --help` to see available commands and `a2c backup project --help` for subcommand help. Progress indicators appear in interactive terminals. Commands that print JSON can be piped as usual.

Protect the dashboard from **Settings → Privacy & Security** or with `a2c auth set-password`. Use `a2c auth reset-password` from a local terminal to recover access. See the [dashboard security guide](https://github.com/nbintang/anything2context/blob/main/docs/13-dashboard-security.md) for self-hosting and HTTPS.

Run without a global install:

```sh
npx anything2context@alpha setup
npx anything2context@alpha init
npx anything2context@alpha ui
```

## Files and projects

- `~/.a2c/` holds shared context, settings, templates, blocks, and the project registry. Override the location with `--home <path>` or `A2C_HOME`.
- `<project>/.a2c/` holds project Markdown and YAML settings. Project settings can override shared settings. Anything2Context finds the nearest initialized project when commands run from a subdirectory.
- `<project>/.agents/skills/` is the consolidation destination for project skills. Skills can also be used in place from a detected or configured source.

Use the project sidebar to open or create folders and documents. Choose Visual or Markdown mode. Saving changes shows a diff. Create and Rename format names such as `Design Notes.MD` to `design-notes.md`. Delete moves the item to project-local Trash after confirmation.

## Resolve context and manage skills

```sh
a2c status
a2c profile use debugging
a2c resolve
a2c resolve --project-only
a2c lint
a2c skills scan
```

Projects inherit global context and settings by default. Shared-home skills use a separate library. Project skills follow the project source selection and activation settings.

In **Skills**, search, filter, sort, edit packages, or drop a ZIP to import it. Anything2Context reviews the whole batch when a conflict is detected. **Overwrite** previews the changes and backs up the existing package when replacement is available. **Add Duplicate** keeps both packages and leaves the new copy inactive. Anything2Context treats skill scripts and assets as files.

## Download, import, and migrate

Open **Settings → Backup & Restore** to move one project or your entire portable Anything2Context environment. In the terminal, use `a2c backup full`, `a2c backup project <id>`, and `a2c restore <zip>`. Review the destination mapping and diff before applying the restore. See the [backup and migration guide](https://github.com/nbintang/anything2context/blob/main/docs/14-backup-restore.md).

```sh
a2c export --context-only --output context.zip
a2c export --skills-only --output skills.zip
a2c export --include-skills --output project.zip
```

In the browser, use **Project Settings → Backup & Restore** to preview, download, or restore a project backup. The Projects menu can import legacy resource ZIPs.

`a2c export` without a resource flag exports project Markdown and excludes skill packages. Use `--dir <project>` to select the project and `--output <file.zip>` to name the archive. Use `--include-private` to opt in to private Markdown. Files flagged for possible secrets are skipped. An affected skill package is skipped as a whole.

For an older project layout, preview and apply the reviewed migration:

```sh
a2c migrate --dir my-project
a2c migrate --dir my-project --apply <token>
```

Migration copies files and preserves the originals. Use `a2c migrate --cleanup` to preview moving preserved legacy directories to Trash. See the [migration guide](https://github.com/nbintang/anything2context#migrate-an-existing-project) for conflict plans.

## Optional AI and handoff

Use **Project Settings → AI Providers** to select an OpenAI-compatible endpoint and model. Global settings can be inherited. A project key is stored separately from YAML and scoped to the saved endpoint.

AI enhancement is off by default. With enhancement enabled, review the data and destination before approving a request, then review the proposed diff before saving. Enhance a selection, one document, or all project Context documents in sequence.

```sh
a2c handoff --objective "Document the project API" --summary "Reviewed routes"
```

Handoff generates Markdown from local information without calling an AI provider. Run `a2c --help` for the command list.

## Links

- [GitHub and full usage guide](https://github.com/nbintang/anything2context#readme)
- [Feature documentation](https://github.com/nbintang/anything2context/blob/main/docs/02-features.md)
- [Roadmap](https://github.com/nbintang/anything2context/blob/main/docs/06-roadmap.md)
- [Changelog](https://github.com/nbintang/anything2context/blob/main/packages/anything2context/CHANGELOG.md)
- [Issue tracker](https://github.com/nbintang/anything2context/issues)

MIT licensed.

For a stable release, use `npm install -g anything2context`. See the [Contextant migration guide](https://github.com/nbintang/anything2context/blob/main/docs/16-migrate-from-contextant.md) for legacy commands, storage and backups.
