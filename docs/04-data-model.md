# 04 — Data Model

## Canonical directories

Markdown and YAML remain the source of truth during migration. Backup ZIPs carry the original portable files and a versioned JSON manifest. The manifest keeps stable project IDs and remapping hints for project registration. See the [backup format](14-backup-restore.md#format-v1).

```text
~/.contextant/
├── preferences.md
├── config.yaml
├── templates/
├── registries.yaml
├── projects.yaml
└── cache/

<project>/
├── .contextant/
│   ├── config.yaml
│   ├── project.md
│   ├── <folder>/<name>.md
│   └── profiles/
└── .agents/
    └── skills/<name>/SKILL.md
```

Global setup is independent of project initialization. `--home`, then `CONTEXTANT_HOME`, then the platform home directory determine global storage. Project discovery selects the nearest parent containing project `.contextant/`. Context discovery walks Markdown in each scope, excluding hidden directories and reserved storage such as profiles, skills, templates, rules, snapshots, history, private data, and cache. Folders organize a scope's documents. Nested IDs use paths such as `backend/api`. Global and project context resolve as separate layers.

## Configuration

Dashboard authentication stores installation-wide state under `private/dashboard-auth/auth.json` inside the Contextant home. It has its own `schema_version` and stays outside portable settings, project data, and archives. See [dashboard security](13-dashboard-security.md).

Configuration files carry `schema_version: 1`. The Settings forms edit supported fields and preserve custom keys. Global AI settings use `~/.contextant/ai/providers.yaml` and project AI settings use `.contextant/ai.yaml`. When a scope already uses `settings.ai` in `config.yaml` and has no dedicated AI file, the form updates the existing configuration in place. Legacy `targets` and `settings.agent_global_targets` settings no longer control export. Existing YAML remains intact. The general resolver consumes:

```yaml
schema_version: 1
inherit_global: true
settings:
  editor: { indent: 2 }
skills:
  review: { enabled: true, version: 1.0.0 }
```

Settings merge recursively; arrays/scalars replace previous values. Skill activation uses the configuration of the selected scope. Pins compare exact skill version metadata; dependency metadata is preserved but dependencies are not installed automatically. Skills are inactive by default. Skill export includes selected packages regardless of activation.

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

`id`, `type`, `scope`, `visibility`, `schema_version` and `updated_at` are required in Contextant frontmatter. Optional tags and unknown metadata remain intact. Plain UTF-8 Markdown inside `.contextant/` also works in the editor and resolver. Contextant uses its relative path as the ID, its modification time as the timestamp, and `private` visibility. Opening and editing plain Markdown preserves its format. Scope enum retains global/workspace/project/folder/task, while active Context documents use project scope.

The active resolver requires unique project document IDs. An identical legacy copy at the previous path is loaded once. Existing v1 data stays on disk without a schema conversion.

Project examples start shared. Documents created in the editor start private. ZIP downloads exclude private Markdown unless explicitly authorized. Markdown with detected secrets is omitted from the archive. The archive retains original Markdown paths and bytes.

Deleting a Context document or folder moves it intact to a unique directory under `.contextant/private/trash/`. The confirmation names the original path and the success message shows the recovery path. Move the item back to its original location to restore it. The Trash directory is outside Context resolution and ZIP export.

## Skills

`SKILL.md` requires `name` and `description`. Discovery compares sorted resource paths and file contents, including scripts and binary assets. Each archive or consolidation copies the complete accepted package. Skills are untrusted data and Contextant never executes them.

The project Skills editor writes `SKILL.md` and supporting Markdown/text files in the package directory. Edits preserve the file encoding and require an approved diff against the current revision. Activation and version pins remain in `.contextant/config.yaml`. Trash and consolidation backups stay in `.agents/private/`, outside skill discovery and export.

`.contextant/skill-sources.yaml` stores `schema_version: 1`, source mode, optional project-relative custom paths, selected source or package paths, and provenance for consolidated skills. Global skills use an absolute local `settings.skill_source` outside the Contextant home. Existing global `skills/` remains a read-compatible fallback. A preview JSON passed with `--plan` can contain `custom`, `sources`, `packages`, `choices` and `renames`. Conflict choices map skill names to full project-relative package paths, `keep`, or `skip`. Renames map incoming package paths to approved new skill names. Contextant rejects renames when it finds references to the old identity that need manual review.

## Legacy layouts and migration

`ctxt migrate` previews copies from `.contextant/context/` to `.contextant/` and legacy skill packages to `.agents/skills/`. `ctxt migrate --global` previews the same context migration for the shared home. Review and apply with `--apply <token>`. A migration plan can supply `choices` and `renames` for legacy skills. Existing destination collisions require review. The copy keeps Markdown bytes and IDs. Relative links among migrated documents retain their relative structure. Legacy absolute paths remain valid while originals remain in place.

The `layout.yaml` marker records layout 2 after successful application and excludes preserved legacy context from loading. Completed copies survive interruption. Retry with a fresh preview. The optional reviewed cleanup moves legacy directories to private Trash and can affect external links to their old locations. The separate historical `global/` and `rules/` directories stay outside resolution.

## Profiles and reusable blocks

The optional `profiles` frontmatter list selects development, debugging, code-review, testing, refactoring, deployment, or documentation. Documents without this key apply to every profile. Use `ctxt profile use debugging` in a project or `ctxt resolve --profile testing` for a single invocation. The worktree selection lives in `.contextant/profile.local.yaml`.

Store shared blocks under `<home>/blocks/<id>/<major.minor.patch>.md` as global context documents with additional `name`, `version`, and `tags` metadata. A context document can specify `includes: ["error-handling@1.0.0"]`. The loader expands the pinned body in list order, records the source and latest available version in `ctxt status`, and rejects missing pins, nested includes, secrets, or widening a block's visibility. Editing a context document edits its source, preserving its includes.
