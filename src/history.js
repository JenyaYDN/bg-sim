'use strict';
// Game history (data/games.jsonl) + BG rating sessions.
// Games come from Power.log (also back-filled from old log folders); rating from OCR of the BG lobby (src/ocr-rating.js).
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { GameState } = require('./gamestate');

const { DATA } = require('./paths');
const GAMES = path.join(DATA, 'games.jsonl');
const SESSION = path.join(DATA, 'session.json');   // legacy: last known rating
const LAST_RATING = path.join(DATA, 'rating.json');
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

class History {
  constructor() {
    fs.mkdirSync(DATA, { recursive: true });
    this.games = [];
    try {
      for (const l of fs.readFileSync(GAMES, 'utf8').split('\n')) if (l.trim()) this.games.push(JSON.parse(l));
    } catch {}
    // session = since this program was started; its start rating is the first one read
    this.session = { startedAt: new Date().toISOString(), startRating: null };
    // last known rating survives restarts (needed to attribute a rating change to the game that caused it)
    let last = null;
    try { last = JSON.parse(fs.readFileSync(LAST_RATING, 'utf8')); } catch {
      try { const old = JSON.parse(fs.readFileSync(SESSION, 'utf8')); if (old.currentRating) last = { rating: old.currentRating, at: old.lastSeen }; } catch {}
    }
    this.lastKnown = last;  // { rating, at }
    this.rating = null;     // read in this session
    this.ratingError = null;
    this.source = 'ocr';    // 'ocr' (screen of the BG lobby) | 'off' — set by main.js from settings
    this.logDir = null;     // current log folder (LoadingScreen.log tells whether the BG lobby is shown)
    this.ocr = new OcrRating();
    this.ocrPending = null; // OCR value waiting for a second identical read
    this.cards = null;      // card data (set by main.js): the lobby's minion types and the type I built
  }

  has(start) { return this.games.some((g) => g.start === start); }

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
    fs.writeFileSync(tmp, this.games.map((x) => JSON.stringify(x)).join('\n') + '\n');
    fs.renameSync(tmp, GAMES);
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
      hero: s.hero, place: s.place, turns: s.turn, duos: s.duos, mode: gameType,
      ...(this.cards ? { tribes: lobbyTribes(s.lobbyMinions, this.cards), myTribe: mainTribe(s.myBoard, this.cards) } : {}),
      ratingBefore: null, ratingAfter: null, ...extra,
    });
  }

  async readRating() {
    if (this.source === 'off') { this.ratingError = 'disabled'; return null; }
    return this.readRatingOcr();
  }

  // OCR of the BG lobby. Only while the lobby is shown; a value counts after two identical reads in a row
  // (guards against a half-drawn screen / animation). Duos lobby → duosRating only.
  async readRatingOcr() {
    if (!inBgLobby(this.logDir)) { if (!this.rating) this.ratingError = 'not-in-lobby'; return this.rating; }
    const r = await this.ocr.read();
    if (!r) { this.ratingError = this.ocr.error; return this.rating; }
    const key = `${r.duos ? 'd' : 's'}${r.rating}`;
    if (this.ocrPending !== key) { this.ocrPending = key; if (!this.rating) this.ratingError = 'reading'; return this.rating; }
    this.ratingError = null;
    const now = new Date().toISOString();
    if (r.duos) {
      this.rating = { ...(this.rating || { rating: null }), duosRating: r.rating, at: now };
      return this.rating;
    }
    if (this.rating?.rating !== r.rating) this.attachRatingChange(this.lastKnown ? this.lastKnown.rating : null, r.rating);
    this.rating = { ...(this.rating || {}), rating: r.rating, at: now, source: 'ocr' };
    this.touchSession(r.rating);
    return this.rating;
  }

  // The server updates the rating some time after the game (often when the BG screen is shown again):
  // any change is attributed to the last game if it ended recently and has no change recorded yet.
  attachRatingChange(prev, now) {
    if (prev == null || now === prev) return;
    const g = this.games.at(-1);
    if (g && g.duos) return; // solo rating never changes from a Duos game
    if (!g || Date.now() - Date.parse(g.end) > 30 * 60 * 1000) return;
    if (g.ratingAfter != null && g.ratingBefore != null && g.ratingAfter !== g.ratingBefore) return; // already has a change
    if (g.ratingBefore == null || g.ratingBefore === g.ratingAfter) g.ratingBefore = g.ratingBefore ?? prev;
    g.ratingAfter = now;
    this.update(g);
  }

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
    const sessGames = this.games.filter((g) => g.end >= this.session.startedAt);
    const sessionRecent = sessGames.slice(-10).reverse().map(decorate);
    const recent = this.games.slice(-10).reverse().map(decorate);
    const last10 = this.games.slice(-10);
    const avg = (a) => (a.length ? a.reduce((s, g) => s + g.place, 0) / a.length : null);
    const block = (list) => {
      const deltas = list.filter((g) => g.ratingBefore != null && g.ratingAfter != null).map((g) => g.ratingAfter - g.ratingBefore);
      return {
        games: list.length,
        avgPlace: avg(list),
        top4: list.length ? list.filter((g) => g.place <= 4).length / list.length : null,
        wins: list.filter((g) => g.place === 1).length,
        ratingDelta: deltas.length ? deltas.reduce((a, b) => a + b, 0) : null,
        ratingKnown: deltas.length,
      };
    };
    // a Duos lobby read leaves the solo rating unknown in this session: fall back to the last known one
    const current = this.rating?.rating ?? this.lastKnown?.rating ?? null;
    return {
      rating: current,
      ratingError: this.ratingError,
      session: { startedAt: this.session.startedAt, startRating: this.session.startRating, ...block(sessGames),
        ratingDelta: this.session.startRating != null && current != null ? current - this.session.startRating : null },
      last10: block(last10),
      total: { games: this.games.length, avgPlace: avg(this.games) },
      sessionRecent,
      recent,
      breakdown: this.breakdown(heroName),
    };
  }

  // average place per hero, per lobby type and per type I built (solo games only: Duos places are 1–4)
  breakdown(heroName) {
    const solo = this.games.filter((g) => !g.duos && g.place);
    const group = (keysOf) => {
      const m = new Map();
      for (const g of solo) for (const k of keysOf(g)) {
        if (k == null) continue;
        const r = m.get(k) || { key: k, games: 0, sum: 0, top4: 0, wins: 0 };
        r.games++; r.sum += g.place; if (g.place <= 4) r.top4++; if (g.place === 1) r.wins++;
        m.set(k, r);
      }
      return [...m.values()].map(({ sum, ...r }) => ({ ...r, avgPlace: sum / r.games, top4: r.top4 / r.games }))
        .sort((a, b) => b.games - a.games || a.avgPlace - b.avgPlace);
    };
    const withTribes = solo.filter((g) => Array.isArray(g.tribes) && g.tribes.length);
    return {
      games: solo.length,
      withTribes: withTribes.length,
      heroes: group((g) => [heroName(g.hero)]).map((r) => ({ ...r, name: r.key })),  // by name: skins share it
      lobby: group((g) => (Array.isArray(g.tribes) ? g.tribes : [])),
      mine: group((g) => (Array.isArray(g.tribes) && g.tribes.length ? [g.myTribe || 'MIXED'] : [])),
    };
  }
}

module.exports = { History, absTime };
