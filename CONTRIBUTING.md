# Contributing

Thanks for helping. By taking part you agree to follow the [Code of Conduct](CODE_OF_CONDUCT.md).

## Setup

Node.js 22.18+ and npm 10+, and the engines.

```sh
npm install
npm run tools   # hadolint, conftest, kube-linter, kustomize, helm, opa, gator into .tools/bin (linux-x64)
npm run check   # build, package size, format, lint (zero warnings), typecheck, Rego tests, tests + coverage
```

On macOS, `npm run tools` stops with a hint: install the same versions (`npx deploy-lint tools list`) with
Homebrew, and `gator` from the Gatekeeper releases. The repo's scripts and tests find tools in `.tools/bin` first,
then on `PATH` (`scripts/tool.mjs`).

## Nx

The repo is an [Nx](https://nx.dev) workspace. Each package is an Nx project with a `project.json`, and the root
`project.json` (project `workspace`) holds the repo-wide checks:

| Target         | `workspace`             | `deploy-lint`                                                  |
| -------------- | ----------------------- | -------------------------------------------------------------- |
| `format-check` | Prettier, whole repo    |                                                                |
| `lint`         | ESLint on `scripts/`    | ESLint (zero warnings), `opa check --strict`, `opa fmt --fail` |
| `typecheck`    |                         | `tsc`                                                          |
| `build`        |                         | `tsc` to `dist/`                                               |
| `test`         |                         | `opa test` (100% coverage), Vitest + coverage, examples, gator |
| `package`      |                         | npm pack size budget                                           |
| `bench`        |                         | policy benchmark                                               |
| `changelogs`   | `check-changelogs.mjs`  |                                                                |
| `marketplace`  | `check-marketplace.mjs` |                                                                |

```sh
npx nx run deploy-lint:test                      # one target of one package
npx nx run-many -t lint test -p deploy-lint      # several targets
npm run affected                                 # every check a change (vs main) reaches
npx nx affected -t test --base=HEAD~1            # against another base
npx nx run deploy-lint:bench --budget 1000       # extra arguments go to the command
npx nx graph                                     # the project graph in a browser
```

`nx affected` works per task: each target lists its `inputs` in `project.json` (its own sources, plus the
examples and doc pages its tests read, and the engine versions on `PATH`). A change to `nx.json` or
`.github/workflows/ci.yml` runs everything. Results are cached in `.nx/` (not committed). A new target that reads
files outside its package must list them in its `inputs`, or `nx affected` will skip it when only those files
change.

## Adding a rule

```sh
npm run new-rule <kebab-case-name>
```

This creates the Rego rule (`policies/lib/deploylint/rules/<name>.rego`), its `opa test` suite and its doc page,
and registers the id in `core.rego` and `src/rules.ts`. Then:

- **Write the rule** against `data.lib.deploylint.core` only (`core.containers`, `core.pod_spec`,
  `core.settings`, `core.finding`), never `input`, so it runs the same in Conftest and Gatekeeper. Produce
  `findings`; exceptions are applied for you.
- **Settings.** A default the rule uses goes in `default_settings` (core.rego) and `SETTINGS` (src/rules.ts);
  list it in the rule's `settings` so the Gatekeeper template accepts it as a parameter. Add it to the settings
  table in `packages/deploy-lint/README.md`.
- **Tests.** Valid and invalid cases in `tests/policies/<name>_test.rego`, with the builders in
  `tests/policies/fixtures.rego`. `opa test` must keep 100% coverage.
- **Docs.** Fill in the doc page, and add the rule to the rules tables of `packages/deploy-lint/README.md` and
  the root `README.md` (`tests/rules.test.ts` checks both).
- **Examples.** Add a file that breaks only this rule to `examples/storefront-violations/k8s/` (or `docker/`),
  starting with `# expect: <rule>`, and keep `examples/storefront/` passing. `tests/examples.test.ts` fails until
  every rule has one, and `tests/gatekeeper.test.ts` checks Gatekeeper reports the same.
- **Gatekeeper.** `npm run gatekeeper -w deploy-lint` regenerates `admission/gatekeeper/`; commit the result.
- **Benchmark.** Run `npm run bench` and compare with `packages/deploy-lint/bench/BASELINE.md`.

## Pull requests

1. Branch from `main`.
2. Add a changeset describing the user-facing change: `npm run changeset`
   (pick the package and `patch`, `minor` or `major`). For changes that need no release,
   use `npx changeset add --empty`.
3. Open a PR. CI (`.github/workflows/ci.yml`) must pass. Its `Workspace` job checks formatting, the changelogs,
   the plugin marketplace and that a changeset is present, then asks `nx affected` which packages the change
   reaches; only their jobs run, and only the affected tasks within them ([Nx](#nx)). deploy-lint's checks run
   on Node 22 and 24 with the pinned engines, and the policy benchmark fails above 1,000 ms per 100 workloads.
   Run `npm run bench` locally when you add or change a rule. The Security workflow
   (`.github/workflows/security.yml`, see [SECURITY.md](SECURITY.md)) runs on every PR too.
4. Review: [@davidpeled](https://github.com/davidpeled) is the code owner for the whole repo
   (`.github/CODEOWNERS`) and is requested for review automatically. The `main` ruleset requires
   that approval (1 approval, from a code owner, after the last push) and every required check.

## Versioning

Every package follows [Semantic Versioning](https://semver.org/) and is versioned on its own. deploy-lint
started at **0.1.0** and stays **pre-1.0** while the rules and settings settle:

| Change                                                                 | Before 1.0 | From 1.0 |
| ---------------------------------------------------------------------- | ---------- | -------- |
| A rule reports more or different code, a setting is renamed or removed | minor      | major    |
| A new rule, a new setting, a new kube-linter check or engine version   | minor      | minor    |
| A bug fix, a false positive removed, a doc fix                         | patch      | patch    |

A breaking change before 1.0 starts its changelog line with **Breaking:** and says how to migrate. Rule names are
stable: a removed rule's name is never reused for something else.

### Changelogs

Each package has a `CHANGELOG.md` in the same shape: `# <package name>`, then one `## x.y.z` per release,
newest first, each with `### Major Changes`, `### Minor Changes` or `### Patch Changes` and one bullet per
change. `npm run check:changelogs` (part of `npm run check`) fails when a changelog is out of shape or its
newest version is not the package's version.

Do not edit deploy-lint's changelog by hand. Add a changeset (`npm run changeset`); the version PR writes
the entry.

A PR that changes what a package publishes needs that changeset; CI's `Check changelog entries` step
(`scripts/check-changelog-entries.mjs`) fails without it. What a package publishes is the `published` input in
its `project.json`: its sources, `package.json`, README, LICENSE and NOTICE. Tests, docs, examples, benchmarks and
lock files never need one. For a change that ships but changes nothing for users (a README typo, a refactor), add
the `no-changelog` label to the PR instead. The release bot's version PR and Dependabot's PRs are exempt.

## Release process

Releases are automated with [Changesets](https://github.com/changesets/changesets) and the
`Release` workflow (`.github/workflows/release.yml`):

1. PRs with changesets merge to `main`.
2. The workflow opens (or updates) a **"chore: version packages"** PR that bumps versions and
   writes `CHANGELOG.md` entries.
3. Merging that PR runs the workflow again, which publishes the new versions to npm with
   provenance and pushes git tags.

The first release is different: 0.1.0 is already the version in `package.json` and has its changelog entry, and
it is not on npm yet, so the first push to `main` after the setup below publishes it.

### One-time setup (maintainers)

1. **Create the repo** at `github.com/davidpeled/deployment-linters` and push `main`
   (npm provenance checks that `repository.url` in `packages/deploy-lint/package.json` matches).
2. **Workflow permissions**: Settings > Actions > General > Workflow permissions >
   "Read and write permissions" and "Allow GitHub Actions to create and approve pull requests".
3. **Protect `main`** (Settings > Rules > Rulesets, target `main`):
   - Require a pull request before merging with 1 approval, "Require review from Code Owners" and
     approval of the most recent push; dismiss stale approvals, require conversation resolution.
   - Bypass list: the Admin role, "For pull requests only". GitHub does not let authors approve
     their own PRs, so this lets the single maintainer merge their own PRs; direct pushes to `main`
     stay blocked for everyone.
   - Require status checks to pass, with branches up to date: `PR checks` (CI; it fails when
     any CI job fails), `npm audit`, `Dependency review`, `CodeQL (javascript-typescript)`, `CodeQL (actions)`.
   - Block force pushes and deletions. Optionally require linear history.

   Or apply it with the GitHub CLI: `gh api -X POST repos/davidpeled/deployment-linters/rulesets --input .github/rulesets/main.json`.

4. **First npm publish** (the package does not exist on npm yet, and trusted publishing can only
   be configured for an existing package):
   - Create a granular npm access token with read and write access to packages and "bypass 2FA"
     enabled, and save it as the `NPM_TOKEN` secret of the `npm` environment
     (Settings > Environments > npm, created on the first Release run, or create it yourself).
   - Push to `main` (or re-run the Release workflow). It publishes `deploy-lint@0.1.0` with
     provenance.
5. **Switch to trusted publishing** (no long-lived token): on npmjs.com, open the package >
   Settings > Trusted publishing > GitHub Actions, with owner `davidpeled`, repository
   `deployment-linters`, workflow `release.yml`, environment `npm`. Then delete the
   `NPM_TOKEN` secret and revoke the token. Optionally set "Require two-factor authentication and
   disallow tokens" in the package's publishing access.
6. **Optional, recommended**: add a `RELEASE_PR_TOKEN` secret (fine-grained PAT or GitHub App
   token with contents and pull-requests write on this repo). PRs opened with the default
   `GITHUB_TOKEN` do not trigger workflows, so without it the version PR has no CI runs and the
   required checks never report; you would have to push an empty commit to that branch yourself.

### Manual release (fallback)

```sh
npm run version-packages   # apply changesets, bump versions, write changelogs
git commit -am "chore: version packages"
npm login
npm run release            # build and publish, then `git push --follow-tags`
```
