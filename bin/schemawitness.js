#!/usr/bin/env node
// schemawitness CLI — prove breaking changes between two schemas, lint for LLM strict mode, or open the studio.
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { spawn } from "node:child_process";
import { createServer, listen } from "./serve.js";
import { analyzeDocs, targets, isOpenAPI } from "../src/core/openapi.js";
import { lint, summarize, fixFor, PROVIDERS } from "../src/core/llmlint.js";
import { witnessList, vitest, pytest, markdownReport } from "../src/core/export.js";
import { resolveRef } from "../src/core/schema.js";
// Friendly errors instead of stack traces (missing files, bad JSON).
const fail = (e) => { console.error("schemawitness: " + (e && e.code === "ENOENT" ? "file not found: " + e.path : e && e.code === "EISDIR" ? "expected a file, got a directory" : (e && e.message) || String(e))); process.exit(2); };
process.on("uncaughtException", fail);
process.on("unhandledRejection", fail);


const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const flag = (n) => args.includes("--" + n);
const opt = (n, d) => { const i = args.indexOf("--" + n); return i >= 0 ? args[i + 1] : d; };
const pos = args.filter((a, i) => !a.startsWith("--") && !(i > 0 && ["--provider", "--port", "--host"].includes(args[i - 1])));
const HELP = "schemawitness — prove JSON Schema / OpenAPI breaking changes with concrete payloads\n\nUsage:\n  schemawitness                              open the studio at http://localhost:4175\n  schemawitness diff old.json new.json [--json | --md | --vitest | --jest | --pytest] [--fail-on-breaking]\n  schemawitness lint schema.json [--provider openai|anthropic|gemini] [--fix]\n  schemawitness demo\n\nBuilt by @qyyur — https://t.me/qyyur";
const load = async (p) => { const t = await readFile(p, "utf8"); try { return JSON.parse(t); } catch (e) { throw new Error(p + " is not valid JSON (" + e.message + ")"); } };
const tty = process.stdout.isTTY && !flag("no-color");
const C = (c, s) => (tty ? "\x1b[" + c + "m" + s + "\x1b[0m" : s);

function report(groups) {
  const list = witnessList(groups);
  if (flag("json")) return console.log(JSON.stringify({ tool: "schemawitness", breaking: groups.reduce((s, g) => s + g.breaking.length, 0), witnesses: list, groups: groups.map((g) => ({ name: g.name, direction: g.direction, breaking: g.breaking.map(({ kind, path, message, witness }) => ({ kind, path, message, witness: witness && { status: witness.status, payload: witness.payload, reason: witness.reason } })), compatible: g.nonBreaking.map(({ kind, path, message }) => ({ kind, path, message })) })) }, null, 2));
  if (flag("md")) return console.log(markdownReport(groups, list.length ? "major" : "minor"));
  if (flag("vitest")) return process.stdout.write(vitest(list, "vitest"));
  if (flag("jest")) return process.stdout.write(vitest(list, "jest"));
  if (flag("pytest")) return process.stdout.write(pytest(list));
  const n = groups.reduce((s, g) => s + g.breaking.length, 0);
  console.log("\n  " + (n ? C("31;1", "BREAKING") + " — " + n + " breaking change(s), " + list.length + " proven with witnesses" : C("32;1", "COMPATIBLE") + " — no breaking changes") + "\n");
  for (const g of groups) {
    if (!g.breaking.length && !g.nonBreaking.length) continue;
    console.log("  " + C("1", g.name) + "  (" + g.direction + ")");
    for (const c of g.breaking) {
      console.log("    " + C("31", "✗") + " " + c.path.padEnd(18) + " " + c.message);
      if (c.witness?.status === "verified") console.log("      " + C("2", "witness ") + JSON.stringify(c.witness.payload) + C("2", "  → " + c.witness.reason.path + " " + c.witness.reason.message));
    }
    for (const c of g.nonBreaking) console.log("    " + C("32", "✓") + " " + c.path.padEnd(18) + " " + C("2", c.message));
  }
  console.log("");
}

async function serve() {
  const port = await listen(createServer(ROOT), +opt("port", 4175), opt("host", "127.0.0.1"));
  const url = "http://localhost:" + port + "/";
  console.log("schemawitness studio running at " + url + "  (Ctrl+C to stop)");
  if (!flag("no-open")) { const cmd = process.platform === "darwin" ? "open" : process.platform === "win32" ? "cmd" : "xdg-open"; try { spawn(cmd, process.platform === "win32" ? ["/c", "start", url] : [url], { stdio: "ignore", detached: true }).on("error", () => {}).unref(); } catch {} }
}

const cmd = pos[0];
if (flag("help") || cmd === "help" || args[0] === "-h") console.log(HELP);
else if (!cmd || cmd === "serve") await serve();
else if (cmd === "diff" && pos[1] && pos[2]) { const g = analyzeDocs(await load(pos[1]), await load(pos[2])); report(g); if (flag("fail-on-breaking") && g.some((x) => x.breaking.length)) process.exit(1); }
else if (cmd === "demo") { const { USER_V1, USER_V2 } = await import("../src/core/presets.js"); report(analyzeDocs(USER_V1, USER_V2)); }
else if (cmd === "lint" && pos[1]) {
  if (opt("provider") && !PROVIDERS.some((p) => p.id === opt("provider"))) { console.error("schemawitness: unknown --provider " + opt("provider") + " (use one of: " + PROVIDERS.map((p) => p.id).join(", ") + ")"); process.exit(2); }
  const doc = await load(pos[1]); const ps = opt("provider") ? [opt("provider")] : PROVIDERS.map((p) => p.id);
  const ts = targets(doc); let bad = false;
  for (const t of ts) {
    const schema = isOpenAPI(doc) ? resolveRef(t.schema, doc) : t.schema;
    if (flag("fix")) { console.log(JSON.stringify(fixFor(ps[0], schema), null, 2)); continue; }
    const issues = lint(schema); const sum = summarize(issues);
    console.log("\n  " + C("1", t.name));
    for (const p of ps) {
      console.log("   " + (sum[p].ok ? C("32", "✓") : C("31", "✗")) + " " + p.padEnd(10) + sum[p].errors + " error(s), " + sum[p].warnings + " warning(s)");
      for (const i of issues.filter((x) => x.provider === p)) console.log("       " + (i.severity === "error" ? C("31", "error") : C("33", "warn ")) + " " + i.path + "  " + i.message);
      if (!sum[p].ok) bad = true;
    }
  }
  if (!flag("fix")) console.log("");
  if (bad && flag("strict")) process.exit(1);
}
else { console.log(HELP); process.exit(2); }
