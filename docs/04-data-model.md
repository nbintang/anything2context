# 04 — Data Model

## Canonical directories

```text
~/.contextant/
├── config.yaml
├── skills/<name>/SKILL.md
├── templates/
├── registries.yaml
├── projects.yaml
└── cache/

<project>/.contextant/
├── config.yaml
├── context/project.md
├── context/<folder>/<name>.md
├── skills/<name>/SKILL.md
└── .gitignore
```

Global setup is independent of project initialization. `--home`, then `CONTEXTANT_HOME`, then the platform home directory determine global storage. Project discovery selects the nearest parent containing project `.contextant/`, excluding recognized global homes. `context/` is the canonical project document directory. The app creates Markdown at the root or in one level of folders. Nested documents use IDs such as `backend/api`. Existing deeper project Context remains readable. Cache is separate and disposable. No database is required.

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

`id`, `type`, `scope`, `visibility`, `schema_version` and `updated_at` are required in Contextant frontmatter. Optional tags and unknown metadata remain intact. Plain UTF-8 Markdown inside `.contextant/context/` also works in the editor and resolver. Contextant uses its relative path as the ID, its modification time as the timestamp, and `private` visibility. Opening and editing plain Markdown preserves its format. Scope enum retains global/workspace/project/folder/task, while active Context documents use project scope.

The active resolver requires unique project document IDs. Canonical project documents take precedence over legacy root documents with the same ID. Existing v1 data stays on disk without a schema conversion.

Project examples start shared. Documents created in the editor start private. ZIP downloads exclude private Markdown unless explicitly authorized. Markdown with detected secrets is omitted from the archive. The archive retains original Markdown paths and bytes.

Deleting a Context document or folder moves it intact to a unique directory under `.contextant/private/trash/`. The confirmation names the original path and the success message shows the recovery path. Move the item back to its original location to restore it. The Trash directory is outside Context resolution and ZIP export.

## Skills

`SKILL.md` requires `name` and `description`; optional version, dependencies and unknown metadata are retained. Global and project skills are discovered separately. Project names override global names. Duplicate names within a scope are errors. Skill content is untrusted and is never executed by Contextant.

## Legacy layouts and migration

The loader also reads root Markdown with valid project Context frontmatter so creating a folder cannot hide existing project documents. Migration previews copies into `context/` and preserves the originals. Legacy Global Context and `.contextant/rules/` stay on disk outside Context resolution.

Use `migrate --dir <project>` to preview; add `--yes` to copy. Skills are not moved or deleted. Keep private files, credentials, local settings, backups and caches outside versioned context or under ignored paths.

## Profiles and reusable blocks

The optional `profiles` frontmatter list selects development, debugging, code-review, testing, refactoring, deployment, or documentation. Documents without this key apply to every profile. Use `ctxt profile use debugging` in a project or `ctxt resolve --profile testing` for a single invocation. The worktree selection lives in `.contextant/profile.local.yaml`.

Store shared blocks under `<home>/blocks/<id>/<major.minor.patch>.md` as global context documents with additional `name`, `version`, and `tags` metadata. A context document can specify `includes: ["error-handling@1.0.0"]`. The loader expands the pinned body in list order, records the source and latest available version in `ctxt status`, and rejects missing pins, nested includes, secrets, or widening a block's visibility. Editing a context document edits its source, preserving its includes.
