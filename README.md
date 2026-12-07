# Contextant

_Keep your context, for you and your AI agents endlessly._

Manage context and skills for AI coding agents as plain Markdown files you own. Contextant keeps one local source and exports it to formats such as `AGENTS.md`, `CLAUDE.md`, and Cursor rules.

Contextant is in MVP development. See the [roadmap](docs/06-roadmap.md).

## CLI

Bangun CLI dari repo dengan `pnpm build`, lalu jalankan perintah ini dari root repo. Ganti `<path-proyek>` dengan direktori proyek.

```sh
node packages/contextant/dist/cli.js init --dir "<path-proyek>"
node packages/contextant/dist/cli.js export --dir "<path-proyek>"
```

Edit `.contextant/context.md` setelah menjalankan `init`. `export` membaca file Markdown di dalam `.contextant/` dan membuat `AGENTS.md`, `CLAUDE.md`, serta `.cursor/rules/*.mdc`. Tinjau diff dan jawab `y` untuk menulis. Gunakan `--yes` untuk melewati konfirmasi atau `--targets agents-md` untuk memilih satu adapter.

## Development

Use Node.js 26 LTS (26.13+) and pnpm 11.22.0.

```sh
pnpm install --frozen-lockfile
pnpm lint
pnpm typecheck
pnpm test
pnpm build
node packages/contextant/dist/cli.js --version
```

Run `pnpm format` to format workspace files. See [setup](docs/10-setup.md) and [conventions](docs/11-conventions.md) for details.

## License

Distributed under the [MIT License](LICENSE).
