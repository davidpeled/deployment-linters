import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { helmArgs, render, RenderError } from "../src/render.js";
import { ToolFailedError, ToolMissingError } from "../src/tools.js";
import { enoent, fakeRunner } from "./helpers.js";

describe("helmArgs", () => {
  it("builds helm template arguments with absolute paths", () => {
    expect(
      helmArgs(
        {
          chart: "charts/api",
          namespace: "prod",
          values: ["a.yaml", "b.yaml"],
          set: { replicas: 3, "image.tag": "1.2.3" },
          dependencyUpdate: true,
          kubeVersion: "1.34.0",
          apiVersions: ["monitoring.coreos.com/v1"],
        },
        "/repo",
      ),
    ).toEqual([
      "template",
      "api",
      "/repo/charts/api",
      "--namespace",
      "prod",
      "--values",
      "/repo/a.yaml",
      "--values",
      "/repo/b.yaml",
      "--set",
      "replicas=3",
      "--set",
      "image.tag=1.2.3",
      "--dependency-update",
      "--kube-version",
      "1.34.0",
      "--api-versions",
      "monitoring.coreos.com/v1",
    ]);
    expect(helmArgs({ chart: "c", release: "r" }, "/repo")).toEqual(["template", "r", "/repo/c"]);
  });
});

describe("render", () => {
  it("returns helm's output", async () => {
    const { runner, calls } = fakeRunner(() => ({ stdout: "kind: Deployment\n" }));
    await expect(render({ name: "api", helm: { chart: "c" } }, "/repo", runner)).resolves.toEqual({
      target: "api",
      yaml: "kind: Deployment\n",
    });
    expect(calls[0]!.command).toBe("helm");
  });

  it("reports a failing helm", async () => {
    const { runner } = fakeRunner(() => ({ code: 1, stderr: "Error: chart not found" }));
    await expect(render({ name: "api", helm: { chart: "c" } }, "/repo", runner)).rejects.toThrow(
      ToolFailedError,
    );
  });

  it("runs kustomize build, with --enable-helm when asked", async () => {
    const { runner, calls } = fakeRunner(() => ({ stdout: "kind: Service\n" }));
    await render(
      { name: "k", kustomize: { path: "overlays/prod", enableHelm: true } },
      "/repo",
      runner,
    );
    expect(calls).toEqual([
      { command: "kustomize", args: ["build", "/repo/overlays/prod", "--enable-helm"] },
    ]);
  });

  it("falls back to kubectl kustomize", async () => {
    const { runner, calls } = fakeRunner((call) =>
      call.command === "kustomize" ? enoent() : { stdout: "x: 1" },
    );
    await expect(
      render({ name: "k", kustomize: { path: "o" } }, "/repo", runner),
    ).resolves.toMatchObject({
      yaml: "x: 1",
    });
    expect(calls.map((c) => c.command)).toEqual(["kustomize", "kubectl"]);
  });

  it("asks for kustomize when neither is installed", async () => {
    const { runner } = fakeRunner(() => enoent());
    await expect(render({ name: "k", kustomize: { path: "o" } }, "/repo", runner)).rejects.toThrow(
      "kustomize is not installed",
    );
  });

  it("reports failing kustomize and kubectl builds", async () => {
    const failing = fakeRunner(() => ({ code: 1, stderr: "accumulating resources" }));
    await expect(
      render({ name: "k", kustomize: { path: "o" } }, "/repo", failing.runner),
    ).rejects.toThrow("kustomize build o failed");
    const kubectl = fakeRunner((call) =>
      call.command === "kustomize" ? enoent() : { code: 1, stderr: "bad" },
    );
    await expect(
      render({ name: "k", kustomize: { path: "o" } }, "/repo", kubectl.runner),
    ).rejects.toThrow("kubectl kustomize o failed");
    const broken = fakeRunner((call) =>
      call.command === "kustomize"
        ? enoent()
        : Object.assign(new Error("EACCES"), { code: "EACCES" }),
    );
    await expect(
      render({ name: "k", kustomize: { path: "o" } }, "/repo", broken.runner),
    ).rejects.toThrow("EACCES");
  });

  it("joins plain files as YAML documents", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "deploy-lint-render-"));
    writeFileSync(path.join(dir, "a.yaml"), "kind: A\n");
    writeFileSync(path.join(dir, "b.yaml"), "kind: B\n");
    const { runner } = fakeRunner(() => ({}));
    await expect(render({ name: "f", files: ["*.yaml"] }, dir, runner)).resolves.toEqual({
      target: "f",
      yaml: "kind: A\n\n---\nkind: B\n",
    });
    await expect(render({ name: "f", files: ["*.yml"] }, dir, runner)).rejects.toThrow(RenderError);
  });

  it("turns a missing program into ToolMissingError", async () => {
    const { runner } = fakeRunner(() => enoent());
    await expect(render({ name: "api", helm: { chart: "c" } }, "/repo", runner)).rejects.toThrow(
      ToolMissingError,
    );
  });
});
