// The ledge: the Now tab's look since 2026-12 (Jonny's pick). Games in play stand as box art on the
// Shelf's wood, last played in front; a finished game gets its moment (rating, then the save).
//
// THE OLD NOW TAB IS KEPT, ON PURPOSE, so this can be rolled back:
//   - one device: "Use the old Now tab" at the foot of the page (localStorage gt_look = classic|ledge)
//   - everyone:   set EVERYONE below to 'classic' (it beats what each device saved; '' = let them choose)
//   - one visit:  index.html?look=classic
// Both looks draw into the same #now, #queue and #ongoing, so usage counts, links and the play check
// don't care which is on. Edit mode always uses the old cards: they are what drag and tap-to-move know.
//
// Loaded in <head> so the look is set before first paint. The first block is DOM-free and tested in
// Node (scripts/ledge.test.mjs). Styles: ledge.css, all scoped to html[data-look="ledge"].
var Ledge = (function () {
  'use strict';
  var DEFAULT_LOOK = 'ledge';
  var EVERYONE = '';
  var KEY = 'gt_look';

  function pickLook(query, stored, everyone) {
    var m = /[?&]look=(classic|ledge)\b/.exec(query || '');
    if (m) return m[1];
    if (everyone) return everyone;
    return stored === 'classic' || stored === 'ledge' ? stored : DEFAULT_LOOK;
  }
  // Last played first; a game with no play date goes after those that have one, in list order.
  function order(games) {
    return games.map(function (g, i) { return [g, i]; }).sort(function (a, b) {
      var x = a[0].lastPlayed || '', y = b[0].lastPlayed || '';
      return x === y ? a[1] - b[1] : x < y ? 1 : -1;
    }).map(function (p) { return p[0]; });
  }
  // Where each case stands: front, right, left, or waiting behind the front one.
  function place(i, cur, n) {
    var p = ((i - cur) % n + n) % n;
    return p === 0 ? 'front' : p === 1 ? 'right' : p === n - 1 ? 'left' : 'behind';
  }
  // Only facts the tracker really has. logged = Switch hours counted since Dec 2026, not a lifetime total.
  // An idle game's hours are a machine left running, not play (house rule), so it shows none.
  function progress(g, estimate) {
    if (/\bidle\b/i.test(g.g || '')) return { part: null, big: '', rest: '' };
    var h = Math.max(0, Math.round(((g.actualHours || g.trackedH || 0) - (g.actualHours && g.priorH || 0)) * 10) / 10), logged = !g.actualHours && !!g.trackedH;
    if (!h) return { part: null, big: '', rest: estimate ? 'About ' + estimate + ' hours to beat' : '' };
    var big = h + (h === 1 ? ' hour' : ' hours') + (logged ? ' logged' : '');
    if (!estimate) return { part: null, big: big, rest: '' };
    if (h > estimate) return { part: 1, big: big, rest: 'past the ' + estimate + ' hour estimate' };
    return { part: h / estimate, big: big, rest: 'of about ' + estimate };
  }
  // [year, 0-indexed month] at home, whatever the device's clock is set to.
  function monthOf(date) {
    var p = {};
    new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric', month: 'numeric' }).formatToParts(date).forEach(function (x) { p[x.type] = Number(x.value); });
    return [p.year, p.month - 1];
  }
  function ago(days) {
    return days == null ? '' : days <= 0 ? 'today' : days === 1 ? 'yesterday' : days + ' days ago';
  }
  var api = { DEFAULT_LOOK: DEFAULT_LOOK, pickLook: pickLook, order: order, place: place, progress: progress, ago: ago, monthOf: monthOf };
  if (typeof document === 'undefined') return api;

  // ─── Which look ───────────────────────────────────────
  function stored() { try { return localStorage.getItem(KEY); } catch (e) { return null; } }
  // A stylesheet that didn't arrive (scripts wait for it, so this is known here) means the old look.
  function styled() { return getComputedStyle(document.documentElement).getPropertyValue('--look-css').trim() === '1'; }
  var bare = !styled(), look = bare ? 'classic' : pickLook(location.search, stored(), EVERYONE);
  function editing() { try { return editMode; } catch (e) { return false; } }
  function on() { return look === 'ledge' && !editing(); }
  function sync() { document.documentElement.setAttribute('data-look', on() ? 'ledge' : 'classic'); }
  sync();
  function setLook(name) {
    look = name;
    try { localStorage.setItem(KEY, name); } catch (e) {}
    sync(); paintSwitch(); render(); window.scrollTo(0, 0);
  }
  function paintSwitch() {
    var b = document.getElementById('look-switch');
    if (b && !bare) b.textContent = look === 'ledge' ? 'Use the old Now tab' : 'Use the new Now tab';
  }

  // ─── Box art ──────────────────────────────────────────
  // IGDB box art first (these are cases on a ledge), then the landscape cover, then the platform glyph.
  function art(g, size) {
    var d = IGDB[g.id], url = d && d.cover
      ? 'https://images.igdb.com/igdb/image/upload/' + size + '/' + encodeURIComponent(d.cover) + '.jpg' : getCover(g);
    var blank = '<span class="lg-blank"' + (url ? ' hidden' : '') + '>' + GTGlyph.svg(g.p) + '<b>' + esc(g.t) + '</b></span>';
    return (url ? '<img src="' + esc(url) + '" alt="" width="264" height="352" decoding="async"' + (size === 't_cover_big' ? ' loading="lazy"' : '')
      + ' onerror="this.hidden=true;this.nextElementSibling.hidden=false">' : '') + blank;
  }

  // ─── Now playing ──────────────────────────────────────
  var list = [], curId = null;
  function now(playing) {
    list = order(playing);
    var el = document.getElementById('now');
    if (!list.length) return false;
    if (!list.some(function (g) { return g.id === curId; })) curId = list[0].id;
    el.innerHTML = '<div class="lg-stage"><div class="lg-lamp"></div><div class="lg-wood"></div>' + list.map(function (g) {
      return '<button type="button" class="lg-case" data-id="' + g.id + '">' + art(g, 't_cover_big_2x') + '</button>';
    }).join('') + '</div><div class="lg-info" aria-live="polite"></div>';
    arrange(false);
    return true;
  }
  function arrange(moved) {
    var cur = Math.max(0, list.findIndex(function (g) { return g.id === curId; })), g = list[cur];
    document.querySelectorAll('#now .lg-case').forEach(function (c, i) {
      var pos = place(i, cur, list.length);
      c.dataset.pos = pos;
      c.tabIndex = pos === 'behind' ? -1 : 0;
      c.setAttribute('aria-label', pos === 'front' ? list[i].t + ', details' : 'Bring ' + list[i].t + ' forward');
    });
    document.querySelector('#now .lg-info').innerHTML = info(g, moved);
  }
  function info(g, moved) {
    var p = progress(g, parseHltb(g.h)), d = daysSince(g.lastPlayed), where = ' on ' + esc(PL[g.p] || g.p);
    var kick = d == null ? 'No play logged yet' + where : 'Last played ' + ago(d) + where;
    var side = g.achCount && !g.casual ? g.achCount[0] + ' of ' + g.achCount[1] + (g.p === 'ps5' ? ' trophies' : ' achievements')
      : g.start && daysSince(g.start) != null ? 'Day ' + (daysSince(g.start) + 1) : '';
    return '<div class="' + (moved ? 'lg-swap' : '') + '"><div class="lg-kick">' + kick + '</div><h3 class="lg-title">' + esc(g.t) + '</h3>'
      + '<div class="lg-track"' + (p.part == null ? ' data-empty' : '') + '><i style="transform:scaleX(' + (p.part || 0).toFixed(3) + ')"></i></div>'
      + '<div class="lg-facts"><span><b>' + p.big + '</b> ' + p.rest + '</span><span>' + side + '</span></div>'
      + '<div class="lg-acts">' + (CAN_EDIT ? '<button type="button" class="lg-btn pri" data-fin="' + g.id + '">I finished it</button>' : '')
      + '<button type="button" class="lg-btn" data-open="' + g.id + '">Details</button></div></div>';
  }

  // ─── Up next and Always on ────────────────────────────
  function next(queue) {
    return queue.map(function (g, i) {
      var h = parseHltb(g.h);
      return '<button type="button" class="lg-next" data-open="' + g.id + '"><span class="lg-art">' + art(g, 't_cover_big') + '<i class="lg-num">' + (i + 1) + '</i></span><b>' + esc(g.t) + '</b>'
        + (h ? '<small>' + h + (h === 1 ? ' hour' : ' hours') + '</small>' : '') + '</button>';
    }).join('');
  }
  var allOn = false;
  function always(ongoing) {
    var shown = allOn || ongoing.length <= 4 ? ongoing : ongoing.slice(0, 3);
    return shown.map(function (g) {
      return '<button type="button" class="lg-row" data-open="' + g.id + '"><span>' + esc(g.t) + '</span><small>' + (g.lastPlayed ? esc(fmtDate(g.lastPlayed)) : '') + '</small></button>';
    }).join('') + (shown.length < ongoing.length ? '<button type="button" class="lg-row" data-more><span>' + (ongoing.length - shown.length) + ' more</span><small>Show</small></button>' : '');
  }

  // ─── The finish moment ────────────────────────────────
  // Nothing is saved until "Put it on the shelf", then it is one write: done, this month, the rating.
  var fin = null, rating = 0;
  function finish(id) {
    var g = byId(id); if (!g) return;
    rating = g.r || 0;
    if (!fin) {
      fin = document.createElement('dialog');
      fin.className = 'lg-fin'; fin.setAttribute('aria-labelledby', 'lg-fin-h');
      document.body.appendChild(fin);
      fin.addEventListener('click', finTap);
    }
    var left = G.filter(function (x) { return x.id !== id && (x.s === 'queue' || x.s === 'soon'); }).length;
    fin.dataset.id = id;
    fin.innerHTML = '<div class="lg-rays"></div><span class="lg-fin-art">' + art(g, 't_cover_big_2x') + '</span><h2 id="lg-fin-h">Finished!</h2><p>' + esc(g.t)
      + '. ' + left + ' left in the backlog.</p><div class="lg-rate" role="group" aria-label="Rating out of 10">'
      + [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(function (n) { return '<button type="button" data-r="' + n + '" aria-label="' + n + ' out of 10">' + n + '</button>'; }).join('')
      + '</div><button type="button" class="lg-btn pri" data-save autofocus>Put it on the shelf</button><div class="lg-fin-more"><button type="button" data-older>Finished earlier</button><button type="button" data-no>Not yet</button></div>';
    paintRating();
    fin.showModal();
  }
  function paintRating() {
    fin.querySelectorAll('[data-r]').forEach(function (b) { b.setAttribute('aria-pressed', String(Number(b.dataset.r) <= rating)); });
  }
  function finTap(e) {
    var b = e.target.closest('button'); if (!b) return;
    var id = Number(fin.dataset.id);
    if (b.dataset.r) { rating = rating === Number(b.dataset.r) ? 0 : Number(b.dataset.r); return paintRating(); }
    fin.close();
    if ('older' in b.dataset) {
      openFinish(id);
      if (FIN.r !== rating) finSet('r', rating || FIN.r);   // carry the rating over (tapping the same one clears it)
      return;
    }
    if (!('save' in b.dataset)) return;
    var g = byId(id), ym = monthOf(new Date()), patch = { s: 'done', cy: ym[0], cm: ym[1] };
    if (rating !== (g.r || 0)) patch.r = rating;
    saveEdit(g, patch);
  }

  document.addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b) return;
    if (b.id === 'look-switch') return setLook(look === 'ledge' ? 'classic' : 'ledge');
    if (!on() || !b.closest('#now, #queue, #ongoing')) return;
    if (b.dataset.fin) finish(Number(b.dataset.fin));
    else if (b.dataset.open) openGame(Number(b.dataset.open));
    else if ('more' in b.dataset) { allOn = true; render(); }
    else if (b.classList.contains('lg-case')) {
      if (b.dataset.pos === 'front') return openGame(Number(b.dataset.id));
      curId = Number(b.dataset.id); arrange(true);
    }
  });
  document.addEventListener('DOMContentLoaded', paintSwitch);

  api.on = on; api.sync = sync; api.now = now; api.next = next; api.always = always; api.finish = finish; api.setLook = setLook;
  return api;
})();
if (typeof module !== 'undefined' && module.exports) module.exports = Ledge;
