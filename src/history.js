'use strict';
// Game history (data/games.jsonl) + BG rating sessions.
// Games come from Power.log (also back-filled from old log folders); ratings from hsmem (memory, read-only).
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { GameState } = require('./gamestate');

const { DATA } = require('./paths');
const GAMES = path.join(DATA, 'games.jsonl');
const SESSION = path.join(DATA, 'session.json');   // legacy: last known rating
const LAST_RATING = path.join(DATA, 'rating.json');
// Linux: the hsmem binary; Windows: native/hsmem.ps1 (PowerShell compiles native/hsmem.cs)
const HSMEM = process.platform === 'win32' ? path.join(__dirname, '..', 'native', 'hsmem.ps1') : path.join(__dirname, '..', 'hsmem', 'hsmem');
const { OcrRating, inBgLobby } = require('./ocr-rating');
const { lobbyTribes, mainTribe } = require('./tribes');

function dirDate(dir) {
  const m = /Hearthstone_(\d{4})_(\d\d)_(\d\d)_(\d\d)_(\d\d)_(\d\d)/.exec(dir);
  return m ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) : new Date();
}
// "HH:MM:SS.fffffff" from the log + folder start date -> ISO (handles midnight rollover)
function absTime(dir, hms) {
  const base = dirDate(dir);
  if (!hms) return base.toISOString();
  const [h, m, s] = hms.split(':');
  const d = new Date(base);
  d.setHours(+h, +m, Math.floor(+s), 0);
  while (d < base - 60000) d.setDate(d.getDate() + 1);
  return d.toISOString();
}

const isDuosType = (t) => /DUO/.test(t || '');  // GT_BATTLEGROUNDS_DUO, _DUO_VS_AI, _DUO_FRIENDLY

class History {
  constructor() {
    fs.mkdirSync(DATA, { recursive: true });
    this.games = [];
    let text = '';
    try { text = fs.readFileSync(GAMES, 'utf8'); } catch {}
    for (const l of text.split('\n')) {
      if (!l.trim()) continue;
      try { this.games.push(JSON.parse(l)); } catch { console.error('[bg-sim] games.jsonl: skipped a broken line:', l.slice(0, 80)); }
    }
    for (const g of this.games) if (isDuosType(g.mode)) g.duos = true;  // older rows: Duos detected by the game type only now
    // the mode the statistics follow: the game being played, else the lobby last seen (OCR), else the last game
    this.mode = this.games.length && this.games.at(-1).duos ? 'duos' : 'solo';
    // session = since this program was started; its start rating is the first one read
    this.session = { startedAt: new Date().toISOString(), startRating: null, startDuosRating: null };
    // last known rating survives restarts (needed to attribute a rating change to the game that caused it)
    let last = null;
    try { last = JSON.parse(fs.readFileSync(LAST_RATING, 'utf8')); } catch {
      try { const old = JSON.parse(fs.readFileSync(SESSION, 'utf8')); if (old.currentRating) last = { rating: old.currentRating, at: old.lastSeen }; } catch {}
    }
    this.lastKnown = last;  // { rating, at }
    this.rating = null;     // read in this session
    this.ratingError = null;
    this.source = 'ocr';    // 'ocr' (screen of the BG lobby) | 'hsmem' (memory) | 'off' — set by main.js from settings
    this.logDir = null;     // current log folder (LoadingScreen.log tells whether the BG lobby is shown)
    this.ocr = new OcrRating();
    this.ocrPending = null; // OCR value waiting for a second identical read
    this.cards = null;      // card data (set by main.js): the lobby's minion types and the type I built
  }


  add(g) {
    const old = this.games.find((x) => x.start === g.start);
    if (old) {
      // games recorded before types were tracked get them when their log is read again
      if (old.tribes === undefined && g.tribes !== undefined) { old.tribes = g.tribes; old.myTribe = g.myTribe; this.save(); }
      return null;
    }
    this.games.push(g);
    this.games.sort((a, b) => (a.start < b.start ? -1 : 1));
    this.save();
    return g;
  }

  update() { this.save(); }

