// Live stats on the second screen: the page's side of the bridge app (bridge/), and the list of
// games that have a live view. Each game is its own file (smrpg.js, yoshi.js) that calls GTLive.register().
//
// A game module: { ref: RetroAchievements id, id: the tracker's id, title, crc: [ROM checksums],
//   ranges(prev) -> [[address, bytes], ...], decode(get, prev) -> state or null, view(state, opts) -> HTML,
//   look: its name in companion-looks.css, optional }
// Addresses are RetroAchievements ones, the same as on the site: for the SNES, work RAM starts at 0
// and the cartridge's own RAM at 0x20000.
//
// The bridge can only read. Nothing here or in a game module may ever need to write: RetroArch drops
// out of hardcore the moment memory is written.
(function (root) {
  const BASE = 'http://127.0.0.1:55380/v1/';
  const games = [];
  const hex = (n) => n.toString(16);

  function bytes(s) {
    if (typeof s !== 'string' || s.length % 2 || /[^0-9a-f]/.test(s)) return null;
    return Uint8Array.from({ length: s.length / 2 }, (_, i) => parseInt(s.slice(i * 2, i * 2 + 2), 16));
  }
  // What a decode() reads with: u8/u16 by address, null for anything the emulator didn't give.
  function reader(ranges, mem) {
    const got = ranges.map(([at, n]) => ({ at, n, b: bytes(mem && mem[hex(at)]) })).filter(x => x.b && x.b.length === x.n);
    const u8 = (a) => { const r = got.find(x => a >= x.at && a < x.at + x.n); return r ? r.b[a - r.at] : null; };
    const u16 = (a) => { const lo = u8(a), hi = u8(a + 1); return lo == null || hi == null ? null : lo | hi << 8; };
    return { u8, u16, bit: (a, n) => { const v = u8(a); return v == null ? null : !!(v >> n & 1); }, list: (a, n) => Array.from({ length: n }, (_, i) => u8(a + i)) };
  }

  async function get(path) {
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 4000);
    try {
      const res = await fetch(BASE + path, { signal: ctl.signal, cache: 'no-store' });
      if (!res.ok) throw new Error(`bridge answered ${res.status}`);
      return await res.json();
    } finally { clearTimeout(t); }
  }
  const status = () => get('status').then(r => r.ra || null);
  const read = (ranges) => get('read?r=' + ranges.map(([a, n]) => `${hex(a)}:${n}`).join(',')).then(r => reader(ranges, r.mem));

  const forRef = (src, ref) => src === 'ra' ? games.find(m => String(m.ref) === String(ref)) || null : null;
  // Newer RetroArch builds leave the checksum out of GET_STATUS, so then the file name has to do, and
  // one that says it's another region or a hack (`not`) is turned away.
  const forStatus = (ra) => {
    if (!ra || !/^(PLAYING|PAUSED)$/.test(ra.state)) return null;
    return games.find(m => ra.crc ? m.crc.includes(ra.crc) : m.file.test(ra.game || '') && !(m.not && m.not.test(ra.game))) || null;
  };
  root.GTLive = { games, register: (m) => { games.push(m); }, bytes, reader, status, read, forRef, forStatus };
})(typeof globalThis !== 'undefined' ? globalThis : this);
