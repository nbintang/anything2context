# contextant

## 0.2.0

### Minor Changes

- Add `contextant ui` to open the local workspace for reviewing and editing project Markdown. The package bundles the editor and server. Use `pnpm ui` to build and run it from a source checkout.

  Use Form mode for the tech stack, conventions, restrictions, and build, test, and lint commands. Changes use the same Markdown draft and save preview.

  Bundle a patched version of KaTeX for Mermaid diagrams.

## 0.1.0

### Minor Changes

- 4e59c03: Set up the Contextant CLI package with `contextant` and `ctxt` commands and basic help and version output.
- 4b84282: Add `contextant init` and `contextant export`. Export reads Markdown context files under `.contextant/` and writes `AGENTS.md`, `CLAUDE.md`, and `.cursor/rules/*.mdc`. The CLI shows a diff and asks for confirmation before writing. Use `--yes` for non-interactive exports.
