'use strict';
// Classify cards by whether they do anything DURING combat.
// "vanilla" = only stats + keywords (taunt, divine shield, reborn, venomous/poisonous, windfury, stealth, cleave)
// "combat"  = has a combat-time effect that the native engine must implement explicitly.
const COMBAT_MECH = new Set(['DEATHRATTLE', 'AVENGE', 'BACON_RALLY', 'START_OF_COMBAT', 'AURA', 'OVERKILL', 'FRENZY', 'DIVINE_SHIELD_LOST_TRIGGER']);
const COMBAT_TEXT = /start of combat|you summon|added to your hand|is played on this|is reborn|\breborn\b.{0,20}(give|summon|gain)|deathrattle|avenge|rally|overkill|after (this|a friendly|an enemy|your).{0,40}(attacks|dies|is summoned|loses|is attacked|takes damage)|whenever .{0,40}(dies|is attacked|attacks|takes damage|loses|is summoned|summon)|when .{0,30}(dies|is attacked)|your .{0,30}(have|trigger)|trigger (an extra|twice|\d+ extra)|immune|can't be attacked|attacks immediately|in combat|this combat|each combat|has space in combat|when you have space/i;
const RECRUIT_ONLY = /^(battlecry|at the end of your turn|at the start of your turn|activate|choose one|when you sell|when you buy|after you play|after you cast|whenever you play|whenever you cast|after you buy|after you sell|spellcraft|magnetic|discover|get |gain |refresh|your tavern|the next)/i;

const clean = (t) => (t || '').replace(/<[^>]+>|\[x\]/g, '').replace(/\s+/g, ' ').trim();

// "Also damages the enemies next to whomever this attacks" = Cleave keyword without the mechanic tag
const isCleave = (card) => (card?.mechanics || []).includes('CLEAVE') || /damages the (enemies|minions) next to|damages adjacent minions/i.test(card?.text || '');

function classify(card) {
  if (!card) return 'unknown';
  const text = clean(card.text);
  if (isCleave(card) && /^also damages the (enemies|minions) next to whomever this attacks\.?$/i.test(text)) return 'vanilla';
  const mech = new Set(card.mechanics || []);
  // Rally whose only effect is to "Get" a card in hand does not change the fight
  if (/^rally: ?get /i.test(text) && !/deathrattle|start of combat|avenge/i.test(text)) return 'vanilla';
  for (const m of mech) if (COMBAT_MECH.has(m)) return 'combat';
  if (!text) return 'vanilla';
  const sentences = text.split(/(?<=\.)\s+/);
  // "Battlecry and Start of Combat: ..." / "Battlecry and Deathrattle: ..." are combat effects too
  const ALWAYS_COMBAT = /start of combat|deathrattle|rally|avenge/i;
  const combatSentence = sentences.some((s) => COMBAT_TEXT.test(s) && (!RECRUIT_ONLY.test(s) || ALWAYS_COMBAT.test(s)));
  return combatSentence ? 'combat' : 'vanilla';
}

module.exports = { classify, clean, isCleave };
