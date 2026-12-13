// Shared helpers: $ref resolution, type sets, sub-schema lookup, deep equality.
export function decodePointer(p) { return p.replace(/^#?\/?/, "").split("/").filter((x) => x !== "").map((s) => decodeURIComponent(s).replace(/~1/g, "/").replace(/~0/g, "~")); }

export function resolveRef(schema, root, seen = 0) {
  while (schema && typeof schema === "object" && typeof schema.$ref === "string" && seen++ < 32) {
    if (!schema.$ref.startsWith("#")) return { ...schema, $unresolved: schema.$ref };
    let t = root;
    for (const seg of decodePointer(schema.$ref)) t = t?.[seg];
    if (t === undefined) return { ...schema, $unresolved: schema.$ref };
    const { $ref, ...rest } = schema;
    schema = Object.keys(rest).length ? { ...t, ...rest } : t;
  }
  return schema;
}

export const ALL_TYPES = ["null", "boolean", "object", "array", "number", "string", "integer"];

export function typeSet(s) {
  if (s === true || s == null) return new Set(["null", "boolean", "object", "array", "number", "string"]);
  if (s === false) return new Set();
  let t = s.type;
  if (t == null) {
    if (s.enum) t = [...new Set(s.enum.map(typeOfValue))];
    else if ("const" in s) t = [typeOfValue(s.const)];
    else if (s.properties || s.required) t = ["object"];
    else if (s.items || s.prefixItems) t = ["array"];
    else return new Set(["null", "boolean", "object", "array", "number", "string"]);
  }
  const set = new Set(Array.isArray(t) ? t : [t]);
  if (s.nullable === true) set.add("null");
  return set;
}

export function typeOfValue(v) {
  if (v === null) return "null";
  if (Array.isArray(v)) return "array";
  if (typeof v === "number") return Number.isInteger(v) ? "integer" : "number";
  return typeof v;
}

export function accepts(set, t) { return set.has(t) || (t === "integer" && set.has("number")); }

export function deepEqual(a, b) {
  if (a === b) return true;
  if (typeof a !== typeof b || a === null || b === null || typeof a !== "object") return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a), kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  return ka.every((k) => deepEqual(a[k], b[k]));
}

export function mergeAllOf(s, root) {
  if (!s || !Array.isArray(s.allOf)) return s;
  const out = { ...s }; delete out.allOf;
  for (const part of s.allOf) {
    const p = mergeAllOf(resolveRef(part, root), root);
    if (!p || typeof p !== "object") continue;
    for (const [k, v] of Object.entries(p)) {
      if (k === "properties") out.properties = { ...(out.properties || {}), ...v };
      else if (k === "required") out.required = [...new Set([...(out.required || []), ...v])];
      else if (!(k in out)) out[k] = v;
    }
  }
  return out;
}

export function norm(s, root) { return mergeAllOf(resolveRef(s, root), root); }

// Walk to the sub-schema describing the value at path segs.
export function subschemaAt(schema, root, segs) {
  let s = norm(schema, root);
  for (const seg of segs) {
    if (!s || typeof s !== "object") return s;
    if (typeof seg === "number") s = norm(Array.isArray(s.prefixItems) && s.prefixItems[seg] ? s.prefixItems[seg] : s.items && !Array.isArray(s.items) ? s.items : Array.isArray(s.items) ? s.items[seg] : true, root);
    else s = norm(s.properties?.[seg] ?? (s.additionalProperties && typeof s.additionalProperties === "object" ? s.additionalProperties : true), root);
    if (s && (s.anyOf || s.oneOf) && !s.type && !s.properties) s = norm((s.anyOf || s.oneOf)[0], root);
  }
  return s;
}

export const pointer = (segs) => (segs.length ? "/" + segs.map((x) => String(x).replace(/~/g, "~0").replace(/\//g, "~1")).join("/") : "");
export const prettyPath = (segs) => (segs.length ? segs.map((x) => (typeof x === "number" ? "[" + x + "]" : "." + x)).join("").replace(/^\./, "") : "(root)");
