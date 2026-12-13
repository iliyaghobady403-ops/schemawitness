// Finds breaking changes between two schemas for the INPUT direction:
// a change is breaking when some value valid under "old" is invalid under "new".
import { norm, typeSet, accepts, deepEqual, prettyPath } from "./schema.js";

const T = (k, segs, msg, extra = {}) => ({ kind: k, segs, path: prettyPath(segs), message: msg, breaking: true, ...extra });
const NB = (k, segs, msg, extra = {}) => ({ kind: k, segs, path: prettyPath(segs), message: msg, breaking: false, ...extra });

const fmt = (v) => JSON.stringify(v);
const lowerBound = (s) => ({ v: s.minimum ?? (typeof s.exclusiveMinimum === "number" ? s.exclusiveMinimum : undefined), ex: typeof s.exclusiveMinimum === "number" || s.exclusiveMinimum === true });
const upperBound = (s) => ({ v: s.maximum ?? (typeof s.exclusiveMaximum === "number" ? s.exclusiveMaximum : undefined), ex: typeof s.exclusiveMaximum === "number" || s.exclusiveMaximum === true });

export function compareSchemas(oldS, newS, oldRoot = oldS, newRoot = newS, segs = [], out = [], seen = new Set(), depth = 0) {
  const a = norm(oldS, oldRoot), b = norm(newS, newRoot);
  if (depth > 24) return out;
  const key = segs.join("/") + "|" + (oldS?.$ref || "") + "|" + (newS?.$ref || "");
  if (seen.has(key)) return out; seen.add(key);
  if (b === false && a !== false) { out.push(T("removed", segs, "value is no longer allowed")); return out; }
  if (a === true || a == null || b === true || b == null || typeof a !== "object" || typeof b !== "object") {
    if ((a === true || a == null) && b && typeof b === "object" && Object.keys(b).length) out.push(T("constrained", segs, "previously unconstrained (any value allowed) — now must match a schema"));
    return out;
  }
  const ta = typeSet(a), tb = typeSet(b);
  const lost = [...ta].filter((t) => !accepts(tb, t) && !(t === "number" && tb.has("integer") && false));
  if (lost.length) out.push(T("type-narrowed", segs, "type narrowed: " + [...ta].join("|") + " → " + [...tb].join("|"), { lostTypes: lost }));
  const gained = [...tb].filter((t) => !accepts(ta, t));
  if (gained.length) out.push(NB("type-widened", segs, "type widened: now also accepts " + gained.join("|")));
  if (b.enum) {
    const removed = a.enum ? a.enum.filter((x) => !b.enum.some((y) => deepEqual(x, y))) : null;
    if (!a.enum) out.push(T("enum-added", segs, "now restricted to " + b.enum.map(fmt).join(", "), { allowed: b.enum }));
    else if (removed.length) out.push(T("enum-narrowed", segs, "enum values removed: " + removed.map(fmt).join(", "), { removed }));
    if (a.enum) { const added = b.enum.filter((x) => !a.enum.some((y) => deepEqual(x, y))); if (added.length) out.push(NB("enum-widened", segs, "enum values added: " + added.map(fmt).join(", "))); }
  }
  if ("const" in b && !("const" in a && deepEqual(a.const, b.const))) out.push(T("const-added", segs, "must now equal " + fmt(b.const), { value: b.const }));
  // numbers
  const la = lowerBound(a), lb = lowerBound(b);
  if (lb.v !== undefined && (la.v === undefined || lb.v > la.v || (lb.v === la.v && lb.ex && !la.ex))) out.push(T("minimum-raised", segs, "minimum raised: " + (la.v ?? "−∞") + " → " + (lb.ex ? ">" : "≥") + lb.v, { from: la, to: lb }));
  const ua = upperBound(a), ub = upperBound(b);
  if (ub.v !== undefined && (ua.v === undefined || ub.v < ua.v || (ub.v === ua.v && ub.ex && !ua.ex))) out.push(T("maximum-lowered", segs, "maximum lowered: " + (ua.v ?? "∞") + " → " + (ub.ex ? "<" : "≤") + ub.v, { from: ua, to: ub }));
  if (b.multipleOf && b.multipleOf !== a.multipleOf && !(a.multipleOf && a.multipleOf % b.multipleOf === 0)) out.push(T("multipleOf-added", segs, "must now be a multiple of " + b.multipleOf));
  // strings
  if (b.minLength !== undefined && b.minLength > (a.minLength ?? 0)) out.push(T("minLength-raised", segs, "minLength raised: " + (a.minLength ?? 0) + " → " + b.minLength));
  if (b.maxLength !== undefined && b.maxLength < (a.maxLength ?? Infinity)) out.push(T("maxLength-lowered", segs, "maxLength lowered: " + (a.maxLength ?? "∞") + " → " + b.maxLength));
  if (b.pattern && b.pattern !== a.pattern) out.push(T(a.pattern ? "pattern-changed" : "pattern-added", segs, (a.pattern ? "pattern changed: /" + a.pattern + "/ → " : "pattern added: ") + "/" + b.pattern + "/"));
  if (b.format && b.format !== a.format) out.push(T("format-added", segs, "format " + (a.format ? "changed " + a.format + " → " : "added: ") + b.format, { format: b.format }));
  // arrays
  if (b.minItems !== undefined && b.minItems > (a.minItems ?? 0)) out.push(T("minItems-raised", segs, "minItems raised: " + (a.minItems ?? 0) + " → " + b.minItems));
  if (b.maxItems !== undefined && b.maxItems < (a.maxItems ?? Infinity)) out.push(T("maxItems-lowered", segs, "maxItems lowered: " + (a.maxItems ?? "∞") + " → " + b.maxItems));
  if (b.uniqueItems && !a.uniqueItems) out.push(T("uniqueItems-added", segs, "items must now be unique"));
  if (a.items && b.items && !Array.isArray(a.items) && !Array.isArray(b.items)) compareSchemas(a.items, b.items, oldRoot, newRoot, [...segs, 0], out, seen, depth + 1);
  else if (!a.items && b.items && !Array.isArray(b.items) && (ta.has("array") || a.type === undefined)) compareSchemas(true, b.items, oldRoot, newRoot, [...segs, 0], out, seen, depth + 1);
  // objects
  if (accepts(tb, "object") || b.properties || b.required) {
    const ra = new Set(a.required || []);
    for (const r of b.required || []) if (!ra.has(r)) out.push(T("required-added", segs, "new required property \"" + r + "\"", { prop: r }));
    for (const r of ra) if (!(b.required || []).includes(r)) out.push(NB("required-removed", segs, "property \"" + r + "\" is now optional"));
    const pa = a.properties || {}, pb = b.properties || {};
    const closedB = b.additionalProperties === false, closedA = a.additionalProperties === false;
    for (const k of Object.keys(pa)) {
      if (k in pb) compareSchemas(pa[k], pb[k], oldRoot, newRoot, [...segs, k], out, seen, depth + 1);
      else if (closedB) out.push(T("property-removed", segs, "property \"" + k + "\" was removed and additionalProperties is false", { prop: k, propSchema: pa[k] }));
      else if (b.additionalProperties && typeof b.additionalProperties === "object") compareSchemas(pa[k], b.additionalProperties, oldRoot, newRoot, [...segs, k], out, seen, depth + 1);
      else out.push(NB("property-removed", segs, "property \"" + k + "\" removed (still allowed as an extra property)"));
    }
    for (const k of Object.keys(pb)) if (!(k in pa)) {
      if (!closedA) compareSchemas(a.additionalProperties && typeof a.additionalProperties === "object" ? a.additionalProperties : true, pb[k], oldRoot, newRoot, [...segs, k], out, seen, depth + 1);
      if (!(b.required || []).includes(k)) out.push(NB("property-added", segs, "new optional property \"" + k + "\""));
    }
    if (closedB && !closedA) out.push(T("additional-properties-closed", segs, "additionalProperties is now false — unknown keys are rejected"));
    if (b.maxProperties !== undefined && b.maxProperties < (a.maxProperties ?? Infinity)) out.push(T("maxProperties-lowered", segs, "maxProperties lowered to " + b.maxProperties));
  }
  if ((b.anyOf || b.oneOf || b.not || b.if) && !deepEqual([b.anyOf, b.oneOf, b.not, b.if], [a.anyOf, a.oneOf, a.not, a.if])) out.push(T("composition-changed", segs, "anyOf/oneOf/not/if changed — checked by bounded search", { fuzzOnly: true }));
  return out;
}

export function verdict(changes) {
  const b = changes.filter((c) => c.breaking).length;
  return b ? "major" : changes.length ? "minor" : "none";
}
