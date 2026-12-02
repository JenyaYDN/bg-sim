'use strict';
// Community statistics (opt-in, settings.shareStats): after each finished game BG Sim sends one record to the
// BG Sim statistics server — hero, place, lobby types, rating bracket, per-combat prediction vs. result, and the
// boards of a few combats (no player names: boards hold card ids and stats only). Unsent games wait in
// data/share-queue/ and are retried (offline, server over its free daily limit). The aggregated statistics of all
// players are downloaded twice a day into data/community.json.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');
const { DATA } = require('./paths');
const { VERSION } = require('./version');

const SERVER = process.env.BGSIM_STATS_URL || 'https://bgsim-stats.bgsim.workers.dev';
const QUEUE = path.join(DATA, 'share-queue');
const COMMUNITY = path.join(DATA, 'community.json');
const INSTALL = path.join(DATA, 'install.json');
const MAX_AGE_MS = 14 * 86400e3;     // a game the server never took is dropped after two weeks
const BOARD_SAMPLE = 0.15;           // share of ordinary combats whose boards are sent (surprising / unsupported ones always)

// random id of this installation: lets the server drop duplicates and floods; it is not tied to any account or name
function installId() {
  try { const j = JSON.parse(fs.readFileSync(INSTALL, 'utf8')); if (/^[0-9a-f]{32}$/.test(j.id)) return j.id; } catch {}
  const id = crypto.randomBytes(16).toString('hex');
  fs.writeFileSync(INSTALL, JSON.stringify({ id }));
  return id;
}

// the chance the prediction gave to what actually happened, and whether it was the most likely outcome
function scorePrediction(sim, result) {
  if (!sim) return { p: null, top1: false };
  const pr = { won: sim.won / 100, tie: sim.tied / 100, lost: sim.lost / 100 };
  const res = result === 'tie' ? 'tie' : result;
  const best = Object.keys(pr).reduce((a, b) => (pr[b] > pr[a] ? b : a));
  return { p: Math.max(0, Math.min(1, pr[res] ?? 0)), top1: best === res };
}

/**
 * @param g     history row of the finished game (hero, place, turns, duos, tribes, myTribe, ratingBefore)
 * @param list  this game's combats: { turn, actual: {result, damage}, sim, engine, blockers: [cardId], battleInfo }
 */
function buildRecord(g, list) {
  const combats = [], boards = [];
  for (const c of list) {
    if (!c.actual) continue;
    const res = c.actual.result === 'tie' ? 'tie' : c.actual.result;
    const { p, top1 } = scorePrediction(c.sim, res);
    combats.push({ turn: c.turn | 0, res, dmg: c.actual.damage | 0, engine: c.engine || 'none', p, top1,
      blk: (c.blockers || []).filter((x) => /^[A-Za-z0-9_]{2,48}$/.test(x)).slice(0, 10) });
    // boards: the ones the engine could not do, the surprising ones, and a random sample of the rest
    const keep = c.engine !== 'native' || (p !== null && p < 0.25) || Math.random() < BOARD_SAMPLE;
    if (keep && c.battleInfo) boards.push({ turn: c.turn | 0, battleInfo: c.battleInfo, actual: c.actual, pred: c.sim ? { won: c.sim.won, tied: c.sim.tied, lost: c.sim.lost } : null });
  }
  let b64 = null;
  if (boards.length) {
    // largest first out: the request must stay small
    let gz = zlib.gzipSync(JSON.stringify(boards), { level: 9 });
    while (gz.length > 320 * 1024 && boards.length > 1) { boards.pop(); gz = zlib.gzipSync(JSON.stringify(boards), { level: 9 }); }
    if (gz.length <= 320 * 1024) b64 = gz.toString('base64');
  }
  return {
    v: 1, install: installId(), app: VERSION,
    game: {
      start: g.start, mode: g.duos ? 'duos' : 'solo', hero: String(g.hero || '').replace(/_SKIN_.*$/, ''),
      place: g.place, turns: g.turns ?? null, rating: g.ratingBefore != null ? Math.floor(g.ratingBefore / 1000) * 1000 : null,  // bracket only
      tribes: Array.isArray(g.tribes) ? g.tribes : [], myTribe: g.myTribe || null,
    },
    combats: combats.slice(0, 40),
    boards: b64,
  };
}

function enqueue(record) {
  fs.mkdirSync(QUEUE, { recursive: true });
  const f = path.join(QUEUE, `${Date.now()}-${crypto.randomBytes(3).toString('hex')}.json`);
  fs.writeFileSync(f, JSON.stringify(record));
  return f;
}

let flushing = false;
// send what is queued; keep it on network / server errors, drop it when the server rejects it as invalid
async function flush(log = () => {}) {
  if (flushing) return;
  flushing = true;
  try {
    let files = [];
    try { files = fs.readdirSync(QUEUE).filter((f) => f.endsWith('.json')).sort(); } catch { return; }
    for (const name of files) {
      const f = path.join(QUEUE, name);
      if (Date.now() - (parseInt(name, 10) || 0) > MAX_AGE_MS) { fs.rmSync(f, { force: true }); continue; }
      let body;
      try { body = fs.readFileSync(f, 'utf8'); } catch { continue; }
      let r;
      try {
        r = await fetch(SERVER + '/v1/game', { method: 'POST', headers: { 'content-type': 'application/json' }, body, signal: AbortSignal.timeout(20000) });
      } catch (e) { log(`share: server not reachable (${e.cause?.code || e.message}); will retry`); return; }
      if (r.ok) { fs.rmSync(f, { force: true }); log('share: game sent'); continue; }
      if (r.status === 400) { fs.rmSync(f, { force: true }); log('share: game rejected: ' + (await r.text()).slice(0, 120)); continue; }
      log(`share: server answered ${r.status}; will retry`);
      return;  // 429 / 5xx (e.g. over the daily free limit): try later
    }
  } finally { flushing = false; }
}

// the aggregated statistics of all players (kept on disk: shown even offline)
let community = null;
try { community = JSON.parse(fs.readFileSync(COMMUNITY, 'utf8')); } catch {}
async function fetchCommunity(log = () => {}) {
  try {
    const r = await fetch(SERVER + '/v1/stats', { signal: AbortSignal.timeout(20000) });
    if (!r.ok) return community;
    const j = await r.json();
    if (j && typeof j.games === 'number') { community = j; fs.writeFile(COMMUNITY, JSON.stringify(j), () => {}); }
  } catch (e) { log(`share: statistics not reachable (${e.cause?.code || e.message})`); }
  return community;
}
const getCommunity = () => community;
const queued = () => { try { return fs.readdirSync(QUEUE).filter((f) => f.endsWith('.json')).length; } catch { return 0; } };

module.exports = { SERVER, buildRecord, enqueue, flush, fetchCommunity, getCommunity, queued, scorePrediction };
