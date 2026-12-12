import { describe, expect, it } from "vitest";
import type { CheckResult } from "../src/check.js";
import { format, summary } from "../src/report.js";

const result: CheckResult = {
  dockerfiles: ["api/Dockerfile"],
  rendered: [{ target: "api-prod", yaml: "" }],
  findings: [
    {
      engine: "hadolint",
      severity: "error",
      rule: "DL3008",
      message: "DL3008: Pin versions",
      source: "api/Dockerfile",
      line: 4,
    },
    {
      engine: "conftest",
      severity: "error",
      rule: "dockerfile-image-digest",
      message: "dockerfile-image-digest: x",
      source: "api/Dockerfile",
    },
    {
      engine: "conftest",
      severity: "error",
      rule: "image-digest",
      message: "image-digest: Deployment api, 50%\nsecond line",
      source: "api-prod",
    },
    {
      engine: "conftest",
      severity: "warning",
      rule: "exception-expiring",
      message: "expires soon",
      source: "api-prod",
    },
  ],
};

describe("format", () => {
  it("groups text output by source", () => {
    expect(format(result, "text")).toBe(
      [
        "api/Dockerfile",
        "  error   DL3008: Pin versions (line 4) [hadolint]",
        "  error   dockerfile-image-digest: x [conftest]",
        "",
        "api-prod",
        "  error   image-digest: Deployment api, 50%\nsecond line [conftest]",
        "  warning expires soon [conftest]",
        "",
        "✗ 1 Dockerfile and 1 manifest target checked: 3 errors, 1 warning",
      ].join("\n"),
    );
  });

  it("prints only the summary when everything passes", () => {
    expect(format({ ...result, findings: [], dockerfiles: [] }, "text")).toBe(
      "✓ 0 Dockerfiles and 1 manifest target checked: 0 errors, 0 warnings",
    );
  });

  it("writes GitHub annotations, with the file for Dockerfiles", () => {
    expect(format(result, "github").split("\n")).toEqual([
      "::error file=api/Dockerfile,line=4,title=deploy-lint DL3008::DL3008: Pin versions",
      "::error file=api/Dockerfile,title=deploy-lint dockerfile-image-digest::dockerfile-image-digest: x",
      "::error title=deploy-lint image-digest::api-prod: image-digest: Deployment api, 50%25%0Asecond line",
      "::warning title=deploy-lint exception-expiring::api-prod: expires soon",
      summary(result),
    ]);
  });

  it("writes JSON", () => {
    expect(JSON.parse(format(result, "json"))).toEqual({
      findings: result.findings,
      dockerfiles: ["api/Dockerfile"],
      targets: ["api-prod"],
    });
  });
});
