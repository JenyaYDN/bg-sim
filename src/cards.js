'use strict';
// Card DB: cached copy of Firestone's reference cards, refreshed when older than 12h.
const fs = require('fs');
const path = require('path');
const { AllCardsService } = require('@firestone-hs/reference-data');
const CACHE = path.join(require('./paths').DATA, 'cards.json');
const URL = 'https://static.zerotoheroes.com/data/cards/cards_enUS.gz.json';
const MAX_AGE = 12 * 3600 * 1000;

async function refresh() {
  const res = await fetch(URL);
  if (!res.ok) throw new Error('cards http ' + res.status);
  const txt = await res.text();
  JSON.parse(txt);
  fs.mkdirSync(path.dirname(CACHE), { recursive: true });
  fs.writeFileSync(CACHE + '.tmp', txt);
  fs.renameSync(CACHE + '.tmp', CACHE);
}

async function loadCards({ allowRefresh = true } = {}) {
  let stale = true;
  try { stale = Date.now() - fs.statSync(CACHE).mtimeMs > MAX_AGE; } catch {}
  if (stale && allowRefresh) {
    try { await refresh(); } catch (e) { console.error('[cards] refresh failed:', e.message); }
  }
  const cards = new AllCardsService();
  cards.initializeCardsDbFromCards(JSON.parse(fs.readFileSync(CACHE, 'utf8')));
  return cards;
}
module.exports = { loadCards, CACHE };
