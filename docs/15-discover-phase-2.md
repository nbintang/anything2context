# Phase 2 — Discover and Open Skills Registry

## A. Existing implementation audit

| Feature | Previous status | Finding |
| --- | --- | --- |
| My Skills and inventory scope | IMPLEMENTED | The dashboard combines managed packages, the configured global source, and the active project's registered sources. Project packages open in their source project. |
| Agent Sources and local source scanner | IMPLEMENTED | The read-only scanner discovers physical packages, validates source eligibility, and excludes locations already owned by My Skills. Selected source IDs enter the reviewed import flow. |
| Manifest parsing and package classification | IMPLEMENTED | Core parses SKILL.md frontmatter and classifies package comparisons. The importer detects root and nested SKILL.md packages and partitions file ownership. |
| Package identity and digests | IMPLEMENTED | Managed UUIDs persist across renames. File, package, and normalized content digests support revision checks and duplicate detection. |
| GitHub reference validation and commit resolution | IMPLEMENTED | The manual importer restricts source URLs to public GitHub references, resolves branches and tags, and pins downloads to a commit. |
| GitHub archive retrieval and extraction | IMPLEMENTED | Storage bounds network and archive bytes, validates codeload redirects, and rejects unsafe entries before writing. |
| Package preview and validation | IMPLEMENTED | Managed and detected sources expose file trees and previews. Storage checks structure, encoding, unsafe paths, possible secrets, and missing references. |
| Reviewed persistence, conflicts, and provenance | IMPLEMENTED | One managed candidate pipeline owns conflict detection, explicit decisions, stale review checks, replacement backups, and origin records. |
| API and application cache conventions | IMPLEMENTED | Local Hono routes share Host/Origin and dashboard authentication guards. Local derived data belongs under Anything2Context home. |
| UI and search infrastructure | PARTIALLY_IMPLEMENTED | The Skills Library had two tabs and reusable shadcn components. The inventory's filtering did not provide a fuzzy full-text catalog index. |
| Open registry, artifact sync and Discover | NOT_IMPLEMENTED | No public catalog generator, artifact schema, publication workflow, or Discover tab existed in the worktree. |
| CI and tests | IMPLEMENTED | The repository had lint, typecheck, Vitest, build, and Playwright jobs. Phase 1 tests covered managed imports, scope, and Agent Sources. |

## B. Phase 2A

| Component | Status | Verification |
| --- | --- | --- |
| Source discovery and incremental crawl | COMPLETED | Bounded live public GitHub smoke and deterministic discovery, failure, and retry fixtures. |
| Catalog validation and artifacts | COMPLETED | Generated a real catalog and verified version, checksum, size, and statistics before Phase 2B. |
| Standalone export | COMPLETED | Exported into a new temporary directory. Installed from its generated lockfile, typechecked, ran fixtures, built, and emitted JSON Schemas. |
| Scheduled maintenance and static publication | COMPLETED | Workflow definitions cover weekly discovery, daily crawl, validation, and atomic publication to a data branch. Checked with actionlint. |
| Public repository and default endpoint | BLOCKED | No authorized standalone repository or publication target was provided. |

## C. Phase 2B

| Component | Status | Verification |
| --- | --- | --- |
| Artifact validation, cache, and synchronization | COMPLETED | Manifest, size, checksum, schema, version, expired cache, interrupted update, and offline paths exercised with mocked transport. |
| Local search | COMPLETED | MiniSearch supports full-text, fuzzy, prefix, and multi-word queries. The dashboard applies catalog filters, sorting, and 24-row pagination. |
| Skills Library UI | COMPLETED | Windows Chromium passed the Discover browser test. Desktop and mobile checks used the live catalog and found no horizontal overflow or page errors. |
| Package preview and import | REUSED | The browser fixtures and a real pinned `anthropics/skills` import both completed through the managed review and persistence pipeline. |
| Public online discovery by default | BLOCKED | The application needs a verified publication URL. Local artifacts and the offline cache support local operation. |

## D. Initial live crawl statistics

| Measurement | Result |
| --- | ---: |
| Public repository candidates | 13 |
| Successfully crawled repositories | 1 |
| Incomplete repository crawls | 1 |
| Indexed skills and unique IDs | 17 |
| Catalog repositories | 1 |
| Categories | 8 |
| Invalid packages observed | 3 |
| Requests | 50 |
| Catalog bytes | 20,612 |
| Manifest and checksum listing bytes | 744 |
| Published bytes | 0 |

