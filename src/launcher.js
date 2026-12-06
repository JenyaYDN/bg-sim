'use strict';
// Windows launcher of the packaged BG Sim: `runtime\node.exe src\launcher.js` (what the shortcuts run).
// Only signed programs are started (node.exe, Qt's qml.exe), so it works with Smart App Control on.
//   - already running: brings the control window back
//   - otherwise: starts the overlay (qml.exe) and the daemon (hidden; quits when the overlay is gone), then exits
//   - zip copy, first start: creates Desktop + Start menu shortcuts (the installer makes its own)
// Data: %LOCALAPPDATA%\BG Sim (the app folder may be in Program Files, not writable).
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { spawn, execFileSync } = require('child_process');

const APP = path.resolve(__dirname, '..');
const NODE = process.execPath;
const QML = [path.join(APP, 'runtime', 'qt', 'qml.exe')].find((p) => fs.existsSync(p)) || 'qml';
const DATA = process.env.BGSIM_DATA || path.join(process.env.LOCALAPPDATA || os.homedir(), 'BG Sim');
fs.mkdirSync(DATA, { recursive: true });

const req = (method, p) => new Promise((resolve) => {
  const r = http.request({ host: '127.0.0.1', port: 8787, path: p, method, timeout: 1000 }, (res) => { res.resume(); resolve(res.statusCode === 200); });
  r.on('error', () => resolve(false));
  r.on('timeout', () => { r.destroy(); resolve(false); });
  r.end();
});

// .lnk files via the Windows Script Host COM object (an inline command for the signed powershell.exe, no script file)
function makeShortcut(lnk, desc) {
  const q = (s) => "'" + s.replace(/'/g, "''") + "'";
  const icon = fs.existsSync(path.join(APP, 'bgsim.ico')) ? path.join(APP, 'bgsim.ico') : NODE;
  const ps = `$s=(New-Object -ComObject WScript.Shell).CreateShortcut(${q(lnk)});$s.TargetPath=${q(NODE)};`
    + `$s.Arguments=${q('"' + path.join(APP, 'src', 'launcher.js') + '"')};$s.WorkingDirectory=${q(APP)};$s.WindowStyle=7;`
    + `$s.IconLocation=${q(icon + ',0')};$s.Description=${q(desc)};$s.Save()`;
  execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { windowsHide: true, stdio: 'ignore' });
}

// Files unpacked from a downloaded zip carry the "from the web" mark (Zone.Identifier stream). Smart App Control then
// blocks shortcuts that point at them. Remove the mark from our own files (no-op when there is none).
function unblockSelf() {
  const walk = (d) => {
    let n = 0;
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) n += walk(p);
      else { try { fs.unlinkSync(p + ':Zone.Identifier'); n++; } catch {} }
    }
    return n;
  };
  try { return walk(APP); } catch { return 0; }
}

function firstRunShortcuts() {
  if (fs.existsSync(path.join(APP, 'unins000.exe'))) return;           // installed by setup.exe: it made the shortcuts
  const marker = path.join(DATA, 'shortcuts-' + Buffer.from(APP).toString('hex').slice(-40) + '.done');
  if (fs.existsSync(marker)) return;
  try {
    const desk = path.join(os.homedir(), 'Desktop');
    const start = path.join(process.env.APPDATA || '', 'Microsoft', 'Windows', 'Start Menu', 'Programs');
    if (fs.existsSync(desk)) makeShortcut(path.join(desk, 'BG Sim.lnk'), 'BG Sim — прогноз боїв Hearthstone Battlegrounds');
    if (fs.existsSync(start)) makeShortcut(path.join(start, 'BG Sim.lnk'), 'BG Sim — прогноз боїв Hearthstone Battlegrounds');
    fs.writeFileSync(marker, APP);
  } catch (e) { fs.appendFileSync(path.join(DATA, 'run.log'), `[launcher] shortcuts failed: ${e.message}\n`); }
}

(async () => {
  if (process.argv.includes('--quit')) {  // used by the uninstaller
    if (await req('POST', '/quit')) await new Promise((r) => setTimeout(r, 2000));
    return;
  }
  if (await req('GET', '/state')) { await req('POST', '/ui/show'); return; }
  const unblocked = unblockSelf();
  if (unblocked) fs.appendFileSync(path.join(DATA, 'launcher.log'), `[launcher] removed the web mark from ${unblocked} files\n`);
  firstRunShortcuts();
  const log = (name) => fs.openSync(path.join(DATA, name), 'w');
  const env = { ...process.env, BGSIM_DATA: DATA, QT_FORCE_STDERR_LOGGING: '1' };
  // the overlay's taskbar icon is replaced by the daemon (native/win/wincap.ps1, WM_SETICON): qml.exe must stay unmodified
  const overlay = spawn(QML, ['-S', 'windows', path.join(APP, 'overlay', 'main.qml')],
    { cwd: APP, env, detached: true, stdio: ['ignore', log('overlay.log'), log('overlay.err.log')] });
  overlay.unref();
  const daemon = spawn(NODE, ['--no-warnings', path.join(APP, 'src', 'main.js')],
    { cwd: APP, env: { ...env, BGSIM_OVERLAY_PID: String(overlay.pid) }, detached: true, windowsHide: true,
      stdio: ['ignore', log('run.log'), log('run.err.log')] });
  daemon.unref();
})();
