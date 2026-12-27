#!/usr/bin/env node
import { runCli } from "@/cli/app/main";

await runCli(process.argv.slice(2));
