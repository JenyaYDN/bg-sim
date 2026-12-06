'use strict';
// Windows update helper. The daemon copies node.exe and this file to a temp folder and starts it there (so nothing
// it runs is locked inside the app folder), then quits. Only signed programs run: node.exe, tar.exe, robocopy.exe,
// powershell.exe (one short plain command) — Smart App Control is happy, and nothing is an encoded command.
//   node update-helper.js <app dir> <zip> <log> <daemon pid>
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, spawnSync } = require('child_process');

const [, , APP, ZIP, LOG, PID] = process.argv;
const log = (m) => { try { fs.appendFileSync(LOG, `${new Date().toISOString()} helper: ${m}\n`); } catch {} };
const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const SYS = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32');
const run = (exe, args, opts = {}) => spawnSync(exe, args, { windowsHide: true, encoding: 'utf8', ...opts });

function install() {
  for (let i = 0; i < 60 && alive(+PID); i++) sleep(500);
  // whatever still runs from the app folder (overlay, OCR helper) must go before its files are replaced
  run(path.join(SYS, 'WindowsPowerShell', 'v1.0', 'powershell.exe'), ['-NoProfile', '-NonInteractive', '-Command',
    'Get-Process | Where-Object { $_.Path -and $_.Path.StartsWith($env:BGSIM_APP, [StringComparison]::OrdinalIgnoreCase) } | Stop-Process -Force -ErrorAction SilentlyContinue'],
  { env: { ...process.env, BGSIM_APP: APP } });
  sleep(800);
  log('BG Sim stopped, extracting');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bgsim-update-'));
  let r = run(path.join(SYS, 'tar.exe'), ['-xf', ZIP, '-C', tmp]);
  if (r.status !== 0) {  // tar.exe ships with Windows 10 1803+; older systems: .NET's ZipFile
    log(`tar failed (${r.status ?? r.error?.message}), trying ZipFile`);
    r = run(path.join(SYS, 'WindowsPowerShell', 'v1.0', 'powershell.exe'), ['-NoProfile', '-NonInteractive', '-Command',
      'Add-Type -AssemblyName System.IO.Compression.FileSystem; [System.IO.Compression.ZipFile]::ExtractToDirectory($env:BGSIM_ZIP, $env:BGSIM_TMP)'],
    { env: { ...process.env, BGSIM_ZIP: ZIP, BGSIM_TMP: tmp } });
    if (r.status !== 0) throw new Error('extract failed: ' + (r.stderr || r.error?.message || r.status));
  }
  const dir = fs.readdirSync(tmp, { withFileTypes: true }).find((d) => d.isDirectory());
  if (!dir) throw new Error('the package holds no folder');
  // the old program (not data\) is copied aside first: a copy that fails halfway puts it back instead of mixing versions
  const copy = (from, to, ...extra) => run(path.join(SYS, 'robocopy.exe'), [from, to, '/E', '/R:5', '/W:1', '/NFL', '/NDL', '/NJH', '/NJS', '/NP', ...extra]);
  const failed = (x) => x.status === null || x.status >= 8;
  const bak = fs.mkdtempSync(path.join(os.tmpdir(), 'bgsim-old-'));
  log('backing up');
  r = copy(APP, bak, '/XD', path.join(APP, 'data'));
  if (failed(r)) throw new Error(`backup failed, nothing changed: robocopy exit ${r.status}`);
  log('copying');
  r = copy(path.join(tmp, dir.name), APP);
  if (failed(r)) {
    const back = copy(bak, APP);
    if (!failed(back)) fs.rmSync(bak, { recursive: true, force: true });  // kept only when the restore failed
    throw new Error(`robocopy exit ${r.status}: ${(r.stdout || '').trim().slice(-400)}; old version ${failed(back) ? 'NOT restored' : 'restored'}`);
  }
  fs.rmSync(bak, { recursive: true, force: true });
  fs.rmSync(tmp, { recursive: true, force: true });
  try { fs.unlinkSync(ZIP); } catch {}
  log('update installed');
}

log(`started (pid ${process.pid})`);
try { install(); } catch (e) { log('update failed: ' + (e.stack || e.message)); }
spawn(path.join(APP, 'runtime', 'node.exe'), [path.join(APP, 'src', 'launcher.js')],
  { cwd: APP, detached: true, stdio: 'ignore', windowsHide: true }).unref();
log('BG Sim started');
