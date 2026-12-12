import { fileURLToPath } from "node:url";

/** The package root (where `policies/`, `config/` and `admission/` are), from `src/` or `dist/`. */
export const packageRoot = fileURLToPath(new URL("..", import.meta.url));

export const policiesDir = fileURLToPath(new URL("../policies", import.meta.url));

export const bundledConfig = {
  hadolint: fileURLToPath(new URL("../config/hadolint.yaml", import.meta.url)),
  kubeLinter: fileURLToPath(new URL("../config/kube-linter.yaml", import.meta.url)),
};
