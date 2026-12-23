// One Sitting (Pick > Play): "I have 45 minutes" -> one achievement to chase, from the
// games Jonny has started and not finished to 100% (Jonny, 2026-12-22).
//
// How it picks, in order (all enforced by scripts/sitting.test.mjs):
//   1. The game: closest to 100% first. "Close" is effort, not a percentage: each locked
//      achievement costs -ln(share of players who have it), summed. Two common leftovers beat one
//      that 1% of players have, and both beat fifty of anything.
//   2. The achievement in that game: the rarest one that still fits the time (FITS of the unlocks
//      that rare landed inside it), so a longer sitting aims higher. When none fits, the most common.
//   3. "Another one" walks down the list, one per game before any game gets a second turn.
//   4. A hidden achievement nothing describes (no text, no guide card) is never a good first idea, so
//      those come after everything he could actually go and do (Jonny, 2026-12-22).
//
// THE TIME IS A GUESS, and the page says so. No source the tracker has knows how long one
// achievement takes (HowLongToBeat and IGDB time whole games). What it does have is his own unlock log, so
// pace() answers a smaller, true question: of his past unlocks about this rare, how many landed
// within N minutes of the unlock before it in the same game? A gap that ran past the sitting (or
// overnight) counts as a miss, and unlocks that popped within a minute of another don't count at
// all. Never word it as how long this achievement takes.
//
// Never offered: anything the unlock log already has, achievements nobody has (0%, usually broken),
// anything beyond the easy grabs in a game whose goal is just to beat it (hunts.js),
// ones he ticked by hand in a guide, ones with no rarity, "get all the others" capstones, and guide cards marked `long` in hunts.json
// (a whole run, or many hours). `casual` and dropped games never reach ach-locked.json.
// Data: ach-locked.json (scripts/locked.mjs, daily sync). Device choices live in `gt_sitting`.
//
// A pick with no guide card gets a web search link, since a hidden one says nothing about itself.
//
// GTSitting is DOM-free; Sitting paints it into #sitting.
(function (root) {
  const H = root.GTHunts || (typeof require === 'function' ? require('./hunts.js') : null);
  const TIMES = { 20: '20 min', 45: '45 min', 90: '90 min', 180: '3 hours' };
  const BANDS = [0, 5, 10, 20, 35, 50, 75, 101];
  const FITS = 0.6, MIN_SAMPLE = 20, FLOOR = 0.1;
  const CAPSTONE = /\b(all|every)( of the)?( the)?( other)? (achievements?|trophies|trophy)\b/i;

  // His own unlock gaps, by rarity band: [{ from, to, gaps: [minutes] }].
  function pace(unlocks) {
    const by = new Map(), bands = BANDS.slice(1).map((to, i) => ({ from: BANDS[i], to, gaps: [] }));
    for (const u of unlocks || []) {
      const k = `${u.src}|${u.game}`;
      if (!by.has(k)) by.set(k, []);
      by.get(k).push(u);
    }
    for (const list of by.values()) {
      list.sort((a, b) => a.ts - b.ts);
      for (let i = 1; i < list.length; i++) {
        const gap = (list[i].ts - list[i - 1].ts) / 60;
        if (list[i].pct == null || gap < 1) continue;
        const b = bands.find(x => list[i].pct >= x.from && list[i].pct < x.to);
        if (b) b.gaps.push(gap);
      }
    }
    return bands;
  }
  // { hit, of, share } for one rarity and a time, or null when he has too few to say.
  function odds(bands, pct, mins) {
    const b = bands.find(x => pct >= x.from && pct < x.to);
    if (!b || b.gaps.length < MIN_SAMPLE) return null;
    const hit = b.gaps.filter(g => g <= mins).length;
    return { hit, of: b.gaps.length, share: hit / b.gaps.length };
  }

  const cost = (left) => left.reduce((s, x) => s - Math.log(Math.max(x.pct == null ? FLOOR : x.pct, FLOOR) / 100), 0);

  // Every offer, best first: [{ g, a, left, odds, fits, card }]. `left` is how many the game still needs.
  function rank(games, locked, unlocks, { mins = 45, plats = null, skip = {}, hunts = [], ticks = {}, today = '' } = {}) {
    const bands = pace(unlocks), rows = [];
    for (const g of games) {
      const entry = locked && locked.games && locked.games[g.id];
      if (!entry || g.casual || g.s === 'dropped') continue;
      if (plats && !plats.includes(g.p)) continue;
      if (skip[g.id] && skip[g.id] > today) continue;
      // The saved list can be days behind the game: never started or finished since means nothing to offer.
      if (!Array.isArray(g.achCount) || g.achCount[0] < 1 || g.achCount[0] >= g.achCount[1]) continue;
      const got = H.unlockedBy(g.id, unlocks);
      const left = entry.left.filter(x => !got[H.norm(x.n)]);
      const need = g.achCount[1] - g.achCount[0];   // a platinum counts too
      const hunt = hunts.find(h => h.id === g.id);
      const cards = new Map(((hunt && hunt.parts) || []).flatMap(p => p.a).map(a => [H.norm(a.n), a]));
      // Just beating it? Then only what the guide says to grab on the way (hunts.js, goalOf).
      const only = hunt && (hunt.parts || []).length && H.goalOf(hunt, g) === 'beat' ? new Set((hunt.beat.grab || []).map(H.norm)) : null;
      const offers = left.filter(x => (!only || only.has(H.norm(x.n))) && x.pct > 0 && !CAPSTONE.test(x.d || '') && !ticks[H.keyOf(g, x.n)]).map(a => {
        const o = odds(bands, a.pct, mins);
        return { g, a, left: need, odds: o, fits: !!o && o.share >= FITS, card: cards.get(H.norm(a.n)) || null };
      }).filter(x => !(x.card && x.card.long));
      if (!offers.length) continue;
      const told = offers.filter(x => x.a.d || x.card), blind = offers.filter(x => !x.a.d && !x.card);
      const by = (dir) => (x, y) => dir * (x.a.pct - y.a.pct) || x.a.n.localeCompare(y.a.n);
      const queue = (xs) => [...xs.filter(x => x.fits).sort(by(1)), ...xs.filter(x => !x.fits).sort(by(-1))];
      rows.push({ cost: cost(left), told: queue(told), blind: queue(blind) });
    }
    const round = (key) => {
      const list = rows.map(r => ({ cost: r.cost, xs: r[key] })).filter(r => r.xs.length);
      // A game with something that fits goes ahead of one with nothing that does.
      list.sort((x, y) => y.xs[0].fits - x.xs[0].fits || x.cost - y.cost);
      const out = [];
      for (let i = 0; list.some(r => r.xs[i]); i++) for (const r of list) if (r.xs[i]) out.push(r.xs[i]);
      return out;
    };
    return [...round('told'), ...round('blind')];
  }

  const api = { TIMES, FITS, pace, odds, cost, rank };
  root.GTSitting = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;

  // ─── The card ───────────────────────────────────────────
  if (typeof document === 'undefined') return;
  const STORE = 'gt_sitting', SKIP_DAYS = 90;
  let mem = { mins: 45, device: 'any', skip: {} }, at = 0, locked = null, loading = null;
  try { mem = Object.assign(mem, JSON.parse(localStorage.getItem(STORE) || '{}')); } catch (e) {}
  if (!TIMES[mem.mins]) mem.mins = 45;
  const save = () => { try { localStorage.setItem(STORE, JSON.stringify(mem)); } catch (e) {} };
  const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  // Like Hunts.load: a visit more than a few minutes later asks again, and a failed answer keeps the last list.
  // Hunts already fetches the locked list for its rarity numbers, so both come from one request.
  const load = () => loading || (loading = Hunts.load().then(() => { locked = Hunts.locked() || locked; }).finally(() => { loading = null; }));

  function offerHtml(o, n) {
    const { g, a, card } = o;
    const spoiler = (s) => `<details class="st-hid"><summary>Hidden achievement: show what it asks</summary><p>${esc(s)}</p></details>`;
    const what = a.d ? (a.h ? spoiler(a.d) : `<p class="st-d">${esc(a.d)}</p>`)
      : card ? (a.h ? spoiler(card.r) : `<p class="st-d">${esc(card.r)}</p>`) : '<p class="st-d dim">Hidden: the game doesn’t say how to get it.</p>';
    const guess = o.odds ? `<b>${o.fits ? 'Could fit' : 'A long shot'}.</b> ${o.odds.hit} of your ${o.odds.of} past unlocks about this rare came within ${TIMES[mem.mins]} of the one before. That’s a guess from your pace, not a real length.`
      : '<b>No guess on time.</b> You don’t have enough unlocks this rare to go by.';
    return `<div class="st-pick"><div class="st-game">${thumbEl(g)}<div><div class="st-gt">${esc(g.t)}</div><div class="st-meta">${pb(g.p)} ${o.left} from 100%</div></div></div>
      <h3>${esc(a.n)}</h3>${what}
      ${a.miss ? '<p class="hn-flag">⚠ Missable: it can be locked out partway through a run.</p>' : ''}${card && card.flag ? `<p class="hn-flag">⚠ ${esc(card.flag)}</p>` : ''}
      ${card ? `<p class="hn-nudge"><b>Nudge</b> ${esc(card.nudge)}</p>` : ''}
      <p class="st-why">${a.pct}% of players have it. ${guess}</p>
      <div class="st-acts">${card ? `<button type="button" class="sh-btn primary" data-st="guide">Open the guide</button>` : `<a class="sh-btn" href="https://duckduckgo.com/?q=${encodeURIComponent(`${g.t} "${a.n}" achievement`)}" target="_blank" rel="noopener">Look it up ↗</a>`}
        ${n > 1 ? '<button type="button" class="sh-btn" data-st="next">Another one</button>' : ''}<button type="button" class="sh-btn" data-st="skip">Not this game</button></div></div>`;
  }

  let shown = null;
  function paint() {
    const el = document.getElementById('sitting'); if (!el) return;
    const head = '<h2 class="slabel" id="sitting-heading">One sitting: an achievement to chase</h2>';
    if (!locked || !locked.games) {
      el.innerHTML = `${head}<div class="empty">Nothing to pick from yet. The next daily sync saves what’s still locked in your games.</div>`; return;
    }
    // Without the unlock log it could suggest something he already has.
    if (!Hunts.ready()) { el.innerHTML = `${head}<div class="empty">Couldn’t load your unlocks. Open this tab again to retry.</div>`; return; }
    const today = ymd(new Date()), D = GTPick.DEVICES;
    const mine = G.filter(g => locked.games[g.id]);
    const devs = Object.keys(D).filter(k => k === 'any' || mine.some(g => D[k].plats.includes(g.p)));
    if (!devs.includes(mem.device)) mem.device = 'any';
    const skips = Object.keys(mem.skip).filter(id => mem.skip[id] > today);
    const list = rank(G, locked, Hunts.unlocks(), { mins: mem.mins, plats: D[mem.device].plats, skip: mem.skip, hunts: Hunts.guides(), ticks: Hunts.ticks(), today });
    shown = list.length ? list[at % list.length] : null;
    const chip = (k, v, label) => `<button type="button" class="chip" data-st="${k}" data-v="${v}" aria-pressed="${String(mem[k]) === String(v)}">${label}</button>`;
    el.innerHTML = `${head}<div class="st-box"><div class="chips" role="group" aria-label="How long have you got">${Object.keys(TIMES).map(v => chip('mins', v, TIMES[v])).join('')}</div>
      ${devs.length > 2 ? `<div class="chips" role="group" aria-label="Which device">${devs.map(v => chip('device', v, D[v].label)).join('')}</div>` : ''}
      <div aria-live="polite">${shown ? offerHtml(shown, list.length) : '<div class="empty">Nothing left to chase here.</div>'}</div>
      ${skips.length ? `<button type="button" class="st-back" data-st="unskip">${skips.length} game${skips.length === 1 ? '' : 's'} set aside · bring back</button>` : ''}</div>`;
  }
  function render() {
    const el = document.getElementById('sitting'); if (!el || !LOADED) return;
    if (!el.firstChild) el.innerHTML = '<h2 class="slabel" id="sitting-heading">One sitting: an achievement to chase</h2><div class="skel" style="height:420px"></div>';
    load().then(paint);
  }
  document.addEventListener('click', (e) => {
    const b = e.target.closest('#sitting [data-st]'); if (!b) return;
    const k = b.dataset.st;
    if (k === 'guide') return Hunts.open(shown.g.id, shown.a.n);
    if (k === 'next') at++;
    else at = 0;
    if (k === 'mins') mem.mins = Number(b.dataset.v);
    if (k === 'device') mem.device = b.dataset.v;
    if (k === 'skip') { const d = new Date(); mem.skip[shown.g.id] = ymd(new Date(d.getFullYear(), d.getMonth(), d.getDate() + SKIP_DAYS)); }
    if (k === 'unskip') mem.skip = {};
    save(); paint();
    const again = document.querySelector(`#sitting [data-st="${k}"]${b.dataset.v ? `[data-v="${b.dataset.v}"]` : ''}`) || document.querySelector('#sitting .chip');
    if (again) again.focus({ preventScroll: true });
  });

  root.Sitting = { render };
})(typeof globalThis !== 'undefined' ? globalThis : this);
