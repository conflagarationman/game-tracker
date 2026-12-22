// approve.html in a real browser at phone width: the approve and don't-save taps, a cancelled Face ID,
// a double tap, a request that expires while it's open, a second request opened over the first, and the look.
//
// Nothing is written anywhere: every request is answered here (the site from this folder, GitHub and the
// Worker from memory) and Face ID is a stand-in. The real signature check is worker/auth.test.mjs's job.
//
//   npm i --no-save playwright@1.56.1 && npx playwright install chromium
//   node scripts/approve.browser.mjs
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const ROOT = fileURLToPath(new URL("..", import.meta.url));
const SITE = "https://family-holocron.pages.dev/game-tracker/";      // Face ID only works on this address
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".webmanifest": "application/manifest+json", ".png": "image/png" };
const OPEN = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*" };
const GAMES = [{ id: 5, t: "Hades", p: "steam", s: "playing", r: 0, cy: null, cm: null, note: null }, { id: 6, t: "Celeste", p: "switch", s: "soon", r: 0, cy: null, cm: null, note: null }];

let nonce = 0;
const link = (o) => "approve.html#" + Buffer.from(JSON.stringify({ v: 1, at: Math.floor(Date.now() / 1000) - 5, n: `request-${++nonce}`, ...o })).toString("base64url");
const rate = (id, r) => link({ id, was: { r: 0 }, set: { r } });

let pass = 0, fail = 0;
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
async function test(name, path, fn, { width = 390 } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height: 780 }, hasTouch: true, isMobile: true });
  try {
    const page = await ctx.newPage();
    const s = { page, writes: [], errors: [], games: structuredClone(GAMES), holdGames: null };
    page.on("pageerror", e => s.errors.push(e.message));
    await page.route("**/*", async route => {
      const req = route.request(), url = new URL(req.url());
      const json = (body) => route.fulfill({ status: 200, contentType: "application/json", headers: OPEN, body: JSON.stringify(body) });
      if (url.href.startsWith(SITE)) {
        const file = url.pathname.slice(new URL(SITE).pathname.length);
        const body = await readFile(join(ROOT, file)).catch(() => null);
        return body ? route.fulfill({ status: 200, contentType: TYPES[extname(file)] || "text/plain", body }) : route.fulfill({ status: 404, body: "" });
      }
      if (url.hostname === "api.github.com") {
        const now = structuredClone(s.games);
        if (s.holdGames) await s.holdGames;
        return json(now);
      }
      if (/workers\.dev$/.test(url.hostname)) {
        if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: OPEN });
        if (url.pathname === "/auth/login/options") return json({ challenge: "c", rpId: "family-holocron.pages.dev" });
        if (url.pathname === "/auth/login/verify") return json({ session: "test", sites: ["games"] });
        if (url.pathname === "/auth/me") return json({ sites: ["games"] });
        const body = JSON.parse(req.postData());
        s.writes.push([url.pathname, body]);
        s.games = s.games.map(g => g.id === body.id ? { ...g, ...body } : g);
        return json({ ok: true });
      }
      if (/^fonts\.(googleapis|gstatic)\.com$/.test(url.hostname)) return route.continue();
      return route.abort();
    });
    // Face ID: `faces` counts the prompts; `face` is what the next one answers ("yes", "no", or a promise to wait for).
    await page.addInitScript(() => {
      window.faces = 0; window.face = "yes";
      const bytes = () => new Uint8Array([1, 2, 3]).buffer;
      window.PublicKeyCredential = window.PublicKeyCredential || function () {};
      Object.defineProperty(navigator, "credentials", { value: { create() {}, get: async () => {
        window.faces++;
        if (await window.face === "no") throw new DOMException("cancelled", "NotAllowedError");
        return { rawId: bytes(), response: { clientDataJSON: bytes(), authenticatorData: bytes(), signature: bytes() } };
      } } });
    });
    s.title = (t) => page.waitForFunction(t => document.getElementById("title").textContent === t, t, { timeout: 5000 });
    s.msg = (t) => page.waitForFunction(t => document.getElementById("msg").textContent.includes(t), t, { timeout: 5000 });
    await page.goto(SITE + path);
    await fn(s);
    assert.deepEqual(s.errors, []);
    pass++; console.log(`PASS  ${name}`);
  } catch (e) { fail++; console.log(`FAIL  ${name}\n        ${String(e.message).split("\n").slice(0, 6).join("\n        ")}`); }
  finally { await ctx.close(); }
}

