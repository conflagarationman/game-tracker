#!/usr/bin/env node
// Watches the two Deku Deals links the library sync will read: Jonny's public collection and
// wishlist. Deku Deals has no API; a public list answers at `<list url>.json` (undocumented, used by
// kraroed/ha-dekudeals too), so it can change or vanish without notice. This notices first.
//
// It runs as a step of sync-games.yml after the Steam/RA sync and adds a line to that run's
// last-synced.json `warnings`, which the Home Hub's health check already turns into an alert. No
// new alert path. Its own state is deku-check.json (counts and last good read; no list id).
//
// When to warn, so a blip doesn't page anyone:
//   - "broken" (a 4xx such as 404 when a list goes private, an answer that isn't the expected JSON,
//     an empty list, or a list that shrank by more than half since the last good read): at once.
//   - "transient" (no answer, a timeout, 429 or 5xx): only once the last good read is over 48h old.
// The list id comes from the DEKU_DEALS_ID repo variable, never from this public repo. Without it
// the step logs and does nothing.

import fs from "node:fs/promises";
import { pathToFileURL } from "node:url";

export const LISTS = ["collection", "wishlist"];
export const STALE_HOURS = 48;
const UA = "game-tracker-watch/1.0 (+https://github.com/conflagarationman/game-tracker)";

export function listUrl(kind, id) {
  return `https://www.dekudeals.com/${kind}/${encodeURIComponent(id)}.json`;
}

// One answer -> { state: "ok" | "broken" | "transient", status, count, detail }.
// `body` is the parsed JSON (undefined when it wasn't JSON), `prevCount` the last good count.
export function judge(status, body, prevCount = null) {
  if (status === 0) return { state: "transient", status, count: null, detail: "no answer" };
  if (status === 429 || status >= 500) return { state: "transient", status, count: null, detail: `HTTP ${status}` };
  if (status !== 200) return { state: "broken", status, count: null, detail: status === 404 ? "HTTP 404 (list private, renamed, or the .json export is gone)" : `HTTP ${status}` };
  if (!body || typeof body !== "object" || !Array.isArray(body.items)) return { state: "broken", status, count: null, detail: "answer is not the expected JSON (no items list)" };
  const items = body.items;
  if (!items.length) return { state: "broken", status, count: 0, detail: "the list came back empty" };
  const bad = items.filter(i => !i || typeof i.name !== "string" || typeof i.link !== "string").length;
  if (bad) return { state: "broken", status, count: items.length, detail: `${bad} items have no name or link (the format changed)` };
  if (prevCount && items.length < prevCount / 2) return { state: "broken", status, count: items.length, detail: `shrank from ${prevCount} to ${items.length} items` };
  return { state: "ok", status, count: items.length, detail: null };
}

async function fetchList(url, fetchImpl, attempts = 2) {
  let last = { status: 0, body: undefined };
  for (let i = 0; i < attempts; i++) {
    try {
      const res = await fetchImpl(url, { headers: { "User-Agent": UA, Accept: "application/json" }, signal: AbortSignal.timeout(20000) });
      let body;
      try { body = await res.json(); } catch { body = undefined; }
      last = { status: res.status, body };
      if (res.status === 200 || (res.status < 500 && res.status !== 429)) return last;
    } catch { last = { status: 0, body: undefined }; }
  }
  return last;
}

// Folds one check into the saved state and says whether to warn. Pure, for the tests.
export function fold(prev = {}, result, now = new Date()) {
  const p = prev || {};
  const next = { ...result, checkedAt: now.toISOString(), lastOkAt: p.lastOkAt || null, lastOkCount: p.lastOkCount ?? null };
  if (result.state === "ok") { next.lastOkAt = now.toISOString(); next.lastOkCount = result.count; }
  let warn = null;
  if (result.state === "broken") warn = result.detail;
  if (result.state === "transient") {
    const age = next.lastOkAt ? (now - new Date(next.lastOkAt)) / 3600000 : Infinity;
    if (age > STALE_HOURS) warn = `${result.detail}, last good read ${next.lastOkAt ? Math.round(age) + "h ago" : "never"}`;
  }
  return { next, warn };
}

export async function watch(id, prevState = {}, fetchImpl = fetch, now = new Date()) {
  const lists = {}, warnings = [];
  for (const kind of LISTS) {
    const prev = (prevState.lists || {})[kind] || {};
    const { status, body } = await fetchList(listUrl(kind, id), fetchImpl);
    const { next, warn } = fold(prev, judge(status, body, prev.lastOkCount), now);
    lists[kind] = next;
    if (warn) warnings.push(`Deku Deals ${kind} link: ${warn}`);
  }
  return { state: { checkedAt: now.toISOString(), lists }, warnings };
}

async function readJson(path, fallback) {
  try { return JSON.parse(await fs.readFile(path, "utf8")); } catch { return fallback; }
}

async function main() {
  const id = (process.env.DEKU_DEALS_ID || "").trim();
  if (!id) { console.log("Deku Deals watch: no DEKU_DEALS_ID repo variable, skipped."); return; }
  const prev = await readJson("deku-check.json", {});
  const { state, warnings } = await watch(id, prev);
  await fs.writeFile("deku-check.json", JSON.stringify(state, null, 2) + "\n");
  for (const k of LISTS) console.log(`Deku Deals ${k}: ${state.lists[k].state} (${state.lists[k].count ?? "-"} items)`);
  if (warnings.length) {
    const stamp = await readJson("last-synced.json", { syncedAt: new Date().toISOString(), warnings: [] });
    stamp.warnings = [...(stamp.warnings || []), ...warnings];
    await fs.writeFile("last-synced.json", JSON.stringify(stamp, null, 2) + "\n");
    for (const w of warnings) console.log("::warning::" + w);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) main();
