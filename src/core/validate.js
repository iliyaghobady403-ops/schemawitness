// A compact JSON Schema validator (draft 2020-12 / 2019-09 / 07 / 04 + OpenAPI 3.0 "nullable").
import { resolveRef, typeOfValue, deepEqual, pointer } from "./schema.js";

const FORMATS = {
  email: /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/,
  date: /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/,
  "date-time": /^\d{4}-\d{2}-\d{2}[Tt ]\d{2}:\d{2}:\d{2}(\.\d+)?([Zz]|[+-]\d{2}:\d{2})$/,
  time: /^\d{2}:\d{2}:\d{2}(\.\d+)?([Zz]|[+-]\d{2}:\d{2})?$/,
  uri: /^[a-zA-Z][a-zA-Z0-9+.-]*:[^\s]*$/,
  url: /^https?:\/\/[^\s/$.?#].[^\s]*$/,
  uuid: /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/,
  ipv4: /^((25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)$/,
  ipv6: /^[0-9a-fA-F:]+$/,
  hostname: /^(?=.{1,253}$)([a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)(\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$/,
  duration: /^P(?!$)(\d+Y)?(\d+M)?(\d+W)?(\d+D)?(T(?=\d)(\d+H)?(\d+M)?(\d+(\.\d+)?S)?)?$/,
};
export const KNOWN_FORMATS = Object.keys(FORMATS);
const reCache = new Map();
function re(p) { if (!reCache.has(p)) { try { reCache.set(p, new RegExp(p, "u")); } catch { try { reCache.set(p, new RegExp(p)); } catch { reCache.set(p, null); } } } return reCache.get(p); }
const len = (s) => [...s].length;
const isType = (v, t) => t === "integer" ? Number.isInteger(v) : t === "number" ? typeof v === "number" && isFinite(v) : t === "null" ? v === null : t === "array" ? Array.isArray(v) : t === "object" ? v !== null && typeof v === "object" && !Array.isArray(v) : typeof v === t;

export function validate(schema, data, root = schema, opts = {}) {
  const errors = [];
  walk(schema, data, [], root, errors, opts, 0);
  return errors;
}
export const isValid = (schema, data, root) => validate(schema, data, root).length === 0;

function walk(s, v, path, root, errors, opts, depth) {
  if (depth > 64) return;
  if (s === true || s === undefined) return;
  if (s === false) { errors.push({ path: pointer(path), keyword: "false", message: "no value is allowed here" }); return; }
  s = resolveRef(s, root);
  if (s.$unresolved) return;
  const err = (keyword, message, p = path) => errors.push({ path: pointer(p), keyword, message });
  if (s.nullable === true && v === null) return;
  if (s.type !== undefined) {
    const types = Array.isArray(s.type) ? s.type : [s.type];
    if (!types.some((t) => isType(v, t))) { err("type", "must be " + types.join(" or ") + " (got " + typeOfValue(v) + ")"); return; }
  }
  if (s.enum && !s.enum.some((e) => deepEqual(e, v))) err("enum", "must be one of " + s.enum.map((x) => JSON.stringify(x)).join(", ") + " (got " + JSON.stringify(v) + ")");
  if ("const" in s && !deepEqual(s.const, v)) err("const", "must equal " + JSON.stringify(s.const));
  if (typeof v === "number") {
    if (s.minimum !== undefined && (s.exclusiveMinimum === true ? v <= s.minimum : v < s.minimum)) err("minimum", "must be " + (s.exclusiveMinimum === true ? "> " : ">= ") + s.minimum + " (got " + v + ")");
    if (s.maximum !== undefined && (s.exclusiveMaximum === true ? v >= s.maximum : v > s.maximum)) err("maximum", "must be " + (s.exclusiveMaximum === true ? "< " : "<= ") + s.maximum + " (got " + v + ")");
    if (typeof s.exclusiveMinimum === "number" && v <= s.exclusiveMinimum) err("exclusiveMinimum", "must be > " + s.exclusiveMinimum + " (got " + v + ")");
    if (typeof s.exclusiveMaximum === "number" && v >= s.exclusiveMaximum) err("exclusiveMaximum", "must be < " + s.exclusiveMaximum + " (got " + v + ")");
    if (s.multipleOf && Math.abs(v / s.multipleOf - Math.round(v / s.multipleOf)) > 1e-9) err("multipleOf", "must be a multiple of " + s.multipleOf);
  }
  if (typeof v === "string") {
    if (s.minLength !== undefined && len(v) < s.minLength) err("minLength", "must have at least " + s.minLength + " characters (got " + len(v) + ")");
    if (s.maxLength !== undefined && len(v) > s.maxLength) err("maxLength", "must have at most " + s.maxLength + " characters (got " + len(v) + ")");
    if (s.pattern) { const r = re(s.pattern); if (r && !r.test(v)) err("pattern", "must match pattern " + s.pattern); }
    if (s.format && FORMATS[s.format] && opts.formats !== false && !FORMATS[s.format].test(v)) err("format", "must be a valid " + s.format);
  }
  if (Array.isArray(v)) {
    if (s.minItems !== undefined && v.length < s.minItems) err("minItems", "must have at least " + s.minItems + " items (got " + v.length + ")");
    if (s.maxItems !== undefined && v.length > s.maxItems) err("maxItems", "must have at most " + s.maxItems + " items (got " + v.length + ")");
    if (s.uniqueItems && v.some((x, i) => v.findIndex((y) => deepEqual(x, y)) !== i)) err("uniqueItems", "items must be unique");
    const tuple = Array.isArray(s.prefixItems) ? s.prefixItems : Array.isArray(s.items) ? s.items : null;
    const rest = Array.isArray(s.prefixItems) ? s.items : Array.isArray(s.items) ? s.additionalItems : s.items;
    v.forEach((x, i) => { const sub = tuple && i < tuple.length ? tuple[i] : rest; if (sub !== undefined) walk(sub, x, [...path, i], root, errors, opts, depth + 1); });
    if (s.contains !== undefined) { const n = v.filter((x) => validate(s.contains, x, root, opts).length === 0).length; if (n < (s.minContains ?? 1)) err("contains", "must contain at least " + (s.minContains ?? 1) + " matching item(s)"); if (s.maxContains !== undefined && n > s.maxContains) err("maxContains", "must contain at most " + s.maxContains + " matching item(s)"); }
  }
  if (isType(v, "object")) {
    const keys = Object.keys(v);
    for (const r of s.required || []) if (!(r in v)) err("required", "missing required property \"" + r + "\"", [...path, r]);
    if (s.minProperties !== undefined && keys.length < s.minProperties) err("minProperties", "must have at least " + s.minProperties + " properties");
    if (s.maxProperties !== undefined && keys.length > s.maxProperties) err("maxProperties", "must have at most " + s.maxProperties + " properties");
    for (const [k, deps] of Object.entries(s.dependentRequired || {})) if (k in v) for (const d of deps) if (!(d in v)) err("dependentRequired", "\"" + d + "\" is required when \"" + k + "\" is present");
    const props = s.properties || {};
    const pats = Object.entries(s.patternProperties || {}).map(([p, sub]) => [re(p), sub]);
    for (const k of keys) {
      let matched = false;
      if (k in props) { matched = true; walk(props[k], v[k], [...path, k], root, errors, opts, depth + 1); }
      for (const [r, sub] of pats) if (r && r.test(k)) { matched = true; walk(sub, v[k], [...path, k], root, errors, opts, depth + 1); }
      if (!matched && s.additionalProperties !== undefined) {
        if (s.additionalProperties === false) err("additionalProperties", "unexpected property \"" + k + "\" (additionalProperties: false)", [...path, k]);
        else walk(s.additionalProperties, v[k], [...path, k], root, errors, opts, depth + 1);
      }
      if (s.propertyNames) { const pe = validate(s.propertyNames, k, root, opts); if (pe.length) err("propertyNames", "property name \"" + k + "\" is invalid"); }
    }
  }
  if (s.allOf) for (const sub of s.allOf) walk(sub, v, path, root, errors, opts, depth + 1);
  if (s.anyOf && !s.anyOf.some((sub) => validate(sub, v, root, opts).length === 0)) err("anyOf", "must match at least one schema in anyOf");
  if (s.oneOf) { const n = s.oneOf.filter((sub) => validate(sub, v, root, opts).length === 0).length; if (n !== 1) err("oneOf", "must match exactly one schema in oneOf (matched " + n + ")"); }
  if (s.not && validate(s.not, v, root, opts).length === 0) err("not", "must NOT match the schema in \"not\"");
  if (s.if !== undefined) { const ok = validate(s.if, v, root, opts).length === 0; if (ok && s.then !== undefined) walk(s.then, v, path, root, errors, opts, depth + 1); if (!ok && s.else !== undefined) walk(s.else, v, path, root, errors, opts, depth + 1); }
}
