# Admission: the same Rego in the cluster

CI only checks what goes through CI. A `kubectl apply` from a laptop, a hotfix in a Helm values file applied by
hand, or an operator that creates workloads all skip it. deploy-lint therefore ships the same Rego that Conftest
runs in CI as [OPA Gatekeeper](https://open-policy-agent.github.io/gatekeeper/) ConstraintTemplates: shift left
(CI fails the PR) and shift right (the cluster rejects what slipped past), with one set of rules and one
exception format.

## Install

Requires Gatekeeper 3.17 or later (Rego v1 in ConstraintTemplates); tested with gator 3.24.

```sh
# The generated files, with deploy-lint's defaults:
kubectl apply -k "https://github.com/davidpeled/deployment-linters//packages/deploy-lint/admission/gatekeeper/templates?ref=deploy-lint@0.1.0"
kubectl wait --for=condition=established crd -l gatekeeper.sh/constraint=yes --timeout=60s
kubectl apply -k "https://github.com/davidpeled/deployment-linters//packages/deploy-lint/admission/gatekeeper/constraints?ref=deploy-lint@0.1.0"

# Or generate them with your deploy-lint.yaml settings (exception annotation, limits ...) and commit them
# to your GitOps repository:
npx deploy-lint gatekeeper --out gatekeeper/ --enforcement-action dryrun
```

There is one ConstraintTemplate per Kubernetes rule (`DeployLintImageDigest`, `DeployLintRunAsNonRoot` ...)
plus `DeployLintExceptions` for invalid and expired exceptions, so you can roll them out one at a time.

## Rolling out

1. Apply everything with `--enforcement-action dryrun`. Gatekeeper's audit lists what already violates each
   constraint (`kubectl get deploylintimagedigest deploy-lint-image-digest -o yaml`, `status.violations`).
2. Fix or add exceptions to what audit found, using the same annotation as in CI.
3. Switch constraints to `deny` one by one (or `warn` first, which shows a warning to whoever applies).

## What is matched

Pods, ReplicationControllers, Deployments, StatefulSets, DaemonSets, ReplicaSets, Jobs and CronJobs, outside
`kube-system` and `gatekeeper-system`. Objects with `ownerReferences` (pods of a Deployment, ReplicaSets, Jobs of
a CronJob) are skipped: their owner was checked, and an exception that expires must block the next apply, not
the pods the cluster creates for workloads that are already running.

## Why not Kyverno?

Kyverno policies are YAML (and CEL), not Rego, so the same rules would have to be written and kept in sync a
second time, and the two could disagree on what an exception is. Gatekeeper runs the Rego that CI runs, and
`tests/gatekeeper.test.ts` proves it: `gator verify` must report, for every example manifest, exactly the
Kubernetes rules Conftest reports. If your cluster runs Kyverno, run Gatekeeper's rules in `dryrun` next to it,
or keep enforcement in CI only.
