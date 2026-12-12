# METADATA
# title: dockerfile-non-root-user
# description: The final stage sets a USER that is not root (name root, UID 0 or GID-only 0:...).
package lib.deploylint.rules.dockerfile_non_root_user

import data.lib.deploylint.core

last_stage := max({instruction.Stage | some instruction in input; instruction.Cmd == "from"})

final_users := [instruction.Value[0] |
	some instruction in input
	instruction.Cmd == "user"
	instruction.Stage == last_stage
]

findings contains core.resource_finding("dockerfile-non-root-user", "has no USER in its final stage, so the image runs as root. Add USER <uid>.") if {
	core.is_dockerfile
	count(final_users) == 0
}

findings contains core.resource_finding("dockerfile-non-root-user", sprintf("ends with USER %s, which is root. Use a non-root UID.", [user])) if {
	core.is_dockerfile
	count(final_users) > 0
	user := final_users[count(final_users) - 1]
	lower(split(user, ":")[0]) in {"root", "0"}
}
