// Hunts (the guides view, opened from a game): Jonny's achievement guides, ticking themselves off from the synced
// unlocks (Jonny, 2026-12-22: "1-3 sound great" to "your achievement guides live in the tracker and
// tick themselves off").
//
// Two files, two owners:
//   - hunts.json: the guides, written by a session PR or by Beast's guide writer (which can only
//     open a PR; it never pushes to main). Shape:
//       { hunts: [{ id (games.json id), made, goal?, sources: [name or { n, u: "https://…" }],
//           before?: [line],                                  // "Before anything": missables, lock-ins
//           rate?: { skill, grind (1-10), beat, full (how long, as text), why: { skill, grind },
//             from: [{ k: guide|time|players, s, u? }] },     // the three kinds of source
//           beat?: { parts: [{ t, d, note?, a: [step] }], grab?: [card name] },
//           parts?: [{ t, d, extra?, note?, a: [card] }],     // in the order to do them
//           counters?: { t, d, x: [{ n, of, s }] } }] }
//
// TWO ROUTES PER GAME (Jonny, 2026-12-22: "I need a way to choose if I want to 100% or just beat
// the game"). `beat` is the way to the credits, `parts` is every achievement. The goal is saved on
// the game, in the field that already meant it: `mastery: "in-progress"` = going for 100%, null =
// just beat it (the default). So the sync still turns it into 100pct/platinum by itself, and One
// Sitting and Duet follow it. The switch on the guide only changes what you're looking at.
//     step = a card, plus `ach?`: the achievement that proves it's done. The main path is a line, so
//       a done step also ticks every step before it, except in parts marked `any: true` (arcs the
//       game lets you play in any order), which only tick within themselves until a later part does.
//       `grab` names cards worth taking on the way. `opt: true` = a step he can skip: it isn't counted,
//       isn't next, and never ticks because of a later one.
//     rate: skill is how hard, grind is how many extra hours after the credits (1-3 under 5, 4-6 up
//       to 20, 7+ over 20). A missing kind of source shows as "2 of 3 sources", never as a guess.
//     card = { n (the EXACT achievement name, which is the join), r (requirement), g? (trophy
//       grade), flag? (warning), ok? (a checked fact), nudge, hint, full: [line],
//       list?: [thing to find, tickable], of?: how many there really are (a shorter list says so),
//       with?: [names of cards to do on the same trip], src?: [index into sources],
//       long?: true (a whole run or many hours, so One Sitting never offers it) }. A line starting "Unconfirmed:" is shown as such.
//     `goal` + `extra` parts: what the headline goal counts (Yōtei's Platinum leaves DLC out).
//     This repo is public, so a guide says nothing private.
//   - ach-locked.json (bot): how rare each open card is. Optional: without it the cards just don't say.
//   - achievements-log.json (bot): an unlock row whose `id` is the guide's game and whose name
//     matches a card (case, accents and punctuation ignored) ticks that card, with its date.
//
// Spoilers stay folded: the nudge shows, the hint and the full answer each need a tap. That order is
// the point of the guides, so don't open them by default.
//
// The sync is daily, so a card can also be ticked by hand. That is per device (localStorage
// `gt_hunts`: ticks, sub-list ticks and counters by "gameId:name") and only ever fills the gap: once
// the sync sees the unlock, the log's tick takes over and can't be undone here. Hand ticks are
// counted apart ("+1 ticked by you"), never mixed into the synced number.
//
// GTHunts is DOM-free and unit-tested (scripts/hunts.test.mjs); Hunts paints it.
(function (root) {
  const norm = (s) => String(s == null ? '' : s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
  const keyOf = (hunt, name) => `${hunt.id}:${norm(name)}`;
  // The three kinds of source behind a rating.
  const KINDS = { guide: 'Trophy guides', time: 'Time to finish', players: 'Who has it' };

  // { normalized name: unlock row } for one game. The first unlock wins (a PS4 and a PS5 list can
  // both hold the same trophy).
  function unlockedBy(id, unlocks) {
    const m = Object.create(null);   // no inherited names: an achievement can be called "Constructor"
    for (const u of unlocks || []) {
      if (u.id !== id) continue;
      const k = norm(u.name);
      if (!m[k] || u.ts < m[k].ts) m[k] = u;
    }
    return m;
  }

  // One guide against the log: every card with its state ('done' = synced, 'mine' = ticked by hand,
  // 'open'), counts per part, and the first open card as `next`.
  // `earned`/`total` are the game's own achievement count, not the guide's: a guide may only cover
  // what was left when it was written.
  function progress(hunt, game, unlocks, ticks = {}) {
    const got = unlockedBy(hunt.id, unlocks);
    let next = null, mine = 0;
    const parts = (hunt.parts || []).map(p => {
      const cards = p.a.map(a => {
        const u = got[norm(a.n)], k = keyOf(hunt, a.n);
        const state = u ? 'done' : ticks[k] ? 'mine' : 'open';
        if (state === 'mine') mine++;
        if (state === 'open' && !next) next = a;
        return { a, key: k, state, ts: u ? u.ts : null, pct: u && u.pct != null ? u.pct : null };
      });
      return { p, cards, left: cards.filter(c => c.state === 'open').length };
    });
    const count = game && Array.isArray(game.achCount) ? game.achCount : null;
    const cards = parts.flatMap(p => p.cards.map(c => ({ ...c, extra: !!p.p.extra })));
    const logged = Object.keys(got).length;
    const total = count ? count[1] : cards.length;
    const earned = Math.min(total, count ? Math.max(count[0], logged) : cards.filter(c => c.state === 'done').length);
    const main = cards.filter(c => !c.extra);
    return { parts, next, mine, earned, total, left: total - earned,
      goal: hunt.goal ? { name: hunt.goal, earned: main.filter(c => c.state === 'done').length, total: main.length } : null };
  }

  // The route the game is on: 'beat' unless he's going for 100% (or already has it), or the guide
  // only has one route.
  const goalOf = (hunt, game) => !hunt.beat ? 'full' : !(hunt.parts || []).length ? 'beat' : game && game.mastery ? 'full' : 'beat';

  // The steps of the beat-it route in a row, and whether step j being done means step i is too.
  // Something he can skip proves nothing and is proven by nothing; chapters in any order don't vouch for each other.
  const stepsOf = (hunt) => hunt.beat.parts.flatMap((p, pi) => p.a.map(a => ({ a, pi, any: !!p.any, opt: !!a.opt, key: `${hunt.id}:beat:${norm(a.n)}` })));
  const proves = (flat, j, i) => j === i || (j > i && !flat[i].opt && !flat[j].opt && (flat[j].pi === flat[i].pi || !(flat[j].any && flat[i].any)));
  // Tapping a ticked step clears it, and with it the later ticks that vouched for it: the keys to drop.
  function untick(hunt, key) {
    const flat = hunt.beat ? stepsOf(hunt) : [], i = flat.findIndex(x => x.key === key);
    return i < 0 ? [key] : flat.filter((x, j) => proves(flat, j, i)).map(x => x.key);
  }

  // The beat-it route: every step with its state, plus the cards to grab on the way.
  function beatProgress(hunt, game, unlocks, ticks = {}) {
    if (!hunt.beat) return null;
    const got = unlockedBy(hunt.id, unlocks), over = !!game && game.s === 'done';
    const flat = stepsOf(hunt);
    // Is step i done, by itself or because of a later one? `proof` says which steps count by themselves.
    const after = (i, proof) => flat.some((x, j) => proof(x) && proves(flat, j, i));
    const synced = (x) => !!(x.a.ach && got[norm(x.a.ach)]);
    let i = -1, next = null, mine = 0;
    const parts = hunt.beat.parts.map(p => {
      const cards = p.a.map(a => {
        i++;
        const u = a.ach ? got[norm(a.ach)] : null, key = flat[i].key;
        const state = (over && !a.opt) || after(i, synced) ? 'done' : after(i, x => synced(x) || ticks[x.key]) ? 'mine' : 'open';
        if (state === 'mine' && !a.opt) mine++;
        if (state === 'open' && !next && !a.opt) next = a;
        return { a, key, state, ts: u ? u.ts : null, pct: null };
      });
      return { p, cards, left: cards.filter(c => c.state === 'open' && !c.a.opt).length };
    });
    const left = parts.reduce((n, p) => n + p.left, 0), total = flat.filter(x => !x.opt).length;
    const want = new Set((hunt.beat.grab || []).map(norm));
    const grab = progress(hunt, game, unlocks, ticks).parts.flatMap(p => p.cards).filter(c => want.has(norm(c.a.n)));
    return { parts, next, mine, grab, total, left, earned: total - left };
  }

  // Games he's playing first, then unfinished guides with the closest to done on top; finished ones sink.
  function order(list) {
    const playing = (x) => !!(x.g && x.g.s === 'playing');
    return [...list].sort((x, y) => (x.pr.left === 0) - (y.pr.left === 0) || playing(y) - playing(x) || x.pr.left - y.pr.left);
  }

  // The guides to show, each with its game. `casual` games keep their achievements to themselves here
  // as everywhere else, so they have no guide either.
  const shown = (hunts, gameOf) => (hunts || []).map(h => ({ h, g: gameOf(h.id) })).filter(x => x.g && !x.g.casual);

  // Unlock dates are Eastern like every other date in the tracker, so a trip doesn't move them a day.
  const day = (ts) => new Date(ts * 1000).toLocaleDateString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric' });

  // What's wrong with a hunts.json, as a list of plain sentences (the tests run it on the real file).
  function problems(doc, games) {
    const out = [], ids = new Set((games || []).map(g => g.id)), seen = new Set();
    for (const h of (doc && doc.hunts) || []) {
      const at = `hunt ${h.id}`;
      if (!ids.has(h.id)) out.push(`${at}: no game with that id`);
      if (seen.has(h.id)) out.push(`${at}: listed twice`);
      seen.add(h.id);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(h.made || '')) out.push(`${at}: "made" isn't a date`);
      // Everything the tab loops over has to be a list, or opening the guide would break the page.
      const lists = (x, ...ks) => ks.every(k => Array.isArray(x[k]));
      if (!lists(h, 'sources')) out.push(`${at}: "sources" isn't a list`);
      const web = (u) => /^https:\/\/[^\s"'<>]+$/.test(u);
      for (const s of lists(h, 'sources') ? h.sources : []) if (typeof s !== 'string' && !(s && s.n && web(s.u))) out.push(`${at}: a source has no name or no https link`);
      if (h.before != null && !Array.isArray(h.before)) out.push(`${at}: "before" isn't a list`);
      if (h.rate) {
        const r = h.rate, ten = (v) => Number.isInteger(v) && v >= 1 && v <= 10;
        if (!Array.isArray(r.from) || !r.from.length || r.from.some(f => !f || !KINDS[f.k] || !f.s || (f.u != null && !web(f.u)))) out.push(`${at}: the rating's sources aren't right`);
        if (!r.beat) out.push(`${at}: the rating doesn't say how long it takes to beat`);
        if (((h.parts || []).length || r.skill != null || r.grind != null) && (!ten(r.skill) || !ten(r.grind) || !r.why || !r.why.skill || !r.why.grind)) out.push(`${at}: skill and grind need a score from 1 to 10 and a reason`);
      }
      if (h.counters && (!lists(h.counters, 'x') || h.counters.x.some(c => !c.n || !(c.of > 0)))) out.push(`${at}: a counter has no name or total`);
      const beat = h.beat ? h.beat.parts : [];
      if (h.beat && (!Array.isArray(beat) || !beat.length)) { out.push(`${at}: the beat-it route has no parts`); continue; }
      const names = new Set(), steps = new Set(), cardNames = new Set((h.parts || []).flatMap(p => p.a || []).map(a => norm(a.n)));
      const grab = h.beat && h.beat.grab;
      if (grab != null && !Array.isArray(grab)) out.push(`${at}: "grab" isn't a list`);
      for (const n of Array.isArray(grab) ? grab : []) if (!cardNames.has(norm(n))) out.push(`${at}: "${n}" is to grab on the way but has no card`);
      for (const [p, isStep] of [...beat.map(p => [p, true]), ...(h.parts || []).map(p => [p, false])]) {
        if (!p.t || !(p.a || []).length) out.push(`${at}: a part has no title or no cards`);
        for (const a of p.a || []) {
          const k = norm(a.n), used = isStep ? steps : names;
          if (!k || used.has(k)) out.push(`${at}: card "${a.n}" is unnamed or repeated`);
          used.add(k);
          if (Array.isArray(a.list) && new Set(a.list.map(norm)).size !== a.list.length) out.push(`${at}: "${a.n}" lists the same thing twice, so its ticks would move together`);
          for (const w of a.with || []) if (!cardNames.has(norm(w)) || norm(w) === k) out.push(`${at}: "${a.n}" shares a trip with "${w}", which has no card`);
          for (const i of a.src || []) if (!(h.sources || [])[i]) out.push(`${at}: "${a.n}" points at source ${i}, which isn't there`);
          if (a.of != null && !(a.of > 0 && Array.isArray(a.list) && a.list.length <= a.of)) out.push(`${at}: "${a.n}" lists more than there are`);
          for (const f of ['r', 'nudge', 'hint']) if (!a[f]) out.push(`${at}: "${a.n}" has no ${f}`);
          for (const f of ['full', 'list', 'with', 'src']) if (a[f] != null && !Array.isArray(a[f])) out.push(`${at}: "${a.n}" has a ${f} that isn't a list`);
          if (!(a.full || []).length && !(a.list || []).length) out.push(`${at}: "${a.n}" has no full answer`);
        }
      }
      if (!(h.parts || []).length && !beat.length) out.push(`${at}: no parts`);
    }
    return out;
  }

  const api = { norm, keyOf, unlockedBy, progress, goalOf, beatProgress, untick, order, shown, day, problems, KINDS };
  root.GTHunts = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;

  // ─── The tab ────────────────────────────────────────────
  if (typeof document === 'undefined') return;
  const STORE = 'gt_hunts';
  let mem = { ticks: {}, subs: {}, n: {}, view: {}, open: null };
  try { mem = Object.assign(mem, JSON.parse(localStorage.getItem(STORE) || '{}')); } catch (e) {}
  const save = () => { try { localStorage.setItem(STORE, JSON.stringify(mem)); } catch (e) {} };
  // For the second screen, which shares these ticks.
  function tick(key, on) { if (on) mem.ticks[key] = 1; else delete mem.ticks[key]; save(); }
  // Another tab changed them: take its ticks before this one saves over them.
  addEventListener('storage', (e) => {
    if (e.key !== STORE) return;
    let now = {}; try { now = JSON.parse(e.newValue || '{}') || {}; } catch (err) { return; }
    for (const k of ['ticks', 'subs', 'n']) mem[k] = now[k] || {};
    if (doc) paint();
  });
  const KEEP = 5 * 60000;   // coming back to the tab later than this asks for the log again
  let doc = null, unlocks = [], locked = null, gotRare = false, loading = null, failed = false, at = 0;

  // The guides file by itself, for the Guide buttons on other views. The browser keeps its copy and only
  // downloads it again when it changed.
  let book = null, bookAt = 0, books = [];
  function getBook() {
    if (book && Date.now() - bookAt < KEEP) return book;
    bookAt = Date.now();
    return book = fetch('hunts.json', { cache: 'no-cache' }).then(r => { if (!r.ok) throw new Error(`hunts.json ${r.status}`); return r.json(); })
      .then(d => { books = d.hunts || []; return d; }).catch(e => { book = null; throw e; });
  }
  const index = () => getBook().catch(() => {});
  const has = (id) => shown(books, byId).some(x => x.h.id === id);

  function load() {
    if (loading) return loading;
    const recent = doc && Date.now() - at < KEEP;
    if (recent && gotRare) return Promise.resolve();
    const get = (f) => fresh(f).then(r => { if (!r.ok) throw new Error(`${f} ${r.status}`); return r.json(); });
    // On its own, so One Sitting still has the locked list when one of the other two fails.
    // It's an extra, so a slow one is only waited on for a few seconds.
    const rare = Promise.race([get('ach-locked.json'), new Promise((_, no) => setTimeout(no, 6000))]).then(k => { locked = k; gotRare = true; }).catch(() => { gotRare = false; });
    loading = (recent ? rare : Promise.all([getBook(), get('achievements-log.json')])
      .then(([h, l]) => { doc = h; unlocks = l.unlocks || []; at = Date.now(); failed = false; })
      .catch(() => { failed = !doc; }))   // keep what's already on screen; the next visit tries again
      .then(() => rare)
      .finally(() => { loading = null; });
    return loading;
  }

  const sec = () => document.getElementById('hunts');
  // Each guide with its goal, the route on screen (`v`) and that route's progress (`pr`).
  // The guide opened from its game goes on top, so it sits right under the way back.
  let first = 0;
  const list = () => order(shown(doc && doc.hunts, byId).map(x => {
    const goal = goalOf(x.h, x.g), both = !!x.h.beat && !!(x.h.parts || []).length, v = both ? mem.view[x.h.id] || goal : goal;
    return { ...x, goal, both, v, pr: v === 'beat' ? beatProgress(x.h, x.g, unlocks, mem.ticks) : progress(x.h, x.g, unlocks, mem.ticks) };
  })).sort((a, b) => (b.h.id === first) - (a.h.id === first));
  const rarity = (h) => new Map((((locked && locked.games && locked.games[h.id]) || {}).left || []).map(x => [norm(x.n), x.pct]));
  const link = (s) => typeof s === 'string' ? esc(s) : `<a href="${esc(s.u)}" target="_blank" rel="noopener">${esc(s.n)}</a>`;
  const line = (s) => `<li${/^Unconfirmed:/.test(s) ? ' class="unc"' : ''}>${esc(s)}</li>`;

  function cardHtml(c, h, rare) {
    const a = c.a, on = c.state !== 'open', pct = rare && rare.get(norm(a.n));
    const what = `${a.opt ? 'Optional · ' : ''}${esc(a.r)}${a.g ? ` · ${esc(a.g)}` : ''}${pct != null ? ` · ${pct}% have it` : ''}`;
    const src = (a.src || []).map(i => h.sources[i]).filter(Boolean);
    return `<article class="hn-card" data-key="${esc(c.key)}" data-state="${c.state}">
      <div class="hn-top"><button type="button" class="hn-tick" role="checkbox" aria-checked="${on}" aria-label="${esc(a.n)}"></button>
        <div><h4>${esc(a.n)}</h4><div class="hn-req">${what}</div></div></div>
      ${a.flag ? `<p class="hn-flag">⚠ ${esc(a.flag)}</p>` : ''}${a.with ? `<p class="hn-with">Same trip: ${a.with.map(esc).join(', ')}</p>` : ''}
      <p class="hn-nudge"><b>Nudge</b> ${esc(a.nudge)}</p>
      <details><summary>Hint</summary><p>${esc(a.hint)}</p></details>
      <details><summary>Full answer</summary>${a.ok ? `<p class="hn-ok">✓ ${esc(a.ok)}</p>` : ''}${a.list ? `<ul class="hn-subs">${a.list.map((s) => {
        const k = `${c.key}:${norm(s)}`;   // by its words, so reordering a guide keeps the ticks
        return `<li><label><input type="checkbox" data-sub="${esc(k)}"${mem.subs[k] ? ' checked' : ''}><span>${esc(s)}</span></label></li>`;
      }).join('')}</ul>${a.of > a.list.length ? `<p class="hn-short">${a.list.length} of ${a.of} found so far. No source had the rest.</p>` : ''}` : ''}${(a.full || []).length ? `<ul class="hn-full">${a.full.map(line).join('')}</ul>` : ''}${src.length ? `<p class="hn-from">From ${src.map(link).join(', ')}</p>` : ''}</details></article>`;
  }
  const doneRow = (c) => `<li><span class="hn-dn">✓ ${esc(c.a.n)}</span><span class="hn-when">${c.ts ? day(c.ts) : ''}${c.pct != null ? ` · ${c.pct}% have it` : ''}</span></li>`;

  // On the beat-it route the chapters he hasn't started stay folded: a shorter page, and their names are spoilers.
  function partHtml(x, h, rare, fold) {
    const done = x.cards.filter(c => c.state === 'done'), rest = x.cards.filter(c => c.state !== 'done');
    const row = done.length ? `<details class="hn-done"><summary>✓ ${rest.length ? `${done.length} done here` : `All ${done.length} done`}</summary><ul>${done.map(doneRow).join('')}</ul></details>` : '';
    if (fold) return `<details class="hn-part hn-fold"><summary><span>Later: ${rest.length} step${rest.length === 1 ? '' : 's'}${x.p.any ? ' (chapters in any order)' : ''}</span></summary>${partHtml(x, h, rare)}</details>`;
    return `<div class="hn-part${rest.length ? '' : ' all'}"><h3>${esc(x.p.t)}</h3>${rest.length ? `<p class="hn-d">${esc(x.p.d)}</p>` : ''}${row}
      ${rest.length ? `<div class="hn-grid">${rest.map(c => cardHtml(c, h, rare)).join('')}</div>` : ''}${x.p.note && rest.length ? `<p class="hn-d">${esc(x.p.note)}</p>` : ''}</div>`;
  }
  function counterHtml(h, c) {
    const k = keyOf(h, c.n), v = Math.min(c.of, Math.max(0, mem.n[k] || 0));
    return `<div class="hn-ct" data-n="${esc(k)}" data-of="${c.of}"><b>${esc(c.n)}</b><span class="hn-step"><button type="button" data-d="-1" aria-label="One fewer: ${esc(c.n)}">−</button>
      <output>${v} / ${c.of}</output><button type="button" data-d="1" aria-label="One more: ${esc(c.n)}">+</button></span><small>${esc(c.s)}</small></div>`;
  }
  const countLine = ({ pr, v, g }) => v === 'beat' ? (g.s === 'done' ? '<b>Beaten</b>' : `<b>Beat it</b> · ${pr.earned} of ${pr.total} steps${pr.mine ? ` · ${pr.mine} ticked by you` : ''}`) : `<b>${pr.earned} of ${pr.total}</b>${pr.goal ? ` · ${esc(pr.goal.name)} ${pr.goal.earned} of ${pr.goal.total}` : ''}${pr.left ? ` · ${pr.left} left` : ' · 100%'}${pr.mine ? ` · +${pr.mine} ticked by you` : ''}`;

  function huntHtml(x, open) {
    const { h, g, pr } = x, id = `hn-${h.id}`;
    return `<div class="hn" data-hunt="${h.id}">
      <button type="button" class="hn-head" aria-expanded="${open}" aria-controls="${id}">${thumbEl(g)}
        <span class="hn-main"><span class="hn-title">${esc(g.t)}</span>
          <span class="hn-bar" aria-hidden="true"><i style="width:${pr.total ? pr.earned / pr.total * 100 : 0}%"></i></span>
          <span class="hn-count">${countLine(x)}</span></span><span class="hn-arr" aria-hidden="true">${open ? '▼' : '▶'}</span></button>
      <div class="hn-body" id="${id}"${open ? '' : ' hidden'}>${open ? bodyHtml(x) : ''}</div></div>`;
  }
  // A guide with a goal of its own (Platinum) rates and names that, not every last DLC trophy.
  const nameOf = (h, k) => k === 'beat' ? 'Beat it' : h.goal || '100%';
  function routeHtml({ h, g, goal, both, v }) {
    if (!both) return '';
    const btn = (k) => `<button type="button" class="hn-rt" data-route="${k}" aria-pressed="${v === k}"><span>${k === 'beat' ? '🏁' : '🏆'} ${esc(nameOf(h, k))}</span>${h.rate && h.rate[k] ? `<small>${esc(h.rate[k])}</small>` : ''}</button>`;
    const done = g.mastery && g.mastery !== 'in-progress';
    const set = done ? '' : v === goal ? `<span>${esc(nameOf(h, goal))} is your goal.</span>`
      : `<button type="button" class="hn-set" data-goal="${v}">Make ${esc(nameOf(h, v))} my goal</button>`;
    return `<div class="hn-routes" role="group" aria-label="Which route">${btn('beat')}${btn('full')}</div>${set ? `<p class="hn-goal">${set}</p>` : ''}`;
  }
  const bar = (n, v, w = Math.min(10, Math.max(0, Number(v) || 0))) => `<div class="hn-rate"><b>${n}</b><span class="hn-pips" aria-hidden="true"><i style="width:${w * 10}%"></i></span><span class="hn-of">${w}/10</span></div>`;
  function rateHtml({ h }) {
    const r = h.rate; if (!r || !r.skill || !r.why) return '';
    const kinds = new Set(r.from.map(f => f.k)).size;
    return `<div class="hn-rates"><p class="hn-d">How hard is ${esc(h.goal ? `the ${h.goal}` : '100%')}?</p>${bar('Skill', r.skill)}${bar('Grind', r.grind)}
      <details><summary>Why · ${kinds} of 3 sources</summary><p><b>Skill:</b> ${esc(r.why.skill)}</p><p><b>Grind:</b> ${esc(r.why.grind)}</p>
      <ul class="hn-full">${r.from.map(f => `<li><b>${KINDS[f.k]}:</b> ${f.u ? `<a href="${esc(f.u)}" target="_blank" rel="noopener">${esc(f.s)}</a>` : esc(f.s)}</li>`).join('')}</ul>
      <p class="hn-d">The scores are a reading of these sources, not anyone’s official number.</p></details></div>`;
  }
  const beforeHtml = ({ h }) => (h.before || []).length ? `<div class="hn-before"><b>⚠ Before anything</b><ul>${h.before.map(line).join('')}</ul></div>` : '';
  const nextHtml = ({ pr }) => pr.next && pr.left > 1 ? `<button type="button" class="hn-next" data-next="${esc(pr.next.n)}"><small>Do this next</small><b>${esc(pr.next.n)}</b><span>${esc(pr.next.nudge)}</span></button>` : '<span class="hn-next" hidden></span>';   // keeps its place: a tick can bring it back
  function grabHtml({ h, pr, v }, rare) {
    const open = v === 'beat' ? pr.grab.filter(c => c.state !== 'done') : [];
    return open.length ? `<div class="hn-part"><h3>Worth grabbing on the way</h3><p class="hn-d">Quick ones, and ones more players have than have finished the game.</p><div class="hn-grid">${open.map(c => cardHtml(c, h, rare)).join('')}</div></div>` : '';
  }
  const bodyHtml = (x, h = x.h, rare = rarity(x.h)) => `${routeHtml(x)}${rateHtml(x)}${beforeHtml(x)}${nextHtml(x)}${x.pr.parts.map((p, i) => partHtml(p, h, rare, x.v === 'beat' && !!p.left && !p.cards.some(c => c.state !== 'open') && x.pr.parts.slice(0, i).some(q => q.left))).join('')}${grabHtml(x, rare)}
    ${h.counters && x.v === 'full' ? `<div class="hn-part"><h3>${esc(h.counters.t)}</h3><p class="hn-d">${esc(h.counters.d)}</p><div class="hn-cts">${h.counters.x.map(c => counterHtml(h, c)).join('')}</div></div>` : ''}
    <p class="hn-src">Written ${esc(fmtDate(h.made))} from ${h.sources.map(link).join(', ')}. Grey italic lines are unconfirmed.</p>`;

  function paint() {
    const el = sec(); if (!el) return;
    if (failed) { el.innerHTML = '<h2 class="slabel" id="hunts-heading">Guides</h2><div class="empty">Couldn’t load the guides. Go back and open one again to retry.</div>'; return; }
    const xs = list();
    // One guide open at a time: the last one you opened, or the closest to done on a first visit.
    const openId = mem.open == null ? (xs[0] && xs[0].pr.left ? xs[0].h.id : 0) : mem.open;
    el.innerHTML = `<h2 class="slabel" id="hunts-heading">Guides</h2>
      <p class="hn-lead">Cards tick themselves when the daily sync sees the unlock. Got one today? Tap its circle to tick it early on this device.</p>
      ${xs.length ? xs.map(x => huntHtml(x, x.h.id === openId)).join('') : '<div class="empty">No guides yet.</div>'}`;
  }
  function render() {
    const el = sec(); if (!el || !LOADED) return;
    if (!doc && !failed) el.innerHTML = '<h2 class="slabel" id="hunts-heading">Guides</h2><div class="skel" style="height:92px"></div>';
    load().then(paint);
  }
  // Open a guide from its game, or from One Sitting at one card (at its top when the card is already done).
  function openHunt(id, name) {
    mem.open = first = Number(id); save();
    if (root.showTab) { root.showTab('hunts'); root.scrollTo(0, 0); }
    load().then(() => {
      const find = () => { paint(); const hn = document.querySelector(`[data-hunt="${Number(id)}"]`); return [hn, hn && name && [...hn.querySelectorAll('.hn-card')].find(c => c.dataset.key === keyOf({ id }, name))]; };
      let [hn, card] = find(); if (!hn) return;
      // The card can be on the route that isn't showing.
      if (name && !card) { mem.view[Number(id)] = 'full'; save(); [hn, card] = find(); }
      if (card) unfold(card);
      if (card) card.scrollIntoView({ block: 'start' });
      const to = card ? card.querySelector('summary') : hn.querySelector('.hn-head');
      to.focus({ preventScroll: true });
    });
  }

  const unfold = (card) => { const f = card.closest('.hn-fold'); if (f) f.open = true; };
  // The goal lives on the game, so it needs Face ID like any edit, and One Sitting and Duet follow it.
  async function setGoal(id, route) {
    const g = byId(id); if (!g) return;
    if (!FamilyAuth.canWrite() && !(await FamilyAuth.unlock())) return;
    const ok = await saveEdit(g, { mastery: route === 'full' ? 'in-progress' : null });
    if (ok) { delete mem.view[id]; save(); }
    paint(); if (root.Sitting) root.Sitting.render();
  }

  // Ticks and counters change in place, so an opened hint never snaps shut under your thumb.
  document.addEventListener('click', (e) => {
    const el = sec(); if (!el || !el.contains(e.target)) return;
    const head = e.target.closest('.hn-head');
    if (head) {
      const id = Number(head.closest('.hn').dataset.hunt);
      mem.open = head.getAttribute('aria-expanded') === 'true' ? 0 : id; save(); paint();
      const again = el.querySelector(`[data-hunt="${id}"] .hn-head`); if (again) { again.focus({ preventScroll: true }); if (mem.open && again.getBoundingClientRect().top < 0) again.scrollIntoView(); }
      return;
    }
    const rt = e.target.closest('.hn-rt');
    if (rt) {
      const hn = rt.closest('.hn'), id = Number(hn.dataset.hunt), k = rt.dataset.route;
      mem.view[id] = k; mem.open = id; save(); paint();
      const again = el.querySelector(`[data-hunt="${id}"] [data-route="${k}"]`); if (again) again.focus({ preventScroll: true });
      return;
    }
    const goal = e.target.closest('.hn-set');
    if (goal) { setGoal(Number(goal.closest('.hn').dataset.hunt), goal.dataset.goal); return; }
    const nx = e.target.closest('.hn-next');
    if (nx) {
      const card = [...nx.closest('.hn').querySelectorAll('.hn-card')].find(c => c.querySelector('h4').textContent === nx.dataset.next);
      if (card) { unfold(card); card.scrollIntoView({ block: 'center' }); card.querySelector('summary').focus({ preventScroll: true }); }
      return;
    }
    const tick = e.target.closest('.hn-tick');
    if (tick) {
      const card = tick.closest('.hn-card'), k = card.dataset.key;
      const hn = card.closest('.hn'), mine = () => list().find(y => y.h.id === Number(hn.dataset.hunt));
      if (tick.getAttribute('aria-checked') === 'true') for (const d of untick(mine().h, k)) delete mem.ticks[d]; else mem.ticks[k] = 1;
      save();
      const x = mine();
      // On the beat-it route a step ticks the ones before it too, so every card on screen is checked.
      const now = new Map([...x.pr.parts.flatMap(p => p.cards), ...(x.pr.grab || [])].map(c => [c.key, c.state]));
      for (const el2 of hn.querySelectorAll('.hn-card')) {
        const on = now.get(el2.dataset.key) !== 'open';
        el2.dataset.state = on ? 'mine' : 'open'; el2.querySelector('.hn-tick').setAttribute('aria-checked', String(on));
      }
      hn.querySelector('.hn-count').innerHTML = countLine(x);
      hn.querySelector('.hn-bar i').style.width = `${x.pr.total ? x.pr.earned / x.pr.total * 100 : 0}%`;
      if (x.v === 'beat' && x.pr.next) { const c = [...hn.querySelectorAll('.hn-card')].find(c2 => c2.dataset.key === `${x.h.id}:beat:${norm(x.pr.next.n)}`); if (c) unfold(c); }
      const nx = hn.querySelector('.hn-next'); if (nx) nx.outerHTML = nextHtml(x);
      return;
    }
    const step = e.target.closest('.hn-step button');
    if (step) {
      const box = step.closest('.hn-ct'), k = box.dataset.n, of = Number(box.dataset.of);
      mem.n[k] = Math.min(of, Math.max(0, (mem.n[k] || 0) + Number(step.dataset.d))); save();
      box.querySelector('output').textContent = `${mem.n[k]} / ${of}`;
    }
  });
  document.addEventListener('change', (e) => {
    const k = e.target.dataset && e.target.dataset.sub; if (!k) return;
    if (e.target.checked) mem.subs[k] = 1; else delete mem.subs[k];
    save();
  });

  root.Hunts = { render, open: openHunt, load, index, has, ready: () => !!doc, ticks: () => mem.ticks, unlocks: () => unlocks, locked: () => locked, tick, guides: () => (doc && doc.hunts) || [] };
})(typeof globalThis !== 'undefined' ? globalThis : this);
