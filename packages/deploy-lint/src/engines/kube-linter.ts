import { parseAllDocuments } from "yaml";
import { covers, parseExceptions, type ExceptionEntry } from "../exceptions.js";
import type { Finding } from "../findings.js";
import { runTool, ToolFailedError, type Runner } from "../tools.js";

interface KubeLinterReport {
  Check: string;
  Diagnostic: { Message: string };
  Remediation?: string;
  Object: { K8sObject: { Namespace: string; Name: string; GroupVersionKind: { Kind: string } } };
}

export interface KubeLinterInput {
  file: string;
  source: string;
  yaml: string;
  config: string;
  exceptionAnnotation: string;
  now: Date;
}

const objectKey = (kind: string, namespace: string, name: string): string =>
  `${kind}/${namespace}/${name}`;

type Doc = {
  kind?: string;
  metadata?: { name?: string; namespace?: string; annotations?: Record<string, string> };
  spec?: {
    template?: { metadata?: { annotations?: Record<string, string> } };
    jobTemplate?: { spec?: { template?: { metadata?: { annotations?: Record<string, string> } } } };
  };
};

/** The exceptions of every object in the rendered YAML, from its own and its pod template's annotations. */
export function exceptionsByObject(yaml: string, key: string): Map<string, ExceptionEntry[]> {
  const map = new Map<string, ExceptionEntry[]>();
  for (const document of parseAllDocuments(yaml)) {
    const doc = document.toJS() as Doc | null;
    if (!doc?.kind || !doc.metadata?.name) continue;
    const texts = [
      doc.metadata.annotations?.[key],
      doc.spec?.template?.metadata?.annotations?.[key],
      doc.spec?.jobTemplate?.spec?.template?.metadata?.annotations?.[key],
    ].filter((t): t is string => typeof t === "string");
    map.set(
      objectKey(doc.kind, doc.metadata.namespace ?? "", doc.metadata.name),
      texts.flatMap(parseExceptions),
    );
  }
  return map;
}

/** Container name in kube-linter's message, as in `container "web" does not ...`. */
const containerOf = (message: string): string | undefined =>
  /container "([^"]+)"/.exec(message)?.[1];

/** Runs kube-linter on a rendered target; deploy-lint exceptions with rule=kube-linter/<check> cover its checks. */
export async function runKubeLinter(input: KubeLinterInput, runner: Runner): Promise<Finding[]> {
  const result = await runTool(runner, "kube-linter", [
    "lint",
    "--config",
    input.config,
    "--format",
    "json",
    input.file,
  ]);
  let parsed: { Reports: KubeLinterReport[] | null };
  try {
    parsed = JSON.parse(result.stdout) as { Reports: KubeLinterReport[] | null };
  } catch {
    throw new ToolFailedError("kube-linter", result, `lint ${input.source}`);
  }
  const exceptions = exceptionsByObject(input.yaml, input.exceptionAnnotation);
  return (parsed.Reports ?? [])
    .filter((report) => {
      const o = report.Object.K8sObject;
      const entries = exceptions.get(objectKey(o.GroupVersionKind.Kind, o.Namespace, o.Name)) ?? [];
      return !covers(
        entries,
        `kube-linter/${report.Check}`,
        containerOf(report.Diagnostic.Message),
        input.now,
      );
    })
    .map((report) => {
      const o = report.Object.K8sObject;
      const where = o.Namespace ? `${o.Namespace}/${o.Name}` : o.Name;
      return {
        engine: "kube-linter",
        severity: "error",
        rule: `kube-linter/${report.Check}`,
        message:
          `kube-linter/${report.Check}: ${o.GroupVersionKind.Kind} ${where} ${report.Diagnostic.Message.replace(/\.$/, "")}. ${report.Remediation ?? ""}`.trim(),
        source: input.source,
      };
    });
}
