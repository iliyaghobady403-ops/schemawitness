import test from "node:test";
import assert from "node:assert/strict";
import { validate, isValid } from "../src/core/validate.js";
import { compareSchemas } from "../src/core/diff.js";
import { prove, witnessFor, isolatedBase, setPath, recheck } from "../src/core/witness.js";
import { sampleValid } from "../src/core/sample.js";
import { genFromRegex } from "../src/core/regexgen.js";
import { analyzeDocs, targets } from "../src/core/openapi.js";
import { lint, summarize, fixFor } from "../src/core/llmlint.js";
import { witnessList, vitest, pytest, markdownReport } from "../src/core/export.js";
import { resolveRef, typeSet, subschemaAt } from "../src/core/schema.js";
import { USER_V1, USER_V2, OAS_V1, OAS_V2, LLM_SCHEMA, PRESETS } from "../src/core/presets.js";

test("validator: types, enum, const, numbers, strings, formats, arrays, objects", () => {
  const s = { type: "object", required: ["a"], additionalProperties: false, properties: { a: { type: "integer", minimum: 1, maximum: 5 }, b: { type: "string", pattern: "^x", minLength: 2 }, c: { enum: ["p", "q"] }, d: { type: "array", items: { type: "number" }, uniqueItems: true, maxItems: 2 }, e: { type: "string", format: "email" }, f: { const: 1 } } };
  assert.equal(validate(s, { a: 3 }).length, 0);
  const paths = (d) => validate(s, d).map((e) => e.path + ":" + e.keyword);
  assert.deepEqual(paths({}), ["/a:required"]);
  assert.deepEqual(paths({ a: 0 }), ["/a:minimum"]);
  assert.deepEqual(paths({ a: 1.5 }), ["/a:type"]);
  assert.deepEqual(paths({ a: 1, b: "y" }), ["/b:minLength", "/b:pattern"]);
  assert.deepEqual(paths({ a: 1, c: "z" }), ["/c:enum"]);
  assert.deepEqual(paths({ a: 1, d: [1, 1, 2] }), ["/d:maxItems", "/d:uniqueItems"]);
  assert.deepEqual(paths({ a: 1, e: "nope" }), ["/e:format"]);
  assert.deepEqual(paths({ a: 1, f: 2 }), ["/f:const"]);
  assert.deepEqual(paths({ a: 1, zz: 1 }), ["/zz:additionalProperties"]);
});

test("validator: $ref, $defs, anyOf/oneOf/not/allOf, if/then, nullable, exclusive bounds, draft-04 booleans", () => {
  const s = { $defs: { pos: { type: "number", exclusiveMinimum: 0 } }, type: "object", properties: { n: { $ref: "#/$defs/pos" }, u: { anyOf: [{ type: "string" }, { type: "null" }] }, o: { oneOf: [{ type: "integer" }, { type: "number", minimum: 10 }] }, x: { not: { type: "string" } }, y: { type: "string", nullable: true }, z: { maximum: 5, exclusiveMaximum: true } }, if: { required: ["n"] }, then: { required: ["u"] } };
  assert.ok(isValid(s, { n: 1, u: null }));
  assert.ok(!isValid(s, { n: 0, u: "a" }));
  assert.ok(!isValid(s, { n: 1 }), "if/then");
  assert.ok(!isValid(s, { o: 12 }), "oneOf matches two");
  assert.ok(isValid(s, { o: 1.5 + 10 }));
  assert.ok(!isValid(s, { x: "s" }));
  assert.ok(isValid(s, { y: null }));
  assert.ok(!isValid(s, { z: 5 }));
  assert.ok(!isValid({ allOf: [{ type: "string" }, { minLength: 3 }] }, "ab"));
});

test("regex generator produces matching strings for common patterns", () => {
  for (const p of ["^[0-9]{5}$", "^[A-Z]{3}-[0-9]{4}$", "^INV-[0-9]+$", "^(foo|bar)_\\d{2}$", "^[a-z][a-z0-9_]{2,15}$", "^\\w+@\\w+\\.com$", "^#[0-9a-fA-F]{6}$"]) {
    const s = genFromRegex(p); assert.ok(s !== null && new RegExp(p).test(s), p + " → " + s);
  }
});

