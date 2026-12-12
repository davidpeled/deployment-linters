package deploylint_test.rules

import data.deploylint
import data.deploylint_test.fixtures
import data.lib.deploylint.rules

test_good_deployment_passes if {
	count(deploylint.deny) == 0 with input as fixtures.deployment([fixtures.good_container])
		with time.now_ns as fixtures.now
}

test_non_workloads_pass if {
	count(deploylint.deny) == 0 with input as {"apiVersion": "v1", "kind": "Service", "metadata": {"name": "s"}}
}

# image-digest

test_image_tag_only_fails if {
	c := object.union(fixtures.good_container, {"image": "nginx:1.27"})
	fixtures.rules(rules.image_digest.findings) == {"image-digest"} with input as fixtures.deployment([c])
}

test_image_without_image_field_fails if {
	c := object.remove(fixtures.good_container, ["image"])
	count(rules.image_digest.findings) == 1 with input as fixtures.deployment([c])
}

test_image_digest_checks_init_and_ephemeral if {
	spec := {
		"containers": [fixtures.good_container],
		"initContainers": [object.union(fixtures.good_container, {"name": "init", "image": "busybox"})],
		"ephemeralContainers": [{"name": "debug", "image": "busybox:latest"}],
	}
	msgs := {f.msg | some f in rules.image_digest.findings} with input as fixtures.pod(spec)
	msgs == {
		`image-digest: Pod p init container "init" uses "busybox", which is not pinned by digest. Use busybox@sha256:<digest>.`,
		`image-digest: Pod p ephemeral container "debug" uses "busybox:latest", which is not pinned by digest. Use busybox:latest@sha256:<digest>.`,
	}
}

# run-as-non-root

test_run_as_non_root_missing_fails if {
	c := json.remove(fixtures.good_container, ["securityContext/runAsNonRoot"])
	count(rules.run_as_non_root.findings) == 1 with input as fixtures.deployment([c])
}

test_run_as_non_root_from_pod_passes if {
	c := json.remove(fixtures.good_container, ["securityContext/runAsNonRoot"])
	d := json.patch(fixtures.deployment([c]), [{"op": "add", "path": "/spec/template/spec/securityContext", "value": {"runAsNonRoot": true}}])
	count(rules.run_as_non_root.findings) == 0 with input as d
}

test_run_as_non_root_container_overrides_pod if {
	c := json.patch(fixtures.good_container, [{"op": "replace", "path": "/securityContext/runAsNonRoot", "value": false}])
	d := json.patch(fixtures.deployment([c]), [{"op": "add", "path": "/spec/template/spec/securityContext", "value": {"runAsNonRoot": true}}])
	count(rules.run_as_non_root.findings) == 1 with input as d
}

test_run_as_user_zero_fails if {
	c := json.patch(fixtures.good_container, [{"op": "add", "path": "/securityContext/runAsUser", "value": 0}])
	{f.msg | some f in rules.run_as_non_root.findings} == {`run-as-non-root: Deployment shop/api container "web" sets runAsUser: 0 (root).`} with input as fixtures.deployment([c])
}

# read-only-root-filesystem

test_read_only_root_filesystem_missing_fails if {
	c := json.remove(fixtures.good_container, ["securityContext/readOnlyRootFilesystem"])
	count(rules.read_only_root_filesystem.findings) == 1 with input as fixtures.deployment([c])
}

test_read_only_root_filesystem_false_fails if {
	c := json.patch(fixtures.good_container, [{"op": "replace", "path": "/securityContext/readOnlyRootFilesystem", "value": false}])
	count(rules.read_only_root_filesystem.findings) == 1 with input as fixtures.deployment([c])
}

# drop-all-capabilities

test_capabilities_not_dropped_fails if {
	c := json.remove(fixtures.good_container, ["securityContext/capabilities"])
	count(rules.drop_all_capabilities.findings) == 1 with input as fixtures.deployment([c])
}

test_capabilities_lowercase_all_passes if {
	c := json.patch(fixtures.good_container, [{"op": "replace", "path": "/securityContext/capabilities/drop", "value": ["all"]}])
	count(rules.drop_all_capabilities.findings) == 0 with input as fixtures.deployment([c])
}

test_capabilities_allowed_add_passes if {
	c := json.patch(fixtures.good_container, [{"op": "add", "path": "/securityContext/capabilities/add", "value": ["CAP_NET_BIND_SERVICE"]}])
	count(rules.drop_all_capabilities.findings) == 0 with input as fixtures.deployment([c])
}

test_capabilities_other_add_fails if {
	c := json.patch(fixtures.good_container, [{"op": "add", "path": "/securityContext/capabilities/add", "value": ["SYS_ADMIN"]}])
	count(rules.drop_all_capabilities.findings) == 1 with input as fixtures.deployment([c])
}

test_capabilities_allow_list_is_a_setting if {
	c := json.patch(fixtures.good_container, [{"op": "add", "path": "/securityContext/capabilities/add", "value": ["NET_BIND_SERVICE"]}])
	count(rules.drop_all_capabilities.findings) == 1 with input as fixtures.deployment([c])
		with data.lib.deploylint_settings as {"allowedAddedCapabilities": []}
}

# resource-requests and resource-limits

test_requests_missing_fails if {
	c := json.remove(fixtures.good_container, ["resources/requests"])
	count(rules.resource_requests.findings) == 2 with input as fixtures.deployment([c])
}

test_limits_missing_cpu_fails if {
	c := json.remove(fixtures.good_container, ["resources/limits/cpu"])
	{f.msg | some f in rules.resource_limits.findings} == {`resource-limits: Deployment shop/api container "web" does not set resources.limits.cpu.`} with input as fixtures.deployment([c])
}

