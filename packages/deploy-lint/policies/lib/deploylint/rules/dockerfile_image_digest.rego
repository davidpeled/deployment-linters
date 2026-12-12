# METADATA
# title: dockerfile-image-digest
# description: >-
#   Every FROM pins its base image by digest. Earlier build stages and scratch are exempt; a FROM that uses
#   a build argument is checked against the argument's default.
package lib.deploylint.rules.dockerfile_image_digest

import data.lib.deploylint.core

findings contains core.resource_finding("dockerfile-image-digest", sprintf("stage %d uses %q, which is not pinned by digest. Use %s@sha256:<digest>.", [instruction.Stage, image, base_of(image)])) if {
	core.is_dockerfile
	some i, instruction in input
	instruction.Cmd == "from"
	raw := instruction.Value[0]
	image := resolve(raw, i)
	not exempt(image, i)
	not regex.match(`@sha256:[a-f0-9]{64}$`, image)
}

# Stage names declared before instruction i (FROM x AS name).
stage_names(i) := {lower(instruction.Value[2]) |
	some j, instruction in input
	j < i
	instruction.Cmd == "from"
	count(instruction.Value) >= 3
	lower(instruction.Value[1]) == "as"
}

exempt(image, _) if lower(image) == "scratch"

exempt(image, i) if lower(image) in stage_names(i)

# ${NAME} or $NAME replaced by the default of an ARG declared before the FROM.
resolve(raw, i) := value if {
	not contains(raw, "$")
	value := raw
} else := value if {
	name := trim_suffix(trim_prefix(trim_prefix(raw, "$"), "{"), "}")
	defaults := {d.name: d.value |
		some j, instruction in input
		j < i
		instruction.Cmd == "arg"
		some arg in instruction.Value
		contains(arg, "=")
		parts := split(arg, "=")
		d := {"name": parts[0], "value": trim(concat("=", array.slice(parts, 1, count(parts))), "\"'")}
	}
	value := defaults[name]
} else := raw

base_of(image) := split(image, "@")[0]
