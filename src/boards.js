'use strict';
// Regression set of real combats: full Firestone BgsBattleInfo + actual outcome (+ Firestone prediction when known).
// data/boards/<logdir>.jsonl, one combat per line, keyed by `${logdir}#${combat index}`.
const fs = require('fs');
const path = require('path');
const DIR = path.join(require('./paths').DATA, 'boards');

function fileFor(logDir) { return path.join(DIR, path.basename(logDir) + '.jsonl'); }

function existingKeys(logDir) {
  const keys = new Set();
  try {
    for (const l of fs.readFileSync(fileFor(logDir), 'utf8').split('\n')) if (l) keys.add(JSON.parse(l).key);
  } catch {}
  return keys;
}

function save(logDir, meta, battleInfo, actual, firestone, nativePred = null) {
  fs.mkdirSync(DIR, { recursive: true });
  const key = `${path.basename(logDir)}#${meta.index}`;
  const row = { key, meta, actual, firestone: firestone || null, native: nativePred || null, battleInfo };
  fs.appendFileSync(fileFor(logDir), JSON.stringify(row) + '\n');
  return key;
}

// Boards saved before 2026-11-24 lack secrets' scriptDataNum3/6 (they are in the raw tags): fill them in.
const { GameTag } = require('@firestone-hs/reference-data');
function normalize(row) {
  for (const side of [row.battleInfo.playerBoard, row.battleInfo.opponentBoard]) {
    for (const sec of side.player.secrets || side.secrets || []) {
      for (const k of [3, 6]) {
        const f = 'scriptDataNum' + k;
        if (sec[f] === undefined && sec.tags) sec[f] = sec.tags[GameTag['TAG_SCRIPT_DATA_NUM_' + k]];
      }
    }
  }
  return row;
}

function* all() {
  let files = [];
  try { files = fs.readdirSync(DIR).filter((f) => f.endsWith('.jsonl')).sort(); } catch {}
  for (const f of files) for (const l of fs.readFileSync(path.join(DIR, f), 'utf8').split('\n')) if (l) yield normalize(JSON.parse(l));
}

module.exports = { save, existingKeys, all, DIR };
