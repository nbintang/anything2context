#!/usr/bin/env node
process.stderr.write("The contextant and ctxt aliases are deprecated. Use a2c instead.\n");
await import(new URL("./cli.js", import.meta.url).href);
export {};
