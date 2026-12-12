/**
 * Scaffold a new Kubernetes rule: `npm run new-rule <rule-name>`
 *
 * Creates policies/lib/deploylint/rules/<name>.rego, tests/policies/<name>_test.rego and
 * <repo>/docs/deploy-lint/rules/<name>.md, adds the id to `k8s_rule_ids` in core.rego and to RULES in src/rules.ts.
 * Then: fill in the three files, add the rule to both README tables, add a violation file to
 * examples/storefront-violations/k8s/, and run `npm run gatekeeper` to generate its ConstraintTemplate.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const name = process.argv[2];
if (!name || !/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/.test(name)) {
  console.error("Usage: npm run new-rule <kebab-case-rule-name>");
  process.exit(1);
}

const root = fileURLToPath(new URL("..", import.meta.url));
const pkg = name.replace(/-/g, "_");

const files: Record<string, string> = {
  [`policies/lib/deploylint/rules/${pkg}.rego`]: `# METADATA
# title: ${name}
# description: "TODO - one line on what ${name} requires."
package lib.deploylint.rules.${pkg}

import data.lib.deploylint.core

findings contains core.finding("${name}", entry, "TODO: what is wrong, and how to fix it.") if {
	some entry in core.containers
	entry.type == "containers"
	not entry.container.TODO
}
`,
  [`tests/policies/${pkg}_test.rego`]: `package deploylint_test.${pkg}

import data.deploylint_test.fixtures
import data.lib.deploylint.rules.${pkg}

test_good_container_passes if {
	count(${pkg}.findings) == 0 with input as fixtures.deployment([fixtures.good_container])
}

test_TODO_fails if {
	c := object.remove(fixtures.good_container, ["TODO"])
	count(${pkg}.findings) == 1 with input as fixtures.deployment([c])
}
`,
  [`../../docs/deploy-lint/rules/${name}.md`]: `# ${name}

TODO: one-line summary.

**Kubernetes, CI and admission.** Conftest runs it on rendered manifests; the generated Gatekeeper
ConstraintTemplate enforces the same Rego in the cluster.

## Rule details

TODO: what goes wrong in production without this rule.

Examples of **incorrect** configuration:

\`\`\`yaml
# TODO
\`\`\`

Examples of **correct** configuration:

\`\`\`yaml
# TODO
\`\`\`

## Exceptions

\`\`\`yaml
metadata:
  annotations:
    policy.deploy-lint/ignore: rule=${name}, until=2027-03-01, reason=<why, and the ticket that fixes it>
\`\`\`
`,
};

for (const [file, content] of Object.entries(files)) {
  const full = `${root}${file}`;
  if (existsSync(full)) {
    console.error(`${file} already exists`);
    process.exit(1);
  }
  writeFileSync(full, content);
  console.log(`created ${file}`);
}

const core = `${root}policies/lib/deploylint/core.rego`;
writeFileSync(
  core,
  readFileSync(core, "utf8").replace(/k8s_rule_ids := \{\n/, `k8s_rule_ids := {\n\t"${name}",\n`),
);
console.log(`registered ${name} in policies/lib/deploylint/core.rego`);

const rules = `${root}src/rules.ts`;
writeFileSync(
  rules,
  readFileSync(rules, "utf8").replace(
    /(\n {2}\{\n {4}id: "dockerfile-image-digest")/,
    `\n  {\n    id: "${name}",\n    target: "kubernetes",\n    description: "TODO: one line.",\n    settings: [],\n  },$1`,
  ),
);
console.log(`registered ${name} in src/rules.ts`);
