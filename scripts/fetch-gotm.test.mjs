// Exercises the GOTM parsing and eligibility maths against a captured August 2026 post, with
// no network. Same plain-script shape as the other suites here: prints N/N and exits non-zero.
import assert from "node:assert/strict";
import {
  parseTitle, parsePreviousList, buildPicks, monthsLeft, monthIndex, toTag, mergeResult,
  fetchLatestGotmPost, assertNotBackwards, GOTM_HOSTS, ELIGIBLE_MONTHS, shouldFailRun, postFromInput,
} from "./fetch-gotm.mjs";

let pass = 0, fail = 0;
const test = async (name, fn) => {
  try { await fn(); pass++; console.log(`PASS  ${name}`); }
  catch (e) { fail++; console.log(`FAIL  ${name}\n        ${e.message}`); }
};

// Captured from the club's own August 2026 post. The RETIRED / LAST CHANCE markers below are
// the host's, which makes them an independent check on our derived eligibility: reproducing
// them from the 12-month rule alone proves the rule is right.
const TITLE = "August 2026 Game of the Month - Marvel vs. Capcom 2 (Dreamcast)";
const BODY = `Now, this sub is pretty focused on handhelds these days...

As always, you have up to a year to complete past Games of the Month for flair, which means that this month is your last chance to complete Age of Zombies for the PSP.

Useful links:
HowLongToBeat (~1 hour)
Retroachievements: Dreamcast PS2

Previous Games of the Month:
December 2024 - Super Mario World - RETIRED
January 2025 - Metroid Fusion - RETIRED
February 2025 - Metal Gear Solid - RETIRED
March 2025 - Streets of Rage 2 - RETIRED
April 2025 - Chrono Trigger - RETIRED
May 2025 - Mega Man X - RETIRED
June 2025 - Kirby's Dream Land 2 - RETIRED
July 2025 - Devil's Crush - RETIRED
August 2025 - Twisted Metal 2 - RETIRED
September 2025 - Age of Zombies - LAST CHANCE!
October 2025 - Castlevania: Symphony of the Night
November 2025 - Alien Hominid
December 2025 - The Legend of Zelda: A Link to the Past
January 2026 - Ducktales
February 2026 - 999
March 2026 - Sonic the Hedgehog 2
April 2026 - Advance Wars
May 2026 - Celeste
June 2026 - Tomb Raider`;

const NOW = "2026-08";

await test("parseTitle pulls month, game and platform out of the post title", () => {
  assert.deepEqual(parseTitle(TITLE), { month: "2026-08", game: "Marvel vs. Capcom 2", platform: "Dreamcast" });
  assert.deepEqual(parseTitle("March 2026 Game of the Month - Sonic the Hedgehog 2"),
    { month: "2026-03", game: "Sonic the Hedgehog 2", platform: null });
  assert.equal(parseTitle("Weekly discussion thread"), null, "unrelated posts must not match");
  assert.equal(parseTitle("Bogusmonth 2026 Game of the Month - Nope"), null, "an unreal month is not a pick");
});

// Captured from the club's September 2026 post. Starting this month the club alternates the
// usual by-committee title with a "Host Presents" format for months where a randomly-picked
// mod gets carte blanche — same club, same history block, different title shape.
const HOST_TITLE = "hbi2k Presents SEP '26 GotM - Civilization Revolution (DS)";

await test("parseTitle handles a 'MON 'YY GotM' title with no host prefix", () => {
  assert.deepEqual(parseTitle("OCT '26 GotM - Parasite Eve (PS1)"),
    { month: "2026-10", game: "Parasite Eve", platform: "PS1" });
});

