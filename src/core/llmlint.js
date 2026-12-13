// Structured-output compatibility linter + auto-fixer for OpenAI (strict), Anthropic (strict tool use)
// and Gemini (responseSchema). Rules follow each provider's published docs (late 2025); APIs evolve,
// so every issue links to the rule it comes from and fixes are conservative.
import { resolveRef, mergeAllOf, decodePointer } from "./schema.js";

export const PROVIDERS = [
  { id: "openai", name: "OpenAI Structured Outputs", short: "OpenAI strict", doc: "https://platform.openai.com/docs/guides/structured-outputs" },
  { id: "anthropic", name: "Anthropic strict tool use", short: "Anthropic", doc: "https://docs.anthropic.com/en/docs/build-with-claude/structured-outputs" },
  { id: "gemini", name: "Gemini responseSchema", short: "Gemini", doc: "https://ai.google.dev/gemini-api/docs/structured-output" },
];

const OPENAI_FORMATS = ["date-time", "time", "date", "duration", "email", "hostname", "ipv4", "ipv6", "uuid"];
const ANTHROPIC_FORMATS = ["date-time", "time", "date", "duration", "email", "hostname", "uri", "ipv4", "ipv6", "uuid"];
const OPENAI_UNSUPPORTED = ["allOf", "not", "if", "then", "else", "dependentRequired", "dependentSchemas", "patternProperties", "unevaluatedProperties", "propertyNames", "minProperties", "maxProperties", "unevaluatedItems", "contains", "minContains", "maxContains", "uniqueItems", "minLength", "maxLength"];
const ANTHROPIC_UNSUPPORTED = ["minimum", "maximum", "exclusiveMinimum", "exclusiveMaximum", "multipleOf", "minLength", "maxLength", "maxItems", "uniqueItems", "patternProperties", "propertyNames", "minProperties", "maxProperties", "if", "then", "else", "not", "dependentRequired", "dependentSchemas", "contains"];
const GEMINI_SUPPORTED = new Set(["type", "format", "title", "description", "nullable", "enum", "maxItems", "minItems", "properties", "required", "minProperties", "maxProperties", "minLength", "maxLength", "pattern", "example", "anyOf", "propertyOrdering", "default", "items", "minimum", "maximum"]);

const isObj = (s) => s && typeof s === "object" && (s.type === "object" || (Array.isArray(s.type) && s.type.includes("object")) || (s.properties && !s.type));

// Visit every sub-schema with its JSON-pointer-ish location.
export function visit(schema, cb, path = "#", depth = 0, objDepth = 0) {
  if (!schema || typeof schema !== "object") return;
  cb(schema, path, depth, objDepth);
  const o = isObj(schema) ? objDepth + 1 : objDepth;
  for (const [k, v] of Object.entries(schema.properties || {})) visit(v, cb, path + "/properties/" + k, depth + 1, o);
  if (schema.items && !Array.isArray(schema.items)) visit(schema.items, cb, path + "/items", depth + 1, o);
  (Array.isArray(schema.items) ? schema.items : []).forEach((v, i) => visit(v, cb, path + "/items/" + i, depth + 1, o));
  (schema.prefixItems || []).forEach((v, i) => visit(v, cb, path + "/prefixItems/" + i, depth + 1, o));
  for (const k of ["anyOf", "oneOf", "allOf"]) (schema[k] || []).forEach((v, i) => visit(v, cb, path + "/" + k + "/" + i, depth + 1, o));
  if (schema.additionalProperties && typeof schema.additionalProperties === "object") visit(schema.additionalProperties, cb, path + "/additionalProperties", depth + 1, o);
  for (const defs of ["$defs", "definitions"]) for (const [k, v] of Object.entries(schema[defs] || {})) visit(v, cb, path + "/" + defs + "/" + k, depth + 1, 0);
}

function isRecursive(schema) {
  const defs = { ...(schema.$defs || {}), ...(schema.definitions || {}) };
  const refsIn = (s) => { const r = []; visit(s, (x) => { if (x.$ref) r.push(x.$ref); }); return r; };
  const graph = {}; for (const [k, v] of Object.entries(defs)) graph[k] = refsIn(v).map((r) => r.split("/").pop());
  const seen = new Set(), stack = new Set();
  const dfs = (n) => { if (stack.has(n)) return true; if (seen.has(n)) return false; seen.add(n); stack.add(n); for (const m of graph[n] || []) if (dfs(m)) return true; stack.delete(n); return false; };
  if (refsIn(schema).some((r) => r === "#")) return true;
  return Object.keys(graph).some(dfs);
}

