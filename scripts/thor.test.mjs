// thor.js (thor.html's helpers) and the owl's Thor Tinker picks in pick.js. Both are plain browser
// scripts, so they run in a fresh VM context, like pick.test.mjs.
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import assert from "node:assert/strict";

const ctx = {};
vm.createContext(ctx);
vm.runInContext(await readFile(new URL("../thor.js", import.meta.url), "utf8"), ctx);
vm.runInContext(await readFile(new URL("../pick.js", import.meta.url), "utf8"), ctx);
const { sameGame, findTracked, findOwned, listOf, isGame, decideLocal } = ctx.GTThor;
const { wildcards } = ctx.GTPick;

let pass = 0, fail = 0;
const test = async (name, fn) => {
  try { await fn(); pass++; console.log(`PASS  ${name}`); }
  catch (e) { fail++; console.log(`FAIL  ${name}\n        ${e.message}`); }
};
const plain = (x) => JSON.parse(JSON.stringify(x));

const DOC = () => ({
  inbox: ["page:okami-hd", "release:a/ww:v0.3"],
  more: ["page:tool"],
  tinker: [{ mute_key: "ra:dusklight", game: "Dusklight", since: "2026-11-01", latest: "release:b/dusk:v2",
             url: "https://x/d", link_ok: true, updated: true }],
  items: {
    "page:okami-hd": { title: "Okami HD", game: "Okami HD", mute_key: "ra:okami hd", kind: "page", cat: "game", url: "https://x/o", link_ok: true },
    "release:a/ww:v0.3": { title: "Wind Waker HD for Android v0.3", game: "Wind Waker HD for Android", mute_key: "ra:wind waker hd for android",
                           kind: "release", url: "https://x/w", link_ok: false },
    "page:tool": { title: "Some Tool", game: "Some Tool", mute_key: "ra:some tool", kind: "page", cat: "tool", url: "https://x/t", link_ok: true },
    "release:b/dusk:v2": { title: "Dusklight v2", game: "Dusklight", mute_key: "ra:dusklight", kind: "release", url: "https://x/d", link_ok: true },
  },
});

await test("ports match the games they're ports of, but not lookalikes", () => {
  assert.ok(sameGame("Wind Waker HD for Android", "The Legend of Zelda: The Wind Waker HD"));
  assert.ok(sameGame("Donkey Kong 64: Recompiled — Android & Dual Screen", "Donkey Kong 64"));
  assert.ok(sameGame("PokeDaisy", "pokedaisy"));
  assert.ok(!sameGame("Super Mario World", "Super Mario World 2: Yoshi's Island"));
  assert.ok(!sameGame("Dark Souls II: Scholar of the First Sin", "Dark Souls III"));
  assert.ok(!sameGame("Okami HD", "Okage: Shadow King"));
  assert.ok(!sameGame("Delphis", "Delphine"));
});

await test("findTracked and findOwned look in the tracker and the library", () => {
  const games = [{ id: 1, t: "Okami HD", p: "steam", s: "done" }];
  assert.equal(findTracked("Okami HD", games).id, 1);
  assert.equal(findTracked("Dusklight", games), null);
  const lib = { steam: [{ name: "Dark Souls II: Scholar of the First Sin" }], ra: [{ title: "Donkey Kong 64", console: "N64" }] };
  assert.equal(findOwned("Dark Souls II: Scholar of the First Sin", lib).where, "Steam");
  assert.equal(findOwned("Donkey Kong 64: Recompiled", lib).where, "N64");
  assert.equal(findOwned("FF8Recomp", lib), null);
});

await test("listOf keeps order, isGame leaves tools out", () => {
  const d = DOC();
  assert.deepEqual(plain(listOf(d, "inbox").map(x => x.key)), ["page:okami-hd", "release:a/ww:v0.3"]);
  assert.ok(isGame(d.items["page:okami-hd"]) && isGame(d.items["release:a/ww:v0.3"]));
  assert.ok(!isGame(d.items["page:tool"]));
});

