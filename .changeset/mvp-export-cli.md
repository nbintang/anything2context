---
"contextant": minor
---

Add `contextant init` and `contextant export`. Export reads Markdown context files under `.contextant/` and writes `AGENTS.md`, `CLAUDE.md`, and `.cursor/rules/*.mdc`. The CLI shows a diff and asks for confirmation before writing. Use `--yes` for non-interactive exports.
