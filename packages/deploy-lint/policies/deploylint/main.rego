# METADATA
# title: deploy-lint (Conftest entrypoint)
# description: >-
#   Run with `conftest test --namespace deploylint -p <policies> <rendered.yaml|Dockerfile>`. Reports every
#   finding of every rule that no active exception covers, every invalid or expired exception, and warns
#   about exceptions that expire within expiryWarningDays. Gatekeeper uses the same rules through the
#   generated ConstraintTemplates (one per rule), not this file.
package deploylint

import data.lib.deploylint.core
import data.lib.deploylint.exceptions

disabled := {r | some r in core.settings.disabledRules}

deny contains {"msg": f.msg, "rule": f.rule} if {
	some rule in data.lib.deploylint.rules
	some f in rule.findings
	not f.rule in disabled
	not exceptions.covered(f)
}

deny contains {"msg": f.msg, "rule": f.rule} if {
	some f in exceptions.findings
}

warn contains {"msg": msg, "rule": "exception-expiring"} if {
	some msg in exceptions.expiring
}
