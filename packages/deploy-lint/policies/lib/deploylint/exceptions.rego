# METADATA
# title: deploy-lint exceptions
# description: >-
#   Expiring exceptions. On Kubernetes resources, an annotation (default `policy.deploy-lint/ignore`) on the
#   resource or its pod template; in a Dockerfile, a comment with the same key. Each entry is
#   `rule=<id>[, container=<name>], until=<YYYY-MM-DD>, reason=<text>`; entries are separated by `;` or new
#   lines, and `reason` comes last so it may contain commas. An exception covers its rule through the
#   `until` day (UTC) and fails the build from the day after.
package lib.deploylint.exceptions

import data.lib.deploylint.core

key := core.settings.exceptionAnnotation

# Raw exception texts, with where they were found.
sources contains {"where": "annotation", "text": text} if {
	not core.is_dockerfile
	some meta in [object.get(core.resource, "metadata", {}), pod_template_metadata]
	text := object.get(object.get(meta, "annotations", {}), key, null)
	is_string(text)
}

sources contains {"where": "comment", "text": substring(value, count(prefix), -1)} if {
	core.is_dockerfile
	prefix := concat("", [key, ":"])
	some instruction in input
	instruction.Cmd == "comment"
	some value in instruction.Value
	startswith(value, prefix)
}

pod_template_metadata := core.pod_metadata if {
	core.is_workload
	core.resource.kind != "Pod"
} else := {}

# One parsed entry per `;` or line of each source.
entries contains entry if {
	some source in sources
	some line in split(replace(source.text, "\n", ";"), ";")
	text := trim_space(line)
	text != ""
	entry := object.union(parse(text), {"where": source.where})
}

# parse("rule=x, until=2027-03-01, reason=a, b") == {"raw": ..., "fields": {"rule": "x", ...}, "errors": set()}
parse(text) := {"raw": text, "fields": object.union(head_fields(head), reason_field(text)), "errors": head_errors(head)} if {
	head := split_reason(text)[0]
}

split_reason(text) := [substring(text, 0, i), trim_space(substring(text, i + 7, -1))] if {
	i := indexof(text, "reason=")
	i >= 0
} else := [text, null]

reason_field(text) := {"reason": r} if {
	r := split_reason(text)[1]
	is_string(r)
} else := {}

head_parts(head) := [p | some raw in split(head, ","); p := trim_space(raw); p != ""]

head_fields(head) := {k: v |
	some p in head_parts(head)
	contains(p, "=")
	kv := split(p, "=")
	k := trim_space(kv[0])
	k in allowed_keys
	v := trim_space(concat("=", array.slice(kv, 1, count(kv))))
}

allowed_keys := {"rule", "container", "until"}

head_errors(head) := {e |
	some p in head_parts(head)
	e := part_error(p)
}

part_error(p) := sprintf("%q is not key=value", [p]) if not contains(p, "=")

part_error(p) := sprintf("unknown key %q (use rule, container, until, reason)", [k]) if {
	contains(p, "=")
	k := trim_space(split(p, "=")[0])
	not k in allowed_keys
}

until_ns(entry) := time.parse_ns("2006-01-02", entry.fields.until)

# The first instant the exception no longer covers: midnight UTC after the `until` day.
ends_ns(entry) := until_ns(entry) + core.day_ns

errors(entry) := entry.errors | {e.msg | some e in field_errors; e.entry == entry}

field_errors contains {"entry": entry, "msg": "missing rule="} if {
	some entry in entries
	not entry.fields.rule
}

field_errors contains {"entry": entry, "msg": sprintf("unknown rule %q", [entry.fields.rule])} if {
	some entry in entries
	entry.fields.rule
	not entry.fields.rule in core.rule_ids
	not core.external_rule(entry.fields.rule)
}

field_errors contains {"entry": entry, "msg": sprintf("rule %q cannot be excepted", [entry.fields.rule])} if {
	some entry in entries
	entry.fields.rule in core.meta_rule_ids
}

field_errors contains {"entry": entry, "msg": "missing until=<YYYY-MM-DD>"} if {
	some entry in entries
	not entry.fields.until
}

field_errors contains {"entry": entry, "msg": sprintf("until=%s is not a YYYY-MM-DD date", [entry.fields.until])} if {
	some entry in entries
	entry.fields.until
	not until_ns(entry)
}

field_errors contains {"entry": entry, "msg": "missing reason= (it comes last)"} if {
	some entry in entries
	not entry.fields.reason
}

field_errors contains {"entry": entry, "msg": "reason= is empty"} if {
	some entry in entries
	entry.fields.reason == ""
}

field_errors contains {"entry": entry, "msg": msg} if {
	some entry in entries
	max := core.settings.maxExceptionDays
	max > 0
	days := (until_ns(entry) - core.now_ns) / core.day_ns
	days > max
	msg := sprintf("until=%s is %d days away, more than the %d allowed", [entry.fields.until, floor(days), max])
}

valid(entry) if count(errors(entry)) == 0

expired(entry) if {
	valid(entry)
	core.now_ns >= ends_ns(entry)
}

active contains entry if {
	some entry in entries
	valid(entry)
	not expired(entry)
}

covers(entry, f) if {
	entry.fields.rule == f.rule
	object.get(entry.fields, "container", f.container) == f.container
}

covered(f) if {
	some entry in active
	covers(entry, f)
}

# Findings about the exceptions themselves. These cannot be excepted.
findings contains core.resource_finding("exception-invalid", sprintf("has an invalid %s %s %q: %s", [
	where_word(entry.where), key, entry.raw,
	concat("; ", sort(errors(entry))),
])) if {
	some entry in entries
	not valid(entry)
}

findings contains core.resource_finding("exception-expired", sprintf(
	"has an exception for %s that expired on %s (%s). Fix the finding, or renew the exception with a new date and reason.",
	[entry.fields.rule, entry.fields.until, entry.fields.reason],
)) if {
	some entry in entries
	expired(entry)
}

# kube-linter's own ignore annotations never expire, so they are not allowed.
findings contains core.resource_finding("exception-invalid", sprintf(
	"uses %s, which never expires. Use %s with rule=kube-linter/%s, an until date and a reason.",
	[k, key, trim_prefix(k, "ignore-check.kube-linter.io/")],
)) if {
	not core.is_dockerfile
	some meta in [object.get(core.resource, "metadata", {}), pod_template_metadata]
	some k, _ in object.get(meta, "annotations", {})
	startswith(k, "ignore-check.kube-linter.io/")
}

where_word("annotation") := "annotation"

where_word("comment") := "comment"

# Warnings: exceptions that expire soon, so the owner can act before the build breaks.
expiring contains sprintf("%s: the exception for %s expires on %s (%s)", [core.subject, entry.fields.rule, entry.fields.until, entry.fields.reason]) if {
	some entry in active
	ends_ns(entry) - core.now_ns <= core.settings.expiryWarningDays * core.day_ns
}
