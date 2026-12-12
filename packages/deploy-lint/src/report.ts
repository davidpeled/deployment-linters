import type { CheckResult } from "./check.js";
import type { Finding } from "./findings.js";

export type Format = "text" | "json" | "github";

export const FORMATS: Format[] = ["text", "json", "github"];

const count = (n: number, word: string): string => `${n} ${word}${n === 1 ? "" : "s"}`;

export function summary(result: CheckResult): string {
  const errors = result.findings.filter((f) => f.severity === "error").length;
  const warnings = result.findings.length - errors;
  const checked = `${count(result.dockerfiles.length, "Dockerfile")} and ${count(result.rendered.length, "manifest target")}`;
  return `${errors === 0 ? "✓" : "✗"} ${checked} checked: ${count(errors, "error")}, ${count(warnings, "warning")}`;
}

function text(result: CheckResult): string {
  const lines: string[] = [];
  let source: string | undefined;
  for (const f of result.findings) {
    if (f.source !== source) {
      if (source !== undefined) lines.push("");
      lines.push(f.source);
      source = f.source;
    }
    const line = f.line ? ` (line ${f.line})` : "";
    lines.push(
      `  ${f.severity === "error" ? "error  " : "warning"} ${f.message}${line} [${f.engine}]`,
    );
  }
  if (lines.length > 0) lines.push("");
  lines.push(summary(result));
  return lines.join("\n");
}

/** GitHub workflow commands: annotations on the PR, with the file when the finding has one. */
const escape = (value: string): string =>
  value.replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A");
const escapeProperty = (value: string): string =>
  escape(value).replace(/:/g, "%3A").replace(/,/g, "%2C");

function github(result: CheckResult): string {
  const lines = result.findings.map((f: Finding) => {
    const props = [`title=${escapeProperty(`deploy-lint ${f.rule}`)}`];
    if (f.engine !== "kube-linter" && result.dockerfiles.includes(f.source)) {
      props.unshift(`file=${escapeProperty(f.source)}`);
      if (f.line) props.splice(1, 0, `line=${f.line}`);
    }
    const message = result.dockerfiles.includes(f.source) ? f.message : `${f.source}: ${f.message}`;
    return `::${f.severity} ${props.join(",")}::${escape(message)}`;
  });
  lines.push(summary(result));
  return lines.join("\n");
}

export function format(result: CheckResult, kind: Format): string {
  if (kind === "json") {
    return JSON.stringify(
      {
        findings: result.findings,
        dockerfiles: result.dockerfiles,
        targets: result.rendered.map((r) => r.target),
      },
      null,
      2,
    );
  }
  return kind === "github" ? github(result) : text(result);
}
