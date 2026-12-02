// BG Sim community statistics (Cloudflare Worker + D1, Workers Free plan).
//   POST /v1/game   one finished game from a BG Sim that has "share statistics" switched on
//   GET  /v1/stats  the aggregated snapshot (rebuilt once a day by the cron trigger)
// Free plan limits: over them D1 / Workers return errors until 00:00 UTC (the app keeps unsent games in a queue);
// nothing is ever billed. Boards are kept only while the database stays under BOARDS_MAX_BYTES (D1 free: 500 MB).

const TRIBES = ['BEAST', 'DEMON', 'DRAGON', 'ELEMENTAL', 'MECH', 'MURLOC', 'NAGA', 'PIRATE', 'QUILBOAR', 'UNDEAD', 'ABERRATION'];
const BOARDS_MAX_BYTES = 400 * 1024 * 1024;
const MAX_BODY = 600 * 1024;
const MAX_GAMES_PER_INSTALL_2D = 80;   // a real player finishes far fewer games in two days
const ID = /^[A-Za-z0-9_]{2,48}$/;

const json = (obj, status = 200, extra = {}) => new Response(JSON.stringify(obj), {
  status, headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*', ...extra },
});
const bad = (why) => json({ ok: false, error: why }, 400);

function validate(b) {
  if (!b || b.v !== 1) return 'version';
  if (!/^[0-9a-f]{32}$/.test(b.install || '')) return 'install';
  const g = b.game || {};
  if (typeof g.start !== 'string' || isNaN(Date.parse(g.start)) || Math.abs(Date.now() - Date.parse(g.start)) > 30 * 86400e3) return 'start';
  if (g.mode !== 'solo' && g.mode !== 'duos') return 'mode';
  if (!ID.test(g.hero || '')) return 'hero';
  if (!Number.isInteger(g.place) || g.place < 1 || g.place > (g.mode === 'duos' ? 4 : 8)) return 'place';
  if (g.turns != null && (!Number.isInteger(g.turns) || g.turns < 0 || g.turns > 60)) return 'turns';
  if (g.rating != null && (!Number.isInteger(g.rating) || g.rating < 0 || g.rating > 30000)) return 'rating';
  if (!Array.isArray(g.tribes) || g.tribes.length > 5 || g.tribes.some((t) => !TRIBES.includes(t))) return 'tribes';
  if (g.myTribe != null && !TRIBES.includes(g.myTribe)) return 'myTribe';
  if (!Array.isArray(b.combats) || b.combats.length > 40) return 'combats';
  for (const c of b.combats) {
    if (!c || !['won', 'lost', 'tie'].includes(c.res) || !Number.isInteger(c.turn) || c.turn < 0 || c.turn > 60) return 'combat';
    if (c.p != null && !(typeof c.p === 'number' && c.p >= 0 && c.p <= 1)) return 'combat.p';
    if (c.blk != null && (!Array.isArray(c.blk) || c.blk.length > 10 || c.blk.some((x) => !ID.test(x)))) return 'combat.blk';
  }
  if (b.boards != null && (typeof b.boards !== 'string' || b.boards.length > 450 * 1024 || !/^[A-Za-z0-9+/=]+$/.test(b.boards))) return 'boards';
  return null;
}

// only the fields we aggregate are stored (anything else a client sends is dropped)
const cleanCombats = (list) => list.map((c) => ({
  turn: c.turn, res: c.res, dmg: Number.isInteger(c.dmg) ? Math.max(0, Math.min(60, c.dmg)) : 0,
  engine: ['native', 'other', 'none'].includes(c.engine) ? c.engine : 'none',
  p: typeof c.p === 'number' ? Math.round(c.p * 1e4) / 1e4 : null, top1: c.top1 ? 1 : 0, blk: c.blk || [],
}));

