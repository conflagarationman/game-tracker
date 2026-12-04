// Real console hours for the tracker (Jonny, 2026-12-03: "can it also do ps5?").
//
// PS5 / PS4: PlayStation's own gamelist API keeps lifetime play time per title, the same numbers
// the console's profile shows. sync-apis.mjs signs in with PSN_NPSSO (a sign-in cookie Jonny saves
// as a GitHub secret, good for about two months), reads the list, and sets actualHours and
// lastPlayed on matching ps5/ps4 games, the way Steam's playtime does. The daily ledger then
// snapshots them, so the year in review sees PS5 binges and streaks from that day on.
//
// Switch / Switch 2: Nintendo has no such list. Home Assistant's Nintendo parental controls
// integration reports today's minutes per game per player; a Home Assistant template sensor
// saves that every night at 23:55 (14 days kept), and a Beast timer copies new days into
// switch-play.json here (~/switch-play/pull.sh). This file turns that log into `trackedH`, the
// hours seen since logging began: NOT lifetime, so it never replaces a finished game's hours,
// but the ledger records it (from a zero baseline) so each day's play counts.
//
// Matching is by title, normalized like the Steam sync, with SWITCH/PSN alias maps for the odd one out.

export function normalize(title) {
  return String(title || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
    .replace(/[:'".!™®]/g, "").replace(/\s+/g, " ").trim();
}
const r1 = (x) => Math.round(x * 10) / 10;

// ─── PlayStation ────────────────────────────────────────
// The PlayStation app's public OAuth client, the same one psnawp and every PSN tool uses.
const PSN_AUTH = "https://ca.account.sony.com/api/authz/v3/oauth";
const PSN_CLIENT = "09515159-7237-4370-9b40-3806e67c0891";
const PSN_BASIC = "MDk1MTUxNTktNzIzNy00MzcwLTliNDAtMzgwNmU2N2MwODkxOnVjUGprYTV0bnRCMktxc1A=";
const PSN_REDIRECT = "com.scee.psxandroid.scecompcall://redirect";
export const PSN_PLATFORMS = new Set(["ps5", "ps4"]);
export const PSN_NAME_ALIASES = {};

// "PT12H3M7S" (and "P1DT2H") -> hours.
export function psnDurationHours(d) {
  const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?)?$/.exec(String(d || ""));
  if (!m) return 0;
  const [, D, H, M, S] = m.map((x) => Number(x || 0));
  return D * 24 + H + M / 60 + S / 3600;
}

export async function psnAccessToken(npsso) {
  const q = new URLSearchParams({ access_type: "offline", client_id: PSN_CLIENT, redirect_uri: PSN_REDIRECT,
    response_type: "code", scope: "psn:mobile.v2.core psn:clientapp" });
  const a = await fetch(`${PSN_AUTH}/authorize?${q}`, { headers: { Cookie: `npsso=${npsso}` }, redirect: "manual" });
  const loc = a.headers.get("location") || "";
  const code = new URL(loc, "https://x.invalid").searchParams.get("code");
  if (!code) throw new Error("sign-in refused (PSN_NPSSO has probably expired; save a fresh one)");
  const t = await fetch(`${PSN_AUTH}/token`, {
    method: "POST",
    headers: { Authorization: `Basic ${PSN_BASIC}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ code, redirect_uri: PSN_REDIRECT, grant_type: "authorization_code", token_format: "jwt" }),
  });
  if (!t.ok) throw new Error(`token exchange failed (${t.status})`);
  const j = await t.json();
  if (!j.access_token) throw new Error("token exchange gave no access token");
  return j.access_token;
}

export async function psnTitles(token) {
  const out = [];
  for (let offset = 0, guard = 0; offset != null && guard < 20; guard++) {
    const r = await fetch(`https://m.np.playstation.com/api/gamelist/v2/users/me/titles?categories=ps4_game,ps5_native_game&limit=200&offset=${offset}`,
      { headers: { Authorization: `Bearer ${token}` } });
    if (!r.ok) throw new Error(`game list failed (${r.status})`);
    const j = await r.json();
    out.push(...(j.titles || []));
    offset = j.nextOffset != null && j.nextOffset > offset ? j.nextOffset : null;
  }
  return out;
}

// Applies PSN titles to tracked ps5/ps4 games. Returns the number changed. A title played on
// both PS4 and PS5 shows up twice; their hours add up.
export function applyPsnTitles(games, titles, log = []) {
  const hrs = new Map(), last = new Map();
  for (const t of titles) {
    const k = normalize(t.name || t.localizedName);
    hrs.set(k, (hrs.get(k) || 0) + psnDurationHours(t.playDuration));
    const lp = (t.lastPlayedDateTime || "").slice(0, 10);
    if (lp && (!last.get(k) || lp > last.get(k))) last.set(k, lp);
  }
  let changed = 0;
  for (const g of games) {
    if (!PSN_PLATFORMS.has(g.p)) continue;
    const k = normalize(PSN_NAME_ALIASES[g.t] || g.t);
    if (!hrs.has(k)) { log.push(`PSN: no play history for "${g.t}"`); continue; }
    const h = r1(hrs.get(k)) || null, lp = last.get(k) || null;
    if (h && g.actualHours !== h) { g.actualHours = h; changed++; }
    if (lp && g.lastPlayed !== lp && (!g.lastPlayed || lp > g.lastPlayed)) { g.lastPlayed = lp; changed++; }
  }
  return changed;
}

export async function syncPsn(games, log, warnings, npsso = process.env.PSN_NPSSO) {
  if (!npsso) { log.push("PSN: no PSN_NPSSO set, PS5 hours skipped"); return { ok: false }; }
  try {
    const titles = await psnTitles(await psnAccessToken(npsso));
    const n = applyPsnTitles(games, titles, log);
    log.push(`PSN: ${titles.length} titles read, ${n} updates`);
    return { ok: true, titles: titles.length };
  } catch (e) {
    log.push(`PSN failed: ${e.message}`);
    warnings.push(`PS5 hours not updated: ${e.message}`);
    return { ok: false };
  }
}

// ─── Switch ─────────────────────────────────────────────
// switch-play.json: {"version":1, "player": "<nickname counted>", "days": {"2027-01-04": {"Title": minutes}}}
export const SWITCH_PLATFORMS = new Set(["switch", "switch2"]);
export const SWITCH_NAME_ALIASES = {};

// Total tracked hours per tracked Switch game, as `trackedH`. Returns the number changed.
export function applySwitchPlay(games, play, log = []) {
  if (!play || !play.days) return 0;
  const mins = new Map();
  for (const day of Object.values(play.days))
    for (const [name, m] of Object.entries(day)) { const k = normalize(name); mins.set(k, (mins.get(k) || 0) + (Number(m) || 0)); }
  let changed = 0;
  const seen = new Set();
  for (const g of games) {
    if (!SWITCH_PLATFORMS.has(g.p)) continue;
    const k = normalize(SWITCH_NAME_ALIASES[g.t] || g.t);
    if (!mins.has(k)) continue;
    seen.add(k);
    const h = r1(mins.get(k) / 60);
    if (g.trackedH !== h) { g.trackedH = h; changed++; }
  }
  for (const k of mins.keys()) if (!seen.has(k)) log.push(`Switch: played "${k}" but no tracked Switch game has that title`);
  return changed;
}