The indexed repository was `anthropics/skills`. The `openai/skills` crawl
reached the run request budget. The smoke used one search page per strategy,
two results per page, and two attempted repository crawls. Pending candidates
remain in the local source state. Catalog version
`729e54178d4b6b94b1a05128c1e59e09fb26e321f140650a2f4473b59ef625f6`.

### Repository ZIP follow-up

The original cold path called repository metadata, commit resolution, and
recursive tree listing, then made a REST request per eligible manifest. Its
50-request smoke included candidate search and stopped during the second
repository because the Anything2Context run budget was exhausted. A later retry
received a GitHub rate-limit response. The optimized run reports those
conditions independently. Repository search runs on the first crawl or when
explicitly requested. Known repositories use cached ETags and a lightweight
branch-ref check.

| Controlled replay | REST requests | Archive downloads | Repositories complete | Skills | Payload bytes | Duration | Peak RSS | Rate-limit responses |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Previous crawler | 55 | 0 | 1 / 13 | 17 | 17,113 | 602 ms | 82,202,624 B | 0 |
| ZIP crawler, cold | 39 | 13 | 13 / 13 | 221 | 57,797 | 586 ms | 97,865,728 B | 0 |
| ZIP crawler, unchanged | 26 | 0 | 13 / 13 | 221 | 1,001 | 459 ms | 87,572,480 B | 0 |

Both executables replayed the same 13 repository names and fixed,
identical revisions under the same 55-request budget. The replay used
synthetic manifests matching each repository's successful live count, known
live revision IDs where available, and deterministic fixture IDs for the rest.
The previous crawler consumed 2 metadata, 2 revision, 2 tree, and 49 blob
requests. It exhausted its internal budget on the second repository in the
replay. The ZIP crawler made 13 metadata, 13 revision, and 13 archive redirect
requests. It consumed zero REST tree or blob requests. The warm replay reused
metadata via 304 responses and downloaded zero archives. No run used Git
transport. Payload totals count consumed response-body bytes.

The optimized Windows live run attempted the same 13 candidates, completing
9 and indexing **221 skills across 13 categories**. It used 39 REST requests,
13 archive downloads, 248,920,887 payload bytes, 93.1 seconds, and
189,726,720 B peak RSS. Each repository used one metadata request, one
revision request, one archive redirect, and one archive download. GitHub
returned zero rate-limit responses. Four repositories could not be indexed
within the run's archive constraints or after retrieval errors
(`vercel-labs/agent-skills`, `morluto/rea`, `paperclipai/paperclip`,
`thedotmack/claude-mem`). Those attempts did not remove existing entries.
Validated local version
`2675bcc0ba3de148685b0437a6f7f66b4ec447ea3726d24e6989eb1d1409013f`.

