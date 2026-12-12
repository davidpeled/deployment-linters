package deploylint_test.dockerfile

import data.deploylint
import data.deploylint_test.fixtures

instr(cmd, value, stage) := {"Cmd": cmd, "Flags": [], "JSON": false, "Stage": stage, "SubCmd": "", "Value": value}

pinned := sprintf("node:22@%s", [fixtures.digest])

test_good_dockerfile_passes if {
	df := [
		instr("from", [pinned, "AS", "build"], 0),
		instr("run", ["npm ci"], 0),
		instr("from", [sprintf("gcr.io/distroless/nodejs22@%s", [fixtures.digest])], 1),
		instr("copy", ["--from=build", "/app", "/app"], 1),
		instr("user", ["65532:65532"], 1),
	]
	count(deploylint.deny) == 0 with input as df
}

test_unpinned_from_fails if {
	df := [instr("from", ["node:22"], 0), instr("user", ["node"], 0)]
	{d.msg | some d in deploylint.deny} == {`dockerfile-image-digest: Dockerfile stage 0 uses "node:22", which is not pinned by digest. Use node:22@sha256:<digest>.`} with input as df
}

test_stage_references_and_scratch_are_exempt if {
	df := [
		instr("from", [pinned, "AS", "Build"], 0),
		instr("from", ["build"], 1),
		instr("from", ["scratch"], 2),
		instr("user", ["1000"], 2),
	]
	count(deploylint.deny) == 0 with input as df
}

test_build_argument_default_is_checked if {
	ok := [instr("arg", [sprintf("BASE=%s", [pinned])], 0), instr("from", ["${BASE}"], 0), instr("user", ["1000"], 0)]
	count(deploylint.deny) == 0 with input as ok
	bad := [instr("arg", ["BASE=\"node:22\""], 0), instr("from", ["$BASE"], 0), instr("user", ["1000"], 0)]
	{d.rule | some d in deploylint.deny} == {"dockerfile-image-digest"} with input as bad
	unknown := [instr("from", ["${BASE}"], 0), instr("user", ["1000"], 0)]
	{d.rule | some d in deploylint.deny} == {"dockerfile-image-digest"} with input as unknown
}

test_missing_user_fails if {
	df := [instr("from", [pinned, "AS", "build"], 0), instr("user", ["node"], 0), instr("from", [pinned], 1)]
	{d.rule | some d in deploylint.deny} == {"dockerfile-non-root-user"} with input as df
}

test_root_user_fails if {
	every user in ["root", "0", "0:0", "ROOT:staff"] {
		df := [instr("from", [pinned], 0), instr("user", ["1000"], 0), instr("user", [user], 0)]
		{d.rule | some d in deploylint.deny} == {"dockerfile-non-root-user"} with input as df
	}
}

test_comment_exception_covers_and_expires if {
	df := [
		instr("comment", ["policy.deploy-lint/ignore: rule=dockerfile-image-digest, until=2027-01-01, reason=Base image has no digest yet"], 0),
		instr("from", ["node:22"], 0),
		instr("user", ["node"], 0),
	]
	count(deploylint.deny) == 0 with input as df with time.now_ns as fixtures.now
	later := time.parse_ns("2006-01-02", "2027-01-02")
	{d.rule | some d in deploylint.deny} == {"dockerfile-image-digest", "exception-expired"} with input as df with time.now_ns as later
}

test_other_comments_are_ignored if {
	df := [instr("comment", ["just a note"], 0), instr("from", [pinned], 0), instr("user", ["node"], 0)]
	count(deploylint.deny) == 0 with input as df
}

test_invalid_comment_exception_fails if {
	df := [instr("comment", ["policy.deploy-lint/ignore: rule=DL3008"], 0), instr("from", [pinned], 0), instr("user", ["node"], 0)]
	{d.msg | some d in deploylint.deny} == {`exception-invalid: Dockerfile has an invalid comment policy.deploy-lint/ignore "rule=DL3008": missing reason= (it comes last); missing until=<YYYY-MM-DD>`} with input as df
}
