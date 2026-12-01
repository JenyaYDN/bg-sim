'use strict';
// In-app updater. Checks the latest GitHub release, downloads the package for this platform, verifies its SHA-256
// (the asset digest GitHub publishes), then a detached helper waits for BG Sim to exit, copies the new files over the
// app folder and starts BG Sim again:
//   Windows: powershell.exe with an inline (encoded) command — only signed programs run, so Smart App Control is happy;
//            the zip holds only signed executables (node.exe, qml.exe). User data lives in %LOCALAPPDATA%\BG Sim.
//   Linux:   bash; the tarball has no data/ folder, so the user's data/ stays as it is.
// Only packaged builds update themselves (they have no tools/ folder); a dev tree or a source clone never does.
// BGSIM_UPDATE_FEED overrides the release URL (tests: a local JSON in the GitHub release format).
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const https = require('https');
const crypto = require('crypto');
const { spawn } = require('child_process');
const { VERSION } = require('./version');

const REPO = 'JenyaYDN/bg-sim';
const APP = path.resolve(__dirname, '..');
const IS_WIN = process.platform === 'win32';
const ASSET = IS_WIN ? 'BG-Sim-windows-x64.zip' : 'bg-sim-linux-x64.tar.gz';
const FEED = process.env.BGSIM_UPDATE_FEED || `https://api.github.com/repos/${REPO}/releases/latest`;
const PACKAGED = !fs.existsSync(path.join(APP, 'tools'));
const UA = { 'User-Agent': 'bg-sim-updater' };

const st = {
  current: VERSION, latest: null, available: false, supported: PACKAGED && (IS_WIN || process.platform === 'linux'),
  state: 'idle',      // idle | checking | downloading | installing | error
  progress: 0, error: null, checkedAt: null, notesUrl: null,
};
let release = null;

const cmp = (a, b) => {
  const pa = String(a).replace(/^v/, '').split('.').map((x) => parseInt(x, 10) || 0);
  const pb = String(b).replace(/^v/, '').split('.').map((x) => parseInt(x, 10) || 0);
  for (let i = 0; i < 3; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
  return 0;
};

// GET with redirects (GitHub asset downloads redirect to a CDN); onData gets each chunk
function request(url, headers, onResponse, depth = 0) {
  return new Promise((resolve, reject) => {
    const mod = url.startsWith('https:') ? https : http;
    const r = mod.get(url, { headers: { ...UA, ...headers }, timeout: 30000 }, (res) => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location && depth < 5) {
        res.resume();
        return resolve(request(new URL(res.headers.location, url).toString(), headers, onResponse, depth + 1));
      }
      if (res.statusCode !== 200) { res.resume(); return reject(new Error('HTTP ' + res.statusCode)); }
      onResponse(res, resolve, reject);
    });
    r.on('timeout', () => r.destroy(new Error('timeout')));
    r.on('error', reject);
  });
}
const getJson = (url) => request(url, { Accept: 'application/vnd.github+json' }, (res, resolve, reject) => {
  let d = ''; res.setEncoding('utf8'); res.on('data', (c) => { d += c; });
  res.on('end', () => { try { resolve(JSON.parse(d)); } catch (e) { reject(e); } });
});

async function check() {
  if (st.state === 'downloading' || st.state === 'installing') return st;
  st.state = 'checking'; st.error = null;
  try {
    const rel = await getJson(FEED);
    const asset = (rel.assets || []).find((a) => a.name === ASSET);
    release = { tag: rel.tag_name, asset };
    st.latest = rel.tag_name || null;
    st.notesUrl = rel.html_url || null;
    st.available = !!asset && cmp(rel.tag_name, VERSION) > 0;
    st.state = 'idle';
  } catch (e) {
    st.state = 'error'; st.error = 'check: ' + e.message;
  }
  st.checkedAt = new Date().toISOString();
  return st;
}

function download(asset, file) {
  return request(asset.browser_download_url, { Accept: 'application/octet-stream' }, (res, resolve, reject) => {
    const total = +res.headers['content-length'] || asset.size || 0;
    const hash = crypto.createHash('sha256');
    const out = fs.createWriteStream(file);
    let got = 0;
    res.on('data', (c) => { got += c.length; hash.update(c); if (total) st.progress = Math.min(99, Math.round((100 * got) / total)); });
    res.pipe(out);
    out.on('finish', () => resolve(hash.digest('hex')));
    res.on('error', reject); out.on('error', reject);
  });
}