await test("parseTitle also handles the alternating 'Host Presents MON 'YY GotM' format", () => {
  assert.deepEqual(parseTitle(HOST_TITLE), { month: "2026-09", game: "Civilization Revolution", platform: "DS" });
  assert.deepEqual(parseTitle("u/somehost Presents jan '27 gotm - Some Game"),
    { month: "2027-01", game: "Some Game", platform: null }, "case must not matter");
  assert.deepEqual(parseTitle("JAN '27 GotM - brunoxid0 presents Snatcher (Sega CD)"),
    { month: "2027-01", game: "Snatcher", platform: "Sega CD" }, "the host's name after the dash isn't part of the game");
  assert.equal(parseTitle("NOV '26 GotM - Linux_Assassin Presents: Bonk's Revenge (TG16)").game, "Bonk's Revenge");
  assert.equal(parseTitle("JAN '27 GotM - Disney Presents Test Game (GBA)").game, "Disney Presents Test Game", "one-word brand in a title stays");
  assert.equal(parseTitle("JAN '27 GotM - brunoxid0 presents (Sega CD)"), null, "a host with no game is no pick");
  assert.equal(parseTitle("JAN '27 GotM - brunoxid0 presents"), null);
  assert.equal(parseTitle("JAN '27 GotM - Dr. Seuss Presents Fox in Socks (GBA)").game, "Dr. Seuss Presents Fox in Socks", "a real title with the word keeps it");
  assert.equal(parseTitle("hbi2k Presents Bogusmonth '26 GotM - Nope"), null, "an unreal month is not a pick here either");
});

await test("parsePreviousList reads the whole history block", () => {
  const list = parsePreviousList(BODY);
  assert.equal(list.length, 19, `expected 19 previous picks, got ${list.length}`);
  assert.equal(list[0].month, "2024-12");
  assert.equal(list[0].game, "Super Mario World");
  assert.equal(list.at(-1).month, "2026-06");
  assert.equal(list.at(-1).game, "Tomb Raider");
});

await test("game titles containing hyphens, colons and digits survive parsing", () => {
  const list = parsePreviousList(BODY);
  const byMonth = Object.fromEntries(list.map(p => [p.month, p.game]));
  assert.equal(byMonth["2025-10"], "Castlevania: Symphony of the Night", "colon must not be eaten");
  assert.equal(byMonth["2025-12"], "The Legend of Zelda: A Link to the Past");
  assert.equal(byMonth["2026-02"], "999", "an all-digit title is still a title");
  assert.equal(byMonth["2025-09"], "Age of Zombies", "the LAST CHANCE marker must not stick to the name");
  assert.equal(byMonth["2025-08"], "Twisted Metal 2", "the RETIRED marker must not stick to the name");
});

await test("the list is not assumed contiguous — July 2026 is genuinely absent from it", () => {
  const list = parsePreviousList(BODY);
  assert.ok(!list.some(p => p.month === "2026-07"), "the club's own post skips July 2026");
  assert.ok(list.some(p => p.month === "2026-06"));
  const picks = buildPicks({ current: parseTitle(TITLE), previous: list }, NOW);
  assert.ok(!picks.some(p => p.month === "2026-07"), "a gap must not be invented to fill the hole");
});

await test("derived eligibility reproduces every RETIRED / LAST CHANCE marker in the post", () => {
  const list = parsePreviousList(BODY);
  const picks = buildPicks({ current: parseTitle(TITLE), previous: list }, NOW);
  const byMonth = Object.fromEntries(picks.map(p => [p.month, p]));
  for (const p of list) {
    const derived = byMonth[p.month];
    if (p.postedStatus === "RETIRED") {
      assert.equal(derived.retired, true, `${p.month} ${p.game}: post says RETIRED, we derived ${derived.monthsLeft} months left`);
    } else if (p.postedStatus === "LAST CHANCE") {
      assert.equal(derived.lastChance, true, `${p.month} ${p.game}: post says LAST CHANCE, we derived ${derived.monthsLeft}`);
      assert.equal(derived.retired, false);
    } else {
      assert.equal(derived.retired, false, `${p.month} ${p.game}: post lists it as live, we derived it retired`);
    }
  }
});

