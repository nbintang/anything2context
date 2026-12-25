import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import {
  publicationDecision,
  releaseChannel,
  releaseNotes,
} from "./release.mjs";

test("only stable versions can publish under latest", () => {
  assert.equal(releaseChannel("0.4.0"), "latest");
  for (const channel of ["alpha", "beta", "rc"]) {
    assert.equal(releaseChannel("0.4.0-" + channel + ".2"), channel);
  }
  for (const invalid of [
    "0.4.0-alpha",
    "0.4.0-stage.1",
    "0.4.0-alpha.02",
    "1.2.3+build",
  ]) {
    assert.throws(() => releaseChannel(invalid));
  }
});

test("the release changelog must match the intended version", () => {
  const changelog =
    "# anything2context\n\n## 0.4.0-alpha.2\n\nUpgrade guide.\n\n## 0.4.0-alpha.1\n\nOld notes.";
  assert.equal(releaseNotes(changelog, "0.4.0-alpha.2"), "Upgrade guide.");
  assert.throws(() => releaseNotes(changelog, "0.4.0-alpha.3"));
});

test("only a byte-identical published version can resume GitHub release creation", () => {
  assert.equal(publicationDecision(undefined, "sha512-a"), "publish");
  const published = { dist: { integrity: "sha512-a" } };
  assert.equal(publicationDecision(published, "sha512-a"), "already-published");
  assert.throws(() => publicationDecision(published, "sha512-b"));
});

test("only a changed public version can start release validation on push", () => {
  const cwd = mkdtempSync(join(tmpdir(), "a2c-release-plan-"));
  const event = join(cwd, "event.json");
  const output = join(cwd, "output.txt");
  const script = fileURLToPath(new URL("./release.mjs", import.meta.url));
  const run = (bin, args, env = process.env) =>
    execFileSync(bin, args, {
      cwd,
      env,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    }).trim();
  const git = (...args) => run("git", args);
  const pkg = (folder, version) => {
    mkdirSync(join(cwd, "packages", folder), { recursive: true });
    writeFileSync(
      join(cwd, "packages", folder, "package.json"),
      JSON.stringify({ version }),
    );
  };
  const commit = () => {
    git("add", "packages");
    git(
      "-c",
      "user.name=Release Test",
      "-c",
      "user.email=release@example.test",
      "commit",
      "-qm",
      "test",
    );
    return git("rev-parse", "HEAD");
  };
  function plan(before, recovery) {
    writeFileSync(
      event,
      JSON.stringify({ before, inputs: { recover_version: recovery } }),
    );
    writeFileSync(output, "");
    run(process.execPath, [script, "plan"], {
      ...process.env,
      GITHUB_EVENT_NAME: recovery ? "workflow_dispatch" : "push",
      GITHUB_EVENT_PATH: event,
      GITHUB_OUTPUT: output,
    });
    return readFileSync(output, "utf8");
  }
  try {
    git("init", "-q");
    pkg("contextant", "0.4.0-alpha.1");
    const legacy = commit();
    pkg("anything2context", "0.4.0-alpha.1");
    const rename = commit();
    assert.match(plan(legacy), /^release=false/m);
    pkg("anything2context", "0.4.0-alpha.2");
    writeFileSync(
      join(cwd, "packages", "anything2context", "CHANGELOG.md"),
      "## 0.4.0-alpha.2\n\nMigration.\n",
    );
    const release = commit();
    assert.match(plan(rename), /^release=true/m);
    assert.match(plan(rename), /^channel=alpha/m);
    assert.match(plan(release), /^release=false/m);
    assert.match(plan(undefined, "0.4.0-alpha.2"), /^release=true/m);
    assert.throws(() => plan(undefined, "0.4.0-alpha.9"));
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});
