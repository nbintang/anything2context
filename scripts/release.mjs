import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const manifestPath = "packages/anything2context/package.json";
const registry = "https://registry.npmjs.org";
const pkg = "anything2context";
const manifest = () => JSON.parse(readFileSync(manifestPath, "utf8"));

export function releaseChannel(version) {
  const match =
    /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-(alpha|beta|rc)\.(?:0|[1-9]\d*))?$/.exec(
      version,
    );
  if (!match)
    throw new Error("Unsupported release channel or version: " + version);
  return match[1] ?? "latest";
}

export function npm(args, env = process.env) {
  const cli = process.env.npm_execpath;
  if (!cli?.endsWith("npm-cli.js"))
    throw new Error("Run this command through npm run.");
  return execFileSync(process.execPath, [cli, ...args], {
    encoding: "utf8",
    env,
    stdio: ["ignore", "pipe", "inherit"],
  });
}

export function releaseNotes(changelog, version) {
  const lines = changelog.split(/\r?\n/);
  const start = lines.indexOf("## " + version);
  if (start < 0) throw new Error("Missing Changesets changelog for " + version);
  const end = lines.findIndex(
    (line, index) => index > start && line.startsWith("## "),
  );
  const notes = lines
    .slice(start + 1, end < 0 ? undefined : end)
    .join("\n")
    .trim();
  if (!notes) throw new Error("Empty Changesets changelog for " + version);
  return notes;
}

async function registryMetadata(path) {
  const response = await fetch(registry + "/" + path, {
    signal: AbortSignal.timeout(30_000),
    cache: "no-store",
  });
  if (response.status === 404) return undefined;
  if (!response.ok)
    throw new Error("npm registry lookup failed with HTTP " + response.status);
  return response.json();
}

export function publicationDecision(current, integrity) {
  if (!current) return "publish";
  if (current.dist?.integrity !== integrity)
    throw new Error("This npm version already exists with different bytes.");
  return "already-published";
}

function git(...args) {
  return execFileSync("git", args, { encoding: "utf8" }).trim();
}

function prepareRelease() {
  const { version } = manifest();
  const channel = releaseChannel(version);
  const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, "utf8"));
  const tag = "v" + version;
  let release = false;
  if (
    process.env.GITHUB_EVENT_NAME === "push" &&
    /^[a-f0-9]{40}$/.test(event.before) &&
    !/^0+$/.test(event.before)
  ) {
    const changed = git(
      "diff",
      "--name-only",
      event.before,
      "HEAD",
      "--",
      manifestPath,
      "packages/contextant/package.json",
    ).split("\n");
    if (changed.includes(manifestPath)) {
      const legacyPath = "packages/contextant/package.json";
      const oldPath = git(
        "ls-tree",
        "--name-only",
        event.before,
        "--",
        manifestPath,
      )
        ? manifestPath
        : legacyPath;
      const previousFile = git(
        "ls-tree",
        "--name-only",
        event.before,
        "--",
        oldPath,
      );
      const previous =
        previousFile &&
        JSON.parse(git("show", event.before + ":" + oldPath)).version;
      release = Boolean(previous && version !== previous);
    }
  } else if (event.inputs?.recover_version) {
    if (event.inputs.recover_version !== version)
      throw new Error("Recovery version must match this commit.");
    release = true;
  }
  if (release) {
    releaseNotes(
      readFileSync("packages/anything2context/CHANGELOG.md", "utf8"),
      version,
    );
    const existingTag = git("tag", "--list", tag);
    if (
      existingTag &&
      git("rev-list", "-n", "1", tag) !== git("rev-parse", "HEAD")
    )
      throw new Error("Release tag already points to a different commit.");
  }
  appendFileSync(
    process.env.GITHUB_OUTPUT,
    "release=" +
      release +
      "\nversion=" +
      version +
      "\nchannel=" +
      channel +
      "\n",
  );
}

async function publish(directory, recover = false) {
  const { version } = manifest();
  const channel = releaseChannel(version);
  const archive = join(directory, pkg + "-" + version + ".tgz");
  const integrity =
    "sha512-" +
    createHash("sha512").update(readFileSync(archive)).digest("base64");
  const packageMetadata = await registryMetadata(pkg);
  if (!packageMetadata)
    throw new Error(
      "Bootstrap this npm package from the validated workflow artifact before configuring Trusted Publishing.",
    );
  const current = packageMetadata.versions?.[version];
  if (publicationDecision(current, integrity) === "publish") {
    if (recover)
      throw new Error("Recovery requires an already published version.");
    if (
      !(
        process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN &&
        process.env.ACTIONS_ID_TOKEN_REQUEST_URL
      ) ||
      process.env.NODE_AUTH_TOKEN ||
      process.env.NPM_TOKEN
    )
      throw new Error("Publishing requires GitHub OIDC without an npm token.");
    const [major, minor, patch] = npm(["--version"])
      .trim()
      .split(".")
      .map(Number);
    if (!(
      major > 11 ||
      (major === 11 && (minor > 5 || (minor === 5 && patch >= 1)))
    ))
      throw new Error("npm Trusted Publishing requires npm 11.5.1 or newer.");
    npm([
      "publish",
      archive,
      "--tag",
      channel,
      "--access",
      "public",
      "--ignore-scripts",
      "--registry",
      registry,
    ]);
  }

  const published = await registryMetadata(pkg + "/" + version);
  if (publicationDecision(published, integrity) !== "already-published")
    throw new Error(
      "Published artifact could not be verified. Rerun this job to retry verification.",
    );
  const tags = await registryMetadata("-/package/" + pkg + "/dist-tags");
  if (
    tags?.[channel] !== version ||
    (channel !== "latest" && tags?.latest === version)
  )
    throw new Error("npm dist-tags do not match the intended release channel.");
  const notes = releaseNotes(
    readFileSync("packages/anything2context/CHANGELOG.md", "utf8"),
    version,
  );
  const install =
    "npm install -g " + pkg + (channel === "latest" ? "" : "@" + channel);
  writeFileSync(
    join(directory, "release-notes.md"),
    notes +
      "\n\n## Installation\n\n```sh\n" +
      install +
      "\n```\n\n[npm package](https://www.npmjs.com/package/" +
      pkg +
      "/v/" +
      version +
      ")\n",
  );
}

if (
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url
) {
  const [command, directory] = process.argv.slice(2);
  if (command === "plan") prepareRelease();
  else if (command === "publish" && directory)
    await publish(directory, Boolean(process.env.RECOVER_VERSION));
  else throw new Error("Expected plan or publish <artifact-directory>.");
}
