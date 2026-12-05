// Offline tests for apple-arcade.mjs (stubbed fetch, made-up ids).
import { appIds, plainName, merge, fetchCatalog, MIN_GAMES } from "./apple-arcade.mjs";
import { normTitle } from "./radar.mjs";
let pass = 0, fail = 0;
const t = (name, ok) => { ok ? pass++ : (fail++, console.log("FAIL", name)); };

t("app ids, deduped", appIds(`<a href="/us/app/balatro/id111">x</a><a href="https://apps.apple.com/us/app/balatro/id111"></a><a href="/us/app/dredge/id222">`).join() === "111,222");
t("plus versions lose the +", plainName("Balatro+") === "Balatro" && plainName("Slay the Spire+") === "Slay the Spire");
t("Arcade Edition and Remastered come off", plainName("NBA 2K27 Arcade Edition") === "NBA 2K27" && plainName("Alto's Odyssey — Remastered") === "Alto's Odyssey");
t("matches the tracker's title rule", normTitle(plainName("Stardew Valley+")) === normTitle("Stardew Valley"));

const prev = { items: [{ id: "1", n: "Old Seen", last: "2026-11-30" }, { id: "2", n: "Long Gone", last: "2026-09-01" }, { id: "3", n: "Renamed", last: "2026-11-01" }] };
const m = merge(prev, [{ id: "3", n: "Renamed Now" }, { id: "4", n: "New One" }], "2026-12-05");
t("keeps recent, drops >60 days, refreshes seen", m.map(i => i.n).join() === "New One,Old Seen,Renamed Now");
t("seen games get today's date", m.find(i => i.id === "4").last === "2026-12-05");

const page = Array.from({ length: MIN_GAMES }, (_, i) => `<a href="/us/app/g${i}/id${1000 + i}">`).join("");
const fake = async (u) => u.startsWith("https://apps.apple.com") ? { ok: true, text: async () => page }
  : { ok: true, json: async () => ({ results: new URL(u).searchParams.get("id").split(",").map(id => ({ trackId: +id, trackName: `Game ${id}+` })) }) };
const got = await fetchCatalog(fake);
t("page ids -> names", got.length === MIN_GAMES && got[0].n === "Game 1000");
let e = ""; try { await fetchCatalog(async () => ({ ok: true, text: async () => "<html></html>" })); } catch (x) { e = x.message; }
t("a page with too few games throws", /layout/.test(e));

console.log(`${pass}/${pass + fail} apple-arcade tests passed`);
if (fail) process.exit(1);
