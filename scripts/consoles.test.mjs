// Console hours and trophies (consoles.mjs), offline with stubbed PSN fetches.
import { psnDurationHours, psnAccessToken, psnTitles, applyPsnTitles, syncPsn,
  applyPsnTrophies, syncPsnTrophies, applySwitchPlay } from "./consoles.mjs";
import { appendLedgerDay, psnUnlockRows, mergeUnlocks } from "./ledger.mjs";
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

const trophyTitle = (name, id, bronze, service = "trophy2") => ({
  trophyTitleName: name, npCommunicationId: id, npServiceName: service, progress: 90,
  definedTrophies: { bronze: 10, silver: 2, gold: 1, platinum: 1 }, earnedTrophies: { bronze },
});

await test("PSN trophies prefer the tracked platform and count DLC even after platinum", () => {
  const name = "God of War Ragnarök™";
  const ps4 = trophyTitle(name, "A", 8, "trophy"), ps5 = trophyTitle(name, "B", 2);
  ps5.earnedTrophies = { bronze: 2, silver: 2, gold: 1, platinum: 1 };
  const games = ["ps5", "ps4", "steam"].map(p => ({ p, t: "God of War Ragnarok", mastery: null }));
  const titles = [ps4, ps5, trophyTitle(name, "C", 1)];
  const { changed, matched } = applyPsnTrophies(games, titles);
  assert.equal(changed, 2);
  assert.deepEqual(matched, [{ game: games[0], title: ps5 }, { game: games[1], title: ps4 }]);
  assert.deepEqual(games[0].achCount, [6, 14]);
  assert.equal(games[0].achPct, 43);
  assert.equal(games[0].mastery, "platinum");
  assert.equal(games[1].mastery, null);
  assert.equal(games[2].achCount, undefined);
  assert.equal(applyPsnTrophies(games, titles).changed, 0);
  assert.equal(applyPsnTrophies([games[1]], titles.slice(1)).matched[0].title, ps5);
});

await test("a platinum promotes only unset or in-progress mastery and never gets downgraded", () => {
  const games = [null, "in-progress", "mastered", "100pct", "platinum"].map(mastery => ({ t: "A", p: "ps4", mastery }));
  const title = trophyTitle("A", "A", 7, "trophy");
  title.earnedTrophies.platinum = 1;
  applyPsnTrophies(games, [title]);
  title.earnedTrophies.platinum = 0;
  applyPsnTrophies(games, [title]);
  assert.deepEqual(games.map(g => g.mastery), ["platinum", "platinum", "mastered", "100pct", "platinum"]);
});

await test("missing trophy lists are logged only for played or active PS games", () => {
  const log = [];
  applyPsnTrophies(["playing", "done", "queue", "soon"].map(s => ({ p: "ps5", s, t: s, actualHours: s === "queue" ? 1 : null })), [], log);
  assert.deepEqual(log, ["playing", "done", "queue"].map(s => `PSN: no trophy list for "${s}"`));
});

const earnedTrophy = { trophyId: 0, earned: true, earnedDateTime: "2026-05-02T02:30:03.999Z", trophyType: "gold", trophyEarnedRate: "12.36" };
await test("PSN rows join by trophy id, keep UTC seconds and parse rarity only when present", () => {
  const defs = [2, 1, 0].map(trophyId => ({ trophyId, trophyName: "Win " + trophyId }));
  const rows = psnUnlockRows({ id: 7, t: "A" }, trophyTitle("A", "AAA", 1), defs,
    [earnedTrophy, { ...earnedTrophy, trophyId: 1, trophyEarnedRate: null }, { ...earnedTrophy, trophyId: 2, earned: false }]);
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[0], { src: "psn", id: 7, key: "psn:AAA:0", ts: Date.UTC(2026, 4, 2, 2, 30, 3) / 1000,
    name: "Win 0", game: "A", pct: 12.4, type: "gold" });
  assert.equal(rows[1].pct, null);
});