await test("months-left maths, including the boundaries the club's markers pin down", () => {
  assert.equal(ELIGIBLE_MONTHS, 12);
  assert.equal(monthsLeft("2025-08", "2026-08"), 0, "twelve months elapsed = retired");
  assert.equal(monthsLeft("2025-09", "2026-08"), 1, "eleven months elapsed = last chance");
  assert.equal(monthsLeft("2025-10", "2026-08"), 2);
  assert.equal(monthsLeft("2026-08", "2026-08"), 12, "the current pick has the full year");
  assert.equal(monthsLeft("2025-12", "2026-01"), 11, "arithmetic must cross the year boundary");
  assert.equal(monthsLeft("bogus", "2026-08"), null);
});

await test("toTag emits the games.json join key, and monthIndex round-trips", () => {
  assert.equal(toTag("2025-10"), "Oct 2025");
  assert.equal(toTag("2026-01"), "Jan 2026");
  assert.equal(toTag("bogus"), null);
  assert.equal(monthIndex("2026-08") - monthIndex("2025-08"), 12);
});

await test("the current pick is merged in and marked, not duplicated", () => {
  const picks = buildPicks({ current: parseTitle(TITLE), previous: parsePreviousList(BODY) }, NOW);
  const aug = picks.filter(p => p.month === "2026-08");
  assert.equal(aug.length, 1, "current month must not appear twice");
  assert.equal(aug[0].isCurrent, true);
  assert.equal(aug[0].game, "Marvel vs. Capcom 2");
  assert.equal(picks.filter(p => p.isCurrent).length, 1);
  assert.equal(picks.length, 20, "19 previous + the current one");
});

await test("markdown-linked entries keep their title and expose the permalink", () => {
  const list = parsePreviousList("Previous Games of the Month:\nOctober 2025 - [Castlevania: Symphony of the Night](https://reddit.com/r/SBCGaming/abc) - RETIRED");
  assert.equal(list[0].game, "Castlevania: Symphony of the Night", "link markup must not leak into the name");
  assert.equal(list[0].url, "https://reddit.com/r/SBCGaming/abc", "each pick links to its own post, the criteria authority");
});

await test("a failed fetch keeps the previous picks and records the error", () => {
  const good = { fetchedAt: "2026-08-01T13:00:00Z", sourceUrl: "https://x", current: { month: "2026-08" },
                 picks: [{ month: "2026-08", game: "Marvel vs. Capcom 2" }], error: null };
  const merged = mergeResult(good, null, "2026-09", new Error("reddit search -> 503"));
  assert.equal(merged.picks.length, 1, "a bad night must not empty the list");
  assert.equal(merged.picks[0].game, "Marvel vs. Capcom 2");
  assert.equal(merged.current.month, "2026-08", "the last known current pick is retained");
  assert.match(merged.error, /503/);
  assert.notEqual(merged.fetchedAt, good.fetchedAt, "the attempt is still stamped, so staleness shows");
});

await test("a failed first run degrades to an empty list rather than throwing", () => {
  const merged = mergeResult(null, null, "2026-08", new Error("arctic shift search \"GotM\" -> 503"));
  assert.deepEqual(merged.picks, []);
  assert.match(merged.error, /503/);
});

await test("a successful fetch clears a previously recorded error", () => {
  const stale = { fetchedAt: "old", sourceUrl: "https://old", picks: [{ month: "2026-07" }], error: "reddit search -> 503" };
  const merged = mergeResult(stale, { sourceUrl: "https://new", current: { month: "2026-08" }, picks: [{ month: "2026-08" }] }, "2026-08", null);
  assert.equal(merged.error, null);
  assert.equal(merged.sourceUrl, "https://new");
  assert.equal(merged.picks.length, 1);
});

