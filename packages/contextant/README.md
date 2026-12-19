# Contextant

Manage personal and project AI coding context as local Markdown files. Install once, customize per project, export to multiple agents.

```sh
npm install -g contextant
ctxt setup
cd my-project
ctxt init
ctxt resolve
ctxt export
ctxt ui
```

`setup` initializes global configuration in `~/.contextant/`; `init` creates a versionable project `.contextant/`. Global context is inherited unless the project disables it. `--home` or `CONTEXTANT_HOME` overrides the global location. Discovery finds the nearest project from nested directories.

`export` shows a diff before writing. Private documents are excluded unless `--include-private` is explicitly provided. User-authored Markdown outside managed markers is preserved. Supported targets: AGENTS.md, CLAUDE.md, Cursor, GEMINI.md, and Copilot. Global export requires `--global --dir <explicit-destination>`.

`status`, `resolve --global`, `resolve --project-only`, `lint`, `skills`, and `projects` inspect the current workspace. Global and project skills coexist but remain inactive until enabled in configuration. Local UI supports project selection, source inspection, settings review, and project export preview.

Legacy Markdown remains readable. `migrate --global` or `migrate --dir <project>` previews copying old documents into `context/`; `--yes` applies copies while retaining originals. Configuration uses `schema_version: 1`.

[Full usage, migration, architecture and limitations](https://github.com/nbintang/contextant#readme).
