# Contextant

*Bring your own AI. Own your context. Use any agent.*

Contextant manages AI coding context and skills as Markdown files on your machine. The npm package includes the CLI, local web server, and browser editor.

## Install the alpha

The `0.4.0-alpha.0` preview requires Node.js 26.13.0 or newer in the 26.x line. The package supports Windows and Linux. macOS is currently excluded.

After the `alpha` dist-tag is published, install it explicitly:

```sh
npm install -g contextant@alpha
ctxt --version
ctxt setup
cd my-project
ctxt init
ctxt ui
```

Open the URL printed by `ctxt ui`. The local server binds to `127.0.0.1` and uses port 3210 by default. Use `ctxt ui --port 4000` to choose another port. Both `contextant` and `ctxt` run the same CLI.

Protect the dashboard from **Settings → Privacy & Security** or with `ctxt auth set-password`. Use `ctxt auth reset-password` from a local terminal to recover access. See the [dashboard security guide](https://github.com/nbintang/contextant/blob/main/docs/13-dashboard-security.md) for self-hosting and HTTPS.

Run without a global install:

```sh
npx contextant@alpha setup
npx contextant@alpha init
npx contextant@alpha ui
```

## Files and projects

- `~/.contextant/` holds shared context, settings, templates, blocks, and the project registry. Override the location with `--home <path>` or `CONTEXTANT_HOME`.
- `<project>/.contextant/` holds project Markdown and YAML settings. Project settings can override shared settings. Contextant finds the nearest initialized project when commands run from a subdirectory.
- `<project>/.agents/skills/` is the consolidation destination for project skills. Skills can also be used in place from a detected or configured source.

Use the project sidebar to open or create folders and documents. Choose Visual or Markdown mode. Saving changes shows a diff. Create and Rename format names such as `Design Notes.MD` to `design-notes.md`. Delete moves the item to project-local Trash after confirmation.

## Resolve context and manage skills

```sh
ctxt status
ctxt profile use debugging
ctxt resolve
ctxt resolve --project-only
ctxt lint
ctxt skills scan
```

Projects inherit global context and settings by default. Shared-home skills use a separate library. Project skills follow the project source selection and activation settings.

In **Skills**, search, filter, sort, edit packages, or drop a ZIP to import it. Contextant reviews the whole batch when a conflict is detected. **Overwrite** previews the changes and backs up the existing package when replacement is available. **Add Duplicate** keeps both packages and leaves the new copy inactive. Contextant treats skill scripts and assets as files.

## Download, import, and migrate

Open **Settings → Backup & Restore** to move one project or your entire portable Contextant environment. In the terminal, use `ctxt backup full`, `ctxt backup project <id>`, and `ctxt restore <zip>`. Review the destination mapping and diff before applying the restore. See the [backup and migration guide](https://github.com/nbintang/contextant/blob/main/docs/14-backup-restore.md).

```sh
ctxt export --context-only --output context.zip
ctxt export --skills-only --output skills.zip
ctxt export --include-skills --output project.zip
```

In the browser, use **Project Settings → Backup & Restore** to preview, download, or restore a project backup. **Import Context** in **Project Settings → General** previews copying local agent instructions into project Context. The Projects menu can still import legacy resource ZIPs.

`ctxt export` without a resource flag exports project Markdown and excludes skill packages. Use `--dir <project>` to select the project and `--output <file.zip>` to name the archive. Use `--include-private` to opt in to private Markdown. Files flagged for possible secrets are skipped. An affected skill package is skipped as a whole.

For an older project layout, preview and apply the reviewed migration:

```sh
ctxt migrate --dir my-project
ctxt migrate --dir my-project --apply <token>
```

Migration copies files and preserves the originals. Use `ctxt migrate --cleanup` to preview moving preserved legacy directories to Trash. See the [migration guide](https://github.com/nbintang/contextant#migrate-an-existing-project) for conflict plans.

## Optional AI and handoff

Use **Project Settings → AI Providers** to select an OpenAI-compatible endpoint and model. Global settings can be inherited. A project key is stored separately from YAML and scoped to the saved endpoint.

AI enhancement is off by default. With enhancement enabled, review the data and destination before approving a request, then review the proposed diff before saving. Enhance a selection, one document, or all project Context documents in sequence.

```sh
ctxt handoff --objective "Document the project API" --summary "Reviewed routes"
```

Handoff generates Markdown from local information without calling an AI provider. Run `ctxt --help` for the command list.

## Links

- [GitHub and full usage guide](https://github.com/nbintang/contextant#readme)
- [Feature documentation](https://github.com/nbintang/contextant/blob/main/docs/02-features.md)
- [Roadmap](https://github.com/nbintang/contextant/blob/main/docs/06-roadmap.md)
- [Changelog](https://github.com/nbintang/contextant/blob/main/packages/contextant/CHANGELOG.md)
- [Issue tracker](https://github.com/nbintang/contextant/issues)

MIT licensed.
