import { strict as assert } from "node:assert";
import { execFileSync, spawn } from "node:child_process";
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { resolve, join } from "node:path";
import { pathToFileURL } from "node:url";
import manifest from "../packages/anything2context/package.json" with { type: "json" };
import { scanSecrets } from "../packages/core/src/secrets/scan-secrets.ts";
import { releaseChannel, npm } from "./release.mjs";

const directory = resolve(process.argv[2] ?? "dist/release");
const tag = releaseChannel(manifest.version);
mkdirSync(directory, { recursive: true });
// Build-time workspace links stay in the source manifest. Stage the runtime package.
const stage = mkdtempSync(join(tmpdir(), "a2c-distribution-"));
const runtime = { ...manifest };
delete runtime.scripts;
delete runtime.devDependencies;
let packed;
try {
  for (const file of ["README.md", "CHANGELOG.md", "LICENSE", "dist"]) {
    cpSync(join("packages", "anything2context", file), join(stage, file), {
      recursive: true,
    });
  }
  writeFileSync(
    join(stage, "package.json"),
    JSON.stringify(runtime, null, 2) + "\n",
  );
  for (const name of readdirSync(stage, { recursive: true })) {
    if (!/\.(?:js|css|html|svg|md|txt|json)$/.test(name)) continue;
    const findings = scanSecrets(readFileSync(join(stage, name), "utf8"));
    assert(
      !findings.some(
        ({ rule }) => rule === "private-key" || rule === "provider-token",
      ),
      "Possible secret in distribution file " + name,
    );
  }
  [packed] = JSON.parse(
    npm([
      "pack",
      "--ignore-scripts",
      "--json",
      "--pack-destination",
      directory,
      stage,
    ]),
  );
} finally {
  rmSync(stage, { recursive: true, force: true });
}
assert.equal(packed.name, manifest.name);
assert.equal(packed.version, manifest.version);
const files = packed.files.map(({ path }) => path);
for (const name of [
  "package.json",
  "README.md",
  "CHANGELOG.md",
  "LICENSE",
  "dist/LICENSES.txt",
  "dist/cli.js",
  "dist/legacy-cli.js",
  "dist/skills/project-to-context/SKILL.md",
  "dist/ui/index.html",
  "dist/ui/favicon.svg",
])
  assert(files.includes(name), "Missing " + name);
assert(files.some((name) => /^dist\/ui\/assets\/index-.*\.js$/.test(name)));
assert(files.some((name) => /^dist\/ui\/assets\/index-.*\.css$/.test(name)));
for (const name of files) {
  assert(
    [
      "package.json",
      "README.md",
      "CHANGELOG.md",
      "LICENSE",
      "dist/LICENSES.txt",
      "dist/ui/LICENSES.md",
      "dist/ui/index.html",
      "dist/ui/favicon.svg",
      "dist/ui/icons.svg",
      "dist/skills/project-to-context/SKILL.md",
    ].includes(name) ||
      /^dist\/[\w-]+\.js$/.test(name) ||
      /^dist\/ui\/assets\/[\w.-]+\.(?:js|css|woff2|wasm|svg)$/.test(name),
    "Unexpected package file " + name,
  );
}

const archive = join(directory, packed.filename);
const prefix = mkdtempSync(join(tmpdir(), "a2c-package-"));
const env = {
  ...process.env,
  A2C_HOME: join(prefix, "home"),
  HOME: prefix,
  USERPROFILE: prefix,
};
for (const name of ["BIND", "PUBLIC_ORIGIN", "TRUSTED_PROXY"]) {
  delete env["A2C_" + name];
  delete env["CONTEXTANT_" + name];
}
try {
  npm([
    "publish",
    archive,
    "--ignore-scripts",
    "--dry-run",
    "--tag",
    tag,
    "--access",
    "public",
  ]);
  npm([
    "install",
    "--ignore-scripts",
    "--engine-strict",
    "--no-audit",
    "--prefix",
    prefix,
    archive,
  ]);
  const installed = (
    await import(
      pathToFileURL(
        join(prefix, "node_modules", "anything2context", "package.json"),
      ).href,
      { with: { type: "json" } }
    )
  ).default;
  assert.equal(installed.name, "anything2context");
  assert.equal(installed.version, manifest.version);
  assert.equal(installed.engines.node, "^26.13.0");
  assert.equal(installed.license, "MIT");
  assert.equal(
    installed.repository.url,
    "git+https://github.com/nbintang/anything2context.git",
  );
  assert.equal(installed.publishConfig.registry, "https://registry.npmjs.org/");
  for (const field of [
    "dependencies",
    "devDependencies",
    "optionalDependencies",
    "peerDependencies",
    "bundledDependencies",
  ])
    assert.equal(Object.keys(installed[field] ?? {}).length, 0);
  for (const field of ["exports", "main", "module"])
    assert.equal(installed[field], undefined);
  assert.deepEqual(installed.bin, {
    a2c: "dist/cli.js",
    anything2context: "dist/cli.js",
    contextant: "dist/legacy-cli.js",
    ctxt: "dist/legacy-cli.js",
  });
  for (const alias of Object.keys(installed.bin)) {
    // npm exec resolves the installed platform-specific bin shim.
    const help = npm(
      [
        "--prefix",
        prefix,
        "exec",
        "--offline",
        "--yes=false",
        "--",
        alias,
        "--help",
      ],
      env,
    );
    assert.match(help, /^Usage: a2c/m);
  }
  const entry = join(
    prefix,
    "node_modules",
    "anything2context",
    "dist",
    "cli.js",
  );
  const cli = (...args) =>
    execFileSync(process.execPath, [entry, ...args], {
      cwd: prefix,
      encoding: "utf8",
      env,
    });
  assert.equal(cli("--version").trim(), installed.version);
  cli("setup");
  const server = spawn(process.execPath, [entry, "ui", "--port", "0"], {
    cwd: prefix,
    env,
  });
  try {
    const address = await new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error("Dashboard startup timed out")),
        15_000,
      );
      const finish = (error, value) => {
        clearTimeout(timer);
        if (error) reject(error);
        else resolve(value);
      };
      let stdout = "";
      server.stdout.on("data", (chunk) => {
        stdout += chunk;
        const match = stdout.match(/http:\/\/127\.0\.0\.1:\d+/);
        if (match) finish(null, match[0]);
      });
      server.once("error", finish);
      server.once("exit", (code) =>
        finish(new Error("Dashboard exited with " + code)),
      );
    });
    const response = await fetch(address, {
      signal: AbortSignal.timeout(10_000),
    });
    assert.equal(response.status, 200);
    assert.match(await response.text(), /<title>Anything2Context<\/title>/);
  } finally {
    server.kill();
    await new Promise((resolve) => {
      if (server.exitCode !== null || server.signalCode !== null) resolve();
      else server.once("close", resolve);
    });
  }
} finally {
  rmSync(prefix, { recursive: true, force: true });
}
console.log("Validated " + archive + " for npm tag " + tag);
