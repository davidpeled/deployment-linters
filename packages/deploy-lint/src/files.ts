import { globSync, readFileSync } from "node:fs";
import path from "node:path";

/** Files matching `patterns` (globs relative to `root`), sorted, without duplicates. Ignores node_modules. */
export function findFiles(root: string, patterns: readonly string[]): string[] {
  const found = new Set<string>();
  for (const pattern of patterns) {
    for (const match of globSync(pattern, {
      cwd: root,
      exclude: (name) => name === "node_modules",
    })) {
      found.add(path.resolve(root, match));
    }
  }
  return [...found].sort();
}

export const readText = (file: string): string => readFileSync(file, "utf8");
