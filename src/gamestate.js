'use strict';
// Power.log (GameState.DebugPrintPower) parser + Battlegrounds entity state tracker.
// Emits:
//   'combat'  (battleInfo, meta)  — boards snapshot at the start of a combat (before start-of-combat effects)
//   'result'  (outcome, meta)     — actual combat outcome once the combat is over
//   'game-start', 'game-end'
const { EventEmitter } = require('events');
const { GameTag } = require('@firestone-hs/reference-data');

const PREFIX = 'GameState.DebugPrintPower() - ';
const GAME_PREFIX = 'GameState.DebugPrintGame() - ';
const CHOICES_PREFIX = 'GameState.DebugPrintEntityChoices() - ';
const SEND_PREFIX = 'GameState.SendChoices() - ';

const ENUM_VALUES = {
  ZONE: ['INVALID', 'PLAY', 'DECK', 'HAND', 'GRAVEYARD', 'REMOVEDFROMGAME', 'SETASIDE', 'SECRET', 'LETTUCE_ABILITY', 'COSMETIC'],
  CARDTYPE: null, // kept as string
  STEP: null,
};

const tagNum = (name) => (/^\d+$/.test(name) ? +name : GameTag[name]);

function parseValue(v) {
  if (/^-?\d+$/.test(v)) return +v;
  return v; // enum string, e.g. PLAY / MINION
}

class Entity {
  constructor(id, cardId) {
    this.id = id;
    this.cardId = cardId || '';
    this.tags = Object.create(null); // name -> value (number or string)
  }
  get(name, def = 0) {
    const v = this.tags[name];
    return v === undefined ? def : v;
  }
}

class GameState extends EventEmitter {
  constructor() {
    super();
    this.reset();
  }

  reset() {
    this.entities = new Map();
    this.gameEntityId = null;
    this.players = new Map(); // playerId -> { entityId, name, isMe }
    this.myPlayerId = null;
    this.myName = null;
    this.isBattlegrounds = false;
    this.gameOver = false;
    this.current = null; // entity currently being created/updated (for indented tag= lines)
    this.inCombat = false;
    this.combat = null; // { snapshotTaken, meta, heroStart: {id: hp} }
    this.combatIndex = 0;
    this.lastMyBoard = null; // card ids of my board at the last combat (the type I built)
    this.isDuos = false;
    this.lobby = null; // { tribes: [names], ids: [Race numbers] } when known from outside the log (set by main.js)
    this.duoBoards = new Map(); // Duos: hero PLAYER_ID -> { board, turn } — the last board seen for each player
    this.duoMate = null;        // Duos: my teammate's PLAYER_ID (learned when their board fights for our side)
    this.heroChoosing = false; // the hero pick (ChoiceType=MULLIGAN) is open: heroOptions() lists the offered heroes
    this.seq = this.seq || 0;
  }