  // whole file via a temp file + rename: a crash mid-write cannot truncate the history
  save() {
    const tmp = GAMES + '.tmp';
    try {
      fs.writeFileSync(tmp, this.games.map((x) => JSON.stringify(x)).join('\n') + '\n');
      fs.renameSync(tmp, GAMES);
    } catch (e) { console.error('[bg-sim] history not saved (kept in memory, next save retries):', e.message); }
  }

  // Parse every finished game from old log folders (except the one being tailed).
  backfill(logsDir, skipDir) {
    let added = 0;
    let dirs = [];
    try { dirs = fs.readdirSync(logsDir).filter((d) => d.startsWith('Hearthstone_')).sort(); } catch { return 0; }
    for (const d of dirs) {
      const full = path.join(logsDir, d);
      if (full === skipDir) continue;
      const file = path.join(full, 'Power.log');
      let text;
      try { text = fs.readFileSync(file, 'utf8'); } catch { continue; }
      const gs = new GameState();
      gs.on('game-end', (s) => { if (gs.isBattlegrounds && this.addFromSummary(full, s, gs.gameType)) added++; });
      for (const l of text.split('\n')) gs.line(l);
    }
    return added;
  }

  addFromSummary(dir, s, gameType, extra = {}) {
    if (!s || !s.place) return null;
    return this.add({
      start: absTime(path.basename(dir), s.start),
      end: absTime(path.basename(dir), s.end),
      hero: s.hero, place: s.place, turns: s.turn, duos: !!s.duos || isDuosType(gameType), mode: gameType,
      ...(this.cards ? { tribes: s.lobbyTribes || lobbyTribes(s.lobbyMinions, this.cards), myTribe: mainTribe(s.myBoard, this.cards) } : {}),
      ratingBefore: null, ratingAfter: null, ...extra,
    });
  }

