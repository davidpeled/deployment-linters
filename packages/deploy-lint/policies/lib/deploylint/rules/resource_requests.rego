# METADATA
# title: resource-requests
# description: Every container sets resource requests (default cpu and memory, setting requiredRequests).
package lib.deploylint.rules.resource_requests

import data.lib.deploylint.core

findings contains core.finding("resource-requests", entry, sprintf("does not set resources.requests.%s.", [name])) if {
	some entry in core.containers
	entry.type != "ephemeralContainers"
	some name in core.settings.requiredRequests
	not has(entry.container, name)
}

has(c, name) if not is_null(object.get(c, ["resources", "requests", name], null))