async function addGame(req, env) {
  const len = +req.headers.get('content-length') || 0;
  if (len > MAX_BODY) return bad('too-big');
  const text = await req.text();
  if (text.length > MAX_BODY) return bad('too-big');
  let b;
  try { b = JSON.parse(text); } catch { return bad('json'); }
  const why = validate(b);
  if (why) return bad(why);
  const g = b.game;

  const since = new Date(Date.now() - 2 * 86400e3).toISOString();
  const recent = await env.DB.prepare('SELECT count(*) AS n FROM games WHERE install = ?1 AND start > ?2').bind(b.install, since).first();
  if (recent && recent.n >= MAX_GAMES_PER_INSTALL_2D) return json({ ok: false, error: 'rate' }, 429);

  const mask = g.tribes.reduce((m, t) => m | (1 << TRIBES.indexOf(t)), 0);
  const ins = await env.DB.prepare(`INSERT INTO games (install, start, received, app, mode, hero, place, turns, rating, tribes, my_tribe, combats)
      VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12) ON CONFLICT (install, start) DO NOTHING`)
    .bind(b.install, new Date(Date.parse(g.start)).toISOString(), new Date().toISOString(), String(b.app || '').slice(0, 16), g.mode,
      g.hero, g.place, g.turns ?? null, g.rating != null ? Math.floor(g.rating / 1000) * 1000 : -1, mask, g.myTribe ?? null,
      JSON.stringify(cleanCombats(b.combats)))
    .run();
  if (!ins.meta.changes) return json({ ok: true, duplicate: true });

  let boards = false;
  const size = ins.meta.size_after;
  if (b.boards && (size === undefined || size < BOARDS_MAX_BYTES)) {
    const bytes = Uint8Array.from(atob(b.boards), (ch) => ch.charCodeAt(0));
    if (bytes[0] === 0x1f && bytes[1] === 0x8b) {  // gzip
      await env.DB.prepare('INSERT INTO boards (game_id, data) VALUES (?1, ?2)').bind(ins.meta.last_row_id, bytes).run();
      boards = true;
    }
  }
  return json({ ok: true, boards });
}

// ---- daily aggregation: only the games added since the last run (watermark = games.id) ----
const TRIBE_VALUES = TRIBES.map((t, i) => `('${t}', ${1 << i})`).join(', ');
const PLACE_SUMS = 'count(*), sum(place), sum(place <= 4), sum(place = 1)';
const ADD_PLACES = 'games = games + excluded.games, sum_place = sum_place + excluded.sum_place, top4 = top4 + excluded.top4, wins = wins + excluded.wins';

async function aggregate(env) {
  const last = (await env.DB.prepare("SELECT v FROM agg_state WHERE k = 'last_id'").first())?.v ?? 0;
  const top = (await env.DB.prepare('SELECT max(id) AS m FROM games').first())?.m ?? 0;
  if (top > last) {
    const range = 'g.id > ?1 AND g.id <= ?2';
    await env.DB.batch([
      env.DB.prepare(`INSERT INTO agg_hero SELECT hero, rating, ${PLACE_SUMS} FROM games g WHERE ${range} AND mode = 'solo'
        GROUP BY hero, rating ON CONFLICT (hero, rating) DO UPDATE SET ${ADD_PLACES}`).bind(last, top),
      env.DB.prepare(`WITH t (name, bit) AS (VALUES ${TRIBE_VALUES})
        INSERT INTO agg_tribe SELECT 'lobby', t.name, g.rating, ${PLACE_SUMS} FROM games g JOIN t ON (g.tribes & t.bit) != 0
        WHERE ${range} AND g.mode = 'solo' GROUP BY t.name, g.rating ON CONFLICT (kind, tribe, rating) DO UPDATE SET ${ADD_PLACES}`).bind(last, top),
      env.DB.prepare(`INSERT INTO agg_tribe SELECT 'mine', coalesce(my_tribe, 'MIXED'), rating, ${PLACE_SUMS} FROM games g
        WHERE ${range} AND mode = 'solo' AND tribes != 0 GROUP BY coalesce(my_tribe, 'MIXED'), rating
        ON CONFLICT (kind, tribe, rating) DO UPDATE SET ${ADD_PLACES}`).bind(last, top),
      env.DB.prepare(`INSERT INTO agg_engine SELECT json_extract(c.value, '$.engine'), count(*), sum(json_extract(c.value, '$.top1')),
        sum(json_extract(c.value, '$.p')) FROM games g, json_each(g.combats) c WHERE ${range} AND json_extract(c.value, '$.p') IS NOT NULL
        GROUP BY 1 ON CONFLICT (engine) DO UPDATE SET combats = combats + excluded.combats, top1 = top1 + excluded.top1, sum_p = sum_p + excluded.sum_p`).bind(last, top),
      env.DB.prepare(`INSERT INTO agg_blocker SELECT b.value, count(*) FROM games g, json_each(g.combats) c, json_each(json_extract(c.value, '$.blk')) b
        WHERE ${range} GROUP BY b.value ON CONFLICT (card) DO UPDATE SET combats = combats + excluded.combats`).bind(last, top),
      env.DB.prepare("INSERT INTO agg_state (k, v) VALUES ('last_id', ?1) ON CONFLICT (k) DO UPDATE SET v = excluded.v").bind(top),
    ]);
  }
  await publish(env);
}

