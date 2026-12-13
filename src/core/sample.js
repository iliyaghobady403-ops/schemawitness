// Generates a minimal instance that is valid for a schema (required properties only).
import { norm, typeSet, deepEqual } from "./schema.js";
import { genFromRegex } from "./regexgen.js";
import { validate } from "./validate.js";

const FORMAT_SAMPLES = { email: "dev@example.com", date: "2026-01-15", "date-time": "2026-01-15T10:30:00Z", time: "10:30:00Z", uri: "https://example.com", url: "https://example.com", uuid: "3f2a1c4e-9b8e-4d6a-8c1f-0a1b2c3d4e5f", ipv4: "192.168.0.1", ipv6: "::1", hostname: "example.com", duration: "P1D" };

export function sampleString(s) {
  let v = s.format && FORMAT_SAMPLES[s.format] ? FORMAT_SAMPLES[s.format] : s.pattern ? genFromRegex(s.pattern) ?? "a" : "example";
  const min = s.minLength ?? 0, max = s.maxLength ?? Infinity;
  if ([...v].length < min) { const pad = s.pattern ? null : "x".repeat(min - [...v].length); v = pad !== null ? v + pad : genFromRegex(s.pattern, "max") ?? v; }
  if ([...v].length > max) v = [...v].slice(0, max).join("");
  return v;
}

export function sampleNumber(s, integer) {
  let lo = s.minimum ?? (typeof s.exclusiveMinimum === "number" ? s.exclusiveMinimum + (integer ? 1 : 0.5) : 0);
  if (s.exclusiveMinimum === true && s.minimum !== undefined) lo = s.minimum + (integer ? 1 : 0.5);
  let hi = s.maximum ?? (typeof s.exclusiveMaximum === "number" ? s.exclusiveMaximum - (integer ? 1 : 0.5) : Infinity);
  if (s.exclusiveMaximum === true && s.maximum !== undefined) hi = s.maximum - (integer ? 1 : 0.5);
  let v = Math.max(lo, Math.min(hi, lo > 0 ? lo : 1));
  if (integer) v = Math.ceil(v);
  if (s.multipleOf) v = Math.ceil(v / s.multipleOf) * s.multipleOf;
  return v;
}

export function sampleValid(schema, root, depth = 0, preferType = null) {
  const s = norm(schema, root);
  if (s === true || s == null) return "x";
  if (s === false) return undefined;
  if ("const" in s) return s.const;
  if (s.enum) return s.enum[0];
  if (s.default !== undefined && validate(s, s.default, root).length === 0) return s.default;
  if ((s.anyOf || s.oneOf) && !s.type) return sampleValid((s.anyOf || s.oneOf)[0], root, depth + 1);
  const types = [...typeSet(s)];
  const order = ["object", "string", "integer", "number", "boolean", "array", "null"];
  const t = preferType && types.includes(preferType) ? preferType : order.find((x) => types.includes(x)) || types[0];
  if (depth > 12) return t === "object" ? {} : t === "array" ? [] : null;
  switch (t) {
    case "object": {
      const o = {};
      for (const k of s.required || []) { const sub = s.properties?.[k] ?? (typeof s.additionalProperties === "object" ? s.additionalProperties : true); o[k] = sampleValid(sub, root, depth + 1); }
      for (let n = Object.keys(o).length; n < (s.minProperties ?? 0); n++) { const k = Object.keys(s.properties || {}).find((x) => !(x in o)) || "key" + n; o[k] = sampleValid(s.properties?.[k] ?? true, root, depth + 1); }
      return o;
    }
    case "array": {
      const n = s.minItems ?? 0; const out = [];
      for (let i = 0; i < n; i++) {
        const sub = Array.isArray(s.prefixItems) && s.prefixItems[i] ? s.prefixItems[i] : s.items && !Array.isArray(s.items) ? s.items : true;
        let v = sampleValid(sub, root, depth + 1);
        if (s.uniqueItems && out.some((x) => deepEqual(x, v))) { const it = norm(sub, root) || {}; v = typeof v === "number" ? v + (it.multipleOf || 1) * i : typeof v === "string" ? v + i : v; }
        out.push(v);
      }
      return out;
    }
    case "string": return sampleString(s);
    case "integer": return sampleNumber(s, true);
    case "number": return sampleNumber(s, false);
    case "boolean": return true;
    default: return null;
  }
}