await test("a choice clears the project from the inbox at once; tinker adds it to the list", () => {
  const d = DOC();
  decideLocal(d, { key: "release:a/ww:v0.3", ...d.items["release:a/ww:v0.3"] }, "tinker", "2026-11-27");
  assert.deepEqual(plain(d.inbox), ["page:okami-hd"]);
  assert.equal(d.tinker[0].mute_key, "ra:wind waker hd for android");
  assert.equal(d.tinker[0].link_ok, false);
  decideLocal(d, { key: "page:okami-hd", ...d.items["page:okami-hd"] }, "pass", "2026-11-27");
  assert.deepEqual(plain(d.inbox), []);
  decideLocal(d, { mute_key: "ra:dusklight", game: "Dusklight" }, "pass", "2026-11-27");     // "Done with it"
  assert.deepEqual(plain(d.tinker.map(t => t.mute_key)), ["ra:wind waker hd for android"]);
});

await test("the owl offers Tinker-list games on the Thor only, an update first, never tools or tracked games", () => {
  const d = DOC();
  d.tinker.push({ mute_key: "ra:some tool", game: "Some Tool", latest: "page:tool", url: "https://x/t", link_ok: true, updated: false });
  d.tinker.push({ mute_key: "ra:okami hd", game: "Okami HD", latest: "page:okami-hd", url: "https://x/o", link_ok: true, updated: false });
  const games = [{ id: 1, t: "Okami HD", p: "steam", s: "done" }];
  const onThor = wildcards(games, { thor: d }, { device: "thor" }).filter(w => w.kind === "thor-tinker");
  assert.deepEqual(plain(onThor.map(w => w.t)), ["Dusklight"]);
  assert.equal(onThor[0].p, "ayn");
  assert.match(onThor[0].reasons[0], /new release/);
  assert.equal(wildcards(games, { thor: d }, { device: "pc" }).filter(w => w.kind === "thor-tinker").length, 0);
  assert.equal(wildcards(games, {}, { device: "thor" }).filter(w => w.kind === "thor-tinker").length, 0);
});

await test("saved choices apply on load, before the hub republishes", () => {
  const { applyDecisions, waiting } = ctx.GTThor;
  const d = DOC();
  assert.equal(waiting(d), 3);                                                  // 2 inbox + 1 updated tinker
  applyDecisions(d, {
    "ra:okami hd": { t: "Okami HD", d: "pass", at: "2026-11-28" },
    "ra:wind waker hd for android": { t: "Wind Waker HD for Android", d: "tinker", at: "2026-11-28" },
    "ra:dusklight": { t: "Dusklight", d: "tinker", at: "2026-11-01" },          // already on the hub's list
    "ra:some tool": { t: "Some Tool", d: "pass", at: "2026-11-28" },
    "ra:not in this file": { t: "Elsewhere", d: "tinker", at: "2026-11-28", url: "https://x/e" },
  });
  assert.deepEqual(plain(d.inbox), []);
  assert.deepEqual(plain(d.more), []);
  const byKey = Object.fromEntries(d.tinker.map(t => [t.mute_key, t]));
  assert.equal(byKey["ra:dusklight"].updated, true, "the hub's own entry keeps its 'updated' flag");
  assert.equal(byKey["ra:wind waker hd for android"].latest, "release:a/ww:v0.3");
  assert.equal(byKey["ra:not in this file"].url, "https://x/e");
  assert.equal(waiting(d), 1);
  applyDecisions(d, { "ra:dusklight": { t: "Dusklight", d: "pass" } });
  assert.ok(!d.tinker.some(t => t.mute_key === "ra:dusklight"), "pass takes it off the Tinker list");
});

console.log(`\n${pass}/${pass + fail} passing`);
process.exit(fail ? 1 : 0);
