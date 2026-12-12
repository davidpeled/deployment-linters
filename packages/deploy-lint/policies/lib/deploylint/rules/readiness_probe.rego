# METADATA
# title: readiness-probe
# description: Every container of a long-running workload has a readinessProbe.
package lib.deploylint.rules.readiness_probe

import data.lib.deploylint.core

findings contains core.finding("readiness-probe", entry, "has no readinessProbe, so it receives traffic before it is ready.") if {
	core.long_running
	some entry in core.containers
	entry.type == "containers"
	not entry.container.readinessProbe
}