await test("one sign-in, paged trophy lists, detail failures isolated and completed lists skipped", async () => {
  const calls = stubPsn(), log = [], warnings = [];
  const games = ["A", "B", "C"].map((t, id) => ({ t, id, p: "ps4" }));
  games.push({ id: 3, t: "C", p: "ps5" }); // Both copies share one trophy list.
  const psn = await syncPsn(games, log, warnings, "cookie");
  assert.equal(psn.token, "tok");
  const base = "https://m.np.playstation.com/api/trophy/v1/";
  const details = [];
  globalThis.fetch = async (url, opts) => {
    assert.equal(opts.headers.Authorization, "Bearer tok");
    assert.ok(url.startsWith(base));
    const path = url.slice(base.length);
    if (path === "users/me/trophyTitles?limit=800&offset=0")
      return json({ trophyTitles: [trophyTitle("A", "X", 1), trophyTitle("B", "XX", 1)], nextOffset: 800 });
    if (path === "users/me/trophyTitles?limit=800&offset=800")
      return json({ trophyTitles: [trophyTitle("C", "Y", 1, "trophy")] });
    details.push(path);
    if (path.includes("/X/")) return json({}, 503);
    return json({ trophies: path.startsWith("users/me/") ? [earnedTrophy] : [{ trophyId: 0, trophyName: "Win" }] });
  };
  const logged = [{ key: "psn:XX:0", ts: 1 }];
  const rows = await syncPsnTrophies(games, psn.token, logged, log, warnings);
  assert.equal(calls.filter(url => url.includes("/authorize")).length, 1);
  assert.deepEqual(details, ["npCommunicationIds/X/trophyGroups/all/trophies?npServiceName=trophy2",
    "npCommunicationIds/Y/trophyGroups/all/trophies?npServiceName=trophy",
    "users/me/npCommunicationIds/Y/trophyGroups/all/trophies?npServiceName=trophy"]);
  assert.match(log.join(" "), /"A".*503/);
  assert.deepEqual(rows.map(r => r.key), ["psn:Y:0"]);
  assert.deepEqual(games[1].achCount, [1, 14]);
  details.length = 0;
  const merged = mergeUnlocks(logged, rows);
  assert.deepEqual(await syncPsnTrophies(games.slice(1), psn.token, merged.rows, log, warnings), []);
  assert.deepEqual(details, []);
  assert.equal(warnings.length, 1);
});

await test("expired trophy authorization warns and returns no rows", async () => {
  const log = [], warnings = [];
  globalThis.fetch = async () => json({}, 401);
  assert.deepEqual(await syncPsnTrophies([], "expired", [], log, warnings), []);
  assert.match(warnings[0], /^PS5 trophies not updated: .*401/);
  assert.match(log[0], /401/);
});

await test("a PS4 list used as a fallback never awards a PS5 record its platinum", () => {
  const game = { t: "A", p: "ps5", mastery: null };
  const ps4 = trophyTitle("A", "OLD", 7, "trophy");
  ps4.earnedTrophies.platinum = 1;
  applyPsnTrophies([game], [ps4]);
  assert.equal(game.mastery, null);
  assert.deepEqual(game.achCount, [8, 14]);
});

await test("a malformed trophy summary counts as zero instead of stopping the other games", () => {
  const games = [{ t: "Bad", p: "ps5" }, { t: "Good", p: "ps5" }];
  const bad = { trophyTitleName: "Bad", npCommunicationId: "B", npServiceName: "trophy2" };
  const { matched } = applyPsnTrophies(games, [bad, trophyTitle("Good", "G", 3)]);
  assert.deepEqual(matched.map(m => m.game.t), ["Good"], "a bad summary is not fetched for unlocks either");
  assert.equal(games[0].achCount, undefined, "a bad summary keeps whatever counts were stored");
  assert.deepEqual(games[1].achCount, [3, 14]);
});

await test("an unchanged list with an undated trophy is not fetched again every day", async () => {
  const games = [{ id: 1, t: "A", p: "ps5" }];
  const title = { ...trophyTitle("A", "X", 2), lastUpdatedDateTime: "2026-05-02T02:30:03Z" };
  const fetched = [];
  globalThis.fetch = async (url) => {
    if (url.includes("trophyTitles")) return json({ trophyTitles: [title] });
    fetched.push(url);
    return json({ trophies: [] });
  };
  const logged = [{ key: "psn:X:0", ts: Date.UTC(2026, 4, 2, 2, 30, 3) / 1000 }];
  await syncPsnTrophies(games, "tok", logged, [], []);
  assert.deepEqual(fetched, []);
  title.lastUpdatedDateTime = "2026-06-01T00:00:00Z";
  await syncPsnTrophies(games, "tok", logged, [], []);
  assert.equal(fetched.length, 2);
});

await test("a sign-in that expires mid-run warns once and stops fetching", async () => {
  const games = ["A", "B", "C"].map((t, id) => ({ id, t, p: "ps5" }));
  let details = 0;
  globalThis.fetch = async (url) => {
    if (url.includes("trophyTitles")) return json({ trophyTitles: ["A", "B", "C"].map(t => trophyTitle(t, t, 1)) });
    details++;
    return json({}, 401);
  };
  const log = [], warnings = [];
  assert.deepEqual(await syncPsnTrophies(games, "tok", [], log, warnings), []);
  assert.equal(details, 1);
  assert.equal(warnings.length, 1);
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
