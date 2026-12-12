---
name: setup-deploy-lint-admission
description: Enforce deploy-lint's Rego policies at admission with OPA Gatekeeper. Generate one ConstraintTemplate per rule plus the exceptions template from the same Rego that CI runs, with the repository's deploy-lint.yaml settings as constraint parameters, commit them where the cluster's manifests live, and roll them out from dryrun to deny. Use when the user wants Kubernetes to reject workloads without image digests, non-root, read-only filesystems, resource limits or probes, or wants CI and cluster policies to match.
argument-hint: "[dryrun|warn|deny]"
---

# Enforce deploy-lint at admission (Gatekeeper)

`deploy-lint gatekeeper` turns the Rego that `deploy-lint check` runs in CI into
[OPA Gatekeeper](https://open-policy-agent.github.io/gatekeeper/) ConstraintTemplates (one per Kubernetes rule,
plus `DeployLintExceptions`) and Constraints, so a manifest that skipped CI is rejected by the cluster with the
same rules and the same expiring exceptions. Docs:
https://github.com/davidpeled/deployment-linters/blob/main/docs/deploy-lint/admission.md

## 1. Choose the enforcement action

If the user named one (`dryrun`, `warn` or `deny`), use it. Otherwise recommend starting with **dryrun**:

| Action   | What happens                                                       | When                                      |
| -------- | ------------------------------------------------------------------ | ----------------------------------------- |
| `dryrun` | Nothing is rejected; Gatekeeper's audit lists existing violations. | First rollout (recommended)               |
| `warn`   | Applies succeed with a warning shown to whoever applied.           | Telling teams before enforcing            |
| `deny`   | Violating creates and updates are rejected.                        | Once audit shows no unexpected violations |

## 2. Check the cluster

- Gatekeeper 3.17 or later must be installed (`kubectl get deploy -n gatekeeper-system`); the templates use
  Gatekeeper's Rego v1 code engine. If it is missing, point the user to the Gatekeeper install docs; do not
  install cluster-wide components without their go-ahead.
- Find where the cluster's manifests live (a GitOps repo with Argo CD or Flux, a Helm chart of platform
  components, or plain `kubectl apply`). Generated files go there, not straight into the cluster, when GitOps
  is used.

## 3. Generate

From the repository with `deploy-lint.yaml` (its `settings` become the constraints' parameters, so CI and the
cluster agree on the exception annotation, limits and other settings):

```sh
npx deploy-lint gatekeeper --out <gitops-path>/gatekeeper/deploy-lint --enforcement-action dryrun
```

Without a deploy-lint.yaml, the defaults are used; the same defaults are published at
`packages/deploy-lint/admission/gatekeeper/` in the deploy-lint repository.

Constraints match Pods, ReplicationControllers, Deployments, StatefulSets, DaemonSets, ReplicaSets, Jobs and
CronJobs outside `kube-system` and `gatekeeper-system`. Objects that a controller owns are skipped (their owner
was checked). To exclude more namespaces, edit `spec.match.excludedNamespaces` in the generated constraints, and
tell the user the edit must be redone after regenerating (or keep it in a kustomize patch).

## 4. Apply in order

ConstraintTemplates create the constraint CRDs, so they go first:

```sh
kubectl apply -k <dir>/templates
kubectl wait --for=condition=established crd -l gatekeeper.sh/constraint=yes --timeout=60s
kubectl apply -k <dir>/constraints
```

With Argo CD, put templates in an earlier sync wave (`argocd.argoproj.io/sync-wave: "-1"`) than constraints.

## 5. Review audit, then enforce

After Gatekeeper's audit interval (60 s by default), list violations per rule:

```sh
kubectl get constraints -o custom-columns=KIND:.kind,NAME:.metadata.name,VIOLATIONS:.status.totalViolations
kubectl get deploylintimagedigest deploy-lint-image-digest -o jsonpath='{.status.violations}'
```

Go through them with the user: fix the workloads, or add exceptions with a date and a reason
(`policy.deploy-lint/ignore: rule=<rule>, until=<YYYY-MM-DD>, reason=<why>`). Then regenerate with
`--enforcement-action deny` (or switch one constraint at a time) only when the user agrees.

## 6. Report back

Tell the user where the files are, the enforcement action of each constraint, the audit results and the
exceptions added, and remind them to regenerate after upgrading deploy-lint or changing `deploy-lint.yaml`
settings.
