// Deku Deals link watcher (deku-watch.mjs): when a read counts as broken, when a blip is ignored,
// and that warnings name the list. No network: fetch is stubbed.
import { judge, fold, watch, listUrl, STALE_HOURS } from "./deku-watch.mjs";
let pass = 0, fail = 0;
const t = (name, cond) => { if (cond) pass++; else { fail++; console.log("FAIL " + name); } };

const items = n => ({ items: Array.from({ length: n }, (_, i) => ({ name: "G" + i, link: "https://www.dekudeals.com/items/g" + i })) });
const NOW = new Date("2026-11-29T13:00:00Z");
const hoursAgo = h => new Date(NOW - h * 3600000).toISOString();

t("a good list is ok with its count", judge(200, items(5)).state === "ok" && judge(200, items(5)).count === 5);
t("404 is broken at once", judge(404, undefined).state === "broken");
t("403 is broken", judge(403, undefined).state === "broken");
t("429 and 5xx are transient", judge(429).state === "transient" && judge(503).state === "transient");
t("no answer is transient", judge(0).state === "transient");
t("HTML instead of JSON is broken", judge(200, undefined).state === "broken");
t("an object without items is broken", judge(200, { list: [] }).state === "broken");
t("an empty list is broken", judge(200, { items: [] }).state === "broken");
t("items without a name are broken", judge(200, { items: [{ link: "x" }] }).state === "broken");
t("shrinking by more than half is broken", judge(200, items(40), 100).state === "broken");
t("shrinking a little is fine", judge(200, items(90), 100).state === "ok");
t("the wishlist shape (name, link, added_at only) is fine", judge(200, { items: [{ name: "A", link: "L", added_at: "2026-01-01" }], default_desired_price: "lowest" }).state === "ok");

let r = fold({ lastOkAt: hoursAgo(5), lastOkCount: 10 }, judge(503), NOW);
t("a blip right after a good read does not warn", r.warn === null && r.next.lastOkAt === hoursAgo(5));
r = fold({ lastOkAt: hoursAgo(STALE_HOURS + 1), lastOkCount: 10 }, judge(503), NOW);
t("a blip past 48h warns", /HTTP 503/.test(r.warn || ""));
r = fold({}, judge(0), NOW);
t("never read and no answer warns", /never/.test(r.warn || ""));
r = fold({ lastOkAt: hoursAgo(1) }, judge(404), NOW);
t("broken warns even right after a good read", /404/.test(r.warn || ""));
r = fold({ lastOkAt: hoursAgo(100) }, judge(200, items(3)), NOW);
t("a good read resets lastOkAt and count", r.warn === null && r.next.lastOkAt === NOW.toISOString() && r.next.lastOkCount === 3);

t("the url is the list url plus .json", listUrl("collection", "abc") === "https://www.dekudeals.com/collection/abc.json");

const stub = map => async url => { const v = map[url.includes("/collection/") ? "collection" : "wishlist"]; if (v instanceof Error) throw v; return { status: v.status, json: async () => { if (v.body === undefined) throw new Error("not json"); return v.body; } }; };
let w = await watch("abc", {}, stub({ collection: { status: 200, body: items(4) }, wishlist: { status: 200, body: items(2) } }), NOW);
t("both lists ok: no warnings, counts saved", w.warnings.length === 0 && w.state.lists.collection.lastOkCount === 4 && w.state.lists.wishlist.lastOkCount === 2);
w = await watch("abc", w.state, stub({ collection: { status: 404 }, wishlist: { status: 200, body: items(2) } }), NOW);
t("a broken collection warns and names it", w.warnings.length === 1 && /collection/.test(w.warnings[0]));
t("the state never stores the list id", !JSON.stringify(w.state).includes("abc"));
let calls = 0;
const flaky = async () => { calls++; if (calls === 1) throw new Error("reset"); return { status: 200, json: async () => items(1) }; };
w = await watch("abc", {}, flaky, NOW);
t("one retry rides out a dropped connection", w.state.lists.collection.state === "ok");

console.log(pass + "/" + (pass + fail) + " passing");
process.exit(fail ? 1 : 0);
