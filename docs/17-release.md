# Release Anything2Context

The first Anything2Context release is `0.4.0-alpha.2` on npm’s `alpha` tag.
It continues Contextant’s `0.4.0` alpha series. The public tarball bundles the
private core, storage, server, MCP server, and dashboard. Changesets can update private
workspace versions for their changelogs. Publication targets the single
`anything2context` tarball.

## Contributors

Run `pnpm changeset` for changes that reach npm users. Select
`anything2context` for changes to the CLI or any bundled workspace behavior.
Merge the feature PR into `main`. The release workflow opens or updates a
Changesets version PR with version and changelog changes. Review and merge
that PR. The workflow independently runs the Windows and Linux CI matrix
on the resulting release commit, then publishes the validated Linux tarball.

Changesets currently runs in prerelease mode. To move the active series to
`beta` or `rc`, update `.changeset/pre.json` through a reviewed PR and include
a release changeset. Run `pnpm changeset pre exit` through a reviewed PR to
prepare a stable version. The publish script accepts only a stable SemVer
or `alpha.N`, `beta.N`, and `rc.N`. Their npm tags are `latest`, `alpha`,
`beta`, and `rc`. The matching GitHub release uses a `v<version>` tag.
Prereleases are marked as such and excluded from GitHub’s latest release.

## GitHub and npm setup

1. Verify the GitHub repository is `nbintang/anything2context`. Set the
   About description to
   “Turn anything into context. An open-source context engineering platform
   for AI agents.” Update your checkout remote with
   `git remote set-url origin https://github.com/nbintang/anything2context.git`.
2. Under **Settings → Actions → General**, allow GitHub Actions to create and
   approve pull requests. Approve any required CI execution on the Changesets
   PR using GitHub’s **Approve workflows to run** control. The publishing job
   validates the merged release commit independently.
3. Bootstrap the package as described below, then open its npm **Settings →
   Trusted Publisher**. Choose GitHub Actions, owner `nbintang`, repository
   `anything2context`, and workflow `release.yml`. Leave Environment blank
   and permit direct publishing. The workflow uses a GitHub-hosted runner
   with job-level OIDC permission. For a public repository and public
   package, npm attaches provenance automatically.
   [npm Trusted Publishing](https://docs.npmjs.com/trusted-publishers/)

## Bootstrap the first npm release

Review the protected main-branch release commit and wait for both validation
jobs. Download and extract the `npm-distribution` artifact from that Release
run. Use the tarball from that run so the workflow can later compare the bytes
against npm. After maintainer approval, sign in to the intended npm account
and run these commands from the directory containing the tarball.

```sh
npm login
npm whoami
npm view anything2context version --registry https://registry.npmjs.org
npm publish ./anything2context-0.4.0-alpha.2.tgz --dry-run --access public --tag alpha
npm publish ./anything2context-0.4.0-alpha.2.tgz --access public --tag alpha
npm view anything2context@alpha version dist.integrity --json
```

Before bootstrap, the package lookup should return 404. If it returns an
existing package, verify ownership and release history before proceeding.
The first release workflow run can fail in its publish job while the package
name is unpublished. After verifying the first publish, rerun the failed jobs
of that same run. The workflow verifies the tarball’s npm integrity before
creating the corresponding Git tag and GitHub release.

If validation on the original commit fails and the fix reaches `main` without
a version bump, dispatch **Release** on `main` with `recover_version` set to
`0.4.0-alpha.2`. Download the artifact from that run for bootstrap and rerun
its failed jobs after publishing.

For local validation, use the repository’s supported Node version and run:

```sh
pnpm install --frozen-lockfile
pnpm release:build
npm run release:pack
```

This stages the published manifest without build scripts and private workspace links, writes the inspected tarball to `dist/release/`, checks package contents,
performs an npm publish dry run, installs the tarball into a temporary prefix,
and smoke-tests the CLI aliases and dashboard. CI runs this check on Node
26.13.0 on both platforms.

## Recovery and legacy npm deprecation

If npm succeeded and GitHub release creation failed, rerun the failed jobs
from the same release run to reuse the validated artifact. A published
version with different bytes blocks recovery. Manual **Release** dispatch
accepts an already published version matching the current `main` commit.
Prefer the original run after subsequent commits reach `main`.

After verifying the first new package and obtaining maintainer approval,
deprecate the old npm name without removing its historical versions.

```sh
npm deprecate contextant "Contextant has been renamed to Anything2Context. Install anything2context@alpha."
```
