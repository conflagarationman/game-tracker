// The Shelf: what Jonny owns, inside the Library tab. Replaced VideoGameTrackarr (2026-12).
//
// PRIVATE. Nothing about ownership is in this repo or any public file: the copies live in the
// Worker's KV (worker/shelf.mjs) and come back only to a device unlocked with Face ID. A visitor
// sees a locked card and nothing else, so never cache the shelf in localStorage or render it
// for a locked device.
//
// What it does:
//   - "Do I own it?": one search across the shelf and the Steam library (library.json, public
//     on purpose), for the moment you're holding a game in a store.
//   - The shelf by platform, with format (physical/digital) and kind (games / hardware) chips.
//     Tap a copy to edit it; "+ Add a copy" for new ones.
//   - "Tracked, not on your shelf": console games in the tracker with no copy, each with
//     + Digital / + Physical / Don't own, so the shelf fills itself from what you play.
//   - Shelf.ownedLine(g) gives the game sheet its "Owned" line.
//
// Steam games are never stored as copies: library.json already knows them.
// Loaded by index.html (uses its paintSheet, sheetTop, closeSheet, G, IGDB, PL) and by add.html
// (only Shelf.lookup, for the "you already own this" warning), after family-auth.js and
// worker-config.js.
var Shelf = (function () {
  var PLAT = { switch: 'Switch', switch2: 'Switch 2', wiiu: 'Wii U', wii: 'Wii', gc: 'GameCube', n64: 'N64',
    snes: 'SNES', nes: 'NES', gb: 'Game Boy', gbc: 'Game Boy Color', gba: 'GBA', ds: 'DS', '3ds': '3DS',
    ps5: 'PS5', ps4: 'PS4', ps3: 'PS3', ps2: 'PS2', ps1: 'PS1', psp: 'PSP', vita: 'Vita', xsx: 'Xbox Series',
    xone: 'Xbox One', x360: 'Xbox 360', xbox: 'Xbox', genesis: 'Genesis', pc: 'PC', mobile: 'Mobile', other: 'Other' };
  var RETRO = ['nes', 'snes', 'n64', 'gc', 'wii', 'gb', 'gbc', 'gba', 'ds', '3ds', 'genesis', 'ps1', 'ps2', 'ps3', 'psp', 'xbox', 'x360'];
  // A tracker game on this platform is owned by a copy on any of these.
  var COUNTS = { switch: ['switch', 'switch2'], switch2: ['switch2', 'switch'], ps5: ['ps5', 'ps4'], wiiu: ['wiiu'],
    retro: RETRO, pc: ['pc'], mobile: ['mobile'], ayn: RETRO };
  var REVIEW = { switch: 'switch', switch2: 'switch2', ps5: 'ps5', wiiu: 'wiiu' };   // tracker p -> default shelf p
  // shelf platform -> the tracker platform add.html preselects for an untracked game
  var TRACK_P = { switch: 'switch', switch2: 'switch2', ps5: 'ps5', ps4: 'ps5', wiiu: 'wiiu', pc: 'pc', mobile: 'mobile' };
  var KIND = { game: 'Games', hw: 'Hardware & accessories' };

  var data = null, steam = null, busy = false, err = '', editing;
  var F = { q: '', p: 'all', f: 'all', k: 'game', review: false, hl: 'all' };
  var TR = {};   // copy id -> the tracker game it counts for, rebuilt on every render
  // On a wide screen a tapped game is pulled out onto a stage above the bookcase (the shelf stays
  // in view) instead of the sheet a phone gets. STAGED is that copy's id; LASTPULL keeps "Pull one"
  // from drawing the same game twice in a row.
  var STAGED = null, LASTPULL = null;
  function wide() { return !!(window.matchMedia && window.matchMedia('(min-width: 900px)').matches); }
  function still() { return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); }

  var HOST = 'family-holocron.pages.dev';
  // index.html defines esc/foldText in a later script; add.html doesn't have them at all.
  function fold(x) { return String(x == null ? '' : x).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); }
  function h(x) { return String(x == null ? '' : x).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function unlocked() { return typeof FamilyAuth !== 'undefined' && FamilyAuth.canWrite(); }
  // "The Legend of Zelda: X" and the tracker's "Zelda: X" are one game. Deliberately looser than the
  // tracker's one title rule (pick.js normTitle, pinned by title-cases.json): "do I own it?" would
  // rather over-match ("The Witcher 3" = "Witcher 3") than tell you to buy a game you have.
  function norm(s) { return fold(s).replace(/^the /, '').replace(/^legend of zelda/, 'zelda').replace(/[^a-z0-9]/g, ''); }
  // "Cadence of Hyrule" (tracker) is "Cadence of Hyrule: Crypt of the NecroDancer..." (shelf).
  function head1(s) { return norm(String(s).split(/:| - /)[0]); }
  function words(q) { return fold(q).split(/\s+/).filter(Boolean); }
  function el(id) { return document.getElementById(id); }

  var write = documentWriter(api, function () { return data; }, function (d) { data = d; });
  function api(path, body, conflict) {
    var init = body === undefined ? { headers: WORKER.headers(), cache: 'no-store' }
      : { method: 'POST', headers: WORKER.headers(), body: JSON.stringify(body) };
    return fetch(WORKER.url + path, init).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (d) {
        if (r.status === 401) { FamilyAuth.locked(); data = editing = null; }
        if (r.status === 409 && conflict) return conflict(d);
        if (!r.ok) throw new Error(d.error || ('HTTP ' + r.status));
        return d;
      });
    });
  }

  var waiting = [];
  function load(cb) {
    if (cb) waiting.push(cb);
    if (busy) return;
    if (!unlocked() || typeof WORKER === 'undefined' || !WORKER.url) { flush(); return render(); }
    busy = true; err = ''; render();
    var lib = steam ? Promise.resolve(steam)
      : fetch('library.json', { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : {}; }).catch(function () { return {}; });
    Promise.all([api('/shelf'), lib]).then(function (res) {
      data = res[0]; steam = res[1] || {};
      if (!data.skip) data.skip = [];
    }, function (e) { err = e.message; }).then(function () { busy = false; render(); flush(); });
  }
  function flush() { var w = waiting; waiting = []; w.forEach(function (f) { f(); }); }

  // add.html: what you already own with this exact title (any platform), plus Steam.
  // Calls back with null when this device can't see the shelf.
  function lookup(title, cb) {
    if (!unlocked() || !String(title || '').trim()) return cb(null);
    var go = function () {
      if (!data) return cb(null);
      var n = norm(title);
      var mine = data.copies.filter(function (c) { return norm(c.t) === n || (String(title).indexOf(':') < 0 && n.length >= 6 && head1(c.t) === n); });
      cb({ copies: mine.map(copyLabel), steam: onSteam(title) });
    };
    if (data) go(); else load(go);
  }

  // Copies that count as owning tracker game g (same IGDB id, or same title), on a platform
  // that plays it.
  function copiesFor(g) {
    if (!data) return [];
    var plats = COUNTS[g.p] || null, d = (typeof IGDB !== 'undefined' && IGDB[g.id]) || null;
    var igdb = typeof g.igdb === 'number' ? g.igdb : (d && d.id), n = norm(g.t);
    return data.copies.filter(function (c) {
      if (c.k !== 'game') return false;
      if (plats && plats.indexOf(c.p) < 0) return false;
      return c.g === g.id || (igdb && c.igdb === igdb) || norm(c.t) === n ||
        (g.t.indexOf(':') < 0 && n.length >= 6 && head1(c.t) === n);
    });
  }
  function onSteam(t) {
    var n = norm(t);
    return ((steam && steam.steam) || []).filter(function (s) { return norm(s.name) === n; })[0] || null;
  }
  // Any game copy with this title, any platform (the Deals row and Steam sale strip skip owned games).
  function owns(t) {
    if (!data) return false;
    var n = norm(t);
    return data.copies.some(function (c) { return c.k === 'game' && norm(c.t) === n; });
  }
  function copyLabel(c) {
    return (PLAT[c.p] || c.p) + ', ' + c.f + (c.ed ? ' (' + c.ed + ')' : '');
  }
  function ownedLine(g) {
    if (!data) return '';
    var list = copiesFor(g).map(copyLabel);
    if ((g.p === 'steam' || g.p === 'steamdeck') && onSteam(g.t)) list.unshift('Steam');
    return list.length ? '✓ ' + h(list.join(' · ')) : '';
  }

  function review() {
    if (!data || typeof G === 'undefined') return [];
    var skip = data.skip || [];
    return G.filter(function (g) {
      return REVIEW[g.p] && g.s !== 'soon' && skip.indexOf(g.id) < 0 && !copiesFor(g).length;
    });
  }

  // ─── Rendering ───────────────────────────────────────
  function render() {
    var box = el('shelf'); if (!box) return;
    if (!unlocked()) { data = editing = null; box.innerHTML = lockedCard(); return; }
    if (!data) {
      box.innerHTML = head() + (err ? '<div class="empty">Couldn\'t load your shelf: ' + h(err) +
        ' <button type="button" class="sh-btn" onclick="Shelf.load()">Try again</button></div>'
        : '<div class="empty">' + (busy ? 'Opening your shelf…' : '') + '</div>');
      if (!busy && !err) load();
      return;
    }
    var hw = F.k === 'hw';
    var pool = data.copies.filter(function (c) { return hw ? c.k !== 'game' : c.k === 'game'; });
    var plats = ORDER().filter(function (p) { return pool.some(function (c) { return c.p === p; }); });
    if (F.p !== 'all' && plats.indexOf(F.p) < 0) F.p = 'all';
    var list = pool.filter(function (c) { return (F.p === 'all' || c.p === F.p) && (F.f === 'all' || c.f === F.f); });
    var phys = pool.filter(function (c) { return c.f === 'physical'; }).length;
    var rv = review();
    var nHw = data.copies.filter(function (c) { return c.k !== 'game'; }).length;
    TR = tracked();
    box.innerHTML = head() +
      '<div class="own-check"><input type="search" id="own-q" class="search-box" placeholder="Do I own it? Type a title" aria-label="Do I own it? Search your shelf and Steam" autocomplete="off" value="' + h(F.q) + '" oninput="Shelf.set(\'q\', this.value)"><div id="own-res" aria-live="polite">' + ownResults() + '</div></div>' +
      bookcase() +
      '<h3 class="shelf-sub">Every copy <small>digital, hardware, the lot</small></h3>' +
      // The Kind row only shows once there is hardware to switch to (a "Hardware 0" chip was noise).
      (nHw || F.k === 'hw' ? chips('k', [['game', KIND.game + '<small>' + (data.copies.length - nHw) + '</small>'], ['hw', KIND.hw + '<small>' + nHw + '</small>']], 'Kind') : '') +
      chips('f', [['all', 'Any format'], ['physical', 'Physical<small>' + phys + '</small>'], ['digital', 'Digital<small>' + (pool.length - phys) + '</small>']], 'Format') +
      chips('p', [['all', 'All platforms']].concat(plats.map(function (p) {
        return [p, h(PLAT[p]) + '<small>' + pool.filter(function (c) { return c.p === p; }).length + '</small>'];
      })), 'Platform') +
      '<div class="lib-count">' + list.length + ' cop' + (list.length === 1 ? 'y' : 'ies') + '</div>' +
      (F.p === 'all' && F.f === 'all' && !hw ? tiles(pool, plats) : groups(list)) +
      '<button type="button" class="sh-btn" onclick="Shelf.edit()">+ Add a copy</button>' +
      (rv.length ? reviewBlock(rv) : '');
    mark();
    var q = el('own-q');
    if (q && F.focus) { q.focus(); q.setSelectionRange(q.value.length, q.value.length); F.focus = false; }
  }
  function ORDER() { return Object.keys(PLAT); }
  function head() {
    return '<h2 class="slabel" id="shelf-heading">Shelf <span class="shelf-lock" title="Only devices unlocked with Face ID see this">🔒 private</span></h2>';
  }
  function lockedCard() {
    var here = location.hostname === HOST;
    return head() + '<div class="empty-card"><span class="ec-ic" aria-hidden="true">🔒</span><div class="ec-txt"><b>Your shelf is private</b><span>' +
      (here ? 'Unlock with Face ID to see what you own.' : 'Open the tracker on ' + HOST + ' and unlock with Face ID to see it.') +
      '</span></div>' + (here ? '<button type="button" class="ec-act" onclick="Shelf.unlock()">Unlock</button>'
        : '<a class="ec-act" href="https://' + HOST + '/game-tracker/#/shelf">Open</a>') + '</div>';
  }
  function chips(key, opts, label) {
    return '<div class="lib-chips" role="group" aria-label="' + label + '">' + opts.map(function (o) {
      return '<button type="button" class="lib-chip" aria-pressed="' + (F[key] === o[0]) + '" onclick="Shelf.set(\'' + key + '\',\'' + o[0] + '\')">' + o[1] + '</button>';
    }).join('') + '</div>';
  }
  // The whole shelf is ~280 rows, far too long for a phone, so "All platforms" shows one tile
  // per platform and a tap opens that platform's list.
  function tiles(pool, plats) {
    return '<div class="shelf-tiles">' + plats.map(function (p) {
      var mine = pool.filter(function (c) { return c.p === p; });
      var ph = mine.filter(function (c) { return c.f === 'physical'; }).length;
      return '<button type="button" class="shelf-tile" onclick="Shelf.set(\'p\',\'' + p + '\')"><b>' + h(PLAT[p]) + '</b><span>' + mine.length +
        '</span><small>' + (ph === mine.length ? 'all physical' : ph ? ph + ' physical' : 'digital') + '</small></button>';
    }).join('') + '</div>';
  }
  function groups(list) {
    if (!list.length) return '<div class="empty">Nothing here yet.</div>';
    return ORDER().map(function (p) {
      var rows = list.filter(function (c) { return c.p === p; })
        .sort(function (a, b) { return a.t.localeCompare(b.t); });
      if (!rows.length) return '';
      return '<div class="shelf-plat"><h3>' + h(PLAT[p]) + ' <small>' + rows.length + '</small></h3>' + rows.map(row).join('') + '</div>';
    }).join('');
  }
  function row(c) {
    var sub = [c.ed, c.n].filter(Boolean).join(' · ');
    return '<button type="button" class="shelf-row" onclick="Shelf.edit(\'' + c.id + '\')"><span class="sr-t">' + h(c.t) +
      (sub ? '<small>' + h(sub) + '</small>' : '') + '</span><span class="sr-f sr-' + c.f + '">' + c.f + '</span></button>';
  }
  function ownResults() {
    var w = words(F.q);
    if (!w.length) return '';
    var hit = function (t) { var h = fold(t); return w.every(function (x) { return h.indexOf(x) >= 0; }); };
    var mine = data.copies.filter(function (c) { return hit(c.t); }).slice(0, 8).map(function (c) {
      return '<li><b>✓ ' + h(c.t) + '</b> <span>' + h(copyLabel(c)) + '</span></li>';
    });
    var st = ((steam && steam.steam) || []).filter(function (s) { return hit(s.name); }).slice(0, 5).map(function (s) {
      return '<li><b>✓ ' + h(s.name) + '</b> <span>Steam' + (s.hours ? ', ' + s.hours + 'h played' : ', never played') + '</span></li>';
    });
    var all = mine.concat(st);
    return all.length ? '<ul class="own-list">' + all.join('') + '</ul>'
      : '<div class="own-none">Not on your shelf or in Steam. Buy away.</div>';
  }
  function reviewBlock(rv) {
    return '<div class="shelf-review"><button type="button" class="cr" aria-expanded="' + F.review + '" onclick="Shelf.set(\'review\',' + !F.review + ')">' +
      '<span aria-hidden="true">' + (F.review ? '▼' : '▶') + '</span> Tracked, not on your shelf (' + rv.length + ')</button>' +
      (F.review ? '<p class="mut">Games you track on a console with no copy here. Tap what you have.</p>' + rv.map(function (g) {
        return '<div class="rv-row rv-stack"><span class="sr-t">' + h(g.t) + '<small>' + h(PL[g.p] || g.p) + '</small></span>' +
          '<span class="rv-acts"><button type="button" class="sh-btn" onclick="Shelf.quick(' + g.id + ',\'digital\')">+ Digital</button>' +
          '<button type="button" class="sh-btn" onclick="Shelf.quick(' + g.id + ',\'physical\')">+ Physical</button>' +
          '<button type="button" class="sh-btn" onclick="Shelf.skip(' + g.id + ')">Don\'t own</button></span></div>';
      }).join('') : '') + '</div>';
  }


  // ─── The bookcase ────────────────────────────────────
  // Physical games stand on a wooden bookcase, one shelf per platform, each spine drawn like the
  // real thing: DVD-height cases, thin Switch cases, small DS boxes, bare cartridges for the
  // cartridge consoles. Plain CSS shapes and text only (no console logos; they're trademarks).
  // Tap a spine and it slides out into a card with the cover.
  //   CASE[p] = [style, height px, width px]
  // Real sizes in millimetres, [style, height, spine thickness], drawn at MM px per mm so the
  // shelf has true proportions: DVD-style keep cases (GameCube, Wii, PS2, Xbox, 360) 190 x 14,
  // Blu-ray style (PS3/4/5, Xbox One/Series) 170 x 11-14, Switch 170 x 11, PSP UMD 180 x 14,
  // DS/3DS 137 x 14, Vita 135 x 11, PS1 jewel 142 x 10. Cartridges standing on end: NES 120 x 20,
  // SNES 100 x 21, N64 75 x 20, Game Boy 65 x 8, GBA 35 x 8.
  var MM = 1.3;
  var CASE = { gc: ['gc', 190, 14], wii: ['wii', 190, 14], wiiu: ['wiiu', 170, 11], switch: ['sw', 170, 11], switch2: ['sw2', 170, 11],
    ds: ['ds', 137, 14], '3ds': ['ds3', 137, 14], psp: ['psp', 180, 14], vita: ['vita', 135, 11],
    ps1: ['ps1', 142, 10], ps2: ['ps2', 190, 14], ps3: ['ps3', 170, 14], ps4: ['ps4', 170, 11], ps5: ['ps5', 170, 11],
    xbox: ['xb', 190, 14], x360: ['x360', 190, 14], xone: ['xone', 170, 11], xsx: ['xsx', 170, 11],
    nes: ['nes', 120, 18], snes: ['snes', 135, 20], n64: ['n64', 75, 20], gb: ['gb', 65, 8], gbc: ['gbc', 65, 8], gba: ['gba', 35, 8],
    genesis: ['gen', 190, 14], pc: ['pc', 190, 14], mobile: ['pc', 170, 11], other: ['pc', 190, 14] };
  function px(mm) { return Math.round(mm * MM); }
  // The real logo at the top of each spine (icons/platforms, see CREDITS.md there):
  //   [file, rotated (1: a wide wordmark runs down the spine; 2: same, but the file is a square
  //   icon with the wordmark across its middle, so it's drawn square), white (recolored for a dark band)]
  var LOGO = { sw: ['switch', 0, 0], sw2: ['switch2', 0, 0], gc: ['gc', 0, 0], wii: ['wii', 1, 0], ds3: ['3ds', 1, 0],
    psp: ['psp', 2, 1], vita: ['vita', 2, 1], ps1: ['ps1', 0, 1], ps2: ['ps2', 2, 1], ps3: ['ps3', 2, 1], ps4: ['ps4', 2, 1], ps5: ['ps5', 2, 0],
    xb: ['xbox', 0, 0], x360: ['x360', 1, 0], xone: ['xbox', 0, 1], xsx: ['xbox', 0, 1], pc: ['windows', 0, 1], gen: ['sega', 0, 1],
    nes: ['nes', 1, 0], snes: ['snes', 1, 0], n64: ['nintendo', 1, 0], gb: ['nintendo', 1, 0], gbc: ['nintendo', 1, 0], gba: ['nintendo', 1, 0] };
  var BAND = { wiiu: 'Wii U', ds: 'DS' };   // no logo file: plain text
  var CART = { nes: 1, snes: 1, n64: 1, gb: 1, gbc: 1, gba: 1 };
  var PLAYED = { done: 1, ongoing: 1, playing: 1, dropped: 1 };

  function tracked() {
    var m = {};
    if (typeof G === 'undefined' || !data) return m;
    G.forEach(function (g) { copiesFor(g).forEach(function (c) { if (!m[c.id]) m[c.id] = g; }); });
    return m;
  }
  function sortKey(t) { return fold(t).replace(/^(the|a|an) /, ''); }
  function physical() { return data.copies.filter(function (c) { return c.k === 'game' && c.f === 'physical'; }); }
  function bookcase() {
    var mine = physical();
    if (!mine.length) return '';
    var done = mine.filter(function (c) { return TR[c.id] && TR[c.id].s === 'done'; }).length;
    var waiting = mine.filter(function (c) { return !TR[c.id] || !PLAYED[TR[c.id].s]; }).length;
    // One continuous bookcase: platforms stand side by side, a bookend tag between them, and
    // the row wraps onto the next plank like a real shelf (a shelf per platform wasted most of a
    // phone screen on platforms with one or two games).
    var group = function (p) {
      var row = mine.filter(function (c) { return c.p === p; }).sort(function (a, b) { return sortKey(a.t) < sortKey(b.t) ? -1 : 1; });
      if (!row.length) return '';
      // A slim steel bookend, and an engraved brass plate on the shelf lip under the group.
      // A small group gets a little shelf space before its bookend so its plate never runs under the next one.
      var plateW = 14 + (PLAT[p].length + String(row.length).length + 3) * 6;
      var groupW = row.reduce(function (n, c) { return n + px((CASE[c.p] || CASE.other)[2]) + 1; }, 0) + 15;
      var gap = Math.max(0, Math.round(plateW - groupW));
      var end = '<div class="sp-slot bc-end" role="listitem" aria-label="' + h(PLAT[p]) + ', ' + row.length + '"' + (gap ? ' style="padding-left:' + (gap + 6) + 'px"' : '') + '><span class="bc-bookend"></span>' +
        '<span class="bc-plate">' + h(PLAT[p]) + ' <small>· ' + row.length + '</small></span></div>';   // "Switch · 2", never "Switch 2" for two Switch games
      // The bookend and the group's first item wrap as one, so a bookend never sits alone at the
      // end of a shelf with its games on the next one.
      var items = STAND[p] ? stands(row, p) : row.map(spine);
      return '<div class="bc-lead" role="none">' + end + items[0] + '</div>' + items.slice(1).join('');
    };
    // Cases on the tall shelves, bare cartridges on shorter ones below (as most people keep them).
    var cases = ORDER().filter(function (p) { return !CART[p]; }).map(group).join('');
    var carts = ORDER().filter(function (p) { return CART[p]; }).map(group).join('');
    if (STAGED && !byCopy(STAGED)) STAGED = null;
    return '<div class="bc-wrap"><div class="bc-top"><div class="bc-stats">' + mine.length + ' on the shelf · ' + done + ' finished · ' + waiting + ' never played</div>' +
      (waiting ? '<button type="button" class="sh-btn bc-pull" onclick="Shelf.pull(this)" title="Pull a random never-played game off the shelf">🎲 Pull one</button>' : '') + '</div>' +
      chips('hl', [['all', 'Everything'], ['wait', 'Never played'], ['done', 'Finished']], 'Highlight') +
      '<div id="bc-stage" class="bc-stage' + (STAGED ? ' on' : '') + '" aria-live="polite">' + (STAGED ? stageHtml(byCopy(STAGED)) : '') + '</div>' +
      '<div class="bookcase" role="list" aria-label="Your physical games" style="--rh:' + (px(190) + 40) + 'px">' + (cases ? '<div class="bc-row">' + cases + '</div>' : '') +
      (carts ? '<div class="bc-row bc-carts" style="--rh:' + (px(135) + 44) + 'px">' + carts + '</div>' : '') + '<i class="bc-vig" aria-hidden="true"></i></div></div>';
  }
  // The real cartridge photos used by the tap view (icons/media, CREDITS.md there), with the
  // label area measured on each photo.
  var FACE = { nes: { img: 'nes-front', mm: [120, 133], label: [0.3992, 0.0032, 0.8652, 0.6805], name: 'NES Game Pak' },
    snes: { img: 'snes-front', mm: [135, 120], label: [0.2816, 0, 0.8128, 0.3567], name: 'Super NES Game Pak' } };
  // Loose carts live in a cart stand, the way collectors keep them: each cart on its side in its
  // own slot so the end label faces out like a spine, ten to a stand, the platform's logo on the
  // stand's front lip. Real sizes: an NES cart is 120 mm across and 18 mm thick, a Super NES 135 x 20.
  var STAND = { nes: 1, snes: 1 }, PER_STAND = 10;
  function stands(row, p) {
    var out = [], lg = LOGO[(CASE[p] || CASE.other)[0]];
    for (var i = 0; i < row.length; i += PER_STAND) {
      out.push('<div class="sp-slot cs-stand" role="presentation"><div class="cs-carts">' + row.slice(i, i + PER_STAND).map(endCart).join('') + '</div>' +
        '<div class="cs-front" aria-hidden="true">' + (lg ? '<img src="icons/platforms/' + lg[0] + '.svg" alt="">' : h(PLAT[p])) + '</div></div>');
    }
    return out;
  }
  function endCart(c) {
    var cs = CASE[c.p] || CASE.other, g = TR[c.id], st = g ? g.s : '';
    var tip = c.t + ' (' + copyLabel(c) + ')' + (g ? ', ' + (st === 'done' ? 'finished' : st) : '');
    // The end shows the game's own art (a US SNES label wraps over the cart's top; NES end labels
    // vary by publisher), the same way the case spines do, with the title over it.
    var art = c.cv ? ';--art:url(https://images.igdb.com/igdb/image/upload/t_cover_small_2x/' + c.cv + '.jpg)' : '';
    return '<span class="cs-slot" role="listitem"><button type="button" class="spine cart end c-' + cs[0] + (art ? ' art' : '') + (c.id === STAGED ? ' staged' : '') + '" data-id="' + c.id + '" data-st="' + h(st) + '"' +
      ' style="width:' + px(cs[2]) + 'px;height:' + px(cs[1]) + 'px;--w:' + px(cs[2]) + 'px' + art + '" title="' + h(tip) + '" aria-label="' + h(tip) + '" onclick="Shelf.card(\'' + c.id + '\', this)">' +
      '<span class="ce-lab"><span class="ce-t' + (c.t.length > 24 ? ' xl' : c.t.length > 15 ? ' long' : '') + '">' + h(c.t) + '</span></span>' +
      (st === 'playing' ? '<i class="sp-rib" aria-hidden="true"></i>' : '') +
      (st === 'done' ? '<i class="sp-star" aria-hidden="true">★</i>' : '') + '</button></span>';
  }
  function spine(c) {
    var cs = CASE[c.p] || CASE.other, g = TR[c.id], st = g ? g.s : '', lg = LOGO[cs[0]];
    var w = px(cs[2]), ht = px(cs[1]);
    var tip = c.t + ' (' + copyLabel(c) + ')' + (g ? ', ' + (st === 'done' ? 'finished' : st) : '');
    // A wide wordmark runs down the spine: the band is taller and the image is turned 90 degrees.
    var band = lg ? '<span class="sp-band' + (lg[1] ? ' rot' : '') + '"><img src="icons/platforms/' + lg[0] + '.svg" alt="" class="sp-logo' + (lg[2] ? ' white' : '') + '"' +
      (lg[1] === 1 ? ' style="width:' + Math.round(w * (CART[c.p] ? 1.5 : 2.6)) + 'px;height:' + Math.max(8, w - 6) + 'px"'
        : lg[1] === 2 ? ' style="width:' + Math.round(w * 2.7) + 'px;height:' + Math.round(w * 2.7) + 'px"' : '') + '></span>'
      : '<span class="sp-band txt">' + h(BAND[cs[0]] || PLAT[c.p] || '') + '</span>';
    // The spine shows a strip of the game's own cover art (small IGDB image), like printed spine art.
    var art = !CART[c.p] && c.cv ? ';--art:url(https://images.igdb.com/igdb/image/upload/t_cover_small_2x/' + c.cv + '.jpg)' : '';
    return '<div class="sp-slot" role="listitem"><button type="button" class="spine c-' + cs[0] + (CART[c.p] ? ' cart' : '') + (art ? ' art' : '') + (c.ed ? ' special' : '') + (c.id === STAGED ? ' staged' : '') + '"' +
      ' data-id="' + c.id + '" data-st="' + h(st) + '" style="height:' + ht + 'px;width:' + w + 'px;--w:' + w + 'px' + art + '"' +
      ' title="' + h(tip) + '" aria-label="' + h(tip) + '" onclick="Shelf.card(\'' + c.id + '\', this)">' +
      (CART[c.p] ? '<span class="sp-grip"></span><span class="sp-label">' + band + '<span class="sp-t' + (c.t.length > 14 ? ' long' : '') + '">' + h(c.t) + '</span></span>'
        : band + '<span class="sp-t' + (c.t.length > 24 ? ' long' : '') + '">' + h(c.t) + '</span>') +
      (st === 'playing' ? '<i class="sp-rib" aria-hidden="true"></i>' : '') +
      (st === 'done' ? '<i class="sp-star" aria-hidden="true">★</i>' : '') + '</button></div>';
  }
  // Dims spines that don't match the search box or the highlight chips.
  function mark() {
    var w = words(F.q), box = el('shelf'); if (!box) return;
    var list = box.querySelectorAll('.spine');
    for (var i = 0; i < list.length; i++) {
      var b = list[i], c = byCopy(b.getAttribute('data-id')), st = b.getAttribute('data-st');
      var on = !c ? true : w.length ? w.every(function (x) { return fold(c.t).indexOf(x) >= 0; })
        : F.hl === 'wait' ? !PLAYED[st] : F.hl === 'done' ? st === 'done' : true;
      b.classList.toggle('dim', !on); b.classList.toggle('hit', !!w.length && on);
    }
  }
  function byCopy(id) { return data ? data.copies.filter(function (x) { return x.id === id; })[0] : null; }
  function coverUrl(c) {
    if (c.cv) return 'https://images.igdb.com/igdb/image/upload/t_cover_big/' + c.cv + '.jpg';
    var g = TR[c.id];
    return g && typeof getCover === 'function' ? getCover(g) : null;
  }

  // ─── The physical medium (the pulled-out card) ───────
  // Built from photographs of the real things, not drawings (icons/media, CREDITS.md there):
  // a real NES cartridge, Switch game card and game disc, each with its label area measured on
  // the photo. The game's art is printed into exactly that area: a rectangle on the NES cart, a
  // perspective quad on the angled Switch card, a ring between the clear hub and the rim on the
  // disc. Sizes are real millimetres; the cover is the real box scan.
  var K = 230 / 190;   // px per mm: a 190 mm DVD-style case is 230 px tall
  var CASE_H = { gc: 190, wii: 190, ps2: 190, xb: 190, x360: 190, pc: 190, gen: 190, ps3: 170, ps4: 170, ps5: 170, xone: 170, xsx: 170, wiiu: 170,
    sw: 170, sw2: 170, psp: 180, ds: 137, ds3: 137, vita: 135, ps1: 125 };
  var DISC_MM = { gc: 80, wii: 120, wiiu: 120, ps1: 120, ps2: 120, ps3: 120, ps4: 120, ps5: 120, xb: 120, x360: 120, xone: 120, xsx: 120, pc: 120 };
  var M = { disc: { hole: 0.11, in: 0.3, out: 0.965, hubMm: 36 },
    sw: { w: 696, h: 700, quad: [[0.3138, 0.2035], [0.8703, 0.3493], [0.6983, 0.8253], [0.1, 0.6782]], mm: [21, 31] },
    nes: { w: 717, h: 800, label: [0.3992, 0.0032, 0.8652, 0.6805], mm: [133, 120] } };
  // CSS matrix3d that maps a w x h box onto the quad p (TL, TR, BR, BL), Heckbert's square-to-quad.
  function quadMatrix(w, hgt, p) {
    var x0 = p[0][0], y0 = p[0][1], x1 = p[1][0], y1 = p[1][1], x2 = p[2][0], y2 = p[2][1], x3 = p[3][0], y3 = p[3][1];
    var dx1 = x1 - x2, dx2 = x3 - x2, dx3 = x0 - x1 + x2 - x3, dy1 = y1 - y2, dy2 = y3 - y2, dy3 = y0 - y1 + y2 - y3;
    var den = dx1 * dy2 - dx2 * dy1, g = (dx3 * dy2 - dx2 * dy3) / den, k = (dx1 * dy3 - dx3 * dy1) / den;
    var a = x1 - x0 + g * x1, b = x3 - x0 + k * x3, d = y1 - y0 + g * y1, e = y3 - y0 + k * y3;
    return 'matrix3d(' + [a / w, d / w, 0, g / w, b / hgt, e / hgt, 0, k / hgt, 0, 0, 1, 0, x0, y0, 0, 1].map(function (n) { return +n.toFixed(6); }).join(',') + ')';
  }
  function medium(c, url) {
    var st = (CASE[c.p] || CASE.other)[0], art = url ? 'background-image:url(' + h(url) + ')' : '';
    if (FACE[c.p]) {   // a real cartridge photo, scaled by its true height (NES 133 mm = 250 px)
      var f = FACE[c.p], hN = Math.round(f.mm[1] * 250 / 133), wN = Math.round(hN * f.mm[0] / f.mm[1]), l = f.label;
      return '<figure class="rm-stage"><div class="rm-nes" style="width:' + wN + 'px;height:' + hN + 'px">' +
        '<i class="rm-nes-art" style="left:' + (l[0] * 100) + '%;top:' + (l[1] * 100) + '%;width:' + ((l[2] - l[0]) * 100) + '%;height:' + ((l[3] - l[1]) * 100) + '%;' + art + '"></i>' +
        '<img src="icons/media/' + f.img + '.webp" alt=""></div><figcaption>' + f.name + ' · ' + f.mm[0] + ' × ' + f.mm[1] + ' mm</figcaption></figure>';
    }
    var coverH = Math.round((CASE_H[st] || 190) * K);
    var cover = url ? '<img class="rm-cover" src="' + h(url) + '" alt="" style="height:' + coverH + 'px" referrerpolicy="no-referrer">' : '';
    var media = '', cap = '';
    if (DISC_MM[st]) {
      var mm = DISC_MM[st], D = Math.round(mm * K), inner = mm === 120 ? M.disc.in : (M.disc.hubMm / 2) / (mm / 2);
      media = '<div class="rm-disc" style="width:' + D + 'px;height:' + D + 'px" onclick="this.classList.toggle(\'spin\')" title="Tap to spin">' +
        '<img src="icons/media/disc.webp" alt="">' +
        '<i class="rm-disc-art" style="' + art + ';--in:' + (inner * 100).toFixed(1) + '%;--out:' + (M.disc.out * 100).toFixed(1) + '%"></i>' +
        (mm !== 120 ? '<img class="rm-hub" src="icons/media/disc-hub.webp" alt="" style="width:' + Math.round(M.disc.hubMm * K) + 'px">' : '') + '</div>';
      cap = (mm === 80 ? 'GameCube Game Disc · 8 cm' : 'Game disc · 12 cm');
    } else if (st === 'sw' || st === 'sw2') {
      var sc = 160 / M.sw.w, wS = 160, hS = Math.round(M.sw.h * sc);
      var quad = M.sw.quad.map(function (pt) { return [pt[0] * wS, pt[1] * hS]; });
      // Switch 2 game cards are red, Switch ones gray (Nintendo support): same photo, tinted red.
      media = '<div class="rm-card' + (st === 'sw2' ? ' sw2' : '') + '" style="width:' + wS + 'px;height:' + hS + 'px"><img src="icons/media/switch-card.webp" alt="">' +
        (st === 'sw2' ? '<i class="rm-card-tint"></i>' : '') +
        '<i class="rm-card-art" style="' + art + ';transform:' + quadMatrix(100, 100, quad) + '"></i></div>';
      cap = (st === 'sw2' ? 'Switch 2 game card (red)' : 'Game card') + ' · 31 × 21 mm, shown ' + Math.round(160 / (31 * K)) + '× size';
    }
    if (!cover && !media) return '';
    return '<figure class="rm-stage">' + cover + media + (cap ? '<figcaption>' + cap + '</figcaption>' : '') + '</figure>';
  }

  // An untracked game on the shelf: one tap to add it to the tracker as Playing, Up next or Someday
  // (add.html opens prefilled with the title, status and platform, so it's still one Save to confirm).
  function addRow(c) {
    var p = TRACK_P[c.p] || (RETRO.indexOf(c.p) >= 0 ? 'retro' : '');
    var href = function (st) { return 'add.html?t=' + encodeURIComponent(c.t) + '&s=' + st + (p ? '&p=' + p : ''); };
    return '<div class="sh-add" role="group" aria-label="Add ' + h(c.t) + ' to the tracker"><span class="sh-add-lab">Add to tracker</span>' +
      [['playing', '▶ Playing'], ['queue', '+ Up next'], ['soon', '+ Someday']].map(function (x) {
        return '<a class="sh-btn sh-add-btn" href="' + h(href(x[0])) + '">' + x[1] + '</a>';
      }).join('') + '</div>';
  }

  // Hours and last played for a tracked game, the way PyroCade shows them under the selected case.
  // actualHours is bot-owned (null = the sync doesn't cover it, which is not zero); priorH adds
  // hours from before the tracker's run.
  function hoursLine(g) {
    if (!g || (g.actualHours == null && !g.priorH)) return '';
    var n = Math.round(((g.actualHours || 0) + (g.priorH || 0)) * 10) / 10;
    return n ? n + ' h' : 'under an hour';
  }
  function lastLine(g) {
    if (!g || !/^\d{4}-\d{2}-\d{2}$/.test(g.lastPlayed || '')) return '';
    var p = g.lastPlayed.split('-').map(Number), then = new Date(p[0], p[1] - 1, p[2]), now = new Date();
    var days = Math.round((new Date(now.getFullYear(), now.getMonth(), now.getDate()) - then) / 864e5);
    var when = then.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: p[0] === now.getFullYear() ? undefined : 'numeric' });
    return days <= 0 ? 'Today' : days === 1 ? 'Yesterday' : when + ' (' + (days < 60 ? days + ' days ago' : Math.round(days / 30) + ' months ago') + ')';
  }

  // The pulled-out card: cover, what the copy is, and how it's going in the tracker. Shared by the
  // phone sheet and the wide-screen stage; close is what its Close button runs.
  function cardBody(c, close) {
    var g = TR[c.id], url = coverUrl(c);
    var stl = { playing: '▶ Playing now', queue: 'Up next', soon: 'Someday', ongoing: 'Ongoing', done: '✓ Finished', dropped: 'Dropped' };
    var facts = [['Copy', h(copyLabel(c))], ['Edition', h(c.ed || '')], ['Note', h(c.n || '')],
      ['Tracker', g ? h(stl[g.s] || g.s) + (g.s === 'done' && g.r ? ' · ' + g.r + '/10' : '') : 'Not tracked'],
      ['Play time', h(hoursLine(g))], ['Last played', h(lastLine(g))],
      ['On the shelf since', h(c.add || '')]].filter(function (f) { return f[1]; });
    return '<div class="bc-card">' + (c.k === 'game' && c.f === 'physical' ? medium(c, url)
        : url ? '<img class="bc-cover" src="' + h(url) + '" alt="" loading="lazy" referrerpolicy="no-referrer">'
        : '<div class="bc-cover none c-' + (CASE[c.p] || CASE.other)[0] + '"><span>' + h(c.t) + '</span></div>') +
      '<div class="sh-body"><div class="sh-title" tabindex="-1">' + h(c.t) + '</div><dl class="gs-facts">' +
      facts.map(function (f) { return '<dt>' + f[0] + '</dt><dd>' + f[1] + '</dd>'; }).join('') + '</dl>' +
      (!g && c.k === 'game' ? addRow(c) : '') +
      '<div class="sh-actions">' + (g && typeof openGame === 'function' ? '<button type="button" class="sh-btn up" onclick="openGame(' + g.id + ')">Open in tracker</button>' : '') +
      '<button type="button" class="sh-btn" onclick="Shelf.edit(\'' + c.id + '\')">✎ Edit copy</button>' +
      '<button type="button" class="sh-btn" data-autofocus onclick="' + close + '">Close</button></div></div></div>';
  }
  function stageHtml(c) {
    if (!c) return '';
    return '<div class="bc-stage-in" role="region" aria-label="' + h(c.t) + ', pulled off the shelf" onkeydown="if(event.key===\'Escape\')Shelf.unstage()">' +
      '<div class="bc-stage-kick">' + h(PLAT[c.p] || c.p) + ' · ' + h(c.f) + '</div>' + cardBody(c, 'Shelf.unstage()') + '</div>';
  }
  function card(id, btn) {
    var c = byCopy(id); if (!c) return;
    if (wide()) { stage(c); return; }
    if (btn) { btn.classList.add('out'); setTimeout(function () { btn.classList.remove('out'); }, 900); }
    setTimeout(function () {
      paintSheet(sheetTop(h(PLAT[c.p] || c.p) + ' · ' + c.f) + cardBody(c, 'closeSheet()'));
    }, btn ? 180 : 0);
  }
  // Wide screens: the game comes off the shelf onto the stage above it, its spine stays raised.
  function stage(c) {
    var box = el('bc-stage'); if (!box) return;
    STAGED = c.id;
    box.innerHTML = stageHtml(c);
    box.classList.remove('on'); void box.offsetWidth; box.classList.add('on');   // replay the slide-in for each new game
    var list = document.querySelectorAll('#shelf .spine');
    for (var i = 0; i < list.length; i++) list[i].classList.toggle('staged', list[i].getAttribute('data-id') === c.id);
    var t = box.querySelector('.sh-title');
    if (t) t.focus({ preventScroll: true });
    var r = box.getBoundingClientRect();
    if (r.top < 0 || r.bottom > window.innerHeight) box.scrollIntoView({ behavior: still() ? 'auto' : 'smooth', block: 'start' });
  }
  function unstage() {
    var id = STAGED, box = el('bc-stage'); STAGED = null;
    if (box) { box.innerHTML = ''; box.classList.remove('on'); }
    var b = id && document.querySelector('#shelf .spine[data-id="' + id + '"]');
    if (b) { b.classList.remove('staged'); b.focus({ preventScroll: true }); }
  }
  // "Pull one": a random never-played physical game, so the 113 waiting on the shelf get a turn.
  function pull() {
    if (!data) return;
    var pool = physical().filter(function (c) { return !TR[c.id] || !PLAYED[TR[c.id].s]; });
    if (pool.length > 1) pool = pool.filter(function (c) { return c.id !== LASTPULL; });
    if (!pool.length) return;
    var c = pool[Math.floor(Math.random() * pool.length)];
    LASTPULL = c.id;
    var b = document.querySelector('#shelf .spine[data-id="' + c.id + '"]');
    if (b && !wide()) b.scrollIntoView({ behavior: still() ? 'auto' : 'smooth', block: 'center' });
    card(c.id, b);
  }

  // ─── Actions ─────────────────────────────────────────
  function set(k, v) {
    F[k] = v;
    if (k === 'hl') { render(); return; }
    if (k === 'q') { var r = el('own-res'); if (r) { r.innerHTML = ownResults(); mark(); return; } F.focus = true; }
    render();
  }
  function fail(e) { render(); alert('Didn\'t save: ' + e.message); }
  function quick(gid, f) {
    var g = G.filter(function (x) { return x.id === gid; })[0]; if (!g) return;
    var d = IGDB[g.id], copy = { t: g.t, p: REVIEW[g.p], f: f, k: 'game', g: g.id };
    if (typeof g.igdb === 'number') copy.igdb = g.igdb; else if (d && d.id) copy.igdb = d.id;
    return write('/shelf/save', { copy: copy }).then(render, fail);
  }
  function skip(gid) { return write('/shelf/skip', { g: gid, on: true }).then(render, fail); }
  function unlock() { FamilyAuth.unlock().then(function (ok) { if (ok) load(); }); }

  function edit(id) {
    var c = id ? data.copies.filter(function (x) { return x.id === id; })[0] : { t: '', p: F.p !== 'all' ? F.p : 'switch', f: 'physical', k: F.k === 'hw' ? 'hardware' : 'game' };
    if (!c) return;
    editing = c;
    var opt = function (map, cur) { return Object.keys(map).map(function (k) { return '<option value="' + k + '"' + (k === cur ? ' selected' : '') + '>' + h(map[k]) + '</option>'; }).join(''); };
    paintSheet(sheetTop(id ? 'Edit copy' : 'Add a copy') + '<div class="sh-body"><form id="shelf-form" class="shelf-form" onsubmit="event.preventDefault();Shelf.save(' + (id ? '\'' + id + '\'' : 'null') + ')">' +
      '<label>Title<input name="t" required maxlength="200" value="' + h(c.t) + '" data-autofocus></label>' +
      '<label>Platform<select name="p">' + opt(PLAT, c.p) + '</select></label>' +
      '<label>Format<select name="f">' + opt({ physical: 'Physical', digital: 'Digital' }, c.f) + '</select></label>' +
      '<label>Kind<select name="k">' + opt({ game: 'Game', hardware: 'Hardware', accessory: 'Accessory' }, c.k) + '</select></label>' +
      '<label>Edition <small>optional</small><input name="ed" maxlength="120" value="' + h(c.ed || '') + '" placeholder="Collector\'s, steelbook, CIB…"></label>' +
      '<label>Note <small>optional</small><input name="n" maxlength="500" value="' + h(c.n || '') + '" placeholder="Guide in the box, needs a new battery…"></label>' +
      '<div class="sh-actions">' + (id ? '<button type="button" class="sh-btn danger" onclick="Shelf.remove(\'' + id + '\')">Remove</button>' : '') +
      '<button type="button" class="sh-btn" onclick="closeSheet()">Cancel</button><button type="submit" class="sh-btn primary">Save</button></div></form></div>');
  }
  function save(id) {
    var f = el('shelf-form'), v = function (n) { return f.elements[n].value.trim(); };
    var old = id && editing;
    if (id && (!old || old.id !== id)) return;
    var copy = { t: v('t'), p: v('p'), f: v('f'), k: v('k'), ed: v('ed'), n: v('n') };
    ['id', 'igdb', 'g', 'add', 'src', 'cv'].forEach(function (k) { if (old && old[k] != null) copy[k] = old[k]; });
    return write('/shelf/save', { copy: copy }, old).then(function () { closeSheet(); render(); }, fail);
  }
  function remove(id) {
    var c = data.copies.filter(function (x) { return x.id === id; })[0];
    if (!c || !confirm('Remove ' + c.t + ' (' + copyLabel(c) + ') from your shelf?')) return;
    return write('/shelf/delete', { id: id }).then(function () { closeSheet(); render(); }, fail);
  }

  document.addEventListener('familyauth', function (e) { if (!e.detail) data = editing = null; render(); });

  return { render: render, load: load, set: set, edit: edit, save: save, remove: remove, quick: quick, skip: skip,
    unlock: unlock, card: card, pull: pull, unstage: unstage, ownedLine: ownedLine, owns: owns, lookup: lookup, copiesFor: copiesFor, loaded: function () { return !!data; } };
})();

