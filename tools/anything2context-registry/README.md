# Anything2Context Open Registry

Open **Skills Library > Discover** to synchronize the
[public catalog](https://nbintang.github.io/anything2context/registry/manifest.json).
Use **Sync** to check again. Search and filters use the last validated catalog
offline. Preview and reviewed import need network access to the pinned public
GitHub revision. Users need no GitHub credentials.

## Publish the initial catalog

1. In the repository, set **Settings > Pages > Source > GitHub Actions**.
2. Dispatch **Publish Discover registry** from the default branch. The workflow
   builds the generator, verifies the approved sources, validates the assembled
   artifact, and deploys it to Pages.
3. Fetch the manifest anonymously and verify the referenced snapshot size and
   SHA-256. Smoke-test Discover in a fresh home without registry overrides.

`sources/initial-catalog.json` records 221 skills from nine repositories in 13
categories. The generator verifies public repository identity and reads
SKILL.md at each indexed commit. It compares IDs, paths, manifest digests,
file counts, and sizes before publishing the recorded metadata. A failed
or incomplete crawl stops deployment. The workflow may use the built-in GitHub
token for API calls. Packages and crawler state stay outside the Pages artifact.

The generator emits `registry/manifest.json`, `registry/checksums.json`, and
`registry/snapshots/<sha256>/catalog.json`. The manifest resolves its snapshot
relative to the registry base. Each deployment includes its referenced bytes.

## Develop locally

```powershell
pnpm --filter @anything2context/registry build
pnpm --filter @anything2context/registry registry publish
pnpm --filter @anything2context/registry registry validate
$env:A2C_DEV_REGISTRY_DIR = (Resolve-Path 'tools/anything2context-registry/.registry-data/registry').Path
pnpm ui
```

Use a dedicated `--output` to dry-run publication. Alternatively, serve the
generated assets locally and set `A2C_DEV_REGISTRY_URL` to an `http://127.0.0.1`
base ending in a slash. The directory override takes precedence. The existing
development crawler also supports `run --skip-discovery`, `discover`, and `schemas`.

## Maintenance

See [source review](CONTRIBUTING.md) for additions and exclusions. GitHub may
rate-limit anonymous package requests. Upstream commits can become unavailable.
**Unreviewed** is the security review status. Checksums verify bytes against the
manifest served by the configured HTTPS origin.

Future deployments can retain five snapshots on a dedicated `data` branch.
Stage retained snapshots and the new manifest together because Pages replaces
the site with each deployment. Six-hour updates, candidate discovery, security
analysis, and community signals are deferred.