  // ---- line processing ----------------------------------------------------
  line(raw) {
    if (raw.endsWith('\r')) raw = raw.slice(0, -1);
    this.seq++;
    // PowerTaskList = what the client is animating; GameState runs ahead (whole combat arrives at once).
    if (raw.includes('PowerTaskList.DebugPrintPower()') && raw.includes('Entity=GameEntity tag=BACON_IN_COMBAT_PHASE value=0')) {
      this.emit('combat-visual-end');
      return;
    }
    let i = raw.indexOf(GAME_PREFIX);
    if (i < 0 && raw.includes('Choices() - id=')) {
      // hero pick: opens with my MULLIGAN choice, closes when I send it
      let m = raw.indexOf(CHOICES_PREFIX) >= 0 && /- id=\d+ Player=(.+?) TaskList=\S* ChoiceType=MULLIGAN/.exec(raw);
      if (m && this.isBattlegrounds && (!this.myName || m[1] === this.myName)) { this.heroChoosing = true; this.emit('hero-choice'); }
      if (raw.indexOf(SEND_PREFIX) >= 0 && / ChoiceType=MULLIGAN/.test(raw)) this.heroChoosing = false;
      return;
    }
    if (i >= 0) return this.gameLine(raw.slice(i + GAME_PREFIX.length));
    i = raw.indexOf(PREFIX);
    if (i < 0) return;
    const payload = raw.slice(i + PREFIX.length);
    const body = payload.trimStart();
    const ts = raw.slice(2, 18);
    this.ts = ts;

    if (body.startsWith('tag=')) {
      const m = /^tag=(\S+) value=(\S+)/.exec(body);
      if (m && this.current) { this.current.tags[m[1]] = parseValue(m[2]); this.current.touched = this.seq; }
      return;
    }
    this.current = null;

    if (body.startsWith('TAG_CHANGE ')) {
      const m = /^TAG_CHANGE Entity=(.+?) tag=(\S+) value=(\S+)/.exec(body);
      if (!m) return;
      const ent = this.resolve(m[1]);
      if (!ent) return;
      this.tagChange(ent, m[2], parseValue(m[3]));
      return;
    }
    if (body.startsWith('FULL_ENTITY - ')) {
      const m = /ID=(\d+) CardID=(\S*)/.exec(body);
      if (!m) return;
      const id = +m[1];
      let e = this.entities.get(id);
      if (!e) {
        e = new Entity(id, m[2]); this.entities.set(id, e);
        e.recruit = !this.inCombat;  // created outside combat: Tavern offers (lobbyMinions), my hand / board
      } else if (m[2]) e.cardId = m[2];
      if (this.isDuos && this.combat && this.combat.snapshotTaken) this.combat.created.push(id);
      this.current = e;
      return;
    }
    if (body.startsWith('SHOW_ENTITY - ') || body.startsWith('CHANGE_ENTITY - ')) {
      const m = /Entity=(.+) CardID=(\S*)/.exec(body);
      if (!m) return;
      const e = this.resolve(m[1]);
      if (!e) return;
      if (m[2]) e.cardId = m[2];
      this.current = e;
      return;
    }
    if (body.startsWith('HIDE_ENTITY - ')) {
      const m = /Entity=(.+) tag=ZONE value=(\S+)/.exec(body);
      if (m) { const e = this.resolve(m[1]); if (e) e.tags.ZONE = m[2]; }
      return;
    }
    if (body.startsWith('META_DATA - Meta=DAMAGE ')) {
      const c = this.combat;
      if (c && c.heroAttack && c.heroAttack.damage == null) { const m = /Data=(\d+)/.exec(body); if (m) c.heroAttack.damage = +m[1]; }
      return;
    }
    if (body === 'CREATE_GAME') {
      this.reset();
      return;
    }
    if (body.startsWith('GameEntity EntityID=')) {
      const id = +body.split('=')[1];
      const e = new Entity(id, '');
      this.entities.set(id, e);
      this.gameEntityId = id;
      this.current = e;
      return;
    }
    if (body.startsWith('Player EntityID=')) {
      const m = /EntityID=(\d+) PlayerID=(\d+) GameAccountId=\[hi=(\d+)/.exec(body);
      if (!m) return;
      const id = +m[1], pid = +m[2];
      const e = new Entity(id, '');
      this.entities.set(id, e);
      const isMe = m[3] !== '0';
      this.players.set(pid, { entityId: id, name: null, isMe });
      if (isMe) this.myPlayerId = pid;
      this.current = e;
      return;
    }
    if (body.startsWith('BLOCK_START ') && payload[0] !== ' ') {
      // The combat proper starts with the first top-level attack, or a trigger from a card
      // (start-of-combat effects). Snapshot right before it.
      const c = this.combat;
      if (c && !c.snapshotTaken && c.started) {
        const m = /BlockType=(\w+) Entity=(.+?) EffectCardId=/.exec(body);
        if (m && (m[1] === 'ATTACK' || m[1] === 'TRIGGER')) {
          const e = this.resolve(m[2]);
          const t = e && e.get('CARDTYPE');
          if (m[1] === 'ATTACK' || ['MINION', 'HERO', 'HERO_POWER', 'BATTLEGROUND_TRINKET', 'SPELL', 'BATTLEGROUND_QUEST_REWARD'].includes(t)) this.takeSnapshot();
        }
      } else if (c && c.snapshotTaken && this.isDuos) this.duoEntries();
    }
    // Duos: the combat ends with the winner's hero attacking the loser's (nested in a block): that side won,
    // the following META_DATA DAMAGE is the damage
    if (this.isDuos && body.startsWith('BLOCK_START BlockType=ATTACK') && this.combat?.snapshotTaken) {
      const m = /Entity=(.+?) EffectCardId=/.exec(body);
      const e = m && this.resolve(m[1]);
      if (e && e.get('CARDTYPE') === 'HERO') this.combat.heroAttack = { mine: e.get('CONTROLLER') === this.combat.myCtrl, damage: null };
    }
  }

  gameLine(body) {
    let m = /^GameType=(\S+)/.exec(body);
    if (m) { this.isBattlegrounds = m[1].includes('BATTLEGROUNDS'); this.gameType = m[1]; this.isDuos = /DUO/.test(m[1]); this.gameStartTs = this.ts; if (this.isBattlegrounds) this.emit('game-start', m[1]); return; }
    m = /^PlayerID=(\d+), PlayerName=(.+)$/.exec(body);
    if (m) {
      const p = this.players.get(+m[1]);
      if (p) { p.name = m[2].trim(); if (p.isMe) this.myName = p.name; }
    }
  }

  resolve(ref) {
    ref = ref.trim();
    if (ref[0] === '[') {
      const m = /\bid=(\d+)/.exec(ref);
      return m ? this.entities.get(+m[1]) || this.ensure(+m[1]) : null;
    }
    if (/^\d+$/.test(ref)) return this.entities.get(+ref) || this.ensure(+ref);
    if (ref === 'GameEntity') return this.entities.get(this.gameEntityId);
    // a player name: BG has the local player + one "opponent" player whose name changes every round
    for (const p of this.players.values()) if (p.name === ref) return this.entities.get(p.entityId);
    if (this.myName && ref !== this.myName) {
      for (const p of this.players.values()) if (!p.isMe) return this.entities.get(p.entityId);
    }
    return null;
  }

  ensure(id) {
    const e = new Entity(id, '');
    this.entities.set(id, e);
    return e;
  }

  tagChange(ent, tag, value) {
    ent.touched = this.seq;
    const c = this.combat;
    if (c && c.snapshotTaken && !c.frozen && (ent.id === c.myHeroId || ent.id === c.oppHeroId)) {
      if (tag === 'HEALTH') c.frozen = true; // post-combat hero reset (HEALTH 30->0->30)
      else if (tag === 'DAMAGE' || tag === 'ARMOR') {
        ent.tags[tag] = value;
        const hp = this.heroHp(ent);
        c.minHp[ent.id] = Math.min(c.minHp[ent.id] ?? Infinity, hp);
      }
    }
    ent.tags[tag] = value;
    if (!this.isBattlegrounds) return;
    if (ent.id === this.gameEntityId) {
      if (tag === 'BACON_IN_COMBAT_PHASE') {
        if (value === 1 && !this.inCombat) this.startCombat();
        else if (value === 0 && this.inCombat) this.endCombat();
      } else if (tag === 'STEP' && value === 'MAIN_START' && this.inCombat) {
        this.combat.started = true; // boards may still be created inside MAIN_START blocks
      } else if (tag === 'STEP' && value === 'MAIN_ACTION' && this.inCombat && !this.combat.snapshotTaken) {
        this.takeSnapshot();
      } else if (tag === 'STEP' && value === 'FINAL_GAMEOVER') {
        if (this.inCombat) this.endCombat();
        this.gameOver = true;
        this.emit('game-end', this.gameSummary());
      }
    }
  }

  gameSummary() {
    // my hero = MY hero in PLAY with the most recent leaderboard place
    let hero = null;
    let ctrl = this.myPlayerId;
    for (const e of this.entities.values()) {
      if (e.get('CARDTYPE') !== 'HERO' || e.get('CONTROLLER') !== ctrl) continue;
      if (e.cardId === 'TB_BaconShop_HERO_PH' || e.cardId.startsWith('TB_BaconShopBob')) continue;
      if (!e.get('PLAYER_LEADERBOARD_PLACE')) continue;
      if (!hero || (e.touched || 0) > (hero.touched || 0)) hero = e;
    }
    const g = this.entities.get(this.gameEntityId);
    return {
      hero: hero ? hero.cardId : null,
      place: hero ? hero.get('PLAYER_LEADERBOARD_PLACE') : null,
      turn: Math.ceil((g?.get('TURN') || 0) / 2),
      duos: this.players.size > 2 || !!g?.get('BACON_DUOS'),
      start: this.gameStartTs,
      end: this.ts,
      lobbyMinions: this.lobbyMinions(),
      lobbyTribes: this.lobby ? this.lobby.tribes : null,
      myBoard: this.lastMyBoard,
    };
  }

  // card ids of the minions the Tavern offered so far (created outside combat, not mine): they reveal the lobby's types
  // heroes offered in the hero pick, left to right as on screen (rerolled ones are replaced in the same slot)
  heroOptions() {
    if (!this.heroChoosing || this.gameOver) return null;
    const out = [];
    for (const e of this.entities.values())
      if (e.cardId && e.get('CARDTYPE') === 'HERO' && e.get('ZONE') === 'HAND' && e.get('CONTROLLER') === this.myPlayerId)
        out.push({ cardId: e.cardId, pos: e.get('ZONE_POSITION') || 0 });
    return out.sort((a, b) => a.pos - b.pos);
  }

  lobbyMinions() {
    const out = [];
    for (const e of this.entities.values())
      if (e.recruit && e.cardId && e.get('CARDTYPE') === 'MINION' && e.get('CONTROLLER') !== this.myPlayerId) out.push(e.cardId);
    return out;
  }

  // players still alive: one leaderboard hero per PLAYER_ID; dead ones have no health left
  playersAlive() {
    const alive = new Map();
    for (const e of this.entities.values()) {
      if (e.get('CARDTYPE') !== 'HERO' || !e.get('PLAYER_LEADERBOARD_PLACE')) continue;
      const pid = e.get('PLAYER_ID');
      if (!pid) continue;
      const prev = alive.get(pid);
      if (!prev || (e.touched || 0) > (prev.touched || 0)) alive.set(pid, e);
    }
    let n = 0;
    for (const e of alive.values()) if (this.heroHp(e) > 0) n++;
    return n || undefined;
  }

  // the game's hero leaderboard: one row per player (latest leaderboard hero per PLAYER_ID), place 1 = top.
  // Opponents' heroes sit in SETASIDE; PLAYER_ID links them to the opponent heroes of combats (meta.oppPlayerId).
  leaderboard() {
    const by = new Map();
    for (const e of this.entities.values()) {
      if (e.get('CARDTYPE') !== 'HERO' || !e.get('PLAYER_LEADERBOARD_PLACE')) continue;
      const pid = e.get('PLAYER_ID');
      if (!pid) continue;
      const prev = by.get(pid);
      if (!prev || (e.touched || 0) > (prev.touched || 0)) by.set(pid, e);
    }
    const myPid = this.heroOf(true)?.get('PLAYER_ID');
    return [...by.entries()].map(([pid, e]) => ({ playerId: pid, cardId: e.cardId, place: e.get('PLAYER_LEADERBOARD_PLACE'),
      hp: this.heroHp(e), isMe: pid === myPid || e.get('CONTROLLER') === this.myPlayerId })).sort((a, b) => a.place - b.place);
  }

  // ---- combat -------------------------------------------------------------
  startCombat() {
    this.inCombat = true;
    this.combat = { snapshotTaken: false, created: [] };
    if (!this.isDuos) return;
    // Duos: my own board is still on the table when the combat phase begins (my teammate's board may fight first)
    const h = this.heroOf(true);
    const pid = h && h.get('PLAYER_ID');
    if (pid) {
      this.combat.myPid = pid;
      const turn = Math.ceil((this.entities.get(this.gameEntityId)?.get('TURN') || 0) / 2);
      this.duoBoards.set(pid, { board: this.buildBoard(h, h.get('CONTROLLER'), true), turn });
    }
  }

  // Duos: a team's second board enters when its first one is dead — new hero + minions, then the next block starts
  duoEntries(c = this.combat) {
    if (!c || !c.duo || !c.created.length) return;
    const ids = c.created; c.created = [];
    for (const id of ids) {
      const h = this.entities.get(id);
      if (!h || h.get('CARDTYPE') !== 'HERO' || h.get('ZONE') !== 'PLAY') continue;
      const pid = h.get('PLAYER_ID'), ctrl = h.get('CONTROLLER');
      if (!pid || c.duo.seen.has(pid)) continue;
      c.duo.seen.add(pid);
      const mine = ctrl === c.myCtrl;
      const board = this.buildBoard(h, ctrl, mine);
      this.duoBoards.set(pid, { board, turn: c.meta.turn });
      if (mine && pid !== c.myPid) this.duoMate = pid;
      const key = mine ? 'playerTeammateBoard' : 'opponentTeammateBoard';
      const d = mine ? c.duo.mate : c.duo.oppMate;
      d.pid = pid; d.turn = c.meta.turn; d.exact = true; d.hero = h.cardId;
      c.battleInfo = { ...c.battleInfo, [key]: board };
      this.emit('combat-update', c.battleInfo, { ...c.meta, duo: this.duoMeta(c) });
    }
  }

  duoMeta(c) {
    const m = (d) => ({ pid: d.pid, hero: d.hero || null, turn: d.turn, exact: !!d.exact });
    return { mate: m(c.duo.mate), oppMate: m(c.duo.oppMate) };
  }

  playerEntity(isMe) {
    for (const p of this.players.values()) if (p.isMe === isMe) return this.entities.get(p.entityId);
    return null;
  }

  heroOf(isMe) {
    // HERO_ENTITY on the player points at placeholders in BG; use the hero actually in PLAY.
    let ctrl = null;
    for (const [pid, p] of this.players) if (p.isMe === isMe) ctrl = pid;
    if (ctrl === null) return null;
    let best = null;
    for (const e of this.entities.values()) {
      if (e.get('CARDTYPE') !== 'HERO' || e.get('ZONE') !== 'PLAY' || e.get('CONTROLLER') !== ctrl) continue;
      if (e.cardId.startsWith('TB_BaconShopBob') || e.cardId === 'TB_BaconShop_HERO_PH') continue;
      // stale ghost heroes linger in PLAY: prefer the combat-phase hero touched most recently
      const k = (x) => [x.get('BACON_COMBAT_PHASE_HERO') ? 1 : 0, x.touched || 0];
      if (!best) { best = e; continue; }
      const [a1, a2] = k(e), [b1, b2] = k(best);
      if (a1 > b1 || (a1 === b1 && a2 > b2)) best = e;
    }
    return best;
  }

  heroHp(hero) {
    if (!hero) return 0;
    return hero.get('HEALTH') - hero.get('DAMAGE') + hero.get('ARMOR');
  }

  takeSnapshot() {
    const c = this.combat;
    const myHero = this.heroOf(true);
    const oppHero = this.heroOf(false);
    if (!myHero || !oppHero) return; // not ready yet; retry at the next opportunity
    c.snapshotTaken = true;
    c.myHeroId = myHero.id;
    c.oppHeroId = oppHero.id;
    c.myHpStart = this.heroHp(myHero);
    c.oppHpStart = this.heroHp(oppHero);
    c.minHp = { [myHero.id]: c.myHpStart, [oppHero.id]: c.oppHpStart };
    this.combatIndex++;
    const turn = this.entities.get(this.gameEntityId)?.get('TURN') || 0;
    const myCtrl = myHero.get('CONTROLLER');
    const oppCtrl = oppHero.get('CONTROLLER');
    const playerBoard = this.buildBoard(myHero, myCtrl, true);
    const opponentBoard = this.buildBoard(oppHero, oppCtrl, false);
    if (!this.isDuos || myHero.get('PLAYER_ID') === c.myPid) this.lastMyBoard = playerBoard.board.map((m) => m.cardId);
    let duoBoards = {};
    if (this.isDuos) {
      // the first board of each team is on the table; the other two: the last seen ones (mine: from this turn)
      const t = Math.ceil(turn / 2);
      const myFirst = myHero.get('PLAYER_ID'), oppFirst = oppHero.get('PLAYER_ID');
      c.myCtrl = myCtrl;
      if (myFirst) this.duoBoards.set(myFirst, { board: playerBoard, turn: t });
      if (oppFirst) this.duoBoards.set(oppFirst, { board: opponentBoard, turn: t });
      if (myFirst && c.myPid && myFirst !== c.myPid) this.duoMate = myFirst;
      const matePid = myFirst && myFirst !== c.myPid ? c.myPid : this.duoMate;
      const pe = this.playerEntity(true);
      const o1 = pe?.get('NEXT_OPPONENT_PLAYER_ID'), o2 = pe?.get('NEXT_OPPONENT_TEAMMATE_PLAYER_ID');
      const oppMatePid = oppFirst === o1 ? o2 : oppFirst === o2 ? o1 : null;
      const pick = (pid) => { const b = pid && this.duoBoards.get(pid); return { pid: pid || null, turn: b ? b.turn : null, exact: !!b && b.turn === t, hero: b ? b.board.player.cardId : null, board: b && b.board }; };
      const mate = pick(matePid), oppMate = pick(oppMatePid);
      c.duo = { seen: new Set([myFirst, oppFirst].filter(Boolean)), mate, oppMate };
      if (mate.board) duoBoards.playerTeammateBoard = mate.board;
      if (oppMate.board) duoBoards.opponentTeammateBoard = oppMate.board;
    }
    const battleInfo = {
      playerBoard,
      opponentBoard,
      ...duoBoards,
      options: { numberOfSimulations: 8000, skipInfoLogs: true, includeOutcomeSamples: false, applyDamageCap: true },
      gameState: {
        currentTurn: Math.ceil(turn / 2),
        numberOfPlayersAlive: this.playersAlive(),
        anomalies: this.anomalies(),
        validTribes: this.validTribes(),
      },
    };
    c.meta = {
      index: this.combatIndex,
      ts: this.ts,
      turn: Math.ceil(turn / 2),
      myHero: myHero.cardId,
      oppHero: oppHero.cardId,
      oppPlayerId: oppHero.get('PLAYER_ID') || null, // = the opponent's hero in the leaderboard (ghosts: the dead player's)
      myHp: c.myHpStart,
      oppHp: c.oppHpStart,
    };
    c.battleInfo = battleInfo;
    this.emit('combat', battleInfo, this.isDuos ? { ...c.meta, duo: this.duoMeta(c) } : c.meta);
  }

  endCombat() {
    const c = this.combat;
    this.inCombat = false;
    this.combat = null;
    if (!c || !c.meta) return;
    let result = 'tie', damage = 0;
    if (this.isDuos) {
      this.duoEntries(c);
      // Duos: the team's health lives elsewhere; the winner's hero attacks the loser's at the end (no attack = tie)
      if (c.heroAttack) { result = c.heroAttack.mine ? 'won' : 'lost'; damage = c.heroAttack.damage | 0; }
    } else {
      const myLoss = c.myHpStart - c.minHp[c.myHeroId];
      const oppLoss = c.oppHpStart - c.minHp[c.oppHeroId];
      if (oppLoss > 0) { result = 'won'; damage = oppLoss; }
      else if (myLoss > 0) { result = 'lost'; damage = myLoss; }
    }
    this.emit('result', { result, damage }, c.meta);
  }

  // ---- board building -----------------------------------------------------
  attachedEnchantments(id) {
    const out = [];
    for (const e of this.entities.values()) {
      if (e.get('ATTACHED') === id && e.get('CARDTYPE') === 'ENCHANTMENT' && e.get('ZONE') === 'PLAY') {
        out.push({
          cardId: e.cardId,
          originEntityId: e.get('CREATOR') || undefined,
          tagScriptDataNum1: e.get('TAG_SCRIPT_DATA_NUM_1'),
          tagScriptDataNum2: e.get('TAG_SCRIPT_DATA_NUM_2'),
          ent1CardId: this.entities.get(e.get('TAG_SCRIPT_DATA_ENT_1'))?.cardId || undefined,  // the card an enchantment refers to ({0}: Graverobber, Cunning Chameleon)
          timing: e.id,
        });
      }
    }
    return out;
  }

  numericTags(e) {
    const t = {};
    for (const [k, v] of Object.entries(e.tags)) {
      const n = tagNum(k);
      if (n !== undefined && typeof v === 'number') t[n] = v;
    }
    return t;
  }

  toBoardEntity(e) {
    const health = e.get('HEALTH');
    const wf = e.get('WINDFURY');
    return {
      entityId: e.id,
      cardId: e.cardId,
      attack: e.get('ATK'),
      health: health - e.get('DAMAGE'),
      maxHealth: health,
      taunt: e.get('TAUNT') === 1,
      divineShield: e.get('DIVINE_SHIELD') > 0,  // > 1 = several charges (Toreth's Blessing)
      divineShieldCharges: e.get('DIVINE_SHIELD') || 0,
      poisonous: e.get('POISONOUS') === 1,
      venomous: e.get('VENOMOUS') === 1,
      reborn: e.get('REBORN') === 1,
      windfury: wf === 1 || wf === 3 || e.get('MEGA_WINDFURY') === 1,
      stealth: e.get('STEALTH') === 1,
      resilient: (e.get('KEYWORD_RESILIENT') || e.get('4983')) > 0,  // BG37 keyword: takes half damage when attacked
      cleave: false,
      avengeCurrent: e.get('AVENGE') || undefined,
      scriptDataNum1: e.get('TAG_SCRIPT_DATA_NUM_1'),
      scriptDataNum2: e.get('TAG_SCRIPT_DATA_NUM_2'),
      scriptDataNum3: e.get('TAG_SCRIPT_DATA_NUM_3'),
      scriptDataNum4: e.get('TAG_SCRIPT_DATA_NUM_4'),
      scriptDataNum5: e.get('TAG_SCRIPT_DATA_NUM_5'),
      scriptDataNum6: e.get('TAG_SCRIPT_DATA_NUM_6'),
      enchantments: this.attachedEnchantments(e.id),
      tags: this.numericTags(e),
      friendly: undefined,
    };
  }

  byController(ctrl, pred) {
    const out = [];
    for (const e of this.entities.values()) if (e.get('CONTROLLER') === ctrl && pred(e)) out.push(e);
    return out;
  }

  buildBoard(hero, ctrl, isMe) {
    const minions = this.byController(ctrl, (e) => e.get('ZONE') === 'PLAY' && e.get('CARDTYPE') === 'MINION')
      .sort((a, b) => a.get('ZONE_POSITION') - b.get('ZONE_POSITION'));
    const hand = this.byController(ctrl, (e) => e.get('ZONE') === 'HAND' && e.cardId)
      .sort((a, b) => a.get('ZONE_POSITION') - b.get('ZONE_POSITION'));
    const heroPowers = this.byController(ctrl, (e) => e.get('ZONE') === 'PLAY' && e.get('CARDTYPE') === 'HERO_POWER')
      .map((hp) => ({
        cardId: hp.cardId,
        entityId: hp.id,
        used: hp.get('EXHAUSTED') === 1,
        info: hp.get('TAG_SCRIPT_DATA_NUM_1'),
        info2: hp.get('TAG_SCRIPT_DATA_NUM_2'),
        info3: hp.get('TAG_SCRIPT_DATA_NUM_3'),
        info4: hp.get('TAG_SCRIPT_DATA_NUM_4'),
        info5: hp.get('TAG_SCRIPT_DATA_NUM_5'),
        info6: hp.get('TAG_SCRIPT_DATA_NUM_6'),
        avengeCurrent: hp.get('AVENGE') || undefined,
        activated: hp.get('BACON_HERO_POWER_ACTIVATED') === 1,
      }))
      .map((h) => {
        // Lock and Load: the loaded Tavern minion is the hero power's TAG_SCRIPT_DATA_ENT_1; it is fired when there is space
        // Frostwolf Fervor: passive, unlocks on turn 7 (the simulators check the turn); "activated" in the log means unlocked
        // Stormpike Strength: same, script data 1 = 1 while it has not fired this combat (seen in logs)
        if (h.cardId === 'BG22_HERO_003p') return { ...h, ready: true, activated: !(h.info > 0) };
        // Tentacular: script data 2 = 1 while the Tentacle has not been summoned this combat
        if (h.cardId === 'BG23_HERO_201p') return { ...h, ready: h.info2 > 0, activated: false };
        if (h.cardId === 'BG22_HERO_002p') return { ...h, ready: true, activated: false };
        if (h.cardId !== 'BG22_HERO_000p_Alt') return h;
        const hpEnt = this.entities.get(h.entityId);
        const loaded = hpEnt && this.entities.get(hpEnt.get('TAG_SCRIPT_DATA_ENT_1'));
        return { ...h, info: loaded && loaded.cardId ? this.toBoardEntity(loaded) : null, ready: !!(loaded && loaded.cardId), activated: false };
      });
    const trinkets = this.byController(ctrl, (e) => e.get('ZONE') === 'PLAY' && e.get('CARDTYPE') === 'BATTLEGROUND_TRINKET' && e.cardId)
      .map((t) => ({
        cardId: t.cardId,
        entityId: t.id,
        scriptDataNum1: t.get('TAG_SCRIPT_DATA_NUM_1'),
        scriptDataNum2: t.get('TAG_SCRIPT_DATA_NUM_2'),
        scriptDataNum3: t.get('TAG_SCRIPT_DATA_NUM_3'),
        scriptDataNum5: t.get('TAG_SCRIPT_DATA_NUM_5'),
        scriptDataNum6: t.get('TAG_SCRIPT_DATA_NUM_6'),
        tags: this.numericTags(t),
      }));
    const secrets = this.byController(ctrl, (e) => e.get('ZONE') === 'SECRET' && e.get('CARDTYPE') !== 'MINION' && e.cardId)
      .map((s) => ({
        entityId: s.id,
        cardId: s.cardId,
        scriptDataNum1: s.get('TAG_SCRIPT_DATA_NUM_1'),
        scriptDataNum2: s.get('TAG_SCRIPT_DATA_NUM_2'),
        scriptDataNum3: s.get('TAG_SCRIPT_DATA_NUM_3'),
        scriptDataNum6: s.get('TAG_SCRIPT_DATA_NUM_6'),
        tags: this.numericTags(s),
      }));
    const pe = this.playerEntity(isMe);
    return {
      player: {
        cardId: hero.cardId,
        entityId: hero.id,
        hpLeft: this.heroHp(hero),
        tavernTier: hero.get('PLAYER_TECH_LEVEL') || pe?.get('PLAYER_TECH_LEVEL') || 1,
        heroPowers,
        heroPowerId: heroPowers[0]?.cardId,
        heroPowerEntityId: heroPowers[0]?.entityId,
        heroPowerUsed: heroPowers[0]?.used,
        heroPowerInfo: heroPowers[0]?.info,
        heroPowerInfo2: heroPowers[0]?.info2,
        questEntities: [],
        hand: hand.map((e) => this.toBoardEntity(e)),
        trinkets,
        secrets,
        globalInfo: this.globalInfo(ctrl, isMe),
      },
      board: minions.map((e) => this.toBoardEntity(e)),
      secrets,
    };
  }

  // Player-wide bonuses ("globalInfo"): they live on the player entity (Blood Gems, Pirates, ...)
  // and on the player's current Bacon_TagTransferPlayerE enchantment (Tavern spell buffs, ...).
  globalInfo(ctrl, isMe) {
    const MAP = {
      BACON_BLOODGEMBUFFATKVALUE: 'BloodGemAttackBonus', BACON_BLOODGEMBUFFHEALTHVALUE: 'BloodGemHealthBonus',
      TAVERN_SPELL_ATTACK_INCREASE: 'TavernSpellAttackBuff', TAVERN_SPELL_HEALTH_INCREASE: 'TavernSpellHealthBuff',
      TAVERN_SPELLS_PLAYED_THIS_GAME: 'TavernSpellsCastThisGame',
      BACON_ELEMENTAL_BUFFATKVALUE: 'ElementalAttackBuff', BACON_ELEMENTAL_BUFFHEALTHVALUE: 'ElementalHealthBuff',
      BACON_PIRATE_BUFFATKVALUE: 'PirateAttackBuff', BACON_PIRATE_BUFFHEALTHVALUE: 'PirateHealthBuff',
      BACON_PIRATES_PLAYED_THIS_GAME: 'PiratesPlayedThisGame', BACON_PIRATES_SUMMONED_THIS_GAME: 'PiratesSummonedThisGame',
      BACON_VOLUMIZER_ATTACK_BUFF: 'VolumizerAttackBuff', BACON_VOLUMIZER_HEALTH_BUFF: 'VolumizerHealthBuff',
      BACON_TASTY_LOBSTER_BUFF: 'TastyLobstersBuff',
    };
    const sources = [];
    const pe = this.playerEntity(isMe);
    if (pe) sources.push(pe);
    let transfer = null;
    for (const e of this.entities.values()) {
      if (e.cardId === 'Bacon_TagTransferPlayerE' && e.get('ZONE') === 'PLAY' && e.get('CONTROLLER') === ctrl
          && (!transfer || (e.touched || 0) > (transfer.touched || 0))) transfer = e;
    }
    if (transfer) sources.push(transfer);
    const gi = {};
    for (const src of sources) for (const [tag, field] of Object.entries(MAP)) {
      const v = src.tags[tag];
      if (typeof v === 'number') gi[field] = v;
    }
    // counters kept on player enchantments (script data 1)
    const PLAYER_ENCH = { BG25_008pe: 'EternalKnightsDeadThisGame', BG_TTN_401pe: 'AstralAutomatonsSummonedThisGame' };
    for (const e of this.entities.values()) {
      const field = PLAYER_ENCH[e.cardId];
      if (field && e.get('ZONE') === 'PLAY' && e.get('CONTROLLER') === ctrl) gi[field] = e.get('TAG_SCRIPT_DATA_NUM_1') | 0;
    }
    // "your Undead have +X Attack this game" (Plaguerunner, Comfy Coffin, ...): the Undead Army enchantment on Undead minions
    for (const e of this.entities.values()) {
      if (e.cardId !== 'BG25_011e2' || e.get('ZONE') !== 'PLAY' || e.get('CONTROLLER') !== ctrl) continue;
      gi.UndeadAttackBonus = Math.max(gi.UndeadAttackBonus | 0, e.get('TAG_SCRIPT_DATA_NUM_1') | 0);
    }
    // Beetle stats this game: Turquoise Skitterer / Ravaging Scorpid carry the full Beetle stats in script data 1/2 (base Beetle 2/2)
    for (const e of this.entities.values()) {
      if (!/^(BG31_809|BG36_209)(_G)?$/.test(e.cardId || '') || e.get('ZONE') !== 'PLAY' || e.get('CONTROLLER') !== ctrl) continue;
      const a = (e.get('TAG_SCRIPT_DATA_NUM_1') | 0) - 2, h = (e.get('TAG_SCRIPT_DATA_NUM_2') | 0) - 2;
      if (a > (gi.BeetleAttackBuff | 0)) gi.BeetleAttackBuff = a;
      if (h > (gi.BeetleHealthBuff | 0)) gi.BeetleHealthBuff = h;
    }
    return gi;
  }

  // Player-wide bonuses of MY player right now (recruit phase included), for the overlay's buff panel.
  // Values are the extra over the base (Blood Gem base +1/+1, Beetle base 2/2, Tavern spells as printed).
  myBuffs() {
    const hero = this.heroOf(true);
    if (!hero) return null;
    const ctrl = hero.get('CONTROLLER');
    const gi = this.globalInfo(ctrl, true);
    let freeRefresh = 0;
    for (const e of this.entities.values())
      if (e.cardId === 'Bacon_Free_Refresh_Player_Ench' && e.get('ZONE') === 'PLAY' && e.get('CONTROLLER') === ctrl)
        freeRefresh = Math.max(freeRefresh, e.get('BACON_FREE_REFRESH_COUNT') | 0);
    // my minions on the board and in hand: the overlay hides buffs that concern none of them
    const cards = [];
    for (const e of this.entities.values())
      if (e.cardId && e.get('CONTROLLER') === ctrl && e.get('CARDTYPE') === 'MINION' && ['PLAY', 'HAND'].includes(e.get('ZONE'))) cards.push(e.cardId);
    const n = (v) => v | 0;
    return {
      spell: [n(gi.TavernSpellAttackBuff), n(gi.TavernSpellHealthBuff)],
      gem: [n(gi.BloodGemAttackBonus), n(gi.BloodGemHealthBonus)],
      elemental: [n(gi.ElementalAttackBuff), n(gi.ElementalHealthBuff)],
      pirate: [n(gi.PirateAttackBuff), n(gi.PirateHealthBuff)],
      volumizer: [n(gi.VolumizerAttackBuff), n(gi.VolumizerHealthBuff)],
      beetle: [n(gi.BeetleAttackBuff), n(gi.BeetleHealthBuff)],
      undeadAtk: n(gi.UndeadAttackBonus),
      lobster: n(gi.TastyLobstersBuff),
      eternalKnights: n(gi.EternalKnightsDeadThisGame),
      automatons: n(gi.AstralAutomatonsSummonedThisGame),
      freeRefresh,
      cards,
    };
  }

  anomalies() {
    const out = [];
    for (const e of this.entities.values()) {
      if (e.get('CARDTYPE') === 'BATTLEGROUND_ANOMALY' && e.get('ZONE') === 'PLAY' && e.cardId) out.push(e.cardId);
    }
    return out;
  }

  validTribes() {
    return this.lobby?.ids?.length ? this.lobby.ids : undefined; // unknown: simulator falls back to all tribes
  }
}

module.exports = { GameState };
