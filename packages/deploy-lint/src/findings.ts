export type Engine = "conftest" | "hadolint" | "kube-linter";
export type Severity = "error" | "warning";

export interface Finding {
  engine: Engine;
  severity: Severity;
  /** Rule id: a deploy-lint rule, a hadolint code (DL3008) or kube-linter/<check>. */
  rule: string;
  message: string;
  /** Dockerfile path or manifest target name. */
  source: string;
  line?: number;
}
