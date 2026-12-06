'use strict';
// BG rating by OCR of the Hearthstone window (no memory access): the Battlegrounds lobby shows
// "Rating / NNNN" in the right column. Works for Wine on X11 and on Wayland (the game is an XWayland window;
// X11 GetImage captures it even when it is covered by other windows).
// Needs: xprop (x11-utils), ImageMagick (import + magick/convert), tesseract with the eng model.
const fs = require('fs');
const path = require('path');
const { execFile, spawn } = require('child_process');

const run = (cmd, args, { input, timeout = 15000, encoding = 'utf8' } = {}) => new Promise((resolve) => {
  const p = spawn(cmd, args, { stdio: ['pipe', 'pipe', 'ignore'] });
  const out = [];
  const t = setTimeout(() => p.kill('SIGKILL'), timeout);
  p.stdout.on('data', (d) => out.push(d));
  p.on('error', () => { clearTimeout(t); resolve(null); });
  p.on('close', (code) => {
    clearTimeout(t);
    const b = Buffer.concat(out);
    resolve(code === 0 ? (encoding ? b.toString(encoding) : b) : null);
  });
  if (input) p.stdin.end(input); else p.stdin.end();
});
const which = (c) => new Promise((r) => execFile('sh', ['-c', `command -v ${c}`], (e, o) => r(e ? null : o.trim())));

// Layout of the BG lobby at 1920x1080 (the UI scales with the window height and stays centred horizontally)
const REF_H = 1080;
const BOX = { cx: 1445 - 960, cy: 235, w: 220, h: 60 };     // the rating number
const TITLE = { cx: 742 - 960, cy: 27, w: 420, h: 44 };     // "Battlegrounds" banner (the same in Duos!)
// description under the artwork: Duos says "... Battlegrounds DUOS! Four teams enter ...", solo "Eight combatants enter ..."
const DESC = { cx: 750 - 960, cy: 850, w: 860, h: 100 };
// OCR often misreads the word itself ("DIIOS", "DU0S"): accept look-alikes, and "teams" from "Four teams enter"
const isDuos = (...texts) => /\bduo|\bd[uil1|]{1,2}[o0]s\b|\bteams?\b/i.test(texts.join(' '));

