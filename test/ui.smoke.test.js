import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { createServer, listen } from "../bin/serve.js";
import { findChrome } from "./find-chrome.js";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const chrome = findChrome();

test("UI proves the v1→v2 preset with zero console errors; live witness editing, LLM matrix, auto-fix and export work", { skip: !chrome && !process.env.CI ? "no Chrome found (set CHROME_PATH)" : false, timeout: 60000 }, async () => {
  const { chromium } = await import("playwright-core");
  const server = createServer(ROOT); const port = await listen(server);
  const browser = await chromium.launch({ executablePath: chrome, args: ["--no-sandbox"] });
  const errors = [];
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto("http://127.0.0.1:" + port + "/", { waitUntil: "networkidle" });
    await page.waitForSelector(".wcard");
    assert.ok((await page.locator(".wcard").count()) >= 12);
    assert.match(await page.textContent("#stats"), /BREAKING/);
    // edit the age witness so it is no longer breaking → badge flips to ACCEPTED by v2
    const card = page.locator(".wcard", { hasText: "minimum-raised" });
    assert.match(await card.textContent(), /REJECTED by v2/);
    await card.locator("textarea").fill('{"age": 21, "country": "DE"}');
    await page.waitForTimeout(50);
    assert.match(await card.textContent(), /ACCEPTED by v2/);
    // OpenAPI preset (blur the witness editor so shortcuts apply)
    await page.evaluate(() => document.activeElement && document.activeElement.blur());
    await page.keyboard.press("2");
    await page.waitForFunction(() => window.__schemawitness.preset === "openapi");
    assert.match(await page.textContent("#res"), /response/);
    assert.match(await page.textContent("#res"), /refunded/);
    // LLM matrix + auto-fix
    await page.keyboard.press("3");
    await page.waitForSelector("table.matrix");
    await page.click('[data-fix="openai"]');
    assert.ok(await page.isVisible("#fixdlg[open]"));
    assert.match(await page.textContent("#fixhead"), /0 errors/);
    await page.click("#fixclose");
    // export
    await page.keyboard.press("1"); await page.keyboard.press("x");
    assert.match(await page.textContent("pre.out"), /describe\("v1 → v2 breaking-change witnesses"/);
    await page.click('[data-exp="pytest"]');
    assert.match(await page.textContent("pre.out"), /def test_breaking_change_witness/);
    // invalid JSON is reported, not thrown
    await page.fill("#v2", "{ nope");
    await page.waitForTimeout(400);
    assert.match(await page.textContent("#v2st"), /●/);
    await page.keyboard.press("Escape");
    await page.keyboard.press("Control+k");
    assert.ok(await page.isVisible("dialog.palette[open]"));
    assert.match(await page.textContent("footer"), /Built by @qyyur/);
  } finally { await browser.close(); server.close(); }
  assert.deepEqual(errors, []);
});
