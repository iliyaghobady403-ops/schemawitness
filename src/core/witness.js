// Bounded witness generator: concrete payloads ACCEPTED by the old schema and REJECTED by the new one.
import { validate } from "./validate.js";
import { sampleValid, sampleString } from "./sample.js";
import { subschemaAt, norm, typeSet, prettyPath, deepEqual, pointer } from "./schema.js";
import { compareSchemas } from "./diff.js";

const clone = (x) => (x === undefined ? undefined : JSON.parse(JSON.stringify(x)));

export function setPath(base, segs, value, oldS, oldRoot, remove = false) {
  if (!segs.length) return value;
  const root = clone(base) ?? {};
  let cur = root;
  for (let i = 0; i < segs.length; i++) {
    const k = segs[i];
    if (i === segs.length - 1) { if (remove) delete cur[k]; else cur[k] = value; break; }
    const nextIsIdx = typeof segs[i + 1] === "number";
    if (cur[k] === null || typeof cur[k] !== "object") {
      const sub = subschemaAt(oldS, oldRoot, segs.slice(0, i + 1));
      let v = sampleValid(sub, oldRoot, 0, nextIsIdx ? "array" : "object");
      if (v === null || typeof v !== "object") v = nextIsIdx ? [] : {};
      cur[k] = v;
    }
    if (nextIsIdx) { const itemS = subschemaAt(oldS, oldRoot, segs.slice(0, i + 2)); while (cur[k].length <= segs[i + 1]) cur[k].push(sampleValid(itemS, oldRoot)); }
    cur = cur[k];
  }
  return root;
}

export function getPath(obj, segs) { let c = obj; for (const k of segs) { if (c == null) return undefined; c = c[k]; } return c; }

const GENERIC = [null, true, false, 0, -1, 1, 1.5, 17, 100, 1e6, "", "a", "legacy", "NOT VALID!", "x".repeat(300), [], [1, 1], {}, { unexpected_field: 1 }];

function valueCandidates(c, sub, subNew, root) {
  const s0 = typeof sampleValid(sub, root) === "string" ? sampleValid(sub, root) : sampleString(sub || {});
  const isInt = typeSet(sub || {}).has("integer") && !typeSet(sub || {}).has("number");
  switch (c.kind) {
    case "type-narrowed": return c.lostTypes.flatMap((t) => [sampleValid(sub, root, 0, t), t === "null" ? null : t === "number" ? 1.5 : t === "integer" ? 1 : t === "string" ? "text" : t === "boolean" ? true : t === "array" ? [] : {}]);
    case "enum-narrowed": return c.removed;
    case "enum-added": return [sampleValid(sub, root), "legacy", "other", "unknown", 0, 1, true, s0 + "_x"];
    case "const-added": return [sampleValid(sub, root), s0 + "_x", 0, 1, false, "other"];
    case "minimum-raised": { const v = c.to.v; return isInt ? [c.to.ex ? v : v - 1, v - 1] : [c.to.ex ? v : v - 0.5, v - 1, v - 0.01]; }
    case "maximum-lowered": { const v = c.to.v; return isInt ? [c.to.ex ? v : v + 1, v + 1] : [c.to.ex ? v : v + 0.5, v + 1, v + 0.01]; }
    case "multipleOf-added": return [1, 3, 7, 0.5, 1.5, 11, 13];
    case "minLength-raised": { const n = Math.max(0, (subNew.minLength ?? 1) - 1); return [[...s0].slice(0, n).join(""), "a".repeat(n), s0.padEnd(n, "a").slice(0, n)]; }
    case "maxLength-lowered": { const n = (subNew.maxLength ?? 0) + 1; return [s0.padEnd(n, "x"), "a".repeat(n), (s0 + " ").repeat(n).slice(0, n)]; }
    case "pattern-added": case "pattern-changed": return [s0, s0 + "!", s0.toUpperCase(), s0.toLowerCase(), "x", "", "INVALID value", "123", "abc", "a-b_c", "hello world", s0 + " ", "12345-6789", "AB12"];
    case "format-added": return ["not-a-valid-" + c.format, "example", "", "123", s0 + " x"];
    case "minItems-raised": { const it = sampleValid(subschemaAt(sub, root, [0]), root); return [Array.from({ length: Math.max(0, (subNew.minItems ?? 1) - 1) }, () => clone(it))]; }
    case "maxItems-lowered": { const itS = subschemaAt(sub, root, [0]); const it = sampleValid(itS, root); return [Array.from({ length: (subNew.maxItems ?? 0) + 1 }, (_, i) => (typeof it === "string" ? it + i : typeof it === "number" ? it + i : clone(it)))]; }
    case "uniqueItems-added": { const it = sampleValid(subschemaAt(sub, root, [0]), root); return [[clone(it), clone(it)]]; }
    default: return [sampleValid(sub, root), ...GENERIC];
  }
}

// A base payload valid under old AND as close as possible to valid under new, so each witness
// is rejected for exactly one reason ("isolated").
export function isolatedBase(oldS, newS, oldRoot = oldS, newRoot = newS) {
  const a = sampleValid(oldS, oldRoot), b = sampleValid(newS, newRoot);
  if (b !== undefined && !validate(oldS, b, oldRoot).length) return b;
  if (a && b && typeof a === "object" && typeof b === "object" && !Array.isArray(a) && !Array.isArray(b)) {
    const m = { ...a };
    for (const [k, v] of Object.entries(b)) { const t = { ...m, [k]: v }; if (!validate(oldS, t, oldRoot).length) m[k] = v; }
    return m;
  }
  return a;
}

