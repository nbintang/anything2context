# Feature and integration audit

The baseline includes the local Project to Context implementation present in the working tree. This audit distinguishes reachable code, automated coverage, and intentional interface boundaries. Test-suite results for changes appear at the end.

## Baseline matrix

I means Implemented, P means Partial, M means Missing, R means Intentionally Restricted, N means Not Applicable, and F means Planned. Archive refers to portable project ZIPs. Backup refers to the separate manifest-backed backup and restore workflow.

| Capability | Dashboard | CLI | MCP | Archive | Backup | Tests | Source evidence |
|---|---|---|---|---|---|---|---|
| Project registration | I | I | P | P | I | I | Server projects routes, CLI projects, conversion save and restore |
| Project discovery | I | I | P | N | N | I | Project registry and workspace discovery, list_projects |
| Context management | I | P | P | I | I | I | Context store, editor, conversion, project archive |
| Context resolution | I | I | I | N | N | I | Workspace loader and resolver, CLI resolve, get_project_context |
| Context enhancement | I | R | R | N | P | I | Editor AI routes and provider service, optional enhancement history |
| Skills management | I | P | R | I | I | I | Project Skills and managed Skills routes, CLI skills |
| Skills discovery | I | P | P | N | N | I | Agent source scanner, registry discovery, project MCP inventory |
| Skills activation | I | I | R | P | I | I | Workspace configuration and selection, MCP inventory returns state |
| Skills library | I | P | R | I | I | I | Managed Skills routes, archive distribution and global backup |
| Agent sources | I | P | R | R | P | I | Agent source preferences and scanner, portable policy |
| Agent Instructions | M | M | M | M | M | M | README and AGENTS files previously served only as repository evidence |
| Project to Context | P | P | I | P | P | I | Conversion tools, local review CLI, generated Context Markdown |
| Context profiles | I | I | P | P | I | I | Profile commands, workspace loader, MCP reads active profile |
| Reusable context | I | P | P | P | I | I | Collections and block expansion, backup dependencies |
| Context validation | P | I | P | P | P | I | Context editor, workspace validator and resolver diagnostics |
| Context search | P | M | M | N | N | P | Dashboard file navigation and project Context tree |
| Project settings | I | P | R | P | I | I | Settings routes, portable application files |
| AI provider settings | I | R | R | R | P | I | Provider settings and credential store, backup credential exclusion |
| Workspace activity | I | P | R | N | R | I | Private activity store, Dashboard overview and CLI operation summaries |
| Authentication and approval | I | I | I | R | I | I | Dashboard access middleware, review tokens and local IPC |
| Remote MCP | N | N | F | N | N | N | STDIO transport and security roadmap |

## Findings and priorities

- **P0, repository identity.** The conversion tool started with empty arguments and used the MCP process's launch root. The agent's working repository could differ. Require exact identity before analysis, bind it to the analysis session and verify mismatches without disclosing unauthorized paths. Verify against an alternate project and a nested working directory.
- **P0, native instructions.** The Context store owns A2C Markdown and the Skills store owns packages. Neither owns native instructions. Keep files in place, add shared discovery and reviewed writes, and connect independent entry points. Verify private files, nested roots, external links, format preservation and stale approvals.
- **P0, delivery metadata.** The CLI Markdown renderer and MCP context delivery already project the body. The Dashboard resolved endpoint and operational views use the workspace loader, which carries full authored metadata. Keep exporter and editor fidelity while excluding generated metadata at the resolved delivery boundary. Check full raw archive and resolved payload separately.
- **P1, archive ownership.** Portable backup mapping assumes entries live under A2C Context, skills, or selected configuration. Add an explicit native resource category and resolve its destination under the authorized project. Preserve legacy restore and apply explicit conflict policies.
- **P1, discovery efficiency.** Repository evidence windows and caching exist. Unsupported native rule directories and initial catalog coverage lead to manual reads. Integrate recognized native instructions and provide focused evidence with clear budgets.
- **Intentional limits.** Dashboard authentication, local CLI approval, and scoped conversion exist because provider settings, credentials, imports, archive restore, and arbitrary writes cross trust boundaries. Interface parity alone does not justify additional MCP tools. Global instruction discovery needs a separate consent boundary.


## Integration changes

The table shows changed rows. Remaining cells retain their baseline status.

| Capability | Dashboard | CLI | MCP | Archive | Backup | Tests |
|---|---|---|---|---|---|---|
| Agent Instructions | M → I | M → I | M → P | M → I | M → I | M → I |
| Project to Context | P → P | P → P | I → I | P → P | P → P | I → I |
| Context delivery metadata | P → I | I → I | I → I | I → I | I → I | P → I |
| Project authorization | I → I | I → I | P → I | N → N | I → I | P → I |

