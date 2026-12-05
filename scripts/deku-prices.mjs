#!/usr/bin/env node
// Deku Deals prices for Jonny's whole wishlist (deku.json), once a day from sync-games.yml.
//
// Deku Deals has no API. Its public wishlist page lists 120 games a page with the regular price,
// today's best price, the discount and Deku's own low-price badge ("Lowest price ever", "Matches
// previous low"), so the whole wishlist (~1,100 games) is about 10 page loads, 2 seconds apart.
// Nothing per game is fetched.
//
// What the tracker does with it: a "Deals on your wishlist" row on the Pick tab, a price line on
// tracked games and radar cards, and the Home Hub pushes when a shortlisted game hits a low.
//
// The wishlist is public on Deku already; its id is not. The id comes from the DEKU_DEALS_ID repo
// variable and is never written to this public repo (not in deku.json, not in a link).
// Fail-safe: no id, a failed page or a page that no longer parses leaves deku.json as it was and
// exits 0; deku-watch.mjs is what raises the alarm when the list itself breaks.

import fs from "node:fs/promises";
import { pathToFileURL } from "node:url";

const UA = "game-tracker-watch/1.0 (+https://github.com/conflagarationman/game-tracker)";
export const MAX_PAGES = 25, PAUSE_MS = 2000;

const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", "#39": "'", nbsp: " " };
const decode = s => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z0-9]+);/gi, (m, e) =>
  e[0] === "#" ? String.fromCodePoint(e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : +e.slice(1)) : (ENT[e.toLowerCase()] ?? m));
const money = s => (s == null ? null : Math.round(parseFloat(String(s).replace(/,/g, "")) * 100) / 100);

// One wishlist page -> its games. Each card starts at the game's main link.
export function parsePage(html) {
  const parts = html.split("<a class='main-link' href='").slice(1);
  return parts.map(part => {
    const slug = (part.match(/^\/items\/([^'?#]+)/) || [])[1];
    const name = (part.match(/<h6[^>]*>([\s\S]*?)<\/h6>/) || [])[1];
    if (!slug || !name) return null;
    const card = part.slice(0, 1800);
    const reg = money((card.match(/<s class='text-muted'>\$([\d,.]+)<\/s>/) || [])[1]);
    const price = money((card.match(/<strong>\$([\d,.]+)<\/strong>/) || [])[1]);
    const badge = ((card.match(/class='badge badge-[a-z]+ p-1'>([^<]*low[^<]*)</i) || [])[1] || "").toLowerCase();
    const out = { n: decode(name.trim()).replace(/\s+/g, " "), s: slug };
    if (price != null) out.p = price;
    if (reg != null && price != null && reg > price) { out.r = reg; out.o = Math.round((1 - price / reg) * 100); }
    if (badge.includes("ever")) out.l = "ever";
    else if (badge.includes("previous")) out.l = "match";
    return out;
  }).filter(Boolean);
}

// The image sits in the card BEFORE the main link, so it is looked up in the text ahead of it.
export function parsePageWithArt(html) {
  const chunks = html.split("<a class='main-link' href='");
  return chunks.slice(1).map((part, k) => {
    const [g] = parsePage("<a class='main-link' href='" + part);
    if (!g) return null;
    const before = chunks[k].slice(-3000);
    const imgs = [...before.matchAll(/cdn\.dekudeals\.com\/images\/([0-9a-f]{20,})\//g)];
    if (imgs.length) g.i = imgs[imgs.length - 1][1];
    return g;
  }).filter(Boolean);
}

export function summarize(items, now = new Date()) {
  const cutoff = new Date(now - NEW_LOW_DAYS * 86400000).toISOString().slice(0, 10);
  return {
    updatedAt: now.toISOString(),
    count: items.length,
    onSale: items.filter(i => i.r).length,
    lowest: items.filter(i => i.l === "ever").length,
    newLows: items.filter(i => i.f && i.f >= cutoff).length,
    items,
  };
}

// "New lows": each lowest-ever game gets f, the day it first hit that price, carried over from the
// previous deku.json while the price holds. A further drop is a new low with a new date. With no
// previous file nothing is stamped, and a low already there before this field existed stays
// unstamped, so the first run doesn't call every old low new.
export const NEW_LOW_DAYS = 7;
export function markNewLows(items, prev, today) {
  if (!prev || !Array.isArray(prev.items)) return items;
  const old = new Map(prev.items.map(i => [i.s, i]));
  return items.map(i => {
    if (i.l !== "ever" || i.p == null) return i;
    const o = old.get(i.s);
    if (o && o.l === "ever" && o.p === i.p) return o.f ? { ...i, f: o.f } : i;
    return { ...i, f: today };
  });
}

export async function fetchAll(id, fetchImpl = fetch, pause = PAUSE_MS) {
  const all = [], seen = new Set();
  for (let page = 1; page <= MAX_PAGES; page++) {
    if (page > 1 && pause) await new Promise(r => setTimeout(r, pause));
    const url = `https://www.dekudeals.com/wishlist/${encodeURIComponent(id)}${page > 1 ? `?page=${page}` : ""}`;
    const res = await fetchImpl(url, { headers: { "User-Agent": UA, Accept: "text/html" }, signal: AbortSignal.timeout(30000) });
    if (res.status === 404 && page > 1) break;   // Deku answers the page after the last with a 404
    if (!res.ok) throw new Error(`page ${page}: HTTP ${res.status}`);
    const items = parsePageWithArt(await res.text());
    if (!items.length) { if (page === 1) throw new Error("page 1 has no games (layout changed?)"); break; }
    const fresh = items.filter(i => !seen.has(i.s));
    if (!fresh.length) break;   // a page past the end repeating the last one
    fresh.forEach(i => { seen.add(i.s); all.push(i); });
  }
  return all;
}

// A failed price run must not be silent: it adds a line to last-synced.json `warnings`, which the
// Home Hub's health check turns into an alert (same path as deku-watch.mjs).
async function warn(msg) {
  console.log(`::warning::Deku Deals prices: ${msg}`);
  let stamp;
  try { stamp = JSON.parse(await fs.readFile("last-synced.json", "utf8")); } catch { stamp = { syncedAt: new Date().toISOString(), warnings: [] }; }
  stamp.warnings = [...(stamp.warnings || []), `Deku Deals prices: ${msg}; deku.json not updated`];
  await fs.writeFile("last-synced.json", JSON.stringify(stamp, null, 2) + "\n");
}

async function main() {
  const id = process.env.DEKU_DEALS_ID;
  if (!id) { console.log("deku-prices: no DEKU_DEALS_ID, deku.json left as is"); return; }
  let prev = null;
  try { prev = JSON.parse(await fs.readFile("deku.json", "utf8")); } catch {}
  let items;
  try { items = await fetchAll(id); }
  catch (e) { console.log(`deku-prices: ${e.message}; deku.json left as is`); await warn(e.message); return; }
  if (prev && prev.count && items.length < prev.count / 2) { console.log(`deku-prices: only ${items.length} games (was ${prev.count}); deku.json left as is`); await warn(`only ${items.length} games came back (was ${prev.count})`); return; }
  const now = new Date();
  const out = summarize(markNewLows(items, prev, now.toISOString().slice(0, 10)), now);
  await fs.writeFile("deku.json", JSON.stringify(out) + "\n");
  console.log(`deku-prices: ${out.count} games, ${out.onSale} on sale, ${out.lowest} at their lowest price ever (${out.newLows} new this week)`);
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) main().catch(async e => { console.log("deku-prices failed:", e.message); await warn(e.message).catch(() => {}); });