export function related(e, c) {
  const p = pointer(c.segs);
  return e.path === p || e.path.startsWith(p + "/") || p === "";
}

export function witnessFor(c, oldS, newS, oldRoot = oldS, newRoot = newS, budget = 160, baseIn) {
  const base = baseIn !== undefined ? baseIn : isolatedBase(oldS, newS, oldRoot, newRoot);
  const sub = subschemaAt(oldS, oldRoot, c.segs), subNew = subschemaAt(newS, newRoot, c.segs);
  const payloads = [];
  const objAt = () => { const cur = getPath(base, c.segs); return cur && typeof cur === "object" && !Array.isArray(cur) ? clone(cur) : (() => { const v = sampleValid(sub, oldRoot, 0, "object"); return v && typeof v === "object" ? v : {}; })(); };
  if (c.kind === "required-added") { const o = objAt(); delete o[c.prop]; payloads.push(setPath(base, c.segs, o, oldS, oldRoot)); }
  else if (c.kind === "property-removed") { const o = objAt(); o[c.prop] = sampleValid(c.propSchema, oldRoot); payloads.push(setPath(base, c.segs, o, oldS, oldRoot)); }
  else if (c.kind === "additional-properties-closed") { const o = objAt(); o.unexpected_field = "surprise"; payloads.push(setPath(base, c.segs, o, oldS, oldRoot)); }
  else if (c.kind === "maxProperties-lowered") { const o = objAt(); for (let i = 0; i < (subNew.maxProperties ?? 0) + 1; i++) if (!(("extra_" + i) in o)) o["extra_" + i] = "x"; payloads.push(setPath(base, c.segs, o, oldS, oldRoot)); }
  else for (const v of valueCandidates(c, sub, subNew, oldRoot)) payloads.push(setPath(base, c.segs, v, oldS, oldRoot));
  for (const v of [...(sub?.enum || []), ...GENERIC]) payloads.push(setPath(base, c.segs, v, oldS, oldRoot));
  let tries = 0, loose = null;
  for (const p of payloads) {
    if (tries++ > budget) break;
    if (p === undefined) continue;
    if (validate(oldS, p, oldRoot).length) continue;
    const en = validate(newS, p, newRoot);
    if (!en.length) continue;
    const mine = en.filter((e) => related(e, c));
    if (mine.length === en.length) return { status: "verified", isolated: true, payload: p, newErrors: en, reason: mine[0], tries };
    if (!loose && mine.length) loose = { status: "verified", isolated: false, payload: p, newErrors: en, reason: mine[0], tries };
  }
  return loose || { status: "unproven", payload: base, newErrors: [], tries };
}

// Enumerate value paths (all declared properties, depth-limited) for the bounded search.
function paths(s, root, segs = [], out = [], depth = 0) {
  const n = norm(s, root);
  if (!n || typeof n !== "object" || depth > 4 || out.length > 80) return out;
  if (segs.length) out.push(segs);
  for (const [k, v] of Object.entries(n.properties || {})) paths(v, root, [...segs, k], out, depth + 1);
  if (n.items && !Array.isArray(n.items)) paths(n.items, root, [...segs, 0], out, depth + 1);
  return out;
}

export function boundedSearch(oldS, newS, oldRoot = oldS, newRoot = newS, { budget = 800, skip = new Set(), base = isolatedBase(oldS, newS, oldRoot, newRoot), explained = () => false } = {}) {
  const found = []; let n = 0;
  const vals = (sub) => [sampleValid(sub, oldRoot), ...(norm(sub, oldRoot)?.enum || []), ...GENERIC];
  for (const segs of [[], ...paths(oldS, oldRoot)]) {
    const key = prettyPath(segs); if (skip.has(key)) continue;
    const sub = subschemaAt(oldS, oldRoot, segs);
    for (const v of vals(sub)) {
      if (n++ > budget) return found;
      const p = setPath(base, segs, v, oldS, oldRoot);
      if (validate(oldS, p, oldRoot).length) continue;
      const en = validate(newS, p, newRoot);
      if (en.length && !en.every(explained)) { found.push({ kind: "search", segs, path: key, message: "bounded search found a rejected payload", breaking: true, witness: { status: "verified", payload: p, newErrors: en, reason: en[0] } }); break; }
    }
  }
  return found;
}

export function prove(oldS, newS, oldRoot = oldS, newRoot = newS) {
  const changes = compareSchemas(oldS, newS, oldRoot, newRoot);
  const breaking = changes.filter((c) => c.breaking);
  const base = isolatedBase(oldS, newS, oldRoot, newRoot);
  for (const c of breaking) c.witness = witnessFor(c, oldS, newS, oldRoot, newRoot, 160, base);
  const proven = breaking.filter((c) => c.witness.status === "verified");
  const covered = new Set(proven.map((c) => c.path));
  const explained = (e) => proven.some((c) => c.segs.length && related(e, c)) || proven.some((c) => c.kind === "required-added" && e.keyword === "required" && e.path === pointer([...c.segs, c.prop]));
  const extra = boundedSearch(oldS, newS, oldRoot, newRoot, { skip: covered, base, explained });
  // drop composition/fuzz-only placeholders that the search proved
  return { changes, breaking: [...breaking, ...extra], nonBreaking: changes.filter((c) => !c.breaking) };
}

export function recheck(oldS, newS, payload, oldRoot = oldS, newRoot = newS) {
  return { old: validate(oldS, payload, oldRoot), new: validate(newS, payload, newRoot) };
}
