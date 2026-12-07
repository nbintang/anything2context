# Contextant

_Keep your context, for you and your AI agents endlessly._

Manage context and skills for AI coding agents as plain Markdown files you own. Contextant keeps one local source and exports it to formats such as `AGENTS.md`, `CLAUDE.md`, and Cursor rules.

Contextant 0.2.0 is available on npm. See the [roadmap](docs/06-roadmap.md).

## CLI

Jalankan dari direktori proyek dengan Node.js `^26.13.0`.

```sh
npx contextant init
npx contextant ui
npx contextant export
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

## Editor lokal

Jalankan dari checkout repo dengan Node.js `^26.13.0`. Ganti `<path-proyek>` dengan proyek yang sudah diinisialisasi.

```sh
pnpm install --frozen-lockfile
pnpm ui --dir "<path-proyek>"
```

`pnpm ui` membangun paket lalu menjalankan subperintah `contextant ui`. Untuk memakai versi npm, jalankan `npx contextant ui` dari direktori proyek. Buka URL yang dicetak. Port default `3210` dapat diubah lewat `--port`.

Pilih file di explorer `.contextant/`, lalu edit lewat Visual, Markdown, atau Form. Mode Form menyediakan isian tech stack, konvensi, larangan, serta perintah Build, Test, dan Lint. Gunakan Visual atau Markdown untuk bagian dengan struktur khusus. Tinjau diff sebelum menyimpan. Frontmatter dipertahankan.

## License

Distributed under the [MIT License](LICENSE).
