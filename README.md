# Contextant

_Keep your context, for you and your AI agents endlessly._

Manage context and skills for AI coding agents as plain Markdown files you own. Contextant is designed to keep one local source and export it to formats such as `AGENTS.md`, `CLAUDE.md`, and Cursor rules.

Contextant is in MVP development. The CLI currently supports help and version output. See the [roadmap](docs/06-roadmap.md).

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
