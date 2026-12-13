// OpenAPI 3.x / Swagger 2 support: compare request bodies (input direction) and
// 2xx responses (output direction: new server payloads that old clients reject).
import { prove } from "./witness.js";

const METHODS = ["get", "put", "post", "patch", "delete", "options", "head"];
export const isOpenAPI = (d) => d && typeof d === "object" && (typeof d.openapi === "string" || typeof d.swagger === "string");

function jsonSchemaOf(content) {
  if (!content) return null;
  const key = Object.keys(content).find((k) => /json/.test(k)) || Object.keys(content)[0];
  return content[key]?.schema || null;
}

export function targets(doc) {
  if (!isOpenAPI(doc)) return [{ name: "schema", direction: "request", schema: doc }];
  const out = [];
  for (const [p, item] of Object.entries(doc.paths || {})) for (const m of METHODS) {
    const op = item?.[m]; if (!op) continue;
    const id = m.toUpperCase() + " " + p;
    const body = op.requestBody ? jsonSchemaOf(op.requestBody.content) : (op.parameters || []).find((x) => x.in === "body")?.schema;
    if (body) out.push({ name: id + " · request", direction: "request", schema: body });
    for (const [code, r] of Object.entries(op.responses || {})) if (/^2/.test(code)) { const s = r.content ? jsonSchemaOf(r.content) : r.schema; if (s) out.push({ name: id + " · " + code + " response", direction: "response", schema: s }); }
  }
  if (!out.length) for (const [n, s] of Object.entries(doc.components?.schemas || doc.definitions || {})) out.push({ name: n, direction: "request", schema: s });
  return out;
}

export function analyzeDocs(v1, v2) {
  const t1 = targets(v1), t2 = targets(v2);
  const results = [];
  for (const a of t1) {
    const b = t2.find((x) => x.name === a.name);
    if (!b) { results.push({ name: a.name, direction: a.direction, removed: true, breaking: [{ kind: "operation-removed", segs: [], path: "(operation)", message: a.name + " was removed in v2", breaking: true, witness: { status: "n/a" } }], nonBreaking: [] }); continue; }
    const r = a.direction === "request" ? prove(a.schema, b.schema, v1, v2) : prove(b.schema, a.schema, v2, v1);
    results.push({ name: a.name, direction: a.direction, oldSchema: a.direction === "request" ? a.schema : b.schema, newSchema: a.direction === "request" ? b.schema : a.schema, oldRoot: a.direction === "request" ? v1 : v2, newRoot: a.direction === "request" ? v2 : v1, ...r });
  }
  for (const b of t2) if (!t1.some((x) => x.name === b.name)) results.push({ name: b.name, direction: b.direction, added: true, breaking: [], nonBreaking: [{ kind: "operation-added", path: "(operation)", message: b.name + " added", breaking: false }] });
  return results;
}
