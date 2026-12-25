# Anything2Context Open Registry

The registry discovers public GitHub repositories and fetches one bounded ZIP
for each new or changed commit. It scans package paths locally and inflates
only SKILL.md manifests. Published artifacts contain catalog metadata. Archive
bytes remain in memory during the crawl, and repository code stays passive.

## Run from Anything2Context

    pnpm --filter @anything2context/registry build
    pnpm --filter @anything2context/registry test
    pnpm --filter @anything2context/registry registry run
    pnpm --filter @anything2context/registry registry validate

Output lives in `.registry-data/` by default. Use `--output` for a dedicated
working directory. The first run can discover repository candidates. Later
runs crawl the saved queue. Use `--discover` to search again, `--skip-discovery`
for a seed-only first run, or the `discover` command to search without crawling.
Use `--full` to rescan unchanged commits and apply category overrides.

The default run is sequential, with a 55-request REST budget, up to eight
REST requests per repository, 16 archive downloads, a 256 MiB transfer budget,
and a two-minute deadline. Individual archives are limited to 72 MiB on
download and 64 MiB uncompressed. No Git transport is used. Adjust limits
with `--limits` and a JSON object. Each completed repository checkpoints
its crawl state. GitHub rate-limit responses defer work until the provider
permits retries. Public users need no token.

A cold crawl ordinarily uses three REST requests per repository for public
metadata, the branch head, and the archive redirect. An unchanged warm crawl
checks the metadata and head without downloading another ZIP. The registry
stores metadata ETags for conditional requests. Progress output distinguishes
REST and archive requests, payload bytes, and provider rate-limit responses.

## Browse the generated catalog locally

Until the public endpoint is published, the dashboard needs the generated
`registry/` directory at startup. Run these commands from the Anything2Context
checkout root in PowerShell after generating the catalog.

```powershell
$env:A2C_DEV_REGISTRY_DIR = (Resolve-Path 'tools/anything2context-registry/.registry-data/registry').Path
pnpm ui
```

Open **Skills Library → Discover** in the new dashboard. If you generated the
catalog somewhere else, use that absolute `registry/` path instead.

Search covers bounded GitHub repository topics and keyword queries.
It cannot enumerate every public SKILL.md. Seed, community, reviewed
public-list references, and prior discoveries feed the same queue. The
queue persists discovery provenance, repository status and retry timing.
Archived repositories and forks from search are omitted. Reviewed
references may intentionally include them. GitHub numeric IDs survive
renames and transfers. A package move changes its identity. A removed
package disappears after a successful crawl of the replacement snapshot.
A GitHub 404 cannot distinguish deletion, access changes, and temporary
unavailability, so maintainers exclude confirmed removals explicitly.

## Publish in a standalone repository

1. Export into a new directory with
   `node tools/anything2context-registry/export.mjs <new-directory>` from Anything2Context.
   This copies the shared package parser and schemas, with no storage or UI.
2. In the exported directory, run `pnpm install` and commit the generated
   lockfile and sources to the default branch. Validate with
   `pnpm typecheck && pnpm test && pnpm build`.
3. Create a dedicated `registry-data` branch, initially containing a README
   or an empty commit. Enable the default-branch maintenance workflow to
   push that branch using the repository's GitHub Actions token.
4. Dispatch **Maintain registry**. The workflow validates the complete
   snapshot before pushing Git state and artifacts in one commit. The
   scheduled run crawls daily and discovers weekly. Pull request validation
   has read-only permissions and runs fixtures without live requests.
5. Verify anonymous HTTPS access to `registry/manifest.json` and the manifest's
   immutable catalog path on the data branch via GitHub's raw file service.
   Register that verified base URL in the application distribution before
   shipping production online discovery.

Git commits and content-addressed artifact paths retain prior snapshots.
State is stored outside the served registry directory and contains public
source observations only. Never put credentials or private sources in it.
Checksums verify catalog bytes against the manifest. Publisher trust comes
from the configured source and HTTPS.

The manifest, catalog and checksums are versioned JSON. Run
`pnpm registry schemas` for JSON Schema exports. The shared runtime
validator additionally checks identity, portable paths, matching URLs,
version-specific artifact paths and duplicate IDs. License fields
describe upstream metadata. Package descriptions and source attribution
are indexed, while full instructions and assets stay upstream.
