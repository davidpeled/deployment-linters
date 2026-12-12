# Security policy

## Reporting a vulnerability

Please report vulnerabilities privately through GitHub's
[private vulnerability reporting](https://docs.github.com/code-security/security-advisories/guidance-on-reporting-and-writing-information-about-vulnerabilities/privately-reporting-a-security-vulnerability)
on this repository, not in a public issue. That includes a way to get a manifest past a rule (a policy bypass),
since the rules also run as admission control.

## Supported versions

Only the latest published version of each package receives security fixes.

## Security scanning

`.github/workflows/security.yml` runs on every pull request, on `main` and weekly:

| Scan                                                  | Fails when                                                                                 |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `npm audit --omit=dev`                                | A runtime dependency has a moderate or worse advisory                                      |
| `npm audit`                                           | Any dependency has a high or critical advisory                                             |
| `npm audit signatures`                                | A package's registry signature or provenance does not verify                               |
| License check (`npm run check:licenses`)              | A runtime dependency is not permissive, or any dependency is strong copyleft or unlicensed |
| Dependency review (pull requests)                     | A PR adds a dependency or action with a high or critical advisory                          |
| CodeQL (`javascript-typescript`, `actions`, extended) | Code or workflow findings, shown under Security > Code scanning                            |
| OSV-Scanner                                           | A package in `package-lock.json` has an advisory in the OSV database                       |

Dependabot opens weekly update PRs for npm packages and GitHub Actions (`.github/dependabot.yml`).

## How deploy-lint handles what it runs

- **One runtime dependency**, `yaml` (ISC, no dependencies of its own).
- **The engines run as separate processes, without a shell** (`execFile`): hadolint, conftest, kube-linter,
  helm, kustomize/kubectl. Arguments come from `deploy-lint.yaml`, never from the files being linted.
- **Rendering runs your charts.** `helm template` evaluates the chart's templates and `kustomize build
--enable-helm` can pull charts; only lint charts you would install. deploy-lint never talks to a cluster
  (`helm template` without `--validate`).
- **Pinned engine downloads.** `deploy-lint tools install` downloads fixed versions over HTTPS and refuses a
  file whose SHA-256 differs from the hash pinned in `src/install.ts` (Helm: the checksum published next to it on
  get.helm.sh). Bumping an engine is a PR that changes the version and the hash together.
- **Admission rules fail closed per rule.** A Gatekeeper constraint in `deny` mode rejects violations; Gatekeeper's
  own `failurePolicy` decides what happens when its webhook is down.

Run the local checks with `npm run audit` and `npm run check:licenses`.
