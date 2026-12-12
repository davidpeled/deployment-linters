package deploylint_test.exceptions

import data.deploylint
import data.deploylint_test.fixtures
import data.lib.deploylint.exceptions

bad := object.union(fixtures.good_container, {"image": "nginx:1.27"})

test_parse_full_entry if {
	exceptions.parse("rule=image-digest, container=web, until=2027-03-01, reason=Vendor image, digest pinned upstream") == {
		"raw": "rule=image-digest, container=web, until=2027-03-01, reason=Vendor image, digest pinned upstream",
		"fields": {"rule": "image-digest", "container": "web", "until": "2027-03-01", "reason": "Vendor image, digest pinned upstream"},
		"errors": set(),
	}
}

test_parse_reports_unknown_keys_and_bare_words if {
	exceptions.parse("rule=x, owner=me, oops, until=2027-01-01, reason=r").errors == {
		`unknown key "owner" (use rule, container, until, reason)`,
		`"oops" is not key=value`,
	}
}

test_active_exception_covers_the_rule if {
	d := fixtures.deployment_with([bad], fixtures.ignore("rule=image-digest, until=2027-03-01, reason=Vendor image"), {})
	count(deploylint.deny) == 0 with input as d with time.now_ns as fixtures.now
}

test_exception_on_pod_template_counts if {
	d := fixtures.deployment_with([bad], {}, fixtures.ignore("rule=image-digest, until=2027-03-01, reason=Vendor image"))
	count(deploylint.deny) == 0 with input as d with time.now_ns as fixtures.now
}

test_exception_covers_its_until_day if {
	d := fixtures.deployment_with([bad], fixtures.ignore("rule=image-digest, until=2026-12-12, reason=Last day"), {})
	count(deploylint.deny) == 0 with input as d with time.now_ns as fixtures.now
}

test_expired_exception_fails_the_build if {
	d := fixtures.deployment_with([bad], fixtures.ignore("rule=image-digest, until=2026-12-11, reason=Vendor image"), {})
	{x.rule | some x in deploylint.deny} == {"image-digest", "exception-expired"} with input as d with time.now_ns as fixtures.now
	some x in deploylint.deny with input as d with time.now_ns as fixtures.now
	x.rule == "exception-expired"
	x.msg == "exception-expired: Deployment shop/api has an exception for image-digest that expired on 2026-12-11 (Vendor image). Fix the finding, or renew the exception with a new date and reason."
}

test_container_scoped_exception if {
	other := object.union(bad, {"name": "sidecar"})
	d := fixtures.deployment_with([bad, other], fixtures.ignore("rule=image-digest, container=web, until=2027-01-01, reason=r"), {})
	msgs := {x.msg | some x in deploylint.deny} with input as d with time.now_ns as fixtures.now
	msgs == {`image-digest: Deployment shop/api container "sidecar" uses "nginx:1.27", which is not pinned by digest. Use nginx:1.27@sha256:<digest>.`}
}

test_several_entries_by_line_and_semicolon if {
	c := json.remove(bad, ["resources/limits"])
	text := "rule=image-digest, until=2027-01-01, reason=a\nrule=resource-limits, until=2027-01-01, reason=b; "
	count(deploylint.deny) == 0 with input as fixtures.deployment_with([c], fixtures.ignore(text), {}) with time.now_ns as fixtures.now
}

