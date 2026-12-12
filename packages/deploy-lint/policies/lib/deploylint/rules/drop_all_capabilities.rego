# METADATA
# title: drop-all-capabilities
# description: >-
#   Every container drops ALL Linux capabilities and adds back only allowed ones (default
#   NET_BIND_SERVICE, setting allowedAddedCapabilities).
package lib.deploylint.rules.drop_all_capabilities

import data.lib.deploylint.core

findings contains core.finding("drop-all-capabilities", entry, "does not drop ALL capabilities (securityContext.capabilities.drop: [ALL]).") if {
	some entry in core.containers
	entry.type != "ephemeralContainers"
	not drops_all(entry.container)
}

findings contains core.finding("drop-all-capabilities", entry, sprintf("adds capability %s, which is not in allowedAddedCapabilities (%s).", [cap, concat(", ", allowed)])) if {
	some entry in core.containers
	some cap in object.get(object.get(object.get(entry.container, "securityContext", {}), "capabilities", {}), "add", [])
	allowed := core.settings.allowedAddedCapabilities
	not upper(trim_prefix(upper(cap), "CAP_")) in {upper(a) | some a in allowed}
}

drops_all(c) if {
	some cap in c.securityContext.capabilities.drop
	upper(cap) == "ALL"
}
