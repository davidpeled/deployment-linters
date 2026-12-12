import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  covers,
  dockerfileExceptions,
  isActive,
  parseDay,
  parseEntry,
  parseExceptions,
} from "../src/exceptions.js";
import { policiesDir } from "../src/paths.js";
import { requireTool } from "./helpers.js";

interface Case {
  text: string;
  fields: Record<string, string>;
  errors: string[];
  active: boolean;
}

const { cases } = JSON.parse(
  readFileSync(new URL("fixtures/exception-cases.json", import.meta.url), "utf8"),
) as { cases: Case[] };
const now = new Date("2026-12-12T12:00:00Z");

describe("parseEntry", () => {
  it.each(cases)("$text", (c) => {
    const entry = parseEntry(c.text);
    expect(entry.fields).toEqual(c.fields);
    expect(entry.errors).toEqual(c.errors);
    expect(isActive(entry, now)).toBe(c.active);
  });
});

describe("the Rego parser agrees", () => {
  it("parses every case the same way", () => {
    requireTool("opa");
    const query = `[p | some c in data.cases; e := data.lib.deploylint.exceptions.parse(c.text); p := {"fields": e.fields, "errors": sort(e.errors)}]`;
    const data = path.join(mkdtempSync(path.join(tmpdir(), "deploy-lint-cases-")), "cases.json");
    writeFileSync(data, JSON.stringify({ cases }));
    const output = execFileSync(
      "opa",
      ["eval", "--format", "json", "--data", policiesDir, "--data", data, query],
      { encoding: "utf8" },
    );
    const value = (JSON.parse(output) as { result: { expressions: { value: unknown }[] }[] })
      .result[0]!.expressions[0]!.value as { fields: unknown; errors: string[] }[];
    expect(value).toEqual(cases.map((c) => ({ fields: c.fields, errors: [...c.errors].sort() })));
  });
});

describe("parseExceptions", () => {
  it("splits entries on new lines and semicolons and skips blanks", () => {
    const entries = parseExceptions(
      "rule=a, until=2027-01-01, reason=x\n\n rule=b, until=2027-01-01, reason=y; ",
    );
    expect(entries.map((e) => e.fields.rule)).toEqual(["a", "b"]);
  });
});

describe("parseDay", () => {
  it("accepts real days only", () => {
    expect(parseDay("2027-03-01")).toBe(Date.parse("2027-03-01T00:00:00Z"));
    expect(parseDay("2027-02-29")).toBeUndefined();
    expect(parseDay("tomorrow")).toBeUndefined();
  });
});

describe("covers", () => {
  const entries = parseExceptions(
    "rule=DL3008, until=2027-01-01, reason=a; rule=kube-linter/latest-tag, container=web, until=2027-01-01, reason=b",
  );
  it("matches the rule and, when the entry names one, the container", () => {
    expect(covers(entries, "DL3008", undefined, now)).toBe(true);
    expect(covers(entries, "DL3009", undefined, now)).toBe(false);
    expect(covers(entries, "kube-linter/latest-tag", "web", now)).toBe(true);
    expect(covers(entries, "kube-linter/latest-tag", "sidecar", now)).toBe(false);
  });
  it("stops covering the day after until", () => {
    expect(covers(entries, "DL3008", undefined, new Date("2027-01-01T23:59:59Z"))).toBe(true);
    expect(covers(entries, "DL3008", undefined, new Date("2027-01-02T00:00:00Z"))).toBe(false);
  });
});

describe("dockerfileExceptions", () => {
  it("reads comments with the key, with or without a space after #", () => {
    const source = [
      "# syntax=docker/dockerfile:1",
      "# policy.deploy-lint/ignore: rule=DL3008, until=2027-01-01, reason=apt pins break on security updates",
      "#policy.deploy-lint/ignore: rule=DL3009, until=2027-01-01, reason=b",
      "RUN echo policy.deploy-lint/ignore: rule=DL3010",
      "FROM x",
    ].join("\n");
    expect(
      dockerfileExceptions(source, "policy.deploy-lint/ignore").map((e) => e.fields.rule),
    ).toEqual(["DL3008", "DL3009"]);
  });
});