const q = (s) => "'" + String(s).replace(/'/g, "''") + "'";            // PowerShell single-quoted literal
const sh = (s) => "'" + String(s).replace(/'/g, "'\\''") + "'";        // POSIX single-quoted literal

// Windows: wait for the daemon, stop whatever still runs from the app folder (overlay, OCR helper), copy, relaunch
function windowsHelper(file, log) {
  const ps = [
    "$ErrorActionPreference = 'Stop'",
    `$app = ${q(APP)}; $zip = ${q(file)}; $log = ${q(log)}`,
    'try {',
    `  for ($i = 0; $i -lt 60 -and (Get-Process -Id ${process.pid} -ErrorAction SilentlyContinue); $i++) { Start-Sleep -Milliseconds 500 }`,
    "  Get-Process | Where-Object { $_.Path -and $_.Path.StartsWith($app, [StringComparison]::OrdinalIgnoreCase) } | Stop-Process -Force -ErrorAction SilentlyContinue",
    '  Start-Sleep -Milliseconds 800',
    "  Add-Content -LiteralPath $log ((Get-Date -Format s) + ' helper: BG Sim stopped, extracting')",
    "  $tmp = Join-Path $env:TEMP ('bgsim-update-' + [guid]::NewGuid())",
    // .NET's ZipFile is fast; Expand-Archive (PowerShell 5.1) takes minutes for node_modules' thousands of files
    "  try { Add-Type -AssemblyName System.IO.Compression.FileSystem; [System.IO.Compression.ZipFile]::ExtractToDirectory($zip, $tmp) }",
    '  catch { Expand-Archive -LiteralPath $zip -DestinationPath $tmp -Force }',
    "  Add-Content -LiteralPath $log ((Get-Date -Format s) + ' helper: copying')",
    '  $src = (Get-ChildItem -LiteralPath $tmp -Directory | Select-Object -First 1).FullName',
    '  robocopy $src $app /E /R:5 /W:1 /NFL /NDL /NJH /NJS /NP | Out-Null',
    "  if ($LASTEXITCODE -ge 8) { throw ('robocopy exit ' + $LASTEXITCODE) }",
    '  Remove-Item -LiteralPath $tmp -Recurse -Force; Remove-Item -LiteralPath $zip -Force',
    "  Add-Content -LiteralPath $log ((Get-Date -Format s) + ' update installed')",
    "} catch { Add-Content -LiteralPath $log ((Get-Date -Format s) + ' update failed: ' + ($_ | Out-String)) }",
    "Start-Process -FilePath (Join-Path $app 'runtime\\node.exe') -ArgumentList ('\"' + (Join-Path $app 'src\\launcher.js') + '\"') -WorkingDirectory $app",
  ].join('\n');
  const enc = Buffer.from(ps, 'utf16le').toString('base64');
  spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-EncodedCommand', enc],
    { detached: true, stdio: 'ignore', windowsHide: true }).unref();
}

// Linux: wait for the daemon AND run.sh (bash must not read a run.sh that is being replaced), copy, relaunch
function linuxHelper(file, log) {
  const script = [
    `app=${sh(APP)}; file=${sh(file)}; log=${sh(log)}`,
    `for p in ${process.pid} ${process.ppid}; do for i in $(seq 1 60); do kill -0 $p 2>/dev/null || break; sleep 0.5; done; done`,
    'sleep 1',
    '{ tmp=$(mktemp -d) && tar -xzf "$file" -C "$tmp" && src=$(find "$tmp" -mindepth 1 -maxdepth 1 -type d | head -1) \\',
    '  && cp -a "$src"/. "$app"/ && rm -rf "$tmp" "$file" && echo "$(date -Is) update installed"; } >> "$log" 2>&1 \\',
    '  || echo "$(date -Is) update failed" >> "$log"',
    'cd "$app" && ./launch.sh >/dev/null 2>&1',
  ].join('\n');
  spawn('bash', ['-c', script], { detached: true, stdio: 'ignore' }).unref();
}

// download + verify + hand over to the helper; `exit` stops BG Sim (the daemon's bye())
async function install(exit, dataDir) {
  if (!st.supported) throw new Error('this build does not update itself');
  if (st.state === 'downloading' || st.state === 'installing') return st;
  if (!release || !st.available) await check();
  if (!st.available || !release?.asset) throw new Error('no update');
  const asset = release.asset;
  const file = path.join(os.tmpdir(), `bg-sim-update-${release.tag}${IS_WIN ? '.zip' : '.tar.gz'}`);
  st.state = 'downloading'; st.progress = 0; st.error = null;
  (async () => {
    try {
      const sha = await download(asset, file);
      const want = /^sha256:([0-9a-f]{64})$/i.exec(asset.digest || '');
      if (want && want[1].toLowerCase() !== sha) throw new Error('checksum mismatch');
      st.progress = 100; st.state = 'installing';
      const log = path.join(dataDir, 'update.log');
      fs.appendFileSync(log, `${new Date().toISOString()} updating ${VERSION} -> ${release.tag} (${asset.name}, sha256 ${sha}${want ? ' verified' : ''})\n`);
      if (IS_WIN) windowsHelper(file, log); else linuxHelper(file, log);
      setTimeout(exit, 1500);  // let the UI show "installing" before everything closes
    } catch (e) {
      st.state = 'error'; st.error = e.message;
      console.error('[bg-sim] update failed:', e.stack || e.message);
      try { fs.appendFileSync(path.join(dataDir, 'update.log'), `${new Date().toISOString()} update failed: ${e.stack || e.message}\n`); } catch {}
      try { fs.unlinkSync(file); } catch {}
    }
  })();
  return st;
}

const status = () => ({ ...st });
module.exports = { check, install, status, cmp, PACKAGED };