await test("an outage is stamped once, survives more failures, and clears on success", () => {
  const down = Object.assign(new Error("500"), { outage: true }), t = "2026-12-21T00:00:00.000Z";
  assert.ok(Date.parse(mergeResult({ picks: [], error: null }, null, "2026-12", down).failingSince));
  const later = mergeResult({ picks: [], error: "500", failingSince: t }, null, "2026-12", down);
  assert.equal(later.failingSince, t);
  assert.equal(mergeResult(later, { current: null, picks: [] }, "2026-12", null).failingSince, null);
  assert.notEqual(mergeResult({ picks: [], error: null, failingSince: t }, null, "2026-12", down).failingSince, t, "an ended outage must not count");
  assert.equal(mergeResult({ picks: [], error: "500", fetchedAt: t }, null, "2026-12", down).failingSince, t, "a record from before this field");
  const ours = mergeResult(later, null, "2026-12", new Error("could not parse"));
  assert.equal(ours.failingSince, null, "our own failure is not an outage");
  assert.notEqual(mergeResult({ ...ours, fetchedAt: t }, null, "2026-12", down).failingSince, t, "a new outage starts now");
});

await test("only a short outage at the source keeps the run green", () => {
  const down = Object.assign(new Error("500"), { outage: true });
  const now = new Date("2026-12-24T00:00:00Z");
  assert.equal(shouldFailRun(null, null, now), false);
  assert.equal(shouldFailRun(down, "2026-12-22T00:00:00Z", now), false);
  assert.equal(shouldFailRun(down, "2026-12-21T00:00:00Z", now), true, "three days is long enough to say so");
  assert.equal(shouldFailRun(down, undefined, now), true, "no start date: say so rather than stay quiet for good");
  assert.equal(shouldFailRun(new Error("could not parse a pick"), "2026-12-24T00:00:00Z", now), true);
});

await test("an outage stays quiet while this month's pick is known, and speaks up 3 days into a month without one", () => {
  const down = Object.assign(new Error("500"), { outage: true });
  const since = "2026-12-22T22:02:30Z", dec = [{ month: "2026-11" }, { month: "2026-12" }];
  const red = (iso, picks = dec, err = down) => shouldFailRun(err, since, new Date(iso), picks);
  assert.equal(red("2026-12-31T20:00:00Z"), false, "December is known: nothing is missing");
  assert.equal(red("2027-01-02T20:00:00Z"), false, "January may simply not be posted yet");
  assert.equal(red("2027-01-04T00:00:00Z"), true, "January is really missing");
  assert.equal(red("2027-01-20T00:00:00Z", [...dec, { month: "2027-01" }]), false, "added by hand");
  assert.equal(red("2026-12-31T20:00:00Z", dec, new Error("could not parse a pick")), true, "ours to fix: always red");
  assert.equal(shouldFailRun(down, "2027-01-10T00:00:00Z", new Date("2027-01-11T00:00:00Z"), dec), false, "an outage that began mid-month gets its 3 days");
  assert.equal(red("2027-02-01T12:00:00Z"), true, "a new month doesn't quiet an outage that already cost January");
  assert.equal(red("2027-01-05T00:00:00Z", [...dec, { month: "2027-02" }]), true, "a later month doesn't stand in for this one");
});

// Arctic Shift stub: answers each title search from `byTitle`, recording what was asked.
const arcticStub = (byTitle, calls = []) => async (url) => {
  const u = new URL(String(url));
  assert.equal(u.hostname, "arctic-shift.photon-reddit.com");
  assert.equal(u.searchParams.get("subreddit"), "SBCGaming");
  // Keyed by the title searched, or "author:<name>" for a host lookup.
  const key = u.searchParams.get("title") ?? `author:${u.searchParams.get("author")}`;
  calls.push(key);
  let r = byTitle[key];
  if (typeof r === "function") r = r();
  if (r instanceof Response) return r;
  return new Response(JSON.stringify({ data: r || [] }), { status: 200 });
};

await test("an outage means every search failed in a way that passes, and nothing came back", async () => {
  const fails = (status) => () => new Response("{}", { status });
  const run = (byTitle, dflt) => fetchLatestGotmPost(async (url) => {
    const u = new URL(String(url)), key = u.searchParams.get("title") ?? `author:${u.searchParams.get("author")}`;
    return (byTitle[key] || dflt)();
  }, { retryDelayMs: 0 });
  await assert.rejects(run({}, fails(500)), e => e.outage === true);
  await assert.rejects(run({}, () => { throw new TypeError("fetch failed"); }), e => e.outage === true);
  await assert.rejects(run({}, fails(404)), e => e.outage === false, "a dead address is ours to fix");
  const odd = () => new Response(JSON.stringify({ data: [{ id: "x", title: "A format this can't read" }] }), { status: 200 });
  await assert.rejects(run({ "GotM": odd }, fails(500)), e => e.outage === false, "posts came back, unreadable");
  const none = () => new Response(JSON.stringify({ data: [] }), { status: 200 });
  await assert.rejects(run({ "GotM": none }, fails(500)), e => e.outage === false, "one search worked and found nothing");
  await assert.rejects(fetchLatestGotmPost(arcticStub({})), e => !e.outage);
});

