// Generates a short string matching a (simple) regex: classes, groups, alternation, quantifiers.
export function genFromRegex(pattern, prefer = "min") {
  let i = 0;
  const P = pattern;
  function parseAlt() { const alts = [parseSeq()]; while (P[i] === "|") { i++; alts.push(parseSeq()); } return { t: "alt", alts }; }
  function parseSeq() {
    const items = [];
    while (i < P.length && P[i] !== "|" && P[i] !== ")") {
      let atom = parseAtom(); if (!atom) continue;
      const q = parseQuant(); items.push(q ? { t: "rep", atom, ...q } : atom);
    }
    return { t: "seq", items };
  }
  function parseQuant() {
    const c = P[i]; let q = null;
    if (c === "*") { i++; q = { min: 0, max: 3 }; } else if (c === "+") { i++; q = { min: 1, max: 4 }; } else if (c === "?") { i++; q = { min: 0, max: 1 }; }
    else if (c === "{") { const m = P.slice(i).match(/^\{(\d+)(,(\d*))?\}/); if (m) { i += m[0].length; q = { min: +m[1], max: m[2] ? (m[3] ? +m[3] : +m[1] + 3) : +m[1] }; } }
    if (q && P[i] === "?") i++;
    return q;
  }
  const CLS = { d: "0123456789", w: "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_", s: " ", D: "aB_-", W: "-_. ", S: "a" };
  function parseAtom() {
    const c = P[i++];
    if (c === "^" || c === "$") return null;
    if (c === "(") { if (P[i] === "?") { if (P[i + 1] === ":") i += 2; else if (P[i + 1] === "<" && P[i + 2] !== "=" && P[i + 2] !== "!") { i = P.indexOf(">", i) + 1; } else { let d = 1; while (i < P.length && d) { if (P[i] === "(") d++; if (P[i] === ")") d--; i++; } return null; } } const g = parseAlt(); i++; return g; }
    if (c === "[") {
      let neg = false, set = ""; if (P[i] === "^") { neg = true; i++; }
      let first = true;
      while (i < P.length && (P[i] !== "]" || first)) {
        first = false; let a = P[i++];
        if (a === "\\") { const e = P[i++]; if (CLS[e]) { set += CLS[e]; continue; } a = e === "n" ? "\n" : e === "t" ? "\t" : e; }
        if (P[i] === "-" && P[i + 1] && P[i + 1] !== "]") { const b = P[i + 1] === "\\" ? P[i + 2] : P[i + 1]; i += P[i + 1] === "\\" ? 3 : 2; for (let k = a.charCodeAt(0); k <= b.charCodeAt(0) && set.length < 200; k++) set += String.fromCharCode(k); }
        else set += a;
      }
      i++;
      if (neg) { const pool = "abcxyzABC0123_-"; const ok = [...pool].filter((ch) => !set.includes(ch)); return { t: "lit", v: ok[0] || "~" }; }
      return { t: "set", v: set };
    }
    if (c === "\\") { const e = P[i++]; if (CLS[e]) return { t: "set", v: CLS[e] }; if (e === "b" || e === "B") return null; if (e === "u") { const h = P.slice(i, i + 4); i += 4; return { t: "lit", v: String.fromCharCode(parseInt(h, 16)) }; } return { t: "lit", v: e === "n" ? "\n" : e === "t" ? "\t" : e }; }
    if (c === ".") return { t: "set", v: "a" };
    return { t: "lit", v: c };
  }
  function gen(n, k = 0) {
    if (n.t === "lit") return n.v;
    if (n.t === "set") return n.v[(k * 7) % n.v.length] || "";
    if (n.t === "seq") return n.items.map((x, j) => gen(x, k + j)).join("");
    if (n.t === "alt") return gen(n.alts[prefer === "min" ? 0 : n.alts.length - 1], k);
    if (n.t === "rep") { const c = prefer === "min" ? Math.max(n.min, n.min === 0 ? 0 : n.min) : n.max; let s = ""; for (let r = 0; r < c; r++) s += gen(n.atom, k + r); return s; }
    return "";
  }
  try {
    const ast = parseAlt();
    for (const v of [gen(ast), gen(ast, 3)]) { if (new RegExp(pattern, "u").test(v)) return v; }
    const pad = gen(ast) + "a";
    if (new RegExp(pattern, "u").test(pad)) return pad;
  } catch {}
  return null;
}
