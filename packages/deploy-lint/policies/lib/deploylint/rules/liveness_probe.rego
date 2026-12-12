# METADATA
# title: liveness-probe
# description: Every container of a long-running workload has a livenessProbe.
package lib.deploylint.rules.liveness_probe

import data.lib.deploylint.core

findings contains core.finding("liveness-probe", entry, "has no livenessProbe, so a hung process is never restarted.") if {
	core.long_running
	some entry in core.containers
	entry.type == "containers"
	not entry.container.livenessProbe
}
