# Migrate from Contextant

Anything2Context (A2C) reflects the project’s broader role as a local-first
context engineering platform for AI agents. Your Markdown, YAML, and skills
remain local.

## Install the new package

Use `npm install -g anything2context@alpha` for the alpha, or
`npm install -g anything2context` once a stable release is available.
Both `a2c` and `anything2context` run the same CLI. This package also
provides the older `ctxt` and `contextant` commands, with a notice on stderr.
If npm reports a global executable collision, test the new package in an
isolated prefix first. Once verified, uninstall only the old package
and install the new package again.

## Review and copy the existing folders

1. Close Contextant dashboards, CLI commands, and any editors that write its
   data. Keep a private copy of `~/.contextant/` and each project’s
   `.contextant/` before changing installations. Those folders can contain
   credentials and password hashes.
2. Preview your shared home with `a2c migrate --global --dry-run`. A custom
   parent containing either standard directory name can be selected with
   `--home /path/to/.contextant`. For an explicitly configured home with a
   custom name, keep using that path with `A2C_HOME` or `--home`.
3. Apply the reviewed global copy with
   `a2c migrate --global --apply <token>`. Include any `--home` flag from the preview.
4. In each registered project, run `a2c migrate --dir <path> --dry-run`
   and apply its token with `a2c migrate --dir <path> --apply <token>`.
   If the preview identifies nested legacy project skills, first run
   `a2c migrate --layout --dir <path>` and apply its reviewed token. That
   layout migration consolidates skills into `.agents/skills/`.
5. Run `a2c projects`, `a2c status --dir <path>`, and `a2c ui`. Verify your
   project IDs, documents, profiles, active skills, and dashboard login.
   Log in again after switching to the new dashboard. Windows applies
   owner-only permissions to the staged copy. On Linux the copy uses
   owner-only directories and files and retains owner execute permission.

A2C selects `.a2c/` when both directory names exist and uses `.contextant/`
when only the legacy directory exists. An explicit `--home` takes precedence
over either environment variable. `A2C_HOME` takes precedence over
`CONTEXTANT_HOME`. The dashboard network and local development registry
variables also accept their previous prefix. Update old overrides after
migration so they point to your intended home.

## Conflicts and interrupted copies

A preview with status `ready` shows a file count and a review token.
`already-copied` reports matching data. `conflict` means both directories
exist and differ. Preserve both copies and review the differences locally.
To retry a complete copy, move the destination to a different private location
after securing its data, then preview again. A link, busy file, or inaccessible
directory blocks the copy. Fix the reported filesystem condition and retry
the preview before applying.

An interrupted copy can leave an owner-only sibling named `.a2c-migration-*`.
With all writers stopped, verify which directory is in use, then retry the
preview. Move aside an interrupted staging folder after confirming it belongs
to the failed migration. Treat it as private data.

The legacy directory serves as the rollback copy. To return to it, stop
the dashboard and move the new directory to a different private location,
preserving any edits made there after the migration. Restart with the old
home or project directory in place. Review and explicitly approve any removal
of the old data after confirming the new install. Check absolute paths in
configuration before archiving the old home. The existing `--cleanup` command
reviews cleanup of the older nested layout within the selected storage root.

## Restore a backup or uninstall Contextant

Run `a2c backup inspect <archive.zip>` or use **Settings → Backup & Restore**.
A2C accepts portable Contextant backups and older resource ZIPs. Review
destination mappings before applying the restore. Portable backups exclude
credentials and password hashes. Use the local storage migration when
you need those files. [Backup and restore](14-backup-restore.md)

After checking the new installation, run `npm uninstall -g contextant` if the
old npm package is still installed. npm uninstall leaves the user data
folders in place. If uninstall removed an overlapping executable shim,
reinstall Anything2Context.
