# contextant

## 0.4.0-alpha.1

### Minor Changes

- 7b128c8: Add project and full application ZIP backup and restore, with destination remapping, conflict review, and pre-restore snapshots in the CLI and dashboard.

  Use Backup & Restore for project ZIP downloads in the dashboard. Project General settings hosts instruction import and layout migration.

- 7b128c8: Add optional dashboard password protection in local mode, required authentication for HTTPS reverse-proxy deployments, and local CLI password recovery.

### Patch Changes

- 7b128c8: Remove the workspace navbar divider and let the navbar share the page background.
- 7b128c8: Center the Contextant logo in the collapsed workspace sidebar.
- 7b128c8: Remove Form mode from the Context Editor. Edit context documents in Visual or Markdown mode.

## 0.4.0-alpha.0

### Minor Changes

- 7f9bb36: Preview document or Markdown selection enhancements from a configured OpenAI-compatible endpoint. Review the outgoing text before sending and approve the returned diff before saving.
- 8b3aeee: Download project Markdown as a ZIP from project Settings or the CLI. Portable archives can include Context, Skills, or both.
- 15f0814: Add a project Context enhancement queue for root and nested Markdown. Each document retains its own privacy checks, send approval, and diff review.
- 5bdcf4f: Introduce global/project context resolution, shared-home setup, project discovery, inheritance, and diagnostics. Use `ctxt init` for projects and `ctxt setup` for the shared home. Override the shared home with `CONTEXTANT_HOME`. Preview migration before copying legacy files.
- 8b3aeee: Import a Markdown ZIP from the Projects menu, restore its files into a separate local project, and open the project in the editor.
- 7f9bb36: Review repository evidence, draft a Memory Bank in the context editor, and print an offline Markdown handoff with the CLI.
- 8e38407: Add a project Skills workspace and a filesystem-backed skill editor with reviewed saves, activation, package operations, and ZIP import and export.
- 15f0814: Manage project Context folders and Markdown directly from the collapsible workspace sidebar. Retire Global Context and Rules while preserving their files on disk and keeping shared skills, templates, blocks, and AI settings available.
- 60567ed: Add project inspection, initialization, registry management, and persistent project selection, worktree profiles, and version-pinned reusable context blocks to the local editor.
- 15f0814: Use three-dot menus in the project sidebar to rename Context Markdown files and folders or move them to local Trash.
- 15f0814: Give workspace views, project Markdown, and settings real SPA URLs. Direct links and refresh restore the selected view, while browser Back and Forward respect unsaved changes.
- 8b3aeee: Edit context inheritance, skill settings, and AI providers through forms that show a diff before saving.
- 8e38407: Store project and global context directly in their Contextant directories. Discover, select, review, consolidate, and export complete project skill packages independently. Preview and copy legacy layouts while preserving the original files.
- 15f0814: Confirm before moving project Context Markdown or folders to project-local Trash.

### Patch Changes

- 15f0814: Explain which AI setting blocks provider access and show the compatible base URL when a Gemini Interactions endpoint is entered.
- 15f0814: Show inherited AI enhancement defaults and project overrides in AI Providers settings. Set API keys per provider in Global Settings and override them in Project Settings. Removing a project key restores inheritance.
- 8e38407: Show Context folders without Markdown as static rows with their folder actions available.
- 15f0814: Fix false secret warnings for TypeScript documentation that shows configuration lookups, password type declarations, or Joi validation rules. Keep scanning hardcoded credentials in code examples.
- 15f0814: Fix project Markdown downloads on Windows when filesystem metadata incorrectly made an unchanged file appear to have changed during export.
- 653abd4: Format Context folder and document names automatically when renaming, with the destination shown in the dialog.
- 8e38407: Automatically format names when creating Context folders and Markdown documents.
- b994fec: Group related actions in the project Overview and Context Editor. Use connected search and dropdown controls in the project Skills workspace.
- 8e38407: Import skill ZIPs directly from a drag-and-drop area on the project Skills page.
- 15f0814: Move the project Context Profile picker into General Settings and remove the separate Profiles navigation item.
- 8b3aeee: Constrain AI enhancement to editing the supplied Markdown. For documents with headings, send the editable section contents as a single request and reinsert the results around the original headings before diff review.

  Show a confirmation toast after saving an enhancement.

  Opt out of 9Router token savers on local enhancement requests to preserve the approved prompt and response format instructions.

- 15f0814: Open and resolve plain UTF-8 Markdown inside project Context folders. Plain documents retain their format when saved and use private visibility for AI and ZIP export.
- 15f0814: Protect Markdown code and links during AI enhancement so prose edits can be reviewed without asking the provider to reproduce protected text.
- 8b3aeee: Enter an API key directly in project AI Provider settings. Contextant stores the key separately from YAML and uses it only for the selected project's saved provider endpoint.
- 15f0814: Use the Vercel AI SDK for OpenAI-compatible Markdown enhancement. Validate model replies, show additional suggestions separately, and let users apply individual reviewed changes or regenerate with fresh approval.
- 8b3aeee: Clarify the AI request, send, and proposal review stages and explain missing environment credentials and provider errors. Give repository evidence, decisions, and project brief fields a dedicated review layout.
- 2a49b79: Review all skill ZIP conflicts before importing. Overwrite a single writable target with a private backup, add inactive copies under unique names, or cancel the entire archive.
- 15f0814: Continue project ZIP exports when Markdown files may contain secrets. Omit those files from the archive and report the number skipped in Settings and the CLI.

## 0.2.0

### Minor Changes

- Add `contextant ui` to open the local workspace for reviewing and editing project Markdown. The package bundles the editor and server. Use `pnpm ui` to build and run it from a source checkout.

  Use Form mode for the tech stack, conventions, restrictions, and build, test, and lint commands. Changes use the same Markdown draft and save preview.

  Bundle a patched version of KaTeX for Mermaid diagrams.

## 0.1.0

### Minor Changes

- 4e59c03: Set up the Contextant CLI package with `contextant` and `ctxt` commands and basic help and version output.
- 4b84282: Add `contextant init` and `contextant export`. Export reads Markdown context files under `.contextant/` and writes `AGENTS.md`, `CLAUDE.md`, and `.cursor/rules/*.mdc`. The CLI shows a diff and asks for confirmation before writing. Use `--yes` for non-interactive exports.