await test("fetchLatestGotmPost needs no credentials and skips posts that aren't a pick", async () => {
  const calls = [];
  const post = await fetchLatestGotmPost(arcticStub({
    "Game of the Month": [
      { id: "b", title: "Game of the Month discussion thread", selftext: "", created_utc: 300 },
      { id: "a", title: "August 2026 Game of the Month - Marvel vs. Capcom 2 (Dreamcast)",
        selftext: "body", permalink: "/r/SBCGaming/comments/a/x/", created_utc: 200 },
    ],
  }, calls));
  assert.deepEqual(calls, [...GOTM_HOSTS.map(h => `author:${h}`), "Game of the Month", "GotM"],
    "host lookup first; with nothing from it, both title formats, one after the other");
  assert.equal(post.title, "August 2026 Game of the Month - Marvel vs. Capcom 2 (Dreamcast)");
  assert.equal(post.body, "body");
  assert.equal(post.url, "https://www.reddit.com/r/SBCGaming/comments/a/x/");
});

await test("fetchLatestGotmPost picks the newest pick across both formats (a host-presented month)", async () => {
  const post = await fetchLatestGotmPost(arcticStub({
    "Game of the Month": [{ id: "a", title: "August 2026 Game of the Month - Marvel vs. Capcom 2", created_utc: 200 }],
    "GotM": [{ id: "c", title: "hbi2k Presents SEP '26 GotM - Civilization Revolution (DS)", created_utc: 400 }],
  }));
  assert.match(post.title, /Civilization Revolution/);
});

await test("the host lookup answers alone when it finds a pick, so the slow title searches never run", async () => {
  // The probe from Actions on 2026-10-01: author=hbi2k in 1.3s, both title searches 5-8s with
  // intermittent "Timeout. Maybe slow down a bit" 422s.
  const calls = [];
  const post = await fetchLatestGotmPost(arcticStub({
    "author:hbi2k": [
      { id: "x", title: "What's your \"old faithful\" handheld?", created_utc: 500 },
      { id: "o", title: "OCT '26 GotM - Parasite Eve (PS1)", created_utc: 400, permalink: "/r/SBCGaming/comments/o/x/" },
      { id: "s", title: "hbi2k Presents SEP '26 GotM - Civilization Revolution (DS)", created_utc: 300 },
    ],
  }, calls), { retryDelayMs: 0 });
  assert.match(post.title, /Parasite Eve/);
  assert.deepEqual(calls, ["author:hbi2k"]);
});

await test("a failed host lookup falls back to the title searches, and one failing title search is tolerated", async () => {
  const post = await fetchLatestGotmPost(arcticStub({
    "author:hbi2k": () => new Response(JSON.stringify({ data: null, error: "Timeout. Maybe slow down a bit" }), { status: 422 }),
    "Game of the Month": () => new Response(JSON.stringify({ data: null, error: "Timeout. Maybe slow down a bit" }), { status: 422 }),
    "GotM": [{ id: "o", title: "OCT '26 GotM - Parasite Eve (PS1)", created_utc: 400 }],
  }), { retryDelayMs: 0 });
  assert.match(post.title, /Parasite Eve/);
});

