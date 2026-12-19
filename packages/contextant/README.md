# Contextant

Manage personal and project AI coding context as local Markdown files. Customize per project and download your Markdown as a ZIP.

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

`ctxt export` saves the project Markdown as `<project>-context.zip` in the working directory. Use `--dir <project>` or `--output <file.zip>` to choose the source or destination. Private Markdown requires `--include-private`. In the browser, use **Project Settings / Export / Download ZIP**.

`status`, `resolve --global`, `resolve --project-only`, `lint`, `skills`, and `projects` inspect the current workspace. Global and project skills coexist but remain inactive until enabled in configuration. Local UI supports project selection, source inspection, settings review, and project Markdown downloads.

Legacy Markdown remains readable. `migrate --global` or `migrate --dir <project>` previews copying old documents into `context/`; `--yes` applies copies while retaining originals. Configuration uses `schema_version: 1`.

[Full usage, migration, architecture and limitations](https://github.com/nbintang/contextant#readme).