test("sampleValid generates valid minimal instances (refs, enums, bounds, patterns, arrays)", () => {
  for (const s of [USER_V1, USER_V2, LLM_SCHEMA, { type: "array", minItems: 2, uniqueItems: true, items: { type: "integer", minimum: 5, multipleOf: 5 } }, { type: "string", minLength: 3, maxLength: 3 }]) {
    const v = sampleValid(s, s); assert.deepEqual(validate(s, v, s), [], JSON.stringify(v));
  }
});

test("diff detects every kind of narrowing and ignores widenings", () => {
  const ch = compareSchemas(USER_V1, USER_V2);
  const kinds = new Set(ch.filter((c) => c.breaking).map((c) => c.kind));
  for (const k of ["required-added", "maxLength-lowered", "minimum-raised", "enum-narrowed", "format-added", "pattern-added", "maxItems-lowered", "uniqueItems-added", "minLength-raised", "type-narrowed", "additional-properties-closed"]) assert.ok(kinds.has(k), k);
  const widen = compareSchemas(USER_V2, USER_V1).filter((c) => c.kind === "minimum-raised");
  assert.equal(widen.length, 0, "lowering a minimum is not breaking");
  assert.equal(compareSchemas(USER_V1, USER_V1).filter((c) => c.breaking).length, 0);
});

test("every witness is ACCEPTED by v1 and REJECTED by v2, isolated to its own reason", () => {
  const r = prove(USER_V1, USER_V2);
  assert.ok(r.breaking.length >= 12);
  for (const c of r.breaking) {
    assert.equal(c.witness.status, "verified", c.kind + " " + c.path);
    assert.deepEqual(validate(USER_V1, c.witness.payload), [], "v1 accepts " + c.path);
    assert.ok(validate(USER_V2, c.witness.payload).length > 0, "v2 rejects " + c.path);
  }
  const age = r.breaking.find((c) => c.kind === "minimum-raised");
  assert.deepEqual(age.witness.payload, { age: 17, country: "ex" });
  assert.equal(age.witness.isolated, true);
  assert.match(age.witness.reason.message, />= 18/);
  const plan = r.breaking.find((c) => c.kind === "enum-narrowed");
  assert.equal(plan.witness.payload.plan, "legacy");
});

test("witness helpers: isolated base, setPath creates valid parents, recheck flips live", () => {
  const base = isolatedBase(USER_V1, USER_V2);
  assert.ok(isValid(USER_V1, base) && isValid(USER_V2, base), "base valid in both when possible");
  const deep = { type: "object", properties: { a: { type: "object", required: ["k"], properties: { k: { type: "string" }, list: { type: "array", items: { type: "integer" } } } } } };
  assert.deepEqual(setPath({}, ["a", "list", 1], 5, deep, deep), { a: { k: "example", list: [1, 5] } });
  const r = recheck(USER_V1, USER_V2, { age: 30, country: "DE" });
  assert.equal(r.old.length + r.new.length, 0);
  assert.equal(recheck(USER_V1, USER_V2, { age: 16, country: "DE" }).new[0].keyword, "minimum");
});

test("OpenAPI: request bodies (input) and 2xx responses (output direction) and removed operations", () => {
  assert.equal(targets(OAS_V1).length, 3);
  const g = analyzeDocs(OAS_V1, OAS_V2);
  const req = g.find((x) => x.name === "POST /orders · request");
  const kinds = req.breaking.map((c) => c.kind);
  for (const k of ["required-added", "pattern-added", "maximum-lowered", "enum-narrowed", "type-narrowed"]) assert.ok(kinds.includes(k), k);
  const resp = g.find((x) => x.name === "POST /orders · 201 response");
  assert.equal(resp.direction, "response");
  const st = resp.breaking.find((c) => c.path === "status");
  assert.equal(st.witness.payload.status, "refunded", "new server value old clients reject");
  assert.ok(g.some((x) => x.removed));
  for (const x of g) for (const c of x.breaking) if (c.witness?.status === "verified") { assert.ok(isValid(x.oldSchema, c.witness.payload, x.oldRoot)); assert.ok(!isValid(x.newSchema, c.witness.payload, x.newRoot)); }
});

