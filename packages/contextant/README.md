# Contextant

Keep AI coding agent instructions in Markdown and export them locally.

From your project's directory, using Node.js 26.13 or later in the 26.x line:

```sh
npx contextant init
npx contextant ui
npx contextant export
```

Run `contextant ui` and open the printed loopback URL to edit files in `.contextant/`. Use `--dir` for a different project or `--port` to change the listener. Export previews changes to `AGENTS.md`, `CLAUDE.md`, and `.cursor/rules/*.mdc`. Enter `y` to write the files. Use `--targets agents-md` to export one format or `--yes` to skip confirmation.

[Source and documentation](https://github.com/nbintang/contextant)
