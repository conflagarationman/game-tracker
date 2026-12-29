// The Legend of Zelda: Majora's Mask (Nintendo 64, USA) on the second screen: Termina Journal.
// A field journal that works on its own (his ticks and his clock, kept on this device) and fills itself in when the
// bridge app can read the running game (live-games.js). Read only, like every game here. What it knows is in majora-data.js.
//
// Unlike the other games' views this one is a `journal`: it's there with no game running, and it adds two tabs.
// Every fact says where it came from: live from the game, ticked by him, RetroAchievements, or last seen. What nobody has
// said is unknown, never zero.
//
// Addresses: the save block sits at 0x801EF670 in the USA game, laid out as in the zeldaret/mm decompilation (majora-data.js
// says which revision). The N64 is big-endian and this core hands memory over in turned-round 4-byte words, so a byte is at
// its address ^ 3. Checked on 2026-12-29 in RetroArch with Mupen64Plus-Next and the supported ROM: hearts, rupees, items,
// masks, songs' page, remains and heart pieces all matched the game's own menu. The same
// day on the Thor: the core shares its memory there too, and the running clock, place, hearts, rupees, items and masks matched
// the screen. Not checked on screen yet: the turn of a day, the Song of Time, the week marks, the fairy, spider and bank
// counts. The numbers a file is told apart by were found where they should be in a real save the game wrote.
// Never shown, though the memory holds them: codes, lottery numbers and mask orders the game hasn't told him.
(function (root) {
  const D = root.GTMajoraData, S = 0x1EF670, DAY = 1440, END = 3 * DAY, WEEK = 0xEF8, KEY = 'gt_majora';
  const FORMS = ['Fierce Deity', 'Goron Link', 'Zora Link', 'Deku Link', 'Link'];
  const ranges = () => [[S, 0x100], [S + 0xEC0, 4], [S + 0xEDC, 4], [S + WEEK, 100], [S + 0xFEC, 20], [S + 0x3CA8, 4]];

  // Which save this is: the twenty numbers the game rolls once, when a file is made, and keeps for good. They're the answers to
  // puzzles, so only a fingerprint of them leaves this function. Null when they don't look like that.
  function fileOf(b) {
    if (!(b.slice(0, 9).every(x => x < 10) && b.slice(9, 15).every((x, i, a) => x < 4 && x !== a[i - 1]) && b.slice(15).every(x => x > 0 && x < 6))) return null;
    return b.reduce((h, x) => Math.imul(h ^ x, 16777619) >>> 0, 2166136261).toString(36);
  }
  function decode(get) {
    const list = (o, n) => Array.from({ length: n }, (_, i) => u8(o + i)), u8 = (o) => get.u8((S + o) ^ 3), u16 = (o) => u8(o) << 8 | u8(o + 1), u32 = (o) => (u16(o) * 65536 + u16(o + 2));
    for (const [a, n] of ranges()) for (let i = 0; i < n; i++) if (get.u8(a + i) == null) return null;   // half a look says nothing
    if (u32(0x3CA8) !== 0) return null;   // the title, the file list or the credits: not his save
    if (String.fromCharCode(...Array.from({ length: 6 }, (_, i) => u8(0x24 + i))) !== 'ZELDA3') return null;
    const file = fileOf(list(0xFEC, 20)); if (!file) return null;   // a save that can't be told from another stays out of the journal
    const day = u32(0x18), cap = u16(0x34), form = u8(0x20);
    if (day > 4 || form > 4 || cap < 0x30 || cap > 0x140 || cap % 16) return null;
    const items = list(0x70, 48), quest = u32(0xBC), tokens = u32(0xEC0), up = u32(0xB8);
    return {
      day, min: Math.floor(u16(0x0C) * DAY / 65536), slow: (u32(0x14) | 0) < 0, form, scene: u32(0) >>> 9, resets: u16(0x2A), name: list(0x2C, 8).join('.'), file,
      cap: cap / 16, health: u16(0x36) / 16, rupees: u16(0x3A), magic: u8(0x40) ? u8(0x41) ? 2 : 1 : 0, armor: !!u8(0x42), owls: u16(0x46),
      sword: u16(0x6C) & 15, shield: u16(0x6C) >> 4 & 15, quiver: up & 7, bombs: up >>> 3 & 7, wallet: up >>> 12 & 3,
      items: items.slice(0, 24), masks: items.slice(24).map(x => x !== 0xFF), quest: quest & 0x0FFFFFFF, pieces: quest >>> 28,
      dungeon: list(0xC0, 4), fairies: list(0xD4, 4), tokens: [Math.floor(tokens / 65536), tokens % 65536], bank: u16(0xEDE), week: list(WEEK, 100),
    };
  }

  // ─── The clock ────────────────────────────────────────────
  // Everything is minutes since 6:00 on day 1. The game's days turn at 6:00, so 0:30 "on day 1" is that night.
  const since = (day, min) => (day - 1) * DAY + (min - 360 + DAY) % DAY;
  const hm = (t) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
  const span = (w) => { const [d, r] = w.split(' '), [a, b] = r.split('-').map(hm), from = since(+d, a), to = since(+d, b); return [from, to <= from ? to + DAY : to]; };   // past midnight, or past the next dawn
  for (const e of D.EVENTS) { e.spans = e.win.map(span); e.long = e.spans.reduce((n, [a, b]) => n + b - a, 0) >= END - 30; }
  const clock = (min) => `${Math.floor(min / 60) % 12 || 12}:${String(min % 60).padStart(2, '0')} ${min % DAY < 720 ? 'AM' : 'PM'}`;
  const at = (t) => clock((t + 360) % DAY), dayOf = (t) => Math.min(3, Math.floor(t / DAY) + 1);
  const words = (s) => String(s).replace(/\b(\d{1,2}:\d\d)\b/g, (_, t) => clock(hm(t)));   // the data writes 24 hours, the page doesn't
  const left = (n) => n >= 60 ? `${Math.floor(n / 60)}h${n % 60 ? ` ${n % 60}m` : ''}` : `${n}m`;
  const short10 = (n) => n > 10 ? n - n % 10 : n;   // steps of ten: a list that changed every game minute would repaint all the time
  const MOON = [1, 0x27, 0x3C, 0x44, 0x63, 0x64];

  // ─── What he has said ─────────────────────────────────────
  // One journal per save he plays: `full` for everything, `three` for the Three-Day Challenge. got: his for good; cyc: this
  // cycle only. saw: the last look at the running game. ra: the last list RetroAchievements gave.
  const blank = () => ({ got: {}, cyc: {}, fav: {}, n: {}, clock: null, saw: null, hearts3: false });
  const fresh = () => ({ v: 1, on: 'full', runs: { full: blank(), three: blank() }, ra: null });
  let J = fresh(), ui = { book: 'open', region: '', bag: 'masks', more: false, ask: '' }, last = null, savedAt = 0, stray = false, running = null;
  const store = () => { try { return root.localStorage || null; } catch (e) { return null; } };
  function load() {
    J = fresh();
    try { const x = JSON.parse(store().getItem(KEY)); if (x && x.v === 1 && x.runs) for (const k of ['full', 'three']) J.runs[k] = { ...blank(), ...x.runs[k] }; if (x && x.v === 1) { J.on = x.on === 'three' ? 'three' : 'full'; J.ra = x.ra || null; } } catch (e) {}
  }
  let unkept = false;
  const save = () => { savedAt = Date.now(); try { store().setItem(KEY, JSON.stringify(J)); unkept = false; } catch (e) { unkept = true; } };
  const run = () => J.runs[J.on];

  // A look at the running game. A new cycle clears this cycle's ticks; what's his for good stays. Another save doesn't
  // write in this journal until he says so.
  function see(s, now = Date.now()) {
    running = s ? s.file || s.name : null;
    if (!s) { last = null; stray = false; return; }
    const r = run(), was = r.saw && r.saw.s, there = J.runs[J.on === 'three' ? 'full' : 'three'].saw;
    stray = was ? was.name !== s.name || s.resets < was.resets || was.file !== s.file
      : !!there && (there.s.file || there.s.name) === running && r.mine !== running;   // only looking at the other route mustn't tie this save to it
    last = stray ? null : s; if (stray) return;
    const over = was && s.resets > was.resets + (r.saw.told || 0);   // told: new cycles he tapped himself since the last look. Those are cleared already
    if (over) r.cyc = {};
    r.clock = null;   // the game's own time goes over the one he set
    r.saw = { at: now, s };
    if (over || !was || now - savedAt > 20000) save();
  }
  function newCycle() { const r = run(); r.cyc = {}; r.clock = { day: 1, min: 360 }; if (r.saw) r.saw = { ...r.saw, old: true, told: (r.saw.told || 0) + 1 }; save(); }

  // { t: minutes since the first dawn, by: live | you | seen | null, stopped, slow }
  function time() {
    const r = run(), c = r.clock, s = last || (!c && r.saw && !r.saw.old ? r.saw.s : null);
    if (s) return { by: last ? 'live' : 'seen', t: s.day < 1 ? 0 : s.day > 3 ? END : since(s.day, s.min), before: s.day < 1, stopped: MOON.includes(s.scene), slow: s.slow, s };
    return c ? { by: 'you', t: since(c.day, c.min) } : { by: null, t: null };
  }

  // Is it his? { v: true | false | null (nobody has said), by }
  function own(key, read, kept = true) {
    const r = run(), s = last || (r.saw && (kept || !r.saw.old) ? r.saw.s : null), v = s && read ? read(s) : null;
    if (last && v != null) return { v, by: 'live' };
    if (v) return { v, by: 'seen' };
    if ((kept ? r.got : r.cyc)[key]) return { v: true, by: 'you' };
    return v == null ? { v: null, by: null } : { v, by: 'seen' };
  }
  const lately = () => { const w = run().saw; return last || (w && !w.old ? w.s : null); };   // the last look, while it's still this cycle's
  const bit = ([reg, mask]) => (s) => !!(s.week[reg] & mask), yes = (f) => (s) => f(s) || null;   // yes: a mark that only ever proves he has it
  const maskOf = (i) => own('m' + i, s => s.masks[i]), slot = (i) => own('i' + i, s => s.items[i] !== 0xFF), quest = (b) => own('q' + b, s => !!(s.quest & 1 << b));
  const heart = (h) => own('h' + h.i, h.kept ? h.stuck ? yes(bit(h.kept)) : bit(h.kept) : null);
  const reward = (e) => e.mask != null ? maskOf(e.mask) : e.quest != null ? quest(e.quest) : e.kept ? own('e' + e.id, bit(e.kept)) : e.stuck ? own('e' + e.id, yes(bit(e.stuck))) : own('e' + e.id, null);
  const key = (e) => 'e' + e.id + (e.daily ? '-' + dayOf(time().t || 0) : '');   // a game to win on each of the three days has a tick for each
  const did = (e) => { const x = own(key(e), e.flag ? bit(e.flag) : null, false); return x.v || x.by === 'live' ? x : run().cyc[key(e)] ? { v: true, by: 'you' } : x; };

  // What an event takes that the journal can check. Unknown isn't missing.
  const NEEDS = { promise: [maskOf, 14], mayor: [maskOf, 15], toto: [maskOf, 12], rosa: [maskOf, 18], granny: [maskOf, 1], grog: [maskOf, 7], gorman: [quest, 14], iron: [maskOf, 21], dampe: [maskOf, 21], ocean: [slot, 15], shiro: [slot, 14], kamaro: [quest, 13], aliens: [slot, 1], cremia: [slot, 1], deku: [maskOf, 5], honey: [slot, 1], sakon: [maskOf, 20] };
  const EV = Object.fromEntries(D.EVENTS.map(e => [e.id, e])), chainOf = (e) => e.chain === 1;

  // state: did (this cycle) | have (the reward is his) | shut (something else closed it) | gone (too late) | now | later | any (no clock known) | lack (he hasn't what it takes)
  function status(e, t = time()) {
    const d = did(e); if (d.v) return { is: 'did', by: d.by };
    const win = t.t == null ? null : e.spans.find(([, b]) => t.t < b), h = reward(e);
    const until = win && win[1], from = win && win[0];
    const shut = (e.not || []).map(id => EV[id]).find(x => did(x).v); if (shut) return { is: 'shut', why: `Closed this cycle by “${shut.t}”`, had: h.v };
    if (t.t != null && !win) return { is: 'gone', had: h.v };
    // The step before it can't happen any more, so neither can this.
    const miss = (e.after || []).map(id => EV[id]).find(x => !did(x).v && ['gone', 'shut'].includes(status(x, t).is)); if (miss) return { is: 'shut', why: `“${miss.t}” isn’t marked done, and its time is over`, had: h.v };
    if (h.v && !e.chain) return { is: 'have', by: h.by };
    const n = NEEDS[e.id]; if (n && n[0](n[1]).v === false) return { is: 'lack', from, until };
    return !win ? { is: 'any' } : t.t >= from ? { is: 'now', from, until } : { is: 'later', from, until };
  }
  const wait = (e) => (e.after || []).map(id => EV[id]).filter(x => !did(x).v);
  // Next up: what can still be done, soonest deadline first. What's open all three days only fills up the end.
  function upcoming(t = time()) {
    return D.EVENTS.map(e => ({ e, s: status(e, t) })).filter(x => ['now', 'later', 'any'].includes(x.s.is) && !wait(x.e).length && !(chainOf(x.e) && maskOf(15).v && maskOf(6).v && maskOf(0).v && !run().fav[x.e.id]))
      .sort((a, b) => a.e.long - b.e.long || (a.s.until ?? a.e.spans[0][1]) - (b.s.until ?? b.e.spans[0][1]) || a.e.spans[0][0] - b.e.spans[0][0]);
  }

  // ─── Achievements ─────────────────────────────────────────
  // Two of them share a name, so what they ask is part of who they are.
  const norm = (s) => String(s || '').toLowerCase().replace(/[‘’]/g, "'").replace(/[^a-z0-9']+/g, ' ').trim();
  const same = (a, b) => norm(a.n) === norm(b.n) && (norm(a.n) !== 'a curse released' || !a.d || !b.d || /heart container/i.test(a.d) === /heart container/i.test(b.d));
  function sheet(list, now = Date.now(), soft = false) {
    const known = list && list.n && list.n[1] > 0 && (list.left.length || list.n[0] >= list.n[1]);
    if (known && list.from === 'sync' && !(J.ra && J.ra.at >= Date.parse(list.at + 'T17:00:00Z'))) return { by: 'seen', at: Date.parse(list.at + 'T17:00:00Z'), soft, n: list.n, daily: true, left: list.left };
    if (known && soft) return { by: list.from === 'live' ? 'live' : 'seen', at: now, n: list.n, soft, left: list.left };   // softcore isn't kept: the journal is about hardcore
    if (known && list && list.from === 'live') {
      const x = { n: list.n, left: list.left.map(a => ({ n: a.n, d: a.d || '' })) };
      const old = J.ra; J.ra = { at: now, ...x }; if (!old || JSON.stringify(old.left) !== JSON.stringify(x.left) || now - old.at > 600000) save();
      return { by: Date.now() - now > 300000 ? 'seen' : 'live', ...J.ra };   // now: when the site answered, not when this was drawn
    }
    return J.ra ? { by: 'seen', ...J.ra } : { by: null, left: null, n: null };
  }
  // Left, earned, or null: off the list only means earned while the site's set is the one in this file. A renamed one is off it too.
  const sure = (r) => !!r.left && !extras(r).length && r.n[1] === D.ACHIEVEMENTS.length;
  const isLeft = (a, r) => !r.left ? null : r.left.some(x => same(x, a)) || (sure(r) && !(r.daily && norm(a.n) === 'a curse released') ? false : null);   // the daily list is matched by name, and two share that one
  // Newer ones on the site that this file has never heard of still count.
  const extras = (r) => (r.left || []).filter(x => !D.ACHIEVEMENTS.some(a => same(a, x)));
  function goals(s, left) {
    const ones = (n) => { let c = 0; for (; n; n &= n - 1) c++; return c; }, songs = D.SONGS.filter(([b]) => s.quest & 1 << b).length;
    const all = [{ a: 'Full Power', at: s.cap, of: 20 }, { a: 'Stray Fairy Savior', at: s.fairies.reduce((a, b) => a + Math.min(15, b), 0), of: 60 }, { a: 'Master of Soaring', at: ones(s.owls & 0x3FF), of: 10 }, { a: 'Melodious Adventurer', at: songs, of: D.SONGS.length }, { a: 'Thrifty Adventurer', at: s.bank, of: 5000 }];
    return all.filter(g => !left || left.some(a => a.n === g.a));
  }

  // The four that one save can lose for good. Nothing can be lost before the opening's own Song of Time. What the save shows:
  // the Notebook (quest bit 18) and the keg (slot 12) are only ever got for the first time once; Songs of Time never count
  // down; three hearts prove no Container was taken, but more may be Pieces.
  const ACH = (n, p) => D.ACHIEVEMENTS.find(a => a.n === n && a.p === p);
  const MISS = { bombers: ACH('Secret Society of Justice', 5), keg: ACH('Boom Goes The... Spring', 5), curse: ACH('A Curse Released', 50), three: ACH('The Three-Day Challenge', 100) };
  const book = (s) => !!(s.quest & 1 << 18), keg = (s) => s.items[12] === 12, spring = (s) => !!(s.week[33] & 0x80);   // spring: set by the warp out of Goht's lair (decomp z_door_warp1.c, WEEKEVENTREG_CLEARED_SNOWHEAD_TEMPLE), which z_play.c picks the spring scenes by. Cleared with the cycle. Not yet seen in the running game
  // For the page's card: { a, id, is, t, level: now|soon, before, how, maybe }. id: Got it counts for one save, and for one boss's lair.
  // daily: the list went by name, so earning one Curse Released took both off it. Then only a finished set means it's his.
  function warn(s, left, daily = false) {
    if (!s || !s.resets) return [];
    const wants = (a) => !left || left.some(x => same(x, a)) || daily && a === MISS.curse && left.length > 0, here = D.REGIONS[s.scene] || '', den = D.DUNGEONS.find(d => here.startsWith(d.k) || here.startsWith(d.boss)), lair = !!den && here.startsWith(den.boss), out = [];
    const put = (k, now, before, how, maybe = false, at = '') => { const a = MISS[k]; if (wants(a)) out.push({ a: a.n, id: [k, s.file || s.name, at].join('@'), is: (x) => same(x, a), t: a.n, level: now ? 'now' : 'soon', before, how, maybe }); };
    const one = s.resets === 1 && wants(MISS.three);
    if (!book(s)) here === 'Observatory' ? put('bombers', true, 'Before you walk out to East Clock Town', `The Bombers hand you the Notebook on the way out, and you only get it once. By the game’s code, a Song of Time in here makes them forget you went in; nobody here has tried it.${one ? ' It would end the Three-Day Challenge.' : ''}`)
      : put('bombers', false, 'Before you use the Bombers’ Hideout', 'First win hide and seek in North Clock Town as human Link. Walking out of the Hideout hands you the Notebook without it.');
    if (!keg(s) && s.masks[11]) { const both = one ? ' One save gets this or The Three-Day Challenge, not both.' : '';
      spring(s) ? put('keg', false, 'It’s spring: get your first Powder Keg', 'Take the keg test in Goron Village before this cycle ends.' + both, true, 'spring')
        : put('keg', here === 'Goron Village', 'Before your first Powder Keg', 'Leave the keg test until it’s spring: beat Goht, then take it in that same cycle. The keg stays yours through every Song of Time, so there’s only one first time.' + both, true); }
    if (den) put('curse', lair, lair ? `When ${den.boss} is down` : `Before you beat ${den.boss}`, 'Leave the Heart Container on the floor. Taking one is enough to lose this.', s.cap > 3, lair ? den.boss : '');
    if (s.resets === 1) put('three', s.day >= 3, 'Before your next Song of Time', 'This needs the whole game beaten in this one three-day stretch. Playing for everything else? Let it go here and give it a save of its own.');
    return out.sort((a, b) => (a.level === 'soon') - (b.level === 'soon'));
  }
  // The same four on the Now tab, all the time: [name, points, open | done | gone | maybe, why]
  function missable(s) {
    const w = run().saw, n = s.resets + (!last && w && w.old ? w.told || 0 : 0), r = { left: J.ra && J.ra.left, n: J.ra && J.ra.n }, paid = 'If RetroAchievements didn’t count it, it’s gone for this save.', likely = 'If RetroAchievements didn’t count it, it’s probably gone for this save. The site doesn’t say why it can be missed.';
    const say = { bombers: book(s) ? ['maybe', `The Notebook is yours. ${paid}`] : ['open', 'Win hide and seek as human Link before you use the Bombers’ Hideout.'],
      keg: keg(s) ? ['maybe', `The Powder Keg is yours. ${likely}`] : ['open', 'Get your first Powder Keg in spring, after Goht.'],
      curse: s.cap > 3 ? ['maybe', `You have ${s.cap} hearts. One Heart Container ends it; whether 4 Pieces do isn’t proven.`] : ['open', 'Leave every boss’s Heart Container.'],
      three: n > 1 ? ['gone', `${n} Songs of Time on this save, and it allows one.`] : ['open', n ? 'The next Song of Time ends it.' : 'The Song of Time that ends the opening is the only one it allows.'] };
    return Object.entries(MISS).map(([k, a]) => [a.n, a.p, ...(isLeft(a, r) === false ? ['done', 'Earned.'] : say[k])]);
  }

  // ─── The page ─────────────────────────────────────────────
  let esc = (x) => String(x == null ? '' : x).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const say = (x) => esc(words(x));
  const btn = (act, label, more = '', cls = '') => `<button type="button" class="${cls || 'ib'}" data-live="j" data-act="${act}" ${more}>${label}</button>`;
  const chips = (act, on, list) => `<div class="mj-chips">${list.map(([k, t]) => btn(act, esc(t), `data-k="${esc(k)}" aria-pressed="${on === k}"`, 'mj-chip')).join('')}</div>`;
  let plainly = false;   // a game he marked just for fun: no achievement talk
  const star = (n) => plainly ? '' : `<p class="mj-ach">★ ${esc(n)}</p>`;
  const BY = { live: 'Live', you: 'You', seen: 'Last seen', ra: 'RA' };
  const tag = (by) => by ? `<i class="mj-by ${by}">${BY[by]}</i>` : '<i class="mj-by">Not known</i>';
  const when = (ms) => new Date(ms).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const tick = (kind, key, x, name) => btn('tick', x.v ? '✓' : '', `data-kind="${kind}" data-k="${esc(key)}" aria-pressed="${!!x.v}" aria-label="${esc(name)}" ${x.by === 'live' || x.v && x.by !== 'you' ? 'disabled' : ''}`, 'mj-tick');

  // ─── The game's own pictures ──────────────────────────────
  // From his private pack (localStorage gt_look_art, added once per device): `ic`, 16 by 9 pictures of 32 pixels. The first 98 are the
  // game's items in its own order; then hearts, keys, fairies, sun and moon, and from 112 the notebook's portraits. Without a pack
  // ic() is there but not shown, and the page reads the same.
  const MASK = [0x3E, 0x38, 0x47, 0x45, 0x40, 0x32, 0x3A, 0x46, 0x39, 0x42, 0x48, 0x33, 0x3C, 0x3D, 0x37, 0x3F, 0x36, 0x34, 0x43, 0x41, 0x3B, 0x44, 0x49, 0x35];
  const WHO = { key: 112, promise: 112, midnight: 112, letter: 0x2F, kafei: 113, pendant: 112, mail: 114, sakon: 113, couple: 0x3F, hat: 122, chateau: 119, blast: 115, night: 114, romani: 116, aliens: 116, cremia: 117, mayor: 118, aroma: 119, toto: 120, count: 122, rosa: 123, hand: 0x29, granny: 125, kamaro: 126, grog: 127, gorman: 128, shiro: 129, guru: 130, bombers: 131, fairy: 0x40, deku: 0x32, honey: 6, iron: 0x44, dampe: 0x1E, ocean: 103, stay: 0 };
  const GIFT = { key: 0x2D, midnight: 0x2F, kafei: 0x30, romani: 111, aliens: 0x18, chateau: 0x25, mayor: 99, count: 99, rosa: 99, hand: 99, granny: 99, deku: 99, honey: 99, iron: 99, dampe: 0x12, ocean: 0x5B, bombers: 0x61 };
  const KIND_IC = { Story: 0, Items: 1, Masks: 0x32, Hearts: 99, Fairies: 105, Notebook: 0x61, Minigames: 7, Bosses: 0x5D, 'Special runs': 0x35 }, FORM_IC = [0x35, 0x33, 0x34, 0x32, 0x4D];
  const PIN = { 'Clock Town': [104, 62], Ikana: [170, 48], 'Romani Ranch': [112, 102], 'Termina Field': [160, 72], 'Milk Road': [84, 82], 'Great Bay': [30, 66] };   // on the game's map of 216 by 128 (38 to 114 of it is shown): the game's own markers, moved apart until each can be tapped
  let dressed = false;
  const ic = (n, cls = '') => n == null ? '' : `<i class="mj-i ${cls}" style="--c:${n % 16};--r:${n >> 4}" aria-hidden="true"></i>`;
  function wear(art, done) { const on = !!(art && art.ic); if (on !== dressed) { dressed = on; if (done) done(); } }
  const tile = (key, n, name, x, act = 'tick', on = false) => `<button type="button" class="mj-tile${x.v ? ' got' : x.v == null ? ' dark' : ''}${on ? ' on' : ''}" data-live="j" data-act="${act}" data-kind="got" data-k="${key}" aria-pressed="${act !== 'tick' ? on : x.v == null ? 'mixed' : !!x.v}" aria-label="${esc(name)}${x.v == null ? ', not known' : (x.v ? ', yours' : ', not yet') + ({ live: ', live', seen: ', last seen', you: ', ticked by you' }[x.by] || '')}" ${act === 'tick' && (x.by === 'live' || x.v && x.by !== 'you') ? 'disabled' : ''}>${ic(n)}${act === 'tick' || !dressed ? `<span>${esc(name)}</span>` : ''}${x.v ? `<b${x.by === 'you' ? ' class="you"' : ''}>✓</b>` : x.v == null ? '<b class="q">?</b>' : ''}</button>`;
  const tiles = (list, cls = '') => `<div class="mj-tiles ${cls}">${list.join('')}</div>`;

  function hero(t) {
    const s = t.s, place = s && D.REGIONS[s.scene], late = t.t != null && END - t.t <= 720;
    return `<div class="mj-hero${late ? ' late' : ''}"><i class="mj-logo" aria-hidden="true"></i><div><h2>${esc(place || 'Termina Journal')}</h2>${s ? `<p>${ic(FORM_IC[s.form])}${esc(FORMS[s.form])}</p><p>${ic(98)}${Math.ceil(s.health * 4) / 4} of ${s.cap} hearts <span>${s.rupees} rupees</span></p>` : '<p>Three days. One notebook.</p>'}</div><i class="mj-face" aria-hidden="true"></i></div>`;
  }
  function map(n) {   // the game's own map, to pick a region on
    return `<div class="mj-map">${REG.map(x => `<button type="button" data-live="j" data-act="region" data-k="${esc(ui.region === x ? '' : x)}" aria-pressed="${ui.region === x}" style="left:${(PIN[x][0] / 2.16).toFixed(1)}%;top:${((PIN[x][1] - 38) / .76).toFixed(1)}%">${esc(x)} <b>${n(x)}</b></button>`).join('')}</div>`;
  }

  function strip(t = time(), top = '') {
    const r = run(), s = t.s, tmin = t.t, bar = tmin == null ? '' : `<div class="mj-days" role="img" aria-label="${Math.round(tmin / END * 100)}% of the three days gone"><i style="left:${(tmin / END * 100).toFixed(1)}%"></i></div>`;
    const togo = tmin == null ? 0 : END - tmin, real = Math.round(togo / 60 * 45.5 / 60 * (t.slow ? 3 : 1));
    const head = tmin == null ? '<b>What time is it?</b><span>Set the day and hour below.</span>'
      : t.stopped ? '<b>On the moon</b><span>The clock has stopped.</span>'
      : t.before ? '<b>Before the first dawn</b><span>72h until the moon falls</span>'
      : `<b>Day ${dayOf(tmin)} · ${at(tmin)}</b><span class="${togo <= 720 ? 'late' : ''}">Moon falls in ${left(togo)}${t.by === 'live' ? ` · about ${real} real min` : ''}</span>`;
    const where = s && [D.REGIONS[s.scene], FORMS[s.form]].filter(Boolean).join(' · ');
    const set = last ? '' : `<details class="mj-set"${tmin == null ? ' open' : ''}><summary>Set the time</summary><div class="mj-row">${[1, 2, 3].map(d => btn('day', 'Day ' + d, `data-k="${d}" aria-pressed="${tmin != null && dayOf(tmin) === d}"`)).join('')}</div>
      <div class="mj-row">${[[-180, '−3h'], [-30, '−30m'], [30, '+30m'], [180, '+3h']].map(([n, l]) => btn('hour', l, `data-k="${n}"`)).join('')}</div></details>`;
    const song = last ? '' : ui.ask === 'song' ? `<div class="mj-ask"><p>Start a new cycle? This cycle’s ticks and fairies clear. Masks, hearts, songs and the like stay.</p>${btn('song', 'Yes, new cycle', 'data-k="yes"', 'ib go')}${btn('song', 'No', 'data-k="no"')}</div>` : btn('song', 'I played the Song of Time', '', 'ib mj-song');
    const other = stray ? `<div class="mj-ask"><p>The running game is another save than this journal’s. Your ticks are left alone.</p>${btn('adopt', 'Use this journal for it')}${btn('preset', J.on === 'three' ? 'Open the Completionist journal' : 'Open the Three-Day journal', `data-k="${J.on === 'three' ? 'full' : 'three'}"`)}</div>` : '';
    return `<div class="mj-clock"><p>${head}</p>${tag(t.by)}${bar}</div>${top}<div class="mj-strip">${unkept ? '<p class="mj-bad">This device isn’t keeping the journal: its storage is full or turned off. Ticks are lost when the page closes.</p>' : ''}${where && !top ? `<p class="mj-where">${esc(where)}</p>` : ''}${t.by === 'seen' && r.saw ? `<p class="mj-where">Last seen ${esc(when(r.saw.at))}. The clock isn’t moving here.</p>` : ''}${other}<div class="mj-tools">${set}${song}</div></div>`;
  }

  const KIND = { did: 'Done this cycle', have: 'Reward is yours', shut: 'Closed this cycle', gone: 'Gone this cycle', now: 'Open now', later: 'Later', any: '', lack: 'Missing something' };
  const RETRY = 'It comes round again next cycle.';
  const hours = (e) => e.spans.map(([a, b]) => `Day ${dayOf(a)} ${at(a)} to ${at(b)}`);
  function event(e, s = status(e)) {
    const w = wait(e), fav = !!run().fav[e.id], short = s.is === 'now' ? `until ${at(s.until)}${s.until - time().t <= 120 ? `, ${left(short10(s.until - time().t))} left` : ''}` : s.is === 'later' || s.is === 'lack' && s.from != null && s.from > time().t ? `Day ${dayOf(s.from)}, ${at(s.from)} to ${at(s.until)}` : s.is === 'any' || s.is === 'lack' ? hours(e)[0] : '';
    const off = s.is === 'gone' || s.is === 'shut', rk = e.mask != null ? 'm' + e.mask : e.quest != null ? 'q' + e.quest : 'e' + e.id, rv = reward(e);
    const got = e.chain && e.mask == null ? '' : btn('tick', rv.v ? '✓ Reward is yours' : 'I have the reward for good', `data-kind="got" data-k="${rk}" aria-pressed="${!!rv.v}" ${rv.by === 'live' || rv.v && rv.by !== 'you' ? 'disabled' : ''}`, 'ib');
    return `<article class="mj-ev ${s.is}"><div class="mj-top">${ic(WHO[e.id], 'who')}<div><h3>${esc(e.t)}</h3><p class="mj-when"><b>${e.daily && s.is === 'did' ? 'Done today' : KIND[s.is]}</b> ${esc(short)}</p></div>${btn('fav', fav ? '★' : '☆', `data-k="${e.id}" aria-pressed="${fav}" aria-label="Pin ${esc(e.t)}"`, 'mj-star')}${e.daily && time().t == null ? '' : tick('cyc', key(e), did(e), `${e.t}: done ${e.daily ? 'today' : 'this cycle'}`)}</div>
      <p class="mj-at">${esc(e.who)}, ${esc(e.at)}${e.gives ? ` → ${ic(e.mask != null ? MASK[e.mask] : GIFT[e.id], 'gift')}<b>${esc(e.gives)}</b>` : ''}</p>${off ? `<p class="mj-off">${s.why ? esc(s.why) + '. ' : ''}${s.had && !e.chain ? 'You already have what it gives.' : RETRY}</p>` : ''}${w.length && !off && s.is !== 'did' ? `<p class="mj-need">First: ${w.map(x => esc(x.t)).join(', ')}</p>` : ''}
      <details class="mj-more ev-${e.id}"><summary>${say(e.hint)}</summary>${e.need ? `<p><b>Bring:</b> ${say(e.need)}</p>` : ''}<p>${say(e.how)}</p><p class="mj-hours">${hours(e).join('<br>')}</p>${(e.a || []).map(star).join('')}${got}</details></article>`;
  }

  function nowTab() {
    const t = time(), r = run(), up = upcoming(t), pins = D.EVENTS.filter(e => r.fav[e.id]), rest = up.filter(x => !r.fav[x.e.id]), n = ui.more ? rest.length : 3;
    const lost = D.EVENTS.filter(e => !e.chain && status(e, t).is === 'gone' && !status(e, t).had);
    const here = t.s && D.REGIONS[t.s.scene] || '', temple = here && D.DUNGEONS.find(d => here.startsWith(d.k) || here.startsWith(d.boss));
    return strip(t, hero(t)) + (J.on === 'three' && !plainly ? threeNext(t) : '') + (temple ? dungeon(temple, true) : '')
      + (pins.length ? `<h2 class="mj-h">Pinned</h2>${pins.map(e => event(e, status(e, t))).join('')}` : '')
      + `<h2 class="mj-h">${t.t == null ? 'On the clock' : 'Next up'}</h2>${rest.slice(0, n).map(x => event(x.e, x.s)).join('') || '<p class="empty">Nothing on the clock is left for this cycle. Explore, or start a new one.</p>'}`
      + (rest.length > 3 ? btn('more', ui.more ? 'Show fewer' : `${rest.length - 3} more`, '', 'ib lv-wide') : '')
      + (lost.length ? `<p class="mj-off mj-lost">${lost.length} gone this cycle, back in the next one. They’re in the Notebook.</p>` : '') + risks();
  }
  const RISK = { open: 'Still open', done: '✓ Earned', gone: 'Gone', maybe: 'Check' };
  function risks() {
    const s = last || (run().saw || {}).s; if (plainly || !s || stray) return '';   // another save is running: its warnings are up, and this journal's standing would argue with them
    return `<h2 class="mj-h">Missable on this save</h2>${s.resets || !last && run().saw.told ? '' : '<p class="mj-off">Nothing can be lost during the opening.</p>'}<ul class="mj-risk">${missable(s).map(([n, p, is, why]) => `<li class="${is}"><b>${esc(n)} <em>${p}</em></b><i>${RISK[is]}</i><span>${esc(why)}</span></li>`).join('')}</ul><p class="mj-off">Everything else comes round again.</p>`;
  }

  function chain() {
    const t = time(), steps = D.EVENTS.filter(e => e.chain === 1), ends = D.EVENTS.filter(e => e.chain === 2);
    const line = (e) => { const s = status(e, t); return `<li class="${s.is}"><b>${esc(e.t)}</b><span>${hours(e).join(', or ')}</span>${s.is === 'shut' ? `<em>${esc(s.why)}</em>` : s.is === 'gone' ? '<em>Too late this cycle</em>' : ''}</li>`; };
    return `<div class="mj-chain"><h2>Anju and Kafei</h2><p>One cycle, in this order. Miss a step and the rest waits for the next cycle.</p><ol>${steps.map(line).join('')}</ol>
      <h3>One letter, two endings</h3><p>The Priority Mail goes to one of them each cycle:</p><ul>${ends.map(line).join('')}</ul>
      <h3>Doesn’t fit in the same cycle</h3><p>Saving the old lady’s bag on night 1 (Blast Mask, then All-Night Mask) keeps Sakon from his hideout, so no Couple’s Mask in that cycle.</p></div>`;
  }
  const REG = [...new Set(D.EVENTS.map(e => e.region))];
  function bookTab() {
    const t = time(), all = D.EVENTS.map(e => ({ e, s: status(e, t) })), f = ui.book;
    const pick = { open: x => ['now', 'later', 'any', 'lack'].includes(x.s.is), kafei: x => x.e.chain, gone: x => ['gone', 'shut'].includes(x.s.is), done: x => ['did', 'have'].includes(x.s.is), all: () => true }[f];
    const rows = all.filter(x => pick(x) && (!ui.region || x.e.region === ui.region)).map(x => ({ ...x, k: x.s.from != null ? Math.max(x.s.from, t.t || 0) : x.e.spans[0][0] })).sort((a, b) => a.k - b.k || a.e.spans[0][1] - b.e.spans[0][1]);
    let day = 0;
    return strip(t) + chips('book', f, [['open', 'Still open'], ['kafei', 'Anju and Kafei'], ['gone', 'Gone'], ['done', 'Done'], ['all', 'All']]) + (f === 'kafei' ? chain() : (dressed ? map(x => all.filter(y => pick(y) && y.e.region === x).length) : '') + `<div class="mj-reg">${chips('region', ui.region, [['', 'Everywhere'], ...REG.map(x => [x, x])])}</div>`)
      + (rows.map(x => { const d = dayOf(x.k), h = d !== day ? `<h2 class="mj-h d${d}">Day ${d}</h2>` : ''; day = d; return h + event(x.e, x.s); }).join('') || '<p class="empty">Nothing here.</p>');
  }

  const line = (kind, key, x, name, sub, more = '', act = '', n = null) => `<div class="mj-item${x.v ? ' got' : ''}">${tick(kind, key, x, name)}${ic(n)}<div><h3>${esc(name)} ${x.v || x.by === 'live' ? tag(x.by) : ''}</h3><p>${say(sub)}</p>${more}</div>${act}</div>`;
  const tally = (list, of) => { const got = list.filter(x => x.v).length, dark = list.filter(x => x.v == null).length; return !dark ? `${got} of ${of}` : dark === list.length ? `not known yet, ${of} in all` : `${got} of ${of} confirmed, ${dark} not known`; };
  function count(key, name, of, live, kept = false) {
    const r = run(), s = lately(), mine = kept ? r.n[key] : r.cyc['n' + key], v = last ? live(last) : mine ?? (s ? live(s) : null), by = last ? 'live' : mine != null ? 'you' : s ? 'seen' : null;
    const from = `data-from="${v || 0}"`;
    return `<div class="mj-count"><span>${esc(name)}</span><b>${v == null ? '?' : v}<small> of ${of}</small></b>${tag(by)}${last ? '' : btn('num', '−', `data-k="${key}" ${from} data-of="${of}" data-by="-1" aria-label="One fewer"`) + btn('num', '+', `data-k="${key}" ${from} data-of="${of}" data-by="1" aria-label="One more"`)}</div>`;
  }
  const BAG = [['masks', 'Masks'], ['hearts', 'Hearts'], ['fairies', 'Fairies'], ['items', 'Items'], ['temples', 'Temples']];
  function bagTab() {
    const t = time(), r = run(), s = last || (r.saw && r.saw.s); let html = '';
    if (ui.bag === 'masks') {
      const x = D.MASKS.map(m => maskOf(m.i));
      const rows = D.MASKS.map((m, i) => ({ m, x: x[i] })), open = (y) => !y.x.v && y.m.ev && status(EV[y.m.ev], t).is === 'now';
      const one = rows.find(y => 'm' + y.m.i === ui.pick) || rows.find(open) || rows.find(y => !y.x.v) || rows[0];
      html = `<p class="mj-sum"><b>Masks</b> ${tally(x, 24)}</p>` + (dressed ? tiles(rows.map(y => tile('m' + y.m.i, MASK[y.m.i], y.m.t, y.x, 'pick', y === one)), 'masks') : '') + (dressed ? [one] : rows.sort((a, b) => !!a.x.v - !!b.x.v)).map(({ m, x }) => {
        const e = m.ev && EV[m.ev], st = e && !x.v && status(e, t), h = st && (st.is === 'now' ? `Open now, until ${at(st.until)}` : st.is === 'later' ? `Day ${dayOf(st.from)}, ${at(st.from)}` : st.is === 'gone' || st.is === 'shut' ? 'Not this cycle. ' + RETRY : '');
        return line('got', 'm' + m.i, x, m.t, `${m.at}. ${m.how}`, `${h ? `<p class="mj-when">${esc(h)}</p>` : ''}${star(m.a)}`, '', MASK[m.i]); }).join('');
    }
    if (ui.bag === 'hearts') {
      const x = D.HEARTS.map(heart), three = r.hearts3, groups = [...new Set(D.HEARTS.map(h => h.at))];
      html = `<p class="mj-sum"><b>Pieces of Heart</b> ${tally(x, 52)}</p>${s ? `<p class="mj-where">${s.cap} hearts, ${s.pieces} of 4 pieces toward the next ${tag(last ? 'live' : 'seen')}</p>` : ''}
        ${three ? '<p class="mj-bad">Three-heart run: leave the four Heart Containers, and never take a 4th Piece. Three pieces don’t add a heart.</p>' : ''}
        <h2 class="mj-h">Heart Containers</h2>${D.DUNGEONS.map((d, i) => line('got', 'c' + i, own('c' + i, null), `${d.boss}’s Heart Container`, three ? 'Walk past it. Warp out by the light.' : `${d.k}, after the boss`, '', '', 98)).join('')}
        ${groups.map(g => `<h2 class="mj-h">${esc(g)}</h2>` + D.HEARTS.filter(h => h.at === g).map(h => line('got', 'h' + h.i, x[h.i], h.t, h.how + '.', h.need ? `<p class="mj-need">${say(h.need)}</p>` : '', '', 99)).join('')).join('')}
        <p class="lv-note">The game only marks ${D.HEARTS.filter(h => h.kept).length} of the 52 in a way this page can read. Tick the others yourself.</p>`;
    }
    if (ui.bag === 'fairies') {
      const paid = [s => !!(s.week[23] & 2), s => s.magic === 2, s => s.armor, s => s.items[16] !== 0xFF];
      html = `<p class="mj-off">Temple fairies go home at the Song of Time. The fountain’s gift is yours for good.</p><div class="mj-counts">${D.DUNGEONS.map((d, i) => { const g = own('g' + i, paid[i]); return fairies(d, i) + line('got', 'g' + i, g, d.gift, `${d.k} fountain, all 15 at once`, '', '', [0x4D, 110, 98, 0x10][i]); }).join('')}</div>
        <h2 class="mj-h">Clock Town</h2>${event(EV.fairy)}<h2 class="mj-h">Spider houses</h2><p class="mj-off">Each house counts to 30 by itself, and both go back to zero at the Song of Time.</p>${count('sw', 'Swamp', 30, s => s.tokens[0])}${count('oc', 'Ocean', 30, s => s.tokens[1])}`;
    }
    if (ui.bag === 'items') {
      const big = (key, name, vals, f, art) => { const x = s ? f(s) : r.n[key]; return `<div class="mj-count">${ic(x ? art[x - 1] ?? art[0] : art[0], x ? '' : 'dim')}<span>${name}</span><b>${x == null ? '?' : esc(vals[x] ?? '?')}</b>${tag(last ? 'live' : s ? 'seen' : x != null ? 'you' : null)}${s ? '' : btn('num', '−', `data-k="${key}" data-of="${vals.length - 1}" data-by="-1" data-kept="1" aria-label="Lower"`) + btn('num', '+', `data-k="${key}" data-of="${vals.length - 1}" data-by="1" data-kept="1" aria-label="Higher"`)}</div>`; };
      html = `<h2 class="mj-h">Gear</h2>${big('sword', 'Sword', ['None', 'Kokiri', 'Razor', 'Gilded'], s => s.sword, [0x4D, 0x4E, 0x4F])}${big('shield', 'Shield', ['None', 'Hero’s', 'Mirror'], s => s.shield, [0x51, 0x52])}${big('quiver', 'Quiver', ['None', '30', '40', '50'], s => s.quiver, [0x53, 0x54, 0x55])}${big('bombs', 'Bomb bag', ['None', '20', '30', '40'], s => s.bombs, [0x56, 0x57, 0x58])}${big('wallet', 'Wallet', ['99', '200', '500'], s => s.wallet, [0x5A, 0x5B])}${big('magic', 'Magic', ['None', 'Normal', 'Double'], s => s.magic, [110, 110])}${count('bot', 'Bottles', 6, s => s.items.slice(18).filter(x => x !== 0xFF).length, true)}
        ${s ? `<p class="mj-where">${s.rupees} rupees on you, ${s.bank} in the bank ${tag(last ? 'live' : 'seen')}</p>` : ''}${s && s.sword === 2 ? '<p class="mj-bad">The Razor Sword turns back into the Kokiri Sword at the Song of Time. Have it gilded first.</p>' : ''}
        <h2 class="mj-h">Items</h2>${tiles(D.ITEMS.map(([i, n]) => tile('i' + i, i, n, slot(i))))}<h2 class="mj-h">Songs</h2>${tiles(D.SONGS.map(([b, n]) => tile('q' + b, 111, n, quest(b))))}
        <h2 class="mj-h">Remains</h2>${tiles([...D.DUNGEONS.map((d, i) => tile('q' + i, 0x5D + i, `${d.boss}’s Remains`, quest(i))), tile('q18', 0x61, 'Bombers’ Notebook', quest(18))])}<h2 class="mj-h">Owl statues</h2>${tiles(D.OWLS.map((n, i) => tile('o' + i, null, n, own('o' + i, s => !!(s.owls & 1 << i)))))}`;
    }
    if (ui.bag === 'temples') html = D.DUNGEONS.map(d => dungeon(d)).join('');
    return strip(t) + chips('bag', ui.bag, BAG) + html;
  }
  function fairies(d, i) {
    const r = run(), mine = d.fairies.filter((_, k) => r.cyc[`f${i}-${k}`]).length, s = lately(), v = last ? last.fairies[i] : mine || (s ? s.fairies[i] : null), by = last ? 'live' : mine ? 'you' : s ? 'seen' : null;
    return `<h2 class="mj-h">${ic(104 + i)}${esc(d.k)}: ${v == null ? '? ' : v} of 15 ${tag(by)}</h2><details class="mj-more fairy-${i}"><summary>Where the 15 are</summary>${d.fairies.map(([room, how], k) => line('cyc', `f${i}-${k}`, { v: !!r.cyc[`f${i}-${k}`], by: 'you' }, room, how)).join('')}${last ? '<p class="lv-note">The game gives the number, not which ones. Tick them off as you go.</p>' : ''}</details>`;
  }
  // tag('you') shows in line() for a tick of his own; the live count is the game's.
  function dungeon(d, here) {
    const i = D.DUNGEONS.indexOf(d), s = lately(), f = s ? s.dungeon[i] : null, b = (n, t) => f == null ? '' : `<span class="${f & n ? 'on' : ''}">${t}</span>`, r = run(), step = r.cyc['d' + i] || 0, beaten = own('q' + i, x => !!(x.quest & 1 << i));
    return `<article class="mj-ev mj-temple"><div class="mj-top">${ic(0x5D + i, 'who')}<div><h3>${esc(d.k)}</h3><p class="mj-when">${here ? '<b>You are here</b> ' : ''}${beaten.v ? `${esc(d.boss)}’s Remains are yours ${tag(beaten.by)}` : `Boss: ${esc(d.boss)}`}</p></div></div>
      <p class="mj-at"><b>${step >= d.seq.length ? 'All steps ticked' : `Next: ${esc(d.seq[step])}`}</b></p><div class="mj-row">${step ? btn('step', 'Back', `data-k="${i}" data-by="-1"`) : ''}${step < d.seq.length ? btn('step', 'Done, next', `data-k="${i}" data-by="1"`, 'ib go') : ''}</div>
      ${f == null ? '' : `<p class="mj-bits">${b(4, 'Map')}${b(2, 'Compass')}${b(1, 'Boss key')}<span class="on">${s.fairies[i]} of 15 fairies</span></p>`}
      <details class="mj-more walk-${i}"><summary>The whole way through</summary><p><b>To open it:</b> ${esc(d.open)}</p><p><b>Forms:</b> ${esc(d.forms)}. <b>Inside:</b> ${esc(d.item)}</p><ol>${d.seq.map(x => `<li>${esc(x)}</li>`).join('')}</ol></details>
      <details class="mj-more boss-${i}"><summary>${esc(d.boss)}${plainly ? '' : ', and the flawless win'}</summary><p>${esc(d.win)}</p>${plainly ? '' : `<p>${esc(d.achHow)}</p>`}${d.ach.map(star).join('')}</details>${here ? fairies(d, i) : ''}</article>`;
  }

  // ─── The run he's on ──────────────────────────────────────
  const threeAt = (w) => w === '0' ? -1 : since(+w[0], hm(w.slice(2)));
  function threeNext(t) {
    const s = last || (run().saw || {}).s, n = s ? s.resets : null, spent = n != null && n > 1;
    const ahead = D.THREE.findIndex(([w]) => threeAt(w) >= t.t), i = n === 0 || t.before ? 0 : t.t == null ? 1 : ahead < 0 ? D.THREE.length - 1 : Math.max(1, ahead), [w, name, how] = D.THREE[i];
    return `<div class="mj-three${spent ? ' bad' : ''}"><p class="mj-when"><b>Three-Day Challenge</b> ${n == null ? 'Songs of Time: not known' : `${n} of 1 Song of Time used`} ${n == null ? '' : tag(last ? 'live' : 'seen')}</p>${spent ? '<p>The challenge allows one, so by its own words this file is past it, and it takes a new one. RetroAchievements has the last word.</p>' : `<h3>${w === '0' ? '' : `By day ${w[0]}, ${say(w.slice(2))}: `}${esc(name)}</h3><p>${say(how)}</p>`}</div>`;
  }
  const page = (n) => `<a href="https://retroachievements.org/game/10679" target="_blank" rel="noopener">${n} ↗</a>`;
  function card(c, r) {
    const a = D.ACHIEVEMENTS.find(x => x.n === c.n && x.p === c.p) || c, open = isLeft(a, r), steps = c.steps === 'three' ? `<ol class="mj-steps">${D.THREE.map(([w, n, h]) => `<li><b>${w === '0' ? '' : `Day ${w[0]}, by ${say(w.slice(2))}: `}${esc(n)}.</b> ${say(h)}</li>`).join('')}</ol>` : c.steps ? `<ul>${c.steps.map(x => `<li>${say(x)}</li>`).join('')}</ul>` : '';
    return `<details class="mj-card${open === false ? ' got' : ''} c-${norm(c.n).replace(/[^a-z0-9]+/g, '-')}-${c.p}"><summary>${open === false ? '✓ ' : ''}${esc(c.n)} <em>${c.p}</em></summary><p class="mj-d">${esc(a.d || '')}</p>${c.miss ? `<p class="mj-bad"><b>Gone for this save by:</b> ${say(c.miss)}</p>` : ''}<p>${say(c.by)}</p>${steps}${c.unsure ? `<p class="mj-off"><b>Not proven:</b> ${say(c.unsure)}</p>` : ''}<p>${page('RetroAchievements')}</p></details>`;
  }
  function plan(list, opts = {}) {
    if (opts.esc) esc = opts.esc;
    const r = sheet(list, opts.now, !!opts.soft), kinds = [...new Set(D.ACHIEVEMENTS.map(a => a.k))], more = extras(r), three = J.on === 'three';
    const from = r.by === 'live' ? `Base set, ${r.n[0]} of ${r.n[1]} earned${r.soft ? '' : ' in hardcore'}. ${tag('live')}` : r.by === 'seen' ? `Base set, ${r.n[0]} of ${r.n[1]} earned when last checked, ${esc(when(r.at))}.` : `Base set, ${D.ACHIEVEMENTS.length} achievements as of ${D.AT}. Which ones are yours isn’t known until this page is unlocked and online once.`;
    const pts = sure(r) ? D.ACHIEVEMENTS.filter(a => isLeft(a, r)).reduce((n, a) => n + a.p, 0) : null;
    const rows = kinds.map(k => { const all = D.ACHIEVEMENTS.filter(a => a.k === k), open = r.left ? all.filter(a => isLeft(a, r)) : all, n = open.length;
      return `<details class="mj-card k-${k.replace(/\W+/g, '-')}"><summary>${ic(KIND_IC[k])}${esc(k)} <em>${r.left ? n ? `${n} left` : sure(r) ? 'All done' : 'None on the list' : `${n} in all`}</em></summary>${open.map(a => { const c = D.CARDS.find(x => x.n === a.n && x.p === a.p), e = D.EVENTS.filter(x => (x.a || []).includes(a.n.replace(/'/g, '’')) || (x.a || []).includes(a.n)); return `<div class="mj-a"><p><b>${esc(a.n)}</b> <em>${a.p}</em>${c && c.miss ? ' <span class="mj-m">Can be missed</span>' : ''}</p><p>${esc(a.d)}</p>${e.map(x => `<p class="mj-when">${esc(x.t)}: ${hours(x).join(', or ')}</p>`).join('')}</div>`; }).join('') || `<p>${sure(r) ? 'All yours.' : 'None of these are on the site’s list of what’s left. The set has changed since this guide, so check there.'}</p>`}</details>`; }).join('');
    const kept = run();
    return `<div class="mj-plan"><p class="mj-sum">${from}${pts == null ? '' : ` <b>${pts} points left.</b>`} Bonus sets aren’t counted.</p>
      ${chips('preset', J.on, [['full', 'Completionist'], ['three', 'Three-Day Challenge']])}<p class="mj-off">${three ? 'One Song of Time for the whole save, the opening’s. Play this on its own file: its journal is kept apart.' : 'Everything, over as many cycles as you like. Do the missable ones early.'}</p>
      ${chips('hearts3', kept.hearts3 ? '1' : '0', [['0', 'Any hearts'], ['1', 'Three hearts']])}${kept.hearts3 ? `<p class="mj-bad">Leave every Heart Container and never take a 4th Piece. Full Power can’t come from this save meanwhile.${three ? ' Both runs on one save is a choice, not a must: nothing says they have to be done together.' : ''}</p>` : ''}
      ${rows}${more.length ? `<details class="mj-card k-new"><summary>New on the site <em>${more.length}</em></summary>${more.map(a => `<div class="mj-a"><p><b>${esc(a.n)}</b></p><p>${esc(a.d)}</p></div>`).join('')}</details>` : ''}
      <h2 class="mj-h">Challenges and odd ones</h2>${[...D.CARDS].sort((a, b) => !!b.miss - !!a.miss || b.p - a.p).map(c => card(c, r)).join('')}</div>`;
  }

  function view(s, o = {}) { if (o.esc) esc = o.esc; plainly = !!o.casual; see(s, o.now); const t = o.tab || 'live'; return `<div class="mj">${t === 'book' ? bookTab() : t === 'bag' ? bagTab() : nowTab()}</div>`; }

  // A tap: true when the page should be drawn from the top.
  function act(d) {
    const r = run(), k = d.k;
    if (d.act === 'tick') { const m = d.kind === 'cyc' ? r.cyc : r.got; if (m[k]) delete m[k]; else m[k] = 1; }
    if (d.act === 'fav') { if (r.fav[k]) delete r.fav[k]; else r.fav[k] = 1; }
    if (d.act === 'day' || d.act === 'hour') {
      const t = time().t ?? 0, to = d.act === 'day' ? (Number(k) - 1) * DAY + t % DAY : t + Number(k), n = Math.max(0, Math.min(END - 1, to));
      r.clock = { day: Math.floor(n / DAY) + 1, min: (n + 360) % DAY };
    }
    if (d.act === 'song') { if (k === 'yes') { newCycle(); ui.ask = ''; } else ui.ask = k === 'no' ? '' : 'song'; }
    if (d.act === 'adopt') { r.saw = null; r.mine = running; stray = false; }
    if (d.act === 'preset') { J.on = k === 'three' ? 'three' : 'full'; last = null; }
    if (d.act === 'hearts3') r.hearts3 = k === '1';
    if (d.act === 'num') { const m = d.kept || d.k === 'bot' ? r.n : r.cyc, key = d.kept || d.k === 'bot' ? k : 'n' + k; m[key] = Math.max(0, Math.min(Number(d.of), (m[key] ?? Number(d.from || 0)) + Number(d.by))); }
    if (d.act === 'step') r.cyc['d' + k] = Math.max(0, Math.min(D.DUNGEONS[k].seq.length, (r.cyc['d' + k] || 0) + Number(d.by)));
    if (d.act === 'pick') ui.pick = k;
    if (d.act === 'more') ui.more = !ui.more;
    if (['book', 'region', 'bag'].includes(d.act)) ui[d.act] = k;
    save();
    return ['book', 'region', 'bag', 'preset'].includes(d.act);
  }

  load();
  root.GTMajora = { S, ranges, decode, since, span, status, upcoming, time, own, did, event: (id) => EV[id], see, act, view, plan, sheet, goals, warn, missable, same, words, newCycle, load, wear, state: () => J, ui };
  root.GTLive.register({
    ref: 10679, id: 313, title: 'Zelda: Majora’s Mask', crc: ['b428d8a7'], file: /majora/i, not: /redux|master|masked quest|random|collector|\((e|j|europe|japan)[^)]*\)|3d\b|recomp/i,
    ranges, decode, view, goals, warn, look: 'majora', pack: /^(ic|map|mask|logo)$/, whole: () => ({ ic: [512, 288], map: [216, 128], mask: [128, 112], logo: [144, 64] }), wear, core: 'Mupen64Plus-Next', shows: 'day, clock, masks and items', begin: 'Load your save and the journal goes live.',
    journal: { tabs: { live: 'Now', book: 'Notebook', bag: 'Collections', todo: 'RA' }, act, plan },
  });
})(typeof globalThis !== 'undefined' ? globalThis : this);
