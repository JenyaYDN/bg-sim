'use strict';
// One WebAssembly engine thread (see wasm.js). A fresh instance per run: the engine keeps its card table in globals.
const { parentPort, workerData } = require('worker_threads');
const { WASI } = require('node:wasi');

const mod = workerData.module;
const enc = new TextEncoder(), dec = new TextDecoder();

parentPort.on('message', ({ id, input }) => {
  try {
    const wasi = new WASI({ version: 'preview1', args: ['bgsim'], env: {}, returnOnExit: true });
    const inst = new WebAssembly.Instance(mod, wasi.getImportObject());
    wasi.initialize(inst);
    const e = inst.exports;
    const bytes = enc.encode(input);
    const p = e.bgsim_input(bytes.length);
    new Uint8Array(e.memory.buffer, p, bytes.length).set(bytes);
    const r = e.bgsim_run(bytes.length);
    const out = dec.decode(new Uint8Array(e.memory.buffer, r, e.bgsim_result_len()));
    parentPort.postMessage({ id, out });
  } catch (err) {
    parentPort.postMessage({ id, error: String((err && err.stack) || err) });
  }
});
