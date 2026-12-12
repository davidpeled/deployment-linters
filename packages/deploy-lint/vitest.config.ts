import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    setupFiles: ["tests/setup.ts"],
    // The examples, policies and Gatekeeper tests run the real engines.
    testTimeout: 60_000,
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts"],
      exclude: ["src/bin.ts"],
      reporter: ["text", "html", "lcov"],
      // The build fails below these. Raise them as coverage grows; lower them only with a reason in the PR.
      // The Rego policies have their own gate: `opa test --coverage --threshold 100` (the test target).
      thresholds: {
        statements: 95,
        branches: 90,
        functions: 95,
        lines: 95,
      },
    },
  },
});
