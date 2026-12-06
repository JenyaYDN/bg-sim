'use strict';
// Windows smoke test of an INSTALLED BG Sim (used by .github/workflows/windows-test.yml):
//   node tools\win-smoke.js "<app dir>" <out dir> [<BG-Sim-windows-x64.zip>]
// Run it with a node.exe from OUTSIDE the app folder: the updater stops everything that runs from there.
// 1. starts the daemon on a spare port with a temporary data folder and saves /status, /state, /settings, /ui
// 2. simulates a few synthetic combats with the app's engine (WebAssembly on Windows) and checks the results
// 3. renders the overlay panels and every settings tab in Ukrainian and English (runtime\qt\qml.exe, grabToImage)
// 4. starts the real app with the launcher and takes a desktop screenshot with the control window open
// 5. (with the zip) in-app update: a local feed offers the zip as v9.9.9; update, restart, files replaced
// Writes results.json + PNGs to <out dir>; exits 1 when a check fails.
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const { spawn, execFileSync } = require('child_process');

const APP = path.resolve(process.argv[2]);
const OUT = path.resolve(process.argv[3] || 'out');
fs.mkdirSync(OUT, { recursive: true });
const NODE = path.join(APP, 'runtime', 'node.exe');   // the app's own node (signed) for the daemon / launcher
const UPDATE_ZIP = process.argv[4] ? path.resolve(process.argv[4]) : null;
const QML = path.join(APP, 'runtime', 'qt', 'qml.exe');
const results = { app: APP, checks: [] };
const check = (name, ok, info) => { results.checks.push({ name, ok: !!ok, info }); console.log((ok ? 'PASS ' : 'FAIL ') + name + (info ? '  ' + JSON.stringify(info) : '')); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const get = (port, p, method = 'GET') => new Promise((resolve) => {
  const r = http.request({ host: '127.0.0.1', port, path: p, method, timeout: 3000 }, (res) => {
    let d = ''; res.on('data', (c) => { d += c; }); res.on('end', () => { try { resolve(JSON.parse(d)); } catch { resolve(d || null); } });
  });
  r.on('error', () => resolve(null)); r.on('timeout', () => { r.destroy(); resolve(null); }); r.end();
});
async function waitFor(port, p, ms) {
  for (let t = 0; t < ms; t += 500) { const j = await get(port, p); if (j) return j; await sleep(500); }
  return null;
}

function minion(id, cards, atk, hp, extra = {}) {
  const c = cards.getCard(id);
  const mech = c.mechanics || [];
  return { entityId: Math.floor(Math.random() * 1e6), cardId: id, attack: atk ?? c.attack, health: hp ?? c.health, maxHealth: hp ?? c.health,
    taunt: mech.includes('TAUNT'), divineShield: mech.includes('DIVINE_SHIELD'), reborn: mech.includes('REBORN'), venomous: mech.includes('VENOMOUS'),
    windfury: mech.includes('WINDFURY'), poisonous: false, stealth: false, cleave: false, resilient: mech.includes('KEYWORD_RESILIENT'),
    scriptDataNum1: c.tags?.TAG_SCRIPT_DATA_NUM_1, scriptDataNum2: c.tags?.TAG_SCRIPT_DATA_NUM_2, enchantments: [], tags: {}, friendly: true, ...extra };
}
function side(board) {
  return { board, player: { hpLeft: 30, tavernTier: 5, heroPowers: [], trinkets: [], secrets: [], hand: [], globalInfo: {}, cardId: 'TB_BaconShop_HERO_01' } };
}

(async () => {
  const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'bgsim-test-'));
  const env = { ...process.env, BGSIM_DATA: DATA, PORT: '8799' };

  // ---- 1. daemon ----
  const daemon = spawn(NODE, ['--no-warnings', path.join(APP, 'src', 'main.js')], { cwd: APP, env, stdio: ['ignore', 'pipe', 'pipe'] });
  let dlog = ''; daemon.stdout.on('data', (d) => { dlog += d; }); daemon.stderr.on('data', (d) => { dlog += d; });
  const status = await waitFor(8799, '/status', 40000);
  check('daemon answers /status', !!status, status && status.native);
  for (const p of ['/status', '/state', '/settings', '/ui']) fs.writeFileSync(path.join(OUT, 'api' + p.replace(/\//g, '_') + '.json'), JSON.stringify(await get(8799, p), null, 1));
  const ui = await get(8799, '/ui');
  check('version reported', ui && /^v\d/.test(ui.version || ''), ui && ui.version);
  check('C++ engine available', status && status.native && status.native.available, status && status.native);
  const settings = await get(8799, '/settings');
  check('new settings present (language, showBuffs)', settings && 'language' in settings && 'showBuffs' in settings);
  daemon.kill();
  fs.writeFileSync(path.join(OUT, 'daemon.log'), dlog);

  // ---- 2. engine ----
  process.env.BGSIM_DATA = DATA;
  const { loadCards } = require(path.join(APP, 'src', 'cards'));
  const engine = require(path.join(APP, 'src', 'native', 'engine'));
  const cards = await loadCards({ allowRefresh: true });
  check('card database loaded', !!cards.getCard('CS2_120')?.name);
  check('engine backend is wasm', engine.backend() === 'wasm', engine.backend());
  const cases = [
    { name: '3/3 vs 3/3 is always a tie', me: ['CS2_120:3/3'], opp: ['CS2_120:3/3'], expect: (r) => Math.abs(r.tied - 100) < 0.01 },
    { name: 'Resilient 1/4 vs 3/3 is always a loss', me: ['BG37_005:1/4'], opp: ['CS2_120:3/3'], expect: (r) => Math.abs(r.lost - 100) < 0.01 },
    { name: 'mixed BG37 board gives sane percentages', me: ['BG37_051', 'BG37_182', 'BG37_176'], opp: ['CS2_120:6/12', 'CS2_120:6/12', 'CS2_120:6/12'],
      expect: (r) => Math.abs(r.won + r.tied + r.lost - 100) < 0.01 && r.sims > 1000 },
  ];
  const engineRows = [];
  for (const c of cases) {
    const mk = (s) => { const [id, st] = s.split(':'); const [a, h] = st ? st.split('/').map(Number) : []; return minion(id, cards, a, h); };
    const bi = { playerBoard: side(c.me.map(mk)), opponentBoard: side(c.opp.map(mk)), options: {}, gameState: { currentTurn: 10, anomalies: [] } };
    const blockers = engine.blockers(bi, cards);
    const t0 = Date.now();
    const r = await engine.run(bi, cards, { sims: 100000, threads: 2, timeMs: 3000 });
    const row = { case: c.name, won: +r.won.toFixed(2), tied: +r.tied.toFixed(2), lost: +r.lost.toFixed(2), sims: r.sims, ms: Date.now() - t0, blockers };
    engineRows.push(row);
    check('engine: ' + c.name, !blockers.length && c.expect(r), row);
  }
  results.engine = engineRows;

  // ---- 3. UI renders (offscreen grab, both languages) ----
  const appUrl = 'file:///' + APP.replace(/\\/g, '/') + '/overlay';
  const st = { inGame: true, status: 'done', combat: { meta: { index: 7, turn: 9 }, engine: 'native', done: true, actual: { result: 'won', damage: 9 },
    sim: { final: true, sims: 1840000, won: 46.3, tied: 12.1, lost: 41.6, wonLethal: 2.1, lostLethal: 0, damageWon: { avg: 8.4, p10: 5, p90: 12 }, damageLost: { avg: 7.1, p10: 3, p90: 11 }, errors: [] } },
    buffs: { spell: [5, 5], gem: [2, 3], freeRefresh: 2, undeadAtk: 6, automatons: 0, elemental: [0, 0], pirate: [0, 0], volumizer: [0, 0], beetle: [0, 0], lobster: 0, eternalKnights: 0 } };
  st.combat.sims = { native: st.combat.sim };
  const stats = { rating: 6202, session: { startedAt: new Date().toISOString(), startRating: 6150, games: 3, avgPlace: 3.3, top4: 0.67, wins: 1, ratingDelta: 52, ratingKnown: 3 },
    sessionRecent: [{ place: 1, heroName: 'Jim Raynor', delta: 78, start: new Date().toISOString() }, { place: 4, heroName: 'Artanis', delta: 3, start: new Date().toISOString() }, { place: 6, heroName: 'Sneed', delta: -29, start: new Date().toISOString() }], inGame: false };
  const peek = { place: 3, heroName: 'Sneed', hp: 21, dead: false, seen: { turn: 8, turnsAgo: 2, tier: 5, result: 'won', damage: 6,
    minions: [{ id: 'BG21_015', name: 'Dragon', atk: 14, hp: 12, kw: 'TD' }, { id: 'NO_SUCH_CARD', name: 'No art', atk: 3, hp: 5, kw: 'R' }] } };
  for (const lang of ['uk', 'en']) {
    const out = path.join(OUT, `panels-${lang}.png`).replace(/\\/g, '/');
    const q = `import QtQuick\nimport QtQuick.Window\nimport "${appUrl}" as O\nWindow {\n id: w; width: 760; height: 560; visible: true; color: "#2a2f36"\n`
      + ` Row { x: 20; y: 20; spacing: 20\n  Column { spacing: 20\n   O.PredictionPanel { lang: "${lang}"; online: true; st: ${JSON.stringify(st)} }\n`
      + `   O.BuffsPanel { lang: "${lang}"; online: true; st: ${JSON.stringify(st)} }\n`
      + `   O.PeekPanel { lang: "${lang}"; hover: ${JSON.stringify(peek)} } }\n`
      + `  O.StatsPanel { lang: "${lang}"; online: true; forceShow: true; view: "session"; st: ${JSON.stringify(stats)} } }\n`
      + ` Timer { interval: 1500; running: true; onTriggered: w.contentItem.grabToImage(function (r) { r.saveToFile("${out}"); Qt.quit() }) }\n}\n`;
    const f = path.join(OUT, `panels-${lang}.qml`); fs.writeFileSync(f, q);
    try { execFileSync(QML, [f], { timeout: 60000, stdio: 'pipe' }); } catch (e) { results['qmlError_' + lang] = String(e.stderr || e.message); }
    check(`panels render (${lang})`, fs.existsSync(out));

    const cw = path.join(OUT, `settings-${lang}`).replace(/\\/g, '/');
    const s2 = `import QtQuick\nimport "${appUrl}" as O\nItem {\n id: r\n property var mock: QtObject {\n`
      + `  property var settings: ({ showPrediction: true, showStats: true, showBuffs: true, language: "${lang}", statsView: "auto", panelsOnlyWhenHsActive: true, useNative: true, maxSims: 200000, ratingSource: "ocr", threads: 4 })\n`
      + `  property string lang: "${lang}"; property bool edit: false; property bool hasFs: false; property var ratingSources: ["ocr", "off"]; property string versionText: ${JSON.stringify(ui && ui.version || '')}\n`
      + `  function get(u, cb) { cb(${JSON.stringify(status)}) }\n  function setSetting(k, v) {} function setEdit(v) {} function defaults() {} function save() {} function quit() {}\n }\n`
      + ` property var win: O.ControlWindow { app: r.mock }\n property int i: 0\n`
      + ` property var t: Timer { interval: 1500; running: true; repeat: true; onTriggered: r.win.contentItem.children[0].grabToImage(function (g) { g.saveToFile("${cw}-" + r.i + ".png"); r.i++; if (r.i > 3) Qt.quit(); else r.win.tabIndex = r.i }) }\n}\n`;
    const f2 = path.join(OUT, `settings-${lang}.qml`); fs.writeFileSync(f2, s2);
    try { execFileSync(QML, [f2], { timeout: 60000, stdio: 'pipe' }); } catch (e) { results['qmlSettingsError_' + lang] = String(e.stderr || e.message); }
    check(`settings tabs render (${lang})`, [0, 1, 2, 3].every((i) => fs.existsSync(`${cw}-${i}.png`)));
  }

  // ---- 4. the real app: launcher, control window, desktop screenshot ----
  const appEnv = { ...process.env, BGSIM_DATA: DATA }; delete appEnv.PORT;
  spawn(NODE, [path.join(APP, 'src', 'launcher.js')], { cwd: APP, env: appEnv, detached: true, stdio: 'ignore' }).unref();
  const live = await waitFor(8787, '/status', 60000);
  check('launcher starts the app (daemon on 8787)', !!live);
  await get(8787, '/ui/show', 'POST');
  await sleep(8000);
  const shot = path.join(OUT, 'desktop.png');
  try {
    execFileSync('powershell.exe', ['-NoProfile', '-Command',
      'Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $b=[System.Windows.Forms.Screen]::PrimaryScreen.Bounds;'
      + '$bmp=New-Object System.Drawing.Bitmap $b.Width,$b.Height; $g=[System.Drawing.Graphics]::FromImage($bmp);'
      + `$g.CopyFromScreen($b.Location,[System.Drawing.Point]::Empty,$b.Size); $bmp.Save('${shot}')`], { timeout: 30000 });
  } catch (e) { results.screenshotError = String(e.message); }
  check('desktop screenshot taken', fs.existsSync(shot));
  try {
    const procs = execFileSync('tasklist', ['/FI', 'IMAGENAME eq qml.exe'], { encoding: 'utf8' });
    check('overlay process (qml.exe) running', /qml\.exe/i.test(procs));
  } catch {}
  // leaderboard hover helper: wincap.ps1 {"cmd":"cursor"} against the overlay's window (no Hearthstone on the runner)
  try {
    const out = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(APP, 'native', 'win', 'wincap.ps1')],
      { input: JSON.stringify({ cmd: 'cursor', process: 'qml' }) + '\n' + JSON.stringify({ cmd: 'cursor' }) + '\n', encoding: 'utf8', timeout: 60000 });
    const rows = out.split('\n').map((l) => l.trim()).filter((l) => l.startsWith('{')).map((l) => JSON.parse(l)).filter((r) => 'w' in r || r.error === 'no-window');
    results.cursor = rows;
    check('wincap cursor: position relative to a window', rows[0] && rows[0].ok && rows[0].w > 0 && Number.isInteger(rows[0].x), rows[0]);
    check('wincap cursor: no Hearthstone -> no-window', rows[1] && !rows[1].ok && rows[1].error === 'no-window', rows[1]);
  } catch (e) { check('wincap cursor', false, String(e.message)); }
  // opt-in memory reader (native/win/hsmem.ps1 compiles native/win/hsmem.cs): --selftest scans this very process, so it proves that
  // Defender/AMSI let the C# compile and that region enumeration + ReadProcessMemory work; no Hearthstone -> not-running
  const hsmem = (args) => JSON.parse(execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(APP, 'native', 'win', 'hsmem.ps1'), ...args],
    { encoding: 'utf8', timeout: 120000 }).trim().split('\n').pop());
  try {
    const st = hsmem(['--selftest']);
    check('hsmem selftest: compiles, finds its own marker in memory', st.selftest === true && st.found >= 1, st);
  } catch (e) { check('hsmem selftest', false, String(e.message)); }
  try {
    const nr = hsmem([]);
    check('hsmem: no Hearthstone -> not-running', nr.error === 'not-running', nr);
  } catch (e) { check('hsmem not-running', false, String(e.message)); }
  await get(8787, '/quit', 'POST');
  for (let t = 0; t < 20 && await get(8787, '/status'); t++) await sleep(500);

  // ---- 5. in-app update from a local feed ----
  if (UPDATE_ZIP) {
    const zipBuf = fs.readFileSync(UPDATE_ZIP);
    const sha = crypto.createHash('sha256').update(zipBuf).digest('hex');
    const feed = { tag_name: 'v9.9.9', html_url: 'http://127.0.0.1:8898/', assets: [{ name: 'BG-Sim-windows-x64.zip', size: zipBuf.length,
      digest: 'sha256:' + sha, browser_download_url: 'http://127.0.0.1:8898/pkg.zip' }] };
    const srv = http.createServer((req, res) => {
      if (req.url === '/latest.json') { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(feed)); }
      else if (req.url === '/pkg.zip') { res.writeHead(200, { 'content-length': zipBuf.length }); res.end(zipBuf); }
      else { res.writeHead(404); res.end(); }
    }).listen(8898, '127.0.0.1');
    const readme = path.join(APP, 'README.txt');
    fs.writeFileSync(readme, 'TAMPERED');
    spawn(NODE, [path.join(APP, 'src', 'launcher.js')], { cwd: APP, env: { ...appEnv, BGSIM_UPDATE_FEED: 'http://127.0.0.1:8898/latest.json' }, detached: true, stdio: 'ignore' }).unref();
    const s1 = await waitFor(8787, '/status', 60000);
    const u = s1 && await get(8787, '/update/check', 'POST');
    check('update: v9.9.9 offered, this build can update itself', u && u.available && u.supported, u);
    const t0 = Date.now();
    await get(8787, '/update/install', 'POST');
    let down = false, back = null;
    const timeline = [];
    for (let t = 0; t < 480; t++) {
      const j = await get(8787, '/status');
      if (!j) down = true;
      else if (down && j.startedAt !== s1.startedAt) { back = j; break; }
      if (!down && t % 4 === 0) timeline.push(await get(8787, '/update'));
      await sleep(500);
    }
    results.updateTimeline = timeline;
    check('update: app stopped and started again', down && !!back, { seconds: Math.round((Date.now() - t0) / 1000) });
    check('update: files replaced (README.txt restored)', fs.readFileSync(readme, 'utf8') !== 'TAMPERED');
    let ulog = ''; try { ulog = fs.readFileSync(path.join(DATA, 'update.log'), 'utf8'); } catch {}
    results.updateLog = ulog;
    check('update: log says installed (checksum verified)', /update installed/.test(ulog) && /verified/.test(ulog));
    if (back) {
      await get(8787, '/ui/show', 'POST'); await sleep(5000);
      const shot2 = path.join(OUT, 'desktop-after-update.png');
      try {
        execFileSync('powershell.exe', ['-NoProfile', '-Command',
          'Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $b=[System.Windows.Forms.Screen]::PrimaryScreen.Bounds;'
          + '$bmp=New-Object System.Drawing.Bitmap $b.Width,$b.Height; $g=[System.Drawing.Graphics]::FromImage($bmp);'
          + `$g.CopyFromScreen($b.Location,[System.Drawing.Point]::Empty,$b.Size); $bmp.Save('${shot2}')`], { timeout: 30000 });
      } catch {}
      await get(8787, '/quit', 'POST');
    }
    srv.close();
    for (const f of fs.readdirSync(DATA)) if (/\.log$/.test(f)) fs.copyFileSync(path.join(DATA, f), path.join(OUT, 'data-' + f));
    try { results.helperProcs = execFileSync('powershell.exe', ['-NoProfile', '-Command', 'Get-Process powershell,node,qml -ErrorAction SilentlyContinue | Select-Object Id,ProcessName,Path | Format-Table -AutoSize | Out-String -Width 300'], { encoding: 'utf8' }); } catch {}
  }

  fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify(results, null, 1));
  const failed = results.checks.filter((c) => !c.ok);
  console.log(`\n${results.checks.length - failed.length}/${results.checks.length} checks passed`);
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error(e); fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify({ ...results, crash: String(e.stack) }, null, 1)); process.exit(1); });
