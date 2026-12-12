/**
 * The rules, as the CLI, the Gatekeeper generator and the docs see them. The Rego policies in `policies/` are
 * the implementation; `tests/rules.test.ts` checks that this list and `core.rego`'s `rule_ids` agree.
 */
export type RuleTarget = "kubernetes" | "dockerfile" | "exceptions";

export interface RuleInfo {
  /** Rule id, as reported and as named in `rule=` of an exception. */
  id: string;
  target: RuleTarget;
  /** One line for `deploy-lint rules`, the docs and the ConstraintTemplate description. */
  description: string;
  /** Settings the rule reads (see `SETTINGS`). */
  settings: string[];
}

export const RULES: readonly RuleInfo[] = [
  {
    id: "image-digest",
    target: "kubernetes",
    description: "Every container image is pinned by digest (image@sha256:...), not only by tag.",
    settings: [],
  },
  {
    id: "run-as-non-root",
    target: "kubernetes",
    description:
      "Every container sets runAsNonRoot: true (container or pod) and never runAsUser: 0.",
    settings: [],
  },
  {
    id: "read-only-root-filesystem",
    target: "kubernetes",
    description: "Every container sets readOnlyRootFilesystem: true.",
    settings: [],
  },
  {
    id: "drop-all-capabilities",
    target: "kubernetes",
    description: "Every container drops ALL capabilities and adds back only allowed ones.",
    settings: ["allowedAddedCapabilities"],
  },
  {
    id: "resource-requests",
    target: "kubernetes",
    description: "Every container sets CPU and memory requests.",
    settings: ["requiredRequests"],
  },
  {
    id: "resource-limits",
    target: "kubernetes",
    description: "Every container sets CPU and memory limits.",
    settings: ["requiredLimits"],
  },
  {
    id: "readiness-probe",
    target: "kubernetes",
    description: "Every container of a long-running workload has a readinessProbe.",
    settings: [],
  },
  {
    id: "liveness-probe",
    target: "kubernetes",
    description: "Every container of a long-running workload has a livenessProbe.",
    settings: [],
  },
  {
    id: "startup-probe",
    target: "kubernetes",
    description:
      "Slow-starting containers have a startupProbe instead of a long initialDelaySeconds.",
    settings: ["slowStartSeconds", "slowStartAnnotation"],
  },
  {
    id: "dockerfile-image-digest",
    target: "dockerfile",
    description: "Every FROM pins its base image by digest.",
    settings: [],
  },
  {
    id: "dockerfile-non-root-user",
    target: "dockerfile",
    description: "The final stage sets a non-root USER.",
    settings: [],
  },
  {
    id: "exception-invalid",
    target: "exceptions",
    description:
      "Every exception has a known rule, an until date within maxExceptionDays and a reason; kube-linter's never-expiring ignore annotations are rejected.",
    settings: ["exceptionAnnotation", "maxExceptionDays"],
  },
  {
    id: "exception-expired",
    target: "exceptions",
    description: "No exception is past its until date.",
    settings: ["exceptionAnnotation"],
  },
];

export type SettingType = "string" | "integer" | "string[]";

export interface SettingInfo {
  type: SettingType;
  default: string | number | string[];
  description: string;
}

/**
 * Settings of the Rego policies: `settings:` in deploy-lint.yaml (CI) and the constraint `parameters`
 * (Gatekeeper). Defaults are repeated from `core.rego`'s `default_settings`; a test keeps them equal.
 */
export const SETTINGS: Readonly<Record<string, SettingInfo>> = {
  exceptionAnnotation: {
    type: "string",
    default: "policy.deploy-lint/ignore",
    description: "Annotation (and Dockerfile comment) key that holds exceptions.",
  },
  slowStartAnnotation: {
    type: "string",
    default: "policy.deploy-lint/slow-start",
    description: 'Annotation that marks a workload as slow to start ("true") for startup-probe.',
  },
  maxExceptionDays: {
    type: "integer",
    default: 180,
    description: "Longest an exception may run from today, in days. 0 allows any date.",
  },
  expiryWarningDays: {
    type: "integer",
    default: 14,
    description: "Warn about exceptions that expire within this many days.",
  },
  requiredRequests: {
    type: "string[]",
    default: ["cpu", "memory"],
    description: "Resource requests every container sets.",
  },
  requiredLimits: {
    type: "string[]",
    default: ["cpu", "memory"],
    description: "Resource limits every container sets.",
  },
  allowedAddedCapabilities: {
    type: "string[]",
    default: ["NET_BIND_SERVICE"],
    description: "Capabilities a container may add back after dropping ALL.",
  },
  slowStartSeconds: {
    type: "integer",
    default: 30,
    description:
      "A liveness or readiness initialDelaySeconds at or above this needs a startupProbe.",
  },
  disabledRules: {
    type: "string[]",
    default: [],
    description:
      "Rules not to report in CI. At admission, leave out the rule's constraint instead.",
  },
};

export const ruleIds = (): string[] => RULES.map((rule) => rule.id);

/** Exceptions may also name hadolint codes (DL3008, SC2086) and kube-linter checks (kube-linter/<check>). */
export const isExternalRule = (id: string): boolean =>
  /^(DL|SC)[0-9]{4}$/.test(id) || /^kube-linter\/[a-z0-9-]+$/.test(id);
