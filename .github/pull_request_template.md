## What and why

<!-- What does this PR change, and why? Link the issue if there is one. -->

## Checklist

- [ ] `npm run check` passes locally (with the engines from `npm run tools`)
- [ ] Changeset added (`npm run changeset`, or `npx changeset add --empty` if nothing ships)
- [ ] Or nothing users would notice ships: `no-changelog` label (CI requires one of these when a package's published files change)
- [ ] New or changed rule: `opa test` cases (passing and failing, 100% coverage), doc page, both README rules tables
- [ ] New or changed rule: a violation file in `examples/storefront-violations/`, and the storefront still passes
- [ ] Changed Rego: `npm run gatekeeper -w deploy-lint` re-run and `admission/gatekeeper/` committed
- [ ] New or changed rule: `npm run bench` re-run and compared with `packages/deploy-lint/bench/BASELINE.md`
- [ ] Defaults stay settings (`default_settings` in core.rego and `SETTINGS` in src/rules.ts)
- [ ] Engine bumped: version and SHA-256 changed together in `src/install.ts`