export function lint(schema) {
  const issues = [];
  const add = (provider, rule, severity, path, message) => issues.push({ provider, rule, severity, path, message });
  if (!schema || typeof schema !== "object") { for (const p of PROVIDERS) add(p.id, "root-object", "error", "#", "Schema must be a JSON object"); return issues; }
  // root rules
  if (!isObj(schema)) { add("openai", "root-object", "error", "#", "Root must be type \"object\""); add("anthropic", "root-object", "error", "#", "Tool input_schema root must be type \"object\""); }
  if (schema.anyOf || schema.oneOf) add("openai", "root-anyof", "error", "#", "Root must not be anyOf/oneOf — wrap it in an object property");
  const recursive = isRecursive(schema);
  if (recursive) { add("anthropic", "recursive", "error", "#", "Recursive schemas are not supported in strict mode"); add("gemini", "recursive", "error", "#", "Recursive $ref cannot be inlined for responseSchema"); }
  let props = 0, enumVals = 0, maxObjDepth = 0;
  visit(schema, (s, path, depth, objDepth) => {
    maxObjDepth = Math.max(maxObjDepth, objDepth);
    if (s.properties) props += Object.keys(s.properties).length;
    if (s.enum) enumVals += s.enum.length;
    if (isObj(s)) {
      if (s.additionalProperties !== false) { add("openai", "additional-properties", "error", path, "Objects must set additionalProperties: false"); add("anthropic", "additional-properties", "error", path, "Strict mode requires additionalProperties: false"); }
      const req = new Set(s.required || []);
      const missing = Object.keys(s.properties || {}).filter((k) => !req.has(k));
      if (missing.length) add("openai", "all-required", "error", path, "All properties must be required (use a null union for optional): " + missing.join(", "));
      if (s.additionalProperties !== undefined && s.additionalProperties !== false) add("gemini", "unsupported-keyword", "warn", path, "additionalProperties is not supported by responseSchema");
      if (s.additionalProperties === false) add("gemini", "unsupported-keyword", "warn", path, "additionalProperties is ignored/rejected by responseSchema — remove it");
    }
    for (const k of OPENAI_UNSUPPORTED) if (k in s) add("openai", "unsupported-keyword", k === "minLength" || k === "maxLength" ? "warn" : "error", path, "\"" + k + "\" is not supported in strict mode");
    for (const k of ANTHROPIC_UNSUPPORTED) if (k in s) add("anthropic", "unsupported-keyword", "warn", path, "\"" + k + "\" is not enforced in strict mode (moved to description by SDKs)");
    if (s.minItems !== undefined && s.minItems > 1) add("anthropic", "unsupported-keyword", "warn", path, "minItems > 1 is not supported in strict mode");
    if (s.allOf) add("anthropic", "unsupported-keyword", "warn", path, "allOf is not supported — merge the sub-schemas");
    if (s.format && !OPENAI_FORMATS.includes(s.format)) add("openai", "format", "warn", path, "format \"" + s.format + "\" is not in the supported list");
    if (s.format && !ANTHROPIC_FORMATS.includes(s.format)) add("anthropic", "format", "warn", path, "format \"" + s.format + "\" is not supported");
    // Gemini
    if (s.$ref) add("gemini", "ref", "error", path, "$ref is not supported in responseSchema — inline the definition");
    if (Array.isArray(s.type)) add("gemini", "type-array", "error", path, "type arrays are not supported — use a single type + nullable: true");
    if ("const" in s) add("gemini", "const", "error", path, "const is not supported — use enum: [value]");
    if (s.oneOf) add("gemini", "oneOf", "error", path, "oneOf is not supported — use anyOf");
    if (s.allOf) add("gemini", "allOf", "error", path, "allOf is not supported — merge the sub-schemas");
    if (s.enum && s.enum.some((v) => typeof v !== "string")) add("gemini", "enum-strings", "warn", path, "enum values must be strings");
    if (s.format && (s.type === "string" || (Array.isArray(s.type) && s.type.includes("string"))) && !["enum", "date-time"].includes(s.format)) add("gemini", "format", "warn", path, "string format \"" + s.format + "\" is ignored (only date-time / enum)");
    for (const k of Object.keys(s)) if (!GEMINI_SUPPORTED.has(k) && !["$ref", "$defs", "definitions", "$schema", "$id", "oneOf", "allOf", "const", "additionalProperties"].includes(k)) add("gemini", "unsupported-keyword", "warn", path, "\"" + k + "\" is not part of the responseSchema subset");
  });
  if (props > 5000) add("openai", "limits", "error", "#", "More than 5000 object properties in total (" + props + ")");
  if (maxObjDepth > 10) add("openai", "limits", "error", "#", "More than 10 levels of object nesting (" + maxObjDepth + ")");
  if (enumVals > 1000) add("openai", "limits", "error", "#", "More than 1000 enum values in total (" + enumVals + ")");
  return dedupe(issues);
}

function dedupe(issues) { const seen = new Set(); return issues.filter((i) => { const k = i.provider + i.rule + i.path + i.message; if (seen.has(k)) return false; seen.add(k); return true; }); }

export function summarize(issues) {
  const out = {};
  for (const p of PROVIDERS) { const mine = issues.filter((i) => i.provider === p.id); out[p.id] = { errors: mine.filter((i) => i.severity === "error").length, warnings: mine.filter((i) => i.severity === "warn").length, ok: !mine.some((i) => i.severity === "error") }; }
  return out;
}

