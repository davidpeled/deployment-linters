#!/usr/bin/env node
import { cli } from "./cli.js";
import { run } from "./tools.js";

process.exitCode = await cli(process.argv.slice(2), {
  out: (text) => process.stdout.write(`${text}\n`),
  err: (text) => process.stderr.write(`${text}\n`),
  cwd: process.cwd(),
  runner: run,
});