test_invalid_entries if {
	cases := {
		"until=2027-01-01, reason=r": "missing rule=",
		"rule=nope, until=2027-01-01, reason=r": `unknown rule "nope"`,
		"rule=exception-expired, until=2027-01-01, reason=r": `rule "exception-expired" cannot be excepted`,
		"rule=image-digest, reason=r": "missing until=<YYYY-MM-DD>",
		"rule=image-digest, until=01/03/2027, reason=r": "until=01/03/2027 is not a YYYY-MM-DD date",
		"rule=image-digest, until=2027-01-01": "missing reason= (it comes last)",
		"rule=image-digest, until=2027-01-01, reason=": "reason= is empty",
		"rule=image-digest, until=2028-01-01, reason=r": "until=2028-01-01 is 385 days away, more than the 180 allowed",
	}
	every text, expected in cases {
		msgs := {x.msg | some x in deploylint.deny; x.rule == "exception-invalid"} with input as fixtures.deployment_with([bad], fixtures.ignore(text), {})
			with time.now_ns as fixtures.now
		count(msgs) == 1
		some msg in msgs
		endswith(msg, expected)
	}
}

test_invalid_exception_does_not_cover if {
	d := fixtures.deployment_with([bad], fixtures.ignore("rule=image-digest, until=2027-01-01"), {})
	{x.rule | some x in deploylint.deny} == {"image-digest", "exception-invalid"} with input as d with time.now_ns as fixtures.now
}

test_max_exception_days_zero_means_no_limit if {
	d := fixtures.deployment_with([bad], fixtures.ignore("rule=image-digest, until=2030-01-01, reason=r"), {})
	count(deploylint.deny) == 0 with input as d with time.now_ns as fixtures.now
		with data.lib.deploylint_settings as {"maxExceptionDays": 0}
}

test_external_rules_are_valid if {
	text := "rule=kube-linter/latest-tag, until=2027-01-01, reason=r; rule=DL3008, until=2027-01-01, reason=r"
	count(deploylint.deny) == 0 with input as fixtures.deployment_with([fixtures.good_container], fixtures.ignore(text), {})
		with time.now_ns as fixtures.now
}

test_kube_linter_ignore_annotations_are_rejected if {
	d := fixtures.deployment_with([fixtures.good_container], {"ignore-check.kube-linter.io/latest-tag": "trust me"}, {})
	{x.msg | some x in deploylint.deny} == {"exception-invalid: Deployment shop/api uses ignore-check.kube-linter.io/latest-tag, which never expires. Use policy.deploy-lint/ignore with rule=kube-linter/latest-tag, an until date and a reason."} with input as d
}

test_annotation_key_is_a_setting if {
	d := fixtures.deployment_with([bad], {"policy.acme.io/ignore": "rule=image-digest, until=2027-01-01, reason=r"}, {})
	count(deploylint.deny) == 0 with input as d with time.now_ns as fixtures.now
		with data.lib.deploylint_settings as {"exceptionAnnotation": "policy.acme.io/ignore"}
}

test_expiring_soon_warns if {
	d := fixtures.deployment_with([bad], fixtures.ignore("rule=image-digest, until=2026-12-20, reason=Vendor image"), {})
	{w.msg | some w in deploylint.warn} == {"Deployment shop/api: the exception for image-digest expires on 2026-12-20 (Vendor image)"} with input as d
		with time.now_ns as fixtures.now
}

test_far_expiry_does_not_warn if {
	d := fixtures.deployment_with([bad], fixtures.ignore("rule=image-digest, until=2027-03-01, reason=Vendor image"), {})
	count(deploylint.warn) == 0 with input as d with time.now_ns as fixtures.now
}

test_admission_honors_exceptions if {
	d := fixtures.deployment_with([bad], fixtures.ignore("rule=image-digest, until=2027-03-01, reason=Vendor image"), {})
	count(deploylint.deny) == 0 with input as fixtures.admission(d, {}) with time.now_ns as fixtures.now
}

test_cronjob_template_exception if {
	tmpl := {"metadata": {"annotations": fixtures.ignore("rule=image-digest, until=2027-03-01, reason=r")}, "spec": {"containers": [bad], "restartPolicy": "Never"}}
	cron := {"kind": "CronJob", "metadata": {"name": "nightly"}, "spec": {"jobTemplate": {"spec": {"template": tmpl}}}}
	count(deploylint.deny) == 0 with input as cron with time.now_ns as fixtures.now
}