// Windows: native/win/wincap.ps1 (PowerShell, kept running) captures the Hearthstone window and reads it with Windows OCR.
// Windows OCR has no digit whitelist: letters it often confuses with digits are mapped back.
const DIGITISH = { O: '0', o: '0', D: '0', Q: '0', I: '1', l: '1', '|': '1', '!': '1', i: '1', Z: '2', z: '2', S: '5', s: '5', B: '8', g: '9', q: '9', b: '6', G: '6', T: '7' };
const toDigits = (t) => (t || '').replace(/[\s,.'`’]/g, '').split('').map((c) => DIGITISH[c] ?? c).join('');

class WinOcr {
  constructor() { this.proc = null; this.queue = []; this.buf = ''; this.error = null; }

  start() {
    const script = path.join(__dirname, '..', 'native', 'win', 'wincap.ps1');
    const p = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script],
      { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
    p.stdout.setEncoding('utf8');
    p.stdout.on('data', (d) => {
      this.buf += d;
      let i;
      while ((i = this.buf.indexOf('\n')) >= 0) {
        const line = this.buf.slice(0, i).trim(); this.buf = this.buf.slice(i + 1);
        if (!line) continue;
        const q = this.queue.shift();
        if (!q) continue;  // e.g. the start-up "no-ocr-language" notice
        clearTimeout(q.t);
        try { q.resolve(JSON.parse(line)); } catch { q.resolve({ ok: false, error: 'bad-reply' }); }
      }
    });
    const dead = () => { if (this.proc === p) this.proc = null; for (const q of this.queue.splice(0)) { clearTimeout(q.t); q.resolve({ ok: false, error: 'helper-exited' }); } };
    p.on('exit', dead); p.on('error', dead);
    p.stdin.on('error', () => {});
    this.proc = p;
  }

  request(req) {
    if (!this.proc) this.start();
    return new Promise((resolve) => {
      const q = { resolve, t: setTimeout(() => { // stuck: restart the helper
        const i = this.queue.indexOf(q); if (i >= 0) this.queue.splice(i, 1);
        if (this.proc) { this.proc.kill(); this.proc = null; }
        resolve({ ok: false, error: 'timeout' });
      }, 20000) };
      this.queue.push(q);
      this.proc.stdin.write(JSON.stringify(req) + '\n');
    });
  }

  // -> { rating, duos } or null (this.error says why)
  async read() {
    const debugDir = process.env.BGSIM_OCR_DEBUG || undefined;  // saves the window and the crops as PNG
    const r = await this.request({ refH: REF_H, debugDir, regions: [{ name: 'rating', ...BOX }, { name: 'title', ...TITLE }, { name: 'desc', ...DESC }] });
    if (!r.ok) { this.error = r.error || 'capture-failed'; return null; }
    const txt = toDigits(r.texts.rating);
    this.lastRaw = r.texts;
    if (!/^\d{3,5}$/.test(txt)) { this.error = 'not-readable'; return null; }
    this.error = null;
    return { rating: +txt, duos: isDuos(r.texts.title || '', r.texts.desc || '') };
  }
}

class OcrRating {
  constructor() {
    this.tools = null;
    this.winId = null;
    this.error = null;
    this.win = process.platform === 'win32' ? new WinOcr() : null;
  }

  async check() {
    if (this.tools) return this.tools;
    const [xprop, imp, magick, convert, tess] = await Promise.all(['xprop', 'import', 'magick', 'convert', 'tesseract'].map(which));
    if (!xprop || !imp || !(magick || convert) || !tess) {
      this.error = 'no-tools';
      return null;
    }
    this.tools = { xprop, imp, im: magick || convert };
    return this.tools;
  }

  async findWindow() {
    const t = this.tools;
    const list = await run(t.xprop, ['-root', '_NET_CLIENT_LIST']);
    if (!list) return null;
    for (const id of (list.split('#')[1] || '').split(',').map((s) => s.trim()).filter(Boolean)) {
      const cls = await run(t.xprop, ['-id', id, 'WM_CLASS']);
      if (cls && /hearthstone\.exe/i.test(cls)) return id;
    }
    return null;
  }

  async capture() {
    if (!this.winId) this.winId = await this.findWindow();
    if (!this.winId) { this.error = 'no-window'; return null; }
    let png = await run(this.tools.imp, ['-silent', '-window', this.winId, 'png:-'], { encoding: null });
    if (!png) { // window was re-created (game restarted)
      this.winId = await this.findWindow();
      if (!this.winId) { this.error = 'no-window'; return null; }
      png = await run(this.tools.imp, ['-silent', '-window', this.winId, 'png:-'], { encoding: null });
    }
    if (!png || png.length < 24 || png.readUInt32BE(12) !== 0x49484452) { this.error = 'capture-failed'; return null; }
    return { png, w: png.readUInt32BE(16), h: png.readUInt32BE(20) };
  }

  // the region cut out, grey, scaled to a fixed text size, dark text on white (optionally with a white margin)
  async prep(img, r, border, scale = 1) {
    const k = img.h / REF_H;
    const w = Math.round(r.w * k), h = Math.round(r.h * k);
    const x = Math.round(img.w / 2 + r.cx * k - w / 2), y = Math.round(r.cy * k - h / 2);
    return run(this.tools.im, ['png:-', '-crop', `${w}x${h}+${x}+${y}`, '+repage', '-colorspace', 'gray',
      '-resize', `${Math.round(300 * scale / k)}%`, '-level', '40%,90%', '-negate', ...(border ? ['-bordercolor', 'white', '-border', '30'] : []), 'png:-'],
    { input: img.png, encoding: null });
  }

  async ocr(img, r, { digits, psm = 7, border = false, scale = 1 }) {
    const prep = await this.prep(img, r, border, scale);
    if (!prep) return null;
    const args = ['stdin', 'stdout', '--psm', String(psm), '-l', 'eng'];
    if (digits) args.push('-c', 'tessedit_char_whitelist=0123456789');
    const txt = await run('tesseract', args, { input: prep });
    return txt == null ? null : txt.trim();
  }

  // number of separate dark shapes (= digits) in a region; 0 when unknown
  async glyphs(img, r) {
    const prep = await this.prep(img, r, false);
    if (!prep) return 0;
    const out = await run(this.tools.im, ['png:-', '-threshold', '50%', '-define', 'connected-components:verbose=true',
      '-define', 'connected-components:area-threshold=150', '-connected-components', '8', 'null:'], { input: prep });
    if (!out) return 0;
    return out.split('\n').slice(1).filter((l) => /gray\(0\)|srgb\(0,0,0\)|#000000/.test(l)).length;
  }

  // the rating: several tesseract modes, keep the reading whose length matches the digits counted in the image
  // (tesseract read the lobby's "471" as "4171" in line mode; single-word mode drops digits of other numbers;
  //  "4772" at full size came out as "47172"/"412" in every mode, smaller text reads right)
  async readNumber(img) {
    const n = await this.glyphs(img, BOX);
    const tries = [{ psm: 7 }, { psm: 8, border: true }, { psm: 7, border: true }, { psm: 13, border: true },
      { psm: 7, border: true, scale: 0.6 }, { psm: 7, border: true, scale: 0.4 }];
    let first = null;
    for (const t of tries) {
      const txt = (await this.ocr(img, BOX, { digits: true, ...t })) || '';
      if (!/^\d{1,5}$/.test(txt)) continue;
      if (first === null) first = txt;
      if (!n || txt.length === n) return txt;
    }
    return n ? null : first;   // digits counted but no reading agrees: better nothing than a wrong rating
  }

  // -> { rating, duos } or null (this.error says why)
  async read() {
    if (this.win) { const r = await this.win.read(); this.error = this.win.error; return r; }
    if (!(await this.check())) return null;
    const img = await this.capture();
    this.lastImg = img;   // kept for diagnostics of failed reads
    if (!img) return null;
    const txt = await this.readNumber(img);
    if (!txt) { this.error = 'not-readable'; return null; }
    const title = (await this.ocr(img, TITLE, { digits: false })) || '';
    // the description is two lines: --psm 7 (one line) returns nothing for it
    const desc = (await this.ocr(img, DESC, { digits: false, psm: 6 })) || '';
    this.error = null;
    return { rating: +txt, duos: isDuos(title, desc) };
  }
}

// Is the client on the Battlegrounds lobby screen? (LoadingScreen.log: "OnSceneLoaded() - prevMode=X currMode=BACON")
function inBgLobby(logDir) {
  if (!logDir) return false;
  let txt, fd;
  try {
    fd = fs.openSync(path.join(logDir, 'LoadingScreen.log'), 'r');
    const size = fs.fstatSync(fd).size;
    const n = Math.min(size, 64 * 1024);
    const buf = Buffer.alloc(n);
    fs.readSync(fd, buf, 0, n, size - n);
    txt = buf.toString('utf8');
  } catch { return false; } finally { if (fd !== undefined) fs.closeSync(fd); }
  const all = [...txt.matchAll(/OnSceneLoaded\(\) - prevMode=\w+ currMode=(\w+)/g)];
  return all.length > 0 && all.at(-1)[1] === 'BACON';
}

module.exports = { OcrRating, inBgLobby };
