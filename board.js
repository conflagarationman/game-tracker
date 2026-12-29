// The board, "Hey! Listen!": every ROM hack, port, mod and setup guide worth a look, as kanban
// cards. It replaced the gaming project in Todoist (2026-12) and is where Thor Watch's finds land.
//
// PRIVATE, like the Shelf: the cards live in the Worker's KV (worker/board.mjs) and come back only
// to a device unlocked with Face ID. Never cache them in localStorage.
//
// Columns: Inbox -> Want to try -> Tinkering -> Got it working, plus a tucked-away "Not interested".
// Two kinds of card:
//   - board cards: links you pasted (or imported from Todoist), stored in KV.
//   - Thor Watch finds: read live from thor.json (+ thor-decisions.json, through GTThor in thor.js).
//     Undecided finds sit in Inbox, Thor projects you chose to tinker with sit in Want to try. They
//     become board cards the first time you move them; "Not interested" on an undecided find is a
//     Thor "pass", so the hub stops offering it.
// On a phone the columns scroll sideways and a card moves with its arrows; on a laptop they sit
// side by side and cards also drag between columns.
// Loaded by index.html after family-auth.js, worker-config.js, shelf.js and thor.js.
var Board = (function () {
  var COLS = [['inbox', 'Inbox'], ['want', 'Want to try'], ['tinker', 'Tinkering'], ['done', 'Got it working']];
  var NAME = { inbox: 'Inbox', want: 'Want to try', tinker: 'Tinkering', done: 'Got it working', nope: 'Not interested' };
  var DEV = [['thor', 'AYN Thor'], ['deck', 'Steam Deck'], ['miyoo', 'Miyoo'], ['wiiu', 'Wii U'], ['switch', 'Switch'], ['pc', 'PC'], ['other', 'Other']];
  var DEVN = {}; DEV.forEach(function (d) { DEVN[d[0]] = d[1]; });
  var HOST = 'family-holocron.pages.dev';

  var data = null, thor = null, busy = false, err = '', editing;
  var draft = null, adding = Object.create(null);   // what's typed in the add box, kept across redraws and a lock; and the adds being saved
  var F = { dev: 'all', nope: false, more: false };
  try { F.dev = localStorage.getItem('gt_board_dev') || 'all'; } catch (e) {}

  function h(x) { return String(x == null ? '' : x).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function el(id) { return document.getElementById(id); }
  function unlocked() { return typeof FamilyAuth !== 'undefined' && FamilyAuth.canWrite(); }
  function today() { var d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  function host(u) { try { return new URL(u).hostname.replace(/^www\./, ''); } catch (e) { return ''; } }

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
  function fresh(file) {
    return fetch(file + '?_=' + Date.now(), { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; });
  }

  function load() {
    if (busy) return;
    if (!unlocked() || typeof WORKER === 'undefined' || !WORKER.url) return render();
    busy = true; err = ''; render();
    Promise.all([api('/board'), fresh('thor.json'), fresh('thor-decisions.json')]).then(function (res) {
      data = res[0];
      thor = res[1] && typeof GTThor !== 'undefined' ? GTThor.applyDecisions(res[1], res[2] || {}) : null;
    }, function (e) { err = e.message; }).then(function () { busy = false; render(); });
  }

  // A readable name for a pasted link before the page answers (and when it never does).
  function guessTitle(u) {
    var m;
    try { var x = new URL(u); } catch (e) { return u; }
    var p = x.pathname.replace(/\/+$/, '').split('/').filter(Boolean).map(decodeURIComponent);
    if (/github\.com$/.test(x.hostname) && p.length >= 2) {
      var tag = p[2] === 'releases' && p[3] === 'tag' && p[4] ? ' ' + p[4] : '';
      return p[1].replace(/[-_]+/g, ' ') + tag;
    }
    if (/reddit\.com$/.test(x.hostname) && (m = x.pathname.match(/\/comments\/[^/]+\/([^/?]+)/))) return m[1].replace(/_/g, ' ');
    if (/github\.io$/.test(x.hostname) && p.length) return p[p.length - 1].replace(/[-_]+/g, ' ');
    return (p.length ? p[p.length - 1].replace(/\.[a-z]{2,4}$/i, '').replace(/[-_]+/g, ' ') + ' · ' : '') + x.hostname.replace(/^www\./, '');
  }

  // Thor finds not yet on the board: undecided ones for Inbox, chosen projects for Want to try.
  function thorCards() {
    if (!thor) return [];
    var onBoard = {};
    (data ? data.cards : []).forEach(function (c) { if (c.src === 'thor' && c.key) onBoard[c.key] = 1; });
    var out = [];
    ['inbox', 'more'].forEach(function (part) {
      GTThor.listOf(thor, part).forEach(function (it) {
        if (onBoard[it.mute_key]) return;
        out.push({ virt: 1, key: it.mute_key, t: it.title || it.game, game: it.game, url: it.url, dev: 'thor', src: 'thor', col: 'inbox', small: part === 'more', o: part === 'more' ? 2e9 : 1e9 });
      });
    });
    (thor.tinker || []).forEach(function (t) {
      if (onBoard[t.mute_key]) return;
      out.push({ virt: 1, key: t.mute_key, t: t.game, url: t.url, dev: 'thor', src: 'thor', col: 'want', upd: t.updated, o: 1e9 });
    });
    return out;
  }
  function all() { return (data ? data.cards : []).concat(thorCards()); }
  function shown(c) { return F.dev === 'all' || c.dev === F.dev || (F.dev === 'other' && !c.dev); }
  // Thor Watch's lower-confidence "more" finds stay folded at the bottom of the Inbox until asked for.
  function inCol(col, withMore) {
    return all().filter(function (c) { return c.col === col && shown(c) && (withMore || F.more || !c.small); })
      .sort(function (a, b) { return (a.o || 0) - (b.o || 0) || String(a.t).localeCompare(String(b.t)); });
  }
  function byRef(ref) {
    var list = all();
    for (var i = 0; i < list.length; i++) if ((list[i].id || 'k:' + list[i].key) === ref) return list[i];
    return null;
  }
  function ref(c) { return c.id || 'k:' + c.key; }

  function head() {
    return '<h2 class="slabel" id="board-heading">Hey! Listen! <span class="shelf-lock" title="Only devices unlocked with Face ID see this">🔒 private</span></h2>';
  }
  function lockedCard() {
    var here = location.hostname === HOST;
    return head() + '<div class="empty-card"><span class="ec-ic" aria-hidden="true">🧚</span><div class="ec-txt"><b>Your board is private</b><span>' +
      (here ? 'Unlock with Face ID to see your mods, ports and hacks.' : 'Open the tracker on ' + HOST + ' and unlock with Face ID to see it.') +
      '</span></div>' + (here ? '<button type="button" class="ec-act" onclick="FamilyAuth.unlock().then(function(){Board.load()})">Unlock</button>'
        : '<a class="ec-act" href="https://' + HOST + '/game-tracker/#/board">Open</a>') + '</div>';
  }

  function cardHtml(c, ci) {
    var r = h(ref(c)), first = ci === 0, last = ci === COLS.length - 1;
    var meta = [c.dev ? '<span class="bd-dev">' + h(DEVN[c.dev] || c.dev) + '</span>' : '',
      c.src === 'thor' ? '<span class="bd-src" title="Found by Thor Watch">⚡ Thor Watch</span>' : '',
      c.upd ? '<span class="bd-new">new release</span>' : '',
      c.url ? '<span class="bd-host">' + h(host(c.url)) + '</span>' : '',
      c.n ? '<span class="bd-note" title="Has notes">📝</span>' : ''].join('');
    var title = c.url ? '<a class="bd-t" href="' + h(c.url) + '" target="_blank" rel="noopener">' + h(c.t) + '</a>' : '<span class="bd-t">' + h(c.t) + '</span>';
    return '<li class="bd-card' + (c.small ? ' small' : '') + (c.virt ? ' virt' : '') + '" draggable="true" data-ref="' + r + '">' +
      title + (c.game && c.game !== c.t ? '<span class="bd-game">' + h(c.game) + '</span>' : '') +
      '<div class="bd-meta">' + meta + '</div>' +
      '<div class="bd-acts">' +
      (first ? '' : '<button type="button" class="bd-mv" aria-label="Move ' + h(c.t) + ' to ' + NAME[COLS[ci - 1][0]] + '" onclick="Board.step(\'' + r + '\',-1)">◀</button>') +
      '<button type="button" class="bd-more" aria-label="Edit ' + h(c.t) + '" onclick="Board.edit(\'' + r + '\')">⋯</button>' +
      (c.virt && c.col === 'inbox' ? '<button type="button" class="bd-no" aria-label="Not interested in ' + h(c.t) + '" onclick="Board.move(\'' + r + '\',\'nope\')">✕</button>' : '') +
      (last ? '' : '<button type="button" class="bd-mv" aria-label="Move ' + h(c.t) + ' to ' + NAME[COLS[ci + 1][0]] + '" onclick="Board.step(\'' + r + '\',1)">▶</button>') +
      '</div></li>';
  }

  function render() {
    var box = el('board'); if (!box) return;
    var typed = el('bd-in');
    if (typed) draft = typed.value ? { t: typed.value, dev: el('bd-dev').value } : null;
    if (!unlocked()) { data = editing = null; box.innerHTML = lockedCard(); return; }
    if (!data) {
      box.innerHTML = head() + (err ? '<div class="empty">Couldn\'t load your board: ' + h(err) +
        ' <button type="button" class="sh-btn" onclick="Board.load()">Try again</button></div>'
        : '<div class="empty">' + (busy ? 'Opening your board…' : '') + '</div>');
      if (!busy && !err) load();
      return;
    }
    var everything = all();
    var count = function (d) { return everything.filter(function (c) { return c.col !== 'nope' && (d === 'all' || c.dev === d || (d === 'other' && !c.dev)); }).length; };
    var devs = DEV.filter(function (d) { return count(d[0]); });
    var nope = everything.filter(function (c) { return c.col === 'nope' && shown(c); });
    box.innerHTML = head() +
      '<form class="bd-add" onsubmit="event.preventDefault();Board.add()">' +
      '<input type="text" id="bd-in" class="search-box" placeholder="Paste a link or jot an idea" aria-label="Paste a link or jot an idea" autocomplete="off">' +
      '<select id="bd-dev" class="lib-sort" aria-label="Device"><option value="">Any device</option>' + DEV.map(function (d) {
        return '<option value="' + d[0] + '"' + (F.dev === d[0] ? ' selected' : '') + '>' + d[1] + '</option>'; }).join('') + '</select>' +
      '<button type="submit" id="bd-go" class="sh-btn up">+ Add</button></form>' +
      '<div class="lib-chips" role="group" aria-label="Device">' + [['all', 'Everything']].concat(devs).map(function (d) {
        return '<button type="button" class="lib-chip" aria-pressed="' + (F.dev === d[0]) + '" onclick="Board.dev(\'' + d[0] + '\')">' + h(d[1]) + '<small>' + count(d[0]) + '</small></button>'; }).join('') + '</div>' +
      '<div class="bd-cols">' + COLS.map(function (col, ci) {
        var list = inCol(col[0]), folded = inCol(col[0], true).length - list.length;
        return '<section class="bd-col" data-col="' + col[0] + '" aria-label="' + col[1] + '"><h3>' + col[1] + ' <small>' + list.length + '</small></h3>' +
          '<ol class="bd-list">' + (list.length ? list.map(function (c) { return cardHtml(c, ci); }).join('') : '<li class="bd-empty">Nothing here</li>') + '</ol>' +
          (folded || (F.more && col[0] === 'inbox' && all().some(function (c) { return c.small; }))
            ? '<button type="button" class="sh-btn bd-fold" onclick="Board.toggleMore()">' + (F.more ? 'Hide the maybes' : '+ ' + folded + ' maybe' + (folded === 1 ? '' : 's') + ' from Thor Watch') + '</button>' : '') +
          '</section>';
      }).join('') + '</div>' +
      '<div class="cr bd-nope-t" role="button" tabindex="0" aria-expanded="' + F.nope + '" onclick="Board.toggleNope()" onkeydown="if(event.key===\'Enter\'||event.key===\' \'){event.preventDefault();Board.toggleNope()}">' +
      '<span aria-hidden="true">' + (F.nope ? '▼' : '▶') + '</span> Not interested (' + nope.length + ')</div>' +
      (F.nope ? '<ol class="bd-list bd-nope">' + nope.map(function (c) { return cardHtml(c, 0); }).join('') + '</ol>' : '');
    if (draft) { el('bd-in').value = draft.t; el('bd-dev').value = draft.dev; }
    wireDrag(box);
  }

  function wireDrag(box) {
    box.querySelectorAll('.bd-card').forEach(function (li) {
      li.addEventListener('dragstart', function (e) { e.dataTransfer.setData('text/plain', li.getAttribute('data-ref')); li.classList.add('drag'); });
      li.addEventListener('dragend', function () { li.classList.remove('drag'); });
    });
    box.querySelectorAll('.bd-col').forEach(function (sec) {
      sec.addEventListener('dragover', function (e) { e.preventDefault(); sec.classList.add('over'); });
      sec.addEventListener('dragleave', function () { sec.classList.remove('over'); });
      sec.addEventListener('drop', function (e) { e.preventDefault(); sec.classList.remove('over'); move(e.dataTransfer.getData('text/plain'), sec.getAttribute('data-col')); });
    });
  }

  function put(card, original, autoTitle) {
    return write('/board/save', { card: card }, original, autoTitle).then(function (d) { render(); return d; },
      function (e) { alert('Couldn\'t save: ' + e.message); render(); throw e; });
  }
  function clean(c) {
    var out = {}; ['id', 't', 'url', 'col', 'dev', 'n', 'src', 'key', 'add', 'o'].forEach(function (k) { if (c[k] != null && c[k] !== '') out[k] = c[k]; });
    return out;
  }
  function thorDecide(c, d) {
    var body = { key: c.key, t: c.game || c.t, d: d };
    if (c.url && c.url.indexOf('https://') === 0 && c.url.length <= 500) body.url = c.url;
    return api('/thor/decide', body);
  }

  function move(r, col) {
    var c = byRef(r); if (!c || c.col === col) return;
    var top = inCol(col, true)[0], o = top ? Math.min(top.o || 0, 0) - 1 : 0;
    if (c.virt && c.col === 'inbox' && col === 'nope') {   // pass on an undecided find: just tell the hub
      return thorDecide(c, 'pass').then(function () { GTThor.decideLocal(thor, { mute_key: c.key }, 'pass', today()); render(); },
        function (e) { alert('Couldn\'t save: ' + e.message); render(); });
    }
    var card = clean(c); card.col = col; card.o = o;
    var p = put(card, c);
    // The saved board card already hides the find here, so telling the hub is best effort.
    if (c.virt && c.col === 'inbox') p.then(function () { thorDecide(c, 'tinker').catch(function () {}); }, function () {});
    return p;
  }
  function step(r, dir) {
    var c = byRef(r); if (!c) return;
    var i = COLS.map(function (x) { return x[0]; }).indexOf(c.col);
    if (i < 0) i = 0;   // from Not interested, ◀/▶ bring it back to the Inbox first
    var j = c.col === 'nope' ? 0 : i + dir;
    if (j >= 0 && j < COLS.length) move(r, COLS[j][0]);
  }

  function add() {
    var inp = el('bd-in'), v = (inp.value || '').trim(); if (!v || adding[v]) return;
    var dev = el('bd-dev').value, isLink = /^https?:\/\/\S+$/i.test(v);
    var guess = isLink ? guessTitle(v) : v;
    var card = { t: guess.slice(0, 300), col: 'inbox', src: 'me' };
    if (isLink) card.url = v;
    if (dev) card.dev = dev;
    adding[v] = true;
    el('bd-go').textContent = 'Adding…';   // the redraw after the save puts it back
    put(card).then(function (d) {
      delete adding[v];
      var box = el('bd-in');   // cleared only now it's saved, and only if nothing new was typed meanwhile
      if (box && box.value.trim() === v) {
        box.value = '';
        if (el('bd-dev').value === dev) el('bd-dev').value = F.dev === 'all' ? '' : F.dev;   // a device picked since is for the next one
      }
      if (!isLink) return;
      var mine = d.cards.filter(function (c) { return c.url === v; }).sort(function (a, b) { return (a.o || 0) - (b.o || 0); })[0];
      api('/board/title', { url: v }).then(function (res) {
        var cur = mine && byRef(mine.id);
        if (res.title && cur && cur.url === v && cur.t === guess && res.title !== guess) { var nc = clean(cur); nc.t = res.title; return put(nc, cur, true); }
      }).catch(function () {});
    }, function () { delete adding[v]; });   // put() said why; the text is still in the box
  }

  // The editor, in the page's shared sheet.
  function edit(r) {
    var c = byRef(r); if (!c) return;
    editing = c;
    var opts = COLS.concat([['nope', 'Not interested']]);
    paintSheet(sheetTop(c.src === 'thor' ? '⚡ Thor Watch find' : 'Card') + '<div class="sh-body"><form class="bd-edit" onsubmit="event.preventDefault();Board.saveEdit(\'' + h(r) + '\')">' +
      '<label>Title<input id="be-t" class="search-box" value="' + h(c.t) + '" maxlength="300" required></label>' +
      '<label>Link<input id="be-url" class="search-box" type="url" value="' + h(c.url || '') + '" placeholder="https://…"></label>' +
      '<label>Device<select id="be-dev" class="lib-sort"><option value="">Any device</option>' + DEV.map(function (d) {
        return '<option value="' + d[0] + '"' + (c.dev === d[0] ? ' selected' : '') + '>' + d[1] + '</option>'; }).join('') + '</select></label>' +
      '<label>Column<select id="be-col" class="lib-sort">' + opts.map(function (o) {
        return '<option value="' + o[0] + '"' + (c.col === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></label>' +
      '<label>Notes and setup steps<textarea id="be-n" class="search-box" rows="7" maxlength="6000">' + h(c.n || '') + '</textarea></label>' +
      '<div class="sh-actions"><button type="submit" class="sh-btn up">Save</button>' +
      (c.id ? '<button type="button" class="sh-btn" onclick="Board.remove(\'' + h(c.id) + '\')">Delete</button>' : '') +
      '<button type="button" class="sh-btn" data-autofocus onclick="closeSheet()">Close</button></div></form></div>');
  }
  function saveEdit(r) {
    var c = editing; if (!c || ref(c) !== r) return;
    var card = clean(c);
    card.t = el('be-t').value.trim(); card.url = el('be-url').value.trim(); card.dev = el('be-dev').value; card.n = el('be-n').value;
    var col = el('be-col').value;
    if (col !== c.col) { var top = inCol(col, true)[0]; card.o = top ? Math.min(top.o || 0, 0) - 1 : 0; }
    card.col = col;
    put(clean(card), c).then(function () { closeSheet(); if (c.virt && c.col === 'inbox') thorDecide(c, col === 'nope' ? 'pass' : 'tinker').catch(function () {}); });
  }
  function remove(id) {
    var c = byRef(id); if (!c || !confirm('Delete "' + c.t + '"?')) return;
    write('/board/delete', { id: id }).then(function () { closeSheet(); render(); }, function (e) { alert('Couldn\'t delete: ' + e.message); });
  }

  return {
    render: render, load: load, add: add, move: move, step: step, edit: edit, saveEdit: saveEdit, remove: remove, guessTitle: guessTitle,
    dev: function (d) { F.dev = d; try { localStorage.setItem('gt_board_dev', d); } catch (e) {} render(); },
    toggleNope: function () { F.nope = !F.nope; render(); },
    toggleMore: function () { F.more = !F.more; render(); },
  };
})();
