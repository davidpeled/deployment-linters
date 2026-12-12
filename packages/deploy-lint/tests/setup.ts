import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** Engines installed by `npm run tools` (repo root .tools/bin) come before the PATH. */
const tools = fileURLToPath(new URL("../../../.tools/bin", import.meta.url));
if (existsSync(tools)) process.env.PATH = `${tools}${path.delimiter}${process.env.PATH ?? ""}`;
