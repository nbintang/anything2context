# 04 — Data Model

## Canonical directories

Markdown and TOML are the source of truth. Existing YAML application files are read until the corresponding TOML file exists. Backup ZIPs carry the original portable files and a versioned JSON manifest. The manifest keeps stable project IDs and remapping hints for project registration. See the [backup format](14-backup-restore.md#archive-format).

```text
~/.a2c/
├── preferences.md
├── config.toml
├── templates/
├── registries.toml
├── projects.toml
└── cache/

<project>/
├── .a2c/
│   ├── config.toml
│   ├── project.md
│   ├── <folder>/<name>.md
│   └── profiles/
└── .agents/
    └── skills/<name>/SKILL.md
```

Global setup is independent of project initialization. `--home`, then `A2C_HOME`, then the platform home directory determine global storage. Project discovery selects the nearest parent containing project `.a2c/`. Context discovery walks Markdown in each scope, excluding hidden directories and reserved storage such as profiles, skills, templates, rules, snapshots, history, private data, and cache. Folders organize a scope's documents. Nested IDs use paths such as `backend/api`. Global and project context resolve as separate layers.

## Configuration

Dashboard authentication stores installation-wide state under `private/dashboard-auth/auth.json` inside the Anything2Context home. It has its own `schema_version` and stays outside portable settings, project data, and archives. See [dashboard security](13-dashboard-security.md).

Configuration files carry `schema_version = 1`. Settings forms preserve custom keys and show a source diff before normalizing TOML. Previous TOML is backed up and legacy YAML stays on disk. Global AI settings use `~/.a2c/ai/providers.toml` and project AI settings use `.a2c/ai.toml`. When a scope already uses `settings.ai` in `config.toml` and has no dedicated AI file, the form updates the existing configuration in place. Legacy `targets` and `settings.agent_global_targets` settings no longer control export. The general resolver consumes this configuration.

```toml
schema_version = 1
inherit_global = true

[settings.editor]
indent = 2

[skills.review]
enabled = true
version = "1.0.0"
```

Settings merge recursively; arrays/scalars replace previous values. Skill activation uses the configuration of the selected scope. Pins compare exact skill version metadata; dependency metadata is preserved but dependencies are not installed automatically. Skills are inactive by default. Skill export includes selected packages regardless of activation.

`projects.toml` uses `schema_version = 2` and stores project IDs, names and absolute paths in `projects`. Legacy v1 registries with path lists remain readable. Registration validates each new root and deduplicates entries. `registries.toml` contains `schema_version = 1` and an initially empty `registries` array. Registry networking is not implemented.

## Markdown frontmatter

```yaml
---
id: style
type: context
scope: project
schema_version: 2
updated_at: 2026-12-19
merge: replace
---
```

`id`, `type`, `scope`, `schema_version` and `updated_at` are required in Anything2Context frontmatter. Optional tags and unknown metadata remain intact. For plain UTF-8 Markdown in `.a2c/`, Anything2Context uses the relative path as the ID and the modification time as the timestamp. The reader migrates v1 metadata in memory and drops legacy visibility while preserving the source bytes. Opening and editing plain Markdown preserves its format. Scope enum retains global/workspace/project/folder/task, while active Context documents use project scope.

The active resolver requires unique project document IDs. An identical legacy copy at the previous path is loaded once. Existing v1 data stays on disk without a schema conversion.

Markdown with detected secrets is omitted from the archive. The archive retains original Markdown paths and bytes.

Deleting a Context document or folder moves it intact to a unique directory under `.a2c/private/trash/`. The confirmation names the original path and the success message shows the recovery path. Move the item back to its original location to restore it. The Trash directory is outside Context resolution and ZIP export.

Project to Context stores generated documents under `.a2c/generated/`. Existing schema v2 frontmatter has an optional `generated_by` record with workflow version, body digest, and relative evidence paths and fingerprints. The private analysis cache is disposable and excluded from portable data. Interrupted batch writes leave a private recovery journal.

## Agent Instructions

Native instruction files stay in the repository at their original paths. Project settings can add local paths under settings.instructions.paths. Reviewed synchronization preserves target content around a managed block. Project backups with selected instructions use format version 4 and store them separately from Context and Skills. See the [Instructions guide](22-agent-instructions.md).

## Skills

`SKILL.md` requires `name` and `description`. Discovery compares sorted resource paths and file contents, including scripts and binary assets. Each archive or consolidation copies the complete accepted package. Skills are untrusted data and Anything2Context never executes them.

The project Skills editor writes `SKILL.md` and supporting Markdown/text files in the package directory. Edits preserve the file encoding and require an approved diff against the current revision. Activation and version pins remain in `.a2c/config.toml`. Trash and consolidation backups stay in `.agents/private/`, outside skill discovery and export.

`.a2c/skill-sources.toml` stores `schema_version = 1`, source mode, optional project-relative custom paths, selected source or package paths, and provenance for consolidated skills. Global skills use an absolute local `settings.skill_source` outside the Anything2Context home. Existing global `skills/` remains a read-compatible fallback. A preview JSON passed with `--plan` can contain `custom`, `sources`, `packages`, `choices` and `renames`. Conflict choices map skill names to full project-relative package paths, `keep`, or `skip`. Renames map incoming package paths to approved new skill names. Anything2Context rejects renames when it finds references to the old identity that need manual review.

## Legacy layouts and migration

Run `a2c migrate --toml --dir <project>` to review conversion of that project’s application files. Run `a2c migrate --toml --global` for the shared home, including registry, agent preferences and managed skill metadata. Repeat the command with `--apply <token>` to create the reviewed TOML files. The tool keeps the YAML originals and uses TOML whenever both exist. A custom YAML value without a lossless TOML representation, such as `null`, needs a manual edit before migration. TOML normalization can remove comments. Frontmatter and arbitrary skill files keep their source format.

For existing projects, add `*.local.toml` to `.a2c/.gitignore` to keep the local profile out of version control. New projects include the rule.

`a2c migrate --layout` previews copies from `.a2c/context/` to `.a2c/` and legacy skill packages to `.agents/skills/`. `a2c migrate --layout --global` previews the same context migration for the shared home. Review and apply with `--apply <token>`. A migration plan can supply `choices` and `renames` for legacy skills. Existing destination collisions require review. The copy keeps Markdown bytes and IDs. Relative links among migrated documents retain their relative structure. Legacy absolute paths remain valid while originals remain in place.

The `layout.toml` marker records layout 2 after successful application and excludes preserved legacy context from loading. Completed copies survive interruption. Retry with a fresh preview. The optional reviewed cleanup moves legacy directories to private Trash and can affect external links to their old locations. The separate historical `global/` and `rules/` directories stay outside resolution.

## Profiles and reusable blocks

The optional `profiles` frontmatter list selects development, debugging, code-review, testing, refactoring, deployment, or documentation. Documents without this key apply to every profile. Use `a2c profile use debugging` in a project or `a2c resolve --profile testing` for a single invocation. The worktree selection lives in `.a2c/profile.local.toml`.

Store shared blocks under `<home>/blocks/<id>/<major.minor.patch>.md` as global context documents with additional `name`, `version`, and `tags` metadata. A context document can specify `includes: ["error-handling@1.0.0"]`. The loader expands the pinned body in list order, records the source and latest available version in `a2c status`, and rejects missing pins, nested includes, or secrets. Editing a context document edits its source, preserving its includes.
