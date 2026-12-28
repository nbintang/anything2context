# Anything2Context Backup & Restore

In **Settings → Backup & Restore**, select a full application backup or a registered project. Project Settings opens the same workflow for the current project. Review the inventory and exclusions before downloading. Full backups reach projects registered outside the Anything2Context home. If a project is unavailable, correct its location or explicitly allow a partial backup. The manifest records unavailable projects.

Project backups include supported Context, TOML settings, the active profile, managed skill packages, selected external skill packages, and opted-in enhancement history. Include pinned shared blocks when moving a project on its own. The preview lists omitted and unavailable pins. Full backups also carry supported global Context, templates, shared blocks, global skills, and provider definitions.

Portable Context and skill packages follow the same rules regardless of legacy visibility. Enable **Include enhancement history** to carry the AI request history. Anyone with the ZIP can read its contents. Anything2Context scans for known credential patterns and reports exclusions. Credentials, dashboard password hashes, session state, environment secrets, caches, and private runtime files stay on the original installation. Provider definitions omit credential environment bindings and prior trust approvals. Restore keeps the destination password and credentials. Reconnect credentials and review AI settings on the destination.

## Move to a new device

1. Download a full backup ZIP and keep it until you verify the migration.
2. Install Anything2Context and make your repositories available separately. A project destination must be an existing local directory.
3. Open **Settings → Backup & Restore** and select the ZIP. Choose the fresh installation mode. For each project, enter its new absolute path, such as moving from D:/code/example to /home/me/projects/example. To defer a repository, choose **Defer registration**. Anything2Context stages its files under imported-projects/ in the destination home. Keep the archive so you can restore to the repository later.
4. Review the destination paths, conflicts, and file changes. Confirm the restore.
5. Check the restored context and skills. Set up dashboard sign-in and provider credentials on the destination as needed.

Projects use stable IDs. Import a second copy in new-project mode to allocate a distinct ID. Merge asks whether to keep or replace each conflicting file. Replace previews changes and deletions within portable storage. It retains detected credentials, files listed as omitted, external skill sources, and unmanaged repository files. Version 1 restores also protect destination files that the old visibility rules could have omitted. A partial full archive leaves projects outside that archive in place. Project restores can add missing pinned shared blocks. Existing blocks at conflicting paths are retained and reported.

Anything2Context restores skill scripts and hooks as data. It never runs them during restore. Project skill source selections are normalized to .agents/skills/. Anything2Context stores global skills inside the destination home, so machine-local external library paths are excluded.

## CLI reference

```bash
a2c backup project my-project --include-dependencies --output ./my-project.a2c.zip
a2c backup full --dry-run
a2c backup full --include-enhancement-history --output ./anything2context-backup.zip
a2c backup inspect ./anything2context-backup.zip
a2c restore ./my-project.a2c.zip --as-new-project --dir /home/me/projects/example --dry-run
a2c restore ./anything2context-backup.zip --plan ./destinations.json --dry-run
a2c restore ./anything2context-backup.zip --plan ./destinations.json --apply <review-token>
```

Use the same options for preview and apply. A token binds the archive, restore options, and destination state. Use `--merge` or `--replace` to select an existing-installation workflow, or `--fresh` for a fresh install. The `--dir` shortcut maps a single project. For multiple projects, use the project IDs printed by `backup inspect` in the plan. The value `null` defers registration.

```json
{
  "mode": "fresh",
  "destinations": {
    "project-id-from-inspect": "/home/me/projects/example",
    "another-project-id": null
  }
}
```

For merge conflicts, set the file names in the optional `conflicts` map to `keep` or `replace` and run a new preview. Use `--allow-partial` for a full backup after reviewing the unavailable projects.

Use **Project Settings → Backup & Restore** for project ZIP downloads and restores. For resource-only ZIPs, use `a2c export`. Use `a2c migrate --layout` for the older nested layout. New backups use manifest v3 and TOML settings. The restore inspector still accepts Anything2Context v2, v1 and compatible legacy project ZIPs. It verifies original entries before converting YAML settings to TOML for restore. Unmanifested ZIPs lack source dates, versions, and original manifest checksums. Use the existing resource importer for skill ZIPs and legacy archives outside the portable restore layout. Structured data and agent context exports remain separate workflows.

## Archive format

The archive uses stored ZIP entries and a root `manifest.json`. The manifest identifies `anything2context-backup`, schema version 3, the creating application version, scope, date, compatibility, completeness, projects and exclusions. Each file has a path, byte size, SHA-256 digest, modification time in Unix milliseconds, and portable executable bits for skill files. Empty directories are listed separately. Digests verify integrity and provide no authenticity guarantee.

- `global/` contains supported global files in a full backup.
- `projects/<id>/` contains project files. Context, settings, and profiles restore to .a2c/. The project's skills subtree restores to .agents/skills/. Its enhancement history is mapped to the destination project ID.
- `dependencies/blocks/` holds pinned shared blocks in project archives.
- Markdown, TOML, scripts and binary assets retain their bytes where portable. Backup converts older application YAML to TOML and removes machine or credential bindings. JSON stores the manifest and existing JSON data such as enhancement history.

The reader checks that the manifest inventory matches the ZIP. It rejects traversal, absolute paths, links, duplicate entries and case or Unicode aliases. It limits uploads to 72 MiB, manifest data to 4 MiB, each payload file to 16 MiB, and the archive to 5,000 files and empty directories with at most 64 MiB of payload. Legacy ZIPs use the older bounded reader. Validation runs before restore preview and confirmation.

## Dashboard API

| Request                       | Purpose                                                                 |
| ----------------------------- | ----------------------------------------------------------------------- |
| `POST /api/backup`            | Preview a backup from JSON scope and privacy options                    |
| `POST /api/backup?download=1` | Download the reviewed ZIP with the preview token in `If-Match`          |
| `POST /api/restore/inspect`   | Inspect an `application/zip` body                                       |
| `POST /api/restore`           | Preview restore using multipart `archive` and JSON `options` fields     |
| `PUT /api/restore`            | Apply the same archive and options with the preview token in `If-Match` |

## Recovery and atomicity

A confirmed restore acquires the project registry lock and revalidates the preview. Anything2Context stores original bytes and staged replacements in `<home>/private/restore/<snapshot-id>/`. Each file replacement uses a temporary file in the destination directory and an atomic rename. Recovery checks file contents and stops on independent edits. Other processes can observe intermediate changes. Rollback restores replaced and deleted files and removes files created by the operation. Empty parent directories can remain.

Anything2Context attempts rollback after a write or verification failure. For an interrupted operation with a pending journal, use:

```bash
a2c restore recover <snapshot-id> --apply <snapshot-id>
```

Recovery can reclaim the registry lock of an exited process and leaves later independent edits for manual review. Committed snapshots remain available for manual recovery and contain original destination data. Per-file atomic replacement does not guarantee durability through storage or power failure. Cooperative locking coordinates restores and registry edits. Close other tools that write these files during migration.

The portable scope excludes application binaries, agent installations, source repositories, browser preferences, unimplemented features and machine-specific paths. Restore normalizes selected skill packages and leaves the external sources untouched.