Dashboard Instructions sits before Context and Skills. The project route lists detected instructions and supports creation at a native or configured path and ZIP export. Each file has a detail URL with visual and Markdown editing. Saves and moves to private Trash require diff confirmation. The project overview links to Instructions. CLI supports list, lint, show, edit, sync, Trash and recovery. A scoped MCP session can propose a native instruction separately from Context. The read tool pages by project or agent and returns instruction content on a focused read.

Core classifies native paths and validates inputs. Storage owns root boundaries, ignore checks, native reads, revision checks, atomic application and private recovery. The same service backs Dashboard, CLI and MCP. After applying a native edit, the file remains at its agent-native path. A shared block carries a local digest for manual-drift checks. Delivery through MCP removes that marker while preserving the instruction text and line positions.

Legacy bulk Markdown export still includes eligible public Markdown instructions. Explicit Context and Skills selections use the native Instructions option for independent selection. Project ZIP import creates a new workspace. Merge into an existing workspace uses backup restore and its diff and conflict policies. Native restore paths are namespaced in v4 backups and map back to project-relative paths. v1–3 inputs remain supported. Selective restore can skip the category. Custom-only and locally scoped private files are excluded from portable data.

## Verification and measurements

The bundled baseline accepted an identity-free analyze_project request and returned an analysis ID. The updated STDIO fixture rejects a missing root and an alternate root before issuing an analysis ID. The same fixture covers reviewed Context and instruction saves, MCP instruction retrieval, cancellation and replay. A mismatched start clears the previous pending review.

The storage fixtures cover scoped rules, local-only files, ignore policies, junctions, nested repositories, native ZIP import, v4 backup restore, shared-source changes, manually edited shared blocks, UTF-16 writes and exclusive recovery. The Dashboard fixture opens a project route, verifies the file stays unchanged during review, applies a diff and reloads the route.

The Windows Node 26.14 fixture run passed 238 Vitest tests with type checking and lint. All 11 Playwright scenarios passed with a temporary resolver for an existing workspace alias. The final CLI regression verifies that a dry-run leaves native bytes untouched and that instruction-only export contains the selected native file.

### Measured repository evidence

| 2,000-source-file fixture | Previous median | Current median | Previous response bytes | Current response bytes |
|---|---:|---:|---:|---:|
| Cold progressive analysis and save | 661.39 ms | 582.63 ms | 3,171 | 4,065 |
| Warm overview | 240.48 ms | 200.89 ms | 2,577 | 3,471 |
| Incremental progressive discovery | 266.51 ms | 211.88 ms | 3,303 | 4,197 |

Both runs used the same synthetic fixture and five samples per scenario. The extended skill adds 894 logical response bytes to this fixture. The warm overview still read zero source files. Different timings across runs do not establish a speedup. The benchmark does not measure natural-language agent exploration, Dashboard responsiveness or billable model tokens.

A generated document in the bundled MCP fixture measured 489 raw bytes, including 379 bytes of persisted frontmatter. Its resolved body measured 110 bytes. The logical Context payload was 481 bytes and the serialized tool result was 1,088 bytes, including duplicate text and structured representations. The model-independent estimate was 152 tokens for the raw Markdown and 34 for the resolved body. Context delivery already omitted the persisted metadata over MCP. The new filter also strips the operational generation record from Dashboard resolution. Raw editor, export and backup paths preserve it.

Run the repository and metadata fixtures with A2C_BENCHMARK=1 and the Vitest command documented in [the benchmarks](20-project-to-context-benchmarks.md).

## Deliberate limits and follow-up

- Native runtime precedence and glob application stay with the agent. The native path table documents supported conventions. Custom paths require explicit project configuration and native compatibility still depends on the runtime.
- Synchronization applies one selected source to one target per review. It does not persist a scheduled multi-target plan or infer whether guidance for one agent fits another.
- Existing instruction generation is handled by independent reviewed editing. Conversion generates new files. Native deletion and recovery are local CLI operations. Fixed filenames have no rename operation. Custom path renaming requires explicit configuration and review of references.
- Custom-only instruction paths and private Trash are excluded from portable archives. Root-specific custom configuration remains in the existing portable project settings.
- Global instructions, full-text Context search in MCP, automatic skills installation, advanced drift analysis, provider-assisted instruction generation in the Dashboard and broader write parity remain open. The trust boundaries and separate review flows above provide the foundation for any future work.
- Semantic comparison of model-generated output, live-host instruction precedence, and macOS/Linux fixture measurements require separate runs.
