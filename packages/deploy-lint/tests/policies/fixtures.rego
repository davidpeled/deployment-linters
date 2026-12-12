# Builders shared by the policy tests.
package deploylint_test.fixtures

# 2026-12-12T00:00:00Z: tests pin the clock with `with time.now_ns as fixtures.now`.
now := time.parse_ns("2006-01-02", "2026-12-12")

digest := "sha256:0000000000000000000000000000000000000000000000000000000000000000"

probe := {"httpGet": {"path": "/healthz", "port": 8080}}

# A container that passes every rule.
good_container := {
	"name": "web",
	"image": sprintf("ghcr.io/acme/web:1.4.2@%s", [digest]),
	"securityContext": {
		"runAsNonRoot": true,
		"readOnlyRootFilesystem": true,
		"allowPrivilegeEscalation": false,
		"capabilities": {"drop": ["ALL"]},
	},
	"resources": {
		"requests": {"cpu": "100m", "memory": "128Mi"},
		"limits": {"cpu": "500m", "memory": "256Mi"},
	},
	"readinessProbe": probe,
	"livenessProbe": probe,
}

deployment(containers) := deployment_with(containers, {}, {})

deployment_with(containers, annotations, template_annotations) := {
	"apiVersion": "apps/v1",
	"kind": "Deployment",
	"metadata": {"name": "api", "namespace": "shop", "annotations": annotations},
	"spec": {"template": {
		"metadata": {"annotations": template_annotations},
		"spec": {"containers": containers},
	}},
}

pod(spec) := {"apiVersion": "v1", "kind": "Pod", "metadata": {"name": "p"}, "spec": spec}

# The rules that fired for `findings`.
rules(findings) := {f.rule | some f in findings}

ignore(text) := {"policy.deploy-lint/ignore": text}

admission(object, parameters) := {"review": {"object": object, "operation": "CREATE"}, "parameters": parameters}
