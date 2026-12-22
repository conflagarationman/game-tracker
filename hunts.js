// Hunts (the Hunts tab): Jonny's achievement guides, ticking themselves off from the synced
// unlocks (Jonny, 2026-12-22: "1-3 sound great" to "your achievement guides live in the tracker and
// tick themselves off").
//
// Two files, two owners:
//   - hunts.json: the guides, written by a person or a session PR, never by a bot. Shape:
//       { hunts: [{ id (games.json id), made, goal?, sources: [name],
//           parts: [{ t, d, extra?, note?, a: [card] }],     // in the order to do them
//           counters?: { t, d, x: [{ n, of, s }] } }] }
//     card = { n (the EXACT achievement name, which is the join), r (requirement), g? (trophy
//       grade), flag? (warning), ok? (a checked fact), nudge, hint, full: [line],
//       list?: [thing to find, tickable],
//       long?: true (a whole run or many hours, so One Sitting never offers it) }. A line starting "Unconfirmed:" is shown as such.
//     `goal` + `extra` parts: what the headline goal counts (Yōtei's Platinum leaves DLC out).
//     This repo is public, so a guide says nothing private.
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
    const parts = hunt.parts.map(p => {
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

  // Unfinished guides first, the closest to done on top; finished ones sink.
  function order(list) {
    return [...list].sort((x, y) => (x.pr.left === 0) - (y.pr.left === 0) || x.pr.left - y.pr.left);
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
      if (h.counters && (!lists(h.counters, 'x') || h.counters.x.some(c => !c.n || !(c.of > 0)))) out.push(`${at}: a counter has no name or total`);
      const names = new Set();
      for (const p of h.parts || []) {
        if (!p.t || !(p.a || []).length) out.push(`${at}: a part has no title or no cards`);
        for (const a of p.a || []) {
          const k = norm(a.n);
          if (!k || names.has(k)) out.push(`${at}: card "${a.n}" is unnamed or repeated`);
          names.add(k);
          for (const f of ['r', 'nudge', 'hint']) if (!a[f]) out.push(`${at}: "${a.n}" has no ${f}`);
          for (const f of ['full', 'list']) if (a[f] != null && !Array.isArray(a[f])) out.push(`${at}: "${a.n}" has a ${f} that isn't a list`);
          if (!(a.full || []).length && !(a.list || []).length) out.push(`${at}: "${a.n}" has no full answer`);
        }
      }
      if (!(h.parts || []).length) out.push(`${at}: no parts`);
    }
    return out;
  }

  const api = { norm, keyOf, unlockedBy, progress, order, shown, day, problems };
  root.GTHunts = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;

  // ─── The tab ────────────────────────────────────────────
  if (typeof document === 'undefined') return;
  const STORE = 'gt_hunts';
  let mem = { ticks: {}, subs: {}, n: {}, open: null };
  try { mem = Object.assign(mem, JSON.parse(localStorage.getItem(STORE) || '{}')); } catch (e) {}
  const save = () => { try { localStorage.setItem(STORE, JSON.stringify(mem)); } catch (e) {} };
  const KEEP = 5 * 60000;   // coming back to the tab later than this asks for the log again
  let doc = null, unlocks = [], loading = null, failed = false, at = 0;

  function load() {
    if (loading) return loading;
    if (doc && Date.now() - at < KEEP) return Promise.resolve();
    const get = (f) => fresh(f).then(r => { if (!r.ok) throw new Error(`${f} ${r.status}`); return r.json(); });
    loading = Promise.all([get('hunts.json'), get('achievements-log.json')])
      .then(([h, l]) => { doc = h; unlocks = l.unlocks || []; at = Date.now(); failed = false; })
      .catch(() => { failed = !doc; })   // keep what's already on screen; the next visit tries again
      .finally(() => { loading = null; });
    return loading;
  }

  const sec = () => document.getElementById('hunts');
  const list = () => order(shown(doc && doc.hunts, byId).map(x => ({ ...x, pr: progress(x.h, x.g, unlocks, mem.ticks) })));
  const line = (s) => `<li${/^Unconfirmed:/.test(s) ? ' class="unc"' : ''}>${esc(s)}</li>`;

  function cardHtml(c) {
    const a = c.a, on = c.state !== 'open';
    const what = `${esc(a.r)}${a.g ? ` · ${esc(a.g)}` : ''}`;
    return `<article class="hn-card" data-key="${esc(c.key)}" data-state="${c.state}">
      <div class="hn-top"><button type="button" class="hn-tick" role="checkbox" aria-checked="${on}" aria-label="${esc(a.n)}"></button>
        <div><h4>${esc(a.n)}</h4><div class="hn-req">${what}</div></div></div>
      ${a.flag ? `<p class="hn-flag">⚠ ${esc(a.flag)}</p>` : ''}
      <p class="hn-nudge"><b>Nudge</b> ${esc(a.nudge)}</p>
      <details><summary>Hint</summary><p>${esc(a.hint)}</p></details>
      <details><summary>Full answer</summary>${a.ok ? `<p class="hn-ok">✓ ${esc(a.ok)}</p>` : ''}${a.list ? `<ul class="hn-subs">${a.list.map((s) => {
        const k = `${c.key}:${norm(s)}`;   // by its words, so reordering a guide keeps the ticks
        return `<li><label><input type="checkbox" data-sub="${esc(k)}"${mem.subs[k] ? ' checked' : ''}><span>${esc(s)}</span></label></li>`;
      }).join('')}</ul>` : ''}${(a.full || []).length ? `<ul class="hn-full">${a.full.map(line).join('')}</ul>` : ''}</details></article>`;
  }
  const doneRow = (c) => `<li><span class="hn-dn">✓ ${esc(c.a.n)}</span><span class="hn-when">${day(c.ts)}${c.pct != null ? ` · ${c.pct}% have it` : ''}</span></li>`;

  function partHtml(x) {
    const done = x.cards.filter(c => c.state === 'done'), rest = x.cards.filter(c => c.state !== 'done');
    const row = done.length ? `<details class="hn-done"><summary>✓ ${rest.length ? `${done.length} done here` : `All ${done.length} done`}</summary><ul>${done.map(doneRow).join('')}</ul></details>` : '';
    return `<div class="hn-part${rest.length ? '' : ' all'}"><h3>${esc(x.p.t)}</h3>${rest.length ? `<p class="hn-d">${esc(x.p.d)}</p>` : ''}${row}
      ${rest.length ? `<div class="hn-grid">${rest.map(cardHtml).join('')}</div>` : ''}${x.p.note && rest.length ? `<p class="hn-d">${esc(x.p.note)}</p>` : ''}</div>`;
  }
  function counterHtml(h, c) {
    const k = keyOf(h, c.n), v = Math.min(c.of, Math.max(0, mem.n[k] || 0));
    return `<div class="hn-ct" data-n="${esc(k)}" data-of="${c.of}"><b>${esc(c.n)}</b><span class="hn-step"><button type="button" data-d="-1" aria-label="One fewer: ${esc(c.n)}">−</button>
      <output>${v} / ${c.of}</output><button type="button" data-d="1" aria-label="One more: ${esc(c.n)}">+</button></span><small>${esc(c.s)}</small></div>`;
  }
  const countLine = (pr) => `<b>${pr.earned} of ${pr.total}</b>${pr.goal ? ` · ${esc(pr.goal.name)} ${pr.goal.earned} of ${pr.goal.total}` : ''}${pr.left ? ` · ${pr.left} left` : ' · 100%'}${pr.mine ? ` · +${pr.mine} ticked by you` : ''}`;

  function huntHtml(x, open) {
    const { h, g, pr } = x, id = `hn-${h.id}`;
    return `<div class="hn" data-hunt="${h.id}">
      <button type="button" class="hn-head" aria-expanded="${open}" aria-controls="${id}">${thumbEl(g)}
        <span class="hn-main"><span class="hn-title">${esc(g.t)}</span>
          <span class="hn-bar" aria-hidden="true"><i style="width:${pr.total ? pr.earned / pr.total * 100 : 0}%"></i></span>
          <span class="hn-count">${countLine(pr)}</span></span><span class="hn-arr" aria-hidden="true">${open ? '▼' : '▶'}</span></button>
      <div class="hn-body" id="${id}"${open ? '' : ' hidden'}>${open ? bodyHtml(x) : ''}</div></div>`;
  }
  const bodyHtml = ({ h, pr }) => `${pr.parts.map(partHtml).join('')}
    ${h.counters ? `<div class="hn-part"><h3>${esc(h.counters.t)}</h3><p class="hn-d">${esc(h.counters.d)}</p><div class="hn-cts">${h.counters.x.map(c => counterHtml(h, c)).join('')}</div></div>` : ''}
    <p class="hn-src">Written ${esc(fmtDate(h.made))} from ${h.sources.map(esc).join(', ')}. Grey italic lines are unconfirmed.</p>`;

  function paint() {
    const el = sec(); if (!el) return;
    if (failed) { el.innerHTML = '<h2 class="slabel" id="hunts-heading">Hunts</h2><div class="empty">Couldn’t load the guides. Open this tab again to retry.</div>'; return; }
    const xs = list();
    // One guide open at a time: the last one you opened, or the closest to done on a first visit.
    const openId = mem.open == null ? (xs[0] && xs[0].pr.left ? xs[0].h.id : 0) : mem.open;
    el.innerHTML = `<h2 class="slabel" id="hunts-heading">Hunts</h2>
      <p class="hn-lead">Cards tick themselves when the daily sync sees the unlock. Got one today? Tap its circle to tick it early on this device.</p>
      ${xs.length ? xs.map(x => huntHtml(x, x.h.id === openId)).join('') : '<div class="empty">No guides yet.</div>'}`;
  }
  function render() {
    const el = sec(); if (!el || !LOADED) return;
    if (!doc && !failed) el.innerHTML = '<h2 class="slabel" id="hunts-heading">Hunts</h2><div class="skel" style="height:92px"></div>';
    load().then(paint);
  }
  // From One Sitting: open a guide at one card (or at its top when the card is already done).
  function openHunt(id, name) {
    mem.open = Number(id); save();
    load().then(() => {
      paint();
      const hn = document.querySelector(`[data-hunt="${Number(id)}"]`); if (!hn) return;
      const card = [...hn.querySelectorAll('.hn-card')].find(c => c.dataset.key === keyOf({ id }, name));
      (card || hn).scrollIntoView({ block: 'start' });
      const to = card ? card.querySelector('summary') : hn.querySelector('.hn-head');
      to.focus({ preventScroll: true });
    });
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
    const tick = e.target.closest('.hn-tick');
    if (tick) {
      const card = tick.closest('.hn-card'), k = card.dataset.key;
      if (mem.ticks[k]) delete mem.ticks[k]; else mem.ticks[k] = 1;
      save();
      card.dataset.state = mem.ticks[k] ? 'mine' : 'open';
      tick.setAttribute('aria-checked', String(!!mem.ticks[k]));
      const hn = card.closest('.hn'), x = list().find(y => y.h.id === Number(hn.dataset.hunt));
      hn.querySelector('.hn-count').innerHTML = countLine(x.pr);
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

  root.Hunts = { render, open: openHunt, load, ready: () => !!doc, ticks: () => mem.ticks, unlocks: () => unlocks, guides: () => (doc && doc.hunts) || [] };
})(typeof globalThis !== 'undefined' ? globalThis : this);
