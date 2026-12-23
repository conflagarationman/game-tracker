// Exercise the actual Pick tab renderers without a browser or any network requests.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const read = file => readFileSync(new URL("../" + file, import.meta.url), "utf8");
const html = read("index.html");
const deals = {}, radar = {};
const games = [{ t: "Café!", s: "done" }, { t: "Cafe", s: "queue" }, { t: "Other", s: "soon" }];
const ctx = vm.createContext({
  G: games, ST_LABEL: {}, esc: String, fmtDate: String,
  document: { getElementById: id => ({ "deals-sec": deals, "radar-sec": radar })[id] },
});
vm.runInContext(read("pick.js"), ctx);
vm.runInContext(html.slice(html.indexOf("let STEAM ="), html.indexOf("// gotm.json's monthsLeft/retired")), ctx);

const sale = (n, o) => ({ n, o, s: n, r: 10, p: 1 });
ctx.items = [sale("Cafe", 80), sale("Other", 20), sale("Third", 90), sale("Owned", 99)];
vm.runInContext(`
  DEKU = { updatedAt: "2026-12-01", items, count: items.length };
  OWN_SET.add("owned");
  RADAR = { month: "2026-12", hot: [{ name: "Cafe", platforms: [] }] };
`, ctx);

let passed = 0;
function dealTitles() {
  return [...deals.innerHTML.matchAll(/class="rd-name">([^<]+)/g)].map(m => m[1]);
}

function checkCards(order, status) {
  ctx.renderDeals();
  ctx.renderRadar();
  assert.deepEqual(dealTitles(), order);
  const cafe = deals.innerHTML.split("</li>").find(card => card.includes('class="rd-name">Cafe</div>'));
  const badge = `<span class="rd-tag">${status}</span>`;
  assert.ok(cafe.includes(badge));
  assert.ok(radar.innerHTML.includes(badge));
  passed++;
}

// First match wins, even when only the second match is shortlisted.
checkCards(["Other", "Third", "Cafe"], "done");
games.reverse();
checkCards(["Cafe", "Other", "Third"], "queue");
games[1].s = "dropped";
checkCards(["Other", "Third", "Cafe"], "dropped");

// A newer low for unshortlisted Other outranks queued Cafe.
games[0].s = "done";
games[1].s = "queue";
Object.assign(ctx.items[0], { l: "ever", f: "2026-11-29" });
Object.assign(ctx.items[1], { l: "ever", f: "2026-11-30" });
Object.assign(ctx.items[2], { l: "ever", f: "2026-11-29" });
vm.runInContext("DEALS.view = 'new'", ctx);
checkCards(["Other", "Cafe", "Third"], "queue");

// On equal dates, queued Cafe beats Third's deeper discount.
ctx.items[1].f = "2026-11-29";
checkCards(["Cafe", "Third", "Other"], "queue");
vm.runInContext("DEALS.view = 'all'", ctx);

// Sorting more deals must not rescan the tracker for each comparison.
const norm = ctx.GTPick.normTitle;
let calls = 0;
ctx.GTPick.normTitle = t => { calls++; return norm(t); };
const extras = Array.from({ length: 100 }, (_, i) => sale("Extra " + i, i % 7));
ctx.items.push(...extras);
const expected = ["Cafe", "Third", "Other", ...extras.sort((a, b) => b.o - a.o || a.n.localeCompare(b.n)).map(d => d.n)];
ctx.renderDeals();
assert.deepEqual(dealTitles(), expected.slice(0, 24));
assert.ok(calls > 0 && calls <= games.length + 3 * ctx.items.length, "title matching should be linear");
passed++;

vm.runInContext("DEALS.shown = 48", ctx);
ctx.renderDeals();
assert.deepEqual(dealTitles(), expected.slice(0, 48));
passed++;

calls = 0;
vm.runInContext("RADAR.gems = items.map(d => ({ name: d.n, platforms: [] }))", ctx);
ctx.renderRadar();
assert.equal(radar.innerHTML.match(/class="rd-name"/g).length, ctx.items.length + 1);
assert.ok(calls > 0 && calls <= games.length + 3 * (ctx.items.length + 1), "radar should index the tracker once");
passed++;

vm.runInContext("DEKU = RADAR = null; renderDeals(); renderRadar();", ctx);
assert.equal(deals.hidden, true);
assert.equal(radar.hidden, true);
passed++;
console.log(`${passed}/${passed} passing`);
