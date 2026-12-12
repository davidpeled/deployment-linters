# METADATA
# title: resource-limits
# description: Every container sets resource limits (default cpu and memory, setting requiredLimits).
package lib.deploylint.rules.resource_limits

import data.lib.deploylint.core

findings contains core.finding("resource-limits", entry, sprintf("does not set resources.limits.%s.", [name])) if {
	some entry in core.containers
	entry.type != "ephemeralContainers"
	some name in core.settings.requiredLimits
	not has(entry.container, name)
}

has(c, name) if not is_null(object.get(c, ["resources", "limits", name], null))
