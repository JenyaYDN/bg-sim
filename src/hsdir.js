'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const ok = (d) => { try { return fs.statSync(path.join(d, 'Hearthstone.exe')).isFile() || fs.statSync(path.join(d, 'Logs')).isDirectory(); } catch { return false; } };

// Windows: the Battle.net uninstall entry knows the install folder; then the usual locations
function findHsDirWindows() {
  const cands = [];
  for (const key of ['HKLM\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Hearthstone',
    'HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Hearthstone']) {
    try {
      const out = execFileSync('reg', ['query', key, '/v', 'InstallLocation'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });
      const m = /InstallLocation\s+REG_\w+\s+(.+)/.exec(out);
      if (m) cands.push(m[1].trim());
    } catch {}
  }
  for (const drive of ['C:', 'D:', 'E:', 'F:']) {
    cands.push(`${drive}\\Program Files (x86)\\Hearthstone`, `${drive}\\Program Files\\Hearthstone`, `${drive}\\Games\\Hearthstone`, `${drive}\\Hearthstone`);
  }
  return cands.find(ok) || null;
}

// Hearthstone install folder inside a Wine prefix (Lutris / Bottles / Steam / plain Wine)
function findHsDir() {
  if (process.platform === 'win32') return findHsDirWindows();
  const home = os.homedir();
  const hs = 'drive_c/Program Files (x86)/Hearthstone';
  const cands = [path.join(home, 'Games/battlenet', hs), path.join(home, 'Games/battle-net', hs), path.join(home, 'Games/hearthstone', hs),
    path.join(home, '.wine', hs)];
  const scan = (root, depth, suffix) => { // <root>/<*>{depth}/<suffix>
    let dirs = [root];
    for (let i = 0; i < depth; i++) dirs = dirs.flatMap((d) => { try { return fs.readdirSync(d).map((x) => path.join(d, x)); } catch { return []; } });
    for (const d of dirs) cands.push(path.join(d, suffix));
  };
  scan(path.join(home, 'Games'), 1, hs);
  scan(path.join(home, '.local/share/bottles/bottles'), 1, hs);
  scan(path.join(home, '.var/app/com.usebottles.bottles/data/bottles/bottles'), 1, hs);
  scan(path.join(home, '.local/share/Steam/steamapps/compatdata'), 1, 'pfx/' + hs);
  scan(path.join(home, '.steam/steam/steamapps/compatdata'), 1, 'pfx/' + hs);
  return cands.find(ok) || null;
}

// Windows: make sure %LOCALAPPDATA%\Blizzard\Hearthstone\log.config has [Power] (verbose) and [LoadingScreen] logging.
// Only those two sections are touched; everything else in the file is kept. Returns true if the file was changed
// (Hearthstone reads it at start: a running game must be restarted).
const LOG_SECTIONS = {
  Power: { LogLevel: '1', FilePrinting: 'True', ConsolePrinting: 'False', ScreenPrinting: 'False', Verbose: 'True' },
  LoadingScreen: { LogLevel: '1', FilePrinting: 'True', ConsolePrinting: 'False', ScreenPrinting: 'False', Verbose: 'False' },
};
function ensureLogConfigWindows() {
  if (process.platform !== 'win32' || !process.env.LOCALAPPDATA) return false;
  const dir = path.join(process.env.LOCALAPPDATA, 'Blizzard', 'Hearthstone');
  const file = path.join(dir, 'log.config');
  let text = '';
  try { text = fs.readFileSync(file, 'utf8'); } catch {}
  const lines = text.split(/\r?\n/);
  const sections = new Map(); // name -> { start, end } line range of its body
  let cur = null;
  lines.forEach((l, i) => {
    const m = /^\s*\[(.+?)\]\s*$/.exec(l);
    if (m) { cur = { start: i + 1, end: i + 1 }; sections.set(m[1], cur); } else if (cur && l.trim()) cur.end = i + 1;
  });
  const sectionOk = (name) => {
    const s = sections.get(name);
    if (!s) return false;
    const kv = {};
    for (const l of lines.slice(s.start, s.end)) { const m = /^\s*(\w+)\s*=\s*(.*?)\s*$/.exec(l); if (m) kv[m[1]] = m[2]; }
    return Object.entries(LOG_SECTIONS[name]).every(([k, v]) => (k === 'ConsolePrinting' || k === 'ScreenPrinting' || (name === 'LoadingScreen' && k === 'Verbose')) || String(kv[k]).toLowerCase() === v.toLowerCase());
  };
  if (sectionOk('Power') && sectionOk('LoadingScreen')) return false;
  // rebuild: drop our two sections, append correct ones
  const out = [];
  let skip = false;
  for (const l of lines) {
    const m = /^\s*\[(.+?)\]\s*$/.exec(l);
    if (m) skip = m[1] in LOG_SECTIONS;
    if (!skip) out.push(l);
  }
  while (out.length && !out[out.length - 1].trim()) out.pop();
  for (const [name, kv] of Object.entries(LOG_SECTIONS)) {
    out.push(`[${name}]`);
    for (const [k, v] of Object.entries(kv)) out.push(`${k}=${v}`);
  }
  fs.mkdirSync(dir, { recursive: true });
  if (text) { try { fs.copyFileSync(file, file + '.bgsim-backup'); } catch {} }
  fs.writeFileSync(file, out.join('\r\n') + '\r\n');
  return true;
}

module.exports = { findHsDir, ensureLogConfigWindows };