test_limits_required_list_is_a_setting if {
	c := json.remove(fixtures.good_container, ["resources/limits/cpu"])
	count(rules.resource_limits.findings) == 0 with input as fixtures.deployment([c])
		with data.lib.deploylint_settings as {"requiredLimits": ["memory"]}
}

# readiness-probe, liveness-probe

test_probes_missing_fail if {
	c := object.remove(fixtures.good_container, ["readinessProbe", "livenessProbe"])
	count(rules.readiness_probe.findings) == 1 with input as fixtures.deployment([c])
	count(rules.liveness_probe.findings) == 1 with input as fixtures.deployment([c])
}

test_probes_not_required_for_jobs if {
	c := object.remove(fixtures.good_container, ["readinessProbe", "livenessProbe"])
	job := {"kind": "Job", "metadata": {"name": "migrate"}, "spec": {"template": {"spec": {"containers": [c], "restartPolicy": "Never"}}}}
	count(rules.readiness_probe.findings) == 0 with input as job
	count(rules.liveness_probe.findings) == 0 with input as job
}

test_probes_not_required_for_run_once_pods if {
	c := object.remove(fixtures.good_container, ["readinessProbe", "livenessProbe"])
	count(rules.liveness_probe.findings) == 0 with input as fixtures.pod({"containers": [c], "restartPolicy": "OnFailure"})
}

test_cronjob_containers_are_checked if {
	c := object.union(fixtures.good_container, {"image": "busybox"})
	cron := {"kind": "CronJob", "metadata": {"name": "nightly"}, "spec": {"jobTemplate": {"spec": {"template": {"spec": {"containers": [c]}}}}}}
	count(rules.image_digest.findings) == 1 with input as cron
	count(rules.liveness_probe.findings) == 0 with input as cron
}

test_init_containers_need_no_probes if {
	init := object.remove(object.union(fixtures.good_container, {"name": "init"}), ["readinessProbe", "livenessProbe"])
	count(rules.readiness_probe.findings) == 0 with input as fixtures.pod({"containers": [fixtures.good_container], "initContainers": [init]})
}

# startup-probe

test_long_initial_delay_needs_startup_probe if {
	c := json.patch(fixtures.good_container, [{"op": "add", "path": "/livenessProbe/initialDelaySeconds", "value": 90}])
	{f.msg | some f in rules.startup_probe.findings} == {`startup-probe: Deployment shop/api container "web" waits 90s before its livenessProbe but has no startupProbe. Add one, and drop the long initialDelaySeconds.`} with input as fixtures.deployment([c])
}

test_short_initial_delay_passes if {
	c := json.patch(fixtures.good_container, [{"op": "add", "path": "/readinessProbe/initialDelaySeconds", "value": 5}])
	count(rules.startup_probe.findings) == 0 with input as fixtures.deployment([c])
}

test_startup_probe_satisfies_slow_service if {
	c := object.union(json.patch(fixtures.good_container, [{"op": "add", "path": "/livenessProbe/initialDelaySeconds", "value": 90}]), {"startupProbe": fixtures.probe})
	count(rules.startup_probe.findings) == 0 with input as fixtures.deployment([c])
}

test_slow_start_annotation_needs_startup_probe if {
	d := fixtures.deployment_with([fixtures.good_container], {}, {"policy.deploy-lint/slow-start": "true"})
	count(rules.startup_probe.findings) == 1 with input as d
}

test_slow_start_threshold_is_a_setting if {
	c := json.patch(fixtures.good_container, [{"op": "add", "path": "/livenessProbe/initialDelaySeconds", "value": 90}])
	count(rules.startup_probe.findings) == 0 with input as fixtures.deployment([c])
		with data.lib.deploylint_settings as {"slowStartSeconds": 120}
}

# Pods owned by a controller are checked through the controller.

test_owned_pods_are_skipped if {
	p := json.patch(fixtures.pod({"containers": [{"name": "x", "image": "nginx"}]}), [{"op": "add", "path": "/metadata/ownerReferences", "value": [{"kind": "ReplicaSet", "name": "api-1"}]}])
	count(deploylint.deny) == 0 with input as p
}

# disabledRules

test_disabled_rules_are_not_reported if {
	c := object.union(fixtures.good_container, {"image": "nginx"})
	count(deploylint.deny) == 0 with input as fixtures.deployment([c])
		with data.lib.deploylint_settings as {"disabledRules": ["image-digest"]}
}

# Admission: the object and the settings come from Gatekeeper's review.

test_admission_reads_review_and_parameters if {
	c := json.remove(fixtures.good_container, ["resources/limits/cpu"])
	review := fixtures.admission(fixtures.deployment([c]), {"requiredLimits": ["memory"]})
	count(rules.resource_limits.findings) == 0 with input as review
	review_default := fixtures.admission(fixtures.deployment([c]), null)
	count(rules.resource_limits.findings) == 1 with input as review_default
}

test_subject_without_namespace if {
	c := object.union(fixtures.good_container, {"image": "nginx"})
	d := json.remove(fixtures.deployment([c]), ["metadata/namespace"])
	some f in rules.image_digest.findings with input as d
	startswith(f.msg, "image-digest: Deployment api container") with input as d
}

test_subject_without_name if {
	d := json.remove(fixtures.deployment([object.union(fixtures.good_container, {"image": "nginx"})]), ["metadata/name", "metadata/namespace"])
	some f in rules.image_digest.findings with input as d
	startswith(f.msg, "image-digest: Deployment container") with input as d
}
