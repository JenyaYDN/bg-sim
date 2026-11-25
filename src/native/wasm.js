'use strict';
// Runs the C++ engine compiled to WebAssembly (native/bgsim.wasm) inside node.exe.
// Used on Windows, where Smart App Control blocks an unsigned bgsim.exe but not a .wasm loaded by the signed node.exe.
// The wasm build is single-threaded: `threads` worker threads each run one instance with its own seed and a share of
// the simulations; the results (same JSON as bgsim's stdout) are summed.
const fs = require('fs');
const path = require('path');
const { Worker } = require('worker_threads');

const WASM = path.join(__dirname, '..', '..', 'native', 'bgsim.wasm');
let wasmModule = null;   // compiled once (WebAssembly.Module can be shared with workers)
let modMtime = 0;
const workers = [];
let nextId = 1;
const pending = new Map(); // id -> { resolve, reject }

function getModule() {
  const m = fs.statSync(WASM).mtimeMs;
  if (!wasmModule || m !== modMtime) {  // rebuilt while running: recompile and restart the workers
    wasmModule = new WebAssembly.Module(fs.readFileSync(WASM));
    modMtime = m;
    for (const w of workers.splice(0)) if (w) w.terminate();
  }
  return wasmModule;
}

function worker(i) {
  if (!workers[i]) {
    const w = new Worker(path.join(__dirname, 'wasm-worker.js'), { workerData: { module: getModule() } });
    w.on('message', ({ id, out, error }) => {
      const p = pending.get(id);
      if (!p) return;
      pending.delete(id);
      error ? p.reject(new Error(error)) : p.resolve(out);
    });
    w.on('error', (e) => { for (const [id, p] of pending) if (p.worker === w) { pending.delete(id); p.reject(e); } workers[i] = null; });
    w.unref();  // never keeps the process (tools) alive on its own
    workers[i] = w;
  }
  return workers[i];
}

function runOne(w, input) {
  return new Promise((resolve, reject) => {
    const id = nextId++;
    pending.set(id, { resolve, reject, worker: w });
    w.ref();
    w.postMessage({ id, input });
  }).finally(() => w.unref());
}

// protocol text with a RUN line -> parsed result JSON { won, tied, lost, wonLethal, lostLethal, elapsedMs, dmgWon, dmgLost }
async function run(protocol) {
  getModule();
  const m = /^RUN (\d+) (\d+) (\d+) (\d+)\s*$/m.exec(protocol);
  if (!m) throw new Error('no RUN line');
  const [sims, threads, timeMs, seed0] = [+m[1], Math.max(1, +m[2]), +m[3], +m[4]];
  const base = seed0 || Math.floor(Math.random() * 2 ** 31) + 1;
  const per = Math.ceil(sims / threads);
  const t0 = performance.now();
  const outs = await Promise.all(Array.from({ length: threads }, (_, t) =>
    runOne(worker(t), protocol.replace(m[0], `RUN ${per} 1 ${timeMs} ${base + 7919 * (t + 1)}`))));
  const sum = { won: 0, tied: 0, lost: 0, wonLethal: 0, lostLethal: 0, elapsedMs: 0, dmgWon: {}, dmgLost: {} };
  for (const o of outs) {
    const r = JSON.parse(o);
    if (r.error) throw new Error('bgsim.wasm: ' + r.error);
    for (const k of ['won', 'tied', 'lost', 'wonLethal', 'lostLethal']) sum[k] += r[k];
    for (const h of ['dmgWon', 'dmgLost']) for (const [d, c] of Object.entries(r[h])) sum[h][d] = (sum[h][d] || 0) + c;
  }
  sum.elapsedMs = performance.now() - t0;
  return sum;
}

const available = () => fs.existsSync(WASM);
module.exports = { run, available, WASM };
