/**
 * Expiring exceptions, parsed the same way as `policies/lib/deploylint/exceptions.rego`. The Rego side
 * validates every exception and fails the build on invalid or expired ones; this side only applies the active
 * ones to the findings of hadolint and kube-linter, which cannot read them. `tests/exceptions.test.ts` runs the
 * same cases against both.
 */
export interface ExceptionFields {
  rule?: string;
  container?: string;
  until?: string;
  reason?: string;
}

export interface ExceptionEntry {
  raw: string;
  fields: ExceptionFields;
  errors: string[];
}

const ALLOWED_KEYS = new Set(["rule", "container", "until"]);
const DAY_MS = 24 * 60 * 60 * 1000;

/** `rule=x, until=2027-03-01, reason=a, b` (reason last, so it may contain commas). */
export function parseEntry(text: string): ExceptionEntry {
  const raw = text.trim();
  const index = raw.indexOf("reason=");
  const head = index >= 0 ? raw.slice(0, index) : raw;
  const fields: ExceptionFields = {};
  const errors: string[] = [];
  if (index >= 0) fields.reason = raw.slice(index + "reason=".length).trim();
  for (const part of head.split(",").map((p) => p.trim())) {
    if (part === "") continue;
    const eq = part.indexOf("=");
    if (eq < 0) {
      errors.push(`"${part}" is not key=value`);
      continue;
    }
    const key = part.slice(0, eq).trim();
    const value = part.slice(eq + 1).trim();
    if (!ALLOWED_KEYS.has(key)) {
      errors.push(`unknown key "${key}" (use rule, container, until, reason)`);
      continue;
    }
    fields[key as keyof ExceptionFields] = value;
  }
  return { raw, fields, errors };
}

/** Every entry of an annotation or comment value: entries are separated by `;` or new lines. */
export function parseExceptions(text: string): ExceptionEntry[] {
  return text
    .split(/[;\n]/)
    .map((line) => line.trim())
    .filter((line) => line !== "")
    .map(parseEntry);
}

/** Midnight UTC of a YYYY-MM-DD date, or undefined when it is not one. */
export function parseDay(day: string): number | undefined {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return undefined;
  const ms = Date.parse(`${day}T00:00:00Z`);
  if (Number.isNaN(ms) || new Date(ms).toISOString().slice(0, 10) !== day) return undefined;
  return ms;
}

/** Whether an entry covers its rule at `now`: well formed, with a reason, through the end of its until day. */
export function isActive(entry: ExceptionEntry, now: Date): boolean {
  const { rule, until, reason } = entry.fields;
  if (entry.errors.length > 0 || !rule || !reason || !until) return false;
  const start = parseDay(until);
  return start !== undefined && now.getTime() < start + DAY_MS;
}

/** Whether any active entry covers `rule` (for `container`, when the entry names one). */
export function covers(
  entries: readonly ExceptionEntry[],
  rule: string,
  container: string | undefined,
  now: Date,
): boolean {
  return entries.some(
    (entry) =>
      entry.fields.rule === rule &&
      (entry.fields.container === undefined || entry.fields.container === container) &&
      isActive(entry, now),
  );
}

/** Exceptions in a Dockerfile: comments `# <key>: rule=..., until=..., reason=...`. */
export function dockerfileExceptions(source: string, key: string): ExceptionEntry[] {
  const prefix = `${key}:`;
  return source
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.startsWith("#"))
    .map((line) => line.replace(/^#\s*/, ""))
    .filter((line) => line.startsWith(prefix))
    .flatMap((line) => parseExceptions(line.slice(prefix.length)));
}
