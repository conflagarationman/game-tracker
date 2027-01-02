// Browser smoke test for the pages, which have no unit tests of their own. Drives index.html,
// add.html, owl.html and wrapped.html in headless Chromium against the real committed JSON.
//
// Nothing is written anywhere: the Worker is stubbed (every write is recorded, none is sent)
// and every off-site request except web fonts is aborted, so cover art takes its fallback path. That
// keeps the run deterministic and means a passing run can't have written to games.json.
//
//   npm i --no-save playwright@1.56.1 && npx playwright install chromium
//   node scripts/smoke.browser.mjs
//
// PLAYWRIGHT_MODULE overrides where playwright is imported from (e.g. a global install).
import assert from "node:assert/strict";
import http from "node:http";
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const ROOT = fileURLToPath(new URL("..", import.meta.url));
const TYPES = { ".webmanifest": "application/manifest+json", ".png": "image/png", ".svg": "image/svg+xml", ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".mjs": "text/javascript", ".css": "text/css" };

// A counter the service-worker test reads: every request gets a new number, so a stale cached
// answer is detectable. Nothing in the pages asks for it.
let probeN = 0;
// "Offline" for the service-worker test: the server drops every connection. (Playwright's
// context.setOffline doesn't reliably reach a service worker's own fetches, so CI saw the network
// answer when the test expected a failure.)
let serverDown = false;
const server = http.createServer(async (req, res) => {
  if (serverDown) return req.destroy();
  if (new URL(req.url, "http://x").pathname === "/__probe.json") {
    res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store" });
    return res.end(JSON.stringify({ n: ++probeN }));
  }
  const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^([/\\])+/, "");
  try {
    const body = await readFile(join(ROOT, path || "index.html"));
    res.writeHead(200, { "Content-Type": TYPES[extname(path)] || "application/octet-stream" });
    res.end(body);
  } catch { res.writeHead(404); res.end(); }
});
await new Promise(r => server.listen(0, "127.0.0.1", r));
// A second origin (another port) standing in for the Worker, fonts, covers and the like.
let otherHits = 0;
const other = http.createServer((req, res) => {
  otherHits++;
  res.writeHead(200, { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*", "Cache-Control": "no-store" });
  res.end('{"other":true}');
});
await new Promise(r => other.listen(0, "127.0.0.1", r));
const OTHER = `http://127.0.0.1:${other.address().port}`;
const BASE = `http://127.0.0.1:${server.address().port}`;

let pass = 0, fail = 0;
const test = async (name, fn) => {
  try { await fn(); pass++; console.log(`PASS  ${name}`); }
  catch (e) { fail++; console.log(`FAIL  ${name}\n        ${String(e.message).split("\n")[0]}`); }
};
const ok = (cond, msg) => { if (!cond) throw new Error(msg); };

const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});

// index.html is four tabs; a test shows the one it is about before touching it.
const tab = (page, name) => page.evaluate(n => showTab(n), name);

// A page with the Worker stubbed and the outside world cut off. Returns the page, the writes
// it attempted, and the uncaught errors it hit.
// Both looks of the Now tab are kept (ledge.js). The older tests drive the old cards, which is also what
// proves the way back still works; the ledge has its own tests at the end and passes look: "ledge".
async function open(path, width, { clock = false, reducedMotion = "no-preference", init = null, routes = null, look = "classic", saved = false, height = 900, dsf = 1, touch = width < 500, unlocked = false } = {}) {
  if (look === "ledge" && !saved) path = path.replace("#", "?look=ledge#");   // the link beats EVERYONE, so a rollback still passes here
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: dsf, hasTouch: touch, isMobile: touch, reducedMotion });
  const page = await ctx.newPage();
  const writes = [], errors = [];
  page.on("pageerror", e => errors.push(e.message));
  page.on("console", m => { if (m.type() === "error" && !/Failed to load resource|net::ERR/.test(m.text())) errors.push(m.text()); });
  page.on("dialog", d => { errors.push(`alert: ${d.message()}`); d.dismiss(); });
  await page.route("**/*", route => {
    const url = route.request().url();
    // Web fonts are let through on purpose: layout bugs depend on them. The phone header only
    // overflowed (455px on a 390px screen) once Syne had loaded; the fallback font fit.
    if (url.startsWith(BASE) || /^https:\/\/fonts\.(googleapis|gstatic)\.com\//.test(url)) return route.continue();
    if (unlocked && url.endsWith("/auth/me")) return route.fulfill({ headers: { "Access-Control-Allow-Origin": "*" }, json: { sites: ["games"] } });
    if (unlocked && /workers\.dev/.test(url) && route.request().method() === "GET") return route.fulfill({ status: 503, headers: { "Access-Control-Allow-Origin": "*" }, json: {} });   // no private shelf or board here
    if (/workers\.dev/.test(url)) {
      if (route.request().method() === "POST") writes.push({ path: new URL(url).pathname, body: JSON.parse(route.request().postData() || "{}") });
      return route.fulfill({ status: 200, contentType: "application/json", headers: { "Access-Control-Allow-Origin": "*" }, body: "[]" });
    }
    return route.abort();
  });
  if (routes) await routes(page);   // registered after the catch-all, so these win
  await page.addInitScript(l => { try { if (!localStorage.getItem("gt_look")) localStorage.setItem("gt_look", l); } catch {} }, look);
  if (unlocked) await page.addInitScript(() => { localStorage.setItem("fh_session", "t"); localStorage.setItem("fh_sites", '["games"]'); });   // saving needs Face ID
  if (init) await page.addInitScript(init);
  if (clock) await page.clock.install();
  await page.goto(BASE + "/" + path);
  return { page, writes, errors, ctx };
}

const noSideScroll = (page) => page.evaluate(async () => {
  await document.fonts.ready;
  return document.documentElement.scrollWidth <= window.innerWidth + 1;
});

await test("Game Night: shared picks, local player limits, spin and history", async () => {
  const { page, ctx, writes, errors } = await open("game-night.html#couch=kart,lego", 390, { reducedMotion: "reduce" });
  try {
    const count = async n => assert.equal(await page.innerText("#count"), n + " of 6");
    await count(2);
    await page.click("#all");
    await count(6);
    await page.click('[data-person="2"]');
    await count(5);
    assert.match(await page.innerText('[data-game="lego"]'), /Max 2/);
    await page.click('#pads [data-change="-1"]');
    await page.click('#pads [data-change="-1"]');
    await count(0);
    ok(await page.isDisabled("#play"), "not enough controllers");
    await page.click('#pads [data-change="1"]');
    await page.selectOption("#console","1");
    await count(3);
    await page.click("#hub");
    const first = await page.innerText("#modal h3");
    await page.click("#again");
    const selected = await page.innerText("#modal h3");
    assert.notEqual(first, selected);
    await page.click("#keep");
    await page.click("#past");
    assert.ok((await page.innerText("#modal")).includes(selected));
    ok(await noSideScroll(page), "phone overflow");
    assert.deepEqual(errors, []);
    assert.deepEqual(writes, []);
  } finally {
    await ctx.close();
  }
});

// The installable shell: every page links the manifest and the Apple icon, the manifest points at
// icons that exist, and the service worker is network-first (never a cached copy while the network
// answers), keys its fallback without the ?_= cache-buster, and leaves other origins alone.

await test("glyphs.test.mjs (platform glyphs) passes", async () => {
  const out = execFileSync(process.execPath, [join(ROOT, "scripts/glyphs.test.mjs")], { encoding: "utf8" });
  ok(/(\d+)\/\1 passing/.test(out), out.trim().split("\n").pop());
});

await test("PWA: every page links the manifest and icon; manifest and its icons load", async () => {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  for (const f of ["index", "add", "owl", "wrapped", "game-night"]) {
    await page.goto(`${BASE}/${f}.html`);
    ok(await page.locator('link[rel="manifest"][href="manifest.webmanifest"]').count() === 1, `${f}.html has no manifest link`);
    ok(await page.locator('link[rel="apple-touch-icon"]').count() === 1, `${f}.html has no apple-touch-icon`);
  }
  const m = await (await ctx.request.get(`${BASE}/manifest.webmanifest`)).json();
  ok(m.name === "Ocarina of Time Management" && m.display === "standalone", "manifest name/display");
  ok(/^#[0-9a-f]{6}$/i.test(m.theme_color) && /^#[0-9a-f]{6}$/i.test(m.background_color), "manifest colours");
  for (const sz of ["180x180", "192x192", "512x512"]) ok(m.icons.some(i => i.sizes === sz), `no ${sz} icon`);
  for (const i of m.icons) {
    const r = await ctx.request.get(`${BASE}/${i.src}`);
    ok(r.ok() && r.headers()["content-type"] === "image/png", `${i.src} didn't load as a PNG`);
  }
  ok(await page.evaluate(() => !navigator.serviceWorker.controller), "a local run must not register the worker by itself");
  await ctx.close();
});

await test("service worker: network-first, one cache entry per file, offline fallback, other origins untouched", async () => {
  const ctx = await browser.newContext({ serviceWorkers: "allow" });
  const page = await ctx.newPage();
  await page.goto(`${BASE}/add.html`);
  await page.evaluate(async () => {
    await navigator.serviceWorker.register("sw.js");
    await navigator.serviceWorker.ready;
  });
  await page.reload();
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  const get = (u) => page.evaluate(async (u) => { try { const r = await fetch(u); return { ok: r.ok, text: await r.text() }; } catch (e) { return { err: String(e) }; } }, u);
  // Online: every answer is fresh, never a cached copy.
  const a = JSON.parse((await get("/__probe.json?_=1")).text).n;
  const b = JSON.parse((await get("/__probe.json?_=2")).text).n;
  ok(b === a + 1, `online answers must come from the network (got ${a} then ${b})`);
  await get("/games.json?_=111"); await get("/games.json?_=222"); await get("/games.json?_=333");
  const keys = await page.evaluate(async () => (await (await caches.open("gt-offline")).keys()).map(r => r.url));
  ok(keys.filter(u => u.includes("games.json")).length === 1, `one games.json entry expected, got ${keys.filter(u => u.includes("games.json")).length}`);
  ok(!keys.some(u => u.includes("?")), "no cache key may carry a query");
  // Offline: the last copy comes back, whatever cache-buster is asked for; other origins just fail.
  serverDown = true;
  const off = await get("/__probe.json?_=999");
  ok(!off.err && JSON.parse(off.text).n === b, `offline fallback should be the last copy (${b}), got ${JSON.stringify(off)}`);
  const g = await get("/games.json?_=never-seen");
  ok(!g.err && Array.isArray(JSON.parse(g.text)), "games.json should load offline under a new ?_=");
  const miss = await get("/never-fetched.json");
  ok(miss.err, "an uncached file offline must fail, not be invented");
  otherHits = 0;
  // Another origin keeps working while ours is down, goes straight to its own server, and is never cached.
  const far = await get(`${OTHER}/x.json`);
  ok(!far.err && otherHits === 1, `cross-origin request should pass straight through (hits ${otherHits}, ${JSON.stringify(far)})`);
  const farKeys = await page.evaluate(async () => (await (await caches.open("gt-offline")).keys()).map(r => r.url));
  ok(!farKeys.some(u => u.includes("x.json")), "a cross-origin response was cached");
  serverDown = false;
  await ctx.close();
});

for (const width of [390, 1280]) {
  await test(`index.html renders at ${width}px with no sideways scroll and no errors`, async () => {
    const { page, errors, ctx } = await open("index.html", width);
    await page.waitForSelector("#stats .stat-n", { state: "attached" });
    await page.waitForSelector("#tn-list .tn-row", { state: "attached" });
    ok(await noSideScroll(page), "page scrolls sideways");
    for (const [t, ids] of [["now", ["now", "queue"]], ["pick", ["gotm-sec", "tonight-sec"]], ["library", ["library", "lib-grid"]], ["stats", ["stats"]]]) {
      await tab(page, t);
      for (const id of ids) ok(await page.locator("#" + id).isVisible(), `#${id} not visible on the ${t} tab`);
      ok(await noSideScroll(page), `the ${t} tab scrolls sideways`);
    }
    // Open the panel too: its contents only render once expanded.
    await tab(page, "stats");
    await page.click("#yl-toggle");
    ok(await noSideScroll(page), "stats scrolls sideways with the Year log open");
    ok(errors.length === 0, errors.join(" | "));
    await ctx.close();
  });
}

// Live play can put three in-progress games on top, leaving nothing to Start.
// Quick sessions bring in the ongoing game, Long haul favours the queued one.
function openPicker(unlocked = true) {
  const games = [
    { id: 9001, t: "Mountain Trail", p: "steam", s: "playing", h: "20h" },
    { id: 9002, t: "Ocean Voyage", p: "steam", s: "playing", h: "40h" },
    { id: 9003, t: "Daily Puzzle", p: "steam", s: "ongoing", h: null },
    { id: 9004, t: "Island Quest", p: "steam", s: "queue", h: "8h", start: null },
  ];
  return open("index.html", 1280, { unlocked, routes: async p => {
    await p.route("**/games.json*", r => r.fulfill({ json: games }));
    await p.route("**/play-check.json*", r => r.fulfill({ json: { recent: {} } }));
    await p.route("**/gotm.json*", r => r.fulfill({ json: { picks: [] } }));
  } });
}

await test("picker: chips change the suggestions and Start writes s:playing", async () => {
  const { page, writes, errors, ctx } = await openPicker();
  await page.waitForSelector("#tn-list .tn-row", { state: "attached" });
  await tab(page, "pick");
  const titles = page.locator("#tn-list .tn-title");
  const before = await titles.allTextContents();
  await page.click('#tn-time .chip:has-text("30 min")');
  ok(await page.locator('#tn-time .chip:has-text("30 min")').getAttribute("aria-pressed") === "true", "chip not pressed");
  const after = await titles.allTextContents();
  assert.notDeepEqual(after, before, "changing the time changed nothing");
  ok(after.includes("Daily Puzzle") && !before.includes("Daily Puzzle"), "30 min didn't bring in the quick ongoing game");
  await page.click('#tn-time .chip:has-text("Long haul")');
  const start = page.locator("#tn-list .tn-go").first();
  ok(await start.count() === 1, "no Start button on any suggestion");
  await start.click();
  await page.waitForFunction(() => localStorage.getItem("gt_saved_edits"));
  ok(writes.length === 1 && writes[0].path.endsWith("/games/edit")
    && writes[0].body.id === 9004 && writes[0].body.s === "playing" && writes[0].body.start,
    "Start sent " + JSON.stringify(writes));
  ok(errors.length === 0, errors.join(" | "));
  await ctx.close();
});

await test("a locked device asks for Face ID before a save, and a cancelled one changes nothing", async () => {
  const { page, writes, errors, ctx } = await openPicker(false);
  await page.waitForSelector("#tn-list .tn-row", { state: "attached" });
  const state = () => page.evaluate(() => G.map(g => [g.id, g.s]));
  const was = await state(), card = page.locator(".fh-card");
  // This address can't unlock, like the github.io copy: Start explains, and the game stays where it was.
  await page.evaluate(() => startGame(9004));
  await card.waitFor(); assert.match(await card.innerText(), /view-only/); await card.getByText("OK").click();
  // From a sheet, the card has to be on top of it and pressable, and what was typed is still there after.
  await page.evaluate(() => { openFinish(9001); finSet("r", 8); });
  await page.click("#fin-save"); await card.getByText("OK").click();
  assert.equal(await page.locator('#fin-r [aria-pressed="true"]').innerText(), "8");
  const shut = () => page.evaluate(() => new Promise(r => { sheet.addEventListener("close", r, { once: true }); closeSheet(); }));
  await shut();
  // Triage: Remove and Up Next wait for Face ID too, and stay on the same game when it's cancelled.
  await page.evaluate(() => { G.find(g => g.id === 9003).s = "soon"; openTriage("someday"); });
  for (const act of ["Remove", "Up Next"]) {
    await page.click(`#sheet .sh-btn:has-text("${act}")`); await card.getByText("OK").click();
    assert.match(await page.locator("#sheet").innerText(), /Daily Puzzle/);
  }
  await shut(); await page.evaluate(() => { G.find(g => g.id === 9003).s = "ongoing"; });
  assert.deepEqual(await state(), was); assert.deepEqual(writes, []);
  // Start from a game's own sheet: the sheet stays when it can't save.
  await page.evaluate(() => openGame(9004));
  await page.click('#sheet .sh-btn:has-text("Start playing")'); await card.getByText("OK").click();
  assert.match(await page.locator("#sheet").innerText(), /Island Quest/); await shut();
  // The last game in triage, Remove tapped twice while Face ID is up: one game goes, not two.
  await page.evaluate(() => { let on = false; const c = FamilyAuth.canWrite, u = FamilyAuth.unlock;
    FamilyAuth.canWrite = () => on; FamilyAuth.unlock = () => new Promise(r => setTimeout(() => r(on = true), 50));
    window.relock = () => { FamilyAuth.canWrite = c; FamilyAuth.unlock = u; };
    G.find(g => g.id === 9003).s = "soon"; openTriage("someday"); triageAct("remove"); triageAct("remove"); });
  await page.locator("#sheet").getByText("All caught up").waitFor();
  await page.evaluate(() => triageAct("remove"));
  assert.deepEqual((await state()).map(g => g[0]), [9001, 9002, 9004]);
  await page.evaluate(() => { undoRemove(); G.find(g => g.id === 9003).s = "ongoing"; relock(); }); await shut();
  assert.deepEqual(await state(), was); assert.deepEqual(writes, []);
  // Unlocking carries on with the save, once, even after a double tap.
  await page.evaluate(() => { let on = false; FamilyAuth.canWrite = () => on; FamilyAuth.unlock = () => new Promise(r => setTimeout(() => r(on = true), 100)); openFinish(9001); });
  await page.evaluate(() => { saveFinish(); saveFinish(); });
  await page.waitForFunction(() => localStorage.getItem("gt_saved_edits"));
  assert.deepEqual(writes.map(w => [w.body.id, w.body.s]), [[9001, "done"]]);
  assert.deepEqual(errors, []); await ctx.close();
});

await test("a save survives a reload before Pages publishes it, and stands aside once stale", async () => {
  // games.json here never changes, exactly like the minute before Pages republishes.
  const { page, writes, errors, ctx } = await openPicker();
  await page.waitForSelector("#tn-list .tn-row", { state: "attached" });
  await tab(page, "pick");
  await page.click('#tn-time .chip:has-text("Long haul")');
  await page.locator("#tn-list .tn-go").first().click();
  await page.waitForFunction(() => localStorage.getItem("gt_saved_edits"));
  const id = writes.at(-1).body.id;
  const status = () => page.evaluate(id => G.find(g => g.id === id).s, id);
  ok(await status() === "playing", "Start didn't apply");
  await page.reload(); await page.waitForSelector("#tn-list .tn-row", { state: "attached" });
  ok(await status() === "playing", "the started game reverted on reload");
  // Ten minutes on with the file still unchanged, the published copy wins again.
  await page.evaluate(() => { const l = JSON.parse(localStorage.getItem("gt_saved_edits")); l.forEach(e => e.ts -= 11*60*1000); localStorage.setItem("gt_saved_edits", JSON.stringify(l)); });
  await page.reload(); await page.waitForSelector("#tn-list .tn-row", { state: "attached" });
  ok(await status() === "queue", "an expired save still overrode games.json");
  ok(await page.evaluate(() => localStorage.getItem("gt_saved_edits")) === null, "expired save wasn't cleared");
  ok(errors.length === 0, errors.join(" | "));
  await ctx.close();
});

await test("someday triage: keep, up next, and remove-with-undo", async () => {
  const { page, writes, errors, ctx } = await open("index.html", 390, { clock: true, unlocked: true });
  await page.waitForSelector("#tn-list .tn-row", { state: "attached" });
  await tab(page, "library");
  await page.locator("#lib-status .lib-chip", { hasText: "Someday" }).click();
  await page.click('#lib-actions .mini-btn:has-text("Sort Someday")');
  ok(await page.locator("#sheet").isVisible(), "triage sheet did not open");
  const kicker = () => page.locator("#sheet-kicker").textContent();
  ok(/1 of \d+/.test(await kicker()), "no progress counter: " + await kicker());
  await page.click('#sheet .sh-btn:has-text("Keep in Someday")');
  ok(/2 of/.test(await kicker()), "Keep didn't advance");
  ok(writes.length === 0, "Keep wrote something");
  await page.click('#sheet .sh-btn:has-text("Up Next")');
  ok(/3 of/.test(await kicker()), "Up Next didn't advance");
  for (let i = 0; i < 20 && !writes.some(w => w.path.endsWith("/games/reorder")); i++) await page.waitForTimeout(50);
  const promoted = writes.find(w => w.body.s === "queue");
  const reorder = writes.find(w => w.path.endsWith("/games/reorder"));
  ok(promoted, "Up Next sent nothing");
  ok(reorder && reorder.body.ids.at(-1) === promoted.body.id, "promoted game wasn't moved to the bottom of Up Next: " + JSON.stringify(reorder));
  await page.click('#sheet .sh-btn:has-text("Remove")');
  await page.click('#toast button:has-text("Undo")');
  await page.clock.fastForward(8000);
  ok(!writes.some(w => w.path.endsWith("/games/delete")), "an undone remove was still sent");
  await page.click('#sheet .sh-btn:has-text("Remove")');
  await page.clock.fastForward(8000);
  for (let i = 0; i < 20 && !writes.some(w => w.path.endsWith("/games/delete")); i++) await page.waitForTimeout(50);
  ok(writes.some(w => w.path.endsWith("/games/delete")), "remove was never sent");
  await page.keyboard.press("Escape");
  ok(!(await page.locator("#sheet").isVisible()), "Escape didn't close the sheet");
  ok(errors.length === 0, errors.join(" | "));
  await ctx.close();
});

// Someday and finished games live in the Library's status chips: one search over title, genre and platform,
// case-insensitive, diacritics folded, with the sorting tools beside the games they're about.
for (const width of [390, 1280]) {
  await test(`library at ${width}px: Someday and finished games filter, search and offer their tools`, async () => {
    const games = JSON.parse(await readFile(join(ROOT, "games.json"), "utf8"));
    const someday = games.filter(g => g.s === "soon"), done = games.filter(g => g.s === "done");
    const { page, errors, ctx } = await open("index.html#/library", width);
    await page.waitForSelector("#lib-grid .lib-tile");
    const chip = label => page.locator("#lib-status .lib-chip", { hasText: label }).click();
    const count = async () => Number((await page.locator("#lib-count").innerText()).match(/\d+/)[0]);
    const tools = () => page.locator("#lib-actions .mini-btn").allInnerTexts().then(t => t.join("|").toLowerCase());
    ok(await page.locator("#so-toggle, #ar-toggle, #so-panel, #ar-panel").count() === 0, "a cut panel is back");
    ok(await page.locator("#lib-actions").isHidden(), "the default view should be just the games");
    await chip("Someday");
    ok(await count() === someday.length, `Someday counts ${await count()}, data has ${someday.length}`);
    ok(/sort someday/.test(await tools()) && !/fill in/.test(await tools()), "Someday should offer only its own tool");
    const pick = someday.find(g => g.g && /[a-z]/i.test(g.g)) || someday[0];
    const word = pick.t.split(/\s+/).find(w => w.length > 3) || pick.t;
    await page.fill("#lib-search", word.toUpperCase());
    ok(await count() >= 1 && (await page.locator("#lib-grid").innerText()).toLowerCase().includes(word.toLowerCase()), "title search");
    await page.fill("#lib-search", pick.g);
    ok(await count() >= someday.filter(g => (g.g || "").toLowerCase().includes(pick.g.toLowerCase())).length, "genre search");
    await page.fill("#lib-search", pick.p);
    ok(await count() >= 1, "platform search");
    await page.fill("#lib-search", "qzxjv no such game");
    ok(await page.locator("#lib-grid .empty").isVisible(), "no-match state missing");
    ok(/sort someday/.test(await tools()), "a search hid the Someday tool, which works on the full list");
    await page.fill("#lib-search", "");
    await chip("Done");
    ok(await count() === done.length, "Done count");
    ok(!/sort someday/.test(await tools()) && /fill in/.test(await tools()), "Done should offer only Fill in");
    const accent = done.find(g => /[\u00c0-\u024f]/.test(g.t));
    if (accent) {
      await page.fill("#lib-search", accent.t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase());
      ok((await page.locator("#lib-grid").innerText()).includes(accent.t), `diacritics weren't folded for ${accent.t}`);
      await page.fill("#lib-search", "");
    }
    await chip("Playing");
    ok(await page.locator("#lib-actions").isHidden(), "an empty tool row shows");
    ok(await noSideScroll(page), "page scrolls sideways");
    ok(errors.length === 0, errors.join(" | "));
    await ctx.close();
  });
}

await test("covers: tiles ask for SteamGridDB's small copy, and one without a small copy falls back to the original, then to the glyph", async () => {
  const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
  const asked = [];
  const { page, errors, ctx } = await open("index.html#/library", 390, { routes: async p => {
    await p.route("**/covers.json*", async r => { const g = JSON.parse(await readFile(join(ROOT, "games.json"), "utf8")).slice(0, 3); r.fulfill({ json: Object.fromEntries(g.map((x, i) => [x.t.toLowerCase(), `https://cdn2.steamgriddb.com/grid/${"abc"[i].repeat(32)}.png`])) }); });
    await p.route("https://cdn2.steamgriddb.com/**", r => { const u = r.request().url(); asked.push(u.slice(28));
      return /thumb\/a|grid\/b/.test(u) ? r.fulfill({ body: PNG, contentType: "image/png" }) : r.fulfill({ status: 404, body: "" }); });
  } });
  await page.waitForSelector("#lib-grid .lib-tile");
  await page.waitForFunction(() => { const i = [...document.querySelectorAll("#lib-grid .lt-art img.hero-bg-img")].slice(0, 3); return i[0].naturalWidth && i[1].naturalWidth && i[2].style.display === "none"; }, null, { timeout: 5000 });
  const first = asked.filter(u => /\/a{32}/.test(u));
  ok(first.length >= 1 && first.every(u => u.startsWith("/thumb/")), "the original was fetched for a tile: " + first);
  ok(asked.some(u => u.startsWith("/grid/b")), "no fallback to the original");
  ok(await page.locator("#lib-grid .lt-art").nth(2).evaluate(e => e.classList.contains("no-cover")), "a dead cover didn't fall back to the glyph");
  await page.locator("#lib-grid .lib-tile").first().click();
  ok(/\/grid\/a/.test(await page.locator("#sheet .sh-art img").first().getAttribute("src")), "the game sheet should keep the full-size cover");
  ok(errors.length === 0, errors.join(" | "));
  await ctx.close();
});

await test("wrapped: a box uses the tall library art first, then the cover, then the glyph, and wide art is shown whole", async () => {
  const svg = (w, h) => ({ body: `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"/>`, contentType: "image/svg+xml" });
  const done = JSON.parse(await readFile(join(ROOT, "games.json"), "utf8")).filter(g => g.s === "done" && g.cy === 2026).sort((a, b) => (b.r || 0) - (a.r || 0)).slice(0, 4);
  const [a, b, c, d] = done.map(g => g.t.toLowerCase());
  const { page, errors, ctx } = await open("wrapped.html?year=2026", 390, { routes: async p => {
    await p.route("**/wrapped-2026.json*", r => r.fulfill({ status: 404, body: "" })); // the same games.json before and after the freeze
    await p.route("**/covers.json*", r => r.fulfill({ json: { [a]: "https://art.test/cover-a", [b]: "https://art.test/cover-b", [c]: "https://art.test/wide-c", [d]: "https://art.test/dead-d" } }));
    await p.route("**/wrapped-art.json*", r => r.fulfill({ json: { [a]: ["https://art.test/tall-a", "https://art.test/tall-a-big"], [b]: ["https://art.test/dead-b", "https://art.test/dead-b"] } }));
    await p.route("https://art.test/**", r => { const u = r.request().url(); return /dead/.test(u) ? r.fulfill({ status: 404, body: "" }) : r.fulfill(/wide/.test(u) ? svg(460, 215) : svg(300, 450)); });
  } });
  await page.waitForFunction(() => { const x = [...document.querySelectorAll(".wr-shelf .bx")]; return x[1]?.querySelector("img:not(.bx-b)")?.src.endsWith("cover-b") && x[2]?.classList.contains("wide") && x[3]?.classList.contains("none"); }, null, { timeout: 8000 });
  const x = await page.locator(".wr-shelf .bx").evaluateAll(e => e.slice(0, 3).map(n => { const i = n.querySelector("img:not(.bx-b)"); return [i.src.split("/").pop(), getComputedStyle(i).objectFit]; }));
  ok(x[0][0] === "tall-a" && x[0][1] === "cover", "tall art should come first and fill the box: " + x[0]);
  ok(x[2][1] === "contain", "wide art is being cropped");
  // A picture that fails after its card is gone must not throw.
  await page.evaluate(() => { const i = new Image(); bxNext(i); });
  // "Tap the right side to keep going" has to work on the card itself, and a quiz answer must not skip on.
  const at = () => page.locator("#st-count").innerText();
  await page.evaluate(() => openCards());
  await page.mouse.click(300, 300); ok((await at()).startsWith("2 /"), "a tap on the right of the card didn't go on: " + await at());
  await page.evaluate(() => { document.querySelector(".st-q").click(); }); ok(await page.locator(".st-q:disabled").count() === 3 && (await at()).startsWith("2 /"), "a quiz answer skipped the card");
  await page.mouse.click(40, 150); ok((await at()).startsWith("1 /"), "a tap on the left didn't go back: " + await at());
  // The last card of 2026 links on to Steph's TV Wrapped, and a tap on the link's left end isn't a step back.
  const next = "a.st-go[href='https://family-holocron.pages.dev/steph-tv-tracker/wrapped.html?year=2026']";
  await page.addStyleTag({ content: ".story *{animation:none!important}" });
  await page.evaluate(() => { ST.i = ST.cards.length - 1; showCard(); document.querySelector("a.st-go")?.addEventListener("click", e => { e.preventDefault(); window.__went = 1; }); });
  ok(await page.locator(next).count() === 1, "2026's last card has no link to Steph's TV Wrapped");
  const spot = await page.locator(next).boundingBox(), last = await at();
  await page.mouse.click(spot.x + 12, spot.y + spot.height / 2);
  ok(await page.evaluate(() => window.__went === 1) && await at() === last, "a tap on the link stepped the card");
  ok(await page.evaluate(() => { const y = D.year; D.year = 2027; const c = buildCards(D); D.year = y; return !c.some(x => x.html.includes("st-go")); }), "another year links to the 2026 TV page");
  // Every card stays between the header and the buttons: a phone, a small phone, a short laptop.
  const bad = [];
  for (const [w, h] of [[390, 760], [375, 667], [1280, 720]]) {
    await page.setViewportSize({ width: w, height: h });
    await page.evaluate(() => openCards());
    await page.addStyleTag({ content: ".story *{animation:none!important}" });
    for (let i = 0, n = await page.evaluate(() => ST.cards.length); i < n; i++) {
      await page.waitForFunction(() => [...document.querySelectorAll("#st-card img:not(.bx-b)")].every(x => x.complete), null, { timeout: 5000 });
      const over = await page.evaluate(() => { const c = document.getElementById("st-card"), t = s => document.querySelector(s).getBoundingClientRect(); return Math.round(Math.max(c.lastElementChild.getBoundingClientRect().bottom - t(".st-foot").top, t(".st-head").bottom - c.firstElementChild.getBoundingClientRect().top)); });
      if (over > 1) bad.push(`card ${i + 1} runs ${over}px over at ${w}x${h}`);
      await page.keyboard.press("ArrowRight");
    }
  }
  await page.setViewportSize({ width: 844, height: 390 }); // on its side a long card scrolls inside its own box
  await page.evaluate(() => { ST.i = ST.cards.findIndex(c => c.html.includes("Your most played")); showCard(); });
  ok(await page.evaluate(() => document.getElementById("st-card").getBoundingClientRect().bottom <= document.querySelector(".st-foot").getBoundingClientRect().top + 1 && getComputedStyle(document.getElementById("st-card")).overflowY === "auto"), "a card runs under the buttons on its side");
  ok(!bad.length, bad.join("; "));
  ok(errors.length === 0, errors.join(" | "));
  await ctx.close();
});

await test("first paint: the games show while prices are still loading, then prices join what's on screen", async () => {
  const soon = JSON.parse(await readFile(join(ROOT, "games.json"), "utf8")).find(g => g.s === "queue");
  let go; const gate = new Promise(r => { go = r; });
  const { page, errors, ctx } = await open("index.html#/library", 390, { routes: p => p.route("**/deku.json*", async r => { await gate; r.fulfill({ json: { updatedAt: new Date().toISOString(), count: 1, items: [{ s: "x", n: soon.t, p: 5, r: 20, o: 75, l: "ever" }] } }); }) });
  await page.locator("#lib-status .lib-chip", { hasText: "Up next" }).click();
  const tile = page.locator(`#lib-grid .lib-tile[data-id="${soon.id}"]`);
  await tile.evaluate(e => { e.dataset.same = "1"; });
  ok(await tile.locator(".lt-deal").count() === 0 && await page.locator("#deals-sec").isHidden(), "prices before their data");
  await tile.click();
  ok(!/\$5\.00/.test(await page.locator("#sheet").innerText()), "a price in the sheet before its data");
  go();
  await page.waitForSelector(`#lib-grid .lib-tile[data-id="${soon.id}"] .lt-deal`, { state: "attached" });
  ok(await tile.getAttribute("data-same") === "1", "the grid was redrawn under the reader");
  ok(/\$5\.00/.test(await page.locator("#sheet").innerText()), "the open sheet never got its price");
  ok(errors.length === 0, errors.join(" | "));
  await ctx.close();
});

await test("edit mode: the Now tab has a Someday spot, and a tapped game moves there", async () => {
  const { page, writes, errors, ctx } = await open("index.html", 390, { unlocked: true });
  await page.waitForSelector("#queue .card");
  ok(await page.locator("#soon-sec").isHidden(), "the Someday spot shows outside edit mode");
  await page.evaluate(() => setEditMode(true));
  ok(await page.locator("#soon").isVisible() && /\d+ waiting/.test(await page.locator("#soon").innerText()), "no Someday spot in edit mode");
  const id = Number(await page.locator("#queue .card").first().getAttribute("data-id"));
  await page.locator("#queue .card").first().tap();
  ok(await page.locator("#soon").evaluate(e => e.classList.contains("move-target")), "Someday isn't offered as a target");
  await page.locator("#soon").tap();
  for (let i = 0; i < 20 && !writes.length; i++) await page.waitForTimeout(50);
  ok(writes.length === 1 && writes[0].body.id === id && writes[0].body.s === "soon", "wrong write: " + JSON.stringify(writes));
  ok(errors.length === 0, errors.join(" | "));
  await ctx.close();
});

await test("what's new shows on Now and Pick only, the look switch on Now only, and each side page is linked once", async () => {
  const { page, errors, ctx } = await open("index.html", 390);
  await page.waitForSelector("#thor-pill", { state: "attached" });
  for (const t of ["now", "library", "shelf", "owned", "pick", "deals", "board", "hunts", "stats"]) {
    await tab(page, t);
    ok(await page.locator("#news").isVisible() === (t === "now" || t === "pick"), `what's new on ${t}`);
    ok(await page.locator("#look-switch").isVisible() === (t === "now"), `look switch on ${t}`);
  }
  for (const h of ["game-night.html", "owl.html", "thor.html"]) ok(await page.locator(`a[href="${h}"]`).count() === 1, `${h} is linked more than once`);
  ok(errors.length === 0, errors.join(" | "));
  await ctx.close();
});

// ── Visual cleanup of index.html ────────────────────────────────────────────────────────────────
const READ = async (f) => JSON.parse(await readFile(join(ROOT, f), "utf8"));

await test("board tab: locked card without Face ID, never a card; the Thor pill points at it", async () => {
  const { page, errors, ctx } = await open("index.html#/board", 390);
  await page.waitForSelector("#board .empty-card");
  ok(await page.locator("#tab-board").isVisible(), "#/board didn't open the board tab");
  ok(await page.locator("#board .bd-card").count() === 0, "board cards showed while locked");
  await page.waitForSelector("#thorLink:not([hidden])");
  ok(await page.evaluate(() => { const a = document.getElementById("thorLink").getBoundingClientRect(), v = document.getElementById("views-pick").getBoundingClientRect(); return a.top >= v.bottom && a.height >= 40; }), "the Thor Watch link covers the view switch");
  ok((await page.locator("#board").innerText()).includes("private"), "the locked board doesn't say it's private");
  ok(await page.locator("#thor-pill").getAttribute("href") === "#/board", "the Thor pill doesn't lead to the board");
  ok(await page.evaluate(() => Board.guessTitle("https://github.com/HarbourMasters/Shipwright/releases/tag/9.0.5")) === "Shipwright 9.0.5", "GitHub release title guess");
  ok(await page.evaluate(() => Board.guessTitle("https://www.reddit.com/r/AynThor/comments/abc/dual_screen_ds/")) === "dual screen ds", "reddit title guess");
  ok(!errors.length, errors.join(" | "));
  await ctx.close();
});

// A save the Worker refuses must say so and lose nothing: not the card, not what was typed.
await test("board: a refused save keeps the find and the typed text, says so, and works on the next try", async () => {
  let down = true, cards = [], n = 0, hold = null; const adds = [];
  const thor = { inbox: ["k1"], more: [], tinker: [], items: { k1: { title: "Test Port for Android", game: "Test Port", mute_key: "ra:test port", url: "https://example.com/p" } } };
  const { page, errors, ctx } = await open("index.html", 390, { init: () => { localStorage.setItem("fh_session", "t"); localStorage.setItem("fh_sites", '["games"]'); }, routes: async (page) => {
    await page.route(/\/thor\.json/, r => r.fulfill({ json: thor }));
    await page.route(/\/thor-decisions\.json/, r => r.fulfill({ json: {} }));
    await page.route(/workers\.dev/, async r => {
      const req = r.request(), path = new URL(req.url()).pathname;
      const send = (json, status = 200) => r.fulfill({ status, json, headers: { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*" } });
      if (req.method() === "OPTIONS") return send({});
      if (path === "/auth/me") return send({ sites: ["games"] });
      if (path === "/board/save") {
        adds.push(req.postDataJSON().card.t);
        await hold;
        if (down) return send({ error: "GitHub is down" }, 502);
        cards = [...cards, { ...req.postDataJSON().card, id: "b0000000" + ++n }];
      }
      if (path === "/thor/decide") return down ? send({ error: "GitHub is down" }, 502) : send({});
      return send({ v: 1, updatedAt: "u" + n, copies: [], skip: [], cards });
    });
  } });
  await page.evaluate(() => { location.hash = "#/board"; });
  const find = page.locator("#board .bd-card.virt"), said = async (k) => { for (let i = 0; i < 50 && errors.length < k; i++) await page.waitForTimeout(100); assert.deepEqual(errors, Array(k).fill("alert: Couldn't save: GitHub is down")); };   // open() keeps alerts with the errors
  await find.waitFor();

  await find.locator(".bd-no").click(); await said(1);
  assert.equal(await find.count(), 1, "a refused pass hid the find");

  await page.fill("#bd-in", "My idea"); await page.selectOption("#bd-dev", "deck");
  await page.evaluate(() => { Board.add(); Board.add(); }); await said(2);   // a double tap is one save
  assert.deepEqual(adds, ["My idea"]);
  await page.waitForFunction(() => document.getElementById("bd-go").textContent === "+ Add");
  assert.deepEqual([await page.inputValue("#bd-in"), await page.inputValue("#bd-dev")], ["My idea", "deck"]);

  down = false;
  await page.click("#bd-go"); await page.locator("#board .bd-card:not(.virt)").waitFor();
  assert.equal(await page.inputValue("#bd-in"), "", "the box kept a saved idea");
  // The save is held open until the box has changed under it.
  const saved = (k) => page.waitForFunction(k => document.querySelectorAll("#board .bd-card:not(.virt)").length === k, k);
  let release; const held = () => { hold = new Promise(r => { release = r; }); };
  held(); await page.fill("#bd-in", "Second"); await page.evaluate(() => Board.add()); await page.selectOption("#bd-dev", "miyoo"); release(); await saved(2);
  assert.deepEqual([await page.inputValue("#bd-in"), await page.inputValue("#bd-dev")], ["", "miyoo"], "a device picked during the save was dropped");
  held(); await page.fill("#bd-in", "Another"); await page.evaluate(() => Board.add()); await page.fill("#bd-in", "Third, still typing"); release(); await saved(3);
  assert.equal(await page.inputValue("#bd-in"), "Third, still typing", "a finished save wiped what was typed since");
  await find.locator(".bd-no").click(); await find.waitFor({ state: "detached" });
  await said(2);
  await ctx.close();
});

await test("library: Everything I own lists library.json, matches tracked games by title, offers + Track for the rest", async () => {
  const { page, errors, ctx } = await open("index.html#/library", 390);
  await page.locator("#vw-owned").click();
  await page.waitForSelector("#own-lib .own-tile");
  ok(await page.locator("#lib-tracked").isHidden(), "the tracked grid still shows in Owned");
  const lib = JSON.parse(await readFile(new URL("../library.json", import.meta.url), "utf8"));
  const total = (lib.steam || []).length + (lib.ra || []).length;
  ok((await page.locator("#own-lib .lib-count").innerText()).startsWith(total + " games"), "Owned count isn't Steam + RA");
  await page.locator("#own-lib .lib-chip", { hasText: "Not tracked yet" }).click();
  const href = await page.locator("#own-lib .own-track").first().getAttribute("href");
  ok(/^add\.html\?t=.+&p=(steam|retro)&s=soon$/.test(href), "+ Track link: " + href);
  await page.locator("#own-search").type("ab");
  ok(await page.evaluate(() => document.activeElement.id) === "own-search", "typing in the Owned search lost focus");
  await page.locator("#vw-library").click();
  ok(await page.locator("#lib-grid .lib-tile").count() > 0, "Tracked didn't come back");
  ok(!errors.length, errors.join(" | "));
  await ctx.close();
});

await test("release radar: hidden without radar.json; with it, two rows in Deals, tracked/owned marked, + Someday for the rest", async () => {
  const none = await open("index.html#/deals", 390, { routes: p => p.route("**/radar.json*", r => r.fulfill({ status: 404, body: "" })) });
  await none.page.waitForSelector("#stats .stat-n", { state: "attached" });
  ok(await none.page.locator("#radar-sec").isHidden(), "radar shows with no radar.json");
  await none.ctx.close();
  const games = JSON.parse(await readFile(new URL("../games.json", import.meta.url), "utf8"));
  const x = (id, name, extra = {}) => ({ id, name, url: "https://www.igdb.com/games/x" + id, released: "2026-11-20", platforms: ["PC", "Switch 2"], add: "steam", genre: "RPG", cover: null, rating: 88, ratings: 9, hypes: 3, summary: null, tracked: null, owned: false, ...extra });
  const radar = { updatedAt: "2026-12-02T15:23:00Z", month: "2026-12", hot: [x(1, games[0].t), x(2, "Radar Test Owned", { owned: true }), x(3, "Radar Test New", { add: "switch2" })], gems: [x(4, "Radar Test Gem")] };
  const { page, errors, ctx } = await open("index.html#/deals", 390, { routes: p => p.route("**/radar.json*", r => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(radar) })) });
  await page.waitForSelector("#radar-sec .rd-card");
  ok((await page.locator("#radar-sec .rd-row").count()) === 2, "radar should have a hot row and a gems row");
  const cards = page.locator("#radar-sec .rd-card");
  ok(await cards.nth(0).locator(".rd-add").count() === 0, "a tracked game offers + Someday");
  ok((await cards.nth(1).innerText()).includes("Owned"), "an owned game isn't marked owned");
  ok(await cards.nth(2).locator(".rd-add").getAttribute("href") === "add.html?t=Radar%20Test%20New&p=switch2&s=soon", "+ Someday link");
  ok((await page.locator("#radar-heading").innerText()).includes("December 2026"), "month label");
  ok(await noSideScroll(page), "the radar makes Deals scroll sideways");
  await page.locator("#radar-sec").screenshot({ path: "/tmp/radar-phone.png" }).catch(() => {});
  ok(!errors.length, errors.join(" | "));
  await ctx.close();
});

await test("deku deals: hidden without deku.json; with it, a deals row in Deals (lows first, shortlist first), a price on tracked games", async () => {
  const none = await open("index.html#/deals", 390, { routes: p => p.route("**/deku.json*", r => r.fulfill({ status: 404, body: "" })) });
  await none.page.waitForSelector("#stats .stat-n", { state: "attached" });
  ok(await none.page.locator("#deals-sec").isHidden(), "deals row shows with no deku.json");
  await none.ctx.close();
  const games = JSON.parse(await readFile(new URL("../games.json", import.meta.url), "utf8"));
  const soon = games.find(g => g.s === "soon");
  const deku = { updatedAt: "2026-12-05T13:00:00Z", count: 4, onSale: 3, lowest: 1, items: [
    { n: "Deku Test Ever", s: "deku-test-ever", p: 4.99, r: 49.99, o: 90, l: "ever" },
    { n: soon.t, s: "deku-soon", p: 9.99, r: 19.99, o: 50, l: "match" },
    { n: "Deku Plain Sale", s: "deku-plain", p: 5, r: 10, o: 50 },
    { n: "Deku Full Price", s: "deku-full", p: 19.99 },
    { n: "Deku Owned On Steam", s: "deku-owned", p: 2, r: 20, o: 90, l: "ever" } ] };
  const { page, errors, ctx } = await open("index.html#/deals", 390, { routes: async p => {
    await p.route("**/deku.json*", r => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(deku) }));
    await p.route("**/library.json*", r => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ steam: [{ appid: 9, name: "Deku Owned On Steam" }], ra: [] }) })); } });
  await page.waitForSelector("#deals-sec .dk-card");
  await page.waitForFunction(() => OWN_SET.size > 0);
  const names = await page.locator("#deals-sec .dk-card .rd-name").allInnerTexts();
  ok(names.length === 2 && names[0] === soon.t && names[1] === "Deku Test Ever", "At a low: shortlist first, then lowest ever: " + names.join(" | "));
  ok((await page.locator("#deals-sec .lib-count").innerText()).includes("1 game you already own is left out"), "the owned deal isn't reported as left out");
  ok(await page.locator('#deals-sec .lib-chip[data-view="new"]').count() === 0, "no New lows chip when nothing is dated");
  await page.locator('#deals-sec .lib-chip[data-view="all"]').click();
  ok(await page.locator("#deals-sec .dk-card").count() === 3, "Everything on sale should list the 3 sales");
  ok(await page.locator("#deals-sec .dk-art").first().getAttribute("href") === "https://www.dekudeals.com/items/deku-soon", "deal links to its Deku page");
  ok(!(await page.content()).includes("/wishlist/"), "a wishlist link (it carries the private id) leaked into the page");
  await page.evaluate(id => openGame(id), soon.id);
  ok((await page.locator("#sheet .gs-facts").innerText()).includes("$9.99"), "the game sheet shows the Deku price");
  ok(await noSideScroll(page), "the deals row makes the page scroll sideways");
  ok(!errors.length, errors.join(" | "));
  await ctx.close();
  // New lows: dated lowest-ever games in the last 7 days come first, newest first, as the default view
  const fresh = { ...deku, items: [ ...deku.items,
    { n: "Deku New Older", s: "deku-new-older", p: 3, r: 30, o: 90, l: "ever", f: "2026-12-02" },
    { n: "Deku New Today", s: "deku-new-today", p: 6, r: 12, o: 50, l: "ever", f: "2026-12-05" },
    { n: "Deku Stale Low", s: "deku-stale", p: 1, r: 10, o: 90, l: "ever", f: "2026-11-01" } ] };
  const n2 = await open("index.html#/deals", 390, { routes: p => p.route("**/deku.json*", r => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(fresh) })) });
  await n2.page.waitForSelector("#deals-sec .dk-card");
  ok(await n2.page.locator('#deals-sec .lib-chip[data-view="new"]').getAttribute("aria-pressed") === "true", "New lows should be the default view when there are some");
  const fn = await n2.page.locator("#deals-sec .dk-card .rd-name").allInnerTexts();
  ok(fn.join("|") === "Deku New Today|Deku New Older", "New lows: last 7 days only, newest first: " + fn.join(" | "));
  ok(await n2.page.locator("#deals-sec .dk-new").count() === 2, "each new low carries a New low tag");
  ok(await noSideScroll(n2.page), "the New lows row makes the page scroll sideways");
  ok(!n2.errors.length, n2.errors.join(" | "));
  await n2.ctx.close();
});

await test("index.html layout: four tabs in order, each holding its sections in order; section ids intact", async () => {
  const { page, errors, ctx } = await open("index.html", 390);
  await page.waitForSelector("#tn-list .tn-row", { state: "attached" });
  ok((await page.locator("#tabbar [role=tab]").evaluateAll(els => els.map(e => e.dataset.tab))).join() === "now,library,pick,stats", "tab order");
  const groups = { now: ["now", "queue", "ongoing"], library: ["library", "lib-grid"], pick: ["tonight-sec", "sitting", "gotm-sec"], deals: ["steam-sec", "deals-sec", "radar-sec"], stats: ["stats", "yl-toggle"] };
  for (const [t, order] of Object.entries(groups)) {
    await tab(page, t);
    const tops = [];
    for (const id of order) {
      ok(await page.locator("#" + id).evaluate((e, t) => !!e.closest("#tab-" + t), t), `#${id} isn't in the ${t} tab`);
      tops.push(await page.locator("#" + id).evaluate(e => e.getBoundingClientRect().top + scrollY));
    }
    ok(tops.every((v, i) => i === 0 || v > tops[i - 1]), `${t} out of order: ` + order.map((id, i) => `${id}@${Math.round(tops[i])}`).join(" "));
  }
  // The ids usage.js counts taps on must all still exist (a renamed id silently stops its counts).
  const usage = await page.evaluate(() => TrackerUsage.SECTIONS.index.map(id => [id, !!document.getElementById(id)]));
  ok(usage.every(([, here]) => here), "usage.js section id missing: " + usage.filter(([, h]) => !h).map(([i]) => i));
  await tab(page, "now");
  ok(await page.locator("#play-check").evaluate(e => e.previousElementSibling.id === "now"), "play-check isn't directly under Now Playing");
  ok(await page.locator("#now").evaluate(e => e.getBoundingClientRect().top) < 300, "Now Playing starts too low on a phone");
  ok(await noSideScroll(page), "page scrolls sideways");
  ok(errors.length === 0, errors.join(" | "));
  await ctx.close();
});

await test("index.html at 390x844: the first Now Playing card is on the first screen", async () => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  await page.route("**/*", r => r.request().url().startsWith(BASE) ? r.continue() : r.abort());
  await page.goto(BASE + "/index.html?look=classic");
  await page.waitForSelector("#now .hero-card");
  const box = await page.locator("#now .hero-card").first().boundingBox();
  ok(box.y + 240 <= 844, `first card starts at ${Math.round(box.y)}px, its art and title would fall below the fold`);
  await ctx.close();
});

for (const width of [390, 1280]) {
  await test(`index.html at ${width}px: stats in Cinzel, six in a row on desktop, 3x2 on a phone`, async () => {
    const { page, ctx } = await open("index.html", width);
    await page.waitForSelector("#stats .stat-n", { state: "attached" });
    await tab(page, "stats");
    ok(await page.locator("#stats .stat-n").first().evaluate(e => /Cinzel/.test(getComputedStyle(e).fontFamily)), "stat numbers aren't Cinzel");
    const tops = await page.locator("#stats .stat").evaluateAll(els => els.map(e => Math.round(e.getBoundingClientRect().top)));
    const rows = [...new Set(tops)].length;
    ok(tops.length === 6, `${tops.length} stat tiles`);
    ok(width === 1280 ? rows === 1 : rows === 2 && tops.filter(t => t === tops[0]).length === 3, `stat rows: ${tops}`);
    ok(await page.locator("#stats .stat").evaluateAll(els => els.every(e => e.scrollWidth <= e.clientWidth + 1)), "a stat tile overflows");
    ok(await noSideScroll(page), "page scrolls sideways");
    await ctx.close();
  });

  await test(`index.html at ${width}px: nothing a person reads is under 12px`, async () => {
    const { page, ctx } = await open("index.html", width);
    await page.waitForSelector("#tn-list .tn-row", { state: "attached" });
    await page.evaluate(() => { if (!open.yl) tog("yl"); });
    // Every tab at once for this check: un-hide them all, as if each were the one showing.
    await page.evaluate(() => { document.querySelectorAll(".tab").forEach(t => { t.hidden = false; }); renderLibrary(); });
    const small = await page.evaluate(() => [...document.querySelectorAll("body *")]
      .filter(e => !e.closest("svg,script,style,[hidden],.korok-spot,#korok-hestu") && getComputedStyle(e).display !== "none" && getComputedStyle(e).visibility !== "hidden")
      .filter(e => [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()))
      .map(e => ({ s: parseFloat(getComputedStyle(e).fontSize), c: e.className || e.tagName, t: e.textContent.trim().slice(0, 18) }))
      .filter(x => x.s < 11.99));
    ok(small.length === 0, `${small.length} under 12px, e.g. ${JSON.stringify(small.slice(0, 3))}`);
    ok(await noSideScroll(page), "page scrolls sideways");
    await ctx.close();
  });

  await test(`index.html at ${width}px: Up Next is cover thumbnails, one height, numbered 1..N in array order, title only`, async () => {
    const games = await READ("games.json");
    const { page, ctx } = await open("index.html", width);
    await page.waitForSelector("#queue .card");
    const hs = await page.locator("#queue .card").evaluateAll(els => els.map(e => Math.round(e.getBoundingClientRect().height)));
    ok(new Set(hs).size === 1, `tile heights differ: ${[...new Set(hs)]}`);
    ok(Math.max(...hs) <= 150, `tiles are too tall for thumbnails: ${Math.max(...hs)}px`);
    const queue = games.filter(g => g.s === "queue");
    const nums = await page.locator("#queue .qnum").allInnerTexts();
    ok(nums.join() === queue.map((_, i) => i + 1).join(), "queue numbering isn't 1..N");
    const titles = await page.locator("#queue .gtitle").allInnerTexts();
    ok(titles.join("|") === queue.map(g => g.t).join("|"), "queue order doesn't follow games.json");
    const extra = await page.locator("#queue .plat, #queue .hltb, #queue .note-pill, #queue .queued-pill, #queue .ach, #queue .genre-tag, #queue .yr").count();
    ok(extra === 0, `${extra} pills still on Up Next tiles (they belong in the sheet)`);
    const withNote = queue.find(g => g.note);
    if (withNote) ok((await page.locator(`#queue .card[data-id="${withNote.id}"]`).getAttribute("title")).includes(withNote.note), "the note isn't in the tooltip");
    ok(await noSideScroll(page), "page scrolls sideways");
    await ctx.close();
  });

  await test(`index.html at ${width}px: Now Playing is compact (title on the art, card at most 300px tall)`, async () => {
    const { page, ctx } = await open("index.html", width);
    await page.waitForSelector("#now .hero-card");
    ok(await page.locator("#now .hero-art .hero-title").count() === await page.locator("#now .hero-card").count(), "title isn't on the art");
    const h = await page.locator("#now .hero-card").evaluateAll(els => Math.max(...els.map(e => e.getBoundingClientRect().height)));
    ok(h <= 300, `a Now Playing card is ${Math.round(h)}px tall`);
    ok(await page.locator("#now .genre-tag, #now .yr, #now .note-pill").count() === 0, "sheet-only facts are back on the Now card");
    await ctx.close();
  });

  await test(`index.html at ${width}px: the Zelda layer stays cut (no hearts, wallet, fairy frames or title Triforce)`, async () => {
    const { page, ctx } = await open("index.html", width);
    await page.waitForSelector("#now .hero-card, #now .empty-card", { state: "attached" });
    ok(await page.locator("#hearts, #wallet, .gf-gold, #gf").count() === 0, "a Zelda piece is back");
    const mark = await page.evaluate(() => getComputedStyle(document.querySelector("h1"), "::after").getPropertyValue("mask-image") || "none");
    ok(!/svg/.test(mark), "the title Triforce is back");
    await ctx.close();
  });
}

await test("index.html GOTM: three least-time-left picks, '+N more' expands and is remembered; rules and links stay", async () => {
  const { page, ctx } = await open("index.html", 390);
  await page.waitForSelector("#gotm-sec .gotm-row", { state: "attached" });
  await tab(page, "pick");
  const gotm = await READ("gotm.json");
  const games = await READ("games.json");
  const flair = new Set(games.filter(g => g.gotmFlair).map(g => g.gotm));
  const left = await page.evaluate(() => GOTM.picks.filter(p => !p.retired).filter(p => { const g = gameForPick(p); return !(g && g.gotmFlair); }).map(p => p.monthsLeft).sort((a, b) => a - b));
  const shown = await page.locator("#gotm-sec .gotm-rows:not(.gotm-more) .gotm-row").count();
  ok(shown === Math.min(3, left.length), `${shown} rows shown, ${left.length} claimable`);
  const labels = await page.locator("#gotm-sec .gotm-rows:not(.gotm-more) .gotm-left").allInnerTexts();
  ok(labels.every((l, i) => l.trim() === (left[i] === 1 ? "LAST" : left[i] + "mo left")), `shown picks aren't the least time left: ${labels} vs ${left.slice(0, 3)}`);
  if (left.length > 3) {
    const btn = page.locator("#gotm-toggle");
    ok((await btn.innerText()).trim() === `+${left.length - 3} more`, "toggle label");
    ok(await page.locator("#gotm-more").isHidden(), "the rest should start hidden");
    await btn.click();
    ok(await page.locator("#gotm-more .gotm-row").count() === left.length - 3, "expanding didn't show the rest");
    ok(await page.evaluate(() => JSON.parse(localStorage.getItem("gt_panels")).gm === true), "choice wasn't saved with the panel state");
    await page.reload(); await page.waitForSelector("#gotm-sec .gotm-row", { state: "attached" });
    ok(await page.locator("#tab-pick").isVisible(), "the Pick tab wasn't remembered across the reload");
    ok(await page.locator("#gotm-more").isVisible(), "the expanded choice didn't survive a reload");
    await page.click("#gotm-toggle");
    ok(await page.locator("#gotm-more").isHidden(), "collapsing didn't hide the rest");
  }
  ok(await page.locator('#gotm-sec a[href*="reddit"]').count() >= 1 || /r\/SBCGaming/.test(await page.locator("#gotm-sec .gotm-sub").innerText()), "club link missing");
  ok(/only|differ every month/i.test(await page.locator("#gotm-sec .gotm-foot").innerText()), "rules note missing");
  ok(gotm.picks && flair.size >= 0, "gotm data");
  await ctx.close();
});

await test("platform glyphs: pixel SVGs replace the emoji fallbacks on index, wrapped and owl", async () => {
  const EMOJI = /[\u{1F3AE}\u{1F5A5}\u{1F4F1}\u{1F4BB}\u{1F47E}]/u;
  const a = await open("index.html", 390);
  await a.page.waitForSelector("#now .hero-bg-fallback");
  ok(await a.page.locator("#now .hero-bg-fallback svg.pglyph").count() > 0, "no glyph on Now Playing");
  ok(await a.page.locator("#queue .hero-bg-fallback svg.pglyph").count() > 0, "no glyph on Up Next");
  const fb = await a.page.locator(".thumb-placeholder, .hero-bg-fallback").allInnerTexts();
  ok(!fb.some(t => EMOJI.test(t)), "an emoji fallback is still showing");
  ok(await a.page.locator(".pglyph").first().evaluate(e => e.getBoundingClientRect().width > 8), "glyph has no size");
  ok(await a.page.locator(".hero-bg-fallback svg rect").first().evaluate(e => e.getAttribute("fill") === null && getComputedStyle(e.closest("svg")).fill !== "none"), "glyph isn't coloured through currentColor");
  await a.ctx.close();
  const w = await open("wrapped.html", 390);
  await w.page.waitForSelector(".bx.none .bx-ph");
  ok(await w.page.locator(".bx-ph svg.pglyph").count() > 0, "no glyph in Wrapped");
  ok(!(await w.page.locator(".bx-ph").allInnerTexts()).some(t => EMOJI.test(t)), "emoji left in Wrapped");
  ok(await noSideScroll(w.page), "wrapped scrolls sideways");
  await w.ctx.close();
  const o = await open("owl.html", 390, { reducedMotion: "reduce" });
  await o.page.waitForSelector("#owl");
  const src = await o.page.evaluate(() => typeof GTGlyph === "object" && GTGlyph.svg("steam").includes("pglyph"));
  ok(src, "owl.html can't draw glyphs");
  await o.ctx.close();
});

// A hanging Korok must leave a 6px margin around every link, button and text on the page.
for (const [path, spot] of [["wrapped.html", "wrapped-hang"], ["owl.html", "owl-hang"]]) {
  for (const width of [390, 1280]) {
    await test(`${path} at ${width}px: the ${spot} Korok doesn't sit on a control or text`, async () => {
      const { page, ctx } = await open(path, width);
      await page.waitForSelector(".korok-top .korok-btn");
      await page.waitForTimeout(400);
      const hits = await page.evaluate(() => {
        const rect = e => { const r = e.getBoundingClientRect(); return { l: r.left + scrollX, t: r.top + scrollY, r: r.right + scrollX, b: r.bottom + scrollY }; };
        // Only the part of the Korok that shows counts: its wrapper clips it to a 22px strip.
        const b = document.querySelector(".korok-top .korok-btn"), rb = rect(b), rw = rect(b.closest(".korok-spot")), P = 6;
        const r0 = { l: rb.l, r: rb.r, t: Math.max(rb.t, rw.t), b: Math.min(rb.b, rw.b) };
        const r = { l: r0.l - P, t: r0.t - P, r: r0.r + P, b: r0.b + P };
        return [...document.querySelectorAll("body *")]
          .filter(e => !e.closest(".korok-spot,#korok-hestu,.korok-counter,script,style,dialog,[hidden]") && getComputedStyle(e).visibility !== "hidden" && getComputedStyle(e).display !== "none")
          .filter(e => e.matches("a,button,input,select,textarea,summary,[role=button],canvas,img,svg") || [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()))
          .filter(e => !e.contains(b) && !b.contains(e))
          .filter(e => { const q = rect(e); return q.r > q.l && q.b > q.t && q.l < r.r && q.r > r.l && q.t < r.b && q.b > r.t; })
          .map(e => e.tagName + "." + e.className + ":" + e.textContent.trim().slice(0, 14));
      });
      ok(hits.length === 0, `Korok is within 6px of: ${hits.join(" | ")}`);
      ok(await page.evaluate(() => { const r = document.querySelector(".korok-top .korok-btn").getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth; }), "Korok is off screen");
      await ctx.close();
    });
  }
}
await test("Korok contract: every page keeps its spot ids, repo and a total of 12", async () => {
  const want = { "index.html": ["index", "index-hang", "index-low"], "add.html": ["add", "add-hang"], "owl.html": ["owl", "owl-hang", "owl-low"], "wrapped.html": ["wrapped", "wrapped-hang"] };
  for (const [f, ids] of Object.entries(want)) {
    const html = await readFile(join(ROOT, f), "utf8");
    const tag = /<script[^>]*src="korok\.js"[^>]*>/.exec(html)[0];
    ok(/data-repo="game-tracker"/.test(tag) && /data-total="12"/.test(tag), `${f}: repo/total`);
    const got = /data-spots="([^"]*)"/.exec(tag)[1].split(",").map(x => x.split(":")[0]);
    ok(got.join() === ids.join(), `${f}: spot ids ${got} != ${ids}`);
    ok(/data-spots="([^"]*)"/.exec(tag)[1].split(",").every(x => /^[a-z-]+:\d+%(:top)?$/.test(x)), `${f}: spot syntax`);
  }
});

// Reduced motion: nothing on any page keeps moving, hover doesn't shift a card, and the
// content is still there. (The Hestu moment has its own test.)
for (const path of ["index.html", "add.html", "owl.html", "wrapped.html"]) {
  await test(`${path}: reduced motion leaves no animation running`, async () => {
    const { page, errors, ctx } = await open(path, 390, { reducedMotion: "reduce" });
    await page.waitForTimeout(1200);
    const running = await page.evaluate(() => document.getAnimations().filter(a => a.playState === "running").map(a => a.animationName || a.transitionProperty || a.constructor.name));
    ok(running.length === 0, `still animating: ${[...new Set(running)].join(", ")}`);
    ok(errors.length === 0, errors.join(" | "));
    await ctx.close();
  });
}
await test("index.html: reduced motion keeps card hover from moving the card", async () => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: "reduce" });
  const page = await ctx.newPage();
  await page.route("**/*", r => r.request().url().startsWith(BASE) ? r.continue() : r.abort());
  await page.goto(BASE + "/index.html?look=classic");
  await page.waitForSelector("#queue .card");
  await page.hover("#queue .card");
  ok(await page.locator("#queue .card").first().evaluate(e => getComputedStyle(e).transform) === "none", "card moved on hover");
  await ctx.close();
});

await test("fill-in finished games: picking a year and rating sends cy/cm/r", async () => {
  const { page, writes, errors, ctx } = await open("index.html", 390, { unlocked: true });
  await page.waitForSelector("#tn-list .tn-row", { state: "attached" });
  await tab(page, "library");
  await page.locator("#lib-status .lib-chip", { hasText: "Done" }).click();
  const btn = page.locator('#lib-actions .mini-btn', { hasText: "Fill in" });
  ok(await btn.count() === 1, "no Fill in button (are there still finished games missing data?)");
  await btn.click();
  // A game released this year offers just one year chip (e.g. Digseum, 2026), so only pick the
  // second, non-default chip when there is one.
  const chips = page.locator("#fin-y .chip");
  await chips.first().waitFor();
  const y = chips.nth((await chips.count()) > 1 ? 1 : 0);
  const year = Number(await y.textContent());
  await y.click();
  await page.selectOption("#fin-m", "3");
  if (await page.locator("#fin-r").count()) await page.click('#fin-r .chip:has-text("8")');
  await page.click("#fin-save");
  const w = writes.at(-1);
  ok(w && w.body.cy === year && w.body.cm === 3, "sent " + JSON.stringify(w));
  ok(errors.length === 0, errors.join(" | "));
  await ctx.close();
});

for (const width of [390, 1280]) {
  await test(`Coming soon at ${width}px: unfinished games with a future release, soonest first, dated, and a tap opens the sheet`, async () => {
    const games = await READ("games.json");
    const { page, ctx } = await open("index.html#/now", width);
    await page.waitForSelector("#queue .card");
    const today = await page.evaluate(() => { const n = new Date(); return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, "0")}-${String(n.getDate()).padStart(2, "0")}`; });
    const want = games.filter(g => g.release && g.release >= today && !["done", "dropped"].includes(g.s)).sort((a, b) => a.release.localeCompare(b.release));
    if (!want.length) { ok(await page.locator("#coming-sec").isHidden(), "Coming soon shows with nothing coming"); await ctx.close(); return; }
    ok(await page.locator("#coming-sec").isVisible(), "Coming soon is hidden");
    const titles = await page.locator("#coming .gtitle").allInnerTexts();
    ok(titles.join("|") === want.map(g => g.t).join("|"), `wrong games or order: ${titles}`);
    ok((await page.locator("#coming .cs-when").allInnerTexts()).every(t => t.trim().length > 0), "a tile has no date");
    ok(await noSideScroll(page), "page scrolls sideways");
    await page.locator("#coming .card").first().click();
    ok(await page.locator("dialog[open] .sh-title").count() === 1, "a tap didn't open the game sheet");
    await ctx.close();
  });
}

await test("press feel: buttons sink while pressed, filled buttons sit on a ledge, cards dip, keyboard gets a ring", async () => {
  const { page, ctx } = await open("index.html#/now", 1280);
  await page.waitForSelector("#queue .card");
  const pressed = async (sel) => {
    await page.locator(sel).first().hover();
    await page.mouse.down(); await page.waitForTimeout(120);
    const t = await page.locator(sel).first().evaluate(e => e.matches(":active") ? getComputedStyle(e).transform : "not pressed: " + document.elementFromPoint(...(r => [r.x + r.width / 2, r.y + r.height / 2])(e.getBoundingClientRect()))?.outerHTML.slice(0, 80));
    await page.mouse.up(); await page.mouse.move(0, 0); await page.waitForTimeout(150);
    return t;
  };
  { const t = await pressed("#tb-library"); ok(t.startsWith("matrix"), "a tab button doesn't move when pressed: " + t); }
  await page.click("#tb-now"); await page.waitForTimeout(200);
  ok(await page.locator("#tb-now").evaluate(e => getComputedStyle(e).boxShadow) !== "none", "the selected tab has no ledge");
  { const t = await pressed("#queue .card"); ok(t.startsWith("matrix"), "an Up Next tile doesn't dip when pressed: " + t); }
  await page.keyboard.press("Tab");
  await page.locator("#tb-library").focus(); await page.keyboard.press("ArrowLeft").catch(() => {});
  const ring = await page.evaluate(() => { const e = document.activeElement; return e && e.tagName === "BUTTON" ? getComputedStyle(e).outlineStyle : "skip"; });
  ok(ring === "skip" || ring !== "none", "a focused button has no ring");
  await ctx.close();
});

await test("play check at 390px: folded to one line that counts the rows, and opens on a tap", async () => {
  const { page, ctx } = await open("index.html", 390);
  await page.waitForSelector("#tn-list .tn-row", { state: "attached" });
  const n = await page.locator("#play-check .pc-item").count();
  if (n === 0) { await ctx.close(); return; }
  ok(!(await page.locator("#play-check details").evaluate(d => d.open)), "the play check isn't folded on a phone");
  ok((await page.locator("#play-check summary").innerText()).includes(String(n)), "the summary doesn't count the rows");
  ok(await page.locator("#play-check").evaluate(e => e.getBoundingClientRect().height) < 60, "the folded play check is too tall");
  await page.click("#play-check summary");
  ok(await page.locator("#play-check .pc-item").first().isVisible(), "a tap didn't open it");
  await ctx.close();
});

await test("play check: Playing writes s:playing; ✕ hides the row and survives a reload", async () => {
  const { page, writes, errors, ctx } = await open("index.html", 1280, { unlocked: true });
  await page.waitForSelector("#tn-list .tn-row", { state: "attached" });
  const items = page.locator("#play-check .pc-item");
  const n = await items.count();
  if (n === 0) { await ctx.close(); return; }            // nothing to check today; not a failure
  const goBtn = page.locator('#play-check button.pc-btn.go').first();
  let started = 0;
  if (await goBtn.count()) {
    await goBtn.click();
    ok(writes.at(-1).body.s === "playing", "sent " + JSON.stringify(writes.at(-1)));
    started = 1;
  }
  const left = await items.count();
  if (left) {
    await page.locator("#play-check .pc-btn.x").first().click();
    ok(await items.count() === left - 1, "✕ didn't hide the row");
    await page.reload();
    await page.waitForSelector("#tn-list .tn-row", { state: "attached" });
    // The stubbed Worker answers 200, so a game "started" above is remembered as saved and
    // stays started across the reload, and the hidden row stays gone.
    ok(await page.locator("#play-check .pc-item").count() === n - 1 - started, "a row came back after reload");
  }
  ok(errors.length === 0, errors.join(" | "));
  await ctx.close();
});

await test("add.html: ?s=playing&p=retro prefills a new playing game from today", async () => {
  const { page, errors, ctx } = await open("add.html?t=Yoshi%27s%20Story&s=playing&p=retro", 390);
  await page.waitForFunction(() => document.getElementById("t").value === "Yoshi's Story");
  ok(await page.inputValue("#s") === "playing", "status not prefilled");
  ok(await page.inputValue("#p") === "retro", "platform not prefilled");
  ok(/^\d{4}-\d{2}-\d{2}$/.test(await page.inputValue("#start")), "start not set");
  ok(await noSideScroll(page), "add.html scrolls sideways");
  ok(errors.length === 0, errors.join(" | "));
  await ctx.close();
});

// A link decides ?t= and ?gotm=, and a title can hold anything: both are shown as text, never run.
await test("add.html: markup in a link, a title or a server error is shown as text, never run", async () => {
  const bad = '"></option></select><img src=x onerror="window.__ran=1">';
  const { page, writes, errors, ctx } = await open(`add.html?t=${encodeURIComponent(bad)}&gotm=${encodeURIComponent(bad)}`, 390);
  await page.waitForFunction(b => document.getElementById("gotm").value === b, bad);   // kept as is, as one option
  ok(await page.inputValue("#t") === bad, "title not prefilled");
  await page.evaluate(b => { showMsg("Error: " + b, false); roShowMsg("Error: " + b, false); }, bad);
  ok(await page.innerText("#msg") === "Error: " + bad, "the message isn't plain text");
  await page.evaluate(b => showMsg(`Saved "${b}".`, true, { link: true, warn: triggerWarning({ triggers: [{ ok: false, workflow: b }] }, "Saved") }), bad);
  ok(await page.locator("#msg a").getAttribute("href") === "index.html", "no tracker link");
  ok((await page.innerText("#msg")).includes("Saved, but couldn't auto-trigger"), "no warning line");
  await page.waitForTimeout(300);   // time for an injected image to fail and fire
  ok(await page.locator("#form-area img").count() === 0, "markup became an element");
  ok(!(await page.evaluate(() => window.__ran)), "a script from the link ran");
  ok(writes.length === 0, "something was sent");
  ok(errors.length === 0, errors.join(" | "));
  await ctx.close();
});

for (const width of [390, 1280]) {
  await test(`owl.html at ${width}px: three answers, Yes rerolls, No starts the game`, async () => {
    // Reduced motion skips the typewriter, so every line lands at once.
    const { page, writes, errors, ctx } = await open("owl.html", width, { reducedMotion: "reduce", unlocked: true });
    const answer = async () => { const b = page.locator(".choice:not([disabled])").first(); await b.waitFor(); await b.click(); };
    await answer(); await answer(); await answer();               // device, time, mood
    await page.waitForSelector("#pick.show");
    ok(await page.locator("#count").innerText() !== "", "no pick counter");
    const first = await page.locator(".pick-title").innerText();
    await page.locator('.opt:has-text("Yes"):not([disabled])').click();
    await page.waitForFunction(() => /^2 of|^1 of 1$/.test(document.getElementById("count").textContent));
    const total = await page.locator("#count").innerText();
    if (!/of 1$/.test(total)) ok(await page.locator(".pick-title").innerText() !== first, "Yes didn't change the pick");
    await page.locator(".opt:not([disabled])", { hasText: /^No$/ }).click();
    await page.waitForFunction(() => /off you go/i.test(document.getElementById("text").textContent));
    // "No" starts a tracked game (/games/edit) or adds a wildcard as Now Playing (/games/add).
    ok(writes.every(w => /\/games\/(edit|add)$/.test(w.path) && w.body.s === "playing" && w.body.start), "No sent " + JSON.stringify(writes));
    ok(writes.length <= 1, "more than one write");
    ok(await noSideScroll(page), "page scrolls sideways");
    ok(errors.length === 0, errors.join(" | "));
    await ctx.close();
  });
}

for (const width of [390, 1280]) {
  await test(`owl.html at ${width}px: Not this one snoozes, the fourth asks before dropping, and Restore undoes it`, async () => {
    const { page, writes, errors, ctx } = await open("owl.html", width, { reducedMotion: "reduce", unlocked: true });
    const answer = async () => { const b = page.locator(".choice:not([disabled])").first(); await b.waitFor(); await b.click(); };
    await answer(); await answer(); await answer();
    await page.waitForSelector("#pick.show");
    const notThis = () => page.locator('.opt:has-text("Not this one"):not([disabled])').click();
    const asked = () => page.waitForFunction(() => document.querySelectorAll(".opt").length === 3 && !document.getElementById("box").classList.contains("danger"));
    await asked();
    const first = await page.locator(".pick-title").innerText();
    await notThis();
    await page.waitForFunction(t => document.querySelector(".pick-title").textContent !== t && document.querySelectorAll(".opt").length === 3, first);
    ok(writes.length === 1 && writes[0].path.endsWith("/owl/skip") && writes[0].body.drop === false && writes[0].body.key, "first turn-down wrote " + JSON.stringify(writes));
    ok(!writes.some(w => /\/games\//.test(w.path)), "a snooze touched the tracker");
    // Pretend the game now showing has been turned down three times already: the fourth asks.
    await asked();
    const key = await page.evaluate(() => { const p = PICKS[AT]; SKIPS = { ...SKIPS, [p.key]: { t: p.t, count: 3, until: null, dropped: false, last: "2026-01-01" } }; return p.key; });
    await notThis();
    await page.waitForFunction(() => document.getElementById("box").classList.contains("danger"));
    const warn = await page.locator("#said").innerText();
    ok(/four times/.test(warn) && /for good/.test(warn), "no DROP warning: " + warn);
    ok(await page.locator(".opt").first().innerText() === "Just snooze it", "the safe answer isn't first");
    ok(writes.length === 1, "the warning wrote before an answer");
    await page.locator('.opt:has-text("Drop it")').click();
    await page.waitForSelector("#struck-link:not([hidden])");
    const drop = writes[writes.length - 1];
    ok(drop.path.endsWith("/owl/skip") && drop.body.drop === true && drop.body.key === key, "drop wrote " + JSON.stringify(drop));
    ok(/\(1\)/.test(await page.locator("#struck-link").innerText()), "footer link didn't count the drop");
    if (await page.locator('.opt:has-text("Move it to Someday")').count()) await page.locator('.opt:has-text("No, leave it")').click();
    await page.locator("#struck-link").click();
    ok(await noSideScroll(page), "page scrolls sideways with the struck list open");
    await page.locator("#struck .restore").click();
    await page.waitForSelector("#struck-link", { state: "hidden" });
    ok(writes[writes.length - 1].path.endsWith("/owl/restore") && writes[writes.length - 1].body.key === key, "restore wrote " + JSON.stringify(writes[writes.length - 1]));
    ok(await page.evaluate(k => !(k in SKIPS), key), "restored game still has an entry");
    ok(errors.length === 0, errors.join(" | "));
    await ctx.close();
  });
}

for (const width of [390, 1280]) {
  await test(`owl.html at ${width}px: text blips and the hoot play after a tap, and stop when 🔈 is off`, async () => {
    const { page, errors, ctx } = await open("owl.html", width, { init: () => {
      // A stand-in for Web Audio that only counts the tones asked of it: headless Chromium
      // plays nothing anyway, and the count is what says whether the owl is making sound.
      window.__tones = 0;
      const param = { value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} };
      const node = () => ({ gain: { ...param }, frequency: { ...param }, connect: (x) => x, start() {}, stop() {} });
      window.AudioContext = class {
        constructor() { this.currentTime = 0; this.state = "running"; this.destination = {}; }
        resume() { return Promise.resolve(); }
        createGain() { return node(); }
        createOscillator() { window.__tones++; return node(); }
      };
    } });
    const tones = () => page.evaluate(() => window.__tones);
    ok(await tones() === 0, "sound before any tap");
    await page.locator(".choice:not([disabled])").first().waitFor();
    await page.locator(".choice:not([disabled])").first().click();      // the first tap wakes the audio
    await page.waitForFunction(() => window.__tones >= 3);               // a hoot (2 tones) and a blip
    ok(await page.locator("#sfx").getAttribute("aria-pressed") === "true", "🔈 not on by default");
    await page.locator("#sfx").click();
    ok(await page.locator("#sfx").getAttribute("aria-pressed") === "false", "🔈 didn't switch off");
    ok(await page.evaluate(() => localStorage.getItem("gt_owl_sfx")) === "0", "the choice wasn't remembered");
    const quiet = await tones();
    await page.locator(".choice:not([disabled])").first().click();      // the next question, typed out in silence
    await page.waitForFunction(() => document.getElementById("box").classList.contains("done") && document.querySelectorAll(".choice").length > 0);
    ok(await tones() === quiet, "sound after switching it off");
    await page.locator("#sfx").click();                                  // back on: a hoot to say so
    await page.waitForFunction(n => window.__tones > n, quiet);
    ok(await noSideScroll(page), "page scrolls sideways with both toggles");
    // Syne's wide title once ran under the buttons on a phone without making the page scroll.
    ok(await page.evaluate(async () => {
      await document.fonts.ready;
      const r = document.createRange(); r.selectNodeContents(document.querySelector("h1"));
      return r.getBoundingClientRect().right <= document.querySelector(".tools").getBoundingClientRect().left;
    }), "the title runs under the sound and music buttons");
    ok(errors.length === 0, errors.join(" | "));
    await ctx.close();
  });
}

for (const width of [390, 1280]) {
  await test(`owl.html?pick= at ${width}px opens on the weekend pick, and a key that's gone falls back to the questions`, async () => {
    const games = JSON.parse(await readFile(join(ROOT, "games.json"), "utf8"));
    const want = games.find(g => g.s === "queue" && !g.release);
    const { page, writes, errors, ctx } = await open(`owl.html?pick=${encodeURIComponent("id:" + want.id)}`, width, { reducedMotion: "reduce", unlocked: true });
    await page.waitForSelector("#pick.show");
    ok(await page.locator(".pick-title").innerText() === want.t, "opened on " + await page.locator(".pick-title").innerText());
    await page.waitForFunction(() => document.querySelectorAll(".opt").length === 3);
    ok(await page.evaluate(() => /weekend/.test(document.getElementById("said").textContent) || document.getElementById("count").textContent.startsWith("1 of")), "no weekend greeting");
    ok(writes.length === 0, "opening the link wrote something");
    ok(await noSideScroll(page), "page scrolls sideways");
    ok(errors.length === 0, errors.join(" | "));
    await ctx.close();
    const gone = await open("owl.html?pick=id%3A99999999", width, { reducedMotion: "reduce" });
    await gone.page.waitForSelector(".choice");
    ok(await gone.page.locator("#pick.show").count() === 0, "a missing game was shown");
    ok(gone.errors.length === 0, gone.errors.join(" | "));
    await gone.ctx.close();
  });
}

for (const width of [390, 1280]) {
  await test(`wrapped.html renders at ${width}px and draws a share image`, async () => {
    // Pin to the frozen 2026 year so a brand-new year with <3 finishes can't drop .persona-t.
    const { page, errors, ctx } = await open("wrapped.html?year=2026", width);
    await page.waitForSelector("#wr-hero .wr-big");
    await page.waitForFunction(() => new Date().getFullYear() <= 2026 || !!FROZEN[2026]);
    ok(await noSideScroll(page), "page scrolls sideways");
    for (const sel of [".persona-t", "#h-hours", "#h-eras", ".standouts li", "#h-how", "#h-ach", "#h-asf"])
      ok(await page.locator(sel).count() > 0, `${sel} missing`);
    const png = await page.evaluate(() => drawShareCard().toDataURL("image/png").length);
    ok(png > 20000, `share image looks empty (${png} bytes)`);
    ok(errors.length === 0, errors.join(" | "));
    await ctx.close();
  });

  await test(`wrapped.html at ${width}px handles a thin new year (1 finish, no persona)`, async () => {
    // Default page (no ?year=) on Jan 2 of a synthetic year with one finish: persona() returns null under 3.
    const thinGames = [
      ...Array.from({ length: 5 }, (_, i) => ({ id: 9901 + i, t: `Last Year ${i + 1}`, p: "steam", s: "done", r: 8, g: "RPG", y: 2098, h: "10h", cy: 2098, cm: i, actualHours: 10 })),
      { id: 9909, t: "First Finish", p: "steam", s: "done", r: 9, g: "Action", y: 2099, h: "6h", cy: 2099, cm: 0, actualHours: 6 },
    ];
    const { page, errors, ctx } = await open("wrapped.html", width, { routes: async p => {
      await p.clock.setFixedTime(new Date(2099, 0, 2, 12));
      await p.route("**/games.json*", r => r.fulfill({ json: thinGames }));
      await p.route(/(covers|wrapped-art)\.json/, r => r.fulfill({ json: {} }));
      await p.route("**/igdb.json*", r => r.fulfill({ json: { games: {} } }));
      await p.route(/(asf-idle|ledger|achievements-log)\.json/, r => r.fulfill({ status: 404, body: "" }));
    } });
    await page.waitForSelector("#wr-hero .wr-big");
    ok((await page.locator("#wr-hero h1").innerText()).trim() === "2099", "didn't open on the new year");
    ok((await page.locator('#years .yr-chip[aria-current="page"]').innerText()).trim() === "2099", "new year chip not active");
    ok(await page.locator("#wr-hero").isVisible(), "hero not visible");
    ok(await page.locator(".persona-t").count() === 0, ".persona-t shown with only 1 finish");
    ok(await noSideScroll(page), "page scrolls sideways");
    const png = await page.evaluate(() => drawShareCard().toDataURL("image/png").length);
    ok(png > 20000, `share image looks empty (${png} bytes)`);
    await page.evaluate(() => openCards());
    const cards = await page.evaluate(() => ST.cards.length);
    ok(cards > 0, "the short story has no cards");
    for (let i = 0; i < cards; i++) {
      ok(await page.evaluate(() => document.getElementById("story").hidden ? -1 : ST.i) === i, `the short story should be on card ${i + 1}`);
      const over = await page.evaluate(() => { const c = document.getElementById("st-card"); return c.scrollHeight > c.clientHeight + 2 || document.documentElement.scrollWidth > innerWidth + 1; });
      ok(!over, `short story card ${i + 1} overflows`);
      await page.keyboard.press("ArrowRight");
    }
    ok(errors.length === 0, errors.join(" | "));
    await ctx.close();
  });
}

await test("Year in review opens the Wrapped story: quiz, countdown, every card fits a phone", async () => {
  const { page, errors, ctx } = await open("index.html", 390);
  ok(await page.locator('.stats-cta a[href="wrapped.html?cards=1"]').count() === 1, "Year in review should open the story");
  await ctx.close();
  // Pinned to 2026: a new year has fewer cards (2027 had exactly 12 on Jan 2). The thin-year test above steps through a short story.
  const w = await open("wrapped.html?year=2026&cards=1", 390);
  await w.page.waitForSelector("#story:not([hidden]) .st-card");
  // the link opens the story before the frozen year has loaded; open it again so the cards come from the frozen file
  await w.page.waitForFunction(() => new Date().getFullYear() <= 2026 || !!FROZEN[2026]);
  await w.page.evaluate(() => openCards());
  const n = await w.page.evaluate(() => ST.cards.length);
  ok(n >= 12, `only ${n} story cards`);
  await w.page.keyboard.press("ArrowRight");
  const quiz = w.page.locator(".st-q");
  ok(await quiz.count() === 3, "the quiz should offer three games");
  await w.page.locator('.st-q[data-ok="1"]').click();
  ok(await w.page.locator(".st-q.right").count() === 1, "the right answer should light up");
  ok(/Nailed it/.test(await w.page.locator(".st-q-msg").textContent()), "the quiz should say it was right");
  await w.page.keyboard.press("ArrowRight"); await w.page.keyboard.press("ArrowRight");
  ok(await w.page.locator(".st-count li").count() >= 2, "the countdown card should list #5 to #2");
  for (let i = 3; i < n; i++) {
    const over = await w.page.evaluate(() => { const c = document.getElementById("st-card"); return c.scrollHeight > c.clientHeight + 2 || document.documentElement.scrollWidth > innerWidth + 1; });
    ok(!over, `card ${i + 1} overflows a phone`);
    await w.page.keyboard.press("ArrowRight");
  }
  ok(w.errors.length === 0, w.errors.join(" | "));
  await w.ctx.close();
});

for (const path of ["index.html", "add.html", "owl.html", "wrapped.html"]) {
  await test(`${path}: the hidden Koroks say Yahaha, count once, and work from the keyboard`, async () => {
    const { page, errors, ctx } = await open(path, 390);
    await page.waitForSelector(".korok-btn", { state: "attached" });
    // usage.js is on every page, and a local or CI run never counts as live use
    ok(await page.evaluate(() => typeof TrackerUsage === "object" && TrackerUsage.pageOf(location.pathname) in TrackerUsage.SECTIONS), "usage.js not loaded");
    ok(await page.evaluate(() => location.hostname !== TrackerUsage.LIVE_HOST), "a test run would count as live use");
    ok(await page.locator(".korok-btn").count() >= 2, "expected 2+ Koroks on the page");
    ok(await page.getAttribute(".korok-btn", "aria-label"), "Korok has no aria-label");
    ok(await page.locator("#korok-foot").isHidden(), "seed counter shows before the first find");
    await page.focus(".korok-btn"); await page.keyboard.press("Enter");
    const first = await page.textContent("#korok-say");
    ok(/Yahaha! You found me!/.test(first) && /\(1\/12 Koroks found\)/.test(first), first);
    ok(/Seeds: 1\/12/.test(await page.textContent("#korok-foot")), "counter should read Seeds: 1/12");
    await page.click(".korok-btn");
    ok(/again/.test(await page.textContent("#korok-say")), "a second tap should not recount");
    ok(await noSideScroll(page), "page scrolls sideways");
    ok(errors.length === 0, errors.join(" | "));
    await ctx.close();
  });
}

// Hestu: stub storage with 2 seeds already found (and the old per-repo key to migrate), find a
// third, and he dances. Six seeds unlock the Forest toggle. Reduced motion stops the animation.
for (const path of ["index.html", "owl.html"]) {
  await test(`${path}: Hestu dances at 3 seeds, 6 unlock the Korok Forest, reduced motion holds still`, async () => {
    const init = () => { localStorage.setItem("korok:game-tracker", '["add","wrapped"]'); };
    const { page, errors, ctx } = await open(path, 390, { init, reducedMotion: "reduce" });
    await page.waitForSelector(".korok-btn", { state: "attached" });
    ok(await page.evaluate(() => JSON.parse(localStorage.getItem("korok:all")).join()) === "game-tracker/add,game-tracker/wrapped", "legacy key not migrated");
    await page.locator(".korok-btn").first().click();
    await page.waitForSelector("#korok-hestu:not([hidden])");
    ok(/Shaka-laka/.test(await page.textContent("#korok-hestu")), "Hestu's line missing");
    ok(await page.evaluate(() => getComputedStyle(document.querySelector("#korok-hestu .hs-body")).animationName) === "none", "dance should stop under reduced motion");
    ok(await noSideScroll(page), "page scrolls sideways with Hestu out");
    ok(await page.locator("#korok-forest-btn").isHidden(), "forest unlocks at 6, not 3");
    await page.evaluate(() => localStorage.setItem("korok:all", JSON.stringify(["a/1", "a/2", "a/3", "a/4", "a/5"])));
    await page.reload(); await page.waitForSelector(".korok-btn", { state: "attached" });
    await page.locator(".korok-btn").first().click();
    await page.waitForSelector("#korok-forest-btn:not([hidden])");
    await page.click("#korok-forest-btn");
    ok(await page.evaluate(() => document.documentElement.classList.contains("korok-forest")), "forest theme not applied");
    ok(await page.evaluate(() => getComputedStyle(document.body).backgroundColor) === "rgb(14, 47, 18)", "forest background not the leaf green (and distinct from the base #14261a)");
    await page.reload();
    ok(await page.evaluate(() => document.documentElement.classList.contains("korok-forest")), "forest theme should persist");
    ok(errors.length === 0, errors.join(" | "));
    await ctx.close();
  });
}

for (const width of [390, 1280]) {
  await test(`wrapped.html poster at ${width}px draws, exports a 3600x4800 PNG and prints on its own`, async () => {
    const { page, errors, ctx } = await open("wrapped.html?year=2026", width);
    await page.waitForSelector("#poster-canvas");
    await page.evaluate(() => document.fonts.ready);
    ok(await noSideScroll(page), "page scrolls sideways");
    const drawn = await page.evaluate(() => document.getElementById("poster-canvas").toDataURL("image/png").length);
    ok(drawn > 50000, `poster preview looks empty (${drawn} bytes)`);
    const [download] = await Promise.all([page.waitForEvent("download"), page.click("text=Download poster")]);
    ok(/^year-of-play-\d{4}\.png$/.test(download.suggestedFilename()), `odd filename ${download.suggestedFilename()}`);
    const { readFile: rf } = await import("node:fs/promises");
    const png = await rf(await download.path());
    ok(png.readUInt32BE(16) === 3600 && png.readUInt32BE(20) === 4800, `export is ${png.readUInt32BE(16)}x${png.readUInt32BE(20)}, not 3600x4800`);
    // Print: everything but the poster is hidden. (visibility, so check the computed style.)
    await page.emulateMedia({ media: "print" });
    const vis = await page.evaluate(() => [getComputedStyle(document.getElementById("wr-hero")).visibility, getComputedStyle(document.getElementById("poster-canvas")).visibility]);
    ok(vis[0] === "hidden" && vis[1] === "visible", `print visibility ${vis}`);
    ok(errors.length === 0, errors.join(" | "));
    await ctx.close();
  });
}

await test("wrapped.html poster: real art goes in and still exports, a refusing host is relayed, nothing gives a drawn box", async () => {
  const mk = (id, t, r) => ({ id, t, p: "switch", s: "done", r, g: "RPG", y: 2026, h: "5h", cy: 2026, cm: 1 });
  const art = "https://cdn2.steamgriddb.com/grid/", cors = { "access-control-allow-origin": "*" }, asked = [];
  const svg = c => ({ contentType: "image/svg+xml", body: `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="400"><rect width="300" height="400" fill="${c}"/></svg>` });
  const { page, errors, ctx } = await open("wrapped.html?year=2026", 1280, { routes: async p => {
    await p.route("**/wrapped-2026.json*", r => r.fulfill({ status: 404, body: "" }));
    await p.route("**/games.json*", r => r.fulfill({ json: [mk(1, "Winner", 10), mk(2, "Relayed", 5), mk(3, "Drawn Box With No Picture", 4)] }));
    await p.route("**/igdb.json*", r => r.fulfill({ json: { games: { 1: { cover: "co1" }, 3: { cover: "../bad" } } } }));
    await p.route("**/wrapped-art.json*", r => r.fulfill({ json: {} }));
    await p.route("**/covers.json*", r => r.fulfill({ json: { relayed: art + "b".repeat(32) + ".png" } }));
    await p.route("https://cdn2.steamgriddb.com/**", r => r.fulfill(svg("#00f")));                       // no CORS header
    await p.route("https://images.igdb.com/**", r => { asked.push(r.request().url()); return r.fulfill({ ...svg("#f00"), headers: cors }); });
    await p.route("https://wsrv.nl/**", r => { asked.push(r.request().url()); return r.fulfill({ ...svg("#0f0"), headers: cors }); });
  } });
  await page.waitForSelector("#poster-canvas");
  const [download] = await Promise.all([page.waitForEvent("download"), page.click("text=Download poster")]);
  ok(/\.png$/.test(download.suggestedFilename()), "no PNG came out");
  // The saved file itself, not a second drawing: the winner's and the relayed picture are in it.
  const { readFile: rf } = await import("node:fs/promises");
  const saved = await page.evaluate(async b64 => {
    const im = new Image(); im.src = "data:image/png;base64," + b64; await im.decode();
    const c = document.createElement("canvas"); c.width = 900; c.height = 1200; const x = c.getContext("2d"); x.drawImage(im, 0, 0, 900, 1200);
    const L = POSTER_D.layout, b = L.boxes.find(b => b.g.id === 2), px = (X, Y) => [...x.getImageData(X, Y, 1, 1).data].slice(0, 3).join();
    return [im.naturalWidth, im.naturalHeight, px(L.goty.x + 60, L.goty.y + 120), px(b.x + b.w / 2, b.y + b.h / 2)].join(" ");
  }, (await rf(await download.path())).toString("base64"));
  ok(saved === "3600 4800 255,0,0 0,255,0", `the saved PNG is ${saved}`);
  ok(/1 game has no picture/.test(await page.textContent("#poster-msg")), "a missing picture isn't mentioned");
  const got = await page.evaluate(() => {
    const c = document.createElement("canvas"); drawPoster(c, 1); const x = c.getContext("2d"), L = POSTER_D.layout;
    const px = b => [...x.getImageData(b.x + b.w / 2, b.y + b.strip + 6, 1, 1).data].slice(0, 3).join();
    return { goty: [...x.getImageData(L.goty.x + 60, L.goty.y + 120, 1, 1).data].slice(0, 3).join(), boxes: Object.fromEntries(L.boxes.map(b => [b.g.t, px(b)])), art: POSTER_ART.size,
      drawn: px(L.boxes.find(b => b.g.id === 3)), want: shade(PC.switch, 0.3).replace(/[^\d,]/g, "") };
  });
  ok(got.drawn === got.want, `no drawn box for the game without a picture (${got.drawn}, wanted ${got.want})`);
  ok(got.goty === "255,0,0", `winner's IGDB cover not drawn (${got.goty})`);
  ok(got.boxes.Relayed === "0,255,0", `relayed cover not drawn (${got.boxes.Relayed})`);
  ok(got.art === 2, `${got.art} pictures, expected 2 and one drawn box`);
  ok(asked.length === 2 && !asked.some(u => u.includes("bad")), `odd picture requests: ${asked.join(" ")}`);
  const big = await page.evaluate(() => { // a year with far more games than any so far still paints
    const gs = Array.from({ length: 300 }, (_, i) => ({ id: 1000 + i, t: `A Fairly Long Game Title Number ${i}`, p: "steam", s: "done", r: 5, g: "RPG", h: "5h", cy: 2026, cm: i % 12 }));
    const keep = POSTER_D; POSTER_D = GTWrapped.posterStats(gs, 2026);
    try { const c = document.createElement("canvas"); drawPoster(c, 1); return c.toDataURL().length; } finally { POSTER_D = keep; }
  });
  ok(big > 50000, `a 300-game year looks empty (${big})`);
  // The share image uses the same pictures, and still exports.
  const share = await page.evaluate(() => { const c = drawShareCard(), x = c.getContext("2d"); c.toDataURL("image/png"); return [...x.getImageData(140, 520, 1, 1).data].slice(0, 3).join(); });
  ok(share === "255,0,0", `the winner's picture isn't on the share image (${share})`);
  // The button itself: a share sheet that refuses (the tap was too long ago) saves the file, a cancel doesn't.
  await page.evaluate(() => { navigator.canShare = () => true; navigator.share = async () => { throw new DOMException("late", "NotAllowedError"); }; });
  const [late] = await Promise.all([page.waitForEvent("download"), page.evaluate(() => shareImage())]);
  const sp = await rf(await late.path());
  ok(sp.readUInt32BE(16) === 1080 && sp.readUInt32BE(20) === 1350, "the saved share image isn't 1080x1350");
  let extra = 0; page.on("download", () => extra++);
  await page.evaluate(() => { navigator.share = async () => { throw new DOMException("no", "AbortError"); }; return shareImage(); });
  await page.waitForTimeout(300);
  ok(extra === 0 && await page.textContent("#share-msg") === "", "a cancelled share still saved a file or left a message");
  ok(errors.length === 0, errors.join(" | "));
  await ctx.close();
});

await test("Game of the Month: a source that's down gets one plain sentence, never the raw error", async () => {
  const now = new Date(), ym = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`, mon = now.toLocaleString("en-US", { month: "short" });
  const pick = month => ({ month, tag: month === ym ? "This month" : "Jan 2020", game: "Test Pick", platform: null, url: null, monthsLeft: 5, retired: false, lastChance: false, isCurrent: month === ym });
  for (const [have, error] of [[false, 'arctic shift search "GotM" -> 500: {"data": null}'], [true, 'arctic shift search "GotM" -> 500: {"data": null}'], [false, null]]) { // generatedFor is this month both times: a refresh can work before the pick is posted
  const { page, errors, ctx } = await open("index.html#/pick", 390, { routes: p => p.route("**/gotm.json*", r => r.fulfill({ json: { generatedFor: ym, picks: [pick(have ? ym : "2020-01")], error } })) });
  await page.waitForSelector("#gotm-heading", { state: "attached" });
  const text = await page.evaluate(() => document.getElementById("gotm-heading").closest("section").textContent);
  ok(text.includes("couldn’t be refreshed, so this is the last saved copy.") === !!error, `odd message: ${text}`);
  ok(text.includes(error ? `${mon}’s pick isn’t on it yet.` : "this month’s pick isn’t listed yet.") === !have, `wrong about this month's pick (on the list: ${have}): ${text}`);
  ok(!/arctic|500|null/.test(text), "the raw error is on the page");
  ok(errors.length === 0, errors.join(" | "));
  await ctx.close();
  }
});

await test("library: dropped games have their own chip, and it counts them all", async () => {
  const { page, errors, ctx } = await open("index.html#/library", 1280);
  await page.waitForSelector("#lib-grid .lib-tile");
  const [n, t] = await page.evaluate(() => { const d = G.filter(g => g.s === "dropped"); return [d.length, d[0] && d[0].t]; });
  ok(t, "fixture has no dropped games");
  await page.locator("#lib-status .lib-chip", { hasText: "Dropped" }).click();
  ok((await page.locator("#lib-count").innerText()).startsWith(n + " game") && (await page.locator("#lib-grid").innerText()).includes(t), "dropped games missing");
  ok(errors.length === 0, errors.join(" | "));
  await ctx.close();
});

for (const width of [390, 1280]) {
  await test(`tabs at ${width}px: the hash and the last tab pick the tab, arrows move between them, no wallet pill`, async () => {
    const { page, errors, ctx } = await open("index.html#/stats", width);
    await page.waitForSelector("#stats .stat-n", { state: "attached" });
    ok(await page.locator("#tab-stats").isVisible() && await page.locator("#tab-now").isHidden(), "#/stats didn't open the Stats tab");
    ok(await page.locator("#tb-stats").getAttribute("aria-selected") === "true", "Stats tab not marked selected");
    await page.click("#tb-library");
    ok(await page.evaluate(() => location.hash) === "#/library", "hash didn't follow the tab");
    ok(await page.evaluate(() => scrollY) === 0, "switching tabs left the page scrolled");
    await page.focus("#tb-library"); await page.keyboard.press("ArrowRight");
    ok(await page.locator("#tab-pick").isVisible(), "ArrowRight didn't move on to Pick");
    await page.goto(BASE + "/index.html");
    await page.waitForSelector("#stats .stat-n", { state: "attached" });
    ok(await page.locator("#tab-pick").isVisible(), "the last tab wasn't remembered");
    ok(await page.locator("#wallet").count() === 0, "rupee wallet pill still in the page");
    if (width === 390) {
      const bar = await page.locator("#tabbar").boundingBox();
      ok(Math.round(bar.y + bar.height) === 900, `the tab bar isn't on the bottom edge on a phone (${Math.round(bar.y + bar.height)})`);
    } else {
      const bar = await page.locator("#tabbar").boundingBox();
      ok(bar.y < 300, "the tab bar isn't at the top on desktop");
    }
    ok(await noSideScroll(page), "sideways scroll");
    ok(errors.length === 0, errors.join(" | "));
    await ctx.close();
  });

  await test(`library at ${width}px: every game as a tile; search, status and platform chips and sort narrow it; a tile opens the game sheet`, async () => {
    const games = await READ("games.json");
    const { page, errors, ctx } = await open("index.html#/library", width);
    await page.waitForSelector("#lib-grid .lib-tile");
    const tiles = () => page.locator("#lib-grid .lib-tile").count();
    ok(await tiles() === Math.min(60, games.length), `${await tiles()} tiles on the first page`);
    ok((await page.locator("#lib-count").innerText()).startsWith(`${games.length} game`), "count line");
    if (games.length > 60) { await page.click("#lib-more button"); ok(await tiles() === Math.min(120, games.length), "Show more didn't add tiles"); }
    const soon = games.filter(g => g.s === "soon").length;
    await page.click('#lib-status .lib-chip:has-text("Someday")');
    ok((await page.locator("#lib-count").innerText()).startsWith(`${soon} game`), "Someday chip count");
    const plat = games.find(g => g.s === "soon").p;
    const both = games.filter(g => g.s === "soon" && g.p === plat).length;
    await page.click(`#lib-plat .lib-chip >> nth=${await page.evaluate(p => ["all", ...Object.keys(PL).filter(k => G.some(g => g.p === k))].indexOf(p), plat)}`);
    ok((await page.locator("#lib-count").innerText()).startsWith(`${both} game`), "status and platform don't combine");
    await page.click('#lib-status .lib-chip:has-text("All")');
    await page.click("#lib-plat .lib-chip >> nth=0");
    const pick = games.find(g => /\w{5,}/.test(g.t));
    const word = pick.t.match(/\w{5,}/)[0];
    await page.fill("#lib-search", word.toUpperCase());
    const want = games.filter(g => (g.t + " " + (g.g || "")).toLowerCase().includes(word.toLowerCase())).length;
    ok(await tiles() >= Math.min(want, 1), "search found nothing");
    await page.selectOption("#lib-sort", "title");
    const titles = await page.locator("#lib-grid .lt-title").allInnerTexts();
    ok(titles.join("|") === [...titles].sort((a, b) => a.localeCompare(b)).join("|"), "Title sort isn't A-Z");
    await page.reload(); await page.waitForSelector("#lib-grid .lib-tile");
    ok(await page.inputValue("#lib-search") === word.toUpperCase() && await page.inputValue("#lib-sort") === "title", "filters weren't remembered");
    await page.locator("#lib-grid .lib-tile").first().click();
    ok(await page.locator("dialog[open] .sh-title").count() === 1, "a tile didn't open the game sheet");
    ok(await page.locator("dialog[open] .gs-facts dt").count() >= 3, "the sheet has too few facts");
    await page.keyboard.press("Escape");
    await page.fill("#lib-search", "qzxjv no such game");
    ok(await page.locator("#lib-grid .empty").isVisible(), "no-match state missing");
    await page.fill("#lib-search", "");
    ok(await noSideScroll(page), "sideways scroll");
    ok(errors.length === 0, errors.join(" | "));
    await ctx.close();
  });
}

await test("game sheet: a tap on Up Next opens the sheet (no trip to add.html), IGDB details show when igdb.json has them", async () => {
  const games = await READ("games.json");
  const q = games.find(g => g.s === "queue");
  const { page, writes, errors, ctx } = await open("index.html#/now", 390, { unlocked: true });
  await page.waitForSelector("#queue .card");
  await page.evaluate(id => { IGDB[id] = { id: 1, name: "X", url: "https://www.igdb.com/games/x", summary: "A test summary.", genres: ["Adventure"], series: "Test Saga", released: "2020-06-01", year: 2020, ttb: { hastily: 5, normally: 10, completely: 20 } }; }, q.id);
  await page.locator(`#queue .card[data-id="${q.id}"]`).click();
  ok(await page.locator("dialog[open]").count() === 1, "no sheet");
  ok(page.url().includes("index.html"), "navigated away: " + page.url());
  const text = await page.locator("dialog[open]").innerText();
  ok(/A test summary/.test(text) && /Test Saga/.test(text) && /10h main/.test(text), "IGDB details missing: " + text.slice(0, 200));
  ok(await page.locator('dialog[open] .gs-src a[href*="igdb.com"]').count() === 1, "no IGDB credit link");
  ok(/Start playing/.test(text), "no Start action for an Up Next game");
  await page.click('dialog[open] .sh-btn:has-text("Start playing")');
  ok(writes.at(-1) && writes.at(-1).body.id === q.id && writes.at(-1).body.s === "playing", "Start didn't send s:playing: " + JSON.stringify(writes.at(-1)));
  ok(errors.length === 0, errors.join(" | "));
  await ctx.close();
});

for (const width of [390, 1280]) {
  await test(`leftover shop state at ${width}px: a worn skin and mask change nothing and are cleared`, async () => {
    const init = () => {
      // Runs before every page script, on every load, exactly like a browser that bought things once.
      localStorage.setItem("korok:all", JSON.stringify(["a/1", "a/2", "a/3", "a/4", "a/5", "a/6"]));
      localStorage.setItem("korok:all:forest", "1");
      localStorage.setItem("korok:all:skin", "autumn");
      localStorage.setItem("gt_mask", "bunny");
    };
    for (const file of ["index.html", "owl.html", "add.html", "wrapped.html"]) {
      const { page, errors, ctx } = await open(file, width, { init });
      await page.waitForTimeout(400);
      const r = await page.evaluate(() => ({ cls: document.documentElement.className, skin: localStorage.getItem("korok:all:skin"), mask: localStorage.getItem("gt_mask") }));
      ok(/korok-forest/.test(r.cls), `${file}: the Korok Forest itself should still work: ${r.cls}`);
      ok(!/korok-skin/.test(r.cls), `${file}: a skin class is on <html>: ${r.cls}`);
      ok(r.skin === null && r.mask === null, `${file}: leftover keys not cleared ${JSON.stringify(r)}`);
      ok(errors.length === 0, `${file}: ` + errors.join(" | "));
      await ctx.close();
    }
  });
}

await test("owl: the mood question offers the three moods and suggests none (a worn mask no longer matters)", async () => {
  const { page, errors, ctx } = await open("owl.html", 390, { init: () => localStorage.setItem("gt_mask", "bunny") });
  for (let i = 0; i < 2; i++) { await page.locator("#choices .choice").first().click(); await page.waitForSelector("#choices .choice:not([disabled])"); }
  await page.waitForSelector("#choices .choice");
  ok(await page.locator("#choices .choice").count() === 3, "three moods expected");
  ok(await page.locator("#choices .choice.suggested, #choices .choice small").count() === 0, "a mood is suggested");
  ok(await page.evaluate(() => document.activeElement === document.body || !document.activeElement.classList.contains("choice")), "a mood button was auto-focused");
  ok(await noSideScroll(page), "sideways scroll");
  ok(errors.length === 0, errors.join(" | "));
  await ctx.close();
});

// The Shelf is private (shelf.js, worker/shelf.mjs): a visitor who hasn't unlocked with Face ID
// sees a locked card, and the page never even asks the Worker for it.
await test("shelf: a locked visitor sees the private card and the page never requests the shelf", async () => {
  const { page, errors, ctx } = await open("index.html", 390);
  const asked = [];
  page.on("request", r => { if (/workers\.dev\/shelf/.test(r.url())) asked.push(r.url()); });
  await tab(page, "shelf");
  await page.waitForTimeout(500);
  const txt = await page.locator("#shelf").innerText();
  assert(/Your shelf is private/.test(txt), `shelf card says: ${txt.slice(0, 120)}`);
  assert(!/copies|physical|digital/i.test(txt), "a locked shelf shows no collection details");
  assert.equal(asked.length, 0, `requested: ${asked.join(", ")}`);
  assert.deepEqual(errors, []);
  await ctx.close();
});

await test("shelf: an unlocked device sees platform tiles and Do I own it? answers from the shelf and Steam", async () => {
  const shelf = { v: 1, updatedAt: "2026-12-03T00:00:00Z", skip: [], copies: [
    { id: "c00000001", t: "Super Mario Kart", p: "snes", f: "physical", k: "game" },
    { id: "c00000002", t: "Celeste", p: "switch", f: "digital", k: "game" }] };
  const { page, errors, ctx } = await open("index.html", 390, { init: () => {
    localStorage.setItem("fh_session", "t"); localStorage.setItem("fh_sites", '["games"]'); }, routes: async (page) => {
  await page.route(/workers\.dev\/auth\/me$/, r => r.fulfill({ status: 200, contentType: "application/json",
    headers: { "Access-Control-Allow-Origin": "*" }, body: '{"sites":["games"]}' }));
  await page.route(/workers\.dev\/shelf$/, r => r.fulfill({ status: 200, contentType: "application/json",
    headers: { "Access-Control-Allow-Origin": "*" }, body: JSON.stringify(shelf) }));
  await page.route(/\/library\.json/, r => r.fulfill({ status: 200, contentType: "application/json",
    body: JSON.stringify({ steam: [{ appid: 1, name: "Hades", hours: 6.8 }], ra: [] }) }));
  } });
  await tab(page, "shelf");
  await page.waitForSelector(".shelf-tile");
  assert.equal(await page.locator(".shelf-tile").count(), 2);
  // The bookcase: only physical games stand on it, a bookend per platform, and a spine opens its card.
  assert.equal(await page.locator(".bookcase .spine").count(), 1, "one physical game on the bookcase");
  assert.equal(await page.locator(".bookcase .bc-bookend").count(), 1, "one bookend");
  assert.equal(await page.locator(".bookcase .spine.cart").count(), 1, "an SNES game stands as a cartridge");
  await page.click(".bookcase .spine");
  await page.waitForSelector("dialog[open] .bc-card");
  assert.match(await page.locator("dialog[open] .sh-title").innerText(), /Super Mario Kart/);
  // Not tracked: one tap to add it as Playing, Up next or Someday (add.html prefilled, retro platform)
  const adds = await page.locator("dialog[open] .sh-add-btn").evaluateAll(as => as.map(a => a.getAttribute("href")));
  assert.deepEqual(adds, ["playing", "queue", "soon"].map(st => `add.html?t=Super%20Mario%20Kart&s=${st}&p=retro`));
  await page.keyboard.press("Escape");
  await page.fill("#own-q", "mario kart");
  assert.match(await page.locator("#own-res").innerText(), /Super Mario Kart\s+SNES, physical/);
  await page.fill("#own-q", "hades");
  assert.match(await page.locator("#own-res").innerText(), /Hades\s+Steam, 6\.8h played/);
  await page.fill("#own-q", "zzzz");
  assert.match(await page.locator("#own-res").innerText(), /Not on your shelf/);
  assert.deepEqual(errors, []);
  await ctx.close();
});

// Wide screens pull a game onto a stage above the bookcase instead of the sheet (PyroCade-style),
// "Pull one" draws a never-played game, and a tracked game's card shows play time and last played.
await test("shelf: wide screens stage the pulled game, Pull one draws a never-played one, cards show play time", async () => {
  const games = JSON.parse(readFileSync(new URL("../games.json", import.meta.url), "utf8"));
  const tg = games.find(g => g.p === "ps5" && g.actualHours != null && g.lastPlayed);
  assert(tg, "games.json has a PS5 game with hours and a last-played date");
  const shelf = { v: 1, updatedAt: "2026-12-03T00:00:00Z", skip: [], copies: [
    { id: "c00000001", t: "Super Mario Kart", p: "snes", f: "physical", k: "game" },
    { id: "c00000002", t: tg.t, p: "ps5", f: "physical", k: "game", g: tg.id }] };
  const { page, errors, ctx } = await open("index.html", 1280, { init: () => {
    localStorage.setItem("fh_session", "t"); localStorage.setItem("fh_sites", '["games"]'); }, routes: async (page) => {
  await page.route(/workers\.dev\/auth\/me$/, r => r.fulfill({ status: 200, contentType: "application/json",
    headers: { "Access-Control-Allow-Origin": "*" }, body: '{"sites":["games"]}' }));
  await page.route(/workers\.dev\/shelf$/, r => r.fulfill({ status: 200, contentType: "application/json",
    headers: { "Access-Control-Allow-Origin": "*" }, body: JSON.stringify(shelf) }));
  } });
  await tab(page, "shelf");
  await page.waitForSelector(".bookcase .spine");
  await page.click(`.bookcase .spine[data-id="c00000002"]`);
  await page.waitForSelector("#bc-stage.on .bc-card");
  assert.equal(await page.locator("dialog[open]").count(), 0, "a wide screen uses the stage, not the sheet");
  const facts = await page.locator("#bc-stage .gs-facts").innerText();
  assert.match(facts, /Play time\s+[\d.]+ h/i, `facts: ${facts}`);
  assert.match(facts, /Last played\s+\w+/i, `facts: ${facts}`);
  assert.equal(await page.locator(".spine.staged").count(), 1, "the staged game's spine stays raised");
  await page.keyboard.press("Escape");
  assert.equal(await page.locator("#bc-stage > *").count(), 0, "Escape puts it back");
  // Only Super Mario Kart is never played (the PS5 game is tracked as played or not, so check the pool).
  await page.click(".bc-pull");
  await page.waitForSelector("#bc-stage.on .sh-title");
  const pulled = await page.locator("#bc-stage .sh-title").innerText();
  const played = ["done", "ongoing", "playing", "dropped"].includes(tg.s);
  if (played) assert.equal(pulled, "Super Mario Kart");
  assert.deepEqual(errors, []);
  await ctx.close();
});

await test("what's new + Steam sale: one line above the tabs, a sale strip in Deals naming the Steam shortlist", async () => {
  const day = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`; };
  let owned = [];
  const route = (steam, extra) => ({ routes: async p => {
    await p.route("**/steam-sales.json*", r => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(steam) }));
    await p.route("**/deku.json*", r => r.fulfill({ status: 404, body: "" }));
    await p.route("**/radar.json*", r => r.fulfill({ status: 404, body: "" }));
    await p.route("**/thor.json*", r => r.fulfill({ status: 404, body: "" }));
    await p.route("**/library.json*", r => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ steam: owned.map((name, i) => ({ appid: i + 1, name })), ra: [] }) }));
    if (extra) await extra(p);
  } });
  // 12 days out: the line counts down, no strip yet
  const far = await open("index.html", 390, route({ events: [{ name: "Steam Winter Sale 2026", kind: "sale", start: day(12), end: day(30) }] }));
  await far.page.waitForSelector("#news:not([hidden])");
  assert.match(await far.page.locator("#news").innerText(), /Steam Winter Sale in 12 days/);
  await tab(far.page, "deals");
  assert.ok(await far.page.locator("#steam-sec").isHidden(), "no strip 12 days out");
  assert.deepEqual(far.errors, []);
  await far.ctx.close();
  // On now: the line says so, the strip lists Steam shortlist games you don't own yet
  owned = await (async () => { const g = JSON.parse(await readFile(join(ROOT, "games.json"), "utf8")); return g.filter(x => (x.s === "queue" || x.s === "soon") && x.p === "steam").slice(0, 2).map(x => x.t); })();
  const on = await open("index.html", 390, route({ events: [{ name: "Steam Winter Sale 2026", kind: "sale", start: day(-2), end: day(10) }] }));
  await on.page.waitForSelector("#news:not([hidden])");
  assert.match(await on.page.locator("#news").innerText(), /on now/);
  await on.page.locator("#news a").first().click();
  await on.page.waitForSelector("#steam-sec:not([hidden])");
  assert.equal(await on.page.evaluate(() => VIEW), "deals");
  await on.page.waitForFunction(() => OWN_SET.size > 0);
  const want = await on.page.evaluate((own) => G.filter(g => (g.s === "queue" || g.s === "soon") && ["steam", "steamdeck", "pc"].includes(g.p) && !own.includes(g.t)).length, owned);
  const listed = await on.page.locator("#steam-sec .steam-list a").allInnerTexts();
  assert.ok(!listed.some(t => owned.includes(t)), "an owned game is in the sale strip: " + listed.join(" | "));
  assert.equal(await on.page.locator("#steam-sec .steam-list a").count(), Math.min(8, want));
  if (want > 8) { await on.page.click("#steam-sec .steam-list button"); assert.equal(await on.page.locator("#steam-sec .steam-list a").count(), want); }
  assert.ok(await noSideScroll(on.page), "the sale strip makes the page scroll sideways");
  assert.deepEqual(on.errors, []);
  await on.ctx.close();
  // Nothing new: no line
  const none = await open("index.html", 390, route({ events: [] }));
  await none.page.waitForSelector("#tabbar");
  await none.page.waitForTimeout(300);
  assert.ok(await none.page.locator("#news").isHidden(), "an empty what's-new line shows");
  await none.ctx.close();
});

await test("insights: the Stats tab shows streak tiles, a 12-week grid and breakdowns, fetching the ledger only when opened", async () => {
  const asked = [];
  const { page, errors, ctx } = await open("index.html", 390, { routes: p => p.on("request", r => { if (r.url().includes("ledger.json")) asked.push(r.url()); }) });
  await page.waitForSelector("#tabbar");
  await page.waitForTimeout(400);
  ok(asked.length === 0, "ledger.json was fetched before the Stats tab opened");
  await tab(page, "stats");
  await page.waitForSelector("#insights .ins-tile");
  ok(await page.locator("#insights .ins-tile").count() === 4, "four insight tiles");
  await page.waitForSelector("#insights .ins-heat rect");
  ok(await page.locator("#insights .ins-heat rect").count() >= 77, "the 12-week grid is missing days");
  ok(await page.locator("#insights .ins-bars").count() === 3, "status, platform and genre bars");
  ok(await noSideScroll(page), "insights make the page scroll sideways");
  ok(!errors.length, errors.join(" | "));
  await ctx.close();
});

// A made-up guide and log, so the daily sync can't move the numbers under the test.
const HUNT_GAMES = [
  { id: 9101, t: "Duck Test", p: "steam", s: "done", achCount: [5, 9], achPct: 56, casual: false },
  { id: 9102, t: "Mountain Test", p: "ps5", s: "playing", achCount: [1, 40], achPct: 3, casual: false },
];
const HUNT_DOC = { hunts: [
  { id: 9102, made: "2026-12-01", goal: "Platinum", sources: ["A guide"], parts: [
    { t: "Base", d: "Do these.", a: [{ n: "The First Name", r: "Start", g: "Bronze", nudge: "N", hint: "H", full: ["F"] }, { n: "Peak", r: "Climb", g: "Gold", nudge: "N", hint: "H", full: ["F"] }] },
    { t: "Add-on", d: "Extra.", extra: true, a: [{ n: "Extra One", r: "More", nudge: "N", hint: "H", full: ["F"] }] }],
    counters: { t: "Every activity", d: "All of them.", x: [{ n: "Altars", of: 2, s: "Two of them" }] } },
  { id: 9101, made: "2026-12-02", sources: ["A guide", "Another"], parts: [
    { t: "First part", d: "Before the end.", a: [{ n: "Ohhhh, Maaaan", r: "Copy", nudge: "Nudge one", hint: "Hint one", full: ["Full one"] }] },
    { t: "Second part", d: "After the end.", a: [
      { n: "Jackpot!", r: "Every upgrade", flag: "Bring money", nudge: "Keep pulling", hint: "Hidden hint", full: ["Secret answer", "Unconfirmed: a rumour"] },
      { n: "Egg Hunt", r: "Find two eggs", nudge: "Look up", hint: "High up", list: ["On the lamp", "On the shelf"], full: ["Then hatch it."] }] }] }] };
const HUNT_LOG = { unlocks: [
  { src: "steam", id: 9101, key: "steam:1:om", ts: 1797907013, name: "ohhhh maaaan", game: "Duck Test", pct: 18.9 },
  { src: "psn", id: 9102, key: "psn:x:1", ts: 1797297971, name: "The First Name", game: "Mountain Test", pct: 95.2 }] };
const huntRoutes = async p => {
  await p.route("**/games.json*", r => r.fulfill({ json: HUNT_GAMES }));
  await p.route("**/hunts.json*", r => r.fulfill({ json: HUNT_DOC }));
  await p.route("**/achievements-log.json*", r => r.fulfill({ json: HUNT_LOG }));
};
for (const width of [390, 1280]) {
  await test(`hunts at ${width}px: synced unlocks tick cards, spoilers stay folded, a hand tick is counted apart and survives a reload`, async () => {
    const asked = [];
    const { page, errors, ctx } = await open("index.html#/now", width, { routes: async p => { await huntRoutes(p); p.on("request", r => { if (/achievements-log/.test(r.url())) asked.push(r.url()); }); } });
    await page.waitForSelector("#now .hero-card");
    ok(asked.length === 0, "the unlock log was fetched before a guide opened");
    await tab(page, "hunts");
    await page.waitForSelector("#hunts .hn-card");
    ok((await page.locator("#hunts .hn-title").allInnerTexts()).join() === "Mountain Test,Duck Test", "the game in play isn't first");
    await page.locator('[data-hunt="9101"] .hn-head').click();
    const duck = page.locator('[data-hunt="9101"]');
    ok(/5 of 9 · 4 left/.test(await duck.locator(".hn-count").innerText()), "count: " + await duck.locator(".hn-count").innerText());
    ok(await duck.locator(".hn-card").count() === 2, "the synced card should have left the open cards");
    ok(await duck.getByText("Nudge one").count() === 0, "a done card still shows its nudge");
    ok(/Ohhhh, Maaaan/.test(await duck.locator(".hn-done").first().textContent()), "the synced unlock isn't in the done list");
    const jack = duck.locator('.hn-card').filter({ hasText: "Jackpot!" });
    ok(await jack.getByText("Keep pulling").isVisible(), "the nudge is hidden");
    ok(await jack.getByText("Hidden hint").isHidden() && await jack.getByText("Secret answer").isHidden(), "a spoiler shows before it's opened");
    await jack.getByText("Full answer").click();
    ok(await jack.getByText("Secret answer").isVisible(), "the full answer didn't open");
    ok(await jack.locator(".unc").count() === 1, "an unconfirmed line isn't marked");
    await jack.locator(".hn-tick").click();
    ok(await jack.getByText("Secret answer").isVisible(), "ticking a card folded its answer");
    ok(/5 of 9 · 4 left · \+1 ticked by you/.test(await duck.locator(".hn-count").innerText()), "hand tick count: " + await duck.locator(".hn-count").innerText());
    const eggs = duck.locator('.hn-card').filter({ hasText: "Egg Hunt" });
    await eggs.getByText("Full answer").click();
    await eggs.getByLabel("On the lamp").check();
    ok(await noSideScroll(page), "the open guide scrolls sideways");
    await page.reload();
    await page.waitForSelector("#hunts .hn-card");
    ok(await duck.locator('.hn-card[data-state="mine"]').count() === 1, "the hand tick was lost on reload");
    ok(await duck.locator("input[data-sub]:checked").count() === 1, "the list tick was lost on reload");
    await page.locator('[data-hunt="9102"] .hn-head').click();
    const mt = page.locator('[data-hunt="9102"]');
    ok(await mt.locator(".hn-card").first().isVisible() && await duck.locator(".hn-card").count() === 0, "opening one guide should close the other");
    ok(/1 of 40 · Platinum 1 of 2 · 39 left/.test(await mt.locator(".hn-count").innerText()), "goal count: " + await mt.locator(".hn-count").innerText());
    for (let i = 0; i < 3; i++) await mt.locator('.hn-step [data-d="1"]').click();
    ok((await mt.locator(".hn-step output").innerText()) === "2 / 2", "the counter ran past its total");
    if (width === 390) {
      const small = await page.locator("#hunts button:visible").evaluateAll(bs => bs.filter(b => b.getBoundingClientRect().height < 40).length);
      ok(small === 0, `${small} buttons under 40px tall`);
      ok(await page.locator("#tabbar button").evaluateAll(bs => bs.every(b => b.scrollWidth <= b.clientWidth + 1 && b.getBoundingClientRect().right <= innerWidth + 1)), "a tab is clipped");
    }
    ok(await noSideScroll(page), "sideways scroll");
    ok(errors.length === 0, errors.join(" | "));
    await ctx.close();
  });
}

// Fixed unlock history: 30 common ones 10 minutes apart, 30 rare ones 80 minutes apart.
const SIT_LOG = { unlocks: [...HUNT_LOG.unlocks,
  ...Array.from({ length: 31 }, (_, i) => ({ src: "steam", id: null, key: "c" + i, ts: 1.6e9 + i * 600, name: "c" + i, game: "Common", pct: 60 })),
  ...Array.from({ length: 31 }, (_, i) => ({ src: "steam", id: null, key: "r" + i, ts: 1.5e9 + i * 4800, name: "r" + i, game: "Rare", pct: 7 }))] };
const SIT_LOCKED = { games: {
  9101: { src: "steam", at: "2026-12-22", n: [5, 9], left: [{ n: "Jackpot!", d: "Obtain every upgrade", pct: 60 }, { n: "Rare Duck", d: "Find the rare one", pct: 7, h: 1 }] },
  9102: { src: "psn", at: "2026-12-22", n: [1, 40], left: Array.from({ length: 38 }, (_, i) => ({ n: "Trophy " + i, d: "Secret way " + i, pct: 55, h: 1 })) } } };
for (const width of [390, 1280]) {
  await test(`one sitting at ${width}px: time changes the pick, the time is called a guess, another one, set aside and bring back`, async () => {
    const { page, errors, ctx } = await open("index.html#/pick", width, { routes: async p => { await huntRoutes(p);
      await p.route("**/achievements-log.json*", r => r.fulfill({ json: SIT_LOG })); await p.route("**/ach-locked.json*", r => r.fulfill({ json: SIT_LOCKED })); } });
    const box = page.locator("#sitting"), title = () => box.locator(".st-pick h3").innerText();
    await box.locator(".st-pick").waitFor();
    ok(await title() === "Jackpot!", "45 minutes picked " + await title());
    ok(/30 of your 30 past unlocks/.test(await box.innerText()) && /guess/.test(await box.innerText()), "the time isn't explained as a guess");
    ok(/Keep pulling/.test(await box.innerText()) && !/Hidden hint|Secret answer/.test(await box.innerText()), "the guide's nudge is missing, or a spoiler leaked");
    await box.getByRole("button", { name: "90 min" }).click();
    ok(await title() === "Rare Duck", "90 minutes picked " + await title());
    await box.getByRole("button", { name: "Another one" }).click();
    ok(/^Trophy/.test(await title()), "Another one stayed on the same game");
    ok(await box.getByText(/^Secret way/).isHidden(), "a hidden trophy's description shows before it's asked for");
    await box.getByRole("button", { name: "PS5" }).click();
    ok(/^Trophy/.test(await title()), "the PS5 chip didn't filter");
    await box.getByRole("button", { name: "Not this game" }).click();
    ok(/Nothing left/.test(await box.innerText()), "a set-aside game is still offered");
    await box.getByRole("button", { name: "Any" }).click();
    ok(await title() === "Rare Duck", "the other game is gone too");
    await box.getByRole("button", { name: "45 min" }).click();
    await page.reload(); await box.locator(".st-pick").waitFor();
    ok(/1 game set aside/.test(await box.innerText()), "the set-aside game was forgotten");
    await box.getByRole("button", { name: /bring back/ }).click();
    ok(!/set aside/.test(await box.innerText()), "bring back did nothing");
    await box.getByRole("button", { name: "Open the guide" }).click();
    ok(await page.locator('[data-hunt="9101"] .hn-card').first().isVisible(), "the guide didn't open");
    await page.click("#view-back"); await box.locator(".st-pick").waitFor();
    ok(await box.locator("button").evaluateAll(bs => bs.every(b => b.getBoundingClientRect().height >= 40)), "a button is under 40px tall");
    ok(await noSideScroll(page), "sideways scroll");
    ok(errors.length === 0, errors.join(" | "));
    await ctx.close();
  });
}
await test("one sitting: a hidden achievement only a guide describes stays folded until it's asked for", async () => {
  const locked = { games: { 9101: { src: "steam", at: "2026-12-22", n: [5, 9], left: [{ n: "Egg Hunt", pct: 60, h: 1 }] } } };
  const { page, errors, ctx } = await open("index.html#/pick", 390, { routes: async p => { await huntRoutes(p);
    await p.route("**/achievements-log.json*", r => r.fulfill({ json: SIT_LOG })); await p.route("**/ach-locked.json*", r => r.fulfill({ json: locked })); } });
  const box = page.locator("#sitting");
  await box.locator(".st-pick").waitFor();
  ok(await box.getByText("Find two eggs").isHidden(), "the guide gave a hidden achievement away");
  await box.getByText("show what it asks").click();
  ok(await box.getByText("Find two eggs").isVisible(), "it can't be opened");
  ok(errors.length === 0, errors.join(" | "));
  await ctx.close();
});

await test("one sitting: without the unlock log it suggests nothing, and a hand tick drops the suggestion", async () => {
  let up = false;
  const { page, errors, ctx } = await open("index.html#/pick", 390, { routes: async p => { await huntRoutes(p); await p.route("**/ach-locked.json*", r => r.fulfill({ json: SIT_LOCKED }));
    await p.route("**/achievements-log.json*", r => up ? r.fulfill({ json: SIT_LOG }) : r.fulfill({ status: 503, body: "" })); } });
  const box = page.locator("#sitting");
  await box.getByText("load your unlocks").waitFor();
  ok(await box.locator(".st-pick").count() === 0, "it guessed without the log");
  up = true;
  await page.click("#tb-now"); await page.click("#tb-pick");
  await box.locator(".st-pick").waitFor();
  ok(await box.locator("h3").innerText() === "Jackpot!", "first pick: " + await box.locator("h3").innerText());
  await tab(page, "hunts");
  await page.locator('[data-hunt="9101"] .hn-head').click();
  await page.locator('[data-hunt="9101"] .hn-card').filter({ hasText: "Jackpot!" }).locator(".hn-tick").click();
  await page.click("#tb-pick");
  await page.waitForFunction(() => document.querySelector("#sitting h3") && document.querySelector("#sitting h3").textContent !== "Jackpot!", null, { timeout: 5000 });
  ok(errors.length === 0, errors.join(" | "));
  await ctx.close();
});

await test("one sitting: before the first sync it says so, and the guides still work", async () => {
  const { page, errors, ctx } = await open("index.html#/pick", 390, { routes: async p => { await huntRoutes(p); await p.route("**/ach-locked.json*", r => r.fulfill({ status: 404, body: "" })); } });
  await page.waitForSelector("#sitting .empty");
  ok(/next daily sync/.test(await page.locator("#sitting").innerText()), "no explanation");
  await tab(page, "hunts"); await page.waitForSelector("#hunts .hn-card");
  ok(errors.length === 0, errors.join(" | "));
  await ctx.close();
});

await test("hunts: coming back later picks up a new sync, and a failed refresh keeps the page", async () => {
  let log = HUNT_LOG, asked = 0;
  const { page, errors, ctx } = await open("index.html#/hunts", 390, { routes: async p => {
    await huntRoutes(p);
    await p.route("**/achievements-log.json*", r => { asked++; return log ? r.fulfill({ json: log }) : r.fulfill({ status: 503, body: "" }); });
  } });
  const duck = page.locator('[data-hunt="9101"]');
  await page.waitForSelector("#hunts .hn-card");
  await duck.locator(".hn-head").click();
  const revisit = async () => { await page.click("#tb-now"); await tab(page, "hunts"); };
  await revisit();
  ok(asked === 1, "a quick return asked for the log again");
  const later = () => page.evaluate(() => { const now = Date.now.bind(Date); Date.now = () => now() + 6 * 60000; });
  log = { unlocks: [...HUNT_LOG.unlocks, { src: "steam", id: 9101, key: "steam:1:jp", ts: 1797990000, name: "Jackpot!", game: "Duck Test", pct: 12 }] };
  await later(); await revisit();
  await page.waitForFunction(() => document.querySelectorAll('[data-hunt="9101"] .hn-card').length === 1, null, { timeout: 5000 });
  ok(/Jackpot!/.test((await duck.locator(".hn-done").allTextContents()).join()), "the new unlock isn't in the done list");
  log = null;
  await later(); await revisit();
  await page.waitForTimeout(400);
  ok(asked === 3 && await duck.locator(".hn-card").count() === 1, "a failed refresh lost the guides");
  ok(errors.length === 0, errors.join(" | "));
  await ctx.close();
});

await test("hunts: the real guides render on a small phone; a missing log says so instead of showing nothing ticked", async () => {
  const { page, errors, ctx } = await open("index.html#/hunts", 360);
  await page.waitForSelector("#hunts .hn");
  const casual = new Set((await READ("games.json")).filter(g => g.casual).map(g => g.id));
  const guides = (await READ("hunts.json")).hunts.filter(h => !casual.has(h.id));
  ok(await page.locator("#hunts .hn").count() === guides.length, "a guide is missing");
  for (const h of guides) {
    const head = page.locator(`[data-hunt="${h.id}"] .hn-head`);
    if (await head.getAttribute("aria-expanded") === "false") await head.click();
    const one = page.locator(`[data-hunt="${h.id}"]`), both = h.beat && h.parts;
    for (const [route, parts] of [["beat", h.beat && h.beat.parts], ["full", h.parts]]) {
      if (!parts) continue;
      if (both) await one.locator(`[data-route="${route}"]`).click();
      ok(await one.locator(".hn-part").count() >= parts.length, `hunt ${h.id} lost a part of its ${route} route`);
      for (const d of await one.locator(".hn-fold > summary").all()) await d.click();
      ok(await noSideScroll(page), `hunt ${h.id} scrolls sideways at 360px on its ${route} route`);
    }
  }
  ok(errors.length === 0, errors.join(" | "));
  await ctx.close();
  const none = await open("index.html#/hunts", 390, { routes: p => p.route("**/achievements-log.json*", r => r.fulfill({ status: 404, body: "" })) });
  await none.page.waitForSelector("#hunts .empty");
  ok(await none.page.locator("#hunts .hn").count() === 0, "guides shown without the log");
  await none.ctx.close();
});

// ── Views inside Library and Pick, and a guide opened from its game ──────────────────────────────
for (const width of [390, 1280]) {
  await test(`views at ${width}px: Library and Pick switch at the top, remember a switch made by hand, and every old link still lands`, async () => {
    const { page, errors, ctx } = await open("index.html", width);
    await page.waitForSelector("#stats .stat-n", { state: "attached" });
    const at = () => page.evaluate(() => [VIEW, location.hash, [...document.querySelectorAll(".tab:not([hidden])")].map(e => e.id).join(), (t => t.getAttribute("aria-controls") === document.querySelector(".tab:not([hidden])").id ? t.dataset.tab : "aria-controls is stale")(document.querySelector('#tabbar [aria-selected="true"]')), [...document.querySelectorAll('.views:not([hidden]) [aria-pressed="true"]')].map(e => e.id).join()].join(" "));
    ok(await page.locator(".views:visible").count() === 0, "Now has a view switch");
    await page.click("#tb-library");
    ok(await at() === "library #/library tab-library library vw-library", await at());
    await page.click("#vw-shelf");
    ok(await at() === "shelf #/shelf tab-shelf library vw-shelf", await at());
    await page.click("#tb-pick"); await page.click("#tb-library");
    ok(await at() === "shelf #/shelf tab-shelf library vw-shelf", "Library forgot the Shelf: " + await at());
    await page.click("#tb-library");
    ok(await at() === "library #/library tab-library library vw-library", "a second tap didn't go to the first view: " + await at());
    await page.click("#tb-now"); await page.evaluate(() => { location.hash = "#/board"; });
    await page.waitForFunction(() => VIEW === "board");
    ok(await at() === "board #/board tab-board pick vw-board", await at());
    await page.click("#tb-now"); await page.click("#tb-pick");
    ok(await at() === "pick #/pick tab-pick pick vw-pick", "a link changed where Pick opens: " + await at());
    for (const [v, panel, t] of [["shelf", "shelf", "library"], ["owned", "library", "library"], ["deals", "deals", "pick"], ["board", "board", "pick"], ["hunts", "hunts", "now"], ["stats", "stats", "stats"]]) {
      await page.goto("about:blank"); await page.goto(`${BASE}/index.html#/${v}`);
      await page.waitForSelector("#stats .stat-n", { state: "attached" });
      ok((await at()).startsWith(`${v} #/${v} tab-${panel} ${t}`), `#/${v} landed on ${await at()}`);
      ok(await noSideScroll(page), `${v} scrolls sideways`);
    }
    await page.evaluate(() => { localStorage.setItem("gt_tab", "constructor"); localStorage.setItem("gt_views", '{"pick":"shelf"}'); });
    await page.goto(BASE + "/index.html"); await page.waitForSelector("#stats .stat-n", { state: "attached" });
    ok((await at()).startsWith("now"), "a bad saved view broke the page: " + await at());
    await page.click("#tb-pick");
    ok((await at()).startsWith("pick"), "Pick opened a view that isn't its own: " + await at());
    ok(await page.locator(".views button").evaluateAll(bs => bs.filter(b => b.offsetParent).every(b => b.offsetHeight >= 44)), "a view button is under 44px tall");
    ok(errors.length === 0, errors.join(" | "));
    await ctx.close();
  });
}

await test("deals: says so when there is nothing to show", async () => {
  const { page, errors, ctx } = await open("index.html#/deals", 390, { routes: p => p.route(/(radar|deku|steam-sales)\.json/, r => r.fulfill({ status: 404, body: "" })) });
  await page.waitForFunction(() => /No sales/.test(document.getElementById("deals-empty").textContent));
  ok(await page.locator("#deals-empty").isVisible(), "an empty Deals view says nothing");
  ok(errors.filter(e => !/404/.test(e)).length === 0, errors.join(" | "));
  await ctx.close();
  // One deal, and it's owned: the row goes once the owned list is in, so the line has to come back.
  const own = await open("index.html#/deals", 390, { routes: async p => {
    await p.route(/(radar|steam-sales)\.json/, r => r.fulfill({ status: 404, body: "" }));
    await p.route("**/deku.json*", r => r.fulfill({ json: { updatedAt: "2026-12-05T13:00:00Z", count: 1, onSale: 1, lowest: 1, items: [{ n: "Deku Owned", s: "deku-owned", p: 2, r: 20, o: 90, l: "ever" }] } }));
    await p.route("**/library.json*", r => r.fulfill({ json: { steam: [{ appid: 9, name: "Deku Owned" }], ra: [] } })); } });
  await own.page.waitForFunction(() => OWN_SET.size > 0);
  await own.page.waitForFunction(() => document.getElementById("deals-sec").hidden || document.querySelector("#deals-sec .dk-card") === null);
  ok(await own.page.locator("#deals-sec").isVisible() !== await own.page.locator("#deals-empty").isVisible(), "Deals went blank when every sale is owned");
  await own.ctx.close();
});

await test("guides: a failed list comes back on the next look, an older or missing hunts.js doesn't break the page, and Back works from an unknown link", async () => {
  let up = false;
  const { page, errors, ctx } = await open("index.html#/nonsense", 390, { look: "ledge", routes: async p => { await huntRoutes(p);
    await p.route("**/hunts.json*", r => up ? r.fulfill({ json: HUNT_DOC }) : r.fulfill({ status: 503, body: "" })); } });
  const guide = page.locator('#now [data-guide="9102"]');
  await guide.waitFor({ state: "attached" }); await page.waitForTimeout(200);
  ok(await guide.isHidden(), "a Guide button with no list");
  up = true;
  await page.click("#tb-stats"); await page.click("#tb-now");
  await guide.click(); await page.waitForSelector("#hunts .hn-card");
  await page.goBack(); await page.waitForFunction(() => VIEW === "now");
  await page.evaluate(() => { location.hash = "#/nonsense"; }); await guide.click(); await page.waitForSelector("#tab-hunts:not([hidden])");
  await page.goBack(); await page.waitForFunction(() => VIEW === "now");
  ok(errors.length === 0, errors.join(" | "));
  await ctx.close();
  const older = (await readFile(join(ROOT, "hunts.js"), "utf8")).replace("load, index, has,", "load,");
  for (const reply of [{ contentType: "text/javascript", body: older }, { status: 404, body: "" }]) {
    const old = await open("index.html", 390, { look: "ledge", routes: async p => { await huntRoutes(p); await p.route("**/hunts.js", r => r.fulfill(reply)); } });
    await old.page.waitForSelector("#now .lg-case"); await old.page.waitForTimeout(200);
    ok(await old.page.locator("#load-error").isHidden() && await old.page.locator('#now [data-guide="9102"]').isHidden(), "an older hunts.js took the page down");
    ok(old.errors.length === 0, old.errors.join(" | "));
    await old.ctx.close();
  }
});

await test("guides: a Guide button only on games that have one, from the ledge and the game sheet, with a way back to the same spot", async () => {
  const games = [...HUNT_GAMES.map(g => g.id === 9102 ? { ...g, lastPlayed: "2026-12-20" } : g), { id: 9104, t: "No Guide", p: "steam", s: "playing", casual: false }, ...Array.from({ length: 30 }, (_, i) => ({ id: 9200 + i, t: "Filler " + i, p: "steam", s: "soon", casual: false }))];
  const { page, errors, ctx } = await open("index.html", 390, { look: "ledge", routes: async p => { await huntRoutes(p); await p.route("**/games.json*", r => r.fulfill({ json: games })); } });
  const guide = page.locator('#now [data-guide="9102"]');
  await guide.waitFor();
  ok(await page.locator('#now [data-guide="9104"]').evaluate(e => e.hidden), "a game without a guide offers one");
  await page.setViewportSize({ width: 360, height: 740 });
  const acts = await page.locator(".lg-one.on .lg-acts button:visible").evaluateAll(bs => bs.map(b => [b.scrollWidth <= b.clientWidth && b.offsetHeight <= 54 && b.getBoundingClientRect().right <= innerWidth, b.getBoundingClientRect().top]));
  ok(acts.every(([fits, top]) => fits && top === acts[0][1]), "the ledge buttons are clipped or wrap: " + JSON.stringify(acts));
  await guide.click();
  await page.waitForSelector('[data-hunt="9102"] .hn-card');
  ok(await page.locator("#hunts .hn-title").first().innerText() === "Mountain Test" && await page.locator("#view-back").innerText() === "‹ Back to Now", "wrong guide or way back");
  ok(await page.evaluate(() => { const r = document.getElementById("view-back").getBoundingClientRect(); return r.top >= 0 && r.bottom < innerHeight; }), "the way back isn't on screen");
  await page.goBack(); await page.waitForFunction(() => VIEW === "now");
  // From a game's sheet, partway down the Library; the closed one of the two guides comes first.
  await page.click("#tb-library"); await page.locator('.lib-tile[data-id="9101"]').waitFor();
  await page.evaluate(() => scrollTo(0, 500)); const y = await page.evaluate(() => scrollY);
  ok(y > 200, "the fixture is too short to scroll");
  await page.evaluate(() => openGame(9104));
  ok(await page.locator("#sheet [data-guide]").isHidden(), "the sheet offers a guide that isn't there");
  await page.evaluate(() => { closeSheet(); openGame(9101); });
  await page.locator("#sheet [data-guide]").click();
  await page.waitForSelector('[data-hunt="9101"] .hn-card');
  ok(await page.locator("#sheet").evaluate(e => !e.open), "the sheet stayed open over the guide");
  ok(await page.locator("#hunts .hn-title").first().innerText() === "Duck Test", "the guide you asked for isn't on top");
  await page.click("#view-back"); await page.waitForFunction(() => VIEW === "library");
  await page.waitForFunction(y => Math.abs(scrollY - y) < 2, y, { timeout: 3000 });
  // A new visit straight to the guides has nowhere to go back to but Now.
  await page.goto("about:blank"); await page.goto(BASE + "/index.html#/hunts"); await page.waitForSelector("#hunts .hn-card");
  await page.click("#view-back");
  ok(await page.evaluate(() => VIEW) === "now", "back from a direct link");
  ok(errors.length === 0, errors.join(" | "));
  await ctx.close();
});

// Two routes: the switch, the rating, what's next, the easy grabs, and saving the goal.
const ROUTE_GAMES = [{ id: 9103, t: "Route Test", p: "steam", s: "playing", achCount: [1, 5], achPct: 20, casual: false, mastery: null }];
const C = (n, over = {}) => ({ n, r: "Do " + n, nudge: "Nudge " + n, hint: "Hint " + n, full: ["Full " + n], ...over });
const ROUTE_DOC = { hunts: [{ id: 9103, made: "2026-12-22", sources: [{ n: "Guide A", u: "https://a.example/guide" }, "Guide B"],
  before: ["Pick the hard mode first.", "Unconfirmed: it can lock you out"],
  rate: { skill: 6, grind: 4, beat: "7 to 8 hours", full: "12 to 15 hours", why: { skill: "One mode is hard.", grind: "A few hours of collecting." },
    from: [{ k: "guide", s: "A says 6/10", u: "https://a.example/guide" }, { k: "players", s: "17% finish on hard" }] },
  beat: { grab: ["Quick One"], parts: [{ t: "Early", d: "First.", a: [C("Step one"), C("Step two", { ach: "Boss Down" }), C("Step three")] }, { t: "Late", d: "Then.", a: [C("Step four")] }] },
  parts: [{ t: "Missable", d: "Now.", a: [C("Quick One"), C("Find Them", { list: ["On the hill"], of: 3, src: [0], with: ["Quick One"] })] }, { t: "Boss", d: "Later.", a: [C("Boss Down")] }] }] };
await test("two routes: beat it first, the switch, the rating, what's next, and the goal saved with Face ID", async () => {
  const edits = []; let broken = false;
  const { page, errors, ctx } = await open("index.html#/hunts", 390, { routes: async p => {
    await p.route("**/games.json*", r => r.fulfill({ json: ROUTE_GAMES }));
    await p.route("**/hunts.json*", r => r.fulfill({ json: ROUTE_DOC }));
    await p.route("**/achievements-log.json*", r => r.fulfill({ json: { unlocks: [{ src: "steam", id: 9103, key: "b", ts: 1797907013, name: "Boss Down", game: "Route Test", pct: 60 }] } }));
    await p.route("**/ach-locked.json*", r => r.fulfill({ json: { games: { 9103: { src: "steam", at: "2026-12-22", n: [1, 5], left: [{ n: "Quick One", d: "q", pct: 74 }, { n: "Find Them", d: "f", pct: 21.7 }] } } } }));
    await p.route("**/games/edit", r => { edits.push(r.request().postDataJSON()); return r.fulfill(broken ? { status: 500, json: { error: "no" } } : { json: {} }); });
  } });
  const hn = page.locator('[data-hunt="9103"]'), count = () => hn.locator(".hn-count").innerText();
  await hn.locator(".hn-card").first().waitFor();
  ok(/Beat it · 2 of 4 steps/.test(await count()), "count: " + await count());
  ok(await hn.locator('[data-route="beat"]').getAttribute("aria-pressed") === "true", "beat it isn't the default");
  ok(/Beat it is your goal/.test(await hn.innerText()), "the goal isn't named");
  ok((await hn.locator(".hn-next b").innerText()) === "Step three", "next: " + await hn.locator(".hn-next").innerText());
  ok(/6\/10/.test(await hn.locator(".hn-rates").innerText()) && /4\/10/.test(await hn.locator(".hn-rates").innerText()) && /2 of 3 sources/.test(await hn.locator(".hn-rates").innerText()), "the rating is wrong");
  ok(await hn.getByText("One mode is hard.").isHidden(), "the reasons aren't folded");
  ok(/Before anything/.test(await hn.locator(".hn-before").innerText()) && await hn.locator(".hn-before .unc").count() === 1, "the warnings are missing");
  ok(/74% have it/.test(await hn.locator(".hn-card").filter({ hasText: "Do Quick One" }).innerText()), "no rarity on an easy grab");
  ok(await hn.getByText("Do Step four").isHidden() && await hn.getByRole("heading", { name: "Late" }).isHidden(), "a later chapter gives itself away");
  ok(await hn.getByText("Do Find Them").count() === 0, "the grind shows on the beat-it route");
  const sitting = async () => { await tab(page, "pick"); await page.locator("#sitting .st-box").waitFor(); return page.locator("#sitting").innerText(); };
  ok(!/Find Them/.test(await sitting()), "One Sitting offers the grind");
  await tab(page, "hunts"); await hn.locator(".hn-card").first().waitFor();
  await hn.locator('.hn-card').filter({ hasText: "Do Step three" }).locator(".hn-tick").click();
  ok(await hn.getByText("Do Step four").isVisible(), "finishing a chapter didn't open the next one");
  ok(await hn.locator(".hn-bar i").evaluate(i => i.style.width) === "75%", "the bar didn't move");
  const step = (n) => hn.locator(".hn-card").filter({ hasText: "Do Step " + n }), on = (n) => step(n).locator(".hn-tick").getAttribute("aria-checked");
  await step("four").locator(".hn-tick").click(); await step("three").locator(".hn-tick").click();
  ok(await on("three") === "false" && await on("four") === "false", "taking back a step left a later one ticked");
  ok(await hn.locator(".hn-next").isVisible(), "what's next didn't come back");
  await step("three").locator(".hn-tick").click();
  ok(await on("three") === "true" && await on("four") === "false" && /3 of 4 steps · 1 ticked by you/.test(await count()), "ticking it again: " + await count());
  ok((await hn.locator(".hn-next").count()) === 0 || await hn.locator(".hn-next").isHidden(), "one step left still says what's next");
  ok(await noSideScroll(page), "sideways scroll");
  ok(await page.locator("#hunts button:visible, #hunts summary:visible").evaluateAll(bs => bs.every(b => b.getBoundingClientRect().height >= 40)), "something is under 40px tall");
  await hn.locator('[data-route="full"]').click();
  ok(/1 of 5 · 4 left/.test(await count()), "100% count: " + await count());
  const find = hn.locator(".hn-card").filter({ hasText: "Do Find Them" });
  ok(/Same trip: Quick One/.test(await find.innerText()), "no same-trip line");
  await find.getByText("Full answer").click();
  ok(/1 of 3 found so far/.test(await find.innerText()), "a short checklist doesn't say so");
  ok(await find.locator(".hn-from a").getAttribute("href") === "https://a.example/guide", "no source link");
  ok(edits.length === 0, "looking at a route saved something");
  ok(await page.locator('#sitting [data-st="next"]').count() === 0, "One Sitting has more than the easy grab");
  const make = hn.getByRole("button", { name: "Make 100% my goal" });
  await page.evaluate(() => { FamilyAuth.canWrite = () => false; FamilyAuth.unlock = async () => { window.asked = 1; return false; }; });
  await make.click(); await page.waitForFunction(() => window.asked);
  ok(edits.length === 0 && await make.isVisible(), "a cancelled Face ID saved the goal");
  await page.evaluate(() => { FamilyAuth.canWrite = () => true; });
  broken = true; const refused = page.waitForResponse("**/games/edit");
  await make.click(); await refused; await page.waitForTimeout(300);
  ok(await make.isVisible(), "a failed save still changed the goal");
  broken = false; edits.length = 0;
  await make.click();
  await hn.getByText("100% is your goal.").waitFor();
  ok(JSON.stringify(edits) === JSON.stringify([{ id: 9103, mastery: "in-progress" }]), "saved: " + JSON.stringify(edits));
  await sitting(); await page.locator('#sitting [data-st="next"]').click();   // the grind is on offer now too
  await page.waitForFunction(() => /Find Them/.test(document.querySelector("#sitting").textContent));
  await tab(page, "hunts"); await hn.locator(".hn-card").first().waitFor();
  await hn.locator('[data-route="beat"]').click(); edits.length = 0;
  await hn.getByRole("button", { name: "Make Beat it my goal" }).click();
  await hn.getByText("Beat it is your goal.").waitFor();
  ok(JSON.stringify(edits) === JSON.stringify([{ id: 9103, mastery: null }]), "going back saved: " + JSON.stringify(edits));
  await page.waitForFunction(() => !/Find Them/.test(document.querySelector("#sitting").textContent) && !document.querySelector('#sitting [data-st="next"]'));
  ok(errors.some(e => /Couldn't save/.test(e)), "the failed save said nothing");
  ok(errors.filter(e => !/500|Couldn't save/.test(e)).length === 0, errors.join(" | "));
  await ctx.close();
});

await test("apple arcade: a deal on Arcade is tagged, the game sheet says so, add.html warns before a rebuy", async () => {
  const arcade = { updatedAt: "2026-12-05T00:00:00Z", count: 1, items: [{ id: "1", n: "Arcade Test Game", last: "2026-12-05" }] };
  const deku = { updatedAt: "2026-12-05T13:00:00Z", count: 2, onSale: 2, lowest: 0, items: [
    { n: "Arcade Test Game", s: "arcade-test", p: 4.99, r: 19.99, o: 75, l: "match" },
    { n: "Plain Test Game", s: "plain-test", p: 5, r: 10, o: 50, l: "match" }] };
  const routes = async p => {
    await p.route("**/apple-arcade.json*", r => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(arcade) }));
    await p.route("**/deku.json*", r => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(deku) }));
  };
  const { page, errors, ctx } = await open("index.html#/deals", 390, { routes });
  await page.waitForSelector("#deals-sec .dk-card");
  const cards = await page.locator("#deals-sec .dk-card").evaluateAll(cs => cs.map(c => [c.querySelector(".rd-name").textContent, !!c.querySelector(".arc-tag")]));
  ok(JSON.stringify(cards.sort()) === JSON.stringify([["Arcade Test Game", true], ["Plain Test Game", false]]), "Arcade tag on the wrong deals: " + JSON.stringify(cards));
  ok(!errors.length, errors.join(" | "));
  await ctx.close();
  const add = await open("add.html?t=Arcade%20Test%20Game%2B", 390, { routes });
  await add.page.waitForFunction(() => /Apple Arcade/.test(document.getElementById("own-hint").textContent));
  const plain = await open("add.html?t=Plain%20Test%20Game", 390, { routes });
  await plain.page.waitForTimeout(600);
  ok(!/Apple Arcade/.test(await plain.page.locator("#own-hint").innerText()), "a game not on Arcade got the Arcade warning");
  ok(!add.errors.length && !plain.errors.length, [...add.errors, ...plain.errors].join(" | "));
  await add.ctx.close(); await plain.ctx.close();
});

// ─── The ledge (ledge.js), the Now tab's look since 2026-12 ───────────────────────────────────
for (const width of [390, 1280]) {
  await test(`ledge at ${width}px: cases, info and rows render, nothing overflows, the old Now cards are gone`, async () => {
    const { page, errors, ctx } = await open("index.html#/now", width, { look: "ledge" });
    await page.waitForSelector("#now .lg-case");
    const games = JSON.parse(readFileSync(join(ROOT, "games.json"), "utf8"));
    const n = s => games.filter(g => g.s === s).length;
    ok(await page.locator("#now .lg-case").count() === n("playing"), "not one case per game in play");
    ok(await page.locator("#queue .lg-next").count() === n("queue"), "Up next lost a game");
    if (width > 1000 && n("playing") > 1) {
      const [stage, dots, info] = await Promise.all(["stage", "dots", "info"].map(x => page.locator(`#now .lg-${x}`).boundingBox()));
      ok(info.x >= stage.x + stage.width - 1 && info.y < stage.y + stage.height && dots.y >= stage.y + stage.height - 1 && dots.x < info.x, "the details aren't beside the cases");
      const was = await page.locator("#now .on .lg-title").innerText();
      await page.mouse.move(stage.x + stage.width / 2, stage.y + 150); await page.mouse.wheel(60, 0); await page.waitForTimeout(500);
      ok(await page.locator("#now .on .lg-title").innerText() !== was, "a trackpad swipe doesn't turn it");
    }
    const nums = await page.locator("#queue .lg-num").allInnerTexts(), ids = await page.locator("#queue .lg-next").evaluateAll(e => e.map(x => Number(x.dataset.open)));
    assert.deepEqual([nums.map(Number), ids], [nums.map((_, i) => i + 1), games.filter(g => g.s === "queue").map(g => g.id)], "Up next isn't numbered 1..N in array order");
    ok(await page.locator("#now .hero-card, #queue .qtile, #coming .qtile").count() === 0, "old cards are drawn too");
    ok(await noSideScroll(page), "page scrolls sideways");
    ok(!errors.length, errors.join(" | "));
    await ctx.close();
  });
}

const LEDGE_GAMES = [{ id: 1, t: "First", p: "switch", s: "playing", r: 6, lastPlayed: "2026-12-10" }, { id: 2, t: "Second", p: "steam", s: "playing", casual: true, achCount: [3, 10], lastPlayed: "2026-12-05" },
  { id: 3, t: "Third", p: "ps5", s: "playing" }];
const ledgeGames = p => p.route("**/games.json*", r => r.fulfill({ json: LEDGE_GAMES }));
await test("ledge: Coming soon shows dated covers, soonest first, a tap opens the sheet, and it's gone with nothing coming", async () => {
  const day = n => `2026-06-${String(10 + n).padStart(2, "0")}`;   // the page's clock stands at noon on June 10
  const soon = [{ id: 31, t: "Later", p: "switch2", s: "soon", release: day(20) }, { id: 32, t: "Sooner", p: "steam", s: "queue", release: day(1) },
    { id: 33, t: "Already out", p: "steam", s: "soon", release: day(-1) }, { id: 34, t: "Done", p: "steam", s: "done", release: day(5) }];
  const at = (games, more) => open("index.html#/now", 390, { look: "ledge", routes: async p => { await p.clock.setFixedTime(new Date(2026, 5, 10, 12)); await p.route("**/games.json*", r => r.fulfill({ json: games })); if (more) await more(p); } });
  const { page, errors, ctx } = await at(LEDGE_GAMES.concat(soon));
  await page.waitForSelector("#now .lg-case");
  ok(await page.locator("#coming-sec").isVisible(), "Coming soon is hidden");
  assert.deepEqual(await page.locator("#coming .lg-next").evaluateAll(e => e.map(x => [x.querySelector(":scope > b").textContent, x.querySelector("small").textContent])), [["Sooner", "Tomorrow"], ["Later", "in 20 days"]]);
  await page.locator("#coming .lg-next").first().click();
  ok(await page.locator("dialog[open] .sh-title").innerText() === "Sooner", "a tap didn't open its sheet");
  ok(!errors.length, errors.join(" | "));
  await ctx.close();
  const js = readFileSync(join(ROOT, "ledge.js"), "utf8").replace("api.coming = coming;", "");
  const old = await at(LEDGE_GAMES.concat(soon), p => p.route("**/ledge.js*", r => r.fulfill({ contentType: "text/javascript", body: js })));
  await old.page.waitForSelector("#now .lg-case");
  ok(await old.page.locator("#coming .qtile").count() === 2 && !old.errors.length, "an older ledge.js breaks Coming soon");
  await old.ctx.close();
  const none = await at(LEDGE_GAMES);
  await none.page.waitForSelector("#now .lg-case");
  ok(await none.page.locator("#coming-sec").isHidden(), "Coming soon shows with nothing coming");
  await none.ctx.close();
});
await test("ledge: a side case comes forward, the front one opens the sheet", async () => {
  const { page, errors, ctx } = await open("index.html#/now", 390, { look: "ledge", reducedMotion: "reduce", routes: ledgeGames });
  await page.waitForSelector('#now .lg-case[data-pos="right"]');
  const id = await page.locator('#now .lg-case[data-pos="right"]').getAttribute("data-id");
  await page.locator('#now .lg-case[data-pos="right"]').click({ position: { x: 130, y: 90 } });
  ok(await page.locator('#now .lg-case[data-pos="front"]').getAttribute("data-id") === id, "the tapped case didn't come forward");
  ok(id === "2" && !/achievements/.test(await page.locator("#now .on .lg-facts").innerText()), "a casual game shows achievements");
  await page.locator('#now .lg-case[data-pos="front"]').click();
  ok(await page.locator("#sheet").evaluate(d => d.open), "the front case didn't open the sheet");
  ok(!errors.length, errors.join(" | "));
  await ctx.close();
});

await test("ledge: the cases follow a finger, a flick turns one, it loops, and a swipe is never a tap", async () => {
  const { page, errors, ctx } = await open("index.html#/now", 390, { look: "ledge", routes: ledgeGames });
  await page.waitForSelector("#now .lg-case");
  ok(await page.locator("#now").evaluate(el => getComputedStyle(el).scrollSnapType === "none" &&
    getComputedStyle(el.querySelector(".lg-case")).transitionProperty === "none"), "native snap or a button transition is fighting the drag");
  const box = await page.locator("#now .lg-stage").boundingBox(), y = box.y + box.height / 2, cdp = await ctx.newCDPSession(page);
  const touch = (type, x, yy = y) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: x == null ? [] : [{ x, y: yy }] });
  const title = () => page.locator("#now .on .lg-title").innerText(), front = () => page.locator('#now .lg-case[data-id="1"]').evaluate(e => new DOMMatrix(getComputedStyle(e).transform).m41);
  const swipe = async (from, to) => { await touch("touchStart", from); for (let i = 1; i <= 8; i++) { await touch("touchMove", from + (to - from) * i / 8); await page.waitForTimeout(12); } await touch("touchEnd"); await page.waitForTimeout(450); };
  await touch("touchStart", 240); for (const x of [225, 215, 205, 200]) await touch("touchMove", x);
  await page.waitForTimeout(150);
  const held = await front(); ok(Math.abs(held + 40) < 1, `the case isn't under the finger (${held})`);
  await touch("touchEnd"); await page.waitForTimeout(450);
  ok(await title() === "First" && Math.abs(await front()) < 1, "a small slow drag didn't settle back");
  const below = () => page.locator("#queue").evaluate(e => Math.round(e.getBoundingClientRect().top + scrollY)), top = await below();
  await touch("touchStart", 240); await touch("touchMove", 195); await page.waitForTimeout(120); await touch("touchCancel"); await page.waitForTimeout(500);
  ok(await title() === "First" && Math.abs(await front()) < 1, "a cancelled hold stranded the case");
  await touch("touchStart", 260); for (let x = 245; x >= 185; x -= 15) { await touch("touchMove", x); await page.waitForTimeout(12); } await touch("touchCancel"); await page.waitForTimeout(500);
  ok(await title() === "Second", "a swipe the browser took over was lost"); await swipe(140, 240); ok(await title() === "First");
  await touch("touchStart", 260); for (let i = 1; i <= 8; i++) { await touch("touchMove", 260 - i * 12, y + i * 9); await page.waitForTimeout(12); if (i === 5) ok(await below() === top, "the page below moves during a swipe"); }
  await touch("touchEnd"); await page.waitForTimeout(500);
  ok(await title() === "Second" && await page.evaluate(() => scrollY) === 0 && await below() === top, "a slanted swipe was lost to scrolling, or moved the page");
  await swipe(140, 240); ok(await title() === "First");
  await swipe(260, 160); ok(await title() === "Second", "swiping left didn't bring the next one");
  await swipe(260, 160); ok(await title() === "Third");
  await swipe(260, 160); ok(await title() === "First", "it doesn't loop");
  await swipe(140, 240); ok(await title() === "Third", "swiping right didn't go back");
  ok(await page.locator("#now .lg-dots i.on").count() === 1 && !(await page.locator("#sheet").evaluate(d => d.open)), "a swipe opened the sheet");
  await page.locator('#now .lg-case[data-pos="front"]').focus(); await page.keyboard.press("ArrowRight"); await page.waitForTimeout(450);
  ok(await title() === "First", "the arrow keys don't turn it");
  await page.keyboard.press("Enter"); ok(await page.locator("#sheet").evaluate(d => d.open) && (await page.locator("#sheet").innerText()).includes("First"), "Enter after an arrow doesn't open the front game");
  const stage = await page.locator("#now .lg-stage").elementHandle();
  await page.evaluate(() => closeSheet()); await page.waitForTimeout(400);
  ok(await stage.evaluate(el => el.isConnected), "closing Details rebuilt the carousel");
  await page.locator('#now .lg-case[data-pos="front"]').tap();
  ok(await page.locator("#sheet").evaluate(d => d.open), "a tap after swiping doesn't open the game");
  ok(!errors.length, errors.join(" | "));
  await ctx.close();
});

await test("ledge: a tap mid-glide keeps that game, a late sample is still a flick, a second finger lets go", async () => {
  const { page, errors, ctx } = await open("index.html#/now", 390, { look: "ledge", routes: ledgeGames });
  await page.waitForSelector("#now .lg-case");
  const box = await page.locator("#now .lg-stage").boundingBox(), y = box.y + box.height / 2, cdp = await ctx.newCDPSession(page);
  const touch = (type, ...xs) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: xs.map((x, id) => ({ x, y, id })) });
  const title = () => page.locator("#now .on .lg-title").innerText(), front = () => page.locator('#now .lg-case[data-id="1"]').evaluate(e => new DOMMatrix(getComputedStyle(e).transform).m41);
  await page.evaluate(() => {   // it has started to glide away when she taps it
    const c = document.querySelector('#now .lg-case[data-pos="front"]');
    c.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true }));
    c.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 }));
  });
  ok((await page.locator("#sheet").innerText()).includes("First"), "the tap opened another game");
  await page.evaluate(() => closeSheet()); await page.waitForTimeout(700);
  ok(await title() === "First" && Math.abs(await front()) < 1, "closing Details shows a different game");
  await touch("touchStart", 260); await page.waitForTimeout(110); await touch("touchMove", 205); await touch("touchEnd"); await page.waitForTimeout(700);
  ok(await title() === "Second", "a flick with one late sample was missed");
  await page.locator('#now .lg-case[data-pos="left"]').click({ position: { x: 20, y: 90 } }); await page.waitForTimeout(700); ok(await title() === "First");
  await page.evaluate(() => { window.held = 0; document.addEventListener("touchmove", e => { if (e.touches.length > 1 && e.defaultPrevented) held++; }, { passive: true }); });
  await touch("touchStart", 200); await touch("touchMove", 180); await touch("touchMove", 165);
  await touch("touchStart", 165, 260); for (const d of [10, 20, 30, 40]) { await touch("touchMove", 165 - d, 260 + d); await page.waitForTimeout(16); }
  await page.waitForTimeout(500);
  ok(await page.evaluate(() => held) === 0, "a pinch is blocked");
  ok(await page.evaluate(() => visualViewport.scale) > 1.05, "a pinch mid-swipe doesn't zoom");
  ok(await title() === "First" && Math.abs(await front()) < 1, "a pinch drags the case");
  await touch("touchEnd"); await page.waitForTimeout(300);
  ok(!(await page.locator("#sheet").evaluate(d => d.open)) && !errors.length, errors.join(" | ") || "a pinch opened the sheet");
  await ctx.close();
});

await test("ledge: with two games the ends give a little and spring back", async () => {
  const { page, errors, ctx } = await open("index.html#/now", 390, { look: "ledge", routes: p => p.route("**/games.json*", r => r.fulfill({ json: LEDGE_GAMES.slice(0, 2) })) });
  await page.waitForSelector("#now .lg-case");
  const box = await page.locator("#now .lg-stage").boundingBox(), y = box.y + box.height / 2, cdp = await ctx.newCDPSession(page);
  const touch = (type, x) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: x == null ? [] : [{ x, y }] });
  const at = () => page.evaluate(() => [document.querySelector("#now .on .lg-title").textContent, Number(document.querySelector("#now .lg-one.on").style.opacity)]);
  const pull = async (from, to) => { await touch("touchStart", from); for (let i = 1; i <= 8; i++) { await touch("touchMove", from + (to - from) * i / 8); await page.waitForTimeout(12); } };
  await pull(120, 320); ok(String(await at()) === "First,1", "the words fade past the first game: " + await at());
  await touch("touchEnd"); await page.waitForTimeout(600); ok(String(await at()) === "First,1");
  await pull(280, 140); await touch("touchEnd"); await page.waitForTimeout(600); ok(String(await at()) === "Second,1", "didn't reach the second");
  await pull(320, 120); ok(String(await at()) === "Second,1", "the words fade past the last game");
  await touch("touchEnd"); await page.waitForTimeout(600); ok(String(await at()) === "Second,1" && !errors.length, errors.join(" | "));
  await ctx.close();
});

await test("ledge: expanding Always on keeps the carousel, and Library leaves Shelf alone", async () => {
  const games = LEDGE_GAMES.concat(Array.from({ length: 5 }, (_, i) => ({ id: i + 10, t: "Extra " + i, p: "steam", s: "ongoing" })));
  const { page, errors, ctx } = await open("index.html#/now", 390, { look: "ledge", routes: p => p.route("**/games.json*", r => r.fulfill({ json: games })) });
  const stage = await page.waitForSelector("#now .lg-stage");
  await page.locator("#ongoing [data-more]").click();
  ok(await page.locator("#ongoing [data-open]").count() === 5 && await stage.evaluate(el => el.isConnected), "expansion lost rows or replaced the carousel");
  ok(await page.evaluate(() => {
    const mark = document.getElementById("shelf").appendChild(document.createElement("i"));
    showTab("library");
    return mark.isConnected;
  }), "opening Library rebuilt Shelf");
  ok(!errors.length, errors.join(" | "));
  await ctx.close();
});

await test("header: one row up to 760px wide, and it scrolls away on a short screen (AYN Thor)", async () => {
  for (const [width, height, pinned] of [[540, 440, false], [700, 900, true], [390, 664, true]]) {
    const { page, errors, ctx } = await open("index.html#/hunts", width, { look: "ledge", height, touch: true });
    await page.waitForSelector("#tab-hunts:not([hidden])");
    ok(await noSideScroll(page), `${width}px: sideways scroll`);
    const h = await page.locator(".header").evaluate(el => el.offsetHeight);
    ok(h <= 72, `${width}px: the header is ${h}px tall`);
    const add = (await page.locator("#add-link").innerText()).trim();
    ok(/^\+ add$/i.test(add), `${width}px: the add button says "${add}"`);
    await page.evaluate(() => { document.body.style.minHeight = "3000px"; scrollTo(0, 600); });
    const top = await page.locator(".header").evaluate(el => el.getBoundingClientRect().top);
    ok(pinned ? top === 0 : top < -h, `${width}x${height}: header top is ${top}`);
    ok(!errors.length, errors.join(" | "));
    await ctx.close();
  }
});

await test("ledge: the page still scrolls up and down from the carousel", async () => {
  const { page, errors, ctx } = await open("index.html#/now", 390, { look: "ledge", routes: ledgeGames });
  await page.waitForSelector("#now .lg-case");
  const box = await page.locator("#now .lg-stage").boundingBox(), cdp = await ctx.newCDPSession(page);
  const y = box.y + box.height / 2, touch = (type, dy) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: dy == null ? [] : [{ x: 195 - dy / 20, y: y - dy }] });
  await touch("touchStart", 0); for (let dy = 15; dy <= 180; dy += 15) { await touch("touchMove", dy); await page.waitForTimeout(16); } await touch("touchEnd"); await page.waitForTimeout(400);
  ok(await page.evaluate(() => scrollY) > 80, "the carousel eats vertical scrolling");
  ok(await page.locator(".header").evaluate(el => el.classList.contains("stuck")), "the header missed the scroll threshold");
  ok(await page.locator("#now .on .lg-title").innerText() === "First", "scrolling turned it");
  ok(!errors.length, errors.join(" | "));
  await ctx.close();
});

await test("ledge: the finish moment writes nothing until the shelf button, then one edit", async () => {
  const { page, writes, errors, ctx } = await open("index.html#/now", 390, { look: "ledge", unlocked: true });
  await page.waitForSelector("#now .on [data-fin]");
  const id = Number(await page.locator("#now .on [data-fin]").getAttribute("data-fin"));
  await page.click("#now .on [data-fin]");
  await page.click('.lg-fin [data-r="9"]');
  await page.click(".lg-fin [data-no]");
  ok(writes.length === 0, "Not yet still saved something");
  await page.click("#now .on [data-fin]");
  await page.click('.lg-fin [data-r="8"]');
  await page.click(".lg-fin [data-save]");
  await page.waitForFunction(() => localStorage.getItem("gt_saved_edits"));
  const [cy, cm] = await page.evaluate(() => Ledge.monthOf(new Date()));
  assert.deepEqual(writes.map(w => [w.path.split("/").slice(-2).join("/"), w.body]), [["games/edit", { id, s: "done", cy, cm, r: 8 }]]);
  ok(await page.locator(`#now .lg-case[data-id="${id}"]`).count() === 0, "the finished game is still on the ledge");
  ok(!errors.length, errors.join(" | "));
  await ctx.close();
});

await test("ledge: Finished earlier keeps the rating just picked, and clearing one saves 0", async () => {
  const { page, writes, errors, ctx } = await open("index.html#/now", 390, { look: "ledge", routes: ledgeGames, unlocked: true });
  await page.click('#now .on [data-fin="1"]');
  await page.click('.lg-fin [data-r="9"]'); await page.click(".lg-fin [data-older]");
  ok(await page.locator('#fin-r [aria-pressed="true"]').innerText() === "9", "the sheet lost the rating");
  await page.click('#fin-r [data-r="9"]');
  ok(await page.evaluate(() => finPatch().r) === 0, "the old sheet can't clear a saved rating");
  await page.evaluate(() => closeSheet());
  await page.click('#now .on [data-fin="1"]');
  await page.click('.lg-fin [data-r="6"]'); await page.click(".lg-fin [data-save]");
  await page.waitForFunction(() => localStorage.getItem("gt_saved_edits"));
  ok(writes.at(-1).body.r === 0, "clearing the rating wasn't saved");
  ok(!errors.length, errors.join(" | "));
  await ctx.close();
});

await test("ledge: on a locked device the finish card stays open with its rating, and a late Face ID never marks another game", async () => {
  const { page, writes, errors, ctx } = await open("index.html#/now", 390, { look: "ledge", routes: ledgeGames });
  await page.waitForSelector('#now .on [data-fin="1"]');
  const state = () => page.evaluate(() => G.map(g => [g.id, g.s, g.r])), was = await state();
  await page.click('#now .on [data-fin="1"]');
  await page.click('.lg-fin [data-r="7"]'); await page.click(".lg-fin [data-save]");
  await page.locator(".fh-card").getByText("OK").click();      // OK on the card closes only the card
  assert.equal(await page.locator('.lg-fin[open] [data-r][aria-pressed="true"]').count(), 7);
  // Face ID answered after that game's card was closed and another game's opened.
  await page.evaluate(() => { FamilyAuth.unlock = () => new Promise(r => { window.answer = () => r(true); }); });
  await page.click(".lg-fin [data-save]");
  await page.evaluate(async () => {
    document.querySelector(".lg-fin").close();
    const b = document.createElement("button"); b.dataset.fin = G.find(g => g.id !== 1).id; document.getElementById("now").appendChild(b); b.click(); b.remove();
    answer(); await new Promise(r => setTimeout(r, 50));
  });
  assert.equal(await page.locator(".lg-fin[open]").count(), 1);
  assert.deepEqual(await state(), was); assert.deepEqual(writes, []); assert.deepEqual(errors, []); await ctx.close();
});

await test("add, owl and Thor pages: a cancelled Face ID sends nothing and keeps what was typed", async () => {
  const cancel = page => page.evaluate(() => { window.asked = 0; FamilyAuth.unlock = async () => { window.asked++; return false; }; });
  const asked = page => page.evaluate(() => window.asked);
  let p = await open("add.html?t=Typed%20Title", 390);
  await p.page.waitForFunction(() => document.getElementById("t").value === "Typed Title"); await cancel(p.page);
  const said = await p.page.evaluate(() => callWorker("/games/add", { t: "x" }).catch(e => e.message));
  assert.match(said, /view only/); assert.equal(await p.page.inputValue("#t"), "Typed Title");
  assert.equal(await asked(p.page), 1); assert.deepEqual(p.writes, []); await p.ctx.close();
  p = await open("thor.html", 390); await cancel(p.page);
  assert.equal(await p.page.evaluate(() => worker("/thor/decide", {})), false); assert.equal(await asked(p.page), 1); assert.deepEqual(p.writes, []); await p.ctx.close();
  p = await open("owl.html", 390, { reducedMotion: "reduce" }); await cancel(p.page);
  assert.equal(await p.page.evaluate(() => workerCall("/owl/skip", {})), null); assert.equal(await asked(p.page), 0);   // "Not this one" never asks
  assert.equal(await p.page.evaluate(() => postWorker("/games/edit", {})), false); assert.equal(await asked(p.page), 1); assert.deepEqual(p.writes, []); await p.ctx.close();
});

await test("ledge.css not loading means the old Now tab", async () => {
  const { page, errors, ctx } = await open("index.html#/now", 390, { look: "ledge", routes: p => p.route("**/ledge.css*", r => r.abort()) });
  await page.waitForSelector("#now .hero-card");
  ok(!errors.length, errors.join(" | "));
  await ctx.close();
});

await test("ledge.js not loading leaves the whole old Now tab", async () => {
  const { page, errors, ctx } = await open("index.html#/now", 390, { look: "ledge", routes: async p => { await ledgeGames(p); await p.route("**/ledge.js*", r => r.abort()); } });
  await page.waitForSelector("#now .hero-card");
  ok(await page.locator(".lg-case").count() === 0 && !(await page.locator("#look-switch").isVisible()), "something of the ledge is left");
  ok(!errors.length, errors.join(" | "));
  await ctx.close();
});

await test("ledge: the foot button goes back to the old Now tab and it stays; edit mode uses the old cards", async () => {
  const { page, errors, ctx } = await open("index.html#/now", 390, { look: "ledge", saved: true });
  if (await page.evaluate(() => Ledge.EVERYONE)) return ctx.close();   // rolled back for everyone: there is no button
  await page.waitForSelector("#now .lg-case");
  await page.evaluate(() => setEditMode(true));
  ok(await page.locator("#now .hero-card").count() > 0 && await page.locator(".lg-case").count() === 0, "edit mode isn't on the old cards");
  await page.evaluate(() => setEditMode(false));
  ok(await page.locator(".lg-case").count() > 0, "the ledge didn't come back after editing");
  await page.click("#look-switch");
  ok(await page.locator("#now .hero-card").count() > 0, "the old cards didn't come back");
  await page.reload();
  await page.waitForSelector("#now .hero-card");
  ok(await page.locator(".lg-case").count() === 0, "the choice didn't stick");
  ok(!errors.length, errors.join(" | "));
  await ctx.close();
});

await test("ledge: with nothing in play and no art it still reads", async () => {
  const games = [{ id: 1, t: "Artless", p: "switch", s: "playing" }, { id: 2, t: "Queued", p: "ps5", s: "queue" }];
  const one = await open("index.html#/now", 390, { look: "ledge", routes: p => p.route("**/games.json*", r => r.fulfill({ json: games })) });
  await one.page.waitForSelector("#now .lg-blank svg");
  ok((await one.page.locator("#now .on .lg-kick").innerText()) === "No play logged yet on Switch", "wrong line for a game with no plays");
  const none = await open("index.html#/now", 390, { look: "ledge", routes: p => p.route("**/games.json*", r => r.fulfill({ json: [] })) });
  await none.page.waitForSelector("#now .empty-card");
  ok(!one.errors.length && !none.errors.length, [...one.errors, ...none.errors].join(" | "));
  await one.ctx.close(); await none.ctx.close();
});

// The second screen (companion.html) at the size of the AYN Thor's bottom screen, with the Worker
// answering as if he's in a game the tracker doesn't have. `SHOTS=dir` saves pictures of it.
const THOR = { width: 470, height: 340 };
const unlockedInit = () => { localStorage.setItem("fh_session", "t"); localStorage.setItem("fh_sites", '["games"]'); };
function companionWorker(state) {
  return async (page) => page.route(/workers\.dev/, route => {
    const req = route.request(), url = new URL(req.url()), body = req.postDataJSON?.() || {};
    const send = (json, status = 200) => route.fulfill({ status, json, headers: { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*" } });
    if (req.method() === "OPTIONS") return send({});
    if (state.down) return send({ error: "down" }, 502);
    if (url.pathname === "/auth/me") return send({ sites: ["games"] });
    if (/^\/(shelf|board)$/.test(url.pathname)) return send({ v: 1, updatedAt: null, copies: [], cards: [], skip: [] });
    if (url.pathname === "/companion") return send(state.doc);
    if (url.pathname === "/companion/live") {
      state.asked.push(url.search);
      const src = url.searchParams.get("src"), ref = Number(url.searchParams.get("ref"));
      return send({ now: { ra: state.ra, steam: null }, off: [], failed: [], ...(src ? { game: src === "ra" && ref === 2816 ? { src, ref, title: "R", n: [127 - state.left.length, 127], left: state.left, mins: 130 } : null } : {}) });
    }
    state.writes.push({ path: url.pathname, body });
    if (url.pathname === "/companion/note") {
      const g = state.doc.games[body.key] ||= { t: body.t, notes: [] }, old = g.notes.find(n => n.id === body.id);
      if (old) Object.assign(old, { x: body.x, done: body.done }); else g.notes.unshift({ id: "n0000000" + g.notes.length, x: body.x, at: new Date().toISOString() });
      return send(state.doc);
    }
    if (url.pathname === "/games/add") return send({ games: [...JSON.parse(readFileSync(join(ROOT, "games.json"), "utf8")), { ...body, id: 9999 }] });
    return send([]);
  });
}
const freshState = () => ({ asked: [], writes: [], down: false, doc: { v: 1, updatedAt: null, games: {} },
  ra: { ref: 2816, title: "Pokémon Mystery Dungeon: Red Rescue Team", console: "Game Boy Advance", at: new Date().toISOString(), where: "Rescue Team Base [Charmander] [Squirtle]" },
  left: [{ n: "Rare <b>One</b>", d: "Do a very hard thing", pct: 0.4 }, { n: "First Rescue", d: "Complete your first rescue job", pct: 71.2 },
    { n: "Gone for good", d: "Recruit it before the ending", pct: 22, miss: 1 }, { n: "Secret", d: "The story spoiler", pct: 40, h: 1 }] });
const liveNow = (page) => page.waitForFunction(() => document.querySelector("#ach-text").textContent === "4 left of 127");
const shot = (page, name) => process.env.SHOTS ? page.screenshot({ path: join(process.env.SHOTS, name + ".png") }) : null;

await test("second screen: follows the running game, easiest first, notes, unlocks and adding it", async () => {
  const state = freshState();
  const { page, errors, ctx } = await open("companion.html", 470, { init: unlockedInit, routes: companionWorker(state) });
  await page.setViewportSize(THOR);
  await liveNow(page);
  assert.match(await page.innerText("#game option:checked"), /^▶ Pokémon Mystery Dungeon/);
  assert.equal(await page.innerText("#ach-text"), "4 left of 127");
  assert.match(await page.innerText("#len-text"), /^2\.2h/);
  assert.deepEqual(await page.locator("#todo h3").allInnerTexts(), ["First Rescue", "Secret", "Gone for good", "Rare <b>One</b>"]);
  ok(!await page.locator("text=The story spoiler").isVisible(), "a hidden achievement was spoiled");
  ok(await page.evaluate(() => document.querySelector("#todo .a").getBoundingClientRect().bottom <= innerHeight), "the first achievement isn't on screen");
  await shot(page, "todo");
  await page.click("#todo summary"); state.left = state.left.filter(a => a.n !== "First Rescue");
  await page.evaluate(() => check());
  await page.waitForSelector("#win.on");
  assert.match(await page.innerText("#win"), /Achievement earned\s+First Rescue/); await shot(page, "win-plain");
  ok(await page.locator("text=The story spoiler").isVisible(), "a live check shut what he had open");
  await page.click('[data-only="1"]');
  assert.deepEqual(await page.locator("#todo h3").allInnerTexts(), ["Gone for good"]);
  await page.click("#t-notes");
  await page.fill("#note", "Stuck at Mt. Thunder, need a Water type");
  await page.click("#note-save");
  await page.waitForSelector("#note-list .n");
  assert.equal(await page.innerText("#t-notes"), "Notes (1)");
  assert.equal(state.writes[0].body.key, "ra:2816");
  await shot(page, "notes");
  await page.click('[data-note="done"]');
  await page.waitForSelector("#note-list .n.done");
  assert.equal(await page.innerText("#t-notes"), "Notes");
  await page.click("#t-todo"); await page.click("#add");
  await page.waitForSelector("#add", { state: "detached" }); await page.click("#t-notes");
  const added = state.writes.find(w => w.path === "/games/add").body;
  assert.deepEqual([added.t, added.p, added.s], ["Pokémon Mystery Dungeon: Red Rescue Team", "ayn", "playing"]);
  ok(await page.locator("#note-list .n").count() === 1, "the note got lost when the game was added");
  ok(await noSideScroll(page), "sideways scroll");
  assert.deepEqual(errors, []);
  await ctx.close();
});

// The panel is 1240x1080 pixels (3.92"). Android's scaling on it isn't published, so: every likely one,
// both ways round, full screen and with about 110 layout pixels of browser and system bars.
await test("second screen: fits the Thor's 1240x1080 bottom screen at any scaling, either way round", async () => {
  const games = [{ id: 7, t: "Pokémon Mystery Dungeon: Red Rescue Team", p: "ayn", s: "playing", h: "20h" }];
  for (const dsf of [2, 2.5, 2.625, 3]) for (const [w, h] of [[1240, 1080], [1080, 1240]]) for (const bars of [0, 110]) {
    const state = freshState(), width = Math.floor(w / dsf), height = Math.floor(h / dsf) - bars, at = `${w}x${h} at ${dsf}x, bars ${bars}`;
    const { page, errors, ctx } = await open("companion.html", width, { height, dsf, init: unlockedInit, routes: async (page) => {
      await companionWorker(state)(page); await page.route("**/games.json*", r => r.fulfill({ json: games })); } });
    await liveNow(page);
    ok(await noSideScroll(page), `sideways scroll at ${at}`);
    const fit = await page.evaluate(() => { const b = (s) => document.querySelector(s).getBoundingClientRect(); return { row: b("#todo .a").bottom, head: b(".head").bottom, h: innerHeight,
      small: [...document.querySelectorAll("button, select, .head a")].filter(x => x.offsetParent && x.offsetHeight < 34).map(x => x.textContent.trim()) }; });
    ok(fit.row <= fit.h, `the first achievement is cut off at ${at} (${Math.round(fit.row)} of ${fit.h})`);
    ok(fit.head <= fit.h * 0.5, `the header takes over half the screen at ${at}`);
    assert.deepEqual(fit.small, [], `tiny buttons at ${at}`);
    if (dsf === 2.625) await shot(page, `thor-${w}x${h}-${bars}`);
    await page.click("#t-notes"); await page.waitForSelector("#note-form:visible");
    ok(await page.evaluate(() => document.querySelector("#note-save").getBoundingClientRect().bottom <= innerHeight), `Save is off screen at ${at}`);
    assert.deepEqual(errors, []);
    await ctx.close();
  }
});

await test("second screen: a failed save keeps the note, a dead Worker keeps the list", async () => {
  const state = freshState();
  const { page, errors, ctx } = await open("companion.html", 390, { init: unlockedInit, routes: companionWorker(state) });
  await liveNow(page);
  state.down = true;
  await page.click("#t-notes"); await page.fill("#note", "Keep me"); await page.click("#note-save");
  await page.waitForSelector("#toast.bad");
  assert.equal(await page.inputValue("#note"), "Keep me");
  await page.click("#t-todo"); await page.evaluate(() => check());
  assert.match(await page.innerText("#status"), /^Last checked .*still trying/);
  ok(await page.locator("#todo .a").count() === 4, "the list went away");
  // The unsent note is there after a reload, belongs to its game, and holds the page still while typed.
  state.down = false;
  await page.reload(); await page.click("#t-notes"); await page.waitForFunction(() => document.querySelector("#note").value === "Keep me");
  await page.focus("#note");
  state.ra = { ...state.ra, ref: 5, title: "Another Game" };
  await page.evaluate(() => check());
  assert.equal(await page.evaluate(() => view.key), "ra:2816");
  ok(!/Another Game/.test(await page.innerText("#game option:checked")), "the menu names a game the note won't be saved to");
  await page.evaluate(() => document.activeElement.blur()); await page.evaluate(() => check());
  assert.deepEqual(await page.evaluate(() => [view.key, document.querySelector("#note").value]), ["ra:5", ""]);
  await page.evaluate(() => FamilyAuth.locked());
  ok(!await page.isVisible("#note-form") && await page.inputValue("#note") === "", "a locked page still holds a note");
  assert.deepEqual(errors, []);
  await ctx.close();
});

await test("second screen: locked it still works from the daily lists, and asks for nothing private", async () => {
  const state = freshState(), locked = JSON.parse(readFileSync(join(ROOT, "ach-locked.json"), "utf8")).games, id = Object.keys(locked)[0];
  for (const width of [320, 470, 1280]) {
    const { page, errors, ctx } = await open(`companion.html#id=${id}`, width, { routes: companionWorker(state) });
    await page.waitForSelector("#todo .a");
    ok(await page.isVisible("#unlock"), "no way to unlock");
    assert.match(await page.innerText("#status"), /^List from [A-Z][a-z]{2} \d/);
    ok(await noSideScroll(page), `sideways scroll at ${width}`);
    if (width !== 320) await shot(page, `locked-${width}`);
    await page.click("#t-notes");
    ok(!await page.isVisible("#note-form"), "a locked device offers notes");
    assert.deepEqual(errors, []);
    await ctx.close();
  }
  assert.deepEqual(state.asked, []);
});

// The Live tab with a pretend bridge app: the same made-up memory as live-games.test.mjs, served the
// way bridge/ does. Mario RPG is the first game with one.
const smrpg = (() => {
  const src = readFileSync(join(ROOT, "scripts/live-games.test.mjs"), "utf8"), at = src.indexOf("export function memory");
  return new Function(src.slice(at, src.indexOf("const look =")).replace(/export /g, "") + "return { memory, answer };")();
})();
// Yoshi's Island the same way, with the module's own list of rooms.
const smb3 = (() => {
  const ctx = vm.createContext({}); for (const f of ["live-games.js", "smb3.js"]) vm.runInContext(readFileSync(join(ROOT, f), "utf8"), ctx);
  const src = readFileSync(join(ROOT, "scripts/smb3.test.mjs"), "utf8");
  return new Function("S", src.slice(src.indexOf("const MAPTILE ="), src.indexOf("const answer =")).replace(/export /g, "") + "return { memory: smb3Memory };")(ctx.GTSmb3);
})();
const yoshi = (() => {
  const ctx = vm.createContext({}); for (const f of ["live-games.js", "yoshi.js"]) vm.runInContext(readFileSync(join(ROOT, f), "utf8"), ctx);
  const src = readFileSync(join(ROOT, "scripts/yoshi.test.mjs"), "utf8"), plain = (x) => JSON.parse(JSON.stringify(x));
  return new Function("Y", "plain", src.slice(src.indexOf("const KEY ="), src.indexOf("const answer =")).replace(/export /g, "") + "return { memory: yoshiMemory, itemsOf };")(ctx.GTYoshi, plain);
})();
function fakeBridge(b) {
  return (page) => page.route("http://127.0.0.1:55380/**", route => {
    const url = new URL(route.request().url()); b.asked.push(url.pathname + url.search);
    if (b.down) return route.abort();
    const send = (json) => route.fulfill({ json, headers: { "Access-Control-Allow-Origin": "*" } });
    if (url.pathname === "/v1/status") return send({ v: 1, ra: b.ra });
    const ranges = url.searchParams.get("r").split(",").map(x => x.split(":")).map(([a, n]) => [parseInt(a, 16), Number(n)]);
    return send({ v: 1, mem: b.dark ? Object.fromEntries(ranges.map(([a]) => [a.toString(16), null])) : smrpg.answer((b.memory || smrpg.memory)(b.game), ranges.filter(([a]) => !(b.hide && b.hide(a)))) });
  });
}
const RPG = { state: "PLAYING", system: "super_nes", game: "Super Mario RPG (USA)", crc: "1b8a0625" };
const rpgLeft = [{ n: "Hidden Treasure Hunter", d: "Take the contents of every Surprise Box", pct: 4, miss: 1, b: "11111" }, { n: "Frog Coin Collector", d: "Acquire 100 Frog Coins", pct: 6, b: "22222" }, { n: "Where's My Super Suit", d: "Perform 100 consecutive Super Jumps", pct: 3 }, { n: "Goomba Thumper", d: "Score 35", pct: 9, soft: 1 }];
// games.json is the real one, and with no game running the page shows the last one he played: here that's always Mario RPG.
const rpgLast = (page) => page.route("**/games.json*", r => r.fulfill({ json: JSON.parse(readFileSync(join(ROOT, "games.json"), "utf8")).map(g => g.id === 56 ? { ...g, s: "playing", lastPlayed: "2099-01-01" } : g) }));
const rpgPage = async (page, state, b) => { await rpgLast(page); await companionWorker(state)(page); await fakeBridge(b)(page); await rpgArt(page);
  await page.route(/workers\.dev\/companion\/live/, route => { const ref = new URL(route.request().url()).searchParams.get("ref");
    return route.request().method() === "OPTIONS" ? route.fallback() : route.fulfill({ headers: { "Access-Control-Allow-Origin": "*" }, json: { now: { ra: null, steam: null }, off: [], failed: [], game: ref === "471" ? { src: "ra", ref: 471, title: "x", n: [95, 99], left: rpgLeft, mins: 60, box: "/Images/12345.png" } : null } }); }); };
// Pretend badges and box art, so no test needs the network or shows real game art. "22222" is one that won't load.
const rpgArt = (page) => page.route("https://media.retroachievements.org/**", r => /22222/.test(r.request().url()) ? r.fulfill({ status: 404, body: "" })
  : r.fulfill({ contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="224"><rect width="320" height="224" fill="#fff"/><circle cx="160" cy="112" r="90" fill="#c33"/></svg>' }));
const connected = () => { localStorage.setItem("fh_session", "t"); localStorage.setItem("fh_sites", '["games"]'); if (!localStorage.getItem("gt_companion")) localStorage.setItem("gt_companion", '{"bridge":true,"tab":"todo"}'); };

await test("live tab: Mario RPG opens by itself, follows a battle, and counts hardcore", async () => {
  const state = freshState(), b = { asked: [], ra: RPG, game: { exps: { 0: 4195 } } };
  const { page, errors, ctx } = await open("companion.html", 470, { init: connected, routes: (page) => rpgPage(page, state, b) });
  await page.setViewportSize({ width: 413, height: 472 });
  await page.waitForSelector("#live .lv-goals");
  assert.match(await page.innerText("#game option:checked"), /^▶ Super Mario RPG$/);
  ok(!await page.isVisible("#add"), "offers to add a game the tracker already has");
  assert.match(await page.innerText(".lv-goals"), /Hidden boxes ›\s*31\/39/);
  assert.match(await page.innerText(".lv-party"), /Mario\s*Lv 20\s*150\/180/, "the words for experience have no room at this width");
  await page.setViewportSize({ width: 538, height: 468 }); assert.match(await page.innerText(".lv-party"), /Mario\s*Lv 20\s*245 XP to go\s*150\/180/);
  assert.equal(await page.evaluate(() => { const b = document.querySelector(".lv-party .bar.xp"); return Math.round(b.firstChild.getBoundingClientRect().width / b.getBoundingClientRect().width * 100); }), 50, "the line is half way from 3950 to 4440");
  await page.setViewportSize({ width: 413, height: 472 });
  assert.match(await page.innerText("#live"), /Goomba Thumping: prize target 24, 35 earns the achievement/);
  await page.waitForFunction(() => document.querySelector("#ach-text").textContent === "4 left of 99");
  ok(!/Max FP/.test(await page.innerText(".lv-goals")), "shows a goal he already has");
  ok(await noSideScroll(page), "sideways scroll"); await shot(page, "live-field");
  b.game = { battle: 1, slotHp: 30, foes: [[255, 4000, 4096]], jumps: 0 };
  await page.waitForSelector('[data-live="foes"]');
  ok(!/Culex|weak to/.test(await page.innerText("#live")), "enemies given away without asking");
  // A miss: the count stays, with what the coach saw, and the coach is asked only then.
  let coached = 0; await page.route("http://127.0.0.1:55381/**", r => { coached++; return r.fulfill({ headers: { "Access-Control-Allow-Origin": "*" }, json: { n: 9, v: "early", f: 2, off: 40, lean: 14, age: 300 } }); });
  for (const j of [2, 4, 6, 8]) { b.game = { ...b.game, jumps: j }; await page.waitForTimeout(700); }
  await page.waitForFunction(() => { const b = document.querySelector(".lv-chain > b"); return b && b.textContent === "8"; }); ok(await noSideScroll(page), "sideways scroll in a chain"); await shot(page, "live-chain");
  ok(coached === 0, "asked the coach during a chain"); b.game = { ...b.game, jumps: 255 }; await page.waitForSelector(".lv-chain strong"); assert.match(await page.innerText(".lv-chain"), /^9\s*Too early\s*by 2 frames/); ok(coached === 1, `the coach was asked ${coached} times`); ok(await noSideScroll(page), "sideways scroll after a miss"); await shot(page, "live-miss");
  assert.match(await page.innerText(".lv-jumps"), /^9\s*Super Jumps.*Too early by 2 frames/);
  // A fight that starts while he's reading further down opens at the party, and lets him scroll after that.
  b.game = {}; await page.waitForSelector(".lv-stats"); await page.setViewportSize({ width: 413, height: 300 }); await page.evaluate(() => scrollTo(0, 9999)); ok(await page.evaluate(() => scrollY > 100), "nothing to scroll");
  b.game = { battle: 1, slotHp: 30, foes: [[255, 4000, 4096, 0, 0x90, 0x60], [6, 9, 16, 0, 0xF0], [6, 0, 16, 0xC0, 0x40]], jumps: 0 };
  await page.waitForSelector('[data-live="foes"]'); assert.equal(await page.evaluate(() => scrollY), 0, "the fight opened below the party");
  ok(await page.locator(".lv-party .lv-xp").count() === 0 && await page.isVisible(".lv-party .bar.xp"), "a fight shows the experience line without the words");
  await page.evaluate(() => scrollTo(0, 60)); const low = await page.evaluate(() => scrollY); b.game = { ...b.game, slotHp: 29 }; await page.waitForFunction(() => /29\/180/.test(document.querySelector("#live").innerText)); assert.equal(await page.evaluate(() => scrollY), low, "pulled back up in the middle of a fight");
  await page.click('[data-live="foes"]'); await page.waitForSelector(".foe >> text=Culex");
  assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll(".lv-weak")].map(x => x.textContent.trim())), ["weak to Ice Jump · blocks Thunder, Fire", "weak to Ice Thunder Fire Jump"], "weaknesses and blocks");
  for (const width of [360, 413, 538]) { await page.setViewportSize({ width, height: 472 }); ok(await noSideScroll(page), `sideways scroll with weaknesses at ${width}`); }
  assert.match(await page.innerText(".lv-party"), /Geno\s*Attack on Culex/, "no strongest move at the Thor's size");
  await page.setViewportSize({ width: 413, height: 472 }); ok(!/ on Culex/.test(await page.innerText(".lv-party")) && /Geno\s*Lv \d+/.test(await page.innerText(".lv-party")), "a narrow screen keeps the level, not the move"); await page.setViewportSize({ width: 538, height: 472 });
  await page.evaluate(() => { document.querySelector(".lv-hit").textContent = "Super Flame on Someone With A Very Long Name Indeed"; });   // it shortens, and the FP dial stays on the screen
  ok(await page.evaluate(() => { const d = document.querySelector(".lv-fp").getBoundingClientRect(); return d.width > 0 && d.right <= innerWidth; }), "a long name pushes the FP dial off the screen");
  await page.setViewportSize({ width: 413, height: 472 }); await shot(page, "live-battle");
  b.game = {}; await page.waitForSelector('[data-live="boxes"]');
  await page.click('[data-live="boxes"]'); await page.check('[data-box="1"]'); await page.check('[data-box="39"]');
  await page.waitForFunction(() => /ticked 2/.test(document.querySelector("#live").innerText));
  await page.evaluate(() => scrollTo(0, 300)); const spot = await page.evaluate(() => scrollY); ok(spot > 100, "the box list is too short to scroll");
  b.game = { battle: 1, slotHp: 30, foes: [[6, 5, 16]] }; await page.waitForFunction(() => fighting); assert.equal(await page.evaluate(() => scrollY), spot, "a fight lost his place in the box list");
  b.game = {}; await page.waitForFunction(() => !fighting); await page.evaluate(() => scrollTo(0, 0)); await shot(page, "live-boxes");
  await page.reload(); await page.click('[data-live="boxes"]');
  assert.equal(await page.locator("[data-box]:checked").count(), 2, "ticks were lost");
  await page.click("#t-todo");
  assert.match(await page.innerText('#list [data-n="Hidden Treasure Hunter"]'), /31 of 39 right now/);
  assert.match(await page.innerText('#list [data-n="Goomba Thumper"]'), /Only in softcore/);
  await page.waitForFunction(() => document.querySelectorAll("#list .bdg").length === 1);   // the one that won't load is gone, its row isn't
  ok(await page.evaluate(() => /12345/.test(getComputedStyle(document.querySelector(".head"), "::before").backgroundImage)), "no box art behind the header");
  assert.match(await page.innerText('#list [data-n="Frog Coin Collector"]'), /^Frog Coin Collector/);
  await shot(page, "live-todo");
  await page.click("[data-hc]");
  assert.deepEqual([await page.innerText("#ach-text"), await page.locator("#list .a").count()], ["3 left of 99", 3]);
  ok(!await page.locator("#toast.on, #win.on").count(), "changing the count read as an unlock");
  await page.waitForTimeout(1500);
  assert.equal(await page.getAttribute("#t-todo", "aria-selected"), "true", "the page took him off the tab he picked");
  ok(b.asked.every(q => /^\/v1\/(status$|read\?r=)/.test(q)), "asked the bridge for something else");
  assert.deepEqual(errors, []);
  await ctx.close();
});

// The Level 3 route with a made-up file: the real one is private.
await test("live tab: Mario RPG's Level 3 route comes from a picked file, follows the game, and helps in a boss fight", async () => {
  const seq = [1, 2, 3, 4, 5, 6, 7], file = { v: 1, ref: 471, route: { steps: seq.map(n => ({ n, t: `Made-up step ${n}`, who: "Mario, Mallow", save: "Slot 1", lucky: n === 3 ? "Jewel 1" : "", do: [`Do a thing for ${n} that takes a whole line and then some more words`], fight: [`Hit it for ${n} until it falls over, then stand still`, "Guard"] })), rules: ["A rule"] } };
  const two = { flags: [[0x7052, 6], [0x704D, 3]], levels: [2, 9, 8, 6, 3], exps: { 0: 24, 4: 48 }, party: [0, 4] }, state = freshState(), b = { asked: [], ra: RPG, game: two };
  const { page, errors, ctx } = await open("companion.html", 470, { init: connected, routes: (page) => rpgPage(page, state, b) });
  await page.setViewportSize({ width: 538, height: 468 }); await page.waitForSelector("#live .lv-goals"); assert.equal(await page.locator('[data-live="routefile"], .lv-step').count(), 0, "the route shows without the Level 3 line");
  await page.click('[data-live="l3"]'); await page.waitForSelector('[data-live="routefile"]');
  const give = (x) => page.setInputFiles("#route-file", { name: "a.json", mimeType: "application/json", buffer: Buffer.from(typeof x === "string" ? x : JSON.stringify(x)) });
  for (const no of ["not json", { ...file, ref: 558 }]) { await give(no); await page.waitForFunction(() => /isn’t a route/.test(document.querySelector("#toast").textContent)); assert.equal(await page.locator(".lv-step").count(), 0); await page.evaluate(() => { document.querySelector("#toast").textContent = ""; }); }
  await give(file); await page.waitForSelector(".lv-step"); assert.match(await page.innerText(".lv-step"), /^3\s*Made-up step 3 ›\s*Jewel 1\s*Save: Slot 1$/); assert.equal(await page.locator('[data-live="routefile"]').count(), 0);
  const fits = async (what) => { for (const [width, height] of [[538, 468], [413, 360], [360, 560]]) { await page.setViewportSize({ width, height }); ok(await noSideScroll(page), `${what}: sideways scroll at ${width}`); } await page.setViewportSize({ width: 538, height: 468 }); };
  await fits("map"); await shot(page, "live-route-map"); await page.click(".lv-step"); await page.waitForSelector(".lv-step-t"); assert.match(await page.innerText("#live"), /You’re here\. 2 of 7 done[^]*Do a thing for 3/); await fits("step"); await shot(page, "live-route-step");
  await page.click('.lv-turn [data-n="4"]'); assert.match(await page.innerText(".lv-step-t"), /^4 /); await page.click(".lv-had summary"); await page.click('.lv-had [data-n="6"]'); assert.match(await page.innerText(".lv-step-t"), /^6 /);
  await page.click('[data-live="routetick"]'); await page.waitForSelector('[data-live="routetick"][aria-pressed="true"]');
  // A boss fight closes the step he was reading and puts its lines under the party.
  b.game = { ...two, battle: 1, slotHp: 30, foes: [[224, 480, 480]] }; await page.waitForSelector(".lv-plan"); assert.match(await page.innerText(".lv-plan"), /^3\s*Made-up step 3\s*Jewel 1\s*Hit it for 3/); assert.equal(await page.locator(".lv-step-t").count(), 0);
  const low = await page.evaluate(() => Math.round(document.querySelector(".lv-plan").getBoundingClientRect().bottom)); ok(low <= 468, `the fight's lines end at ${low}`); await fits("fight"); await shot(page, "live-route-fight");
  b.game = { ...two, flags: [...two.flags, [0x7082, 0], [0x7055, 2], [0x7083, 6]] }; await page.waitForFunction(() => /^7/.test((document.querySelector(".lv-step") || {}).innerText || ""));
  await page.reload(); await page.waitForSelector(".lv-step"); assert.match(await page.innerText(".lv-step"), /^7/, "the route or his tick was lost");
  b.game = two; await page.waitForFunction(() => /^3/.test(document.querySelector(".lv-step").innerText));
  // With the game closed the route is still there to read, and the button still says what it does.
  const line = await page.innerText(".lv-l3"), close = () => page.evaluate(() => { rtAsked = 0; rt.seen = 0; return bridgeTick(); });
  b.game = { ...two, boxes: 2, chests: [1, 10] }; await page.waitForFunction(() => rt.state.opened && !rt.state.off); await page.evaluate(() => remember(true));
  b.ra = { state: "CONTENTLESS", system: "", game: "", crc: "" }; await close(); await page.waitForSelector(".lv-off");
  assert.equal(await page.innerText(".lv-l3"), line); assert.match(await page.innerText(".lv-step"), /^3\s*Made-up step 3/); assert.equal(await page.getAttribute('[data-live="l3"]', "aria-pressed"), "true"); await fits("left off"); await shot(page, "live-route-left-off");
  await page.click(".lv-step"); await page.waitForSelector(".lv-off + .lv-old .lv-step-t"); assert.match(await page.innerText(".lv-step-t"), /^3 /);
  // An open step or box list stays behind when he goes to another game.
  const go = (v) => page.evaluate(v => { const o = document.querySelector("#game"); o.value = v; o.dispatchEvent(new Event("change", { bubbles: true })); }, v), here = await page.evaluate(() => view.key), other = await page.evaluate(() => [...document.querySelectorAll("#game option")].map(o => o.value).find(v => v && v !== view.key));
  for (const [what, tap] of [[".lv-step-t", ""], [".lv-box", '[data-live="boxes"]']]) { if (tap) { await page.click(tap); await page.waitForSelector(what); } await go(other); await page.waitForFunction(v => view.key === v, other); await go(here); await page.waitForSelector(".lv-off"); await page.waitForSelector(".lv-step"); assert.equal(await page.locator(what).count(), 0, `${what} came along to another game and back`); }
  await page.click('[data-live="l3"]'); await page.waitForSelector('[data-live="l3"][aria-pressed="false"]'); assert.equal(await page.locator(".lv-l3, .lv-step").count(), 0, "one tap didn't turn it off"); assert.deepEqual(errors, []);
  await ctx.close();
});

// The pictures of the spots are private: a dot stands in for them.
await test("live tab: Mario RPG's last Flowers and Frog Coins open from their goals, tick themselves, and take pictures from a private file", async () => {
  const dot = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", rose = [[0x22D62, [0x80]]];
  const save = { boxes: 2, chests: [1, 10], fpMax: 82, frog: 74, bag: [116, 96], raw: rose }, state = freshState(), b = { asked: [], ra: RPG, game: save };
  const { page, errors, ctx } = await open("companion.html", 538, { height: 468, init: connected, routes: (page) => rpgPage(page, state, b) });
  const stops = () => page.locator(".lv-stop").count(), note = (re) => page.waitForFunction(re => new RegExp(re).test(document.querySelector("#live").innerText), re);
  const fits = async (what) => { for (const [width, height] of [[538, 468], [413, 360], [360, 560]]) { await page.setViewportSize({ width, height }); ok(await noSideScroll(page), `${what}: sideways scroll at ${width}`); assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll(".lv-stop summary")].filter(x => x.scrollWidth > x.clientWidth + 1 || x.offsetHeight > 64).map(x => x.innerText)), [], `${what}: a stop doesn't fit at ${width}`); } await page.setViewportSize({ width: 538, height: 468 }); };
  await page.waitForSelector("#live .lv-goals"); await page.evaluate(() => document.fonts.ready); assert.match((await page.locator('.lv-goals [data-live="hunt"]').allInnerTexts()).join(), /›\s*(82|74)\//); await shot(page, "hunt-goals");
  await page.click('.lv-goals [data-live="hunt"]'); await page.waitForSelector(".lv-stop"); assert.equal(await stops(), 14); assert.match(await page.innerText(".lv-use"), /^Use the Flower Jar in your bag/); assert.equal(await page.locator(".lv-art").count(), 0); await fits("list"); await shot(page, "hunt-list");
  // Found one: its stop goes to Done, and the one he's reading stays open.
  await page.click(".lv-stop.s1 summary"); await page.waitForSelector(".lv-stop.s1[open] li"); await fits("open stop");
  b.game = { ...save, chests: [1, 10, 13], fpMax: 83 }; await note("Done \\(1\\)"); assert.equal(await stops(), 13); assert.equal(await page.locator(".lv-stop[open]").count(), 1); assert.equal(await page.getAttribute(".lv-stop[open]", "class"), "lv-stop s1");
  // His pictures: refused when they're not for this game, kept through a reload, and never asked of a server.
  const give = (x) => page.setInputFiles("#spots-file", { name: "a.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(x)) }), toast = (re) => page.waitForFunction(re => new RegExp(re).test(document.querySelector("#toast").textContent), re);
  for (const art of [{ f0: [1, 1, dot] }, { "volcano-ledge": [1, 1, "https://example.com/a.png"] }, { "volcano-ledge": [1, 1, "data:image/svg+xml;base64,AAAA"] }, { "volcano-ledge": [2, 1, dot] }]) { await give({ v: 1, ref: 471, art }); await toast("no pictures"); assert.equal(await page.locator(".lv-stop img").count(), 0); await page.evaluate(() => { document.querySelector("#toast").textContent = ""; }); }
  await give({ v: 1, ref: 471, art: { "volcano-ledge": [1, 1, dot], kero: [1, 1, dot] } }); await toast("pictures are in"); await page.waitForFunction(() => { const i = document.querySelector(".lv-stop.s1[open] img"); return i && i.complete && i.naturalWidth === 1; }); await fits("picture");
  await give({ v: 1, ref: 471, art: { kero: [1, 1, dot], "volcano-ledge": [9, 9, "no"] } }); await toast("no pictures");
  await page.reload(); await page.waitForSelector("#live .lv-goals"); await page.click('.lv-goals [data-live="hunt"]'); await page.click(".lv-stop.s1 summary"); assert.equal(await page.getAttribute(".lv-stop.s1 img", "src"), dot, "half a file pushed out a whole one");
  // The game closed: the list is still there to read. Back leads to the map.
  await page.evaluate(() => remember(true)); b.ra = { state: "CONTENTLESS", system: "", game: "", crc: "" }; await page.evaluate(() => { rtAsked = 0; rt.seen = 0; return bridgeTick(); }); await page.waitForSelector(".lv-off + .lv-old .lv-stop"); assert.equal(await stops(), 13); assert.equal(await page.getAttribute(".lv-stop.s1 img", "src"), dot);
  await page.click('.lv-head [data-live="hunt"]'); await page.waitForSelector("#live .lv-goals"); assert.equal(await stops(), 0);
  assert.deepEqual(errors, []); await ctx.close();
});

await test("live tab: Yoshi's Island in its own look, with what the room still has, at the Thor's sizes", async () => {
  const items = yoshi.itemsOf(0), coin = items.find(p => p.k === "r"), at = [coin.x - 6, coin.y];
  const state = freshState(), b = { asked: [], memory: yoshi.memory, game: { at, red: 0 }, ra: { state: "PLAYING", system: "super_nes", game: "Super Mario World 2 - Yoshi's Island (USA) (Rev 1)", crc: "cf98ddaa" } };
  const { page, errors, ctx } = await open("companion.html", 470, { init: connected, routes: (page) => rpgPage(page, state, b) });
  await page.setViewportSize({ width: 538, height: 468 });
  await page.waitForSelector("#live .yi-map .ground"); assert.equal(await page.getAttribute("html", "data-look"), "yoshi");
  const count = async () => (await page.innerText(".yi-where")).replace(/\s+/g, " "), reds = items.filter(p => p.red).length, flowers = items.length - reds;
  assert.match(await count(), new RegExp(`^Here ${reds} ${flowers} Elsewhere ${20 - reds}`));
  for (const [width, height] of [[538, 468], [538, 412], [413, 360], [360, 560]]) {
    await page.setViewportSize({ width, height }); ok(await noSideScroll(page), `sideways scroll at ${width}`);
    const low = await page.evaluate(() => Math.round(document.querySelector(".yi-map").getBoundingClientRect().bottom)); ok(low <= height, `the map ends at ${low}, the screen at ${height}`);
    ok(await page.evaluate(() => [...document.querySelectorAll(".yi-pts>span")].every(x => x.scrollWidth <= x.clientWidth + 1 && x.offsetHeight < 45)), `a counter spills over at ${width}`);
  }
  await page.setViewportSize({ width: 538, height: 468 }); await shot(page, "live-yoshi");
  b.game = { at, red: 1, marks: [[0, coin.x, coin.y]] }; await page.waitForFunction(n => new RegExp(`Here\\s*${n}\\b`).test(document.querySelector(".yi-where").innerText), reds - 1);
  assert.match(await page.innerText(".yi-pts .red"), /1\s*\/20/);
  b.game = { mode: 0x22, scores: { 0: 100, 1: 88 } }; await page.waitForSelector(".yi-isle"); assert.match(await page.innerText("#live"), /1-2, Watch Out Below!: 12 to go/); await shot(page, "live-yoshi-island");
  // A pack: one made up here. Every tile is picture 1 in light grey, the air is dark grey. One piece short is turned down, and a pack
  // that points at pictures that aren't there leaves the ground out but never stops the page.
  b.game = { at, red: 0 }; await page.waitForSelector("#live .yi-map .ground");
  const has = (which, v) => page.evaluate(([w, v]) => { const c = document.querySelector(`canvas.yi-${w}`); if (!c || !c.width) return 0; const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] === v && d[i + 1] === v && d[i + 2] === v) n++; return n / d.length * 400; }, [which, v]);
  const waitFor = async (what, f) => { for (let k = 0; k < 40; k++) { if (await f()) return; await page.waitForTimeout(150); } ok(false, what); };
  const made = (high) => page.evaluate((high) => { const png = (w, h, v) => { const c = Object.assign(document.createElement("canvas"), { width: w, height: h }), x = c.getContext("2d"), d = x.createImageData(w, h); for (let i = 0; i < w * h; i++) { d.data.fill(v(i), i * 4, i * 4 + 3); d.data[i * 4 + 3] = 255; } x.putImageData(d, 0, 0); return [w, h, c.toDataURL("image/png")]; };
    return { v: 1, ref: 558, art: { pix1: png(512, 512, () => 32), pix2: png(512, 512, () => 32), set: png(512, 512, i => i >> 10 & 1 ? high : 1), def: png(512, 128, () => 0), room: png(256, 3, () => 0), pal: png(128, 256, () => 200), sky: png(28, 256, () => 90), ic: png(480, 96, () => 10) } }; }, high);
  const give = (p) => page.setInputFiles("#art-file", { name: "a.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(p)) }), pack = await made(0), { sky, ...short } = pack.art;
  assert.match(await page.innerText("#live"), /Add the game’s own pictures/); await give({ ...pack, art: short }); await page.waitForTimeout(400); assert.equal(await page.getAttribute("html", "data-art"), null); ok(await page.locator("#live .yi-map .ground").count(), "our own drawing went away");
  await give(pack); await waitFor("the pack's ground and air aren't on the map", async () => await has("near", 200) > .3 && await has("near", 90) > 50 && await has("all", 200) > .01 && await has("all", 90) > 5); ok(await noSideScroll(page), "sideways scroll with a pack"); assert.match(await count(), new RegExp(`^Here ${reds} ${flowers} `));
  await page.reload(); await waitFor("the pack is gone after a reload", async () => await has("near", 200) > .3);
  await give(await made(255)); await waitFor("no map from a pack with holes in it", async () => await has("near", 90) > 50 && await has("near", 200) < .1);
  await page.evaluate(() => { localStorage.removeItem("gt_look_art"); }); await page.reload(); await page.waitForSelector("#live .yi-map .ground");
  ok(b.asked.every(q => /^\/v1\/(status$|read\?r=)/.test(q)), "asked the bridge for something else"); assert.deepEqual(errors, []);
  await ctx.close();
});

await test("live tab: Super Mario Bros. 3 in its own look, level, shaft, world map and cards, at the Thor's sizes", async () => {
  const coin = [20, 20, 0x40], tiles = [coin, [21, 20, 0x40], [24, 18, 0x6E], [30, 19, 0x69], [90, 20, 0xAD]], level = { ts: 4, spot: [10, 2], him: [18, 23], need: 44, got: 3, tiles };
  const state = freshState(), b = { asked: [], memory: smb3.memory, game: level, ra: { state: "PLAYING", system: "nes", game: "Super Mario Bros. 3 (USA) (Rev 1)", crc: "0b742b33" } };
  const { page, errors, ctx } = await open("companion.html", 470, { init: connected, routes: (page) => rpgPage(page, state, b) });
  await page.setViewportSize({ width: 538, height: 468 });
  await page.waitForSelector('#live [data-s3="near"]'); assert.equal(await page.getAttribute("html", "data-look"), "smb3");
  const says = async (re) => { await page.waitForFunction(([r]) => new RegExp(r, "i").test(document.querySelector("#live").innerText.replace(/\s+/g, " ")), [re.source]); };
  const sizes = async (what, sel) => { for (const [width, height] of [[538, 468], [538, 412], [413, 360], [360, 560]]) {
    await page.setViewportSize({ width, height }); await page.waitForTimeout(900); ok(await noSideScroll(page), `${what}: sideways scroll at ${width}`);
    const low = await page.evaluate(s => Math.round(document.querySelector(s).getBoundingClientRect().bottom), sel); ok(low <= height, `${what}: the strip under the stage ends at ${low}, the screen at ${height}`); } await page.setViewportSize({ width: 538, height: 468 }); };
  // How much of a canvas has a colour, in percent.
  const has = (which, rgb) => page.evaluate(([w, [r, g, b]]) => { const c = document.querySelector(`[data-s3="${w}"]`), d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] === r && d[i + 1] === g && d[i + 2] === b) n++; return n / d.length * 400; }, [which, rgb]);
  const SKY = [0x4C, 0xA0, 0xFF], PINK = [0xFF, 0x2F, 0x92], waitFor = async (what, f) => { for (let k = 0; k < 40; k++) { if (await f()) return; await page.waitForTimeout(150); } ok(false, what); };
  await says(/1-4 2 1 \? 1 .*A 1-Up inside a brick/); await waitFor("no sky, no hidden 1-Up on the stage", async () => await has("near", SKY) > 40 && await has("near", PINK) > .05 && await has("all", SKY) > 1); await sizes("level", ".s3-stage");
  await page.waitForTimeout(300); const tipLow = await page.evaluate(() => Math.ceil(document.querySelector("#live .s3-tip, #live .s3-row").getBoundingClientRect().bottom)); ok(tipLow <= 468, `level: the first tip ends at ${tipLow}, the screen at 468`); await shot(page, "live-smb3");
  b.game = { ...level, got: 4, tiles: tiles.slice(1) }; await says(/1-4 1 1 \? 1/);
  // A pack: one made up here, every picture in it full of colour 2, every tile of picture 0. Another game's is turned down.
  const pack = await page.evaluate(() => { const png = (w, h, v) => { const c = Object.assign(document.createElement("canvas"), { width: w, height: h }), x = c.getContext("2d"), d = x.createImageData(w, h); for (let i = 0; i < w * h; i++) { d.data.fill(v(i), i * 4, i * 4 + 3); d.data[i * 4 + 3] = 255; } x.putImageData(d, 0, 0); return [w, h, c.toDataURL("image/png")]; };
    return { v: 1, ref: 1995, art: { chr: png(256, 512, i => i & 8 ? 255 : 0), lay: png(256, 76, () => 0), ic: png(496, 16, () => 90), f0: png(4, 4, () => 0) } }; });
  const give = (p) => page.setInputFiles("#art-file", { name: "a.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(p)) });
  assert.match(await page.innerText("#live"), /Add the game’s own pictures/); for (const no of [{ ...pack, ref: 471 }, { ...pack, art: { chr: pack.art.chr, ic: pack.art.ic } }, { ...pack, art: { ...pack.art, lay: pack.art.ic } }]) { await give(no); await page.waitForTimeout(400); assert.equal(await page.getAttribute("html", "data-art"), null); }
  await give(pack); await page.waitForFunction(() => document.documentElement.dataset.art === "chr lay ic"); await waitFor("the pack's tiles aren't on the stage", async () => await has("near", SKY) < 1 && await has("near", [255, 255, 255]) > 40);
  await page.reload(); await waitFor("the pack is gone after a reload", async () => await page.locator('[data-s3="near"]').count() && await has("near", [255, 255, 255]) > 40); await says(/1-4 1 1 \? 1/); await sizes("level with a pack", ".s3-stage");
  await page.evaluate(() => { localStorage.removeItem("gt_look_art"); }); await page.reload(); await waitFor("our own drawings are back", async () => await page.locator('[data-s3="near"]').count() && await has("near", SKY) > 40);
  b.game = { ts: 1, world: 6, spot: [2, 3], up: true, him: [2, 113], tiles: [[4, 100, 0x40], [5, 60, 0x6E]] }; await says(/7-1 1 1/); ok(!await page.isVisible('[data-s3="all"]'), "a shaft has no strip under it"); await waitFor("no shaft", async () => await has("near", SKY) > 30); await sizes("shaft", ".s3-stage"); await waitFor("he isn't in the shaft", async () => await has("near", [0xFF, 0x3B, 0x30]) > .01); await shot(page, "live-smb3-shaft");
  b.game = { world: 2, at: [2, 6], done: ["4,6"], objs: [[3, 14, 2, 11]], bag: [12, 3] }; await says(/World 3 .*Levels 1\/11/); await waitFor("the map says nothing of what's off its edge", async () => await has("world", [0xFF, 0xCF, 0x4A]) > .1); await sizes("world", ".s3-stage"); await shot(page, "live-smb3-world");
  await page.click("#t-todo"); ok(await page.evaluate(() => document.querySelector("main").getBoundingClientRect().top + parseFloat(getComputedStyle(document.querySelector("main")).paddingTop) >= document.querySelector(".head").getBoundingClientRect().bottom + 12), "the hem hangs over the list"); await shot(page, "live-smb3-list"); await page.click("#t-live");
  b.game = { ts: 17, world: 2, spot: [6, 4], cards: [129, 5, 0, 2, 3, 1, 3, 1, 4, 0, 5, 2, 0, 4, 2, 0, 1, 2] }; await page.waitForSelector(".s3-cards"); ok(!await page.isVisible(".s3-cards li"), "the cards show before he asks");
  await page.click(".s3-cards summary"); await page.waitForTimeout(1500); ok(await page.isVisible(".s3-cards li"), "the cards folded away again by themselves"); await shot(page, "live-smb3-cards");
  // Straight into another game, with nothing but its first bytes in: nothing of this one is left to trip over.
  const nes = b.ra, coins = yoshi.itemsOf(0); b.memory = (o) => yoshi.memory(o).fill(0, 0x2000); b.game = { at: [coins[0].x - 6, coins[0].y], red: 0 }; b.ra = { state: "PLAYING", system: "super_nes", game: "Super Mario World 2 - Yoshi's Island (USA) (Rev 1)", crc: "cf98ddaa" };
  await page.waitForFunction(() => document.documentElement.dataset.look === "yoshi", null, { timeout: 9000 }); await page.waitForTimeout(700); b.memory = smb3.memory; b.game = level; b.ra = nes; await page.waitForSelector('#live [data-s3="near"]', { timeout: 9000 });
  ok(b.asked.every(q => /^\/v1\/(status$|read\?r=)/.test(q)), "asked the bridge for something else"); assert.deepEqual(errors, []);
  await ctx.close();
});

await test("live tab: a game's icon or a pick stays until another game starts, and Super Mario Bros. 3 says what it needs", async () => {
  const nes = { state: "PLAYING", system: "nes", game: "Super Mario Bros. 3 (USA) (Rev 1)", crc: "" }, state = freshState(), b = { asked: [], ra: RPG, game: {} };
  const { page, errors, ctx } = await open("companion.html#id=56", 470, { init: connected, routes: (page) => rpgPage(page, state, b) });
  const now = (look) => page.waitForFunction(l => document.documentElement.dataset.look === l, look, { timeout: 12000 }), pin = () => page.evaluate(() => mem.pin && mem.pin.key);
  await now("smrpg"); await page.waitForFunction(() => rt.state); assert.equal(await pin(), "id:56");
  b.memory = smb3.memory; b.game = { ts: 4, spot: [10, 2], him: [18, 23], tiles: [[20, 20, 0x40]] }; b.ra = nes; await now("smb3"); assert.equal(await pin(), null); await page.waitForSelector('#live [data-s3="near"]');
  await page.selectOption("#game", "id:56"); await now("smrpg"); await page.waitForTimeout(6000); assert.equal(await pin(), "id:56", "his own pick over a running game was dropped");
  await page.reload(); await page.waitForFunction(() => rt.state); await page.waitForTimeout(500); assert.equal(await pin(), "id:56", "a reload dropped his pick");
  const at = page.url().split("#")[0]; await page.goto(at + (/\?/.test(at) ? "&" : "?") + "again=1#id=56"); await page.waitForFunction(() => rt.state); await page.waitForTimeout(5000); assert.equal(await pin(), "id:56", "a link to one game while another runs was dropped");
  await page.selectOption("#game", ""); await now("smb3"); await page.click("#t-live");
  // The title screen, then a RetroArch without achievements: it only has the console's own 2 KB.
  b.memory = () => new Uint8Array(0x8000).fill(255, 0x727, 0x728); b.ra = { ...nes, state: "PAUSED" }; await page.waitForFunction(() => /Start a game and it shows up here/.test(document.querySelector("#live").innerText), null, { timeout: 20000 });
  b.hide = (a) => a >= 0x800; await page.waitForFunction(() => /while achievements are on/.test(document.querySelector("#live").innerText), null, { timeout: 20000 });
  delete b.hide; b.memory = smb3.memory; await page.waitForSelector('#live [data-s3="near"]', { timeout: 9000 });
  assert.deepEqual(errors, []); await ctx.close();
});

await test("live tab: never asks before Connect, says what's wrong, works locked", async () => {
  const state = freshState(), b = { asked: [], ra: RPG, game: {}, down: true };
  const { page, errors, ctx } = await open("companion.html#id=56", 413, { height: 360, init: () => { if (!localStorage.getItem("gt_companion")) localStorage.setItem("gt_companion", '{"tab":"live"}'); }, routes: async (page) => { await rpgPage(page, state, b);
    // Made-up locked list and empty log: with the real ones a goal goes each time he earns one (2026-12-28).
    await page.route("**/achievements-log.json*", r => r.fulfill({ json: { unlocks: [] } }));
    await page.route("**/ach-locked.json*", r => r.fulfill({ json: { games: { 56: { src: "ra", ref: 471, at: "2026-12-22", n: [94, 99], left: [...rpgLeft, { n: "Flower Power Wizard", d: "Max out your FP at 99", pct: 7 }] } } } })); } });
  await page.waitForSelector('[data-live="connect"]'); await page.waitForTimeout(600);
  assert.deepEqual(b.asked, [], "a device that never tapped Connect gets a permission prompt");
  await shot(page, "live-connect");
  const says = (t) => page.waitForFunction(t => document.querySelector("#live").innerText.includes(t), t);
  await page.click('[data-live="connect"]'); await says("Second Screen app isn’t answering");
  b.down = false; b.ra = null; await page.click('[data-live="retry"]'); await says("RetroArch isn’t answering");
  b.ra = { ...RPG, crc: "deadbeef" }; await page.click('[data-live="retry"]'); await says("isn’t the USA version");
  b.ra = { state: "CONTENTLESS", system: "", game: "", crc: "" }; await page.evaluate(() => { rtAsked = 0; bridgeTick(); }); await says("Start Super Mario RPG");
  b.ra = RPG; b.dark = true; await page.evaluate(() => { rtAsked = 0; bridgeTick(); }); await says("not sharing its memory");
  b.dark = false; b.game = { music: 0x36 }; await page.click('[data-live="retry"]'); await says("Load your save");
  b.game = {}; await page.evaluate(() => bridgeTick()); await page.waitForSelector(".lv-goals");
  assert.equal(await page.locator(".lv-g").count(), 4, "locked, every goal shows");
  assert.deepEqual(errors.filter(e => !/ERR_FAILED/.test(e)), []); assert.deepEqual(state.asked, []);
  await ctx.close();
});

// The first real try on the Thor: Mario RPG is finished in the tracker, so the menu left it out, and
// with it the only way to the Live tab and its Connect button.
await test("live tab: a finished game with a live view can be picked from the menu and connected", async () => {
  const state = freshState(), b = { asked: [], ra: RPG, game: {} };
  const games = JSON.parse(readFileSync(join(ROOT, "games.json"), "utf8")).map(g => g.id === 56 ? { ...g, s: "done" } : g);
  const { page, errors, ctx } = await open("companion.html", 413, { height: 472, routes: async (page) => { await rpgPage(page, state, b);
    await page.route("**/games.json*", r => r.fulfill({ json: games })); } });
  await page.waitForSelector("#game option:nth-child(2)", { state: "attached" });
  assert.equal(await page.isVisible("#t-live"), false);
  await page.selectOption("#game", { label: "Super Mario RPG" });
  await page.click("#t-live"); await page.click('[data-live="connect"]');
  await page.waitForSelector("#live .lv-goals");
  assert.deepEqual(errors, []);
  await ctx.close();
});

await test("live tab: warns before something is missable, on every tab, and again at the last chance", async () => {
  const state = freshState(), throne = [0x7081, 3], b = { asked: [], ra: RPG, game: { flags: [], boxes: 0, chests: [] } };
  const left = [{ n: "Hidden Treasure Hunter", d: "x", pct: 4, miss: 1, b: "11111" }, { n: "Curtain Sneak", d: "x", pct: 9, miss: 1 }, { n: "Win Her Heart", d: "x", pct: 9, miss: 1 }, { n: "Unfair Fighting", d: "x", pct: 9, miss: 1 }];
  const { page, errors, ctx } = await open("companion.html", 413, { height: 472, init: connected, routes: async (page) => { await rpgPage(page, state, b);
    await page.route(/companion\/live\?/, route => route.request().method() === "OPTIONS" ? route.fallback() : route.fulfill({ headers: { "Access-Control-Allow-Origin": "*" }, json: { now: { ra: null, steam: null }, off: [], failed: [], game: { src: "ra", ref: 471, title: "x", n: [96, 99], left, mins: 60, box: "/Images/12345.png" } } })); } });
  const card = (t) => page.waitForFunction(t => document.querySelector("#warn").innerText.includes(t), t), none = () => page.waitForFunction(() => !document.querySelector("#warn .warn"));
  await page.waitForFunction(() => document.querySelector("#ach-text").textContent === "3 left of 99");
  await card("Before you go into Mushroom Kingdom’s castle");
  assert.match(await page.innerText("#warn .warn.soon"), /COMING UP, then gone for this save[\s\S]*Hidden box 1 of 39/i);
  ok(await page.locator("#warn .bdg").count(), "no badge on the warning"); await shot(page, "warn-soon");
  for (const t of ["todo", "notes", "live"]) { await page.click("#t-" + t); ok(await page.isVisible("#warn .warn"), "no warning on the tab " + t); }
  await page.click("#warn [data-heard]"); await none();
  assert.match(await page.innerText("#heard"), /Coming up: Hidden box 1 of 39/);
  await page.waitForTimeout(1300); ok(!await page.locator("#warn .warn").count(), "it came straight back");
  await page.click("#heard button"); await card("Before you go into"); await page.click("#warn [data-heard]"); await none();
  // A fight scrambles the story's memory for a while. What he closed stays closed, during it and after.
  b.game = { ...b.game, battle: 1, foes: [[6, 5, 16]] }; await page.waitForFunction(() => fighting); await page.waitForTimeout(1200); ok(!await page.locator("#warn .warn").count(), "a fight brought a closed warning back");
  b.game = { ...b.game, battle: 0 }; await page.waitForFunction(() => !fighting); await page.waitForTimeout(1200); ok(!await page.locator("#warn .warn").count() && await page.locator("#heard button").count(), "a fight made it forget Got it");
  // One step closer: it speaks up again by itself, even after a reload and a Got it.
  await page.reload(); await page.waitForSelector("#heard button"); ok(!await page.locator("#warn .warn").count(), "a reload forgot Got it");
  b.game = { ...b.game, flags: [[0x7081, 1]] }; await card("Before you follow Toad to the throne room");
  ok(await page.locator("#warn .warn.now").count() && !await page.locator("#heard button").count(), "the last chance isn't its own card"); assert.match(await page.innerText("#warn .warn.now"), /LAST CHANCE or it’s gone for this save/i);
  await page.click("#t-todo"); await page.evaluate(() => scrollTo(0, 9999)); await page.waitForTimeout(100);
  ok(await page.evaluate(() => { const r = document.querySelector("#warn .warn").getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; }), "the warning scrolls away"); await shot(page, "warn-now");
  // Got the box: gone from the page. Missing it: named once, not nagged about.
  b.game = { ...b.game, boxes: 1, chests: [1] }; await none(); ok(!await page.locator("#heard button").count(), "still warns once it's done");
  b.game = { flags: [throne], boxes: 0, chests: [] }; await page.click("#t-live"); await page.waitForFunction(() => /1 too late/.test(document.querySelector("#live").innerText) && /Too late in this save: Hidden Treasure Hunter/.test(document.querySelector("#live").textContent)); await none();
  // Two at once, and a battle: a fight is interrupted only by a last chance that is won or lost in it.
  b.game = { flags: [throne, [0x7066, 7]], boxes: 0, chests: [] }; await card("Before you go into Booster Tower");
  b.game = { ...b.game, battle: 1, foes: [[6, 5, 16]] }; await none();
  b.game = { flags: [throne, [0x7053, 6]], boxes: 0, chests: [] }; await card("Before the curtain room");
  b.game = { ...b.game, battle: 1, foes: [[6, 5, 16]] }; await page.waitForFunction(() => fighting); await none();
  b.game = { ...b.game, battle: 0 }; await page.waitForFunction(() => !fighting); await card("Before the curtain room");
  const crew = { flags: [throne, [0x7053, 6], [0x7067, 5], [0x7058, 1]], boxes: 0, chests: [] };
  b.game = crew; await page.waitForFunction(() => /1 of 2/.test(document.querySelector("#warn").innerText));
  b.game = { ...crew, battle: 1, foes: [[6, 5, 16]] }; await page.waitForFunction(() => fighting); await none();
  b.game = { ...crew, battle: 1, foes: [[249, 820, 820]] }; await card("In this fight"); ok(/Unfair Fighting/.test(await page.innerText("#warn .warn.now")), "the wrong warning in the fight"); ok(!/1 of 2/.test(await page.innerText("#warn")), "a warning about something else in a fight");
  b.game = { flags: [throne, [0x7053, 6]], boxes: 0, chests: [] }; await card("Before the curtain room");
  assert.ok(!/not both/.test(await page.innerText("#warn")), "offers a trade he doesn't need");
  // Just for fun: no goals, no warnings.
  await page.evaluate(() => { view.g = { ...view.g, casual: true }; relist(); paint(); }); await none();
  b.game = { ...b.game, battle: 0 }; await page.waitForFunction(() => !/Missable|goals/.test(document.querySelector("#live").innerHTML) && document.querySelector("#live .lv-purse"));
  await page.evaluate(() => { view.g = { ...view.g, casual: false }; relist(); paint(); }); await card("Before the curtain room");
  // The box list ticks itself.
  b.game = { flags: [throne], boxes: 2, chests: [1, 10] }; await page.waitForSelector('[data-live="boxes"]'); await page.click('[data-live="boxes"]');
  await page.waitForFunction(() => /37 left, 2 opened/.test(document.querySelector("#live").innerText)); ok(!await page.locator("[data-box]").count(), "still asks for ticks");
  ok(await noSideScroll(page), "sideways scroll"); await shot(page, "live-boxes-auto");
  assert.deepEqual(errors, []);
  await ctx.close();
});

await test("live tab: a game the bridge spots while a check is out gets its own list at once", async () => {
  const state = freshState(), b = { asked: [], ra: RPG, game: {} };
  const { page, errors, ctx } = await open("companion.html", 413, { height: 472, init: connected, routes: async (page) => { await rpgPage(page, state, b);
    await page.route(/companion\/live/, async route => { if (route.request().method() !== "OPTIONS") await new Promise(r => setTimeout(r, 1200)); return route.fallback(); }); } });
  await page.waitForSelector("#live .lv-goals");
  await page.waitForFunction(() => document.querySelector("#ach-text").textContent === "4 left of 99", null, { timeout: 8000 });
  assert.deepEqual(errors, []);
  await ctx.close();
});

await test("second screen: a game with a look wears it, any other keeps the plain page", async () => {
  const state = freshState(), b = { asked: [], ra: RPG, game: { battle: 1 } };
  const { page, errors, ctx } = await open("companion.html", 538, { height: 468, init: connected, reducedMotion: "reduce", routes: (page) => rpgPage(page, state, b) });
  const now = () => page.evaluate(() => ({ look: document.documentElement.dataset.look || "", bg: getComputedStyle(document.body).backgroundImage, bar: getComputedStyle(document.documentElement).getPropertyValue("--accent").trim() }));
  await page.waitForSelector("#live .who .px");
  const rpg = await now(); assert.equal(rpg.look, "smrpg"); ok(/looks\/smrpg\/bg\.png/.test(rpg.bg), "no background");
  ok(await page.evaluate(() => [...document.querySelectorAll("#live .who")].every(x => x.offsetHeight <= 40)), "the party got taller in a battle");
  const pick = (dressed) => page.evaluate(d => [...document.querySelector("#game").options].filter(o => o.value && o.value !== "id:56" && (d ? /Yoshi.s Island/.test(o.text) : !GTLive.games.some(m => `id:${m.id}` === o.value))).map(o => o.value)[0], dressed), other = await pick(false);
  await page.selectOption("#game", await pick(true)); await page.waitForFunction(() => document.documentElement.dataset.look === "yoshi"); assert.equal((await now()).bar, "#1f7434");
  await page.selectOption("#game", other); await page.waitForFunction(() => !document.documentElement.dataset.look);
  const plain = await now(); assert.equal(plain.bg, "none"); assert.equal(plain.bar, "#4fd1c5");
  await page.selectOption("#game", "id:56"); await page.waitForFunction(() => document.documentElement.dataset.look === "smrpg");
  assert.deepEqual(errors, []);
  await ctx.close();
});

await test("second screen: FP is a dial on the Thor's screen, and stays with the coins everywhere else", async () => {
  const state = freshState(), b = { asked: [], ra: RPG, game: { fp: 20, fpMax: 80 } };
  const { page, errors, ctx } = await open("companion.html", 538, { height: 468, init: connected, routes: (page) => rpgPage(page, state, b) });
  await page.waitForSelector("#live .lv-party");
  const seen = () => page.evaluate(() => ({ dial: document.querySelector(".lv-fp").offsetWidth > 0, purse: document.querySelector(".lv-purse .fp").offsetWidth > 0, arc: document.querySelector(".lv-fp .arc").getAttribute("stroke-dasharray"), name: document.querySelector(".lv-fp").getAttribute("aria-label"),
    under: document.querySelector(".lv-fp").getBoundingClientRect().bottom <= document.querySelector(".lv-purse").getBoundingClientRect().bottom + 2 }));
  assert.deepEqual(await seen(), { dial: true, purse: false, arc: "25 100", name: "Flower Points: 20 of 80", under: true });
  await page.setViewportSize({ width: 538, height: 412 }); ok((await seen()).dial, "no dial under Chrome's bar");
  for (const [width, height] of [[413, 360], [620, 540], [1280, 800]]) { await page.setViewportSize({ width, height }); const x = await seen(); ok(!x.dial && x.purse, `FP isn't with the coins at ${width}x${height}`); ok(await noSideScroll(page), `sideways scroll at ${width}`); }
  assert.deepEqual(errors, []);
  await ctx.close();
});

await test("second screen: time and battery sit in the corner, follow the device, and never push the title or the page", async () => {
  const state = freshState(), b = { asked: [], ra: RPG, game: {} }, power = () => { const c = new EventTarget(); Object.assign(c, { level: 0.84, charging: false }); window.cell_ = c; navigator.getBattery = () => Promise.resolve(c); };
  const { page, errors, ctx } = await open("companion.html", 538, { height: 468, init: connected, routes: async (page) => { await page.addInitScript(power); await rpgPage(page, state, b); } });
  await page.waitForSelector("#live .lv-party"); await page.waitForSelector("#clock svg");
  assert.match(await page.innerText("#clock"), /^\d{1,2}:\d\d\s*84$/);
  const set = (level, charging, ev) => page.evaluate(([l, c, e]) => { Object.assign(cell_, { level: l, charging: c }); cell_.dispatchEvent(new Event(e)); return document.querySelector("#clock").innerHTML; }, [level, charging, ev]);
  assert.match(await set(0.15, false, "levelchange"), /class="low".*<b>15</); assert.match(await set(0.15, true, "chargingchange"), /class="bolt"/);
  await set(1, false, "levelchange");
  for (const [width, height, shown] of [[538, 468, true], [538, 412, true], [520, 468, true], [620, 540, true], [519, 468, false], [413, 472, false], [360, 640, false]]) {
    await page.setViewportSize({ width, height });
    const x = await page.evaluate(() => { const r = (q) => document.querySelector(q).getBoundingClientRect(); return { shown: r("#clock").width > 0, title: r("#game").width, row: r(".row1").height, right: r("#clock").right }; });
    assert.equal(x.shown, shown, `clock at ${width}`); assert.equal(x.row, 40, `header row at ${width}`); ok(x.title >= 200, `title ${x.title} at ${width}`); ok(x.right <= width, `off the edge at ${width}`); ok(await noSideScroll(page), `sideways scroll at ${width}`);
  }
  // Full screen: its button goes, the title gets the room, and both come back after.
  await page.setViewportSize({ width: 538, height: 468 });
  const bar = () => page.evaluate(() => [document.querySelector("#full").offsetWidth > 0, document.querySelector("#game").offsetWidth]), full = (on) => page.waitForFunction((on) => matchMedia("(display-mode: fullscreen)").matches === on, on);
  const [btn, narrow] = await bar(); await page.click("#full"); await full(true); const [gone, wide] = await bar();
  assert.deepEqual([btn, gone], [true, false]); ok(wide > narrow, "the title didn't get the button's room");
  await page.evaluate(() => document.exitFullscreen()); await full(false); assert.deepEqual(await bar(), [true, narrow]);
  assert.deepEqual(errors, []); await ctx.close();
});

await test("second screen: with no game running it shows where he left off, and says what brings it back", async () => {
  const state = freshState(), map = { flags: [], boxes: 2, chests: [1, 10] }, b = { asked: [], ra: RPG, game: map };
  const { page, errors, ctx } = await open("companion.html", 538, { height: 468, init: connected, routes: (page) => rpgPage(page, state, b) });
  const kept = () => page.evaluate(() => JSON.parse(localStorage.getItem("gt_left_off") || "{}")["471"] || null), live = () => page.innerText("#live");
  const off = (t) => page.waitForFunction(t => { const x = document.querySelector("#live .lv-off"); return x && x.innerText.includes(t); }, t), tick = () => page.evaluate(() => { rtAsked = 0; rt.seen = 0; return bridgeTick(); });
  await page.waitForSelector("#live .lv-goals"); assert.equal(await page.locator(".lv-off").count(), 0); const was = await page.innerText("#live .lv-party");
  // A fight isn't a place to come back to: the last look on the map is.
  b.game = { ...map, battle: 1, foes: [[6, 5, 16]] }; await page.waitForFunction(() => fighting); await tick();
  b.ra = { state: "CONTENTLESS", system: "", game: "", crc: "" }; await tick(); await off("Start the game and this goes live by itself.");
  assert.match(await page.innerText(".lv-off"), /^Where you left off\s*\d{1,2}:\d\d [AP]M\s*Start/); assert.equal(await page.innerText("#live .lv-party"), was); assert.ok((await kept()).s.battle === false || !(await kept()).s.battle);
  const seenAt = (await kept()).at; await page.evaluate(() => { rt.mod = GTSmrpg; rt.state = { ...lastLooks["471"].s }; rt.seen = lastLooks["471"].at; remember(true); }); assert.equal((await kept()).at, seenAt, "a failed check made the look newer");
  await page.evaluate(() => { rt.state = { ...rt.state, off: true, coins: 1 }; rt.seen = Date.now(); remember(true); }); assert.equal((await kept()).at, seenAt, "kept a look with another save's boxes"); await tick(); await off("Start the game");
  assert.equal(await page.locator(".lv-why").count(), 0, "a way out of trouble with no trouble"); ok(await noSideScroll(page), "sideways scroll"); await shot(page, "left-off");
  assert.equal(await page.locator("#warn .warn").count(), 0, "warns about a game that isn't running");
  // Opened later with the bridge off: the same, the long story folded, and yesterday is named.
  b.down = true; await page.evaluate(() => { const x = JSON.parse(localStorage.getItem("gt_left_off")); x["471"].at = new Date(new Date().setHours(0, 5, 0, 0) - 36e5).getTime(); addEventListener("pagehide", () => localStorage.setItem("gt_left_off", JSON.stringify(x))); });
  await page.reload(); await page.waitForSelector("#game option:nth-child(2)", { state: "attached" }); await page.evaluate(() => { const o = document.querySelector("#game"); if (o.value !== "id:56") { o.value = "id:56"; o.dispatchEvent(new Event("change", { bubbles: true })); } }); await page.click("#t-live");
  await off("Open the Second Screen app to go live again."); assert.match(await page.innerText(".lv-off"), /Yesterday, 11:05 PM/);
  ok(!/isn’t answering/.test(await live()), "the long story isn't folded"); await page.click(".lv-why summary"); assert.match(await live(), /Second Screen app isn’t answering/);
  // With Unlock showing, the clock makes room for the title.
  await page.waitForSelector("#clock:not(:empty)", { state: "attached" }); assert.ok(await page.isVisible("#clock"));
  await page.evaluate(() => { document.querySelector("#unlock").hidden = false; }); assert.ok(!await page.isVisible("#clock")); ok(await page.evaluate(() => document.querySelector("#game").offsetWidth) >= 200, "no room for the title"); ok(await noSideScroll(page), "sideways scroll with Unlock"); await page.evaluate(() => { document.querySelector("#unlock").hidden = true; });
  // Real trouble gets its own words, not the old look.
  b.down = false; b.ra = { ...RPG, crc: "deadbeef" }; await tick(); await page.waitForFunction(() => /isn’t the USA version/.test(document.querySelector("#live").innerText)); assert.equal(await page.locator(".lv-off").count(), 0);
  b.ra = RPG; b.dark = true; await tick(); await page.waitForFunction(() => /not sharing its memory/.test(document.querySelector("#live").innerText)); assert.equal(await page.locator(".lv-off").count(), 0);
  b.dark = false; b.game = { music: 0x36 }; await tick(); await off("Load your save and this goes live.");
  b.game = map; await tick(); await page.waitForFunction(() => document.querySelector("#live .lv-goals") && !document.querySelector(".lv-off"));
  // Something old or broken in storage is no reason to show nothing.
  b.ra = null; for (const bad of ["{", "null", "[]", '{"471":{"at":1}}', '{"471":{"at":1,"s":{}}}', '{"471":{"at":99999999999999,"s":{}}}']) {
    await page.evaluate((x) => { try { lastLooks = JSON.parse(x) || {}; } catch (e) { lastLooks = {}; } rt.state = rt.mod = rt.ra = null; rt.why = ""; held = 0; paintLive(); }, bad); assert.match(await live(), /RetroArch isn’t answering/, bad); assert.equal(await page.locator(".lv-off").count(), 0, bad);
  }
  assert.deepEqual(errors.filter(e => !/ERR_FAILED/.test(e)), []); await ctx.close();
});

await test("second screen: in the app's own window it connects by itself, needs no full-screen button, and unlocks through the browser", async () => {
  const state = freshState(), b = { asked: [], ra: RPG, game: {} }, app = () => { window.SecondScreen = { version: () => "1.4", signIn: () => { window.asked_ = (window.asked_ || 0) + 1; } }; delete window.PublicKeyCredential; };
  const { page, errors, ctx } = await open("companion.html", 538, { height: 468, routes: async (page) => { await page.addInitScript(app); await rpgPage(page, state, b); } });
  await page.waitForSelector("#live .lv-goals"); assert.equal(await page.isVisible("#full"), false); assert.equal(await page.isVisible("#app-in"), false);
  await page.click("#unlock"); assert.equal(await page.evaluate(() => window.asked_), 1); assert.equal(await page.locator(".fh-card").count(), 0, "says this browser can't");
  // A code in the address means nothing in the app itself.
  await page.evaluate(() => { location.hash = "app=" + "a".repeat(32); }); await page.waitForTimeout(100); assert.equal(await page.isVisible("#app-in"), false);
  assert.deepEqual(errors, []); await ctx.close();
});

await test("second screen: the browser hands an unlock back to the app on one tap, and only when the app asked", async () => {
  const state = freshState(), code = "0123456789abcdef".repeat(2), b = { asked: [], ra: null, game: {} };
  const { page, errors, ctx } = await open("companion.html#app=" + code, 538, { height: 468, routes: (page) => rpgPage(page, state, b) });
  await page.waitForSelector("#app-in"); assert.equal(await page.innerText("#app-in-go"), "Unlock"); await shot(page, "app-in");
  await page.evaluate(() => { FamilyAuth.unlock = () => { window.unlocks = (window.unlocks || 0) + 1; }; }); await page.click("#app-in-go"); assert.equal(await page.evaluate(() => window.unlocks), 1);
  await page.evaluate(() => { localStorage.setItem("fh_session", "a.B;end/ =&"); localStorage.setItem("fh_sites", '["games"]'); document.dispatchEvent(new CustomEvent("familyauth", { detail: true })); });
  assert.equal(await page.innerText("#app-in-go"), "Back to the app"); ok(!/a\.B/.test(await page.content()), "the session is in the page"); ok(await noSideScroll(page), "sideways scroll");
  assert.equal(await page.evaluate((c) => appLink(c), code), `intent://signed-in#Intent;scheme=secondscreen;package=dev.holocron.secondscreen;S.code=${code};S.session=a.B%3Bend%2F%20%3D%26;S.sites=%5B%22games%22%5D;end`);
  assert.deepEqual(await page.evaluate(() => [document.activeElement.id, document.querySelector("main").inert]), ["app-in-go", true]);
  const went = await page.evaluate(() => new Promise(r => { navigation.addEventListener("navigate", (e) => { r(e.destination.url); if (e.cancelable) e.preventDefault(); }, { once: true }); setTimeout(() => r("nowhere"), 2000); document.querySelector("#app-in-go").click(); }));
  assert.equal(went, await page.evaluate((c) => appLink(c), code)); ok(await page.isVisible("#app-in"), "left the page");
  for (const bad of ["", "#app=", "#app=xyz", "#app=" + code + "0", "#app=" + code + "&x=1", "#id=56&app=" + code, "#id=56"]) { await page.evaluate((h) => { history.replaceState(null, "", location.pathname + h); paintAppIn(); }, bad); assert.equal(await page.isVisible("#app-in"), false, bad); } assert.equal(await page.evaluate(() => document.querySelector("main").inert), false);
  assert.deepEqual(errors, []); await ctx.close();
});

// Seen on a real Thor (2026-12-24): its keyboard leaves the page 174 px, and the header that stays put took them all, so the note he was typing couldn't be seen.
await test("second screen: the note being typed stays in sight above the Thor's keyboard", async () => {
  const state = freshState(), b = { asked: [], ra: RPG, game: {} };
  const { page, errors, ctx } = await open("companion.html", 538, { height: 468, init: connected, routes: (page) => rpgPage(page, state, b) });
  await page.click("#t-notes"); await page.click("#note");
  await page.keyboard.type("behind the curtain");
  const seen = () => page.evaluate(() => { const n = document.getElementById("note"), r = n.getBoundingClientRect(), at = document.elementFromPoint(r.left + 30, r.top + 20); return { top: r.top, bottom: r.bottom, over: at === n }; });
  for (const height of [174, 261, 300]) {
    await page.setViewportSize({ width: 538, height }); await page.waitForTimeout(300);
    const s = await seen(); ok(s.over && s.top >= 0 && s.bottom <= height, `the field is out of sight at ${height}: ${JSON.stringify(s)}`);
  }
  await page.setViewportSize({ width: 538, height: 468 });
  await page.waitForFunction(() => getComputedStyle(document.querySelector(".head")).position === "sticky");   // without a keyboard it stays put again
  assert.deepEqual(errors, []); await ctx.close();
});

await test("second screen: an older companion.js still in the cache costs the clock, not the page", async () => {
  const state = freshState(), b = { asked: [], ra: RPG, game: {} };
  const { page, errors, ctx } = await open("companion.html", 538, { height: 468, init: connected, routes: async (page) => { await rpgPage(page, state, b); await page.route("**/companion.js", async (r) => { const res = await r.fetch(); await r.fulfill({ response: res, body: (await res.text()).replace("{ clock, ", "{ ") }); }); } });
  await page.waitForSelector("#live .lv-party");
  assert.deepEqual(await page.evaluate(() => [typeof GTCompanion.clock, document.querySelector("#clock").offsetWidth]), ["undefined", 0]);
  assert.deepEqual(errors, []); await ctx.close();
});

await test("second screen: Toadofsky's next song shows on a staff at the music pond, whole and readable", async () => {
  for (const [w, h] of [[538, 468], [537, 412], [360, 640], [320, 568]]) {
    const state = freshState(), b = { asked: [], ra: RPG, game: { flags: [[0x7051, 1], [0x7081, 3]], boxes: 0, chests: [], in: [0x14, 1, 0, 44, 33] } };
    const { page, errors, ctx } = await open("companion.html", w, { height: h, init: connected, routes: (page) => rpgPage(page, state, b) });
    await page.waitForSelector(".lv-song"); await shot(page, `song-${w}`);
    const r = await page.evaluate(() => { const c = document.querySelector(".lv-song"), box = c.getBoundingClientRect(), n = [...c.querySelectorAll("li span")].map(x => x.getBoundingClientRect()), ol = c.querySelector("ol").getBoundingClientRect();
      return { words: [...c.querySelectorAll("li")].map(x => x.textContent).join(" "), mid: n.map(x => Math.round((ol.bottom - 1 - (x.top + x.bottom) / 2) / 8)), fits: [...c.querySelectorAll("li span")].every(x => x.scrollWidth <= x.clientWidth), inside: n.every(x => x.left >= box.left && x.right <= box.right && x.top >= box.top && x.bottom <= box.bottom), apart: n.every((x, i) => !i || x.left >= n[i - 1].right), seen: box.bottom <= innerHeight, tall: Math.round(box.height) }; });
    assert.equal(r.words, "So La Mi Re Do Re Do Re"); assert.deepEqual(r.mid, [2, 3, 7, 6, 5, 6, 5, 6], "the lines they sit on"); ok(r.fits && r.inside && r.apart && r.seen && r.tall <= (w < 480 ? 145 : 118), JSON.stringify([w, r])); ok(await noSideScroll(page), "sideways scroll");
    b.game = { ...b.game, in: [0x58, 0, 0, 20, 20] }; await page.waitForFunction(() => !document.querySelector(".lv-song")); assert.deepEqual(errors, []); await ctx.close();
  }
});

await test("second screen: a hidden box in the room lights up its line and the edge of the screen, and nothing moves", async () => {
  const state = freshState(), at = { flags: [], boxes: 0, chests: [] }, inn = [0x58, 24, 1, 39, 14], b = { asked: [], ra: RPG, game: { ...at, in: [0x58, 0, 0, 20, 20] } };
  const { page, errors, ctx } = await open("companion.html", 538, { height: 468, init: connected, routes: (page) => rpgPage(page, state, b) });
  await page.waitForFunction(() => /Box/.test((document.querySelector("#live .lv-way") || {}).innerText || ""));
  const glow = () => page.evaluate(() => { const c = getComputedStyle(document.querySelector("#live"), "::after"); return c.content !== "none" && c.position === "fixed" && c.pointerEvents === "none"; });
  assert.equal(await glow(), false);
  b.game = { ...at, in: inn }; await page.waitForFunction(() => document.querySelector("#live .lv-way .here")); assert.match(await page.innerText(".lv-way .here"), /Box here!\s+Inn, the regular room/); assert.equal(await glow(), true);
  // The entrance: one pulse, and none at all for someone who asked for less motion.
  const moves = () => page.evaluate(() => { const row = document.querySelector("#live .here"); row.classList.add("new"); const x = [getComputedStyle(row), getComputedStyle(document.querySelector("#live"), "::after")].map(c => `${c.animationName} ${c.animationIterationCount}`); row.classList.remove("new"); return x; });
  await page.emulateMedia({ reducedMotion: "no-preference" }); assert.deepEqual(await moves(), ["lv-pop 1", "lv-glow 1"]); await page.emulateMedia({ reducedMotion: "reduce" }); assert.deepEqual(await moves(), ["none 1", "none 1"]);
  // Every box, lit: never taller than its plain line, and dark enough to read.
  const taller = await page.evaluate(() => { const el = document.createElement("div"); document.querySelector("main").append(el); const h = (x) => { el.innerHTML = `<dl class="lv-way">${x}<dt>Next</dt><dd>x</dd></dl>`; return el.firstChild.offsetHeight; };
    const out = GTSmrpg.BOXES.filter(([a, w]) => h(`<div class="here"><dt>Box here!</dt><dd>${w}</dd></div>`) > h(`<dt>Box</dt><dd>${a}: ${w}</dd>`)).map(x => x[1]), lit = (w) => h(`<div class="here"><dt>Box here!</dt><dd>${w}</dd></div>`); out.push(...Object.values(GTSmrpg.CAVE).map(x => x[1]).filter(w => lit(w) > lit("x")).map(w => `${w} ${lit(w)} ${lit("x")}`)); el.remove(); return out; }); assert.deepEqual(taller, []);
  ok(await noSideScroll(page), "sideways scroll"); await page.click("[data-live=boxes]"); assert.match(await page.innerText("#live"), /Inn, the regular room In this room/); assert.equal(await glow(), false, "the list has its own mark"); await page.click("[data-live=boxes]");
  await page.click("#t-todo"); assert.equal(await glow(), false, "another tab glows"); await page.click("#t-live"); assert.equal(await glow(), true);
  b.game = { ...at, boxes: 1, chests: [0], in: inn }; await page.waitForFunction(() => !document.querySelector("#live .here")); assert.equal(await glow(), false);
  assert.deepEqual(errors, []); await ctx.close();
});

await test("second screen: where to go next follows the game's own story, on both tabs, and folds stay open", async () => {
  const state = freshState(), won = [[0x7065, 1], [0x7052, 6], [0x704D, 3]], b = { asked: [], ra: RPG, game: { flags: won, boxes: 0, chests: [] } };
  const { page, errors, ctx } = await open("companion.html", 538, { height: 468, init: connected, routes: (page) => rpgPage(page, state, b) });
  await page.waitForFunction(() => /Beat the boss in the castle/.test((document.querySelector("#live .lv-way") || {}).innerText || ""));
  assert.match(await page.innerText(".lv-way"), /Box\s+Mushroom Kingdom: Castle hall/);
  await page.evaluate(() => { view.g = { ...view.g, mastery: null }; paint(); }); assert.match(await page.locator("#next").textContent(), /Do this next[\s\S]*Free the castle/);
  await page.evaluate(() => { list.left.push({ n: "Win Her Heart", d: "x", pct: 9 }); paint(); }); assert.match(await page.innerText(".lv-small summary"), /1 still ahead/);
  await page.click(".lv-small summary"); b.game = { ...b.game, flags: [...won, [0x7082, 0]] };
  await page.waitForFunction(() => /Get through the sewers/.test(document.querySelector("#live .lv-way").innerText)); ok(await page.evaluate(() => document.querySelector(".lv-small").open), "the fold shut by itself");
  assert.match(await page.locator("#next").textContent(), /Kero Sewers/, "the guide on the other tab stayed behind");
  assert.equal(await page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem("gt_hunts") || "{}").ticks || {}).length), 0, "what the game says was saved as his own ticks");
  b.game = { ...b.game, flags: won }; await page.waitForFunction(() => /Beat the boss in the castle/.test(document.querySelector("#live .lv-way").innerText));   // an earlier save
  // Ticks from another run, and a game already marked done, don't move this save along.
  await page.evaluate(() => { const g = view.g; Hunts.tick("56:beat:final boss", true); view.g = { ...g, s: "done" }; paintLive(); }); assert.match(await page.innerText(".lv-way"), /Beat the boss in the castle/);
  await page.evaluate(() => { Hunts.tick("56:beat:final boss", false); view.g = { ...view.g, s: "playing" }; paint(); });
  await page.evaluate(() => { rt.state = null; paintLive(); }); assert.match(await page.locator("#next").textContent(), /Opening castle/, "a step only the game knew about stayed up without it");
  await page.waitForFunction(() => /Free the castle/.test(document.querySelector("#next").textContent));
  b.game = { battle: 1, slotHp: 30, foes: [[68, 150, 150, 0, 0x20], [68, 40, 150, 0, 0x20], [68, 0, 150, 0xC0, 0x20], [68, 150, 150, 0, 0x20], [114, 756, 1000], [99, 5, 90]] };
  await page.waitForSelector('[data-live="foes"]'); await page.click('[data-live="foes"]'); await page.waitForSelector(".lv-pack");
  for (const [width, height] of [[360, 640], [413, 472], [538, 412], [538, 468], [1280, 800]]) { await page.setViewportSize({ width, height }); ok(await noSideScroll(page) && await page.evaluate(() => [...document.querySelectorAll(".lv-pack em")].every(e => e.scrollWidth <= e.clientWidth + 1)), `enemies don't fit at ${width}`); }
  await page.setViewportSize({ width: 538, height: 468 }); ok(await page.evaluate(() => document.querySelector(".lv-heal").getBoundingClientRect().bottom <= innerHeight), "what's left to heal with is off the screen"); await shot(page, "fight-pack");
  assert.deepEqual(errors, []);
  await ctx.close();
});

await test("second screen: a level-up shows the boosted pick, and the page comes back after it", async () => {
  const state = freshState(), won = { battle: 1, party: [4, 2, 0], foes: [[6, 0, 16, 0xC0]], levels: [2, 9, 8, 6, 3] }, b = { asked: [], ra: RPG, game: won };
  const { page, errors, ctx } = await open("companion.html", 538, { height: 412, init: connected, routes: (page) => rpgPage(page, state, b) });
  await page.waitForSelector("#live .lv-party"); b.game = { ...won, levels: [3, 9, 9, 6, 3] };
  await page.waitForSelector(".lv-up"); const best = await page.innerText(".lv-picks .best");
  assert.match(best, /POW\s+Attack\s*\+2\s+Defense\s*\+1\s+Boosted from \+1/); assert.match(await page.innerText(".lv-rise"), /Mario\s+reaches level\s*3/); assert.match(await page.innerText(".lv-then"), /Bowser Lv 9 POW/);
  const own = () => page.evaluate(() => [...document.querySelectorAll(".lv-own div")].map(x => x.innerText.replace(/\s+/g, " ").trim() + (x.className.includes("on") ? "!" : "")));
  assert.deepEqual((await own()).map(x => x.replace(/ \d+ ?/, " ")), ["Attack +2!", "Defense +1!", "Max HP +3", "Mg.Attack +1", "Mg.Defense +1"], "what the other two picks would change");
  // Each pick in turn as the boosted one: a color of its own everywhere, its card too, the boosted one bigger and bolder, and every stat under its pick with room for 255.
  const wrong = () => page.evaluate(() => [3, 4, 5].flatMap(lv => { const s = { ...rt.state, up: { todo: [{ i: 0, lv, grown: true }, { i: 1, lv: 3 }, { i: 2, lv: 4 }, { i: 3, lv: 5 }] } }; document.querySelector(".lv-up").outerHTML = GTSmrpg.view(s, { esc: x => x }).match(/<div class="lv-up">[\s\S]*/)[0];
    const css = (e, k) => getComputedStyle(e)[k], all = (q) => [...document.querySelectorAll(q)], b = lv % 3, bad = [], no = (x, what) => { if (!x) bad.push(`${["POW", "HP", "S"][b]} boosted: ${what}`); }, main = (c) => { const v = c.match(/\d+/g).slice(0, 3).map(Number); return v.indexOf(Math.max(...v)); };
    for (const g of [0, 1, 2]) { const xs = all(`.lv-picks .g${g} b,.lv-own .g${g} :is(dt,b),.lv-then .g${g}`), c = new Set(xs.map(e => css(e, "color"))); no(xs.length === [7, 4, 7][g] && c.size === 1 && main([...c][0]) === g, `the color of pick ${g}`); }
    no(main(css(document.querySelector(".lv-picks .best"), "backgroundColor")) === b, "its card's color"); const on = document.querySelector(".lv-own .on b"), off = document.querySelector(".lv-own div:not(.on) b");
    no(on.parentNode.parentNode.className.includes("g" + b) && parseFloat(css(on, "fontSize")) > 1.3 * parseFloat(css(off, "fontSize")) && css(on, "fontWeight") === "800" && css(off, "fontWeight") === "400", "not bigger and bolder");
    const P = all(".lv-picks>div").map(x => x.getBoundingClientRect()); no(all(".lv-picks p").every((e, i) => e.scrollWidth <= P[i].width), "a pick runs out of its card"); no(P[b].bottom <= innerHeight, "the picks are cut off"); all(".lv-own div").forEach((d, i) => { d.querySelector("dd").firstChild.data = "255"; const w = document.createRange(); w.selectNodeContents(d); const r = d.getBoundingClientRect(), t = w.getBoundingClientRect(), p = P[[0, 0, 1, 2, 2][i]], c = (r.left + r.right) / 2;
      no(c > p.left - 4 && c < p.right + 4, `${d.textContent} isn't under its pick`); no(d.scrollWidth <= d.clientWidth && t.width <= r.width + 1 && [...d.children].every(e => e.offsetHeight < 1.5 * parseFloat(css(e, "lineHeight"))), `${d.textContent} doesn't fit`); }); no(document.documentElement.scrollWidth <= innerWidth, "sideways scroll"); return bad; }));
  for (const [width, height] of [[538, 412], [538, 468], [413, 360], [360, 560], [620, 540]]) { await page.setViewportSize({ width, height }); ok(await noSideScroll(page), `sideways scroll at ${width}`);
    ok(await page.evaluate(() => document.querySelector(".lv-picks").getBoundingClientRect().bottom <= innerHeight), `the picks are cut off at ${width}x${height}`); { const bad = (await wrong()).join("; "); ok(!bad, `at ${width}: ${bad}`); }; }
  b.game = { ...won, battle: 0, levels: [3, 9, 9, 6, 3] };
  await page.waitForSelector(".lv-stats"); ok(!await page.$(".lv-up"), "the level-up stayed on");
  for (const width of [360, 538, 1280]) { await page.setViewportSize({ width, height: 700 }); ok(await noSideScroll(page) && await page.evaluate(() => [...document.querySelectorAll(".lv-stats td:not(:last-child)")].every(x => { const r = document.createRange(); r.selectNodeContents(x); return r.getClientRects().length === 1; }) && [...document.querySelectorAll(".lv-stats tr")].every(x => x.offsetHeight < 44)), `the stats don't fit at ${width}`);
    ok(await page.evaluate(() => { const c = [...document.querySelectorAll(".lv-stats td:last-child")]; return c.length === 5 && c.every(x => /\d XP/.test(x.innerText) && x.scrollWidth <= x.clientWidth && x.querySelector("span").offsetWidth > 0 && x.querySelector("span").getBoundingClientRect().right <= innerWidth); }), `the next level is cut off at ${width}`); }
  assert.deepEqual(errors, []);
  await ctx.close();
});

await test("second screen: an art pack stays on the device, and only one for this game is taken", async () => {
  const state = freshState(), b = { asked: [], ra: RPG, game: {} }, dot = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
  const { page, errors, ctx } = await open("companion.html", 538, { height: 468, init: connected, routes: (page) => rpgPage(page, state, b) });
  const give = (pack) => page.setInputFiles("#art-file", { name: "a.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(pack)) });
  const label = () => page.innerText('[data-live="art"]'), worn = () => page.evaluate(() => document.documentElement.dataset.art || "");
  await page.waitForSelector('[data-live="art"]'); assert.match(await label(), /^Add/);
  // Another game's, a picture from elsewhere, one that doesn't open, one too big: each is turned away out loud.
  for (const bad of [{ v: 1, ref: 99, art: { f0: [1, 1, dot] } }, { v: 1, ref: 471, art: { f0: [1, 1, "https://example.com/a.png"] } }, { v: 1, ref: 471, art: { f0: [1, 1, "data:image/png;base64,AAAA"] } }, { v: 1, ref: 471, art: { f0: [1, 1, dot] }, x: "x".repeat(300001) }]) {
    await page.evaluate(() => { document.querySelector("#toast").className = "toast"; });
    await give(bad); await page.waitForSelector(".toast.bad.on"); assert.equal(await worn(), "");
  }
  await give({ v: 1, ref: 471, x: "junk", art: { f0: [1, 1, dot], bad: [1, 1, dot], b1: [1, 1, "x) url(https://example.com"] } });
  await page.waitForFunction(() => document.documentElement.dataset.art === "f0"); await page.waitForFunction(() => /^Change/.test(document.querySelector('[data-live="art"]').textContent));
  assert.deepEqual(await page.evaluate(() => { const p = JSON.parse(localStorage.getItem("gt_look_art")).smrpg; return [Object.keys(p), Object.keys(p.art)]; }), [["v", "ref", "art"], ["f0"]]);
  await page.reload(); await page.waitForSelector("#live .who .px0");
  ok(await page.evaluate(() => /^url\("data:image/.test(getComputedStyle(document.querySelector(".who .px0")).backgroundImage)), "the picture isn't worn after a reload");
  ok(await page.evaluate(() => /icons\.png/.test(getComputedStyle(document.querySelector(".who .px3")).backgroundImage)), "a missing picture lost its drawing");
  assert.equal(state.writes.length, 0); assert.deepEqual(errors, []);
  await ctx.close();
});

// `left`: what he still needs, for a page that follows Mario RPG. Everything from 95 of 99 up.
const rpgNeeds = (state, b, left) => async (page) => { await rpgPage(page, state, b); await page.route(/companion\/live\?/, route => route.request().method() === "OPTIONS" ? route.fallback() : route.fulfill({ headers: { "Access-Control-Allow-Origin": "*" }, json: { now: { ra: null, steam: null }, off: [], failed: [], game: { src: "ra", ref: 471, title: "x", n: [99 - left.length, 99], left: [...left], mins: 60 } } })); };
const need = (n, b) => ({ n, d: "x", pct: 9, miss: 1, ...(b ? { b } : {}) });
const hide = (page, on) => page.evaluate(on => { Object.defineProperty(document, "hidden", { configurable: true, get: () => on }); document.dispatchEvent(new Event("visibilitychange")); }, on);

await test("live tab: a coming-up warning folds itself once he's had time to see it, and comes back for the last chance", async () => {
  const state = freshState(), HTH = "Hidden Treasure Hunter", b = { asked: [], ra: RPG, game: { flags: [], boxes: 0, chests: [] } };
  const { page, errors, ctx } = await open("companion.html", 538, { height: 468, init: connected, routes: rpgNeeds(state, b, [need(HTH, "11111"), need("Curtain Sneak"), need("Win Her Heart")]) });
  const card = (t) => page.waitForFunction(t => document.querySelector("#warn").innerText.includes(t), t), folded = () => page.waitForFunction(() => !document.querySelector("#warn .warn") && document.querySelector("#heard button"));
  const spent = (a = HTH) => page.evaluate(a => ((mem.read || {})[471] || {})[a] || 0, a), near = (ms, a = HTH) => page.evaluate(([ms, a]) => { mem.read = { 471: { [a]: READ - ms } }; }, [ms, a]);
  await card("Before you go into Mushroom Kingdom’s castle");
  assert.equal(await page.evaluate(() => READ), 90000); await page.waitForTimeout(2500); let n = await spent(); ok(n > 1000 && n < 5000, `2.5 seconds counted as ${n}`);
  // Only what he could have seen counts: not a fight, a paused game, a page that's off, or a game that stopped answering.
  const still = async (why) => { await page.waitForTimeout(400); const was = await spent(); await page.waitForTimeout(2300); assert.equal(await spent(), was, "counted " + why); };
  b.game = { ...b.game, battle: 1, foes: [[6, 5, 16]] }; await page.waitForFunction(() => fighting); await still("a fight"); b.game = { ...b.game, battle: 0 }; await page.waitForFunction(() => !fighting);
  b.ra = { ...RPG, state: "PAUSED" }; await page.waitForFunction(() => rt.ra.state === "PAUSED"); await still("while paused"); b.ra = RPG; await page.waitForFunction(() => rt.ra.state === "PLAYING");
  const cut = (r) => r.abort(); await page.route("http://127.0.0.1:55380/**", cut); await page.waitForFunction(() => Date.now() - rt.seen > 3000); await still("a bridge that stopped answering"); await page.unroute("http://127.0.0.1:55380/**", cut); await page.waitForFunction(() => Date.now() - rt.seen < 1500);
  await hide(page, true); await still("while the page was off"); const off = await spent(); await hide(page, false); await page.waitForTimeout(300); ok(await spent() - off < 600, "the time away counted");
  // A reload goes on where it was.
  await near(4000); await hide(page, true); await hide(page, false); await page.reload(); await card("Before you go into"); ok(await spent() >= 86000, "a reload started it over");
  await folded(); assert.equal(await page.innerText("#heard"), "⚠ Coming up: Hidden box 1 of 39"); await shot(page, "warn-folded");
  await page.waitForTimeout(1300); ok(!await page.locator("#warn .warn").count(), "it came back"); await page.reload(); await page.waitForSelector("#heard button"); await page.waitForTimeout(1200); ok(!await page.locator("#warn .warn").count(), "a reload opened it again");
  // He can open it, and it has its full time once more. Got it still works at once.
  await page.click("#heard button"); await card("Before you go into"); ok(await spent() < 3000, "opened with no time left"); await page.click("#warn [data-heard]"); await folded(); await page.click("#heard button"); await card("Before you go into");
  await near(1500); await folded();
  // The last chance is a card again by itself, and never folds.
  b.game = { ...b.game, flags: [[0x7081, 1]] }; await card("Before you follow Toad to the throne room"); await near(-50000); await page.waitForTimeout(2300); ok(await page.locator("#warn .warn.now").count(), "a last chance folded itself");
  // An earlier state of the same save: seen before, so just the line. Done, and coming up in another save: the card.
  b.game = { ...b.game, flags: [] }; await folded();
  b.game = { ...b.game, boxes: 1, chests: [1] }; await page.waitForFunction(() => !document.querySelector("#heard button")); assert.equal(await spent(), 0); b.game = { ...b.game, boxes: 0, chests: [] }; await card("Before you go into Mushroom Kingdom’s castle");
  // One that folded itself stays out of the way while another card is up. One he tapped away stays as a line.
  const gone = [0x7081, 3], two = { flags: [gone, [0x7066, 7], [0x7053, 6]], boxes: 0, chests: [] };
  b.game = { ...two, flags: [gone, [0x7066, 7]] }; await card("Before you go into Booster Tower"); await near(1500, "Curtain Sneak"); await folded();
  b.game = { ...two, flags: [gone, [0x7066, 7], [0x7053, 4]] }; await card("Before Marrymore"); await near(0, "Win Her Heart"); await folded();
  await page.evaluate(() => { const was = GTSmrpg.warn; GTSmrpg.warn = (s, left) => [{ a: "New", t: "New", level: "now", before: "Before this", how: "x" }, ...was(s, left)]; }); await card("Before this"); ok(!await page.locator("#heard button").count(), "a line under a card");
  await page.evaluate(() => { mem.heard = { 471: { "Win Her Heart": "soon" } }; }); await page.waitForSelector("#heard button"); await page.reload(); await folded();
  assert.deepEqual(errors, []);
  await ctx.close();
});

await test("second screen: a warning makes room for the note too, and its time stops while it's out of sight", async () => {
  const state = freshState(), HTH = "Hidden Treasure Hunter", b = { asked: [], ra: RPG, game: { flags: [], boxes: 0, chests: [] } };
  const { page, errors, ctx } = await open("companion.html", 538, { height: 468, init: connected, routes: rpgNeeds(state, b, [need(HTH, "11111")]) });
  await page.waitForSelector("#warn .warn.soon"); await page.click("#t-notes"); await page.click("#note"); await page.keyboard.type("x");
  const spent = () => page.evaluate(a => ((mem.read || {})[471] || {})[a] || 0, HTH);
  for (const height of [174, 261, 300, 400]) {
    await page.setViewportSize({ width: 538, height }); await page.waitForTimeout(300);
    const s = await page.evaluate(() => { const n = document.getElementById("note"), r = n.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, over: document.elementFromPoint(r.left + 30, r.top + 20) === n }; });
    ok(s.over && s.top >= 0 && s.bottom <= height, `the field is out of sight at ${height}: ${JSON.stringify(s)}`);
  }
  await page.waitForTimeout(1200); const was = await spent(); await page.waitForTimeout(2300); assert.equal(await spent(), was, "counted while he typed");
  await page.setViewportSize({ width: 538, height: 174 }); await page.click("#note-form button"); await page.waitForFunction(() => !document.getElementById("note").value, null, { timeout: 5000 });
  await page.setViewportSize({ width: 538, height: 468 }); await page.waitForFunction(() => !document.body.classList.contains("typing"));
  await page.waitForTimeout(2500); ok(await spent() > was, "its time never went on"); assert.deepEqual(errors, []); await ctx.close();
});

await test("live tab: an opened box or an earned achievement shows big for a moment, over nothing that matters", async () => {
  const state = freshState(), HTH = need("Hidden Treasure Hunter", "11111"), FC = need("Frog Coin Collector", "22222"), left = [HTH, need("Curtain Sneak", "33333"), FC, need("Win Her Heart"), need("Tickle Torture"), need("Sleepy Hero II")];
  const shop = [0x18, 24, 15, 37, 24], b = { asked: [], ra: RPG, game: { flags: [[0x7053, 6]], boxes: 1, chests: [1], in: shop } };
  for (const reducedMotion of ["no-preference", "reduce"]) {
    left.splice(0, 9, HTH, need("Curtain Sneak", "33333"), FC, need("Win Her Heart"), need("Tickle Torture"), need("Sleepy Hero II")); b.game = { flags: [[0x7053, 6]], boxes: 1, chests: [1], in: shop };
    const { page, errors, ctx } = await open("companion.html", 538, { height: 468, reducedMotion, init: connected, routes: rpgNeeds(state, b, left) });
    // Every banner, as it came and went.
    await page.evaluate(() => { window.said = []; new MutationObserver(() => { const el = document.querySelector("#win"); if (el.classList.contains("on")) said.push(el.innerText.replace(/\s+/g, " ").trim()); }).observe(document.querySelector("#win"), { attributes: true, attributeFilter: ["class"] }); });
    const said = () => page.evaluate(() => said), on = (t) => page.waitForFunction(t => document.querySelector("#win.on") && document.querySelector("#win").innerText.replace(/\s+/g, " ").includes(t), t, { timeout: 9000 }), off = () => page.waitForFunction(() => !document.querySelector("#win.on") && !winTimer, null, { timeout: 25000 });
    const spots = () => page.evaluate(() => ["#warn .warn", "#warn .warn h2", ".row1", ".tabs", "#live", "#live .lv-team", "#live .lv-way"].map(q => { const r = document.querySelector(q).getBoundingClientRect(); return [q, r.top, r.left, r.width, r.height].join(); }));
    await page.waitForSelector("#warn .warn.now"); await page.waitForFunction(() => document.querySelector("#ach-text").textContent === "6 left of 99"); await page.waitForTimeout(1500); await page.evaluate(() => check()); await page.waitForTimeout(700);
    assert.deepEqual(await said(), [], "what was done before the page opened");
    const rest = await spots();
    b.game = { ...b.game, boxes: 2, chests: [1, 10] }; await on("2 of 39"); await page.waitForTimeout(500);
    assert.deepEqual(await spots(), rest, "something moved"); await shot(page, "win-box");
    const box = await page.evaluate(() => { const r = (q) => document.querySelector(q).getBoundingClientRect(), w = r("#win"), el = document.querySelector("#win"), b = el.querySelector("b"); return { over: w.bottom - r("#warn .warn").top, tall: w.height, wide: w.width, side: document.documentElement.scrollWidth > innerWidth + 1, clip: b.scrollWidth > b.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1, moves: getComputedStyle(el).animationName, tap: document.elementFromPoint(w.left + w.width / 2, w.top + 20).closest("#win") }; });
    ok(box.over <= 0, `it covers ${box.over}px of the warning`); ok(box.tall >= 80 && box.wide > 500 && !box.side && !box.clip, JSON.stringify(box)); assert.equal(box.moves, reducedMotion === "reduce" ? "none" : "win-in"); assert.equal(box.tap, null, "it takes taps");
    await page.click("#t-todo"); assert.equal(await page.getAttribute("#t-todo", "aria-selected"), "true"); ok(await page.isVisible("#win.on"), "only on the Live tab"); await page.click("#t-live");
    await off(); assert.deepEqual(await said(), ["! Hidden box opened 2 of 39"]);
    if (reducedMotion === "reduce") { assert.deepEqual(errors, []); await ctx.close(); continue; }
    // A box and an achievement at once: one after the other. Then a fight, with the HP in sight.
    b.game = { ...b.game, boxes: 3, chests: [1, 10, 11] }; await on("3 of 39"); left.splice(left.findIndex(a => a.n === "Curtain Sneak"), 1); await page.evaluate(() => check()); await page.waitForTimeout(800); ok(/3 of 39/.test(await page.innerText("#win")), "the second pushed the first away");
    await on("Achievement earned Curtain Sneak"); ok(await page.locator('#win img[src*="33333"]').count(), "no badge"); await page.waitForTimeout(400); await shot(page, "win-ach"); await off();
    b.game = { ...b.game, battle: 1, foes: [[6, 5, 16]] }; await page.waitForFunction(() => fighting); left.splice(left.indexOf(FC), 1); await page.evaluate(() => check()); await on("Frog Coin Collector");
    ok(await page.evaluate(() => document.querySelector("#win").getBoundingClientRect().bottom <= document.querySelector(".lv-party").getBoundingClientRect().top), "it covers the HP in a fight"); await off();
    b.game = { ...b.game, battle: 0 }; await page.waitForFunction(() => !fighting);
    // Not a find: another save, a state from before the box and back again, a reload.
    const n = (await said()).length, quiet = async (why) => { await page.waitForTimeout(1500); assert.equal((await said()).length, n, why); };
    b.game = { ...b.game, boxes: 2, chests: [1, 10] }; await quiet("an earlier state"); b.game = { ...b.game, boxes: 3, chests: [1, 10, 11] }; await quiet("the same box again after a save state");
    b.game = { ...b.game, boxes: 4, chests: [1, 10, 11, 78] }; await quiet("a box from a room he isn't in: another save");
    b.game = { ...b.game, music: 0x1D }; await page.waitForFunction(() => !rt.state); b.game = { ...b.game, music: 0x10, boxes: 5, chests: [1, 10, 11, 78, 25] }; await page.waitForFunction(() => rt.state); await quiet("a save loaded from the title screen");
    // While the page is off it waits, and a gap with many shows them as one.
    await hide(page, true); left.splice(0, 9, HTH); await hide(page, false); await on("3 achievements earned"); assert.deepEqual((await page.innerText("#win b")).split(", ").sort(), ["Sleepy Hero II", "Tickle Torture", "Win Her Heart"]); await off();
    await page.evaluate(() => { cheer("Later", "", "Test"); }); await on("Later"); await page.evaluate(() => { cheer("Waited", "", "Test"); }); await page.waitForTimeout(3000); await hide(page, true); await page.waitForTimeout(6500); ok(/Later/.test(await page.innerText("#win.on")), "it played to nobody"); await hide(page, false); await page.waitForTimeout(1000); ok(/Later/.test(await page.innerText("#win.on")), "it lost the time it had left"); await page.waitForTimeout(2600); ok(/Waited/.test(await page.innerText("#win.on")), "it started its time over"); await off();
    await page.reload(); await page.waitForSelector("#live .lv-team"); await page.waitForTimeout(2000); ok(!await page.locator("#win.on").count(), "a reload brought it back");
    assert.deepEqual(errors, []);
    await ctx.close();
  }
});

// Jonny, 2026-12-24: the sentence was hard to follow. The two ways the fight can go stand on lines of their own, marked.
await test("live tab: Johnny's two fights are marked, the one that earns it and the one that loses it", async () => {
  const crew = { flags: [[0x7081, 3], [0x7053, 4], [0x7067, 5], [0x7058, 1]] }, foes = [[75, 150, 150], [75, 150, 150], [249, 820, 820], [75, 150, 150], [75, 150, 150]];
  for (const has of [false, true]) for (const [name, game, before] of [["map", crew, "Before you fight Johnny"], ["fight", { ...crew, battle: 1, foes }, "In this fight"]]) {   // `has`: earned already, and he wants the card all the same
    const state = freshState(), b = { asked: [], ra: RPG, game };
    const { page, errors, ctx } = await open("companion.html", 538, { height: 468, init: connected, routes: rpgNeeds(state, b, [need(has ? "Frog Coin Collector" : "Unfair Fighting")]) });
    await page.waitForFunction(t => document.querySelector("#warn").innerText.includes(t), before);
    assert.deepEqual(await page.$$eval("#warn .way", xs => xs.map(x => [x.className, x.innerText.replace(/\s+/g, " ").trim()])), [["way yes", "✓ Earns it Crew fight: beat Johnny while any of his crew still stands."], ["way no", "✗ Loses it Duel: once the crew is beaten and he’s under 400 HP."]]);
    const h = await page.evaluate(() => document.querySelector("#warn .warn").offsetHeight); ok(h <= 122, `the card grew to ${h}, the sentence took 122`);
    await shot(page, "johnny-" + name + (has ? "-earned" : ""));
    await page.evaluate(() => { view.g = { ...view.g, casual: true }; relist(); paint(); }); ok(!await page.locator("#warn .warn").count(), "a warning in a game that is just for fun"); assert.deepEqual(errors, []); await ctx.close();
  }
});

// Jonny, 2026-12-24: a status effect took the place of the recommended move. It shows on the portrait now, as in the game.
await test("live tab: a status effect shows on the portrait, and the recommended move stays", async () => {
  const state = freshState(), foes = [[75, 150, 150], [118, 200, 200]], b = { asked: [], ra: RPG, game: { battle: 1, slotHp: 90, foes, st: 0, party: [0, 1, 2] } };
  const { page, errors, ctx } = await open("companion.html", 538, { height: 468, init: connected, routes: (page) => rpgPage(page, state, b) });
  await page.waitForSelector('#live [data-live="foes"]'); await page.click('#live [data-live="foes"]'); await page.waitForSelector(".lv-hit");
  const row = () => page.evaluate(() => { const w = document.querySelector(".lv-party .who"), i = w.querySelector(".px"), hit = w.querySelector(".lv-hit"), st = w.querySelector(".lv-st"), r = w.getBoundingClientRect(), a = getComputedStyle(i, "::after"), c = getComputedStyle(i, "::before");
    return { box: [r.left, r.top, r.width, r.height].map(Math.round).join(), hit: hit && hit.offsetWidth > 20 ? hit.textContent : null, st: st && st.textContent, seen: !!st && st.offsetWidth > 1, on: i.className, drawn: a.content !== "none" && /svg/.test(a.backgroundImage), tint: c.content !== "none" && c.backgroundColor !== "rgba(0, 0, 0, 0)", colour: c.backgroundColor, disc: getComputedStyle(i).backgroundColor, glow: getComputedStyle(i).boxShadow }; });
  const clean = await row(); ok(!clean.st && clean.hit);
  const loads = () => page.evaluate(() => Promise.all([...["::after", "::before"].map(p => getComputedStyle(document.querySelector(".lv-party .who .px"), p)).map(c => c.backgroundImage + " " + c.maskImage).join(" ").matchAll(/url\("([^"]+)"\)/g)].map(([, u]) => new Promise(r => { const i = new Image(); i.onload = () => r(i.naturalWidth > 0); i.onerror = () => r(false); i.src = u; }))));
  for (const [st, name, drawn, tint, moves] of [[1, "Mute", 1, 0, 1], [2, "Sleep", 1, 1, 0], [4, "Poison", 0, 1, 1], [8, "Fear", 1, 1, 1], [16, "Berserk", 1, 1, 0], [32, "Mushroom", 1, 0, 0], [64, "Scarecrow", 1, 1, null], [128, "Invincible", 0, 0, 1], [5, "Mute, Poison", 1, 1, 1], [6, "Sleep, Poison", 1, 1, 0], [36, "Poison, Mushroom", 1, 1, 0], [68, "Poison, Scarecrow", 1, 1, null]]) {
    b.game = { ...b.game, st }; await page.waitForFunction(n => (document.querySelector(".lv-party .lv-st") || {}).textContent === n, name); ok((await loads()).every(Boolean), "a drawing did not load: " + name); await shot(page, "status-" + name.replace(", ", "-").toLowerCase());
    const r = await row(), at = name + " " + JSON.stringify(r);
    assert.equal(r.box, clean.box, "the row moved: " + at); ok(!r.seen, "the word is still on the line: " + at); for (const n of name.toLowerCase().split(", ")) ok(r.on.includes("st-" + n), at);
    assert.equal(r.drawn, !!drawn, at); assert.equal(r.tint, !!tint, at); if (moves !== null) assert.equal(!!r.hit, !!moves, "the move: " + at);
    assert.equal(r.glow !== clean.glow, name === "Invincible", "the glow: " + at); if (/Poison/.test(name)) assert.equal(/Mush|Scare/.test(name) ? r.disc : r.colour, /Mush|Scare/.test(name) ? "rgb(106, 47, 192)" : "rgb(154, 77, 255)", "not purple: " + at);
  }
  b.game = { ...b.game, st: 0 }; await page.waitForFunction(() => !document.querySelector(".lv-party .lv-st")); assert.ok(!/st-/.test((await row()).on), "it stayed on after it was cured");
  assert.deepEqual(errors, []); await ctx.close();
});

// Jonny, 2026-12-25: with his art pack on, a status is the game's own picture of that member, and ours stay for everyone else.
await test("live tab: with an art pack, mute, sleep, mushroom and scarecrow are the game's own portraits", async () => {
  const state = freshState(), foes = [[75, 150, 150]], b = { asked: [], ra: RPG, game: { battle: 1, slotHp: 90, foes, st: 0, party: [0, 1, 2] } };
  const { page, errors, ctx } = await open("companion.html", 538, { height: 468, init: connected, routes: (page) => rpgPage(page, state, b) });
  await page.waitForSelector(".lv-party .who .px0");
  const look = () => page.evaluate(() => { const i = document.querySelector(".lv-party .who .px"), c = getComputedStyle(i), a = getComputedStyle(i, "::after"), t = getComputedStyle(i, "::before"), r = i.closest(".who").getBoundingClientRect(), art = getComputedStyle(document.documentElement); return { own: ["f0", "m0", "z0", "h0", "w0"].find(k => art.getPropertyValue(`--art-${k}`) === c.backgroundImage.replace(/"/g, "")) || null, ours: (a.backgroundImage.match(/st-\w+(?=\.svg)/g) || []).join(), hat: /st-hat/.test(t.maskImage), purple: t.backgroundColor === "rgb(154, 77, 255)", at: [r.top, r.height].join() }; });
  const at = async (st) => { b.game = { ...b.game, st }; await page.waitForFunction(n => document.querySelector(".lv-party .who .px").className === n, "px px0" + ["mute", "sleep", "poison", "fear", "berserk", "mushroom", "scarecrow", "invincible"].filter((_, k) => st >> k & 1).map(x => " st-" + x).join("")); return look(); };
  assert.deepEqual((({ own, ours, hat }) => [own, ours, hat])(await at(64)), [null, "st-scarecrow", true], "without a pack");
  await page.evaluate(() => { const dot = (n) => { const c = Object.assign(document.createElement("canvas"), { width: 24, height: 24 }), x = c.getContext("2d"); x.fillStyle = `hsl(${n * 14} 80% 50%)`; x.fillRect(0, 0, 24, 24); return [24, 24, c.toDataURL()]; };
    localStorage.setItem("gt_look_art", JSON.stringify({ smrpg: { v: 1, ref: 471, art: Object.fromEntries([..."fmzhw"].flatMap((k, a) => [0, 1, 2, 3, 4].map(i => [k + i, dot(a * 5 + i)]))) } })); wearArt("smrpg"); });
  const clean = await at(0); assert.equal(clean.own, "f0");
  for (const [st, own, ours, purple] of [[1, "m0", "", 0], [2, "z0", "st-sleep", 0], [32, "h0", "", 0], [64, "w0", "", 0], [5, "f0", "st-mute", 1], [3, "m0", "st-sleep", 0], [6, "z0", "st-sleep", 1], [33, "h0", "st-mute", 0], [65, "w0", "st-mute", 0], [68, "w0", "", 1], [36, "h0", "", 1], [8, "f0", "st-fear", 0], [16, "f0", "st-berserk", 0]]) assert.deepEqual(await at(st), { own, ours, hat: false, purple: !!purple, at: clean.at }, `status ${st}`);
  // Every member's own, and one that isn't in the pack leaves the face.
  const each = () => page.evaluate(() => { const i = document.createElement("i"), box = document.querySelector(".lv-party .who"), art = getComputedStyle(document.documentElement), out = {}; box.append(i);
    for (const [st, k] of [["mute", "m"], ["sleep", "z"], ["mushroom", "h"], ["scarecrow", "w"]]) for (let n = 0; n < 5; n++) { i.className = `px px${n} st-${st}`; const b = getComputedStyle(i).backgroundImage.replace(/"/g, ""); out[k + n] = ["f", "m", "z", "h", "w"].map(x => x + n).find(x => art.getPropertyValue(`--art-${x}`) === b) || null; } i.remove(); return out; });
  for (const [k, v] of Object.entries(await each())) assert.equal(v, k);
  await page.evaluate(() => document.documentElement.style.removeProperty("--art-w3")); assert.equal((await each()).w3, "f3");
  assert.deepEqual(errors, []); await ctx.close();
});

await test("live tab: every warning fits the Thor's bottom screen with room to spare", async () => {
  for (const dsf of [2, 2.625, 3]) for (const [w, h] of [[1240, 1080], [1080, 1240]]) {
    const state = freshState(), b = { asked: [], ra: RPG, game: { flags: [], boxes: 0, chests: [] } }, width = Math.floor(w / dsf), height = Math.floor(h / dsf), at = `${w}x${h} at ${dsf}x`;
    const { page, errors, ctx } = await open("companion.html", width, { height, dsf, init: connected, routes: (page) => rpgPage(page, state, b) });
    await page.waitForSelector("#warn .warn");
    ok(await page.evaluate(() => [...document.querySelectorAll(".tabs button")].every(b => b.scrollWidth <= b.clientWidth && b.scrollHeight <= b.clientHeight + 3)), `a tab's name doesn't fit at ${at}`);
    const worst = await page.evaluate(() => { let most = 0; const el = document.querySelector("#warn"), was = GTSmrpg.warn;
      for (const x of GTSmrpg.MISS) for (const level of ["soon", "now"]) { GTSmrpg.warn = () => [{ a: "x" + level, t: x.t || x.a, level, before: level === "now" ? x.last : x.next || x.last, how: x.how + (x.not ? ` One save gets this or ${x.not}, not both.` : ""), maybe: true, ways: x.ways }, { a: "y", t: "y", level, before: "y", how: "y" }]; paintWarn(); most = Math.max(most, el.querySelector(".warn").getBoundingClientRect().bottom); }
      GTSmrpg.warn = was; return { most, h: innerHeight, wide: document.documentElement.scrollWidth > innerWidth }; });
    ok(worst.most <= worst.h * 0.85 && !worst.wide, `a warning fills the screen at ${at} (${Math.round(worst.most)} of ${worst.h})`);
    if (dsf !== 2) await shot(page, `warn-${w}x${h}-${dsf}`);
    assert.deepEqual(errors, []);
    await ctx.close();
  }
});

await test("live tab: fits the Thor's bottom screen in the field and in a battle", async () => {
  for (const dsf of [2, 2.625, 3]) for (const [w, h] of [[1240, 1080], [1080, 1240]]) for (const game of [{}, { battle: 1, foes: [[6, 5, 16], [6, 9, 16], [255, 4000, 4096]] }]) {
    const state = freshState(), b = { asked: [], ra: RPG, game }, width = Math.floor(w / dsf), height = Math.floor(h / dsf), at = `${w}x${h} at ${dsf}x${game.battle ? ", battle" : ""}`;
    const { page, errors, ctx } = await open("companion.html", width, { height, dsf, init: connected, routes: (page) => rpgPage(page, state, b) });
    await page.waitForSelector("#live .lv-p");
    ok(await noSideScroll(page), `sideways scroll at ${at}`);
    const fit = await page.evaluate(() => ({ h: innerHeight, party: Math.max(...[...document.querySelectorAll(".lv-party:not(.rest) .lv-p")].map(x => x.getBoundingClientRect().bottom)), goal: (document.querySelector(".lv-g .bar") || document.querySelector(".lv-p")).getBoundingClientRect().bottom,
      small: [...document.querySelectorAll("#live button")].filter(x => x.offsetHeight < 34).length }));
    ok(fit.goal <= fit.h, `the first goal is cut off at ${at}`); assert.equal(fit.small, 0, `tiny buttons at ${at}`);
    if (game.battle) ok(fit.party <= fit.h, `the party is cut off in a battle at ${at} (${Math.round(fit.party)} of ${fit.h})`);
    if (dsf === 2.625) await shot(page, `live-${w}x${h}${game.battle ? "-battle" : ""}`);
    assert.deepEqual(errors, []);
    await ctx.close();
  }
});

// The four timed games, with the bytes that tell them apart. What the numbers mean is live-games.test.mjs's business.
await test("live tab: a timed game takes over, fits the Thor's bottom screen, and is gone when it can't be read", async () => {
  const two = (v) => [v & 255, v >> 8], T = { fall: { raw: [[0x3C0, [0x77]], [0x222DA, [5, 7]], [0x23043, [6]], [0x23079, [0x30]], [0x2302A, [13]], [0x230B3, [65]], [0xC2, two(26 * 16 + 10 + 3225)]] },
    barrels: { raw: [[0x3C0, [0x3B]], [0x23044, [8]], [0x2302A, [45]], [0x230B3, [65]], [0xC2, two(500)]] }, cart: { music: 0x23, raw: [[0xA00, [0, 1]], [0xA09, two(916)], [0xA0F, two(312)], [0xA12, two(212)], [0xA14, [2]], [0xA18, [64]]] },
    flat: { music: 0x23, raw: [[0xA00, [0, 2]], [0xA09, two(2913)], [0xA5D, two(700)], [0xA14, [2]], [0xA18, [64]]] }, thump: { raw: [[0x3C0, [0x30]], [0x64, [1, 0, 0x35, 0]], [0x23044, [0x40]], [0x23024, [8]], [0x23026, [22]]] } };
  const state = freshState(), field = { boxes: 0, chests: [] }, b = { asked: [], ra: RPG, game: field }, { page, errors, ctx } = await open("companion.html", 538, { height: 468, init: connected, routes: (page) => rpgPage(page, state, b) });
  for (const height of [468, 412]) { await page.setViewportSize({ width: 538, height }); for (const [n, game] of Object.entries(T)) {
    b.game = field; await page.waitForSelector("#live .lv-goals"); b.game = game; const sel = { flat: ".lv-mini.flat", thump: ".lv-thump" }[n] || `.lv-mini.${n}`; await page.waitForSelector(sel);
    ok(await page.locator(".lv-party, .lv-art").count() === 0, `${n}: something else is up too`); ok(await noSideScroll(page), `${n}: sideways scroll`);
    const end = await page.evaluate((sel) => document.querySelector(sel).getBoundingClientRect().bottom, sel); ok(end <= height + 4, `${n}: ends at ${end} of ${height}`); if (height === 468) await shot(page, `live-timed-${n}`);
  } }
  assert.equal(JSON.stringify(await page.evaluate(() => { remember(true); const s = JSON.parse(localStorage.getItem("gt_left_off"))[471].s; return [!!rt.state.mini, s.mini, s.quick]; })), "[true,null,false]", "saved as where he left off");
  await page.emulateMedia({ reducedMotion: "reduce" }); b.game = field; await page.waitForSelector("#live .lv-goals"); b.game = T.barrels; await page.waitForSelector(".lv-road .current"); assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector(".lv-road .current")).animationName), "none");
  b.game = field; await page.waitForSelector("#live .lv-goals"); b.game = T.fall; await page.waitForSelector(".lv-mini.fall");   // every river line in the page's own fonts: one line each
  const long = await page.evaluate(async () => { await document.fonts.ready; const g = rt.state.mini, box = document.querySelector(".lv-mini").parentElement, bad = []; const all = [[2, 4, []], [400, 60, [4, 14, 22, 31]], [100, 30, [4, 14, 22, 31]]].flatMap(([x, y, open]) => Array.from({ length: 37 }, (_, i) => ({ ...g, next: i < 36 ? i : -1, x, y, scroll: y * 16, open, gone: 3, confirmed: true })));
    for (let lap = 1; lap < 5; lap++) for (let at = 0; at < 1020; at += 30) all.push({ k: "barrels", lap, at, coins: 88 }); for (const v of all) { box.innerHTML = GTSmrpgMini.view(v); for (const el of box.querySelectorAll(".lv-say,.lv-line p b")) { const r = document.createRange(); r.selectNodeContents(el); if (new Set([...r.getClientRects()].map(q => Math.round(q.top))).size !== 1) bad.push(el.textContent); } } return [...new Set(bad)]; });
  assert.deepEqual(long, [], "wraps on the Thor");
  b.game = field; await page.waitForSelector("#live .lv-goals"); b.game = T.barrels; await page.waitForSelector(".lv-mini.barrels");
  b.dark = true; await page.waitForSelector(".lv-mini", { state: "detached", timeout: 4000 }); b.dark = false; await page.waitForSelector(".lv-mini"); b.down = true; await page.waitForSelector(".lv-mini", { state: "detached", timeout: 7000 });
  assert.deepEqual(errors, []); await ctx.close();
});

await test("second screen: a guide leads with the next step and what's worth grabbing on the way", async () => {
  const card = (n, over = {}) => ({ n, r: "Do " + n, nudge: "Nudge " + n, hint: "Hint " + n, full: ["Full " + n], ...over });
  const hunt = { id: 9103, made: "2026-12-22", sources: ["A"], beat: { grab: ["Quick One"], parts: [{ t: "One", d: "d", a: [card("Find the door"), card("Beat the boss", { ach: "Boss Down", flag: "Save first." }), card("See the credits")] }] },
    parts: [{ t: "All", d: "d", a: [card("Quick One"), card("Boss Down"), card("The Grind")] }] };
  const game = { id: 9103, t: "Route Test", p: "steam", s: "playing", achCount: [1, 4], achPct: 25, casual: false, mastery: null };
  const row = { src: "steam", ref: 1, at: "2026-12-22", n: [1, 4], left: [{ n: "The Grind", d: "g", pct: 80 }, { n: "Quick One", d: "q", pct: 74, h: 1 }, { n: "Boss Down", d: "b", pct: 60 }] };
  for (const [name, h, g] of [["both routes", hunt, game], ["credits only", { ...hunt, parts: undefined, beat: { parts: hunt.beat.parts } }, game], ["going for 100%", hunt, { ...game, mastery: "in-progress" }]]) {
    const { page, errors, ctx } = await open("companion.html", THOR.width, { height: THOR.height, routes: async (page) => {
      await companionWorker(freshState())(page);
      for (const [f, json] of [["games.json", [g]], ["hunts.json", { hunts: [h] }], ["ach-locked.json", { games: { 9103: row } }], ["achievements-log.json", { unlocks: [] }]]) await page.route(`**/${f}*`, r => r.fulfill({ json })); } });
    await page.waitForSelector("#next .a");
    const next = () => page.innerText("#next h3"), titles = () => page.locator("#list h3").allInnerTexts();
    ok(await noSideScroll(page), "sideways scroll: " + name);
    ok(await page.evaluate(() => document.querySelector("#next .a").getBoundingClientRect().bottom <= innerHeight), "the next step isn't all on screen: " + name);
    if (name === "going for 100%") {
      assert.equal(await next(), "Quick One");
      ok(!await page.locator("#next >> text=Nudge Quick One").isVisible(), "a hidden achievement's nudge is showing");
      ok(await page.locator("#next [data-tick]").count() === 0 && await page.locator('[data-only="2"]').count() === 0, "the credits route shows while going for 100%");
      assert.deepEqual(await titles(), ["The Grind", "Quick One", "Boss Down"]);
    } else {
      assert.equal(await next(), "Find the door");
      assert.match(await page.innerText("#next .lab"), /0 of 3 steps done/);
      await page.click('#next [data-tick="done"]');
      assert.equal(await next(), "Beat the boss");
      ok(/Save first/.test(await page.innerText("#next")) && !await page.locator("text=Full Beat the boss").isVisible(), "no warning, or the answer is showing");
      assert.deepEqual(await page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem("gt_hunts")).ticks)), ["9103:beat:findthedoor"]);
      if (name === "both routes") {
        await shot(page, "next-step");
        // The Hunts tab open on the same device: neither tab's ticks wipe out the other's.
        const tab = await ctx.newPage();
        for (const [f, json] of [["games.json", [g]], ["hunts.json", { hunts: [h] }], ["ach-locked.json", { games: { 9103: row } }], ["achievements-log.json", { unlocks: [] }]]) await tab.route(`**/${f}*`, r => r.fulfill({ json }));
        await tab.goto(new URL("index.html#/hunts", page.url()).href);
        await tab.waitForSelector('[data-hunt="9103"] .hn-card');
        await page.click('#next [data-tick="done"]');
        await tab.waitForFunction(() => /2 of 3 steps/.test(document.querySelector('[data-hunt="9103"] .hn-count').textContent));
        await tab.locator('[data-hunt="9103"] .hn-card').filter({ hasText: "Do Quick One" }).locator(".hn-tick").click();
        assert.deepEqual(await page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem("gt_hunts")).ticks).sort()), ["9103:beat:beattheboss", "9103:beat:findthedoor", "9103:quickone"]);
        await page.waitForFunction(() => Object.keys(Hunts.ticks()).length === 3);
        await page.click('#next [data-tick="undo"]');
        assert.equal(await next(), "Beat the boss");
        await tab.close();
        assert.deepEqual(await titles(), ["Quick One"]);
        await page.click('[data-only="0"]');
      } else {
        await page.click('#next [data-tick="undo"]');
        assert.equal(await next(), "Find the door");
      }
      assert.deepEqual(await titles(), ["The Grind", "Quick One", "Boss Down"]);
    }
    ok(await page.locator("button:visible").evaluateAll(bs => bs.every(b => b.offsetHeight >= 34)), "a tiny button: " + name);
    assert.deepEqual(errors, []);
    await ctx.close();
  }
});

// Majora's Mask is a journal: it's there with no game running, and the running game fills it in.
const majora = (() => {
  const src = readFileSync(join(ROOT, "scripts/majora.test.mjs"), "utf8");
  return new Function(src.slice(src.indexOf("export function majoraMemory"), src.indexOf("const answer =")).replace(/export /g, "") + "return { memory: majoraMemory };")();
})();
const N64 = { state: "PLAYING", system: "nintendo_64", game: "Legend of Zelda, The - Majora's Mask (USA)", crc: "b428d8a7" };
const fits = (page) => page.evaluate(() => [...document.querySelectorAll("#live button, #live summary, #plan button, #plan summary, .tabs button")].filter(x => x.offsetParent && x.getBoundingClientRect().height < 36).map(x => x.textContent.trim()));

await test("the journal: his own pictures go on from its Now tab, and it's the same journal with them", async () => {
  const { page, errors, ctx } = await open("companion.html#id=313", 538, { height: 468, routes: companionWorker(freshState()) });
  await page.waitForFunction(() => document.documentElement.dataset.look === "majora"); await page.click("#t-live"); assert.match(await page.innerText('[data-live="art"]'), /^Add/);
  const art = await page.evaluate(() => Object.fromEntries(Object.entries(GTLive.games.find(g => g.look === "majora").whole()).map(([k, [w, h]]) => { const c = document.createElement("canvas"); c.width = w; c.height = h; const x = c.getContext("2d"); x.fillStyle = "#4a7"; x.fillRect(0, 0, w, h); return [k, [w, h, c.toDataURL()]]; })));
  await page.setInputFiles("#art-file", { name: "a.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify({ v: 1, ref: 10679, art })) });
  await page.waitForFunction(() => /ic/.test(document.documentElement.dataset.art || "") && /^Change/.test(document.querySelector('[data-live="art"]').textContent));
  await page.click("#t-book"); const pins = await page.evaluate(() => [...document.querySelectorAll(".mj-map button")].map(x => { const r = x.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; })); assert.equal(pins.length, 6);
  for (const [i, a] of pins.entries()) for (const b of pins.slice(i + 1)) ok(a[2] <= b[0] || b[2] <= a[0] || a[3] <= b[1] || b[3] <= a[1], "two places on the map overlap");
  await page.setViewportSize({ width: 360, height: 468 }); ok(!await page.isVisible(".mj-map") && await page.isVisible('.mj-reg button:has-text("Great Bay")'), "no way to pick a place on a narrow screen"); await page.setViewportSize({ width: 538, height: 468 });
  await page.click('.mj-map button:has-text("Great Bay")'); ok(await page.getAttribute('.mj-map button:has-text("Great Bay")', "aria-pressed") === "true"); await shot(page, "journal-map");
  await page.click("#t-bag"); assert.equal(await page.locator('[data-act="pick"]').count(), 24); await page.click('[aria-label^="Bunny Hood"]'); await page.click('.mj-item:has-text("Bunny Hood") .mj-tick'); await page.waitForSelector('.mj-tile.got[aria-label^="Bunny Hood"]'); await shot(page, "journal-tiles");
  for (const k of ["hearts", "fairies", "items", "temples"]) { await page.click(`[data-act="bag"][data-k="${k}"]`); assert.deepEqual(await fits(page), [], k); for (const width of [360, 538]) { await page.setViewportSize({ width, height: 468 }); ok(await noSideScroll(page), `sideways scroll in ${k} at ${width}`); } }
  await page.reload(); await page.waitForFunction(() => /ic/.test(document.documentElement.dataset.art || "")); assert.deepEqual(errors, []); await ctx.close();
});
await test("the journal: works locked, with no bridge and no network, and keeps what he ticks", async () => {
  const state = freshState(), { page, errors, ctx } = await open("companion.html#id=313", 538, { height: 468, routes: companionWorker(state) });
  await page.waitForFunction(() => document.documentElement.dataset.look === "majora");
  assert.deepEqual(await page.locator(".tabs button:visible").allInnerTexts(), ["Now", "Notebook", "Collections", "RA", "Notes"]);
  await page.click("#t-live"); ok(/What time is it/.test(await page.innerText("#live")), "it made up a time"); await shot(page, "journal-empty");
  await page.click('[data-act="day"][data-k="1"]'); for (let i = 0; i < 2; i++) await page.click('[data-act="hour"][data-k="180"]'); await page.click('[data-act="hour"][data-k="30"]');
  assert.match(await page.innerText(".mj-clock"), /Day 1 · 12:30 PM[\s\S]*Moon falls in 65h 30m[\s\S]*You/); await page.click(".mj-set summary"); await shot(page, "journal-now");
  ok(await page.evaluate(() => document.querySelector(".mj-ev").getBoundingClientRect().bottom <= innerHeight), "the first event is off the screen");
  await page.click("#t-book"); await page.click('[data-act="book"][data-k="kafei"]'); await shot(page, "journal-kafei"); await page.click('[data-act="book"][data-k="all"]');
  await page.click('.mj-ev:has-text("Raise the chicks") .mj-tick'); await page.click(".ev-grog summary"); ok(await page.isVisible(".ev-grog p"), "the steps didn't open");
  await page.evaluate(() => scrollTo(0, 900)); await page.waitForTimeout(100);
  const top = await page.evaluate(() => [document.querySelector(".mj-clock").getBoundingClientRect().top, document.querySelector(".head").getBoundingClientRect().bottom]); ok(Math.abs(top[0] - top[1]) < 2, `the clock left the screen: ${top}`);
  await shot(page, "journal-book");
  await page.click("#t-bag"); await page.click('.mj-item:has-text("Bunny Hood") .mj-tick'); await shot(page, "journal-masks");
  for (const k of ["hearts", "fairies", "items", "temples"]) { await page.click(`[data-act="bag"][data-k="${k}"]`); ok(await noSideScroll(page), `sideways scroll in ${k}`); assert.deepEqual(await fits(page), [], k); await shot(page, "journal-" + k); }
  await page.click("#t-todo"); ok(/isn’t known until/.test(await page.innerText("#plan")), "claimed to know what's earned"); assert.deepEqual(await fits(page), []); await shot(page, "journal-ra");
  await page.click('[data-act="preset"][data-k="three"]'); await page.click(".c-the-three-day-challenge-100 summary"); await page.waitForTimeout(100); await shot(page, "journal-three"); await page.click('[data-act="preset"][data-k="full"]');
  // No network at all: the page, the guide and his ticks are all on the device.
  await page.evaluate(async () => { await navigator.serviceWorker.register("sw.js"); await navigator.serviceWorker.ready; }); await page.waitForFunction(() => !!navigator.serviceWorker.controller); await page.reload(); await page.waitForSelector("#plan .mj-plan");
  serverDown = true;
  try { await page.reload(); await page.click("#t-bag"); await page.click('[data-act="bag"][data-k="masks"]'); ok(await page.getAttribute('.mj-item:has-text("Bunny Hood") .mj-tick', "aria-pressed") === "true", "a tick was lost"); assert.match(await page.innerText(".mj-clock"), /Day 1 · 12:30 PM/); }
  finally { serverDown = false; }
  assert.deepEqual(state.asked, []); assert.deepEqual(errors, []); await ctx.close();
});

await test("the journal, live: the clock runs, quiet means last seen, a new cycle clears, and Mario RPG is as it was", async () => {
  const state = freshState(), b = { asked: [], ra: N64, memory: majora.memory, game: { day: 1, at: "13:50", masks: [2, 14], scene: 0x6C, week: [[75, 16]] } };
  const { page, errors, ctx } = await open("companion.html", 538, { height: 468, init: connected, routes: (page) => rpgPage(page, state, b) });
  const says = (sel, re) => page.waitForFunction(([s, r]) => new RegExp(r).test((document.querySelector(s) || {}).innerText || ""), [sel, re.source], { timeout: 12000 });
  await says(".mj-clock", /Day 1 · 1:50 PM[\s\S]*Live/); await says("#live", /South Clock Town\s+Link/); await page.waitForTimeout(300); await shot(page, "journal-live");
  await page.click(".mj-ev .mj-more summary"); const fold = await page.getAttribute(".mj-ev .mj-more[open]", "class"); b.game = { ...b.game, at: "14:10" }; await says(".mj-clock", /2:10 PM/); ok(await page.locator(`[class="${fold}"][open]`).count(), "a fold shut by itself");
  await page.click("#t-bag"); ok(await page.isDisabled('.mj-item:has-text("Blast Mask") .mj-tick'), "what the game says can be unticked"); ok(await page.isDisabled('.mj-item:has-text("Stone Mask") .mj-tick'), "a tick would argue with the game");
  b.game = { day: 2, at: "15:00", scene: 0x1E, form: 1, masks: [2, 14], dungeon: [0, 5, 0, 0], fairies: [0, 6, 0, 0] }; await page.click("#t-live"); await says("#live", /Snowhead Temple\s+Goron Link[\s\S]*You are here[\s\S]*6 of 15 fairies/); await shot(page, "journal-temple");
  b.down = true; await says(".mj-clock", /Last seen/); await shot(page, "journal-quiet"); b.down = false; await says(".mj-clock", /Live/);
  b.game = { day: 1, at: "6:02", resets: 2, masks: [2, 14] }; await says(".mj-clock", /Day 1 · 6:02 AM/);
  ok(b.asked.every(q => /^\/v1\/(status$|read\?r=)/.test(q)), "asked the bridge for something else"); ok(await noSideScroll(page), "sideways scroll");
  await page.click("#t-book"); b.memory = undefined; b.ra = RPG; b.game = {}; await page.waitForFunction(() => document.documentElement.dataset.look === "smrpg", null, { timeout: 12000 });
  assert.deepEqual(await page.locator(".tabs button:visible").allInnerTexts(), ["Live", "Achievements", "Notes"]); ok(!await page.locator(".mj").count() && !(await page.innerHTML("#plan")), "the journal stayed on another game's page");
  assert.deepEqual(errors, []); await ctx.close();
});

await test("the journal warns before what one save can lose for good, on every tab, and once more for another save", async () => {
  const state = freshState(), b = { asked: [], ra: N64, memory: majora.memory, game: { resets: 0, day: 1, form: 3, scene: 0x6C } };
  const { page, errors, ctx } = await open("companion.html", 538, { height: 468, init: connected, routes: (page) => rpgPage(page, state, b) });
  const card = (re) => page.waitForFunction(r => new RegExp(r, "i").test(document.querySelector("#warn").innerText), re, { timeout: 12000 }), none = () => page.waitForFunction(() => !document.querySelector("#warn .warn"), null, { timeout: 12000 });
  await page.waitForSelector(".mj-risk"); assert.match(await page.innerText("#live"), /Nothing can be lost during the opening/); ok(!await page.locator("#warn .warn").count(), "warned during the opening");
  b.game = { resets: 1, day: 1, at: "7:00", scene: 0x6C }; await card("Coming up[\\s\\S]*Before you use the Bombers"); await page.waitForTimeout(300); await shot(page, "journal-warn-soon");
  for (const t of ["book", "bag", "todo", "notes", "live"]) { await page.click("#t-" + t); ok(await page.isVisible("#warn .warn"), "no warning on the tab " + t); ok(await noSideScroll(page), t); }
  await page.click("#warn [data-heard]"); await card("Before your next Song of Time"); await page.click("#warn [data-heard]"); await none(); assert.equal(await page.locator("#heard button").count(), 2);
  await page.evaluate(() => scrollTo(0, 9999)); await page.waitForTimeout(100);
  const under = () => page.evaluate(() => Math.abs(document.querySelector(".mj-clock").getBoundingClientRect().top - document.querySelector(".head").getBoundingClientRect().bottom)); ok(await under() < 2, "the clock hangs where the warning was"); await shot(page, "journal-risk"); await page.reload(); await page.waitForSelector("#heard button"); ok(!await page.locator("#warn .warn").count(), "a reload forgot Got it");
  b.game = { ...b.game, scene: 0x26 }; await card("Last chance[\\s\\S]*walk out to East Clock Town"); await page.waitForTimeout(300); await page.evaluate(() => scrollTo(0, 9999)); await page.waitForTimeout(100); ok(await under() < 2, "the clock is behind the warning"); await shot(page, "journal-warn-now"); ok(await noSideScroll(page), "sideways scroll");
  b.game = { ...b.game, scene: 0x6C, quest: [12, 18] }; await none(); b.game = { resets: 1, day: 1, at: "7:00", scene: 0x6C, file: 2 }; await card("Before you use the Bombers");
  assert.deepEqual(errors, []); await ctx.close();
});

await test("the journal fits the Thor at any scaling", async () => {
  for (const [w, h] of [[413, 250], [413, 360], [472, 411], [538, 358], [620, 540], [360, 620]]) {
    const { page, errors, ctx } = await open("companion.html#id=313", w, { height: h, routes: companionWorker(freshState()) });
    await page.waitForFunction(() => document.documentElement.dataset.look === "majora");
    for (const t of ["live", "book", "bag", "todo"]) { await page.click("#t-" + t); ok(await noSideScroll(page), `sideways scroll, ${t} at ${w}`); }
    ok(await page.evaluate(() => [...document.querySelectorAll(".tabs button")].every(x => x.scrollWidth <= x.clientWidth + 1)), `a tab's name is cut at ${w}`);
    assert.deepEqual(errors, []); await ctx.close();
  }
});

await test("the game sheet links to the second screen and shows open notes", async () => {
  const g = { id: 7, t: "Fixture Quest", p: "ayn", s: "playing" }, state = freshState();
  state.doc.games[`id:${g.id}`] = { t: g.t, notes: [{ id: "n00000001", x: "Need the <hookshot>", at: "2026-12-01T00:00:00Z" }, { id: "n00000002", x: "Sorted", at: "2026-12-01T00:00:00Z", done: true }] };
  const { page, errors, ctx } = await open("index.html#/now", 390, { init: unlockedInit, routes: async (page) => {
    await companionWorker(state)(page); await page.route("**/games.json*", r => r.fulfill({ json: [g] })); } });
  await page.waitForSelector("#now .hero-card");
  await page.evaluate(id => openGame(id), g.id);
  await page.waitForSelector("text=Need the <hookshot>");
  ok(!await page.locator("#sheet >> text=Sorted").count(), "a sorted note still shows");
  await page.evaluate(() => FamilyAuth.locked());
  ok(!await page.locator("text=Need the <hookshot>").count(), "locking left the notes on screen");
  assert.equal(await page.getAttribute('#sheet a:has-text("Second screen")', "href"), `companion.html#id=${g.id}`);
  assert.deepEqual(errors, []);
  await ctx.close();
});

await browser.close();
server.close();
other.close();
console.log(`\n${pass}/${pass + fail} passing`);
process.exit(fail ? 1 : 0);