await test("when every search fails, the error names each one with Arctic Shift's own message", async () => {
  const busy = () => new Response(JSON.stringify({ data: null, error: "Timeout. Maybe slow down a bit" }), { status: 422 });
  await assert.rejects(() => fetchLatestGotmPost(arcticStub({
    "author:hbi2k": busy, "Game of the Month": busy, "GotM": busy,
  }), { retryDelayMs: 0 }), (e) => {
    assert.match(e.message, /author=hbi2k -> 422 \(after 4 attempts\): .*Timeout/);
    assert.match(e.message, /"GotM" -> 422/);
    return true;
  });
  await assert.rejects(() => fetchLatestGotmPost(async () =>
    new Response(JSON.stringify({ error: "Timeout" }), { status: 200 }), { retryDelayMs: 0 }), /Timeout/);
});

await test("a pick older than the one already known never becomes current (incomplete fallback search)", async () => {
  const known = [{ month: "2026-09" }, { month: "2026-10" }];
  assert.throws(() => assertNotBackwards({ month: "2026-09" }, known, "t"), /refusing to move the current pick backwards/);
  assert.doesNotThrow(() => assertNotBackwards({ month: "2026-10" }, known, "t"), "the same month is fine");
  assert.doesNotThrow(() => assertNotBackwards({ month: "2026-11" }, known, "t"));
  assert.doesNotThrow(() => assertNotBackwards({ month: "2026-01" }, [], "t"), "nothing known yet");
});

await test("a search survives three load-shedding 422s in a row, and gives up on the fourth", async () => {
  // 2026-10-12: every search 422'd twice in a row, so one retry was not enough.
  let n = 0;
  const flaky = (failures) => async () => (++n <= failures
    ? new Response(JSON.stringify({ data: null, error: "Timeout. Maybe slow down a bit" }), { status: 422 })
    : new Response(JSON.stringify({ data: [
        { id: "o", title: "OCT '26 GotM - Parasite Eve (PS1)", created_utc: 400 }] }), { status: 200 }));
  const post = await fetchLatestGotmPost(flaky(3), { retryDelayMs: 0 });
  assert.match(post.title, /Parasite Eve/);
  assert.equal(n, 4, "the host lookup's fourth attempt answered, so nothing else ran");

  n = 0;
  await assert.rejects(() => fetchLatestGotmPost(flaky(99), { retryDelayMs: 0 }), /after 4 attempts/);
  assert.equal(n, 12, "4 attempts for each of the 3 searches, no more");
});

await test("Cloudflare's 522 is retried, and its HTML page is reduced to its title in the error", async () => {
  // 2026-10-09 and 10-10: two syncs failed on 522 with a whole HTML document pasted into gotm.json's error.
  const page = `<!DOCTYPE html>\n<html><head><title>photon-reddit.com | 522: Connection timed out</title></head><body>${"x".repeat(5000)}</body></html>`;
  let n = 0;
  const post = await fetchLatestGotmPost(async () => (++n === 1
    ? new Response(page, { status: 522 })
    : new Response(JSON.stringify({ data: [
        { id: "o", title: "OCT '26 GotM - Parasite Eve (PS1)", created_utc: 400 }] }), { status: 200 })), { retryDelayMs: 0 });
  assert.match(post.title, /Parasite Eve/);

  await assert.rejects(() => fetchLatestGotmPost(async () => new Response(page, { status: 522 }), { retryDelayMs: 0 }), (e) => {
    assert.match(e.message, /-> 522 \(after 4 attempts\): HTML page "photon-reddit\.com \| 522: Connection timed out"/);
    assert.doesNotMatch(e.message, /DOCTYPE|xxxx/);
    return true;
  });
});

await test("a status that retrying cannot fix (404) fails at once, without the attempt count", async () => {
  let n = 0;
  await assert.rejects(() => fetchLatestGotmPost(async () => { n++; return new Response("nope", { status: 404 }); },
    { retryDelayMs: 0 }), (e) => { assert.match(e.message, /-> 404: nope/); return true; });
  assert.equal(n, 3, "one attempt per search");
});