// Shared with board.js. Start each change with the previous answer, including after a
// conflict. An edit replays only fields the user changed since opening the editor.
function documentWriter(api, read, accept) {
  var pending = Promise.resolve();
  return function (path, body, original, autoTitle) {
    var retries = 3;
    function send() {
      var doc = read();
      if (!doc) throw new Error('Please unlock and try again.');
      var request = Object.assign({ base: doc.updatedAt }, body);
      if (original && (original.id || original.virt)) {
        var key = body.card ? 'card' : 'copy';
        var rows = body.card ? doc.cards : doc.copies;
        var current = rows.find(function (x) {
          return original.id ? x.id === original.id : x.src === 'thor' && x.key === original.key;
        });
        if (!current && original.id) throw new Error('This ' + key + ' was deleted.');
        if (!current) current = original;
        if (autoTitle && (current.t !== original.t || current.url !== original.url)) return doc;
        var item = Object.assign({}, current);
        Object.keys(Object.assign({}, original, body[key])).forEach(function (k) {
          if ((original[k] ?? '') !== (body[key][k] ?? '')) item[k] = body[key][k];
        });
        request[key] = item;
      }
      return api(path, request, function (fresh) {
        accept(fresh);
        if (!retries--) throw new Error('Another device is still saving. Please try again.');
        return send();
      });
    }
    var result = pending.then(send).then(function (d) { accept(d); return d; });
    pending = result.catch(function () {});
    return result;
  };
}
