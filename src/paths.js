'use strict';
// Where BG Sim keeps its data (settings, layout, history, card cache, recorded boards).
// Default: <app>/data (dev checkout, Linux). The Windows launcher sets BGSIM_DATA to %LOCALAPPDATA%\BG Sim, because an
// installed copy in Program Files is not writable.
const fs = require('fs');
const path = require('path');

const DATA = process.env.BGSIM_DATA || path.join(__dirname, '..', 'data');
fs.mkdirSync(DATA, { recursive: true });

module.exports = { DATA };
