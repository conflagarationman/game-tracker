// Deku Deals wishlist prices (deku-prices.mjs). No network: the cards below copy the markup of the
// real wishlist page (2026-12-05) with made-up games; fetchAll gets a stubbed fetch.
import { parsePage, parsePageWithArt, summarize, fetchAll, markNewLows } from "./deku-prices.mjs";
let pass = 0, fail = 0;
const t = (name, cond) => { if (cond) pass++; else { fail++; console.log("FAIL " + name); } };

const card = ({ slug, name, reg, price, off, badge, img = "a80d77c91c4461a21c6986b6f68262a05b0b01cd" }) => `
<div class='col'><picture><img src='https://cdn.dekudeals.com/images/${img}/w540.jpg' width='374' alt=''  /></picture></div>
<div class='d-flex flex-column-to-row flex-grow-1'>
<a class='main-link' href='/items/${slug}'>
<h6 class='line-clamp-3 m-0'>${name}</h6>
</a>
<div class='d-flex align-items-center text-tight' style='gap: 0.5rem'>
${reg ? `<s class='text-muted'>$${reg}</s>` : ""}
${price ? `<strong>$${price}</strong>` : ""}
${off ? `<span class='badge badge-danger p-1'>-${off}%</span>` : ""}
</div>
${badge ? `<div class='d-flex align-items-center'><span class='badge badge-warning p-1'>${badge}</span></div>` : ""}
<div><small>Sale ends in 46 hours</small></div></div>`;
const page = (...cards) => `<html><body><div class='search-facet'><a href='?filter[type]=game'>Game</a></div>${cards.map(card).join("")}</body></html>`;

const html = page(
  { slug: "test-quest", name: "Test Quest &amp; Friends", reg: "39.99", price: "1.99", off: 95, badge: "Matches previous low", img: "1111111111111111111111111111111111111111" },
  { slug: "ever-game", name: "Ever Game", reg: "1,049.99", price: "59.99", off: 94, badge: "Lowest price ever", img: "2222222222222222222222222222222222222222" },
  { slug: "full-price", name: "Full Price", price: "19.99" },
  { slug: "unreleased", name: "Not Out Yet" },
);
const g = parsePageWithArt(html);
t("every card is read", g.length === 4);
t("name decoded, slug kept", g[0].n === "Test Quest & Friends" && g[0].s === "test-quest");
t("sale: price, regular, % off, matches previous low", g[0].p === 1.99 && g[0].r === 39.99 && g[0].o === 95 && g[0].l === "match");
t("lowest price ever; thousands separator", g[1].l === "ever" && g[1].r === 1049.99);
t("art is the image in the card before its link", g[0].i === "1".repeat(40) && g[1].i === "2".repeat(40));
t("full price: no regular, no badge", g[2].p === 19.99 && g[2].r === undefined && g[2].l === undefined);
t("no price at all is still listed", g[3].n === "Not Out Yet" && g[3].p === undefined);
t("a page with no cards is empty", parsePage("<html>nothing</html>").length === 0);

const s = summarize(g, new Date("2026-12-05T13:00:00Z"));
t("summary counts", s.count === 4 && s.onSale === 2 && s.lowest === 1 && s.updatedAt.startsWith("2026-12-05"));
t("the list id never lands in the output", !JSON.stringify(s).includes("wishlist/"));

// fetchAll: pages until an empty one; repeats stop it; errors throw (main keeps the old file)
const pages = { 1: page({ slug: "a", name: "A", price: "1.00" }), 2: page({ slug: "b", name: "B", price: "2.00" }), 3: "<html></html>" };
const urls = [];
const fake = async (u) => { urls.push(u); const n = +(new URL(u).searchParams.get("page") || 1); return { ok: true, status: 200, text: async () => pages[n] || "" }; };
const got = await fetchAll("SECRETID", fake, 0);
t("reads pages until one is empty", got.map(x => x.s).join() === "a,b" && urls.length === 3);
t("page 2 asks ?page=2", urls[1].endsWith("?page=2"));
const loop = await fetchAll("X", async () => ({ ok: true, status: 200, text: async () => pages[1] }), 0);
t("a page repeating the last one ends the run", loop.length === 1);
const past = await fetchAll("X", async (u) => { const n = +(new URL(u).searchParams.get("page") || 1); return n === 1 ? { ok: true, status: 200, text: async () => pages[1] } : { ok: false, status: 404, text: async () => "" }; }, 0);
t("a 404 after the last page ends the run (the real site does this)", past.length === 1);
let e1 = ""; try { await fetchAll("X", async () => ({ ok: false, status: 404, text: async () => "" }), 0); } catch (e) { e1 = e.message; }
t("a 404 on page 1 throws", /404/.test(e1));
let e2 = ""; try { await fetchAll("X", async () => ({ ok: true, status: 200, text: async () => "<html></html>" }), 0); } catch (e) { e2 = e.message; }
t("an unparseable first page throws", /layout/.test(e2));

// markNewLows: the date a game first hit its lowest-ever price
const prevFile = { items: [
  { s: "held", p: 5, l: "ever", f: "2026-12-01" },   // same low, already dated: keeps its date
  { s: "legacy", p: 5, l: "ever" },                 // a low from before dates existed: stays undated
  { s: "dropped", p: 9, l: "ever", f: "2026-11-20" }, // dropped again: a new low today
  { s: "was-match", p: 4, l: "match" },             // was only matching, now lowest ever: new
] };
const nowItems = [
  { s: "held", p: 5, l: "ever" }, { s: "legacy", p: 5, l: "ever" }, { s: "dropped", p: 7, l: "ever" },
  { s: "was-match", p: 3, l: "ever" }, { s: "brand-new", p: 2, l: "ever" }, { s: "plain", p: 8, l: "match" },
];
const m = Object.fromEntries(markNewLows(nowItems, prevFile, "2026-12-06").map(i => [i.s, i.f]));
t("a held low keeps the day it first hit", m.held === "2026-12-01");
t("a low from before dates existed is not called new", m.legacy === undefined);
t("a further drop is a new low with today's date", m.dropped === "2026-12-06");
t("matching then hitting a new low is new", m["was-match"] === "2026-12-06");
t("a game new to the wishlist at its low is new", m["brand-new"] === "2026-12-06");
t("only lowest-ever games get a date", m.plain === undefined);
t("no previous file: nothing is called new", markNewLows(nowItems, null, "2026-12-06").every(i => !i.f));
const ws = summarize(markNewLows(nowItems, prevFile, "2026-12-06"), new Date("2026-12-06T13:00:00Z"));
t("newLows counts the last 7 days only", ws.newLows === 4);

console.log(`${pass}/${pass + fail} deku-prices tests passed`);
if (fail) process.exit(1);
