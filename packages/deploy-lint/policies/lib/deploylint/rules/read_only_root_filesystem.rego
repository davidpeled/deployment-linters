# METADATA
# title: read-only-root-filesystem
# description: Every container sets securityContext.readOnlyRootFilesystem to true.
package lib.deploylint.rules.read_only_root_filesystem

import data.lib.deploylint.core

findings contains core.finding("read-only-root-filesystem", entry, "does not set securityContext.readOnlyRootFilesystem: true. Mount an emptyDir where it needs to write.") if {
	some entry in core.containers
	entry.type != "ephemeralContainers"
	not entry.container.securityContext.readOnlyRootFilesystem == true
}
