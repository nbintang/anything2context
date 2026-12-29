# anything2context

## 0.4.0-alpha.3

### Minor Changes

- 2e90f6b: Store Anything2Context configuration, registries, profile selections, and skill metadata in TOML. Existing YAML remains readable. Use `a2c migrate --toml` to review and apply an in-place conversion that preserves YAML originals. New backup ZIPs use v3, and earlier ZIPs can be restored into TOML.
- 30b61bb: Add `a2c mcp` to serve registered projects, resolved context, and project skills over STDIO. The read-only MCP server honors context visibility and project skill selection.
- 3f6ab67: Manage project Agent Instructions in their native locations through the Dashboard and CLI. Discover them over MCP and select them for ZIP exports and backups. Project to Context verifies the intended repository before analysis and can review a separate native instruction proposal.

  Choose an agent format and edit the file path when creating an instruction. Open an existing instruction and choose Edit to change it in the visual editor or Markdown. Review a diff before saving or moving a file to recoverable Trash.

- 3f6ab67: Add Project to Context for local MCP agents. Analyze one authorized repository, review evidence-backed context, and save approved documents to the existing project workspace.
- ed95868: Synchronize Discover from the public skills registry by default. Keep a validated offline catalog and record the catalog version when importing a pinned skill.
- 64ba9c0: Remove document visibility from Context, skill distribution, AI, and local MCP. Files previously marked private follow the usual eligibility and secret-scanning rules in ZIP downloads, backups, and local MCP. AI still requires request approval. Use `--include-enhancement-history` to opt in to AI history in a backup. Older backup versions remain readable.
- ed95868: Show recent workspace activity in Overview. Record successful context edits, skill imports and activation changes, project initialization, and CLI validation in local history.

### Patch Changes

- 30b61bb: Redesign Agent Sources as a three-panel skill explorer with responsive source navigation and a skill details drawer. Keep preview and reviewed import available from the selected skill.
- 2e90f6b: Use Ask AI for whole-document and selection edits in the Context editor. Accept suggestions into the draft and review the Markdown diff before saving.
- 30b61bb: Add command-specific CLI help and argument validation with Commander, masked Clack password prompts, and terminal progress for longer operations. Keep existing command syntax and automation output.
- 5d52026: Show one My Skills entry when a configured source and the active project refer
  to the same package through different Windows path aliases.
- dc1d77b: Show Agents and Claude as skill source badges while retaining their filesystem paths for file operations.
- dc1d77b: Redesign dashboard sign-in and password setup with a responsive layout and larger form controls.
- ed95868: Simplify the workspace Overview with three summary counts, clickable project rows, and a single Add project action.
- 30b61bb: Refactor the CLI into application, domain command, and shared modules while preserving the command interface and bundled entry points.
- 30b61bb: Refactor the dashboard server into domain routes, reusable application services, and dedicated authentication modules while preserving the existing dashboard API.
- 2e90f6b: Show skills from all registered projects in My Skills alongside imported and configured packages. Remove skill favorites.
- 30b61bb: Organize the bundled Core around context, configuration, skills, security, backup, and workspace while preserving its APIs and file formats.
- 30b61bb: Resolve extensionless package-local imports during builds of the CLI, MCP server, and dashboard.
- dc1d77b: Preview complete skill packages across the dashboard with local syntax highlighting, raster images, and binary file details. Copy source text and download original files while keeping existing Markdown editing and import review workflows.
- ed95868: Remove document validation filters, badges, reports, and manual checks from the dashboard. Keep format and safety checks during file operations.
- dc1d77b: Make My Skills easier to scan in grid and list views with clearer spacing,
  dedicated skill metadata, and a layout that adapts to narrow screens.
- dc1d77b: Use the project skill detail layout for My Skills packages, including read-only previews of skills imported from GitHub.
- ed95868: Keep Project Skill Properties and Explorer visible below the editor header
  while scrolling in the three-column layout.
- dc1d77b: Simplify My Skills by removing the Origin filter and keeping the Scope filter for Global and Project skills.
- 1340f02: Resolve Windows short paths consistently for project and agent source lookup.
  Protect private dashboard, migration, and restore directories on elevated
  Windows accounts that create directories with an Administrators group owner.
- 64ba9c0: Add media embeds, emoji, and optional Ask AI to the visual editor. Review the provider request before sending, then accept or discard the reply in the draft.
- 2e90f6b: Add subscript and superscript to the WYSIWYG editor and preserve both formats
  when switching to Markdown or saving documents.

## 0.4.0-alpha.2

### Minor Changes

- eebf1cb: Add Discover to Skills Library with local registry search, offline browsing, and reviewed imports from pinned revisions. Add the standalone registry generator and publication workflow.
- eebf1cb: Discover local agent skills in the Skills Library, manage source references, and review package imports into My Skills.
- eebf1cb: Add My Skills to the Skills Library. Manage complete local packages, review changes, import from ZIP, a local folder, or public GitHub, and export selected packages as ZIP.

### Patch Changes

- Rebrand Contextant as Anything2Context. Install the new npm package for
  the a2c CLI. Existing command aliases and backups remain supported.
  Review and apply the storage migration to move to .a2c. See the [migration guide](https://github.com/nbintang/anything2context/blob/main/docs/16-migrate-from-contextant.md).
- eebf1cb: Show a countdown and local password recovery instructions when dashboard sign-in is temporarily locked. Repeated failed sign-in attempts increase the cooldown up to two minutes.
- Standardize contextual actions across registered projects, Context, and skill inventories. Open the same menu with the row button, right-click, or Shift+F10. Add Context document duplication, reviewed skill supporting-file actions, and reviewed moves within Context trees and skill packages.
- Validate project skills by their root manifest. Edit supporting text files and review folder creation, rename, and removal in the project skill editor. Keep editor actions visible when scrolling and group the editing modes.

  Keep the project Skills list available when an older server omits unreadable package diagnostics.

  Keep editing modes in the sticky project skill header and pin the formatting toolbar directly below it when scrolling.

- Show activation, editable description, package metadata, and validation in a compact Project Skill Properties panel.
- Show concise descriptions and source badges in project Skills. Use the Add Skills menu to create a skill or import a ZIP in a dialog.
- Remove Import Context from Project Settings and retire the `a2c import` command. Use `a2c migrate --layout` for legacy layout migration. Simplify Context and project skill editor headers and move the Context update date into the editor footer.
- Simplify Context by removing the Resolved Context and Enhance Project tabs and the Repository Evidence review. Move Enhance document beside the editor modes.
- Browse skill packages in a compact, resizable Explorer. Use keyboard navigation, contextual actions, and inline rename with review. Refresh the package tree while keeping editor drafts.
- eebf1cb: Use shared shadcn controls and load skill pages asynchronously during infinite scroll in My Skills and Agent Sources.
- Group visual editor controls in a compact toolbar, reduce the height of buttons and menu rows, add a shared Insert and slash menu, and make formatting accessible from the keyboard and on narrow screens.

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
