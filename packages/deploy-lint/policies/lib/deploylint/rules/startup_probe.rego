# METADATA
# title: startup-probe
# description: >-
#   Slow-starting containers have a startupProbe. A container counts as slow when its liveness or readiness
#   probe waits slowStartSeconds (default 30) or more (initialDelaySeconds), or when the workload or its pod
#   template has the slow-start annotation (default policy.deploy-lint/slow-start: "true").
package lib.deploylint.rules.startup_probe

import data.lib.deploylint.core

findings contains core.finding("startup-probe", entry, sprintf("%s but has no startupProbe. Add one, and drop the long initialDelaySeconds.", [s.why])) if {
	core.long_running
	some entry in core.containers
	entry.type == "containers"
	not entry.container.startupProbe
	some s in slow
	s.name == entry.container.name
}

slow contains {"name": c.name, "why": sprintf("waits %ds before its %s", [delay, probe])} if {
	some c in core.app_containers
	some probe in ["livenessProbe", "readinessProbe"]
	delay := object.get(c, [probe, "initialDelaySeconds"], 0)
	delay >= core.settings.slowStartSeconds
}

slow contains {"name": c.name, "why": sprintf("is marked %s", [key])} if {
	key := core.settings.slowStartAnnotation
	some meta in [object.get(core.resource, "metadata", {}), core.pod_metadata]
	object.get(object.get(meta, "annotations", {}), key, "") == "true"
	some c in core.app_containers
}