test("LLM strict-mode lint flags provider-specific problems", () => {
  const issues = lint(LLM_SCHEMA);
  const has = (p, r) => issues.some((i) => i.provider === p && i.rule === r);
  assert.ok(has("openai", "additional-properties")); assert.ok(has("openai", "all-required")); assert.ok(has("openai", "unsupported-keyword"));
  assert.ok(has("anthropic", "additional-properties"));
  assert.ok(has("gemini", "ref")); assert.ok(has("gemini", "type-array")); assert.ok(has("gemini", "const")); assert.ok(has("gemini", "oneOf"));
  assert.ok(lint({ type: "array" }).some((i) => i.rule === "root-object"));
  const rec = { type: "object", additionalProperties: false, properties: { child: { $ref: "#/$defs/N" } }, required: ["child"], $defs: { N: { type: "object", properties: { next: { $ref: "#/$defs/N" } } } } };
  assert.ok(lint(rec).some((i) => i.rule === "recursive" && i.provider === "anthropic"));
});

test("auto-fix produces schemas with zero errors for each provider, preserving meaning", () => {
  for (const s of [LLM_SCHEMA, USER_V2, { type: "array", items: { type: "string" } }]) for (const p of ["openai", "anthropic", "gemini"]) {
    const fixed = fixFor(p, s); assert.equal(summarize(lint(fixed))[p].errors, 0, p + " " + JSON.stringify(fixed).slice(0, 120));
  }
  const o = fixFor("openai", LLM_SCHEMA);
  assert.deepEqual(o.required, Object.keys(o.properties));
  assert.deepEqual(o.properties.website.type, ["string", "null"], "optional → nullable");
  assert.ok(o.properties.payment.anyOf, "oneOf → anyOf");
  const g = fixFor("gemini", LLM_SCHEMA);
  assert.equal(g.properties.notes.nullable, true); assert.ok(!JSON.stringify(g).includes("$ref"));
  assert.equal(g.properties.line_items.items.type, "object", "refs inlined");
});

test("exports: vitest/jest/pytest fixtures and markdown report contain every witness", () => {
  const g = analyzeDocs(USER_V1, USER_V2);
  const list = witnessList(g);
  assert.ok(list.length >= 12);
  const v = vitest(list); assert.match(v, /from "vitest"/); assert.match(v, /expect\(validV2\(w\.payload\)\)\.toBe\(false\)/);
  assert.ok(!vitest(list, "jest").includes("vitest\""));
  const py = pytest(list); assert.match(py, /Draft202012Validator/); assert.match(py, /@pytest\.mark\.parametrize/);
  const embedded = JSON.parse(py.split("r'''")[1].split("'''")[0]); assert.equal(embedded.length, list.length);
  const md = markdownReport(g, "major"); assert.match(md, /BREAKING/); assert.match(md, /witness: /);
});

test("schema helpers", () => {
  assert.deepEqual(resolveRef({ $ref: "#/$defs/a~1b" }, { $defs: { "a/b": { type: "string" } } }), { type: "string" });
  assert.deepEqual([...typeSet({ type: "string", nullable: true })].sort(), ["null", "string"]);
  assert.equal(subschemaAt(USER_V2, USER_V2, ["tags", 0]).minLength, 2);
  for (const p of PRESETS) assert.ok(analyzeDocs(p.v1, p.v2));
});

test("CLI: missing files and bad input give a one-line error and exit 2", async () => {
  const { spawnSync } = await import("node:child_process");
  const run = (...a) => spawnSync(process.execPath, ["bin/schemawitness.js", ...a], { encoding: "utf8" });
  const r = run("diff", "/definitely/a.json", "/definitely/b.json");
  assert.equal(r.status, 2);
  assert.match(r.stderr, /^schemawitness: file not found: /);
  assert.doesNotMatch(r.stderr, /    at /);
});

test("CLI: lint with an unknown --provider names the valid ones", async () => {
  const { spawnSync } = await import("node:child_process");
  const r = spawnSync(process.execPath, ["bin/schemawitness.js", "lint", "examples/invoice-extraction.schema.json", "--provider", "bogus"], { encoding: "utf8" });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /unknown --provider bogus \(use one of: openai/);
});
