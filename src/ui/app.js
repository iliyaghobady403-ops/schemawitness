import { analyzeDocs, targets, isOpenAPI } from "../core/openapi.js";
import { recheck } from "../core/witness.js";
import { lint, summarize, fixFor, PROVIDERS } from "../core/llmlint.js";
import { witnessList, vitest, pytest, markdownReport } from "../core/export.js";
import { resolveRef } from "../core/schema.js";
import { PRESETS } from "../core/presets.js";
import { toast, download, copy, palette, helpDialog, isTyping, initTheme, esc } from "./kit.js";

const $ = (s) => document.querySelector(s);
const S = { tab: "breaking", preset: null, v1: null, v2: null, groups: [], err: {}, lintTarget: 0, provider: "openai", exp: "vitest", openInto: "v1" };
const pretty = (o) => JSON.stringify(o, null, 2);

function setEditors(v1, v2, preset = null, tab = null) {
  $("#v1").value = typeof v1 === "string" ? v1 : pretty(v1);
  $("#v2").value = typeof v2 === "string" ? v2 : pretty(v2);
  S.preset = preset; if (tab) S.tab = tab; S.lintTarget = 0;
  if (preset) history.replaceState(null, "", "#" + preset);
  analyze();
}

function parse(id) {
  try { const v = JSON.parse($("#" + id).value); S.err[id] = null; $("#" + id + "st").innerHTML = '<span class="jok">● valid JSON</span>' + (isOpenAPI(v) ? " · OpenAPI " + esc(v.openapi || v.swagger) : v && v.$schema ? " · " + esc(String(v.$schema).replace(/^https?:\/\/json-schema\.org\//, "").replace(/\/schema#?$/, "")) : ""); return v; }
  catch (e) { S.err[id] = e.message; $("#" + id + "st").innerHTML = '<span class="jbad">● ' + esc(e.message.slice(0, 60)) + "</span>"; return undefined; }
}

function analyze() {
  S.v1 = parse("v1"); S.v2 = parse("v2");
  if (S.v1 !== undefined && S.v2 !== undefined) {
    try { S.groups = analyzeDocs(S.v1, S.v2); } catch (e) { S.groups = []; console.warn(e); }
  }
  render();
}

const allBreaking = () => S.groups.flatMap((g) => g.breaking.map((c) => ({ g, c })));
const verdictOf = () => (allBreaking().length ? "major" : S.groups.some((g) => g.nonBreaking.length) ? "minor" : "none");

function lintSchema() {
  if (S.v2 === undefined) return null;
  const ts = targets(S.v2); const t = ts[Math.min(S.lintTarget, ts.length - 1)] || ts[0];
  const schema = isOpenAPI(S.v2) ? resolveRef(t.schema, S.v2) : t.schema;
  return { ts, t, schema, issues: lint(schema) };
}

function render() {
  document.querySelectorAll("#tabs [data-tab]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.tab === S.tab));
  $("#presets").innerHTML = PRESETS.map((p) => '<button data-p="' + p.id + '" aria-pressed="' + (S.preset === p.id) + '">' + esc(p.name) + "<kbd>" + p.key + "</kbd></button>").join("");
  renderStats();
  if (S.err.v1 || S.err.v2) { $("#reshead").textContent = "Results"; $("#res").innerHTML = '<div class="empty">Fix the JSON in ' + (S.err.v1 ? "v1" : "v2") + " to continue</div>"; return; }
  if (S.tab === "breaking") renderBreaking(); else if (S.tab === "llm") renderLLM(); else renderExport();
}

function renderStats() {
  const b = allBreaking(); const proven = b.filter((x) => x.c.witness?.status === "verified").length;
  const v = verdictOf(); const nb = S.groups.reduce((s, g) => s + g.nonBreaking.length, 0);
  const L = lintSchema(); const sum = L ? summarize(L.issues) : null;
  const prov = sum ? PROVIDERS.map((p) => '<span class="badge ' + (sum[p.id].ok ? "ok" : "bad") + '">' + (sum[p.id].ok ? "✓ " : "✗ ") + p.id + "</span>").join(" ") : "";
  $("#stats").innerHTML =
    '<div class="stat"><div class="k">Verdict</div><div class="v" style="color:' + (v === "major" ? "var(--bad)" : "var(--ok)") + '">' + (v === "major" ? "BREAKING" : v === "minor" ? "Compatible" : "No changes") + ' <small>' + (v === "major" ? "major version bump" : v === "minor" ? "minor / patch" : "") + "</small></div><div class=\"s\">" + S.groups.length + " schema target(s) compared</div></div>" +
    '<div class="stat"><div class="k">Breaking changes</div><div class="v" style="color:var(--accent)">' + b.length + ' <small>' + proven + " proven with witnesses</small></div><div class=\"bar\"><i style=\"width:" + (b.length ? (proven / b.length) * 100 : 0) + '%"></i></div></div>' +
    '<div class="stat"><div class="k">Compatible changes</div><div class="v">' + nb + ' <small>widened / optional / added</small></div><div class="s">safe for existing clients</div></div>' +
    '<div class="stat"><div class="k">LLM structured outputs (v2)</div><div class="v" style="font-size:15px;padding-top:6px">' + prov + '</div><div class="s">' + (sum ? PROVIDERS.map((p) => sum[p.id].errors + "✗ " + sum[p.id].warnings + "⚠").join(" · ") : "") + "</div></div>";
}

function badges(g, c, res) {
  const resp = g.direction === "response";
  const oldOk = !res.old.length, newOk = !res.new.length;
  const a = '<span class="pill ' + (oldOk ? "acc" : "rej") + '">' + (oldOk ? "✓ ACCEPTED" : "✗ REJECTED") + " by " + (resp ? "v2 server" : "v1") + "</span>";
  const b = '<span class="pill ' + (newOk ? "acc" : "rej") + '">' + (newOk ? "✓ ACCEPTED" : "✗ REJECTED") + " by " + (resp ? "v1 client" : "v2") + "</span>";
  const why = !newOk ? res.new[0].path + " " + res.new[0].message : oldOk ? "no longer a witness — both versions accept it" : "invalid under " + (resp ? "v2" : "v1") + ": " + res.old[0].path + " " + res.old[0].message;
  return a + b + '<span class="reason" title="' + esc(why) + '">' + esc(why) + "</span>";
}

function renderBreaking() {
  const b = allBreaking();
  $("#reshead").innerHTML = "Proven breaking changes <span class=\"sub\">edit any witness to re-validate live</span><span class=\"spacer\"></span><button class=\"btn sm\" data-go=\"export\">Export tests →</button>";
  if (!S.groups.length) { $("#res").innerHTML = '<div class="empty">Nothing to compare</div>'; return; }
  let html = "";
  S.groups.forEach((g, gi) => {
    if (!g.breaking.length && !g.nonBreaking.length) return;
    html += '<div class="group"><div class="gh">' + (S.groups.length > 1 ? esc(g.name) : "Schema") + ' <span class="badge ' + (g.direction === "response" ? "info" : "dim") + '">' + g.direction + "</span>" + (g.breaking.length ? '<span class="badge bad">' + g.breaking.length + " breaking</span>" : '<span class="badge ok">compatible</span>') + (g.direction === "response" ? '<span class="sub">payloads a v2 server may send that v1 clients reject</span>' : "") + "</div>";
    g.breaking.forEach((c, ci) => {
      const w = c.witness;
      const verified = w?.status === "verified";
      html += '<div class="wcard ' + (verified ? "ok" : "lost") + '" data-g="' + gi + '" data-c="' + ci + '"><div class="t"><span class="badge warn">' + esc(c.kind) + "</span><code>" + esc(c.path) + '</code><span class="msg" title="' + esc(c.message) + '">' + esc(c.message) + "</span>" + (verified ? '<span class="badge ok">' + (w.isolated ? "isolated witness" : "witness") + "</span>" : w?.status === "n/a" ? '<span class="badge dim">no payload</span>' : '<span class="badge dim">unproven</span>') + "</div>";
      if (w && w.status !== "n/a") {
        const txt = JSON.stringify(w.payload);
        const res = recheck(g.oldSchema, g.newSchema, w.payload, g.oldRoot, g.newRoot);
        html += '<textarea rows="' + Math.min(5, Math.max(1, Math.ceil(txt.length / 70))) + '" spellcheck="false" data-w>' + esc(txt) + '</textarea><div class="verdicts">' + badges(g, c, res) + "</div>";
      }
      html += "</div>";
    });
    if (g.nonBreaking.length) html += g.nonBreaking.map((c) => '<div class="nb">✅ <code>' + esc(c.path) + "</code> " + esc(c.message) + "</div>").join("");
    html += "</div>";
  });
  $("#res").innerHTML = html || '<div class="empty">✅ No differences — v2 accepts everything v1 accepts</div>';
}

const RULE_LABELS = { "root-object": "Root is an object", "root-anyof": "No anyOf/oneOf at root", "additional-properties": "additionalProperties: false", "all-required": "All properties required", "unsupported-keyword": "Only supported keywords", format: "Supported string formats", ref: "No $ref (inline)", "type-array": "No type arrays", const: "No const", oneOf: "No oneOf", allOf: "No allOf", "enum-strings": "String-only enums", recursive: "No recursion", limits: "Size / nesting limits" };

function renderLLM() {
  const L = lintSchema(); if (!L) return;
  const sum = summarize(L.issues);
  const sel = L.ts.length > 1 ? '<select class="input" id="lt" style="max-width:260px">' + L.ts.map((t, i) => '<option value="' + i + '"' + (i === S.lintTarget ? " selected" : "") + ">" + esc(t.name) + "</option>").join("") + "</select>" : '<span class="sub">linting the v2 schema</span>';
  $("#reshead").innerHTML = "Structured-output compatibility " + sel + '<span class="spacer"></span>';
  const rules = Object.keys(RULE_LABELS);
  const cell = (p, r) => { const is = L.issues.filter((i) => i.provider === p && i.rule === r); if (!is.length) return '<td class="c ok">✓</td>'; const e = is.filter((i) => i.severity === "error").length; return e ? '<td class="c err">✗ ' + e + "</td>" : '<td class="c warn">⚠ ' + is.length + "</td>"; };
  let html = '<table class="matrix"><thead><tr><th>Rule</th>' + PROVIDERS.map((p) => '<th style="text-align:center"><a href="' + p.doc + '" target="_blank" rel="noopener">' + esc(p.short) + "</a></th>").join("") + "</tr></thead><tbody>" +
    rules.filter((r) => L.issues.some((i) => i.rule === r) || ["root-object", "additional-properties", "all-required", "unsupported-keyword", "ref"].includes(r)).map((r) => "<tr><td>" + esc(RULE_LABELS[r]) + "</td>" + PROVIDERS.map((p) => cell(p.id, r)).join("") + "</tr>").join("") +
    "</tbody><tfoot><tr><td><b>Verdict</b></td>" + PROVIDERS.map((p) => '<td class="c ' + (sum[p.id].ok ? "ok" : "err") + '">' + (sum[p.id].ok ? "compatible" : sum[p.id].errors + " error(s)") + "</td>").join("") + "</tr><tr><td></td>" + PROVIDERS.map((p) => '<td style="text-align:center"><button class="btn sm' + (sum[p.id].ok ? "" : " primary") + '" data-fix="' + p.id + '">Auto-fix</button></td>').join("") + "</tr></tfoot></table>";
  html += '<div class="seg" id="provtabs" style="margin-bottom:8px">' + PROVIDERS.map((p) => '<button data-prov="' + p.id + '" aria-pressed="' + (S.provider === p.id) + '">' + esc(p.short) + " (" + L.issues.filter((i) => i.provider === p.id).length + ")</button>").join("") + "</div>";
  const mine = L.issues.filter((i) => i.provider === S.provider);
  html += mine.length ? mine.map((i) => '<div class="issue"><span class="badge ' + (i.severity === "error" ? "bad" : "warn") + '">' + i.severity + "</span><code>" + esc(i.path) + "</code><span>" + esc(i.message) + "</span></div>").join("") : '<div class="empty">✓ No issues for ' + esc(S.provider) + "</div>";
  $("#res").innerHTML = html;
}

function exportText(kind) {
  const list = witnessList(S.groups);
  if (kind === "vitest") return { name: "schema.witness.test.ts", text: vitest(list, "vitest") };
  if (kind === "jest") return { name: "schema.witness.test.js", text: vitest(list, "jest") };
  if (kind === "pytest") return { name: "test_schema_witness.py", text: pytest(list) };
  if (kind === "json") return { name: "witnesses.json", text: JSON.stringify(list, null, 2) };
  if (kind === "md") return { name: "SCHEMA_CHANGES.md", text: markdownReport(S.groups, verdictOf()) };
  const L = lintSchema(); const p = kind.replace("fix-", "");
  return { name: "schema." + p + ".json", text: pretty(fixFor(p, L.schema)) };
}

function renderExport() {
  const kinds = [["vitest", "Vitest"], ["jest", "Jest"], ["pytest", "Pytest"], ["json", "witnesses.json"], ["md", "Markdown report"], ["fix-openai", "OpenAI-fixed schema"], ["fix-anthropic", "Anthropic-fixed"], ["fix-gemini", "Gemini-fixed"]];
  const { name, text } = exportText(S.exp);
  $("#reshead").innerHTML = "Export regression fixtures <span class=\"sub\">" + witnessList(S.groups).length + " verified witness(es)</span><span class=\"spacer\"></span><button class=\"btn sm\" id=\"expcopy\">Copy</button><button class=\"btn sm primary\" id=\"expdl\">Download " + esc(name) + "</button>";
  $("#res").innerHTML = '<div class="exp-bar seg">' + kinds.map(([k, l]) => '<button data-exp="' + k + '" aria-pressed="' + (S.exp === k) + '">' + l + "</button>").join("") + '</div><pre class="code out">' + esc(text) + "</pre>";
  $("#expcopy").onclick = () => copy(text, name + " copied");
  $("#expdl").onclick = () => download(name, text);
}

function openFix(p) {
  const L = lintSchema(); const fixed = fixFor(p, L.schema); const after = summarize(lint(fixed))[p];
  const prov = PROVIDERS.find((x) => x.id === p);
  $("#fixhead").innerHTML = "Auto-fixed for " + esc(prov.name) + ' <span class="badge ' + (after.ok ? "ok" : "warn") + '">' + after.errors + " errors · " + after.warnings + ' warnings after fix</span><span class="spacer"></span><button class="btn sm" id="fixcopy">Copy</button><button class="btn sm" id="fixdl">Download</button><button class="btn sm primary" id="fixuse">Use as v2</button><button class="btn sm ghost" id="fixclose">Esc</button>';
  $("#fixpre").textContent = pretty(fixed);
  $("#fixcopy").onclick = () => copy(pretty(fixed), "Fixed schema copied");
  $("#fixdl").onclick = () => download("schema." + p + ".json", pretty(fixed), "application/json");
  $("#fixuse").onclick = () => { if (!isOpenAPI(S.v2)) { $("#v2").value = pretty(fixed); analyze(); toast("v2 replaced with the " + p + " fix"); } else toast("Copy the fixed schema into your OpenAPI component"); $("#fixdlg").close(); };
  $("#fixclose").onclick = () => $("#fixdlg").close();
  $("#fixdlg").showModal();
}

function setTab(t) { S.tab = t; render(); }
function loadPreset(id) { const p = PRESETS.find((x) => x.id === id) || PRESETS[0]; setEditors(p.v1, p.v2, p.id, p.tab); }
function swap() { const a = $("#v1").value; $("#v1").value = $("#v2").value; $("#v2").value = a; analyze(); toast("Swapped v1 ⇄ v2"); }
const toggleTheme = initTheme("schemawitness-theme");
let timer;
for (const id of ["v1", "v2"]) $("#" + id).addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(analyze, 250); });
$("#presets").onclick = (e) => { const b = e.target.closest("[data-p]"); if (b) loadPreset(b.dataset.p); };
$("#tabs").onclick = (e) => { const b = e.target.closest("[data-tab]"); if (b) setTab(b.dataset.tab); };
$("#swap").onclick = swap; $("#theme").onclick = toggleTheme;
document.querySelectorAll("[data-fmt]").forEach((b) => (b.onclick = () => { const id = b.dataset.fmt; try { $("#" + id).value = pretty(JSON.parse($("#" + id).value)); analyze(); } catch { toast("Invalid JSON"); } }));
document.querySelectorAll("[data-open]").forEach((b) => (b.onclick = () => { S.openInto = b.dataset.open; $("#file").click(); }));
$("#file").onchange = async (e) => { const f = e.target.files[0]; if (f) { $("#" + S.openInto).value = await f.text(); S.preset = null; analyze(); } e.target.value = ""; };
$("#res").addEventListener("input", (e) => {
  const ta = e.target.closest("textarea[data-w]"); if (!ta) return;
  const card = ta.closest(".wcard"); const g = S.groups[+card.dataset.g]; const c = g.breaking[+card.dataset.c];
  try { const v = JSON.parse(ta.value); ta.classList.remove("bad"); card.querySelector(".verdicts").innerHTML = badges(g, c, recheck(g.oldSchema, g.newSchema, v, g.oldRoot, g.newRoot)); }
  catch { ta.classList.add("bad"); }
});
$("#res").addEventListener("click", (e) => {
  const fx = e.target.closest("[data-fix]"); if (fx) return openFix(fx.dataset.fix);
  const pv = e.target.closest("[data-prov]"); if (pv) { S.provider = pv.dataset.prov; return renderLLM(); }
  const ex = e.target.closest("[data-exp]"); if (ex) { S.exp = ex.dataset.exp; return renderExport(); }
});
$("#reshead").addEventListener("click", (e) => { const g = e.target.closest("[data-go]"); if (g) setTab(g.dataset.go); });
$("#reshead").addEventListener("change", (e) => { if (e.target.id === "lt") { S.lintTarget = +e.target.value; render(); } });
addEventListener("dragover", (e) => e.preventDefault());
addEventListener("drop", async (e) => { e.preventDefault(); const files = [...(e.dataTransfer?.files || [])]; if (!files.length) return; const ed = e.target.closest?.("textarea.code"); if (files.length >= 2) { $("#v1").value = await files[0].text(); $("#v2").value = await files[1].text(); } else $("#" + (ed?.id === "v1" ? "v1" : "v2")).value = await files[0].text(); S.preset = null; analyze(); toast("Loaded " + files.map((f) => f.name).join(" + ")); });

const help = helpDialog([["1 2 3", "Load presets"], ["b", "Breaking changes"], ["m", "LLM strict-mode matrix"], ["x", "Export fixtures"], ["w", "Swap v1 ⇄ v2"], ["t", "Toggle theme"], ["⌘K Ctrl+K", "Command palette"], ["Esc", "Leave editor"], ["?", "This help"]]);
const pal = palette(() => [
  ...PRESETS.map((p) => ({ name: "Load preset: " + p.name, hint: p.key, run: () => loadPreset(p.id) })),
  { name: "Show breaking changes", hint: "b", run: () => setTab("breaking") }, { name: "Show LLM strict-mode matrix", hint: "m", run: () => setTab("llm") }, { name: "Export fixtures", hint: "x", run: () => setTab("export") },
  ...PROVIDERS.map((p) => ({ name: "Auto-fix v2 for " + p.name, run: () => { setTab("llm"); openFix(p.id); } })),
  { name: "Export Vitest witnesses", run: () => { S.exp = "vitest"; setTab("export"); } }, { name: "Export Pytest witnesses", run: () => { S.exp = "pytest"; setTab("export"); } },
  { name: "Swap v1 ⇄ v2", hint: "w", run: swap }, { name: "Toggle theme", hint: "t", run: toggleTheme },
]);
$("#cmdk").onclick = () => pal.open();
addEventListener("keydown", (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); pal.open(); return; }
  if (e.key === "Escape" && isTyping(e)) { e.target.blur(); return; }
  if (isTyping(e) || e.metaKey || e.ctrlKey || e.altKey) return;
  const p = PRESETS.find((x) => x.key === e.key); if (p) return loadPreset(p.id);
  if (e.key === "b") setTab("breaking"); else if (e.key === "m") setTab("llm"); else if (e.key === "x") setTab("export");
  else if (e.key === "w") swap(); else if (e.key === "t") toggleTheme(); else if (e.key === "?") help.showModal();
});

loadPreset((location.hash || "#user").slice(1));
window.__schemawitness = S;
