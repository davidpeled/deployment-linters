# METADATA
# title: deploy-lint core
# description: >-
#   The object under review and the settings, the same way in CI (Conftest passes the rendered document as
#   input) and at admission (Gatekeeper wraps it in input.review.object and passes the constraint's
#   parameters). Every rule reads the resource through this package, never input directly.
package lib.deploylint.core

# The rule ids this release knows. Exceptions naming anything else (other than hadolint and kube-linter
# checks) are invalid.
k8s_rule_ids := {
	"image-digest",
	"run-as-non-root",
	"read-only-root-filesystem",
	"drop-all-capabilities",
	"resource-requests",
	"resource-limits",
	"readiness-probe",
	"liveness-probe",
	"startup-probe",
}

dockerfile_rule_ids := {"dockerfile-image-digest", "dockerfile-non-root-user"}

meta_rule_ids := {"exception-invalid", "exception-expired"}

rule_ids := (k8s_rule_ids | dockerfile_rule_ids) | meta_rule_ids

# Checks of the other engines can be excepted with the same annotation or comment.
external_rule(id) if regex.match(`^(DL|SC)[0-9]{4}$`, id)

external_rule(id) if regex.match(`^kube-linter/[a-z0-9-]+$`, id)

default_settings := {
	"exceptionAnnotation": "policy.deploy-lint/ignore",
	"slowStartAnnotation": "policy.deploy-lint/slow-start",
	"maxExceptionDays": 180,
	"expiryWarningDays": 14,
	"requiredRequests": ["cpu", "memory"],
	"requiredLimits": ["cpu", "memory"],
	"allowedAddedCapabilities": ["NET_BIND_SERVICE"],
	"slowStartSeconds": 30,
	"disabledRules": [],
}

# Gatekeeper: the constraint's parameters. Conftest: a data file with {"lib": {"deploylint_settings": {...}}}
# (deploy-lint writes it from deploy-lint.yaml).
user_settings := input.parameters if {
	input.review
	is_object(input.parameters)
} else := data.lib.deploylint_settings if {
	is_object(data.lib.deploylint_settings)
} else := {}

settings := object.union(default_settings, user_settings)

# The resource under review.
resource := input.review.object if {
	input.review
} else := input

is_dockerfile if is_array(input)

# Clock, in one place so tests can pin it with `with time.now_ns as ...`.
now_ns := time.now_ns()

day_ns := (24 * 60) * 60000000000

# Workloads: kinds that carry a pod template.
template_kinds := {"Deployment", "StatefulSet", "DaemonSet", "ReplicaSet", "ReplicationController", "Job"}

workload_kinds := template_kinds | {"Pod", "CronJob"}

is_workload if {
	not is_dockerfile
	resource.kind in workload_kinds
	not owned
}

# A resource a controller created (a Pod or ReplicaSet of a Deployment, a Job of a CronJob) was checked through
# its owner, where its exceptions live. Skipping it also means an exception that expires blocks the next apply of
# the workload, never the pods the cluster creates for it.
owned if {
	count(object.get(resource.metadata, "ownerReferences", [])) > 0
}

pod_spec := resource.spec if resource.kind == "Pod"

pod_spec := resource.spec.template.spec if resource.kind in template_kinds

pod_spec := resource.spec.jobTemplate.spec.template.spec if resource.kind == "CronJob"

pod_metadata := object.get(resource, "metadata", {}) if resource.kind == "Pod"

pod_metadata := object.get(resource.spec.template, "metadata", {}) if resource.kind in template_kinds

pod_metadata := object.get(resource.spec.jobTemplate.spec.template, "metadata", {}) if resource.kind == "CronJob"

# Services that keep running, where probes make sense (not Jobs, CronJobs or run-to-completion Pods).
long_running if {
	is_workload
	not resource.kind in {"Job", "CronJob"}
	not object.get(pod_spec, "restartPolicy", "Always") in {"Never", "OnFailure"}
}

container_types := ["containers", "initContainers", "ephemeralContainers"]

# Every container of the pod, with the list it comes from.
containers contains {"type": type, "container": c} if {
	is_workload
	some type in container_types
	some c in object.get(pod_spec, type, [])
}

app_containers contains c if {
	some entry in containers
	entry.type == "containers"
	c := entry.container
}

# "Deployment shop/api" (namespace only when set).
subject := "Dockerfile" if {
	is_dockerfile
} else := sprintf("%s %s/%s", [resource.kind, resource.metadata.namespace, resource.metadata.name]) if {
	resource.metadata.namespace
} else := sprintf("%s %s", [resource.kind, resource.metadata.name]) if {
	resource.metadata.name
} else := resource.kind

describe(entry) := sprintf("%s %s %q", [subject, container_word(entry.type), entry.container.name])

container_word("initContainers") := "init container"

container_word("ephemeralContainers") := "ephemeral container"

container_word("containers") := "container"

# A container finding.
finding(rule, entry, msg) := {
	"rule": rule,
	"container": entry.container.name,
	"msg": sprintf("%s: %s %s", [rule, describe(entry), msg]),
}

# A finding about the resource as a whole.
resource_finding(rule, msg) := {"rule": rule, "container": "", "msg": sprintf("%s: %s %s", [rule, subject, msg])}

# The effective security context field: the container's when set, else the pod's.
effective(c, field) := c.securityContext[field] if {
	not is_null(object.get(object.get(c, "securityContext", {}), field, null))
} else := pod_spec.securityContext[field] if {
	not is_null(object.get(object.get(pod_spec, "securityContext", {}), field, null))
}
