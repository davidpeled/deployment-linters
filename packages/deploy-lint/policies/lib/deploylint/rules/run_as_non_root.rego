# METADATA
# title: run-as-non-root
# description: >-
#   Every container runs as non-root: runAsNonRoot is true on the container or the pod, and runAsUser is
#   not 0.
package lib.deploylint.rules.run_as_non_root

import data.lib.deploylint.core

findings contains core.finding("run-as-non-root", entry, "does not set runAsNonRoot: true (on the container or the pod securityContext).") if {
	some entry in core.containers
	not non_root(entry.container)
}

findings contains core.finding("run-as-non-root", entry, "sets runAsUser: 0 (root).") if {
	some entry in core.containers
	core.effective(entry.container, "runAsUser") == 0
}

# A helper, not `not core.effective(...) == true`: OPA treats a comparison with an undefined function call as
# undefined, so the negation would never fire.
non_root(c) if core.effective(c, "runAsNonRoot") == true