// ---------- auto-fix
const clone = (x) => JSON.parse(JSON.stringify(x));
function nullable(s) {
  if (s.$ref) return { anyOf: [s, { type: "null" }] };
  if (s.anyOf) return s.anyOf.some((x) => x.type === "null") ? s : { ...s, anyOf: [...s.anyOf, { type: "null" }] };
  const t = s.type;
  if (t === undefined) return { anyOf: [s, { type: "null" }] };
  const types = Array.isArray(t) ? t : [t];
  const out = { ...s, type: types.includes("null") ? types : [...types, "null"] };
  if (out.enum && !out.enum.includes(null)) out.enum = [...out.enum, null];
  return out;
}
function walkFix(s, fn) {
  if (!s || typeof s !== "object") return s;
  s = fn(s);
  if (s.properties) for (const k of Object.keys(s.properties)) s.properties[k] = walkFix(s.properties[k], fn);
  if (s.items && !Array.isArray(s.items)) s.items = walkFix(s.items, fn);
  for (const k of ["anyOf", "oneOf", "allOf"]) if (s[k]) s[k] = s[k].map((x) => walkFix(x, fn));
  for (const d of ["$defs", "definitions"]) if (s[d]) for (const k of Object.keys(s[d])) s[d][k] = walkFix(s[d][k], fn);
  return s;
}
const wrapRoot = (s) => ({ type: "object", properties: { result: s }, required: ["result"], additionalProperties: false });

export function fixFor(provider, schema) {
  let s = clone(schema);
  if (provider === "openai") {
    if (!isObj(s) || s.anyOf || s.oneOf) { const defs = { $defs: s.$defs, definitions: s.definitions }; delete s.$defs; delete s.definitions; s = { ...wrapRoot(s), ...(defs.$defs ? { $defs: defs.$defs } : {}), ...(defs.definitions ? { definitions: defs.definitions } : {}) }; }
    s = walkFix(s, (x) => {
      x = x.allOf ? mergeAllOf(x, s) : x;
      if (x.oneOf) { x.anyOf = x.oneOf; delete x.oneOf; }
      for (const k of OPENAI_UNSUPPORTED) delete x[k];
      if (x.format && !OPENAI_FORMATS.includes(x.format)) delete x.format;
      if (isObj(x)) {
        x.type = x.type || "object";
        const req = new Set(x.required || []);
        for (const k of Object.keys(x.properties || {})) if (!req.has(k)) x.properties[k] = nullable(x.properties[k]);
        x.required = Object.keys(x.properties || {});
        x.additionalProperties = false;
      }
      return x;
    });
  } else if (provider === "anthropic") {
    if (!isObj(s)) s = wrapRoot(s);
    s = walkFix(s, (x) => {
      x = x.allOf ? mergeAllOf(x, s) : x;
      for (const k of ANTHROPIC_UNSUPPORTED) delete x[k];
      if (x.minItems > 1) delete x.minItems;
      if (x.format && !ANTHROPIC_FORMATS.includes(x.format)) delete x.format;
      if (isObj(x)) { x.type = x.type || "object"; x.additionalProperties = false; }
      return x;
    });
  } else if (provider === "gemini") {
    const root = clone(schema);
    const inline = (x, depth = 0) => {
      if (!x || typeof x !== "object" || depth > 12) return x;
      if (x.$ref) { const r = resolveRef(x, root); const { $ref, ...rest } = x; x = { ...clone(r.$unresolved ? {} : r), ...rest }; delete x.$ref; }
      if (x.allOf) x = mergeAllOf(x, root);
      if (x.oneOf) { x.anyOf = x.oneOf; delete x.oneOf; }
      if (Array.isArray(x.type)) { const t = x.type.filter((y) => y !== "null"); if (x.type.includes("null")) x.nullable = true; x.type = t[0] || "string"; if (t.length > 1) { x.anyOf = t.map((y) => ({ type: y })); delete x.type; } }
      if ("const" in x) { x.enum = [String(x.const)]; if (!x.type) x.type = "string"; delete x.const; }
      if (x.enum) x.enum = x.enum.filter((v) => v !== null).map(String);
      if (x.format && x.type === "string" && !["enum", "date-time"].includes(x.format)) delete x.format;
      for (const k of Object.keys(x)) if (!GEMINI_SUPPORTED.has(k)) delete x[k];
      if (x.properties) for (const k of Object.keys(x.properties)) x.properties[k] = inline(x.properties[k], depth + 1);
      if (x.items) x.items = inline(x.items, depth + 1);
      if (x.anyOf) x.anyOf = x.anyOf.map((y) => inline(y, depth + 1)).map((y) => (y.type === "null" ? null : y)).filter(Boolean);
      return x;
    };
    s = inline(s);
  }
  return s;
}
