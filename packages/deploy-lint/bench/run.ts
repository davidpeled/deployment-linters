/**
 * Policy benchmark: how long Conftest takes to evaluate the deploy-lint Rego on rendered manifests.
 *
 *   npm run bench                                  generated manifests: 100, 1,000 and 5,000 workloads
 *   npm run bench -- --sizes 2000 --runs 5
 *   npm run bench -- --path rendered/              any rendered manifests (a file or a directory of .yaml)
 *   npm run bench -- --budget 40 --out bench-results   fail above 40 ms per 100 workloads
 *
 * Each workload is a Deployment with two containers (one with an exception annotation) plus its Service, so
 * every rule, the exception parsing and the per-document overhead are in the measurement. Times are medians of
 * `--runs` timed runs after one warm-up; "per 100" divides by workloads, not documents.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { policiesDir } from "../dist/paths.js";

/** Engines installed by `npm run tools` (repo root .tools/bin) come before the PATH, as in tests/setup.ts. */
const tools = fileURLToPath(new URL("../../../.tools/bin", import.meta.url));
if (existsSync(tools)) process.env.PATH = `${tools}${path.delimiter}${process.env.PATH ?? ""}`;

const { values } = parseArgs({
  options: {
    sizes: { type: "string", default: "100,1000,5000" },
    runs: { type: "string", default: "3" },
    path: { type: "string" },
    budget: { type: "string" },
    out: { type: "string" },
  },
});

const DIGEST = "sha256:5e4d3c2b1a0f9e8d7c6b5a4f3e2d1c0b9a8f7e6d5c4b3a2f1e0d9c8b7a6f5e4d";

function workload(i: number): string {
  const container = (name: string, image: string) => `        - name: ${name}
          image: ${image}
          ports: [{ name: http, containerPort: 8080 }]
          securityContext:
            runAsNonRoot: true
            readOnlyRootFilesystem: true
            allowPrivilegeEscalation: false
            capabilities: { drop: [ALL] }
          resources:
            requests: { cpu: 100m, memory: 128Mi }
            limits: { cpu: 500m, memory: 256Mi }
          readinessProbe: { httpGet: { path: /ready, port: http } }
          livenessProbe: { httpGet: { path: /healthz, port: http }, initialDelaySeconds: 5 }`;
  return `apiVersion: apps/v1
kind: Deployment
metadata:
  name: app-${i}
  namespace: bench
  annotations:
    policy.deploy-lint/ignore: rule=image-digest, container=sidecar, until=2099-01-01, reason=benchmark
spec:
  replicas: 2
  selector: { matchLabels: { app: app-${i} } }
  template:
    metadata: { labels: { app: app-${i} } }
    spec:
      containers:
${container("app", `ghcr.io/acme/app-${i}:1.0.0@${DIGEST}`)}
${container("sidecar", "ghcr.io/acme/sidecar:2.0.0")}
---
apiVersion: v1
kind: Service
metadata: { name: app-${i}, namespace: bench }
spec:
  selector: { app: app-${i} }
  ports: [{ name: http, port: 80, targetPort: http }]
`;
}

interface Case {
  name: string;
  files: string[];
  workloads: number;
}

const work = mkdtempSync(path.join(tmpdir(), "deploy-lint-bench-"));
const settings = path.join(work, "settings.json");
// maxExceptionDays 0: the benchmark's exceptions run to 2099.
writeFileSync(settings, JSON.stringify({ lib: { deploylint_settings: { maxExceptionDays: 0 } } }));

const cases: Case[] = [];
if (values.path) {
  const target = path.resolve(values.path);
  const files = statSync(target).isDirectory()
    ? readdirSync(target)
        .filter((f) => /\.ya?ml$/.test(f))
        .map((f) => path.join(target, f))
    : [target];
  cases.push({ name: values.path, files, workloads: Number.NaN });
} else {
  for (const size of values.sizes.split(",").map(Number)) {
    const file = path.join(work, `bench-${size}.yaml`);
    writeFileSync(file, Array.from({ length: size }, (_, i) => workload(i)).join("---\n"));
    cases.push({ name: `generated ${size} workloads`, files: [file], workloads: size });
  }
}

const conftest = (files: string[]): number => {
  const start = process.hrtime.bigint();
  try {
    execFileSync(
      "conftest",
      [
        "test",
        "--no-color",
        "-o",
        "json",
        "--namespace",
        "deploylint",
        "-p",
        policiesDir,
        "--data",
        settings,
        ...files,
      ],
      { stdio: ["ignore", "pipe", "pipe"], maxBuffer: 1024 * 1024 * 1024 },
    );
  } catch (error) {
    // Exit 1 means findings (expected for --path); anything else is a failure.
    if ((error as { status?: number }).status !== 1) throw error;
  }
  return Number(process.hrtime.bigint() - start) / 1e6;
};

const median = (xs: number[]): number => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]!;
const runs = Number(values.runs);
const rows: string[] = [];
let worst = 0;
for (const c of cases) {
  conftest(c.files);
  const times = Array.from({ length: runs }, () => conftest(c.files));
  const ms = median(times);
  const per100 = (ms / c.workloads) * 100;
  if (Number.isFinite(per100)) worst = Math.max(worst, per100);
  rows.push(
    `| ${c.name} | ${Number.isFinite(c.workloads) ? c.workloads : "-"} | ${ms.toFixed(0)} | ${Number.isFinite(per100) ? per100.toFixed(1) : "-"} |`,
  );
}

const report = [
  `# deploy-lint policy benchmark (${new Date().toISOString().slice(0, 10)})`,
  "",
  `Node ${process.version}, ${execFileSync("conftest", ["--version"], { encoding: "utf8" }).split("\n").join(", ").replace(/, $/, "")}, ${runs} timed run(s) per case after one warm-up, medians.`,
  "",
  "| Case | Workloads | Conftest (ms) | ms / 100 workloads |",
  "| --- | ---: | ---: | ---: |",
  ...rows,
  "",
].join("\n");
console.log(report);
if (values.out) {
  mkdirSync(values.out, { recursive: true });
  writeFileSync(path.join(values.out, "report.md"), report);
}
if (values.budget && worst > Number(values.budget)) {
  console.error(
    `✗ ${worst.toFixed(1)} ms per 100 workloads is over the ${values.budget} ms budget.`,
  );
  process.exit(1);
}
