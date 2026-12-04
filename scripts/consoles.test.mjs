// Console hours (consoles.mjs), offline: PSN's sign-in and game list are stubbed fetches.
import { psnDurationHours, psnAccessToken, psnTitles, applyPsnTitles, syncPsn, applySwitchPlay } from "./consoles.mjs";
import { appendLedgerDay } from "./ledger.mjs";
import assert from "node:assert/strict";

let pass = 0, fail = 0;
const test = async (name, fn) => {
  try { await fn(); pass++; console.log(`PASS  ${name}`); }
  catch (e) { fail++; console.log(`FAIL  ${name}\n        ${e.message}`); }
};
const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "Content-Type": "application/json" } });

await test("PSN durations read as hours", () => {
  assert.equal(psnDurationHours("PT1H30M"), 1.5);
  assert.equal(psnDurationHours("P1DT2H"), 26);
  assert.equal(Math.round(psnDurationHours("PT45M36S") * 100) / 100, 0.76);
  assert.equal(psnDurationHours(null), 0);
  assert.equal(psnDurationHours("garbage"), 0);
});

function stubPsn({ authOk = true, pages = [[{ name: "God of War Ragnarök", playDuration: "PT40H6M", lastPlayedDateTime: "2026-11-30T21:00:00Z" }]] } = {}) {
  const calls = [];
  globalThis.fetch = async (url, opts = {}) => {
    calls.push(String(url));
    if (String(url).includes("/authorize")) {
      assert.match(opts.headers.Cookie, /^npsso=/);
      return new Response(null, { status: 302, headers: authOk ? { Location: "com.scee.psxandroid.scecompcall://redirect/?code=v3.ABC&cid=x" } : { Location: "https://my.account.sony.com/sonyacct/signin" } });
    }
    if (String(url).includes("/token")) { assert.equal(opts.body.get("code"), "v3.ABC"); return json({ access_token: "tok" }); }
    if (String(url).includes("/gamelist/")) {
      assert.equal(opts.headers.Authorization, "Bearer tok");
      const off = Number(new URL(url).searchParams.get("offset"));
      const i = off / 200;
      return json({ titles: pages[i] || [], nextOffset: i + 1 < pages.length ? off + 200 : null });
    }
    throw new Error("unexpected fetch " + url);
  };
  return calls;
}

await test("PSN sign-in trades the cookie for a code, then a token", async () => {
  stubPsn();
  assert.equal(await psnAccessToken("cookie"), "tok");
});

await test("an expired PSN cookie says so instead of crashing", async () => {
  stubPsn({ authOk: false });
  await assert.rejects(psnAccessToken("old"), /expired/);
});

await test("the game list follows nextOffset across pages", async () => {
  stubPsn({ pages: [[{ name: "A" }], [{ name: "B" }], [{ name: "C" }]] });
  assert.deepEqual((await psnTitles("tok")).map(t => t.name), ["A", "B", "C"]);
});

await test("PSN hours land on tracked PS5 games by title; PS4 + PS5 copies add up", () => {
  const games = [{ id: 1, t: "God of War Ragnarok", p: "ps5", actualHours: null, lastPlayed: null },
    { id: 2, t: "Hades", p: "steam", actualHours: 5 }, { id: 3, t: "Astro Bot", p: "ps5", actualHours: null }];
  const n = applyPsnTitles(games, [
    { name: "God of War Ragnarök", playDuration: "PT30H", lastPlayedDateTime: "2026-11-01T00:00:00Z" },
    { name: "God of War Ragnarök", playDuration: "PT10H6M", lastPlayedDateTime: "2026-11-30T21:00:00Z" },
    { name: "Hades", playDuration: "PT99H" }]);
  assert.equal(games[0].actualHours, 40.1); assert.equal(games[0].lastPlayed, "2026-11-30");
  assert.equal(games[1].actualHours, 5, "a Steam game is never touched");
  assert.equal(games[2].actualHours, null, "unplayed stays empty");
  assert.equal(n, 2);
});

await test("syncPsn without a cookie skips quietly; a failure becomes a warning, not a crash", async () => {
  const log = [], warnings = [];
  assert.equal((await syncPsn([], log, warnings, "")).ok, false);
  assert.equal(warnings.length, 0);
  stubPsn({ authOk: false });
  assert.equal((await syncPsn([], log, warnings, "old")).ok, false);
  assert.match(warnings[0], /PS5 hours not updated/);
});

await test("Switch log minutes become trackedH on matching Switch games", () => {
  const games = [{ id: 7, t: "Kirby Air Riders", p: "switch2" }, { id: 8, t: "Kirby Air Riders", p: "steam" }];
  const log = [];
  applySwitchPlay(games, { days: { "2027-01-01": { "Kirby Air Riders": 45, "Mario Kart World": 30 }, "2027-01-02": { "KIRBY AIR RIDERS": 75 } } }, log);
  assert.equal(games[0].trackedH, 2);
  assert.equal(games[1].trackedH, undefined);
  assert.match(log.join("\n"), /mario kart world/);
});

await test("the ledger starts Switch games at 0, so their first day of play counts", () => {
  const SW = new Set(["switch", "switch2"]);
  const g = { id: 7, t: "Kirby", p: "switch2" }, ps = { id: 9, t: "Astro", p: "ps5" };
  let L = appendLedgerDay(null, [g, ps], "2027-01-01", { zeroFor: SW });
  assert.deepEqual(L.days["2027-01-01"], { 7: 0 }, "Switch game at 0; an unplayed PS5 game is left out");
  g.trackedH = 1.5;
  L = appendLedgerDay(L, [g, ps], "2027-01-02", { zeroFor: SW });
  assert.equal(L.days["2027-01-02"][7], 1.5);
  assert.deepEqual(appendLedgerDay(null, [{ id: 1, p: "switch" }], "2027-01-01").days["2027-01-01"], {}, "no zero rows before Switch logging exists");
});

console.log(`\n${pass}/${pass + fail} passing`);
process.exit(fail ? 1 : 0);