  // ---- rating from memory ----
  // Memory read: full discovery once per game process (~30 s), then a fast vtable-only scan (~15 s).
  runHsmem(args) {
    return new Promise((resolve) => {
      const [cmd, cargs] = process.platform === 'win32'
        ? ['powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', HSMEM, ...args]] : [HSMEM, args];
      execFile(cmd, cargs, { timeout: 120000, maxBuffer: 1 << 20, windowsHide: true }, (err, stdout) => {
        let j = null;
        try { j = JSON.parse(stdout); } catch {}
        resolve(j || { error: err ? String(err.message).split('\n')[0] : 'no output' });
      });
    });
  }

  // scan: true → skip the quick slot peek and scan memory (a backstop in case NetCache moved its entry)
  async readRating({ scan = false } = {}) {
    if (this.source === 'off') { this.ratingError = 'disabled'; return null; }
    if (this.source === 'ocr') return this.readRatingOcr();
    // optional: the memory reader is only present when installed (it needs cap_sys_ptrace)
    if (!fs.existsSync(HSMEM)) { this.ratingError = 'no-hsmem'; return null; }
    let j = null;
    const c = this.memCache;
    if (c && c.slots && !scan) {
      // ~1 ms: re-read only the reference slots of the live object (Mono's GC does not move objects)
      j = await this.runHsmem(['--peek', c.slots.join(','), c.klass, c.vtable, c.spec]);
      const vals = new Set((j.objects || []).filter((o) => o.Rating > 0).map((o) => o.Rating));
      if (j.error || j.pid !== c.pid || vals.size !== 1) j = null; // gone / slots disagree → scan
      else j.objects = j.objects.map((o) => ({ ...o, refs: 1 }));
    }
    if (!j && c) {
      j = await this.runHsmem(['--fast', c.klass, c.vtable, c.spec]);
      if (j.error || j.pid !== c.pid || !(j.objects || []).length) j = null;
    }
    if (!j) {
      j = await this.runHsmem([]);
      if (j.error) { this.ratingError = j.error; this.memCache = null; return null; }
    }
    const objs = (j.objects || []).filter((o) => o.Rating > 0);
    if (!objs.length) { this.ratingError = 'object-not-found'; this.memCache = null; return null; }
    // the live instance is the one NetCache still references; stale copies wait for the GC
    const count = {};
    for (const o of objs) count[o.Rating] = (count[o.Rating] || 0) + 1;
    // Several instances can be referenced at once (seen 2026-12-06: the real 4605 and a stray 1068, both refs 1).
    // Tie-breaks: the NetCache slot we followed before (it keeps its slot, only the object changes),
    // then the value closest to the last known rating, then the most common value.
    const prevSlots = (c && c.slots) || [];
    const onSlot = (o) => ((o.slots || []).some((s) => prevSlots.includes(s)) ? 1 : 0);
    const last = this.lastKnown ? this.lastKnown.rating : null;
    const dist = (o) => (last == null ? 0 : Math.abs(o.Rating - last));
    objs.sort((a, b) => (Math.min(b.refs, 1) - Math.min(a.refs, 1)) || (onSlot(b) - onSlot(a)) || (dist(a) - dist(b)) || (count[b.Rating] - count[a.Rating]));
    const o = objs[0];
    if (j.fields) {
      const spec = Object.entries(j.fields).map(([k, v]) => `${k.replace(/^<|>k__BackingField$/g, '')}:${v}`).join(',');
      this.memCache = { pid: j.pid, klass: j.klass, vtable: o.vtable, spec };
    }
    if (!j.peek && this.memCache) { this.memCache.slots = o.slots || null; this.memCache.scannedAt = Date.now(); }
    this.ratingError = null;
    this.attachRatingChange(this.lastKnown ? this.lastKnown.rating : null, o.Rating);
    this.rating = { rating: o.Rating, duosRating: o.DuosRating ?? null, at: new Date().toISOString(), candidates: objs.length };
    this.touchSession(o.Rating);
    return this.rating;
  }

  // OCR of the BG lobby. Only while the lobby is shown; a value counts after two identical reads in a row
  // (guards against a half-drawn screen / animation). Duos lobby → duosRating only.
  async readRatingOcr() {
    if (!inBgLobby(this.logDir)) { if (!this.rating) this.ratingError = 'not-in-lobby'; return this.rating; }
    let r = await this.ocr.read();
    if (!r) { this.ratingError = this.ocr.error; this.saveOcrFailure(); return this.rating; }
    this.setMode(r.duos ? 'duos' : 'solo');  // the lobby on screen decides which statistics are shown
    let key = `${r.duos ? 'd' : 's'}${r.rating}`;
    const known = this.rating && (r.duos ? this.rating.duosRating : this.rating.rating) === r.rating;
    if (!known && this.ocrPending !== key) {
      // a new value: confirm it with a second shot right away instead of waiting for the next periodic read
      this.ocrPending = key;
      await new Promise((res) => setTimeout(res, 1500));
      if (!inBgLobby(this.logDir)) return this.rating;
      r = await this.ocr.read();
      if (!r) { this.ratingError = this.ocr.error; this.saveOcrFailure(); return this.rating; }
      key = `${r.duos ? 'd' : 's'}${r.rating}`;
      if (this.ocrPending !== key) { this.ocrPending = key; if (!this.rating) this.ratingError = 'reading'; return this.rating; }
    }
    this.ocrPending = key;
    this.ratingError = null;
    const now = new Date().toISOString();
    if (r.duos) {
      this.rating = { ...(this.rating || { rating: null }), duosRating: r.rating, at: now };
      if (this.session.startDuosRating == null) this.session.startDuosRating = r.rating;
      return this.rating;
    }
    if (this.rating?.rating !== r.rating) this.attachRatingChange(this.lastKnown ? this.lastKnown.rating : null, r.rating);
    this.rating = { ...(this.rating || {}), rating: r.rating, at: now, source: 'ocr' };
    this.touchSession(r.rating);
    return this.rating;
  }

  saveOcrFailure() {}

  // The server updates the rating some time after the game (often when the BG screen is shown again):
  // any change is attributed to the last game if it ended recently and has no change recorded yet.
  attachRatingChange(prev, now) {
    if (prev == null || now === prev) return;
    // only a ranked solo game moves this rating: skip a friendly/Duos game played after it (older rows have no mode)
    const g = this.games.findLast((x) => !x.duos && (!x.mode || x.mode === 'GT_BATTLEGROUNDS'));
    if (!g || Date.now() - Date.parse(g.end) > 30 * 60 * 1000) return;
    if (g.ratingAfter != null && g.ratingBefore != null && g.ratingAfter !== g.ratingBefore) return; // already has a change
    if (g.ratingBefore == null || g.ratingBefore === g.ratingAfter) g.ratingBefore = g.ratingBefore ?? prev;
    g.ratingAfter = now;
    this.update(g);
  }

  setMode(m) { if (m === 'solo' || m === 'duos') this.mode = m; }

  touchSession(rating) {
    if (this.session.startRating == null) this.session.startRating = rating;
    this.lastKnown = { rating, at: new Date().toISOString() };
    fs.writeFile(LAST_RATING, JSON.stringify(this.lastKnown), () => {});
  }

  view(heroName) {
    const decorate = (g) => ({
      ...g,
      heroName: heroName(g.hero),
      delta: g.ratingBefore != null && g.ratingAfter != null ? g.ratingAfter - g.ratingBefore : null,
    });
    // only the current mode's games: Solo places are 1–8, Duos places 1–4 (the team's)
    const duos = this.mode === 'duos';
    const games = this.games.filter((g) => !!g.duos === duos);
    const sessGames = games.filter((g) => g.end >= this.session.startedAt);
    const sessionRecent = sessGames.slice(-10).reverse().map(decorate);
    const recent = games.slice(-10).reverse().map(decorate);
    const last10 = games.slice(-10);
    const topN = duos ? 2 : 4;
    const avg = (a) => (a.length ? a.reduce((s, g) => s + g.place, 0) / a.length : null);
    const block = (list) => {
      const deltas = list.filter((g) => g.ratingBefore != null && g.ratingAfter != null).map((g) => g.ratingAfter - g.ratingBefore);
      return {
        games: list.length,
        avgPlace: avg(list),
        top4: list.length ? list.filter((g) => g.place <= topN).length / list.length : null,  // Duos: top 2
        wins: list.filter((g) => g.place === 1).length,
        ratingDelta: deltas.length ? deltas.reduce((a, b) => a + b, 0) : null,
        ratingKnown: deltas.length,
      };
    };
    // a Duos lobby read leaves the solo rating unknown in this session: fall back to the last known one
    const current = duos ? this.rating?.duosRating ?? null : this.rating?.rating ?? this.lastKnown?.rating ?? null;
    const startRating = duos ? this.session.startDuosRating : this.session.startRating;
    return {
      mode: this.mode,
      rating: current,
      ratingError: this.ratingError,
      session: { startedAt: this.session.startedAt, startRating, ...block(sessGames),
        ratingDelta: startRating != null && current != null ? current - startRating : null },
      last10: block(last10),
      total: { games: games.length, avgPlace: avg(games) },
      sessionRecent,
      recent,
      breakdown: this.breakdown(heroName),
    };
  }

  // average place per hero, per lobby type and per type I built, in one mode (Solo places 1–8, Duos 1–4: never mixed)
  breakdown(heroName, mode = this.mode) {
    const duos = mode === 'duos', topN = duos ? 2 : 4;
    const solo = this.games.filter((g) => !!g.duos === duos && g.place);
    const group = (keysOf) => {
      const m = new Map();
      for (const g of solo) for (const k of keysOf(g)) {
        if (k == null) continue;
        const r = m.get(k) || { key: k, games: 0, sum: 0, top4: 0, wins: 0 };
        r.games++; r.sum += g.place; if (g.place <= topN) r.top4++; if (g.place === 1) r.wins++;
        m.set(k, r);
      }
      return [...m.values()].map(({ sum, ...r }) => ({ ...r, avgPlace: sum / r.games, top4: r.top4 / r.games }))
        .sort((a, b) => b.games - a.games || a.avgPlace - b.avgPlace);
    };
    const withTribes = solo.filter((g) => Array.isArray(g.tribes) && g.tribes.length);
    return {
      mode,
      games: solo.length,
      withTribes: withTribes.length,
      heroes: group((g) => [heroName(g.hero)]).map((r) => ({ ...r, name: r.key })),  // by name: skins share it
      lobby: group((g) => (Array.isArray(g.tribes) ? g.tribes : [])),
      mine: group((g) => (Array.isArray(g.tribes) && g.tribes.length ? [g.myTribe || 'MIXED'] : [])),
    };
  }
}

module.exports = { History, isDuosType };
