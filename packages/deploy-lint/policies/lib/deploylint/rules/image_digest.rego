# METADATA
# title: image-digest
# description: Every container image is pinned by digest (image@sha256:...), not only by tag.
package lib.deploylint.rules.image_digest

import data.lib.deploylint.core

findings contains core.finding("image-digest", entry, sprintf("uses %q, which is not pinned by digest. Use %s@sha256:<digest>.", [image, image])) if {
	some entry in core.containers
	image := object.get(entry.container, "image", "")
	not pinned(image)
}

pinned(image) if regex.match(`@sha256:[a-f0-9]{64}$`, image)
