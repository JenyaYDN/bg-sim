'use strict';
// Mouse position over the game, for the leaderboard hover (last seen opponent boards).
// Linux: native/linux/xcursor (XQueryPointer on X11 / XWayland: Hearthstone under Wine is an X11 window). Read-only.
// Windows: the native/win/wincap.ps1 helper that already runs for the OCR ({"cmd":"cursor"}: GetCursorPos relative to
// Hearthstone's client area, so a windowed game works too).
// pos = { x, y, w, h }: the pointer in the game's coordinates and the size of that area.
// Started only while needed (start/stop); without the helper or an X display it just reports nothing.
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const BIN = path.join(__dirname, '..', 'native', 'linux', 'xcursor');

class Pointer {
  constructor(win = null) { this.win = win; this.proc = null; this.pos = null; this.retryAt = 0; }

  available() {
    if (this.win) return true;
    return process.platform === 'linux' && !!process.env.DISPLAY && fs.existsSync(BIN);
  }

  start() {
    if (this.proc || !this.available() || Date.now() < this.retryAt) return;
    if (this.win) return this.startWin();
    let p;
    try { p = spawn(BIN, ['40'], { stdio: ['ignore', 'pipe', 'ignore'] }); } catch { this.retryAt = Date.now() + 30000; return; }
    this.proc = p;
    let buf = '';
    p.stdout.on('data', (d) => {
      buf += d;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const [x, y, w, h] = buf.slice(0, i).split(' ').map(Number);
        buf = buf.slice(i + 1);
        if (h > 0) this.pos = { x, y, w, h };
      }
    });
    p.on('error', () => {});
    p.on('exit', () => { if (this.proc === p) { this.proc = null; this.pos = null; this.retryAt = Date.now() + 10000; } });
    if (!Pointer.hooked) { Pointer.hooked = true; process.on('exit', () => { try { this.proc && this.proc.kill(); } catch {} }); }
  }

  // Windows: ask the helper ~20 times a second (one request at a time; it answers in a few ms)
  startWin() {
    let busy = false;
    const timer = setInterval(async () => {
      if (busy) return;
      busy = true;
      try {
        const r = await this.win.request({ cmd: 'cursor' });
        if (this.proc !== timer) return;
        this.pos = r && r.ok && r.h > 0 ? { x: r.x, y: r.y, w: r.w, h: r.h } : null;
      } finally { busy = false; }
    }, 50);
    timer.kill = () => clearInterval(timer);
    this.proc = timer;
  }

  stop() {
    if (!this.proc) return;
    const p = this.proc;
    this.proc = null; this.pos = null;
    try { p.kill(); } catch {}
  }
}

// Which leaderboard slot (place 1..8, top to bottom) the pointer is on, or 0.
// Measured at 1920x1080: hero icons x 235–360, the first slot starts at y 160, slots are 94 px apart.
// The game draws a centred 16:9 board, so x is counted from its left edge and everything scales with the height.
function leaderboardSlot(pos, slots = 8) {
  if (!pos) return 0;
  const k = pos.h / 1080;
  const left = Math.max(0, (pos.w - pos.h * 16 / 9) / 2);
  const x = (pos.x - left) / k, y = pos.y / k;
  if (x < 235 || x > 360 || y < 160) return 0;
  const slot = Math.floor((y - 160) / 94) + 1;
  return slot >= 1 && slot <= slots ? slot : 0;
}

module.exports = { Pointer, leaderboardSlot };
