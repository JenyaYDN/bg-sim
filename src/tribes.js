'use strict';
// Minion types (tribes) of a Battlegrounds lobby, and the type a player built.
// The log never names the lobby's types, but the Tavern only offers minions of those 5 types (plus neutral ones):
// every single-type pool minion created in the Tavern proves its type. Dual-type minions prove nothing
// (one of the two is enough for them to be in the pool), "all types" (Amalgam-like) neither.
const TRIBES = ['BEAST', 'DEMON', 'DRAGON', 'ELEMENTAL', 'MECH', 'MURLOC', 'NAGA', 'PIRATE', 'QUILBOAR', 'UNDEAD', 'ABERRATION'];
const LOBBY_SIZE = 5;

const typesOf = (card) => (card?.races || []).filter((r) => TRIBES.includes(r));

/** card ids of Tavern minions -> the lobby's types found so far, in the fixed TRIBES order */
function lobbyTribes(cardIds, cards) {
  const found = new Set();
  for (const id of cardIds || []) {
    const c = cards.getCard(id);
    if (!c || !c.isBaconPool) continue;
    const t = typesOf(c);
    if (t.length === 1 && !(c.races || []).includes('ALL')) found.add(t[0]);
  }
  return TRIBES.filter((t) => found.has(t));
}

/** card ids of a board -> the type with at least 3 minions on it (most minions wins), or null for a mixed board */
function mainTribe(cardIds, cards) {
  const n = {};
  for (const id of cardIds || []) for (const t of typesOf(cards.getCard(id))) n[t] = (n[t] || 0) + 1;
  let best = null;
  for (const t of TRIBES) if ((n[t] || 0) >= 3 && (!best || n[t] > n[best])) best = t;
  return best;
}

module.exports = { TRIBES, LOBBY_SIZE, lobbyTribes, mainTribe };
