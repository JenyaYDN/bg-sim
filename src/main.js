'use strict';
// bg-sim daemon: tails Hearthstone's Power.log (Wine), simulates each Battlegrounds combat,
// serves the live prediction on http://127.0.0.1:PORT/state for the overlay.
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { StringDecoder } = require('string_decoder');
const { GameState } = require('./gamestate');
const { loadCards } = require('./cards');
const { History, isDuosType } = require('./history');
const boards = require('./boards');
const { DATA } = require('./paths');
const { VERSION_TEXT } = require('./version');
const updater = require('./updater');
const native = require('./native/engine');
const { lobbyTribes, LOBBY_SIZE } = require('./tribes');
const { MemRaces, raceIds } = require('./memraces');
const share = require('./share');
const { Pointer, leaderboardSlot } = require('./pointer');


const { execFile } = require('child_process');
const { findHsDir, ensureLogConfigWindows } = require('./hsdir');
const IS_WIN = process.platform === 'win32';
let SETTINGS_HS_DIR = null;
try { SETTINGS_HS_DIR = JSON.parse(fs.readFileSync(path.join(DATA, 'settings.json'), 'utf8')).hsDir || null; } catch {}

const CFG = {
  hsDir: process.env.HS_DIR || SETTINGS_HS_DIR || findHsDir() || path.join(os.homedir(), 'Games/battlenet/drive_c/Program Files (x86)/Hearthstone'),
  port: +process.env.PORT || 8787,
  threads: +process.env.THREADS || 6,
  timeMs: +process.env.SIM_MS || 8000,
  total: +process.env.SIMS || 200_000,
  nativeMs: +process.env.NATIVE_MS || 3000, // time budget for the C++ engine (it usually finishes 10M much sooner)
  useNative: process.env.NATIVE !== '0',
};
const HISTORY = path.join(DATA, 'history.jsonl');
const SETTINGS_FILE = path.join(DATA, 'settings.json');
// user settings (edited in the control window); env vars only give the defaults
const settings = {
  showPrediction: true,   // overlay panel with the combat prediction
  showStats: true,        // overlay panel with rating / history
  showBuffs: true,        // overlay strip with player-wide buffs (Tavern spells, Blood Gems, free refreshes, ...)
  showTribes: true,       // overlay strip with the lobby's minion types
  showHeroPick: true,     // average place above each hero in the hero pick
  showPeek: true,         // pointer on an opponent's hero in the game's leaderboard: the board I last fought (Linux: native/linux/xcursor)
  shareStats: false,      // send anonymous game + combat records to the community statistics (opt-in, src/share.js)
  shareAsked: false,      // the first-start question about sharing was answered (overlay/ConsentWindow.qml)
  language: 'auto',       // UI language: 'auto' (system locale) | 'uk' | 'en'
  predStyle: 'bar',       // prediction: 'bar' (one row above the opponent) | 'panel' (the full panel)
  statsView: 'auto',      // rating panel shows: 'session' | 'last10' | 'auto' (alternate)
  panelsOnlyWhenHsActive: true, // hide the panels while another program is in front
  useNative: CFG.useNative, // C++ engine when it supports every card of the combat
  threads: CFG.threads,
  maxSims: CFG.total,     // simulations per combat (both engines)
  ratingSource: 'ocr',    // 'ocr' (screen of the BG lobby) | 'hsmem' (memory reader, opt-in) | 'off'
};
try { Object.assign(settings, JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8'))); } catch {}
// rating sources available on this platform: hsmem: Linux binary built by hand / Windows native/win/hsmem.ps1 (opt-in); OCR: native/win/wincap.ps1 on Windows
const RATING_SOURCES = ['ocr', 'hsmem', 'off'];
if (!RATING_SOURCES.includes(settings.ratingSource)) settings.ratingSource = RATING_SOURCES[0];
// temp file + rename: two quick saves (slider drag) cannot interleave into broken JSON
const saveSettings = () => {
  try { fs.writeFileSync(SETTINGS_FILE + '.tmp', JSON.stringify(settings, null, 1)); fs.renameSync(SETTINGS_FILE + '.tmp', SETTINGS_FILE); }
  catch (e) { console.error('[bg-sim] settings not saved:', e.message); }
};
const startedAt = new Date().toISOString();
let lastLogData = 0; // when new Power.log data was last read

// Windows: tasklist is slow (~0.1–0.3 s), so it runs in the background every 3 s and /status reads the cached value
let winPid = null;
function pollWinPid() {
  execFile('tasklist', ['/FI', 'IMAGENAME eq Hearthstone.exe', '/FO', 'CSV', '/NH'], { windowsHide: true, timeout: 10000 }, (err, out) => {
    const m = !err && /^"Hearthstone\.exe","(\d+)"/im.exec(out || '');
    winPid = m ? +m[1] : null;
  });
}
if (IS_WIN) { pollWinPid(); setInterval(pollWinPid, 3000).unref(); }

// is Hearthstone.exe running (Wine on Linux, native on Windows)?
// Linux: the last pid found is checked first, so the full /proc scan runs only while the game is not running
let lastHsPid = null;
const isHsProc = (pid) => {
  try {
    const first = fs.readFileSync(`/proc/${pid}/cmdline`, 'utf8').split('\0')[0];
    return first.split(/[\\/]/).pop().toLowerCase() === 'hearthstone.exe';
  } catch { return false; }
};
function hearthstonePid() {
  if (IS_WIN) return winPid;
  if (lastHsPid && isHsProc(lastHsPid)) return lastHsPid;
  lastHsPid = null;
  try {
    for (const d of fs.readdirSync('/proc')) if (/^\d+$/.test(d) && isHsProc(d)) return (lastHsPid = +d);
  } catch {}
  return null;
}

const state = {
  status: 'starting',
  inGame: false,
  combat: null, // { meta, boards, sim, actual }
  last: null, // previous combat (with actual outcome)
  recent: [], // this game's finished combats (the overlay's "This game" strip)
  hsActive: true, // Hearthstone is the active window (Windows: wincap fg; Linux: xprop); true when unknown
  updated: Date.now(),
};
const touch = () => { state.updated = Date.now(); };

function latestLogDir() {
  const logs = path.join(CFG.hsDir, 'Logs');
  let best = null; // folder names carry the start time: the greatest name is the newest
  try {
    for (const d of fs.readdirSync(logs)) if (d.startsWith('Hearthstone_') && (!best || d > best)) best = d;
  } catch {}
  return best && path.join(logs, best);
}

function briefBoard(b) {
  return {
    hero: b.player.cardId,
    hp: b.player.hpLeft,
    tier: b.player.tavernTier,
    minions: b.board.map((m) => ({
      id: m.cardId, atk: m.attack, hp: m.health,
      kw: [m.taunt && 'T', m.divineShield && 'D', m.reborn && 'R', m.venomous && 'V', m.poisonous && 'P', m.windfury && 'W', m.stealth && 'S'].filter(Boolean).join(''),
    })),
  };
}

async function main() {
  if (IS_WIN) {
    try {
      if (ensureLogConfigWindows()) console.log('[bg-sim] log.config updated (Power/LoadingScreen logging) — restart Hearthstone if it is running');
    } catch (e) { console.error('[bg-sim] log.config:', e.message); }
  }
  console.log(`[bg-sim] BG Sim ${VERSION_TEXT}; loading cards…`);
  const cards = await loadCards(); // refresh cache before workers read it
  const heroName = (id) => (id && cards.getCard(id)?.name) || id || '?';
  console.log(`[bg-sim] Hearthstone: ${CFG.hsDir}`);
  const gs = new GameState();
  let live = false; // false while replaying the existing part of the log
  let dir = null; // log folder being tailed

  // ---- history + rating ----
  const history = new History();
  history.source = settings.ratingSource;
  history.cards = cards;
  const added = history.backfill(path.join(CFG.hsDir, 'Logs'), latestLogDir());
  console.log(`[bg-sim] history: ${history.games.length} games (${added} new from old logs)`);
  // Windows: our icon on the overlay's windows (taskbar / Alt+Tab) instead of Qt's, via the wincap helper (WM_SETICON).
  // Overlay = BGSIM_OVERLAY_PID (launcher), or every qml.exe (dev run.ps1). Repeated: new windows get it too.
  if (IS_WIN && history.ocr.win) {
    const icon = path.join(__dirname, '..', 'overlay', 'bgsim.ico');
    const overlayPids = () => new Promise((resolve) => {
      if (+process.env.BGSIM_OVERLAY_PID) return resolve([+process.env.BGSIM_OVERLAY_PID]);
      execFile('tasklist', ['/FI', 'IMAGENAME eq qml.exe', '/FO', 'CSV', '/NH'], { windowsHide: true, timeout: 10000 },
        (err, out) => resolve(err ? [] : [...(out || '').matchAll(/^"qml\.exe","(\d+)"/gim)].map((m) => +m[1])));
    });
    const setIcons = async () => { for (const pid of await overlayPids()) await history.ocr.win.request({ cmd: 'icon', pid, icon }); };
    if (fs.existsSync(icon)) { setTimeout(setIcons, 1500); setInterval(setIcons, 5000); }

    // which window is active: the overlay hides the panels unless it is Hearthstone or BG Sim itself (qml.exe)
    let fgBusy = false;
    setInterval(async () => {
      if (fgBusy) return;
      fgBusy = true;
      try {
        const r = await history.ocr.win.request({ cmd: 'fg' });
        if (r.ok) {
          const active = /^(hearthstone|qml)$/i.test(r.name || '');
          if (active !== state.hsActive) { state.hsActive = active; touch(); }
        }
      } finally { fgBusy = false; }
    }, 400);
  }
  // Linux: active window from X11 / XWayland (`xprop -root -spy _NET_ACTIVE_WINDOW`). Hearthstone runs under Wine =
  // X11 window with WM_CLASS hearthstone.exe. On KDE Wayland a native Wayland window in front shows up as a
  // non-Hearthstone id, which is what we need. BG Sim's own windows count as active in main.qml
  // (Qt.application.state). No xprop / no X display → hsActive stays true (panels always shown).
  if (!IS_WIN && process.env.DISPLAY) {
    const { spawn } = require('child_process');
    const isHs = new Map(); // window id → WM_CLASS is Hearthstone
    const checkId = (id) => new Promise((resolve) => {
      if (!id || /^0x0$/i.test(id)) return resolve(false);
      if (isHs.has(id)) return resolve(isHs.get(id));
      execFile('xprop', ['-id', id, 'WM_CLASS'], { timeout: 3000 }, (err, out) => {
        if (err) return resolve(false); // window already gone: don't cache
        const v = /hearthstone/i.test(out || '');
        if (isHs.size > 500) isHs.clear();
        isHs.set(id, v);
        resolve(v);
      });
    });
    let seq = 0;
    let p; // the running xprop; one exit handler for all restarts
    process.on('exit', () => { try { p?.kill(); } catch {} });
    const startSpy = () => {
      try { p = spawn('xprop', ['-root', '-spy', '_NET_ACTIVE_WINDOW'], { stdio: ['ignore', 'pipe', 'ignore'] }); } catch { return; }
      let buf = '';
      p.stdout.on('data', (d) => {
        buf += d;
        let i;
        while ((i = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, i); buf = buf.slice(i + 1);
          const m = /#\s*(0x[0-9a-f]+)/i.exec(line);
          const my = ++seq;
          checkId(m && m[1]).then((active) => {
            if (my === seq && active !== state.hsActive) { state.hsActive = active; touch(); }
          });
        }
      });
      p.on('error', () => {}); // no xprop: keep hsActive = true
      p.on('exit', (code) => {
        if (code === null || code === 0) setTimeout(startSpy, 5000); // killed / X restarted: retry
        else if (!state.hsActive) { state.hsActive = true; touch(); }
      });
    };
    startSpy();
  }
  let ratingBusy = false;
  let lastRatingMsg = '';
  const readRating = async (why, opts) => {
    if (ratingBusy) return history.rating;
    ratingBusy = true;
    try {
      const r = await history.readRating(opts);
      const msg = history.ratingError ? 'n/a — ' + history.ratingError + (r ? ` (kept ${r.rating ?? '—'})` : '') : r ? (r.rating ?? '—') + (r.duosRating ? ` (duos ${r.duosRating})` : '') + (r.candidates > 1 ? ` [${r.candidates} candidates]` : '') : 'n/a — ' + history.ratingError;
      if (msg !== lastRatingMsg || why !== 'periodic') console.log(`[bg-sim] ${new Date().toTimeString().slice(0, 8)} rating (${why}, ${history.source}): ${msg}`);
      lastRatingMsg = msg;
      touch();
      return r;
    } finally { ratingBusy = false; }
  };
  let ratingBefore = null;

  let gameNo = 0; // n-th game in the current log file (same numbering as tools/collect-boards.js)
  let gameCombats = []; // this game's recorded combats, for the community statistics
  const seenBoards = new Map(); // opponent PLAYER_ID -> their board at our last combat (leaderboard hover)
  gs.on('game-start', (type) => {
    gameNo++;
    if (type) history.setMode(isDuosType(type) ? 'duos' : 'solo');
    gameCombats = [];
    seenBoards.clear();
    state.inGame = true; state.combat = null; state.last = null; state.recent = []; touch();
    if (live) {
      ratingBefore = null;
      readRating('game start').then((r) => { ratingBefore = r && type === 'GT_BATTLEGROUNDS' ? r.rating : null; }).catch(() => {});
    }
  });
  let pendingShare = null; // a finished game waiting for its last combat's result; bye() sends it to the queue now
  gs.on('game-end', (summary) => {
    state.inGame = false; touch();
    const g = history.addFromSummary(dir, summary, gs.gameType, live ? { ratingBefore } : {});
    if (!g || !live) return;
    console.log(`[bg-sim] game over: ${heroName(g.hero)} place ${g.place}`);
    if (settings.shareStats) {
      // the last combat's simulation may still be running: send once it is recorded (or without it)
      const list = gameCombats;
      pendingShare?.();
      const send = pendingShare = () => {
        if (pendingShare === send) pendingShare = null;
        try { share.enqueue(share.buildRecord(g, list)); } catch (e) { console.error('[bg-sim] share:', e.message); }
      };
      setTimeout(() => { if (pendingShare === send) { send(); share.flush(shareLog); } }, 20000);
    }
    if (g.ratingBefore == null && history.rating && gs.gameType === 'GT_BATTLEGROUNDS') { g.ratingBefore = history.rating.rating; history.update(g); }
    // the server updates the rating some time after the game: re-read until it changes, for up to 10 min.
    // Memory reader with known slots: a cheap peek every 3 s plus a full scan each minute as a backstop;
    // otherwise (OCR / first scan) every 20 s.
    const t0 = Date.now();
    let lastScan = Date.now();
    const poll = async () => {
      if (state.inGame) return; // next game started; periodic/game-start reads take over
      const cheap = history.source === 'hsmem' && history.memCache?.slots;
      const scan = cheap && Date.now() - lastScan > 60000;
      if (scan) lastScan = Date.now();
      const r = await readRating('after game', { scan }).catch(() => null);
      if (r && g.ratingBefore != null && r.rating !== g.ratingBefore) return; // History.attachRatingChange recorded it
      if (Date.now() - t0 < 10 * 60 * 1000) setTimeout(poll, cheap && !IS_WIN ? 3000 : 20000); // Windows compiles native/win/hsmem.cs per call: no 3 s peeks
    };
    setTimeout(poll, 3000);
  });
  // memory reader: every 90 s; OCR: every 6 s while the BG lobby is shown (two equal reads confirm a value)
  let lastPeriodic = 0;
  setInterval(() => {
    if (state.inGame || history.source === 'off') return;
    if (!hearthstonePid()) return; // nothing to read (OCR: no window; memory: no process)
    const peek = history.source === 'hsmem' && history.memCache?.slots;
    const every = history.source === 'ocr' ? 6000 : peek ? 10000 : 90000;
    if (Date.now() - lastPeriodic < every) return;
    lastPeriodic = Date.now();
    // memory peeks are ~free; a full scan every 10 min still catches a moved NetCache entry
    readRating('periodic', { scan: peek && Date.now() - (history.memCache.scannedAt || 0) > 10 * 60 * 1000 }).catch(() => {});
  }, 2000);
  setTimeout(() => readRating('startup').catch(() => {}), 3000);

  let backlog = null; // combat seen during catch-up whose animation may still be playing
  gs.on('combat', (battleInfo, meta) => {
    if (meta.oppPlayerId) seenBoards.set(meta.oppPlayerId, { index: meta.index, turn: meta.turn, hero: meta.oppHero, ...briefBoard(battleInfo.opponentBoard) });
    if (!live) { backlog = { battleInfo, meta, result: null }; return; }
    if (meta.duo) {  // Duos: the other boards may follow in the same burst of log lines — wait for them briefly
      duoPending = { battleInfo, meta, result: null };
      clearTimeout(duoTimer); duoTimer = setTimeout(flushDuo, 250);
      return;
    }
    startCombat(battleInfo, meta);
  });
  // Duos: a team's second board entered the combat — the exact board replaces the last seen one
  let duoPending = null, duoTimer = null;
  function flushDuo() {
    const p = duoPending; duoPending = null;
    if (!p) return;
    startCombat(p.battleInfo, p.meta);
    if (p.result) { state.combat.pendingActual = p.result; console.log(`[bg-sim]   actual: ${p.result.result} ${p.result.damage}`); }
  }
  gs.on('combat-update', (battleInfo, meta) => {
    if (!live) { if (backlog && backlog.meta.index === meta.index) Object.assign(backlog, { battleInfo, meta }); return; }
    if (duoPending && duoPending.meta.index === meta.index) { Object.assign(duoPending, { battleInfo, meta }); return; }
    const c = state.combat;  // late: the simulation already runs — start again with the exact board
    if (!c || c.meta.index !== meta.index || c.actual) return;
    c.superseded = true;
    const pa = c.pendingActual;
    startCombat(battleInfo, meta);
    if (pa) state.combat.pendingActual = pa;
  });

  function startCombat(battleInfo, meta) {
    const c = { meta, me: briefBoard(battleInfo.playerBoard), opp: briefBoard(battleInfo.opponentBoard),
      sim: null, sims: { native: null }, engine: null, nativeBlockers: [], actual: null };
    Object.defineProperty(c, 'full', { value: { battleInfo, game: gameNo, dir }, enumerable: false }); // not sent to the overlay
    state.combat = c;
    state.status = 'simulating';
    touch();
    console.log(`[bg-sim] combat #${meta.index} turn ${meta.turn}: ${c.me.minions.length} vs ${c.opp.minions.length} minions`);
    const blk = !settings.useNative ? ['вимкнено'] : !native.available() ? ['немає bgsim'] : native.blockers(battleInfo, cards);
    c.nativeBlockers = blk.slice(0, 3).map((id) => cards.getCard(id)?.name || id);
    c.blockerIds = blk.map((id) => String(id).replace(/^(spell-reactor|hand-add):/, ''));
    c.nativeBlockedCount = blk.length;
    const fmt = (s) => `W ${s.won.toFixed(1)}%  T ${s.tied.toFixed(1)}%  L ${s.lost.toFixed(1)}%`;
    const finish = () => { c.done = true; if (state.combat === c) state.status = 'done'; touch(); record(c); };
    if (!blk.length) {
      c.engine = 'native';
      native.run(battleInfo, cards, { sims: settings.maxSims, threads: settings.threads, timeMs: CFG.nativeMs }).then((s) => {
        c.sims.native = s; c.sim = s; touch();
        console.log(`[bg-sim]   C++: ${fmt(s)}  (${s.sims} sims in ${s.elapsedMs.toFixed(0)} ms)`);
      }).catch((e) => {
        console.error('[bg-sim] native failed, falling back:', e.message);
        c.engine = 'none'; c.sim = null;
      }).then(finish);
      return;
    }
    c.engine = 'none';
    console.log(`[bg-sim]   C++ blocked by ${blk.length} card(s): ${blk.slice(0, 3).join(', ')}${blk.length > 3 ? '…' : ''}`);
    finish();
  }

  gs.on('result', (r, meta) => {
    const seen = meta.oppPlayerId && seenBoards.get(meta.oppPlayerId);
    if (seen && seen.index === meta.index) Object.assign(seen, { result: r.result, damage: r.damage | 0 });
    if (!live) { if (backlog && backlog.meta.index === meta.index) backlog.result = r; return; }
    if (duoPending && duoPending.meta.index === meta.index) { duoPending.result = r; return; }
    const c = state.combat;
    if (!c || c.meta.index !== meta.index) return;
    // keep it hidden until the client has finished animating the combat (no spoilers)
    c.pendingActual = r;
    console.log(`[bg-sim]   actual: ${r.result} ${r.damage}`);
    if (c.done) record(c);
  });

  gs.on('combat-visual-end', () => {
    if (!live) { backlog = null; return; }
    const c = state.combat;
    if (!c || !c.pendingActual || c.actual) return;
    c.actual = c.pendingActual;
    state.last = c;
    // this game's combats so far (the overlay's "This game" strip): result, damage and the predicted odds
    state.recent = [...(state.recent || []), { index: c.meta.index, turn: c.meta.turn, result: c.actual.result, damage: c.actual.damage | 0,
      won: c.sim?.won ?? null, tied: c.sim?.tied ?? null, lost: c.sim?.lost ?? null }].slice(-10);
    touch();
  });

  const brief = (s) => s && ({ won: s.won, tied: s.tied, lost: s.lost, wonLethal: s.wonLethal, lostLethal: s.lostLethal,
    dmgWon: s.damageWon?.avg ?? null, dmgLost: s.damageLost?.avg ?? null, sims: s.sims, ms: Math.round(s.elapsedMs || 0) });

  function record(c) {
    if (c.recorded || c.superseded || !c.done || !(c.actual || c.pendingActual)) return;
    c.recorded = true;
    const actual = c.actual || c.pendingActual;
    const pred = { engine: c.engine, native: brief(c.sims.native), nativeBlockedBy: c.nativeBlockers };
    const row = { ts: new Date().toISOString(), turn: c.meta.turn, myHero: c.meta.myHero, oppHero: c.meta.oppHero, pred, actual, me: c.me, opp: c.opp,
      ...(c.meta.duo ? { duo: c.meta.duo } : {}) };
    gameCombats.push({ turn: c.meta.turn, actual, sim: c.sim, engine: c.engine, blockers: c.blockerIds, battleInfo: c.full.battleInfo });
    fs.appendFile(HISTORY, JSON.stringify(row) + '\n', () => {});
    try {
      const f = c.full;
      boards.save(f.dir, { ...c.meta, game: f.game, index: `${f.game}.${c.meta.index}` }, f.battleInfo, actual,
        null, pred.native);
    } catch (e) { console.error('[bg-sim] board save failed', e.message); }
  }

  // ---- log tailing ----
  let file = null, fd = null, pos = 0, rest = '';
  const open = (d) => {
    if (fd !== null) { try { fs.closeSync(fd); } catch {} }
    dir = d; file = path.join(d, 'Power.log'); fd = null; pos = 0; rest = ''; decoder = new StringDecoder('utf8');
    history.logDir = d;
    gameNo = 0;  // game numbers are per log file (same as tools/collect-boards.js)
    gs.reset(); gs.isBattlegrounds = false; live = false;
    console.log('[bg-sim] watching', file);
  };
  const buf = Buffer.alloc(4 * 1024 * 1024);
  // a read can end inside a multi-byte UTF-8 character (non-English clients): the decoder keeps the partial bytes
  let decoder = new StringDecoder('utf8');
  let lastDirScan = 0;
  const pump = () => {
    if (Date.now() - lastDirScan >= 1000 || !dir) {  // a new log folder appears when Hearthstone starts
      lastDirScan = Date.now();
      const d = latestLogDir();
      if (d && d !== dir) open(d);
    }
    if (!file) { state.status = 'no-logs'; return; }
    if (fd === null) {
      try { fd = fs.openSync(file, 'r'); } catch { state.status = 'waiting-for-game'; return; }
    }
    let size;
    try { size = fs.fstatSync(fd).size; } catch { fd = null; return; }
    if (size < pos) { pos = 0; rest = ''; decoder = new StringDecoder('utf8'); gs.reset(); gameNo = 0; }
    while (pos < size) {
      const n = fs.readSync(fd, buf, 0, Math.min(buf.length, size - pos), pos);
      if (n <= 0) break;
      pos += n;
      lastLogData = Date.now();
      const text = rest + decoder.write(buf.subarray(0, n));
      const lines = text.split('\n');
      rest = lines.pop();
      for (const l of lines) gs.line(l);
    }
    if (!live) {
      live = true;
      state.status = 'ready';
      state.inGame = gs.isBattlegrounds && !!gs.gameEntityId && !gs.gameOver;
      console.log('[bg-sim] caught up with log; live');
      touch();
      if (backlog && state.inGame) {
        const b = backlog;
        backlog = null;
        startCombat(b.battleInfo, b.meta);
        if (b.result) gs.emit('result', b.result, b.meta);
      }
    }
  };
  setInterval(pump, 100);
  pump();

  // the lobby's minion types from memory (hsmem --races, read-only): all 5 known from the start of the game,
  // for the overlay strip, the simulator (gameState.validTribes) and the history. A read that contradicts a type the
  // log has already proven belongs to an old game's GameState: dropped and read again.
  const memRaces = new MemRaces((m) => console.log('[bg-sim] ' + m));
  let memGame = 0, memObj = null;
  gs.on('game-start', () => { memGame++; memRaces.forget(memObj); memObj = null; });
  if (memRaces.available) setInterval(async () => {
    if (!live || !state.inGame) return;
    if (IS_WIN && settings.ratingSource !== 'hsmem') return; // Windows: memory reading only when the user chose it
    const logT = lobbyTribes(gs.lobbyMinions(), cards);
    if (gs.lobby) {
      if (logT.every((t) => gs.lobby.tribes.includes(t))) return;
      console.log(`[bg-sim] tribes from memory contradict the log (${logT.join(' ')}): reading again`);
      memRaces.forget(memObj); memObj = null; gs.lobby = null; touch();
    }
    const g = memGame;
    const r = await memRaces.read(logT);
    if (!r || g !== memGame || !state.inGame || gs.lobby) return;
    memObj = r.addr;
    gs.lobby = { tribes: r.tribes, ids: raceIds(r.tribes) };
    console.log(`[bg-sim] tribes from memory: ${r.tribes.join(' ')} (not in game: ${r.missing.join(' ')})`);
    touch();
  }, 5000).unref();

  // the log of a game that Hearthstone left without GAMEOVER (closed, crashed) ends mid-game:
  // once Hearthstone.exe is gone (two checks in a row), we are not in a game whatever the log says
  let hsMissing = 0;
  setInterval(() => {
    if (!state.inGame || !live) { hsMissing = 0; return; }
    if (hearthstonePid()) { hsMissing = 0; return; }
    if (++hsMissing < 2) return;
    hsMissing = 0;
    console.log('[bg-sim] Hearthstone is not running — game left without GAMEOVER, leaving game');
    state.inGame = false; state.combat = null; touch();
  }, 5000).unref();

  // ---- leaderboard hover: the pointer on an opponent's hero icon shows the board I last fought (src/pointer.js) ----
  const pointer = new Pointer(IS_WIN ? history.ocr.win : null);
  setInterval(() => { if (state.inGame && state.hsActive && settings.showPeek !== false) pointer.start(); else pointer.stop(); }, 1000).unref();
  function hoverView() {
    if (!state.inGame || !state.hsActive || settings.showPeek === false) return null;
    const slot = leaderboardSlot(pointer.pos);
    if (!slot) return null;
    const row = gs.leaderboard().find((r) => r.place === slot);
    if (!row || row.isMe) return null;
    const seen = seenBoards.get(row.playerId) || null;
    const cur = state.combat;
    // the combat being animated: its result would be a spoiler
    const hideResult = seen && cur && cur.meta.index === seen.index && !cur.actual;
    const turnNow = Math.ceil((gs.entities.get(gs.gameEntityId)?.get('TURN') || 0) / 2);
    return { place: slot, playerId: row.playerId, hero: row.cardId, heroName: heroName(row.cardId), hp: row.hp, dead: row.hp <= 0,
      seen: seen && { turn: seen.turn, turnsAgo: Math.max(0, turnNow - seen.turn), tier: seen.tier, ghost: seen.hero !== row.cardId && /KelThuzad/i.test(seen.hero),
        result: hideResult ? null : seen.result || null, damage: hideResult ? 0 : seen.damage || 0,
        minions: seen.minions.map((m) => ({ ...m, name: cards.getCard(m.id)?.name || m.id })) } };
  }

  // ---- HTTP for the overlay ----
  const bye = async () => {
    // started by the Windows launcher: take the overlay down too (uninstaller / quit), so no files stay in use
    if (+process.env.BGSIM_OVERLAY_PID) { try { process.kill(+process.env.BGSIM_OVERLAY_PID); } catch {} }
    pendingShare?.();
    process.exit(0);
  };

  // ---- overlay layout (positions / sizes of the panels), edited from the overlay itself ----
  const UI_FILE = path.join(DATA, 'ui.json');
  let ui = {};
  try { ui = JSON.parse(fs.readFileSync(UI_FILE, 'utf8')); } catch {}
  let editSeq = 0; // bumped by POST /ui/edit (bind it to a hotkey) — the overlay toggles edit mode
  let showSeq = 0; // bumped by POST /ui/show (launcher started while running) — the control window comes back

  // which buffs concern my current minions (board + hand): the overlay shows only those
  const withRelevance = (b) => {
    const races = new Set(); let beetle = false, lobster = false, knight = false;
    for (const id of b.cards || []) {
      const c = cards.getCard(id);
      for (const r of c?.races || []) races.add(r);
      const t = (c?.name || '') + ' ' + (c?.text || '');
      if (/beetle/i.test(t)) beetle = true;
      if (/lobster/i.test(t)) lobster = true;
      if (/eternal knight/i.test(t) || /^BG25_008/.test(id)) knight = true;
    }
    const has = (r) => races.has(r) || races.has('ALL');
    const { cards: _ids, ...rest } = b;
    return { ...rest, relevant: { gem: has('QUILBOAR'), undead: has('UNDEAD'), elemental: has('ELEMENTAL'), pirate: has('PIRATE'),
      mech: has('MECH'), beetle, lobster, knight: knight || has('UNDEAD') } };
  };

  const json = (res, obj) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(obj));
  };
  const fail = (res, e) => { res.writeHead(400); res.end(String(e.message)); };
  // JSON body of a POST (at most 64 KB) -> handler; a bad body answers 400
  const withBody = (req, res, handler) => {
    let body = '';
    req.on('data', (d) => { body += d; if (body.length > 65536) req.destroy(); });
    req.on('end', () => { try { handler(JSON.parse(body)); } catch (e) { fail(res, e); } });
  };
  http.createServer((req, res) => {
    // only local apps (overlay, launcher, curl send no Origin): any web page sends an Origin (even "null"), a DNS-rebinding page a foreign Host
    if (![`127.0.0.1:${CFG.port}`, `localhost:${CFG.port}`].includes(req.headers.host) || req.headers.origin !== undefined) {
      res.writeHead(403); res.end(); return;
    }
    if (req.url === '/settings' && req.method === 'POST') {
      withBody(req, res, (patch) => {
        for (const k of Object.keys(settings)) if (k in patch && typeof patch[k] === typeof settings[k]) settings[k] = patch[k];
        settings.threads = Math.max(1, Math.min(os.cpus().length, settings.threads | 0));
        if (!['auto', 'uk', 'en'].includes(settings.language)) settings.language = 'auto';
        if (!['bar', 'panel'].includes(settings.predStyle)) settings.predStyle = 'bar';
        if (!RATING_SOURCES.includes(settings.ratingSource)) settings.ratingSource = RATING_SOURCES[0];
        history.source = settings.ratingSource;
        settings.maxSims = Math.max(1000, Math.min(10_000_000, settings.maxSims | 0));
        saveSettings();
        json(res, settings);
      });
    } else if (req.url === '/settings') {
      json(res, settings);
    } else if (req.url === '/status') {
      const pid = hearthstonePid();
      json(res, {
        hearthstone: { running: !!pid, pid },
        log: { dir: dir && path.basename(dir), file, live, lastDataAgoS: lastLogData ? Math.round((Date.now() - lastLogData) / 1000) : null },
        inGame: state.inGame, gameType: gs.gameType || null, status: state.status,
        rating: history.rating?.rating ?? history.lastKnown?.rating ?? null, duosRating: history.rating?.duosRating ?? null, ratingError: history.ratingError,
        native: { available: native.available(), enabled: settings.useNative, backend: native.backend() },
        hsDir: CFG.hsDir,
        startedAt, cpus: os.cpus().length, settings,
      });
    } else if (req.url === '/update' && req.method === 'GET') {
      json(res, updater.status());
    } else if (req.url === '/update/check' && req.method === 'POST') {
      updater.check().then((u) => json(res, u));
    } else if (req.url === '/update/install' && req.method === 'POST') {
      updater.install(bye, DATA).then((u) => json(res, u), (e) => fail(res, e));
    } else if (req.url === '/ui/show' && req.method === 'POST') {
      showSeq++;
      json(res, { showSeq });
    } else if (req.url === '/quit' && req.method === 'POST') {
      json(res, { ok: true });
      console.log('[bg-sim] quit requested');
      setTimeout(bye, 100);
    } else if (req.url === '/ui/edit' && req.method === 'POST') {
      editSeq++;
      json(res, { editSeq });
    } else if (req.url === '/ui' && req.method === 'POST') {
      withBody(req, res, (layout) => {
        ui = layout;
        fs.writeFileSync(UI_FILE, JSON.stringify(ui, null, 1));
        json(res, { ok: true });
      });
    } else if (req.url === '/ui') {
      json(res, { layout: ui, editSeq, showSeq, settings, ratingSources: RATING_SOURCES, version: VERSION_TEXT });
    } else if (req.url === '/hover') {
      json(res, { hover: hoverView(), active: !!pointer.proc });
    } else if (req.url.startsWith('/stats')) {
      json(res, { ...history.view(heroName), inGame: state.inGame, inCombat: !!(state.combat && !state.combat.actual && state.inGame),
        community: communityView(), share: { enabled: settings.shareStats, queued: share.queued() } });
    } else if (req.url.startsWith('/state')) {
      let buffs = null;
      let tribes = null;
      if (state.inGame) try { buffs = gs.myBuffs(); if (buffs) buffs = withRelevance(buffs); } catch { buffs = null; }
      if (state.inGame) try { tribes = gs.lobby ? { found: gs.lobby.tribes, total: LOBBY_SIZE, source: 'memory' } : { found: lobbyTribes(gs.lobbyMinions(), cards), total: LOBBY_SIZE }; } catch { tribes = null; }
      let heroChoice = null;
      if (state.inGame) try {
        const opts = gs.heroOptions();
        if (opts && opts.length) {
          const ps = placeStats();
          heroChoice = opts.map((h) => { const name = heroName(h.cardId); return { cardId: h.cardId, name, ...(ps.heroes.get(name) || {}) }; });
        }
      } catch { heroChoice = null; }
      if (tribes) { const ps = placeStats(); tribes.place = Object.fromEntries(tribes.found.map((t) => [t, ps.tribes.get(t) || {}])); }
      json(res, { ...state, buffs, tribes, heroChoice, mode: history.mode });
    } else { res.writeHead(404); res.end(); }
  }).listen(CFG.port, '127.0.0.1', () => console.log(`[bg-sim] http://127.0.0.1:${CFG.port}/state  threads=${CFG.threads} budget=${CFG.timeMs}ms`));

  // community statistics: queued games are retried every 10 min; the aggregate is downloaded twice a day
  const shareLog = (m) => console.log('[bg-sim] ' + m);
  // all players' statistics for the overlay: hero ids -> names (skins were merged by the senders)
  const communityView = () => {
    const c = share.getCommunity();
    if (!c || !c.games) return c ? { games: 0 } : null;
    return { at: c.at, games: c.games, installs: c.installs, heroes: (c.heroes || []).map((r) => ({ ...r, name: heroName(r.key) })),
      lobby: c.lobby || [], mine: c.mine || [] };
  };
  // average place per hero (by name: skins share it) and per type I played: { own: {games, avg}, all: {games, avg} }
  // own = my games (solo), all = the community statistics; cached until either changes
  let psCache = null, psKey = '';
  const placeStats = () => {
    const c = share.getCommunity();
    const key = history.games.length + '|' + (c && c.at) + '|' + history.mode;
    if (psCache && psKey === key) return psCache;
    const b = history.breakdown(heroName);
    const put = (m, k, which, games, avg) => { if (!games) return; const o = m.get(k) || {}; o[which] = { games, avg }; m.set(k, o); };
    const heroes = new Map(), tribes = new Map();
    for (const r of b.heroes) put(heroes, r.name, 'own', r.games, r.avgPlace);
    for (const r of b.mine) put(tribes, r.key, 'own', r.games, r.avgPlace);
    if (c && c.games && history.mode === 'solo') {  // the community statistics are Solo only
      const byName = new Map();  // several ids can share a name (re-released heroes)
      for (const r of c.heroes || []) {
        const n = heroName(r.key), o = byName.get(n) || { games: 0, sum: 0 };
        o.games += r.games; o.sum += r.avgPlace * r.games; byName.set(n, o);
      }
      for (const [n, o] of byName) put(heroes, n, 'all', o.games, o.sum / o.games);
      for (const r of c.mine || []) put(tribes, r.key, 'all', r.games, r.avgPlace);
    }
    psCache = { heroes, tribes }; psKey = key;
    return psCache;
  };
  setInterval(() => { if (settings.shareStats && share.queued()) share.flush(shareLog); }, 10 * 60 * 1000);
  setTimeout(() => share.fetchCommunity(shareLog), 30000);
  setInterval(() => share.fetchCommunity(shareLog), 12 * 3600 * 1000);

  // updates: first check shortly after start, then twice a day (one GitHub API request each)
  setTimeout(() => updater.check(), 20000);
  setInterval(() => updater.check(), 12 * 3600 * 1000);

  process.on('SIGINT', bye);
  process.on('SIGTERM', bye);
  // started by the Windows launcher together with the overlay: quit when the overlay is gone (closed or crashed)
  const overlayPid = +process.env.BGSIM_OVERLAY_PID;
  if (overlayPid) setInterval(() => {
    try { process.kill(overlayPid, 0); } catch { console.log('[bg-sim] overlay closed; quitting'); bye(); }
  }, 3000);
}

main().catch((e) => { console.error(e); process.exit(1); });