// snapshot = what the apps download: all brackets together + per rating bracket
async function publish(env) {
  const rows = async (sql) => (await env.DB.prepare(sql).all()).results;
  const place = (r) => ({ games: r.games, avgPlace: r.sum_place / r.games, top4: r.top4 / r.games, wins: r.wins });
  const heroes = await rows('SELECT hero, rating, games, sum_place, top4, wins FROM agg_hero');
  const tribes = await rows('SELECT kind, tribe, rating, games, sum_place, top4, wins FROM agg_tribe');
  const merge = (list, key) => {
    const m = new Map();
    for (const r of list) {
      const k = key(r), o = m.get(k) || { games: 0, sum_place: 0, top4: 0, wins: 0 };
      o.games += r.games; o.sum_place += r.sum_place; o.top4 += r.top4; o.wins += r.wins; m.set(k, o);
    }
    return [...m].map(([k, o]) => ({ key: k, ...place(o) })).sort((a, b) => b.games - a.games);
  };
  const brackets = [...new Set([...heroes, ...tribes].map((r) => r.rating))].sort((a, b) => a - b);
  const byRating = {};
  for (const br of brackets) {
    byRating[br] = {
      heroes: merge(heroes.filter((r) => r.rating === br), (r) => r.hero),
      lobby: merge(tribes.filter((r) => r.rating === br && r.kind === 'lobby'), (r) => r.tribe),
      mine: merge(tribes.filter((r) => r.rating === br && r.kind === 'mine'), (r) => r.tribe),
    };
  }
  const engine = (await rows('SELECT engine, combats, top1, sum_p FROM agg_engine'))
    .map((r) => ({ engine: r.engine, combats: r.combats, top1: r.top1 / r.combats, meanP: r.sum_p / r.combats }));
  const blockers = await rows('SELECT card, combats FROM agg_blocker ORDER BY combats DESC LIMIT 50');
  const totals = await env.DB.prepare("SELECT count(*) AS games, count(DISTINCT install) AS installs FROM games WHERE mode = 'solo'").first();
  const snap = {
    at: new Date().toISOString(), games: totals.games, installs: totals.installs,
    heroes: merge(heroes, (r) => r.hero), lobby: merge(tribes.filter((r) => r.kind === 'lobby'), (r) => r.tribe),
    mine: merge(tribes.filter((r) => r.kind === 'mine'), (r) => r.tribe), byRating, engine, blockers,
  };
  await env.DB.prepare('INSERT INTO snapshot (id, at, json) VALUES (1, ?1, ?2) ON CONFLICT (id) DO UPDATE SET at = excluded.at, json = excluded.json')
    .bind(snap.at, JSON.stringify(snap)).run();
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    try {
      if (url.pathname === '/v1/game' && req.method === 'POST') return await addGame(req, env);
      if (url.pathname === '/v1/stats' && req.method === 'GET') {
        const r = await env.DB.prepare('SELECT json FROM snapshot WHERE id = 1').first();
        return new Response(r ? r.json : '{"games":0}', { headers: { 'content-type': 'application/json', 'cache-control': 'public, max-age=3600', 'access-control-allow-origin': '*' } });
      }
      if (url.pathname === '/') return new Response('BG Sim community statistics — https://github.com/JenyaYDN/bg-sim\n');
      return new Response('not found', { status: 404 });
    } catch (e) {
      // over the free daily limits D1 throws: the app keeps the game and retries later
      return json({ ok: false, error: 'server', detail: String(e.message || e).slice(0, 200) }, 503);
    }
  },
  async scheduled(event, env, ctx) {
    ctx.waitUntil(aggregate(env));
  },
};
