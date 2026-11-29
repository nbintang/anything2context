#!/usr/bin/env node
import manifest from "../../package.json" with { type: "json" };

const args = process.argv.slice(2);
const usage = "Usage: contextant [--help | --version]";

if (args.length === 1 && args[0] === "--version") {
  console.log(manifest.version);
} else if (args.length === 0 || (args.length === 1 && args[0] === "--help")) {
  console.log(usage);
} else {
  console.error(usage);
  process.exitCode = 1;
}