await test("approve saves what was shown, once", rate(5, 9), async ({ page, title, writes }) => {
  await title("Hades");
  assert.match(await page.innerText("#rows"), /Rating\s+unrated\s+9\/10/);
  assert.match(await page.innerText("#kick"), /request to change this game \(Steam\)/);
  await page.tap("#yes");
  await title("Saved");
  assert.deepEqual(writes, [["/games/edit", { id: 5, r: 9 }]]);
  await page.reload();
  await title("Already saved");
  await page.evaluate(() => localStorage.clear());        // the same link on another device
  await page.reload();
  await title("Nothing to approve");
  assert.equal(writes.length, 1);
});

await test("a cancelled Face ID saves nothing and can be tried again", rate(5, 9), async ({ page, title, msg, writes }) => {
  await title("Hades");
  await page.evaluate(() => { window.face = "no"; });
  await page.tap("#yes");
  await msg("Nothing was saved");
  assert.deepEqual(writes, []);
  await page.evaluate(() => { window.face = "yes"; });
  await page.tap("#yes");
  await title("Saved");
  assert.equal(writes.length, 1);
});

await test("a double tap asks for one face and saves once", rate(5, 9), async ({ page, title, writes }) => {
  await title("Hades");
  await page.evaluate(() => { const b = document.getElementById("yes"); b.click(); b.click(); });
  await title("Saved");
  assert.equal(await page.evaluate(() => window.faces), 1);
  assert.equal(writes.length, 1);
});

await test("don't save saves nothing, and stays that way", rate(5, 9), async ({ page, title, writes }) => {
  await title("Hades");
  await page.tap("#no");
  await title("Not saved");
  await page.reload();
  await title("Not saved");
  assert.equal(await page.evaluate(() => window.faces), 0);
  assert.deepEqual(writes, []);
});

await test("a request that expires while it's open can't be approved", rate(5, 9), async ({ page, title, msg, writes }) => {
  await title("Hades");
  await page.evaluate(() => { const now = Date.now; Date.now = () => now() + 25 * 3600e3; });
  await page.tap("#yes");
  await title("Nothing to approve");
  await msg("expired");
  assert.deepEqual(writes, []);
});

await test("a game that changes while the page is open isn't overwritten", rate(5, 9), async (s) => {
  await s.title("Hades");
  s.games[0].r = 7;
  await s.page.tap("#yes");
  await s.title("Nothing to approve");
  await s.msg("has changed");
  assert.deepEqual(s.writes, []);
});

await test("a second request opened while the first still loads is the one that's shown and saved", "index-missing.html", async (s) => {
  let release;
  s.holdGames = new Promise(r => { release = r; });
  await s.page.goto(SITE + rate(5, 9), { waitUntil: "commit" });
  await s.page.waitForFunction(() => typeof start === "function");
  await s.page.evaluate(h => { location.hash = h; }, rate(6, 8).split("#")[1]);
  s.holdGames = null;
  await s.title("Celeste");
  release();
  await s.page.waitForTimeout(300);
  assert.equal(await s.page.innerText("#title"), "Celeste");
  await s.page.tap("#yes");
  await s.title("Saved");
  assert.deepEqual(s.writes, [["/games/edit", { id: 6, r: 8 }]]);
});

await test("a second request opened during Face ID stops the first", rate(5, 9), async ({ page, title, writes }) => {
  await title("Hades");
  await page.evaluate(() => { window.face = new Promise(r => { window.answerFace = r; }); });
  await page.tap("#yes");
  await page.waitForFunction(() => window.faces === 1);
  await page.evaluate(h => { location.hash = h; }, rate(6, 8).split("#")[1]);
  await title("Celeste");
  await page.evaluate(() => window.answerFace("yes"));
  await page.waitForTimeout(300);
  assert.deepEqual(writes, []);
  assert.equal(await page.innerText("#title"), "Celeste");
  assert.equal(await page.isEnabled("#yes"), true);
});

for (const width of [320, 390]) await test(`fits a ${width}px phone, with one way to unlock`, link({ id: 5, was: { note: null, r: 0 }, set: { note: "Averyveryverylongword".repeat(12), r: 10 } }), async ({ page, title }) => {
  await title("Hades");
  await page.evaluate(() => document.fonts.ready);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, "sideways scroll");
  assert.equal(await page.locator(".fh-pill").isVisible(), false);
  assert.ok((await page.locator("#yes").boundingBox()).height >= 44);
  assert.ok(await page.evaluate(() => [...document.fonts].some(f => /Cinzel/.test(f.family))), "the heading font is asked for");
}, { width });

await browser.close();
console.log(`\n${pass}/${pass + fail} passing`);
if (fail) process.exit(1);
