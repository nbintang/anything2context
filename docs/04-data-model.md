# 04 — Data Model

## Canonical directories

```text
~/.contextant/
├── config.yaml
├── context/preferences.md
├── skills/<name>/SKILL.md
├── templates/
├── registries.yaml
├── projects.yaml
└── cache/

<project>/.contextant/
├── config.yaml
├── context/project.md
├── skills/<name>/SKILL.md
├── rules/
└── .gitignore
```

Global setup is independent of project initialization. `--home`, then `CONTEXTANT_HOME`, then the platform home directory determine global storage. Project discovery selects the nearest parent containing project `.contextant/`, excluding recognized global homes. `context/` is the canonical document directory; `rules/` is reserved and not loaded yet. Cache is separate and disposable. No database is required.

## Configuration

Configuration files carry `schema_version: 1`. The Settings forms edit supported fields and preserve custom keys. Global AI settings use `~/.contextant/ai/providers.yaml` and project AI settings use `.contextant/ai.yaml`. When a scope already uses `settings.ai` in `config.yaml` and has no dedicated AI file, the form updates the existing configuration in place. Legacy `targets` and `settings.agent_global_targets` settings no longer control export. Existing YAML remains intact. The general resolver consumes:

```yaml
schema_version: 1
inherit_global: true
settings:
  editor: { indent: 2 }
skills:
  review: { enabled: true, version: 1.0.0 }
```

Settings merge recursively; arrays/scalars replace previous values. Skill activation merges by name with project priority. Pins compare exact skill version metadata; dependency metadata is preserved but dependencies are not installed automatically. Skills are inactive by default. ZIP downloads include eligible skill Markdown regardless of activation.

`projects.yaml` contains `schema_version: 1` and an array of absolute project roots in `projects`. Registration validates each new root and deduplicates entries. `registries.yaml` contains `schema_version: 1` and an initially empty `registries` array. Registry networking is not implemented.

## Markdown frontmatter

```yaml
---
id: style
type: context
scope: project
visibility: shared
schema_version: 1
updated_at: 2026-12-19
merge: replace
---
```

`id`, `type`, `scope`, `visibility`, `schema_version` and `updated_at` are required for context documents. Optional tags and unknown metadata remain intact. The parser accepts `type: context`; rule/template parsing remains future work. Scope enum retains global/workspace/project/folder/task, while the active loader resolves Global and Project only.

A project document matching a global ID must specify `merge: replace` or `append`; otherwise resolution reports a conflict. `merge` is an optional convention using the existing extensible v1 frontmatter. Existing v1 documents remain valid. No destructive schema conversion is required. Replace records the overridden source; append preserves separate source entries. Markdown is never interpreted as structured configuration.

Global preferences start private; project examples start shared. ZIP downloads exclude private Markdown unless explicitly authorized. A secret finding in eligible Markdown blocks the archive. The archive retains original Markdown paths and bytes.

## Skills

`SKILL.md` requires `name` and `description`; optional version, dependencies and unknown metadata are retained. Global and project skills are discovered separately. Project names override global names. Duplicate names within a scope are errors. Skill content is untrusted and is never executed by Contextant.

## Legacy layouts and migration

When canonical `context/` has no Markdown, the loader reads root `*.md` and legacy `global/**/*.md`. Setup preserves these sources and avoids creating a competing example. Migration previews and copies legacy Markdown into `context/` without altering bytes, IDs, scope or originals. Originals act as retained backups. Existing identical destinations are skipped; conflicting destinations fail before copies start. Canonical context takes precedence after migration.

Use `migrate --global` or `migrate --dir <project>` to preview; add `--yes` to copy. Skills are not moved or deleted. Keep private files, credentials, local settings, backups and caches outside versioned context or under ignored paths.

## Profiles and reusable blocks

The optional `profiles` frontmatter list selects development, debugging, code-review, testing, refactoring, deployment, or documentation. Documents without this key apply to every profile. Use `ctxt profile use debugging` in a project or `ctxt resolve --profile testing` for a single invocation. The worktree selection lives in `.contextant/profile.local.yaml`.

Store shared blocks under `<home>/blocks/<id>/<major.minor.patch>.md` as global context documents with additional `name`, `version`, and `tags` metadata. A context document can specify `includes: ["error-handling@1.0.0"]`. The loader expands the pinned body in list order, records the source and latest available version in `ctxt status`, and rejects missing pins, nested includes, disabled inheritance, secrets, or widening a block's visibility. Editing a context document edits its source, preserving its includes.
