'use strict';
// Linux, optional (only when native/linux/hsmem is built): the lobby's minion types read from Hearthstone's memory by
// `hsmem --races` (read-only; GameState.m_availableRacesInBattlegroundsExcludingAmalgam & co).
// The log never names them (src/tribes.js only infers them from the minions the Tavern offers); memory knows all
// 5 from the first second of the game.
//
// Cost: discovery ~70 s once per Hearthstone process; then ~10 s per game (vtable scan for the new GameState);
// then a direct read of the known object (~5 ms) for re-checks.
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

const WIN = process.platform === 'win32';   // Windows: native/win/hsmem.ps1 (PowerShell compiles native/win/hsmem.cs), read-only
// Linux: native/linux/hsmem, else the old hand-built hsmem/hsmem (existing setcap installs); history.js imports this too
const LINUX_HSMEM = path.join(__dirname, '..', 'native', 'linux', 'hsmem');
const HSMEM = WIN ? path.join(__dirname, '..', 'native', 'win', 'hsmem.ps1')
  : fs.existsSync(LINUX_HSMEM) ? LINUX_HSMEM : path.join(__dirname, '..', 'hsmem', 'hsmem');
// TAG_RACE numbers (= reference-data Race enum) for the simulator's gameState.validTribes
const RACE_ID = { UNDEAD: 11, MURLOC: 14, DEMON: 15, MECH: 17, ELEMENTAL: 18, BEAST: 20, PIRATE: 23, DRAGON: 24, QUILBOAR: 43, NAGA: 92, ABERRATION: 126 };

class MemRaces {
  constructor(log = () => {}) {
    this.log = log;
    this.cache = null;      // { pid, klass, vtable, offsets } of the running game process
    this.known = new Set(); // GameState objects of earlier games (a new game must not read an old one)
    this.busy = false;
    this.nextTry = 0;
    this.available = (process.platform === 'linux' || WIN) && fs.existsSync(HSMEM);
  }

  run(args) {
    return new Promise((resolve) => {
      const [cmd, cargs] = WIN
        ? ['powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', HSMEM, ...args]] : [HSMEM, args];
      execFile(cmd, cargs, { timeout: 180000, maxBuffer: 1 << 20, windowsHide: true }, (err, stdout) => {
        let j = null;
        try { j = JSON.parse(stdout); } catch {}
        resolve(j || { error: err ? String(err.message).split('\n')[0] : 'no output' });
      });
    });
  }

  /**
   * The current game's types, or null (not readable yet / failed; it backs off by itself).
   * @param logTribes types already proven by the log (src/tribes.js): an object that contradicts them is an old game's
   * @param obj the object read last time for this game (direct re-read), or null
   */
  async read(logTribes = [], obj = null) {
    if (!this.available || this.busy || Date.now() < this.nextTry) return null;
    this.busy = true;
    try {
      const fits = (o) => (o.available || []).length > 0 && logTribes.every((t) => o.available.includes(t));
      let j = null;
      const c = this.cache;
      if (c) {
        j = await this.run(['--races', c.klass, c.vtable, c.offsets, ...(obj ? [obj] : [])]);
        if (j.error || j.pid !== c.pid) { this.cache = null; j = null; }
      }
      if (!j) {
        const t0 = Date.now();
        j = await this.run(['--races']);
        if (j.error) { this.log(`tribes from memory: ${j.error}`); this.nextTry = Date.now() + (j.error === 'not-running' ? 30000 : 300000); return null; }
        this.log(`tribes from memory: discovery ${((Date.now() - t0) / 1000).toFixed(0)} s`);
      }
      const objs = (j.objects || []).filter(fits);
      const fresh = obj ? objs.filter((o) => o.addr === obj) : objs.filter((o) => !this.known.has(o.addr));
      if (objs.length && !this.cache) this.cache = { pid: j.pid, klass: j.klass, vtable: objs[0].vtable, offsets: j.offsets };
      if (fresh.length !== 1) { this.nextTry = Date.now() + 20000; return null; } // none yet, or ambiguous
      const o = fresh[0];
      return { addr: o.addr, tribes: o.available, missing: o.missing || [], inactive: o.inactive || [] };
    } finally { this.busy = false; }
  }

  /** a finished game's object: never taken for a later game */
  forget(addr) { if (addr) this.known.add(addr); }
}

const raceIds = (names) => names.map((n) => RACE_ID[n]).filter(Boolean);

module.exports = { MemRaces, raceIds, HSMEM };
