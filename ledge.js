// The ledge: the Now tab's look since 2026-12 (Jonny's pick). Games in play stand as box art on the
// Shelf's wood, last played in front; swipe to turn it like a carousel; a finished game gets its moment (rating, then the save).
//
// THE OLD NOW TAB IS KEPT, ON PURPOSE, so this can be rolled back:
//   - one device: "Use the old Now tab" at the foot of the page (localStorage gt_look = classic|ledge)
//   - everyone:   set EVERYONE below to 'classic' (it beats what each device saved; '' = let them choose)
//   - one visit:  index.html?look=classic
// Both looks draw into the same #now, #queue, #coming and #ongoing, so usage counts, links and the play check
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
  // The carousel. How far case i is from the front when the ledge is turned to pos (a fraction mid-swipe).
  // Three or more go round in a loop; two just sit side by side, since a loop would make one jump across.
  function away(i, pos, n) { return n < 3 ? i - pos : (((i - pos + n / 2) % n) + n) % n - n / 2; }
  // How a case that far away looks: one step is the side spot, past that it slips back behind the front one.
  // The nearest case moves one pixel per pixel through the handoff. Ease out to the side spot.
  var pitch = 0.88;
  function spot(d) {
    var a = Math.abs(d), s = d < 0 ? -1 : 1, back = Math.max(0, (1.5 - a) / 0.5);
    return a <= 1 ? { x: 100 * pitch * s * (a - Math.pow(Math.max(0, a - 0.5), 2)), scale: 1 - 0.26 * a, dim: 0.5 * a, show: 1 }
      : { x: 66 * s * back, scale: 0.74, dim: 0.5, show: back };
  }
  function place(i, cur, n) { var d = Math.round(away(i, cur, n)); return d === 0 ? 'front' : d === 1 ? 'right' : d === -1 ? 'left' : 'behind'; }
  // Where a swipe lands: project speed (games per ms) up to two spots, keeping any extra distance dragged.
  function land(from, pos, speed, n) {
    var reach = Math.max(2, Math.round(Math.abs(pos - from)));   // never rewind a longer drag
    var to = Math.max(from - reach, Math.min(from + reach, Math.round(pos + speed * 120)));
    if (to === from && Math.abs(speed) > 0.0015 && speed * (pos - from) > 0) to += speed > 0 ? 1 : -1;
    return n < 3 ? Math.max(0, Math.min(n - 1, to)) : to;
  }
  // Measure recent travel in pixels/ms, including the lift. A pause kills momentum.
  function velocity(trail, t) {
    var i = trail.length - 1, last = trail[i];
    if (t - last.timeStamp > 90) return 0;
    if (i) i--;   // always one step back: after a stutter that may be all there is
    while (i && t - trail[i - 1].timeStamp <= 90) i--;
    var dt = t - trail[i].timeStamp;
    return dt > 0 ? (last.clientX - trail[i].clientX) / dt : 0;
  }
  // A spring that takes over at the finger's own speed: how far from rest after t ms, and how fast.
  function spring(off, speed, t) {
    var w = 0.0155, b = speed + w * off, e = Math.exp(-w * t);
    return { off: (off + b * t) * e, speed: (b - w * (off + b * t)) * e };
  }
  // Only facts the tracker really has. logged = Switch hours counted since Dec 2026, not a lifetime total.
  // An idle game's hours are a machine left running, not play (house rule), so it shows none.
  function progress(g, estimate) {
    if (/\bidle\b/i.test(g.g || '')) return { part: null, big: '', rest: '' };
    var early = /^switch/.test(g.p) && g.beforeLogH || 0;   // typed in: Switch play from before the log
    var h = Math.max(0, Math.round(((g.actualHours || (g.trackedH || 0) + early) - (g.actualHours && g.priorH || 0)) * 10) / 10), logged = !g.actualHours && !!g.trackedH && !early;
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
  var api = { DEFAULT_LOOK: DEFAULT_LOOK, pickLook: pickLook, order: order, place: place, away: away, spot: spot, land: land, velocity: velocity, spring: spring, progress: progress, ago: ago, monthOf: monthOf };
  if (typeof document === 'undefined') return api;

  // ─── Which look ───────────────────────────────────────
  function stored() { try { return localStorage.getItem(KEY); } catch (e) { return null; } }
  // A stylesheet that didn't arrive (scripts wait for it, so this is known here) means the old look.
  function styled() { return getComputedStyle(document.documentElement).getPropertyValue('--look-css').trim() === '2'; }
  var bare = !styled(), look = bare ? 'classic' : pickLook(location.search, stored(), EVERYONE);
  function editing() { try { return editMode; } catch (e) { return false; } }
  function on() { return look === 'ledge' && !editing(); }
  function sync() { if (els && !on()) reset(); document.documentElement.setAttribute('data-look', on() ? 'ledge' : 'classic'); }
  sync();
  function setLook(name) {
    look = name;
    try { localStorage.setItem(KEY, name); } catch (e) {}
    sync(); paintSwitch(); render(); window.scrollTo(0, 0);
  }
  function paintSwitch() {
    var b = document.getElementById('look-switch');
    if (b && !bare && !EVERYONE) b.textContent = look === 'ledge' ? 'Use the old Now tab' : 'Use the new Now tab';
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
  var list = [], curId = null, pos = 0, shown = null, drag = null, swiped = false, raf = 0, goal = 0, vel = 0, els = null;
  var width = 0, resize;
  function reset() {
    cancelAnimationFrame(raf);
    if (resize) resize.disconnect();
    drag = els = shown = null; width = vel = 0; swiped = false;
  }
  function now(playing) {
    reset();
    list = order(playing);
    var el = document.getElementById('now');
    if (!list.length) return false;
    if (!list.some(function (g) { return g.id === curId; })) curId = list[0].id;
    el.innerHTML = '<div class="lg-stage"><div class="lg-lamp"></div><div class="lg-wood"></div>' + list.map(function (g) {
      return '<button type="button" class="lg-case" data-id="' + g.id + '">' + art(g, 't_cover_big_2x') + '<i class="lg-dim"></i></button>';
    }).join('') + '</div>' + (list.length > 1 ? '<div class="lg-dots" aria-hidden="true">' + list.map(function () { return '<i></i>'; }).join('') + '</div>' : '')
      + '<div class="lg-info">' + list.map(info).join('') + '</div><div class="lg-say" aria-live="polite"></div>';
    var all = function (sel) { return Array.from(el.querySelectorAll(sel)); };
    els = { cases: all('.lg-case'), dims: all('.lg-dim'), infos: all('.lg-one'), dots: all('.lg-dots i'), say: el.querySelector('.lg-say') };
    el.querySelector('.lg-stage').addEventListener('touchmove', keep, { passive: false });
    el.querySelector('.lg-stage').addEventListener('touchstart', keep, { passive: true });
    if (window.ResizeObserver) {
      if (!resize) resize = new ResizeObserver(function (entries) { width = entries[0].contentRect.width; });
      resize.observe(els.cases[0]);
    }
    all('.lg-case img').forEach(function (img) { if (img.decode) img.decode().catch(function () {}); });
    goal = list.findIndex(function (g) { return g.id === curId; });
    turn(goal);
    return true;
  }
  function front(p) { var n = list.length; return n < 3 ? Math.max(0, Math.min(n - 1, Math.round(p))) : ((Math.round(p) % n) + n) % n; }
  // Only the front three move. Hidden words stay in the grid to reserve the tallest height.
  function turn(p) {
    pos = p;
    var cur = front(p), n = list.length;
    for (var j = 0; j < Math.min(n, 3); j++) {
      var i = n < 3 ? j : (cur + j - 1 + n) % n;
      var d = away(i, p, n), s = spot(d), c = els.cases[i].style;
      c.transform = 'translate3d(' + s.x.toFixed(3) + '%,0,0) scale(' + s.scale.toFixed(4) + ')';
      c.opacity = s.show.toFixed(3);
      els.dims[i].style.opacity = s.dim.toFixed(3);
    }
    var offset = away(cur, n < 3 ? Math.max(0, Math.min(n - 1, p)) : p, n), o = els.infos[cur].style;
    o.opacity = Math.max(0, 1 - 2 * Math.abs(offset)).toFixed(3);
    o.transform = 'translate3d(' + (offset * 40).toFixed(2) + 'px,0,0)';
    if (cur === shown) return;
    if (shown != null) els.infos[shown].style.transform = 'none';
    els.cases.forEach(function (c, i) {
      var at = place(i, cur, n);
      if (c.dataset.pos === at) return;
      if (at === 'behind') { c.style.opacity = '0'; c.style.transform = 'none'; }
      c.dataset.pos = at;
      c.tabIndex = at === 'behind' ? -1 : 0;
      c.setAttribute('aria-label', at === 'front' ? list[i].t + ', details' : 'Bring ' + list[i].t + ' forward');
      els.infos[i].classList.toggle('on', i === cur);
      els.infos[i].inert = i !== cur;
      if (els.dots[i]) els.dots[i].className = i === cur ? 'on' : '';
    });
    if (shown != null) els.say.textContent = list[cur].t;
    shown = cur; curId = list[cur].id;
  }
  function glide(to) {
    goal = to;
    cancelAnimationFrame(raf);
    if ((pos === to && !vel) || matchMedia('(prefers-reduced-motion: reduce)').matches) { vel = 0; return turn(to); }
    var off = pos - to, v0 = Math.max(-0.012, Math.min(0.012, vel)), t0 = performance.now();
    raf = requestAnimationFrame(function tick(t) {
      var now = spring(off, v0, Math.max(0, t - t0)), still = Math.abs(now.off) < 0.002 && Math.abs(now.speed) < 0.00005;
      vel = still ? 0 : now.speed;
      turn(still ? to : to + now.off);
      if (!still) raf = requestAnimationFrame(tick);
    });
  }
  function nearest() { return list.length < 3 ? shown : Math.round(pos); }
  function step(by) { var to = goal + by; glide(list.length < 3 ? Math.max(0, Math.min(list.length - 1, to)) : to); }

  // Safari lets a sideways swipe that drifts up or down turn into page scroll (WebKit bug 203335). Once it is ours, it stays ours.
  // A second finger is a pinch: let go and leave the zoom to the browser.
  function keep(e) {
    if (!drag) return;
    if (e.touches.length > 1) { drag = null; vel = 0; return glide(nearest()); }
    if (drag.live && e.cancelable) e.preventDefault();
  }
  function swipes() {
    var now = document.getElementById('now');
    var inStage = function (e) { return on() && list.length > 1 && e.target.closest('.lg-stage'); };
    now.addEventListener('pointerdown', function (e) {
      if (!e.isPrimary || e.button) return;
      swiped = false;
      var stage = inStage(e);
      if (!stage) return;
      cancelAnimationFrame(raf);   // catch it mid-glide
      drag = { id: e.pointerId, stage: stage, x: e.clientX, y: e.clientY, pos: pos, from: Math.round(pos),
        live: false, w: pitch * (width || els.cases[0].offsetWidth), trail: [e] };
    });
    function move(e) {
      var dx = e.clientX - drag.x;
      if (!drag.live) {
        if (Math.abs(dx) < 4 || Math.abs(dx) < Math.abs(e.clientY - drag.y)) return;
        drag.live = swiped = true;
        try { drag.stage.setPointerCapture(e.pointerId); } catch (x) {}
      }
      var trail = drag.trail, samples = e.getCoalescedEvents && e.getCoalescedEvents();
      if (samples && samples.length) trail.push.apply(trail, samples);
      else trail.push(e);
      while (trail.length > 2 && e.timeStamp - trail[1].timeStamp > 90) trail.shift();
      var p = drag.pos - dx / drag.w, end = list.length - 1;
      drag.gain = list.length < 3 && (p < 0 || p > end) ? 0.3 : 1;
      drag.to = drag.gain === 1 ? p : p < 0 ? p * drag.gain : end + (p - end) * drag.gain;
    }
    now.addEventListener('pointermove', function (e) {
      if (!drag || e.pointerId !== drag.id) return;
      move(e);
      if (!drag.live || drag.wait) return;
      drag.wait = true;
      raf = requestAnimationFrame(function () { if (drag && drag.live) { drag.wait = false; turn(drag.to); } });
    });
    // If the browser takes the touch anyway, the swipe still finishes the way it was going.
    var done = function (e) {
      if (!drag || e.pointerId !== drag.id) return;
      var d = drag, up = e.type === 'pointerup';
      if (up && e.clientX !== d.trail[d.trail.length - 1].clientX) move(e);
      drag = null;
      if (!d.live) { if (pos !== goal || vel) glide(goal); return; }
      cancelAnimationFrame(raf);
      turn(d.to);
      vel = -velocity(d.trail, e.timeStamp) * d.gain / d.w;
      glide(land(d.from, pos, vel, list.length));
    };
    addEventListener('pointerup', done);   // on the window: a mouse can let go outside the ledge
    addEventListener('pointercancel', done);
    now.addEventListener('lostpointercapture', function (e) { if (drag && e.target === drag.stage) done(e); });
    now.addEventListener('dragstart', function (e) { if (inStage(e)) e.preventDefault(); });
    now.addEventListener('click', function (e) { if (swiped && e.detail && e.target.closest('.lg-stage')) { swiped = false; e.stopPropagation(); e.preventDefault(); } }, true);
    now.addEventListener('keydown', function (e) {
      if (drag || !inStage(e) || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
      e.preventDefault(); step(e.key === 'ArrowRight' ? 1 : -1);
      var c = els.cases[front(goal)];   // Enter then opens the one in front
      c.tabIndex = 0; c.focus({ preventScroll: true });
    });
    var sum = 0, rest = 0;   // a trackpad's sideways swipe: one game per swipe
    now.addEventListener('wheel', function (e) {
      if (drag || !inStage(e) || Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;
      e.preventDefault();
      if (e.timeStamp - rest > 160) sum = 0; else if (sum === null) { rest = e.timeStamp; return; }
      rest = e.timeStamp; sum += e.deltaX;
      if (Math.abs(sum) > 40) { step(sum > 0 ? 1 : -1); sum = null; }
    }, { passive: false });
  }
  function info(g) {
    var p = progress(g, parseHltb(g.h)), d = daysSince(g.lastPlayed), where = ' on ' + esc(PL[g.p] || g.p);
    var kick = d == null ? 'No play logged yet' + where : 'Last played ' + ago(d) + where;
    var side = g.achCount && !g.casual ? g.achCount[0] + ' of ' + g.achCount[1] + (g.p === 'ps5' ? ' trophies' : ' achievements')
      : g.start && daysSince(g.start) != null ? 'Day ' + (daysSince(g.start) + 1) : '';
    return '<div class="lg-one"><div class="lg-kick">' + kick + '</div><h3 class="lg-title">' + esc(g.t) + '</h3>'
      + '<div class="lg-track"' + (p.part == null ? ' data-empty' : '') + '><i style="transform:scaleX(' + (p.part || 0).toFixed(3) + ')"></i></div>'
      + '<div class="lg-facts"><span><b>' + p.big + '</b> ' + p.rest + '</span><span>' + side + '</span></div>'
      + '<div class="lg-acts">' + (CAN_EDIT ? '<button type="button" class="lg-btn pri" data-fin="' + g.id + '">I finished it</button>' : '')
      + '<button type="button" class="lg-btn" data-open="' + g.id + '">Details</button><button type="button" class="lg-btn" data-guide="' + g.id + '" hidden>Guide</button></div></div>';
  }

  // ─── Up next and Always on ────────────────────────────
  function next(queue) {
    return queue.map(function (g, i) {
      var h = parseHltb(g.h);
      return '<button type="button" class="lg-next" data-open="' + g.id + '"><span class="lg-art">' + art(g, 't_cover_big') + '<i class="lg-num">' + (i + 1) + '</i></span><b>' + esc(g.t) + '</b>'
        + (h ? '<small>' + h + (h === 1 ? ' hour' : ' hours') + '</small>' : '') + '</button>';
    }).join('');
  }
  // Coming soon: the same covers as Up next, with the date where the hours go. `when` is index.html's wording.
  function coming(games, when) {
    return games.map(function (g) {
      return '<button type="button" class="lg-next" data-open="' + g.id + '"><span class="lg-art">' + art(g, 't_cover_big') + '</span><b>' + esc(g.t) + '</b><small>' + esc(when(g)) + '</small></button>';
    }).join('');
  }
  var allOn = false, rows;
  function always(ongoing) {
    rows = ongoing;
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
    var b = e.target.closest('button'); if (!b || b.closest('.fh-card')) return;   // OK on the "can't save here" card isn't ours
    var id = Number(fin.dataset.id);
    if (b.dataset.r) { rating = rating === Number(b.dataset.r) ? 0 : Number(b.dataset.r); return paintRating(); }
    if ('save' in b.dataset && !FamilyAuth.canWrite()) {   // locked: Face ID first, the rating stays put
      mayEdit().then(function (ok) { if (ok && fin.open && b.isConnected) finTap(e); });   // only if it's still the same opening of the card
      return;
    }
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
    if (!on() || !b.closest('#now, #queue, #coming, #ongoing')) return;
    if (b.dataset.fin) finish(Number(b.dataset.fin));
    else if (b.dataset.open) openGame(Number(b.dataset.open));
    else if ('more' in b.dataset) { allOn = true; b.closest('#ongoing').innerHTML = always(rows); }
    else if (b.classList.contains('lg-case')) {
      if (!e.detail && b === els.cases[front(goal)]) return openGame(Number(b.dataset.id));
      if (b.dataset.pos === 'front') { vel = 0; glide(nearest()); return openGame(Number(b.dataset.id)); }   // tapped mid-glide: it stays
      glide(nearest() + (b.dataset.pos === 'left' ? -1 : 1));
    }
  });
  document.addEventListener('DOMContentLoaded', function () { paintSwitch(); if (!bare) swipes(); });

  api.EVERYONE = EVERYONE; api.on = on; api.sync = sync; api.now = now; api.next = next; api.coming = coming; api.always = always; api.finish = finish; api.setLook = setLook;
  return api;
})();
if (typeof module !== 'undefined' && module.exports) module.exports = Ledge;