ZIPs trade network bytes on cold crawls for a fixed REST cost per repository.
The initial live run did not instrument payload bytes, duration, or RSS.
Shallow [isomorphic-git clone](https://isomorphic-git.org/docs/en/clone) and
[fetch](https://isomorphic-git.org/docs/en/fetch) can trade a retained Git
object store for incremental transfers. The bounded ZIP path uses the
existing fflate dependency and keeps no clone or object store. The existing
serial-by-default worker loop provides bounded concurrency without p-queue.

## E. Architecture

The staging workspace at `tools/anything2context-registry` has its own inputs,
crawler, schema export, fixtures, and workflow templates. It runs independently
of application storage. Its export vendors Anything2Context core to keep parser,
portable path, and catalog schema behavior aligned.

Bounded GitHub REST discovery queues reviewed repository references and
public search results. A crawl resolves the default branch to a commit,
downloads its bounded ZIP, and discovers packages locally. It inflates only
SKILL.md manifests. Public repository IDs and
package paths form stable catalog IDs. The generator emits compact metadata,
immutable artifacts, and a stable manifest pointer. The source inventory
stays outside the served artifact directory.

Storage validates and writes one rebuildable cache file. MiniSearch builds
its in-memory index once per loaded catalog version. The dashboard sends
queries to the local API. Package and file preview use the existing archive
fetcher at the exact indexed commit and verify the received manifest digest.
Provenance records the catalog ID, source path, commit, package digest, and
declared licenses. Reviewed writes stay in the managed home.

## F. Deployment

The standalone export and publication procedure are documented in the
[registry README](../tools/anything2context-registry/README.md). The static target
is GitHub's raw file service for a dedicated data branch. Deployment needs
a maintainer-authorized public repository, enabled maintenance workflow,
and a verified anonymous manifest and artifact fetch. The application can
then set its fixed default registry base URL. Until then, the workspace
supports a locally generated registry directory or a developer loopback
static server.

## G. Performance

Synthetic results are measured separately from the live crawl. Cache sizes
include the manifest header. Compressed transfer sizes are gzip estimates.
The benchmark measures local sync using a mocked transport and real parsing,
indexing, and disk writes. Search timings exclude the user interface and
managed inventory I/O.

| Synthetic entries | Raw bytes | Gzip bytes | Cache bytes | Index build | Search median / p95 | Index heap delta | Sync |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1,000 | 709,350 | 31,401 | 709,861 | 25 ms | 1.8 / 6.3 ms | 1.9 MiB | 48 ms |
| 10,000 | 7,189,550 | 311,052 | 7,190,064 | 205 ms | 19 / 45 ms | 20.5 MiB | 425 ms |
| 50,000 | 36,389,550 | 1,562,899 | 36,390,065 | 1,276 ms | 119 / 270 ms | 94.9 MiB | 2,373 ms |

The live catalog fits a single artifact. The 50,000-entry test makes
browser pagination and debounced search important. Revisit artifact and
index layout when the real catalog approaches that size.

## H. Security and privacy

Runtime schemas reject unsupported providers, unsafe source paths, duplicate
IDs, mismatched source identities, and unmanaged artifact URLs. Sync enforces
timeouts and size limits, verifies the artifact against the manifest, and
preserves the previous validated snapshot on failure. Checksums verify
integrity relative to the manifest. Publisher trust depends on the configured
origin.

Package preview renders untrusted file contents as text and suppresses
suspected credentials. The existing bounded archive reader and reviewed-write
pipeline protect against unsafe paths, symlinks, oversized extraction, and
stale overwrite decisions. Scripts stay passive. Search and local inventory
data remain on the device. Scheduled publication runs trusted default-branch
code. Pull request validation has read-only permissions.

## I. Dependencies, files, and checks

Added MiniSearch to storage for compact fuzzy and prefix indexing, field boosts,
and ranked full-text queries. Reused Zod, the existing YAML parser and package
validator, fflate, Hono, React, shadcn, and tsup. No external search service
or skills CLI is required.

New code lives in the registry staging workspace, shared core registry schema
and path helpers, storage registry client, search and package services, and
Discover UI and detail components. Existing managed import routes, skills
provenance, Skills Library composition, CI, workspace configuration, and
the lockfile were extended. Storage, API, and browser checks cover the normal
Discover entry point. The Changeset describes the feature.

| Check | Windows result |
| --- | --- |
| `pnpm lint`, `pnpm typecheck`, `pnpm build` | Passed. Existing lint and bundle-size warnings remain. |
| `pnpm test --maxWorkers=4` with benchmark enabled | 175 passed. |
| `pnpm --filter @anything2context/registry test` | 4 passed. |
| `pnpm test:ui --workers=2` | 6 passed, including Discover, My Skills, Agent Sources, dashboard auth, and backup. The workspace scenario failed before Skills Library. Clean baseline commit `338c8da` also failed the workspace scenario with HTTP 500 from the resolved-context API. |
| Live registry smoke | Synchronized the generated catalog, previewed `frontend-design` with zero validation issues, and imported commit `c82f95bc9d46711013adb11f692bcd915f559ce0`. Discover reported Imported. |
| GitHub Actions syntax | Passed actionlint. Remote runs await deployment. |

## J. Limitations and extension points

Repository search has bounded coverage and GitHub rate limits. Rejected
archives or exhausted per-source budgets leave prior entries intact. GitHub
404 responses are ambiguous. Confirmed removal can be handled with the
exclusion inventory, and source-license declarations remain upstream
metadata. Archives are fetched on demand and can fail when a repository
becomes unavailable.

The versioned schema and registry client can evolve together. New source
providers would need validated identities and a pinned retrieval path into
the existing package candidate model. Artifact synchronization could add
shards when measured size warrants it. Local index fields can expand without
changing package persistence. Bookmarks and Phase 3 remain outside this
implementation.