await test("fetchLatestGotmPost retries on a load-shedding 422, then succeeds", async () => {
  // Seen for real on 2026-09-27: "GotM" -> 422 from Actions, while the same request worked
  // moments later from elsewhere.
  const calls = [];
  let gotmCalls = 0;
  const post = await fetchLatestGotmPost(arcticStub({
    "GotM": () => (++gotmCalls === 1
      ? new Response("busy", { status: 422 })
      : new Response(JSON.stringify({ data: [
          { id: "c", title: "hbi2k Presents SEP '26 GotM - Civilization Revolution (DS)", created_utc: 400 }] }), { status: 200 })),
  }, calls), { retryDelayMs: 0 });
  assert.match(post.title, /Civilization Revolution/);
  assert.equal(gotmCalls, 2);
});

await test("a post with no history list keeps every known pick instead of wiping them (host-presented months)", async () => {
  // The real SEP '26 "hbi2k Presents" post has no "Previous Games of the Month" list at all.
  // Rebuilding from it alone would have replaced 22 known picks with one.
  const known = [
    { month: "2025-10", game: "Castlevania: Symphony of the Night", platform: null, url: "u1", isCurrent: false },
    { month: "2026-08", game: "Marvel vs. Capcom 2", platform: "Dreamcast", url: "u2", isCurrent: true },
  ];
  const cur = parseTitle("hbi2k Presents SEP '26 GotM - Civilization Revolution (DS)");
  const picks = buildPicks({ current: cur, previous: parsePreviousList("Happy September! No list this month."), known }, "2026-09");
  assert.deepEqual(picks.map(p => p.month), ["2025-10", "2026-08", "2026-09"]);
  assert.deepEqual(picks.filter(p => p.isCurrent).map(p => p.month), ["2026-09"], "only the new post's pick is current");
  assert.equal(picks[0].monthsLeft, 1, "windows are recomputed, not carried over");
  assert.equal(picks[1].url, "u2", "known details survive");
});

await test("the post's own list still wins over a known pick for the same month", async () => {
  const known = [{ month: "2026-02", game: "999", url: null }];
  const picks = buildPicks({ current: null, previous: [{ month: "2026-02", game: "999: Nine Hours", url: "p" }], known }, "2026-09");
  assert.deepEqual([picks[0].game, picks[0].url], ["999: Nine Hours", "p"]);
});

await test("a title found another way becomes the month's pick, and nothing else gets in", async () => {
  const give = (GOTM_TITLE, GOTM_POST_ID = "1abcde", known) => postFromInput({ GOTM_TITLE, GOTM_POST_ID }, "2026-12", known);
  assert.equal(postFromInput({}, "2026-12"), null, "no input: the normal fetch runs");
  assert.equal(give("  "), null);
  const post = give("DEC '26 GotM - The Legend of Zelda: Ocarina of Time (N64)", "1y9pkbw");
  assert.equal(post.url, "https://www.reddit.com/r/SBCGaming/comments/1y9pkbw/");
  const known = [{ month: "2025-11", game: "Alien Hominid", url: "u" }];
  const picks = buildPicks({ current: { ...parseTitle(post.title), url: post.url }, previous: parsePreviousList(post.body), known }, "2026-12");
  assert.deepEqual(picks.map(p => [p.month, p.game, p.isCurrent]),
    [["2025-11", "Alien Hominid", false], ["2026-12", "The Legend of Zelda: Ocarina of Time", true]]);
  assert.equal(give("DEC '26 GotM - X (N64)", "1abcde", [{ month: "2026-12", url: "full-link" }]).url, "full-link", "a known link stays");
  assert.throws(() => give("JAN '27 GotM - Something (GBA)"), /not 2026-12/);
  assert.throws(() => give("DEC '26 GotM - (GBA)"), /could not parse/);
  assert.throws(() => give("DEC '26 GotM - X", ""), /post id/);
  assert.throws(() => give("OCT '26 GotM - Parasite Eve (PS1)"), /not 2026-12/);
  assert.throws(() => give("My favourite handheld"), /could not parse/);
  assert.throws(() => give("DEC '26 GotM - X", "../../evil"), /post id/);
});

console.log(`\n${pass}/${pass + fail} passing`);
process.exit(fail ? 1 : 0);
