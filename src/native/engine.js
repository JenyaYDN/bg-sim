'use strict';
// Bridge to the native C++ engine (native/bgsim): converts a BgsBattleInfo to the line protocol,
// decides whether the board is fully supported, runs the binary and returns the summary { won, tied, lost, damage…, sims }.
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const wasm = require('./wasm');
const { getEffectiveTechLevel, GameTag } = require('@firestone-hs/reference-data');
const { classify, isCleave } = require('./classify');

const BIN = path.join(__dirname, '..', '..', 'native', process.platform === 'win32' ? 'bgsim.exe' : 'bgsim');
const F = { TAUNT: 1, DS: 2, POISON: 4, VENOM: 8, REBORN: 16, WINDFURY: 32, MEGAWF: 64, STEALTH: 128, CLEAVE: 256, RESILIENT: 512 };
// card ids with a native implementation of their combat effect (filled as cards get implemented)
const FX = { NONE: 0, CTHUN: 1, YSHAARJ: 2, TITUS: 3, DR_BUFF_DEITY: 4, DR_SUMMON: 5, UNDERROT: 6, SKITTERER: 7, SCORPID: 8, NOOP_DR: 9, FISH: 10, BAT: 11,
  GEMS_SELF: 12, REFINER: 13, BONKER: 14, TUSKER: 15, VINEWEAVER: 16,
  LOBSTER: 17, DEVOLITIONIST: 18, DEATHSTRIDER: 19, RUNIC: 20, SHA: 21, MINDSLASHER: 22, ROOGUG: 23, BROODMOTHER: 24, SYNTHESIZER: 25, SANGUINE_CHAMPION: 26, HYENA: 27, WILDFIRE: 28, GLIM: 29, ETERNAL_KNIGHT: 30, DIREMUCK: 31,
  SCARLET: 32, MUMMIFIER: 33, LEEROY: 34, HUMMINGBIRD: 35, LEVIATHAN: 36, VINDICATOR: 37, PLAGUERUNNER: 38, GEIST: 39,
  WOLFPUP: 40, EUDORA: 41, HOPEBRINGER: 42, UVA: 43, UNDERDOG: 44, CAGE_GNAWER: 45, RECRUITER: 46, JELLY: 47, BANSHEE: 48, BANANA: 49,
  GOLDRINN: 50, SHADOWY: 51, HUMONGOZZ: 52, BLUE_WHELP: 53,
  PUPPETEER: 54, HOOKTAIL: 55, CZARINA: 56, SHADOW_DOUBT: 57, PROMO_DRAKE: 58, RAVAGER: 59, DEFLECTOR: 60, TYCOON: 61, SALVAGER: 62, STRIKER: 63, AMBER: 64, STRAIGHT_SHOT: 65,
  BOOM: 66, CYCLIST: 67, NADINA: 68, KODO: 69, JAILBIRD: 70, SNAZZY: 71, BILE: 72, SEAFLOOR: 73, GHAST: 74, CHORAL: 75, COSTUME: 76,
  HELLCALLER: 77, SURVIVOR: 78, BRUISER: 79, SKYGOLEM: 80,
  TW_DRAGONLING: 81, TW_GREENSKEEPER: 82, TW_DEATHSWARMER: 83, TW_PIPER: 84, TW_SAUROLISK: 85, TW_BASSGILL: 86, TW_SCOURFIN: 87, TW_RAGNAROS: 88, TW_GEOMANCER: 89, TW_JAZZER: 90, TW_EMBALMER: 91, TW_REDWHELP: 92, TW_HYENA: 93, TW_CHIMERA: 94, TW_GEIST: 95, TW_CHAMELEON: 96, TW_JUNGLEKING: 97, TW_DUSKMAW: 98, TW_BONKER: 99, TW_SEAGLASS: 100, TW_WARGHOUL: 101, TW_MRRRGLR: 102, TW_PEGGY: 103, TW_TIDERAZOR: 104, TW_TAMUZO: 105, TW_IMMORTAL: 106, TW_WHIRLOTRON: 107, TW_LILQUILBOAR: 108, TW_GHOULACABRA: 109, TW_GEMSPLITTER: 110, TW_DEADSTOMPER: 111, TW_CARETAKER: 112, TW_HAWKSTRIDER: 113, TW_ICKYIMP: 114, TW_STONEDRAKE: 115, TW_COLLECTOR: 116, TW_HAG: 117, TW_MYTHRAX: 118, TW_NESTSWARMER: 119,
  // BG37
  LAND_UPHEAVER: 120, PROTO_BUILDER: 121, HAMMER_HERO: 122, SARONITE: 123, CRYPT_CRAWLER: 124, TAINTED: 125, EYESTALK: 126, INFESTOR: 127,
  PREACHER: 128, HARDLIGHT: 129, MECHEREL: 130, DEFENSE_MECH: 131, NAPPER: 132, WARDEN: 133, REPLICATOR: 134, SHACKLED: 135, DJINNI: 136,
  DUELIST: 137, GEOPRIESTESS: 138, SERGEANT: 139, PHALANX: 140, TW_GNAWER: 141, SPAWN_NZOTH: 142, BUBBLEBOT: 143, EYE_GORATH: 144,
  LIGHT_GEN: 145, CONTORTIONIST: 146, RIBBITING: 147, SABERCAT: 148, NIGHTMARE: 149, AUTOMATON: 150, NZOTH: 151,
  KANGOR: 152, DEFLECTOBOT: 153, MACAW: 154, MANTID: 155, PEGGY: 156, PRICKLY: 157, THUNDER_ABOM: 158, CATACOMB: 159, EVOKER: 160, BLOODSNOUT: 161, TW_GOLDRINN: 162,
  BATTLECRUISER: 163, COLOSSUS: 164, CARRIER: 165, VOIDRAY: 166, ZERGLING: 167, HYDRALISK: 168, BANELING: 169, LURKER: 170, VIPER: 171,
  ULTRALISK: 172, SHREDDER: 173, FESTERGUT: 174, NELLIE: 175, TW_SMUGGLER: 176, MUTALISK: 177,
  THORNWITCH: 178, MOONBEAST: 179,
  SPIRIT_AIR: 180, TREANT: 181, ECLIPSION: 182, TAGGAWAG: 183, EPIC_EGG: 184, SQUIRREL: 185, TOMB_DIVER: 186, ARFUS: 187,
  BABY_YSHAARJ: 188, SOULKEEPER: 189, SANDY: 190, MOOSE: 191, CTHRAX: 192 };
// effects that come from enchantments on a minion (bits on the MIN line)
const ENCH_BITS = {
  BG36_MidGameEffect_000t9e2: 1,   // Admiration: SoC gain the Attack of the minion to the left
  BG36_MidGameEffect_000t16e: 2,   // Jaws of Death: SoC trigger this minion's Deathrattles
  BG36_MidGameEffect_000t2e2: 4,   // Defensive Sacrifice: Deathrattle give this minion's max Health to another friendly minion
  BG36_MidGameEffect_000t71e: 8,   // Hostility: SoC double this minion's Attack
  BG36_MidGameEffect_000te2: 16,   // Offensive Sacrifice: Deathrattle give this minion's Attack to another friendly minion
  BG36_MidGameEffect_000t7e2: 32,  // Resistance: SoC double this minion's Health
  BG36_MidGameEffect_000t81e: 64,  // Transcendence: SoC triple this minion's stats
  BG36_MidGameEffect_000t60e: 128, // Invulnerability: Immune while attacking
  BG36_MidGameEffect_000t61e: 256, // Golemancy: Deathrattle summon a Golem with this minion's stats
  BG36_MidGameEffect_000t89e: 512, // Worship: SoC gain the stats of your Deity
  BG36_MidGameEffect_000t90e: 1024, // Doppelganger: SoC summon a copy of this
  BG36_MidGameEffect_000t12e: 2048, // Persisting Horror: Reborn with full stats and Bonus Keywords
  BG36_MidGameEffect_000t30e: 4096, // Spell Siphon (+3/+3 per Tavern spell)
  BG36_MidGameEffect_000t30te: 8192, // Spell Siphon (+2/+2 per Tavern spell)
  BG36_MidGameEffect_000t29e: 16384, // Death's Embrace: +2/+2 for each friendly Deathrattle triggered
  BG36_MidGameEffect_000t29te: 32768, // Death's Embrace: +1/+1 for each friendly Deathrattle triggered
  BG25_HERO_103pe: 65536,            // Impending Death: Rapid Reanimation's target
  BG30_MagicItem_952e: 131072,       // Jarred Frostling: Deathrattle summon a Flourishing Frostling
  BG22_HERO_001p_t1e: 524288,        // Bru'kan Element: Earth (Deathrattle: summon a 1/1 Elemental)
  BG21_HERO_030pe: 4194304,          // Sneed's Replicate: Deathrattle summon a random minion from a Tier lower
  BG31_HERO_801ptje: 2048,           // Battlecruiser Ultra-Capacitor: Reborn with full Health and enchantments
};
const GOLEM_TOKEN = 'BG29_864t';
// hero powers with a combat effect: cardId -> effect code on the HERO line
const HERO_FX = { BG22_HERO_001p_t2: 1, TB_BaconShop_HP_069: 2, BG22_HERO_002p: 3, TB_BaconShop_HP_107: 4, BG22_HERO_003p: 5, BG22_HERO_305p: 6, BG23_HERO_201p: 7, BG25_HERO_103p: 8, TB_BaconShop_HP_103: 9,
  TB_BaconShop_HP_019: 10, TB_BaconShop_HP_027: 11, TB_BaconShop_HP_043: 12, TB_BaconShop_HP_037a: 13, TB_BaconShop_HP_061: 14, TB_BaconShop_HP_086: 15,
  BG20_HERO_282p: 16, BG22_HERO_000p_t1: 17, BG22_HERO_000p_t2: 18, BG22_HERO_000p_t3: 19, BG22_HERO_000p_t4: 20,
  BG22_HERO_001p_t1: 21, BG22_HERO_001p_t1_s: 21, BG22_HERO_001p_t3: 22, BG22_HERO_001p_t3_s: 22, BG22_HERO_001p_t4: 23, BG22_HERO_001p_t4_s: 23,
  TB_BaconShop_HP_017: 24, BG20_HERO_100p: 25 };  // + Rokara: after a friendly minion kills an enemy, +1 Attack  // + Wingmen, Frostwolf Fervor, Sprout It Out!, Stormpike Strength
const HANDLED_HERO_POWERS = ['BG22_HERO_000p_Alt',  // Lock and Load (LOCKLOAD line)
  'TB_BaconShop_HP_085t',  // Tavern Lighting: Tavern spell bonus (GI line)
  'BG20_HERO_102p', 'BG21_HERO_000p', 'TB_BaconShop_HP_022e',
  'BG22_HERO_001p',  // Bru'kan before choosing an Element (the chosen one is in HERO_FX)
  ...'a b c d e f h i j a2 a3 a4 a5 a6 a7 b2 b3 b4 b5 b6 b7 c2 c3 c4 c5 c6 c7 d2 d3 d4 d5 d6 d7 e2 e3 e4 e5 e6 e7 f2 f3 f4 h2 h3 i2 j2'.split(' ').map((x) => 'BG31_HERO_801pt' + x)];  // Battlecruiser upgrades (cards; effects via enchantments)  // Saurfang / Cariel / Shudderwock: Tavern only
// classic secrets that trigger when a friendly minion is attacked -> SECRET line codes
const SECRETS = { TB_Bacon_Secrets_07: 1, TB_Bacon_Secrets_04: 2, TB_Bacon_Secrets_15: 3, TB_Bacon_Secrets_15b: 4,
  TB_Bacon_Secrets_02: 5, TB_Bacon_Secrets_01: 6, TB_Bacon_Secrets_01b: 7,
  TB_Bacon_Secrets_10: 8, TB_Bacon_Secrets_10b: 9, TB_Bacon_Secrets_08: 10,
  BG28_573: 11, BG31_889: 12, BG34_889: 13 };  // Start of Combat Tavern spells: Upper Hand, Sharing is Caring, Brood of Nozdormu  // death phase: Redemption, Better Redemption, Avenge  // Fire Invocation: SoC double your left-most minion's Attack (if used this turn)
// EFFECTS: cardId -> { fx, p1, p2, token, count }
const BEETLE = 'BG28_603t', BEETLE_G = 'BG28_603t';  // golden cards summon two regular Beetles (stats come from the source's script data)
const E = (fx, extra = {}) => ({ fx, p1: 0, p2: 0, token: null, count: 0, ...extra });
const duo = (id, fx) => ({ [id]: E(fx, { p1: 1 }), [id + '_G']: E(fx, { p1: 2 }) });
const EFFECTS = {
  // Deity minions (awakened by the Secret Deity)
  BGFYM_000: E(FX.CTHUN, { p1: 1 }), BGFYM_000_G: E(FX.CTHUN, { p1: 2 }),
  BGFYM_011: E(FX.YSHAARJ, { p1: 2 }), BGFYM_011_G: E(FX.YSHAARJ, { p1: 4 }),
  // Your Deathrattles trigger an extra time / 2 extra times
  BG25_354: E(FX.TITUS, { p1: 1 }), BG25_354_G: E(FX.TITUS, { p1: 2 }),
  // Deathrattle: Give your Deity +X/+Y (X/Y = the entity's script data)
  BG36_318: E(FX.DR_BUFF_DEITY), BG36_318_G: E(FX.DR_BUFF_DEITY),
  BG36_113: E(FX.DR_BUFF_DEITY), BG36_113_G: E(FX.DR_BUFF_DEITY),
  // Deathrattle: summon Beetles with the entity's {0}/{1}
  BG31_803: E(FX.DR_SUMMON, { p1: 1, token: BEETLE, count: 1 }), BG31_803_G: E(FX.DR_SUMMON, { p1: 1, token: BEETLE_G, count: 2 }),
  BG31_801: E(FX.DR_SUMMON, { p1: 1, token: BEETLE, count: 1 }), BG31_801_G: E(FX.DR_SUMMON, { p1: 1, token: BEETLE_G, count: 2 }),
  BG31_809: E(FX.SKITTERER, { token: BEETLE, count: 1 }), BG31_809_G: E(FX.SKITTERER, { token: BEETLE_G, count: 2 }),
  BG36_209: E(FX.SCORPID, { token: BEETLE, count: 1 }), BG36_209_G: E(FX.SCORPID, { token: BEETLE_G, count: 2 }),
  // Harmless Bonehead: two / four 1/1 Skeletons
  BG28_300: E(FX.DR_SUMMON, { token: 'BG_ICC_026t', count: 2 }), BG28_300_G: E(FX.DR_SUMMON, { token: 'BG_ICC_026t', count: 4 }),
  // Underrot Spawn: summon 0/2 Taunt Tentacle(s), give your minions +X Attack
  BG36_116: E(FX.UNDERROT, { token: 'BGFYM_002t', count: 1 }), BG36_116_G: E(FX.UNDERROT, { token: 'BGFYM_002t', count: 2 }),
  // Fish of N'Zoth (and its skin): gains the Deathrattles of friendly minions that die; golden gains them twice
  TB_BaconShop_HP_105t: E(FX.FISH, { p1: 1 }), TB_BaconShop_HP_105t_SKIN_A: E(FX.FISH, { p1: 1 }), TB_BaconShop_HP_105t_SKIN_A_G: E(FX.FISH, { p1: 2 }),
  TB_BaconUps_307: E(FX.FISH, { p1: 2 }),  // golden Fish of N'Zoth
  // Flittering Bat: Rally summon one / two {0}/{1} Foraging Bats
  BG36_200: E(FX.BAT, { token: 'BG36_200t', count: 1 }), BG36_200_G: E(FX.BAT, { token: 'BG36_200t', count: 2 }),
  // Blood Gems
  BG33_886: E(FX.GEMS_SELF, { p1: 1 }), BG33_886_G: E(FX.GEMS_SELF, { p1: 2 }),       // Tusked Camper
  BG33_885: E(FX.REFINER, { p1: 1 }), BG33_885_G: E(FX.REFINER, { p1: 2 }),           // Sanguine Refiner
  BG20_104: E(FX.BONKER, { p1: 1 }), BG20_104_G: E(FX.BONKER, { p1: 2 }),             // Bonker
  BG33_430: E(FX.TUSKER, { p1: 1 }), BG33_430_G: E(FX.TUSKER, { p1: 2 }),             // Prodigious Tusker
  BG33_883: E(FX.VINEWEAVER), BG33_883_G: E(FX.VINEWEAVER),                           // Razorfen Vineweaver ({0} gems)
  BG36_202: E(FX.LOBSTER, { p1: 1 }), BG36_202_G: E(FX.LOBSTER, { p1: 2 }),             // Tasty Lobster
  BG36_102: E(FX.DEVOLITIONIST, { p1: 1 }), BG36_102_G: E(FX.DEVOLITIONIST, { p1: 2 }), // De-volition-ist
  BG36_208: E(FX.DEATHSTRIDER, { p1: 1 }), BG36_208_G: E(FX.DEATHSTRIDER, { p1: 2 }),   // Deathstrider
  BG36_245: E(FX.RUNIC, { p1: 2 }), BG36_245_G: E(FX.RUNIC, { p1: 4 }),                 // Runic Arcanist: SoC cast Shiny Ring
  BG36_111: E(FX.SHA, { p1: 1 }), BG36_111_G: E(FX.SHA, { p1: 2 }),                     // Sha of Fear (on Tavern spell cast)
  BG36_108: E(FX.MINDSLASHER, { p1: 1 }), BG36_108_G: E(FX.MINDSLASHER, { p1: 2 }),     // Vicious Mindslasher (on Tavern spell cast)
  BG32_820: E(FX.NOOP_DR), BG32_820_G: E(FX.NOOP_DR),                                   // Firescale Hoarder: Deathrattle get a Shiny Ring
  BG36_730: E(FX.NOOP_DR), BG36_730_G: E(FX.NOOP_DR),                                   // Trapped Clapper: Deathrattle add Fodder to Refreshes
  BG34_682: E(FX.NOOP_DR), BG34_682_G: E(FX.NOOP_DR),                                   // Razorfen Flapper: Deathrattle get a card
  BG36_103: E(FX.NOOP_DR), BG36_103_G: E(FX.NOOP_DR),                                   // N'raqi Sapper: Deathrattle get a card
  BG28_583: E(FX.ROOGUG, { p1: 1 }), BG28_583_G: E(FX.ROOGUG, { p1: 2 }),               // Geomagus Roogug
  BG36_849: E(FX.BROODMOTHER, { p1: 1 }), BG36_849_G: E(FX.BROODMOTHER, { p1: 2 }),     // Heroic Broodmother
  BG26_963: E(FX.SYNTHESIZER, { p1: 1 }), BG26_963_G: E(FX.SYNTHESIZER, { p1: 2 }),     // Electric Synthesizer
  BG23_017: E(FX.SANGUINE_CHAMPION), BG23_017_G: E(FX.SANGUINE_CHAMPION),               // Sanguine Champion
  BG36_210: E(FX.HYENA, { token: 'BG36_202' }), BG36_210_G: E(FX.HYENA, { token: 'BG36_202_G' }), // Hoarding Hyena
  BGS_126: E(FX.WILDFIRE, { p1: 1 }), TB_BaconUps_166: E(FX.WILDFIRE, { p1: 2 }),       // Wildfire Elemental
  BG34_856: E(FX.NOOP_DR), BG34_856_G: E(FX.NOOP_DR),                                   // Waveling: Deathrattle affects the Tavern
  BG36_101: E(FX.NOOP_DR), BG36_101_G: E(FX.NOOP_DR),                                   // Unwilling Slacker: Deathrattle get a spell
  BG25_010: E(FX.DR_SUMMON, { token: 'BG25_010t', count: 1 }), BG25_010_G: E(FX.DR_SUMMON, { token: 'BG25_010t', count: 2 }), // Handless Forsaken
  BG29_888: E(FX.GLIM, { p1: 1 }), BG29_888_G: E(FX.GLIM, { p1: 2 }),                   // Glim Guardian: Rally gain Attack
  BG25_008: E(FX.ETERNAL_KNIGHT), BG25_008_G: E(FX.ETERNAL_KNIGHT),                     // Eternal Knight
  BG27_556: E(FX.DIREMUCK, { p1: 1 }), BG27_556_G: E(FX.DIREMUCK, { p1: 2 }),           // Diremuck Forager
  BG25_022: E(FX.SCARLET, { p1: 1 }), BG25_022_G: E(FX.SCARLET, { p1: 2 }),             // Scarlet Skull
  BG28_309: E(FX.MUMMIFIER, { p1: 1 }), BG28_309_G: E(FX.MUMMIFIER, { p1: 2 }),         // Mummifier
  BG23_318: E(FX.LEEROY), BG23_318_G: E(FX.LEEROY),                                     // Leeroy the Reckless
  BG26_805: E(FX.HUMMINGBIRD, { p1: 1 }), BG26_805_G: E(FX.HUMMINGBIRD, { p1: 2 }),     // Humming Bird
  BG35_602: E(FX.LEVIATHAN, { p1: 1 }), BG35_602_G: E(FX.LEVIATHAN, { p1: 2 }),         // Lurking Leviathan
  BG36_241: E(FX.VINDICATOR, { p1: 1 }), BG36_241_G: E(FX.VINDICATOR, { p1: 2 }),       // Crimson Vindicator
  BG34_690: E(FX.PLAGUERUNNER, { p1: 1 }), BG34_690_G: E(FX.PLAGUERUNNER, { p1: 2 }),   // Plaguerunner
  BG32_880: E(FX.GEIST), BG32_880_G: E(FX.GEIST),                                       // Friendly Geist
  BG36_854: E(FX.NOOP_DR), BG36_854_G: E(FX.NOOP_DR),                                   // Rescue Bot: Deathrattle get a card
  BG29_611: E(FX.DR_SUMMON, { token: 'BOT_312t', count: 1 }), BG29_611_G: E(FX.DR_SUMMON, { token: 'TB_BaconUps_032t', count: 1 }), // Cord Puller
  BG30_125: E(FX.DR_SUMMON, { token: 'BG_ICC_026t', count: 3 }), BG30_125_G: E(FX.DR_SUMMON, { token: 'BG_ICC_026t', count: 6 }), // Cadaver Caretaker
  BG36_207: E(FX.WOLFPUP), BG36_207_G: E(FX.WOLFPUP),                                   // Wolf Pup: Rally other minions +sd1/+sd2
  BG33_828: E(FX.EUDORA, { p1: 1 }), BG33_828_G: E(FX.EUDORA, { p1: 2 }),               // Ship Master Eudora
  BG36_364: E(FX.HOPEBRINGER), BG36_364_G: E(FX.HOPEBRINGER),                           // Hopebringer
  BG31_810: E(FX.UVA), BG31_810_G: E(FX.UVA),                                           // Ultraviolet Ascendant
  BG34_604: E(FX.UNDERDOG, { p1: 1 }), BG34_604_G: E(FX.UNDERDOG, { p1: 2 }),           // Heroic Underdog
  BG36_211: E(FX.CAGE_GNAWER), BG36_211_G: E(FX.CAGE_GNAWER),                           // Cage Gnawer
  BG29_816: E(FX.RECRUITER), BG29_816_G: E(FX.RECRUITER),                               // Roaring Recruiter
  BG25_005: E(FX.JELLY), BG25_005_G: E(FX.JELLY),                                       // Jelly Belly
  BG36_514: E(FX.BANSHEE), BG36_514_G: E(FX.BANSHEE),                                   // Barrier Banshee
  BG26_802: E(FX.BANANA, { p1: 2 }), BG26_802_G: E(FX.BANANA, { p1: 3 }),               // Banana Slamma
  BGS_018: E(FX.GOLDRINN), TB_BaconUps_085: E(FX.GOLDRINN),                             // Goldrinn
  BG25_HERO_103_Buddy: E(FX.SHADOWY, { p1: 1 }), BG25_HERO_103_Buddy_G: E(FX.SHADOWY, { p1: 2 }), // Shadowy Construct
  BG32_341: E(FX.HUMONGOZZ, { p1: 1 }), BG32_341_G: E(FX.HUMONGOZZ, { p1: 2 }),         // Humon'gozz
  BG33_924: E(FX.BLUE_WHELP), BG33_924_G: E(FX.BLUE_WHELP),                             // Blue Whelp
  // Deathrattle / Avenge: a card to hand, or a Tavern effect
  ...Object.fromEntries(['BG36_731', 'BG36_362', 'BG36_521', 'BG34_Giant_582', 'BG34_Giant_302']
    .flatMap((id) => [[id, E(FX.NOOP_DR)], [id + '_G', E(FX.NOOP_DR)]])),
  // "Battlecry and Deathrattle: get a card / gold / buff the Tavern" — nothing on the board in combat
  ...Object.fromEntries(['BG27_016', 'BG32_111', 'BG33_821', 'BG34_Giant_001', 'BG34_633', 'BG35_881']
    .flatMap((id) => [[id, E(FX.NOOP_DR)], [id + '_G', E(FX.NOOP_DR)]])),
  // Deathrattles that do nothing on the board (cards to hand, gold, future Tavern spells)
  BG34_171: E(FX.NOOP_DR), BG34_171_G: E(FX.NOOP_DR),
  BG36_104: E(FX.PUPPETEER), BG36_104_G: E(FX.PUPPETEER),                               // Dark Puppeteer: DR Tavern spells +sd1 Health
  BG27_005: E(FX.HOOKTAIL, { p1: 1 }), BG27_005_G: E(FX.HOOKTAIL, { p1: 2 }),           // Timecap'n Hooktail (on Tavern spell)
  BG28_741: E(FX.CZARINA, { p1: 1 }), BG28_741_G: E(FX.CZARINA, { p1: 2 }),             // Charging Czarina (on Tavern spell)
  BG36_109: E(FX.SHADOW_DOUBT), BG36_109_G: E(FX.SHADOW_DOUBT),
  BG31_835: E(FX.STRIKER, { p1: 1 }), BG31_835_G: E(FX.STRIKER, { p1: 2 }),             // Deathly Striker (random Undead: approximation)
  BG31_999: E(FX.SALVAGER, { p1: 1 }), BG31_999_G: E(FX.SALVAGER, { p1: 2 }),           // Stitched Salvager
  BG27_017: E(FX.RAVAGER, { p1: 1 }), BG27_017_G: E(FX.RAVAGER, { p1: 2 }),             // Obsidian Ravager
  BG34_405: E(FX.DEFLECTOR), BG34_405_G: E(FX.DEFLECTOR),
  BG25_009: E(FX.DR_SUMMON, { token: 'BG25_008', count: 1 }), BG25_009_G: E(FX.DR_SUMMON, { token: 'BG25_008_G', count: 1 }), // Eternal Summoner
  BG34_403: E(FX.TYCOON, { token: 'BG25_008' }), BG34_403_G: E(FX.TYCOON, { token: 'BG25_008_G' }), // Eternal Tycoon: Avenge summon a Knight                               // Relentless Deflector
  BG24_500: E(FX.AMBER, { p1: 1 }), BG24_500_G: E(FX.AMBER, { p1: 2 }),                 // Amber Guardian: SoC Dragon(s) +sd1/+sd2 and Divine Shield
  BG25_016: E(FX.STRAIGHT_SHOT), BG25_016_G: E(FX.STRAIGHT_SHOT),                       // Sin'dorei Straight Shot: Rally remove Reborn and Taunt from the target
  BG36_620: E(FX.BOOM, { p1: 1 }), BG36_620_G: E(FX.BOOM, { p1: 2 }),                   // Boom-in-a-Box: SoC sd1 damage to all other minions
  BG31_925: E(FX.CYCLIST, { p1: 1 }), BG31_925_G: E(FX.CYCLIST, { p1: 2 }),             // Showy Cyclist: DR your Naga +sd2/+sd4
  BGS_040: E(FX.NADINA, { p1: 1 }), TB_BaconUps_154: E(FX.NADINA, { p1: 2 }),           // Nadina the Red: DR 3/6 Dragons Divine Shield
  BG34_322: E(FX.KODO, { p1: 1 }), BG34_322_G: E(FX.KODO, { p1: 2 }),                   // Stalwart Kodo
  BG36_333: E(FX.JAILBIRD, { p1: 1 }), BG36_333_G: E(FX.JAILBIRD, { p1: 2 }),           // Jailbird Juggernaut
  BG36_515: E(FX.SNAZZY, { p1: 1 }), BG36_515_G: E(FX.SNAZZY, { p1: 2 }),               // Snazzy Phantom
  BG33_318: E(FX.BILE, { p1: 1 }), BG33_318_G: E(FX.BILE, { p1: 2 }),                   // Bile Spitter: Rally Murloc(s) Venomous
  BG34_925: E(FX.SEAFLOOR, { p1: 1 }), BG34_925_G: E(FX.SEAFLOOR, { p1: 2 }),           // Seafloor Recruiter: Rally cast Chef's Choice (card to hand)
  BGS_008: E(FX.GHAST, { p1: 1 }), TB_BaconUps_057: E(FX.GHAST, { p1: 2 }), TRLA_149: E(FX.GHAST, { p1: 1 }), // Ghastcoiler
  BG26_354: E(FX.CHORAL, { p1: 1 }), BG26_354_G: E(FX.CHORAL, { p1: 2 }),               // Choral Mrrrglr: SoC gain stats of minions in hand
  BG34_142: E(FX.COSTUME, { p1: 1 }), BG34_142_G: E(FX.COSTUME, { p1: 2 }),             // Costume Enthusiast: SoC gain highest Attack in hand
  BG33_155: E(FX.HELLCALLER), BG33_155_G: E(FX.HELLCALLER),                             // Devout Hellcaller
  BG35_814: E(FX.SURVIVOR), BG35_814_G: E(FX.SURVIVOR),                                 // Scarlet Survivor: at sd1 Attack gain Divine Shield
  BG35_921: E(FX.BRUISER), BG35_921_G: E(FX.BRUISER),                                   // Abyssal Bruiser: +sd per Tavern spell cast
  BG35_342: E(FX.SKYGOLEM), BG35_342_G: E(FX.SKYGOLEM),                                 // Falling Sky Golem: +sd per Deathrattle triggered
  BG35_604: E(FX.DR_SUMMON, { token: 'BG19_010', count: 2 }), BG35_604_G: E(FX.DR_SUMMON, { token: 'BG19_010_G', count: 2 }), // Sewer Lord
  BG19_010: E(FX.DR_SUMMON, { token: 'BG19_010t', count: 1 }), BG19_010_G: E(FX.DR_SUMMON, { token: 'BG19_010_Gt', count: 1 }), // Sewer Rat
  BG34_319: E(FX.NOOP_DR), BG34_319_G: E(FX.NOOP_DR),                                   // Highkeeper Ra: DR/Rally get a Tier 6 minion
  BG32_336: E(FX.NOOP_DR), BG32_336_G: E(FX.NOOP_DR),                                   // Gormling Gourmet: DR get a Seafood Stew
  // Timewarped minions (p1 = 2 for golden)
  ...Object.fromEntries(Object.entries({"BG34_Giant_029": "TW_DRAGONLING", "BG34_Giant_041": "TW_GREENSKEEPER", "BG34_Giant_081": "TW_DEATHSWARMER", "BG34_Giant_069": "TW_PIPER", "BG34_Giant_202": "TW_SAUROLISK", "BG34_Giant_071": "TW_BASSGILL", "BG34_Giant_017": "TW_SCOURFIN", "BG34_Giant_580": "TW_RAGNAROS", "BG34_Giant_305": "TW_GEOMANCER", "BG34_Giant_306": "TW_JAZZER", "BG34_Giant_332": "TW_EMBALMER", "BG34_Giant_091": "TW_REDWHELP", "BG34_Giant_581": "TW_HYENA", "BG34_Giant_679": "TW_CHIMERA", "BG34_Giant_034": "TW_GEIST", "BG34_Giant_042": "TW_CHAMELEON", "BG34_PreMadeChamp_004": "TW_JUNGLEKING", "BG34_PreMadeChamp_020": "TW_DUSKMAW", "BG34_Giant_102": "TW_BONKER", "BG34_Giant_110": "TW_SEAGLASS", "BG34_Giant_331": "TW_WARGHOUL", "BG34_Giant_321": "TW_MRRRGLR", "BG34_Giant_327": "TW_PEGGY", "BG34_Giant_328": "TW_TIDERAZOR", "BG34_Giant_595": "TW_TAMUZO", "BG34_Giant_597": "TW_IMMORTAL", "BG34_Giant_599": "TW_WHIRLOTRON", "BG34_Giant_608": "TW_LILQUILBOAR", "BG34_Giant_609": "TW_GHOULACABRA", "BG34_Giant_644": "TW_GEMSPLITTER", "BG34_Giant_654": "TW_DEADSTOMPER", "BG34_Giant_618": "TW_CARETAKER", "BG34_Giant_370": "TW_HAWKSTRIDER", "BG34_Giant_674": "TW_ICKYIMP", "BG34_Giant_675": "TW_STONEDRAKE", "BG34_Giant_680": "TW_COLLECTOR", "BG34_Giant_342": "TW_HAG", "BG34_Giant_684": "TW_MYTHRAX", "BG34_Giant_687": "TW_NESTSWARMER"}).flatMap(([id, fx]) => [[id, E(FX[fx], { p1: 1 })], [id + '_G', E(FX[fx], { p1: 2 })]])),
  ...Object.fromEntries(['BG34_Giant_204', 'BG34_Giant_304', 'BG34_Giant_584', 'BG34_PreMadeChamp_031', 'BG34_PreMadeChamp_067', 'BG34_Giant_325',
    'BG34_PreMadeChamp_091', 'BG34_Giant_330'].flatMap((id) => [[id, E(FX.NOOP_DR)], [id + '_G', E(FX.NOOP_DR)]])),  // Timewarped: Deathrattle get a card / gold
  // BG37 (p1 = 2 for golden where the effect repeats)
  ...Object.fromEntries(Object.entries({ BG37_014: 'LAND_UPHEAVER', BG37_019: 'HAMMER_HERO', BG37_039: 'SARONITE', BG37_042: 'CRYPT_CRAWLER',
    BG37_049: 'TAINTED', BG37_050: 'EYESTALK', BG37_054: 'PREACHER', BG37_176: 'HARDLIGHT', BG37_181: 'MECHEREL', BG37_182: 'DEFENSE_MECH',
    BG37_006: 'NAPPER', BG37_510: 'WARDEN', BG37_876: 'SHACKLED', BG37_887: 'DJINNI', BG37_888: 'DUELIST', BG37_034: 'GEOPRIESTESS',
    BG37_Giant_820: 'SERGEANT', BG37_Giant_894: 'PHALANX', BG37_Giant_303: 'TW_GNAWER', BG37_Giant_531: 'SPAWN_NZOTH', BG37_Giant_172: 'BUBBLEBOT',
    BG37_Giant_534: 'EYE_GORATH', BG37_178: 'LIGHT_GEN', BG37_Giant_806: 'CONTORTIONIST', BG37_323: 'RIBBITING', BG37_Giant_823: 'SABERCAT',
    BG37_Giant_822: 'NIGHTMARE', BG_TTN_401: 'AUTOMATON', BGFYM_009: 'NZOTH' })
    .flatMap(([id, fx]) => [[id, E(FX[fx], { p1: 1 })], [id + '_G', E(FX[fx], { p1: 2 })]])),
  // hero-power minions: Raynor's Battlecruiser, Artanis' Protoss, Kerrigan's Zerg, Sneed's Shredder (p1 = 2 golden)
  ...Object.fromEntries(Object.entries({ BG31_HERO_801pt: 'BATTLECRUISER', BG31_HERO_802pt: 'COLOSSUS', BG31_HERO_802pt1: 'CARRIER',
    BG31_HERO_802pt4: 'TW_IMMORTAL', BG31_HERO_802pt5: 'VOIDRAY', BG31_HERO_811t2: 'ZERGLING', BG31_HERO_811t4: 'HYDRALISK',
    BG31_HERO_811t5: 'BANELING', BG31_HERO_811t6: 'MUTALISK', BG31_HERO_811t7: 'LURKER', BG31_HERO_811t8: 'VIPER', BG31_HERO_811t10: 'ULTRALISK',
    BG21_HERO_030t: 'SHREDDER', BG34_Giant_590: 'FESTERGUT', BG25_HERO_100_Buddy: 'FESTERGUT', BG34_Giant_074t: 'NELLIE', BG34_Giant_064: 'TW_SMUGGLER' })
    .flatMap(([id, fx]) => [[id, E(FX[fx], { p1: 1 })], [id + '_G', E(FX[fx], { p1: 2 })]])),
  // older cards back in the pool with BG37
  BGS_012: E(FX.KANGOR, { p1: 1 }), TB_BaconUps_087: E(FX.KANGOR, { p1: 2 }),                 // Kangor's Apprentice
  BGS_071: E(FX.DEFLECTOBOT), TB_BaconUps_123: E(FX.DEFLECTOBOT),                             // Deflect-o-Bot
  BGS_078: E(FX.MACAW, { p1: 1 }), TB_BaconUps_135: E(FX.MACAW, { p1: 2 }),                   // Monstrous Macaw
  BG22_402: E(FX.MANTID, { p1: 1 }), BG22_402_G: E(FX.MANTID, { p1: 2 }),                     // Mantid Queen
  BG25_032: E(FX.PEGGY, { p1: 1 }), BG25_032_G: E(FX.PEGGY, { p1: 2 }),                       // Peggy Sturdybone
  BG26_160: E(FX.PRICKLY, { p1: 1 }), BG26_160_G: E(FX.PRICKLY, { p1: 2 }),                   // Prickly Piper
  BG30_124: E(FX.THUNDER_ABOM), BG30_124_G: E(FX.THUNDER_ABOM),                               // Thundering Abomination
  BG30_129: E(FX.CATACOMB), BG30_129_G: E(FX.CATACOMB),                                       // Catacomb Crasher
  BG32_822: E(FX.EVOKER), BG32_822_G: E(FX.EVOKER),                                           // Fire-forged Evoker
  BG33_884: E(FX.BLOODSNOUT), BG33_884_G: E(FX.BLOODSNOUT),                                   // Bloodsnout Warlord
  BG34_Giant_362: E(FX.TW_GOLDRINN, { p1: 1 }), BG34_Giant_362_G: E(FX.TW_GOLDRINN, { p1: 2 }), // Timewarped Goldrinn
  BG26_867: E(FX.TW_LILQUILBOAR, { p1: 1 }), BG26_867_G: E(FX.TW_LILQUILBOAR, { p1: 2 }),     // Three Lil' Quilboar: 3/6 Blood Gems on your Quilboar
  BG26_800: E(FX.DR_SUMMON, { token: 'BG26_800t', count: 2 }), BG26_800_G: E(FX.DR_SUMMON, { token: 'BG26_800_Gt', count: 4 }), // Manasaber
  BG32_172: E(FX.DR_SUMMON, { token: 'BG_TTN_401', count: 1 }), BG32_172_G: E(FX.DR_SUMMON, { token: 'BG_TTN_401_G', count: 1 }), // Auto Assembler
  ...Object.fromEntries(['BGS_121:TB_BaconUps_165', 'BG26_148:BG26_148_G', 'BG32_891:BG32_891_G', 'BG33_809:BG33_809_G', 'BG34_694:BG34_694_G',
    'BG35_432:BG35_432_G', 'BG35_143:BG35_143_G'].flatMap((p) => p.split(':').map((id) => [id, E(FX.NOOP_DR)]))),  // Deathrattle: get a card
  BG37_018: E(FX.PROTO_BUILDER, { token: 'BG_TTN_401' }), BG37_018_G: E(FX.PROTO_BUILDER, { token: 'BG_TTN_401_G' }),  // Prototype Builder
  BG37_051: E(FX.INFESTOR, { count: 2 }), BG37_051_G: E(FX.INFESTOR, { count: 4 }),                                   // Underrot Infestor
  BG37_515: E(FX.REPLICATOR, { token: 'BG37_515' }), BG37_515_G: E(FX.REPLICATOR, { token: 'BG37_515_G' }),           // Timewarped Replicator
  BG37_Giant_528: E(FX.DR_BUFF_DEITY), BG37_Giant_528_G: E(FX.DR_BUFF_DEITY),                                         // Timewarped Converter
  BG37_Giant_900: E(FX.DR_SUMMON, { token: 'BG_UNG_999t2t1', count: 2 }), BG37_Giant_900_G: E(FX.DR_SUMMON, { token: 'BG_UNG_999t2t1', count: 4 }), // Timewarped Amalgadon
  BG37_037: E(FX.THORNWITCH), BG37_037_G: E(FX.THORNWITCH),     // Tenacious Thorn-witch: Mission on spells cast on it (Blood Gems in combat)
  BG37_328: E(FX.MOONBEAST), BG37_328_G: E(FX.MOONBEAST),
  // Duos: Buddies and Duos-only minions (p1 2 = golden)
  ...duo('TB_BaconShop_HERO_76_Buddy', FX.SPIRIT_AIR),    // Spirit of Air: Deathrattle: a friendly minion gets Windfury, Divine Shield, Taunt
  ...duo('TB_BaconShop_HERO_95_Buddy', FX.TREANT),        // Wandering Treant: friendly Taunt attacked -> your minions +1/+1
  ...duo('TB_BaconShop_HERO_08_Buddy', FX.ECLIPSION),     // Eclipsion Illidari: first attacker Immune while attacking
  ...duo('TB_BaconShop_HERO_14_Buddy', FX.TAGGAWAG),      // Elder Taggawag: SoC 4 types -> gain highest Attack / Health
  ...duo('TB_BaconShop_HERO_43_Buddy', FX.EPIC_EGG),      // Brann's Epic Egg: Deathrattle: summon and get a Battlecry minion
  ...duo('TB_BaconShop_HERO_17_Buddy', FX.SQUIRREL),      // Elementium Squirrel Bomb: 4 damage per friendly Mech dead
  ...duo('TB_BaconShop_HERO_41_Buddy', FX.TOMB_DIVER),    // Sr. Tomb Diver: Deathrattle: right-most minion Golden
  ...duo('TB_BaconShop_HERO_22_Buddy', FX.ARFUS),         // Arfus: a friendly Reborn minion gets this one's Attack
  ...duo('TB_BaconShop_HERO_92_Buddy', FX.BABY_YSHAARJ),  // Baby Y'Shaarj: a minion of your Tier summoned -> +1/+1
  ...duo('TB_BaconShop_HERO_702_Buddy', FX.SOULKEEPER),   // Mawsworn Soulkeeper: Deathrattle: summon 2 random Undead
  ...duo('BGDUO_125', FX.SANDY),                          // Sandy: SoC transform into the teammate's highest-Health minion
  ...duo('BGDUO_105', FX.MOOSE),                          // Magnanimoose: Deathrattle: copy a teammate's minion (1 Health)
  ...duo('BGDUO_701', FX.CTHRAX),                         // C'Thrax Wrecker: Deathrattle / Rally: team's Deities +sd1/+sd2         // Elder Moonbeast: spell on it -> your Beasts +sd1/+sd2 this game
  BG37_330: E(FX.DR_SUMMON, { p1: 1, token: 'BG37_330t', count: 1 }), BG37_330_G: E(FX.DR_SUMMON, { p1: 1, token: 'BG37_330_Gt', count: 1 }),   // U'cha: sd1/sd2 Monkey
  // BG37 Deathrattles that only give cards (and Timewarped Rylak: Battlecries are not simulated — approximation)
  ...Object.fromEntries(['BG37_016', 'BG37_304', 'BG37_Giant_830', 'BG37_Giant_816', 'BG37_514', 'BG37_326', 'BG37_Giant_302', 'BG37_Giant_230',
    'BG37_Giant_535', 'BG37_Giant_400', 'BG37_Giant_300'].flatMap((id) => [[id, E(FX.NOOP_DR)], [id + '_G', E(FX.NOOP_DR)]])),
  BG34_Giant_088: E(FX.PROMO_DRAKE), BG34_Giant_088_G: E(FX.PROMO_DRAKE),               // Timewarped Promo-Drake: SoC minions +sd4/+sd4                         // The Shadow of Doubt (card added to hand)
};
// how many cards a Deathrattle puts in your hand (The Shadow of Doubt reacts to them)
const HAND_ADD = Object.fromEntries(['BG34_Giant_204', 'BG34_Giant_304', 'BG34_Giant_584', 'BG34_PreMadeChamp_031', 'BG34_Giant_325',
  'BG34_PreMadeChamp_091', 'BG34_Giant_330', 'BG34_319', 'BG32_336', 'BG32_820', 'BG34_682', 'BG36_103', 'BG36_101', 'BG36_854', 'BG36_731', 'BG34_Giant_582',
  'BG32_111', 'BG33_821', 'BG34_633', 'BG35_881', 'BG34_171'].flatMap((id) => [[id, 1], [id + '_G', 2]]));
HAND_ADD.BG36_521 = 1; HAND_ADD.BG36_521_G = 1;
Object.assign(HAND_ADD, Object.fromEntries(['BG37_016', 'BG37_304', 'BG37_Giant_830', 'BG37_Giant_816', 'BG37_514', 'BG37_Giant_302', 'BG37_Giant_535', 'BG37_Giant_400']
  .flatMap((id) => [[id, 1], [id + '_G', 2]])));
Object.assign(HAND_ADD, Object.fromEntries(['BGS_121:TB_BaconUps_165', 'BG26_148:BG26_148_G', 'BG32_891:BG32_891_G', 'BG33_809:BG33_809_G', 'BG34_694:BG34_694_G',
  'BG35_432:BG35_432_G', 'BG35_143:BG35_143_G'].flatMap((p) => { const [n, g] = p.split(':'); return [[n, 1], [g, 2]]; })));
Object.assign(HAND_ADD, { BG37_326: 2, BG37_326_G: 4, BG37_Giant_230: 1, BG37_Giant_230_G: 1 });  // Flying Monkey: Bananas; Timewarped Breakout: a Lockbox  // Locked-up Mutineer: a Lockbox (if you have none)
// cards that give cards in combat in a way the engine does not count (Avenge, Rally "get", ...)
const HAND_ADD_UNKNOWN = /(deathrattle|avenge|rally)[^.]*?:\s*get\b/i;
// no combat effect at all (recruit-phase only), although the text looks combat-related
const NO_COMBAT_EFFECT = ['BG21_015', 'BG21_015_G',
  // Duos Buddies / Duos-only minions that act only in the Tavern, on the hero or by adding cards to hand
  ...['TB_BaconShop_HERO_45_Buddy', 'TB_BaconShop_HERO_25_Buddy', 'TB_BaconShop_HERO_57_Buddy', 'TB_BaconShop_HERO_58_Buddy',
    'TB_BaconShop_HERO_37_Buddy', 'TB_BaconShop_HERO_93_Buddy', 'TB_BaconShop_HERO_18_Buddy', 'TB_BaconShop_HERO_11_Buddy',
    'TB_BaconShop_HERO_21_Buddy', 'TB_BaconShop_HERO_12_Buddy', 'BGDUO_110', 'BGDUO_111', 'BGDUO_112', 'BGDUO31_203',
    'BGDUO31_208', 'BGDUO31_207', 'BGDUO31_211'].flatMap((id) => [id, id + '_G']),
  'BG_LOE_077', 'BG_LOE_077_G', 'TB_BaconUps_045',  // Brann: Battlecries trigger twice (recruit only)
  'BG26_174', 'BG26_174_G',                         // Soul Rewinder: reacts to hero damage (after combat)
  'BG28_603', 'BG36_MagicItem_600', 'BG30_MagicItem_546',  // handled through the BOON / TRINKETS lines
  'BG32_873', 'BG32_873_G',                         // Ashen Corruptor: reacts to hero damage (after combat)
  'BG36_MagicItem_208',                             // Floating Candle Set: Spellcraft (recruit)
  'BG35_883', 'BG35_883_G',                         // Balinda: repeats targeted spells (none are cast in combat)
  'BG32_330', 'BG32_330_G',                         // Flighty Scout: only acts from hand (HANDSOC line)
  'BG32_324', 'BG32_324_G', 'BG36_848', 'BG36_848_G',  // Drustfallen Butcher, Lichling Hoarder: Avenge gets a card
  'BG26_523', 'BG26_523_G',                         // Tichondrius: reacts to hero damage
  'TB_BaconShop_HP_105', 'BG36_360t6',              // Avatar of N'Zoth (start of game), Dark Paradox (Battlecry count)
  'BG36_MagicItem_213',                             // Lightfeather Sticker (TRINKETS bit 4)
  'BG34_170t', 'BG34_170t_G', 'BG34_171t',          // Volumizers: effect when played / magnetized
  'BG30_121', 'BG30_121_G',                         // Hot-Air Surveyor: Blood Gems played from hand (recruit)
  'BG36_MagicItem_403', 'BG36_MagicItem_403t',  // Hammer of Twilight: aura already in the stats; summons get it via the GI line
  'BG36_MidGameEffect_000t5e2', 'BG36_MidGameEffect_000t66e', 'BG36_MidGameEffect_000t50e',  // Mystic Essence, Demonology, Tarecgosa's Blessing  // Tarecgosa: keeps combat stats permanently (nothing during combat)
  'BG36_MagicItem_402', 'BG26_ICC_901', 'BG26_ICC_901_G', 'BG29_300', 'BG29_300_G', 'BG29_813', 'BG29_813_G',
  'BG36_MidGameEffect_000t52e',
  // trinkets acting in the Tavern / on cards in hand only
  'BG30_MagicItem_841', 'BG30_MagicItem_879t', 'BG36_MagicItem_308', 'BG30_MagicItem_418', 'BG35_MagicItem_156', 'BG36_MagicItem_200',
  'BG35_MagicItem_700', 'BG30_MagicItem_431', 'BG30_MagicItem_943', 'BG36_MagicItem_212',
  'BG36_524', 'BG36_524_G',
  'BG36_243', 'BG36_243_G',
  'BG34_Giant_314', 'BG34_Giant_314_G',
  'BG33_825', 'BG33_825_G',   // Proud Privateer: Bounties (cast in the Tavern)
  'BG26_505', 'BG26_505_G',   // Zesty Shaker: Spellcraft (recruit)
  'BG35_341', 'BG35_341_G',   // Enchanted Sentinel: Tavern spell bonus already in the GI line
  'BG34_170t2', 'BG34_170t3', // Volumizers: effect when played / magnetized
  // Timewarped: Tavern / hand / hero-damage effects only
  ...['BG34_Giant_066', 'BG34_Giant_082', 'BG34_Giant_201', 'BG34_Giant_211', 'BG34_Giant_300', 'BG34_Giant_596', 'BG34_Giant_598',
    'BG34_Giant_605', 'BG34_PreMadeChamp_022', 'BG34_Giant_593', 'BG34_Giant_686'].flatMap((id) => [id, id + '_G']),  // Timewarped Poet: Dragons keep combat stats/keywords after combat (nothing in combat)  // Sky-hatch Runaway: Activate (recruit)
  // BG37: Tavern / hand / aura-in-stats only
  ...['BG37_007', 'BG37_Giant_825', 'BG37_321', 'BG37_Giant_523', 'BG37_Giant_231', 'BG37_Giant_233', 'BG37_Giant_304', 'BG37_Giant_402',
    'BG37_Giant_500'].flatMap((id) => [id, id + '_G']),
  'BG37_320', 'BG37_900',  // Goldrinn's Blessing, Unholy Ritual (spells)
  // in-combat-only enchantments (never on a board at the start of combat) and Deathrattles that only give cards
  'BG26_805e', 'BGS_018pe', 'BG26_805pe', 'BG34_Giant_362pe', 'BG35_MagicItem_701pe', 'BG35_MagicItem_701e', 'BG30_MagicItem_411e',
  'BG30_MagicItem_917e', 'BG31_835e', 'BG31_HERO_802pt7', 'BG31_HERO_802pt7_G',  // ... Mothership: Avenge gets a card
  'BG31_HERO_801ptce', 'BG31_HERO_801ptde', 'BG31_HERO_801ptee', 'BG31_HERO_801ptie',  // Battlecruiser upgrades (sd values on the MIN line)
  'BG37_900e', 'BG37_Giant_822e', 'BG37_Giant_822_Ge', 'BG32_172e', 'BG32_172_Ge',  // + Auto Assembler modules  // counted on the MIN line (Unholy Ritual / Timewarped Nightmare Deathrattles)
  'BG36_MagicItem_450'];  // Snarky Portrait: Fishbait only dies in the Tavern (Snarky Shark sold)  // Maritime Extortionist: stats already include the bonus
// trinkets on the TRINKET line: cardId -> [code, (trinket, cardSd) => [v1, v2, v3, v4]]
const tsd = (t, k, card) => (t['scriptDataNum' + k] ?? t.tags?.['TAG_SCRIPT_DATA_NUM_' + k] ?? cardSd(card, k)) | 0;
const TRINKET_FX = {
  BG30_MagicItem_886: [1, (t, c) => [tsd(t, 1, c), tsd(t, 2, c) || 5, 0, 0]],     // Reinforced Shield
  BG30_MagicItem_301: [2, () => [0, 0, 0, 0]],                                      // Eternal Portrait: SoC Eternal Knights Taunt + Reborn
  BG30_MagicItem_902: [3, () => [0, 0, 0, 0]],                                      // Holy Mallet
  BG30_MagicItem_403: [4, () => [0, 0, 0, 0]],                                      // Ironforge Anvil
  BG30_MagicItem_437: [5, () => [0, 0, 0, 0]],                                      // Staff of the Scourge
  BG30_MagicItem_540: [6, () => [0, 0, 0, 0]],                                      // Slamma Sticker
  BG30_MagicItem_995: [7, () => [0, 0, 0, 0]],                                      // Bronze Timepiece
  BG30_MagicItem_700: [8, () => [0, 0, 0, 0]],                                      // Deathly Phylactery
  BG32_MagicItem_360: [9, () => [0, 0, 0, 0]],                                      // Baleful Incense
  BG32_MagicItem_860: [10, (t, c) => [tsd(t, 1, c) || 2, tsd(t, 2, c) || 2, 5, 1]], // Beetle Band
  BG32_MagicItem_860t: [10, (t, c) => [tsd(t, 1, c) || 2, tsd(t, 2, c) || 2, 8, 2]],
  BG32_MagicItem_363: [11, (t, c) => [0, tsd(t, 2, c) || 3, 0, 0]],                 // Faerie Dragon Scale
  BG32_MagicItem_200: [12, (t, c) => [tsd(t, 1, c), 0, 0, cardSd(c, 1) || 4]],      // All-Purpose Kibble
  BG32_MagicItem_301: [13, () => [0, 0, 0, 0]],                                     // Bassgill Portrait
  BG35_MagicItem_923: [14, (t, c) => [0, 0, tsd(t, 3, c) || 2, tsd(t, 5, c) || 2]], // Bewitched Ribbon (in-combat values)
  BG35_MagicItem_871: [15, (t, c) => [tsd(t, 1, c), tsd(t, 2, c), 0, 0]],           // Mama Bear Sticker
  BG35_MagicItem_711: [16, (t, c) => [tsd(t, 1, c) || 4, 0, 0, 0]],                 // Protective Ring
  BG35_MagicItem_701: [17, (t, c) => [tsd(t, 1, c), tsd(t, 2, c), 0, 0]],           // Fang Anklet
  BG35_MagicItem_740: [18, (t, c) => [tsd(t, 1, c), tsd(t, 2, c), 0, 0]],           // Sky Golem Portrait
  BG35_MagicItem_754: [19, () => [0, 0, 0, 0]],                                     // Dramaloc Sticker
  BG36_MagicItem_201: [20, (t, c) => [tsd(t, 1, c), tsd(t, 2, c), 0, 0]],           // Lionfish Portrait
  BG36_MagicItem_216: [21, (t, c) => [tsd(t, 1, c), tsd(t, 2, c), 0, 0]],           // Eternal Portrait (Undead deaths)
  BG36_MagicItem_361: [22, () => [0, 0, 0, 0]],                                     // Myrmidon Sticker
};
// trinkets acting only in the Tavern / on cards in hand / outside combat
const TRINKET_NOOP = ['BG30_MagicItem_868', 'BG30_MagicItem_920', 'BG30_MagicItem_411', 'BG30_MagicItem_917', 'BG30_MagicItem_988',
  'BG30_MagicItem_988t', 'BG30_MagicItem_541', 'BG30_MagicItem_545', 'BG30_MagicItem_981', 'BG30_MagicItem_998', 'BG32_MagicItem_801t',
  'BG32_MagicItem_367', 'BG32_MagicItem_276', 'BG32_MagicItem_270t', 'BG35_MagicItem_801', 'BG35_MagicItem_924', 'BG35_MagicItem_743',
  'BG35_MagicItem_753', 'BG36_MagicItem_215', 'BG36_MagicItem_373', 'BG36_MagicItem_371', 'BG36_MagicItem_362', 'BG36_MagicItem_410',
  'BG36_MagicItem_217', 'BG30_MagicItem_989', 'BG30_MagicItem_989t'];
const IMPLEMENTED = new Set([
  ...Object.keys(TRINKET_FX), ...TRINKET_NOOP, 'BG30_MagicItem_410t2',
  ...Object.keys(EFFECTS),
  ...NO_COMBAT_EFFECT,
  ...Object.keys(ENCH_BITS),
  ...Object.keys(HERO_FX),
  ...HANDLED_HERO_POWERS,
  ...Object.keys(SECRETS),
  'BG_OldGod',            // Secret Deity: awaken after 4 friendly Aberrations die
  'BG36_MagicItem_416',   // Evil Experiment: the awakened Deity has Reborn
  'BG32_MagicItem_306',   // Herald Sticker (TRINKETS bit 8)
  'BG30_MagicItem_310',   // Rivendare Portrait (TRINKETS bit 16)
  'BG32_MagicItem_283',   // Czarina Portrait (TRINKETS bit 64)
  'BG30_MagicItem_410',   // Quilligraphy Set (QUILL line)
  'BG30_MagicItem_962',   // Training Certificate (TRINKETS bit 128)
  'BG30_MagicItem_442',   // Blood Golem Sticker (TRINKETS bit 256)
  'BG35_MagicItem_732',   // Soul Fermenter (TRINKETS bit 512)
  // Jarred Frostling (TRINKETS bit 1024) stays a blocker: Elementals played this game (Frostling stats) is not in the log
  'BG30_MagicItem_439',   // Designer Eyepatch: tripling rule (recruit)
]);
const hasRace = (card, r) => (card?.races || []).some((x) => x === r || x === 'ALL');
const isBeetle = (card) => /^Beetle$/.test(card?.name || '');
const isAberration = (card) => hasRace(card, 'ABERRATION');
const isBeast = (card) => hasRace(card, 'BEAST');
const isMurloc = (card) => hasRace(card, 'MURLOC');
const isUndead = (card) => hasRace(card, 'UNDEAD');
const isQuilboar = (card) => hasRace(card, 'QUILBOAR');
const isElemental = (card) => hasRace(card, 'ELEMENTAL');
const isDragon = (card) => hasRace(card, 'DRAGON');

// Card-ID facts (static data, no third-party code at runtime). Refresh after a BG patch with tools/card-facts.js.
// Cards whose Reborn copy keeps the dead minion's script data (e.g. Faceless Converter's grown Deity buff).
const KEEP_SD = new Set(['BG36_318', 'BG36_318_G']);
const keepsScriptDataOnReborn = (id) => KEEP_SD.has(id);
// Cards that react to Tavern spells being cast. Only matters when something casts spells during combat (Runic Arcanist).
const SPELL_REACTORS = new Set([
  'BG23_013', 'BG23_013_G', 'BG25_039', 'BG25_039_G', 'BG27_005', 'BG27_005_G', 'BG27_024', 'BG27_024_G',
  'BG27_025', 'BG27_025_G', 'BG28_551', 'BG28_551_G', 'BG28_584', 'BG28_584_G', 'BG28_707', 'BG28_707_G',
  'BG28_741', 'BG28_741_G', 'BG30_MagicItem_422', 'BG30_MagicItem_422t', 'BG30_MagicItem_547', 'BG30_MagicItem_547t', 'BG30_MagicItem_548', 'BG32_MagicItem_801t',
  'BG32_MagicItem_808', 'BG32_MagicItem_808t', 'BG32_MagicItem_893', 'BG32_MagicItem_930', 'BG33_825', 'BG33_825_G', 'BG33_826', 'BG33_826_G',
  'BG33_923', 'BG33_923_G', 'BG34_521', 'BG34_521_G', 'BG34_692', 'BG34_692_G', 'BG34_922', 'BG34_922_G',
  'BG34_Giant_015', 'BG34_Giant_015_G', 'BG34_Giant_610', 'BG34_Giant_610_G', 'BG34_PreMadeChamp_002', 'BG34_PreMadeChamp_002_G', 'BG34_PreMadeChamp_004', 'BG34_PreMadeChamp_004_G',
  'BG34_PreMadeChamp_200', 'BG34_PreMadeChamp_200_G', 'BG35_921', 'BG35_921_G', 'BG35_MagicItem_710', 'BG35_MagicItem_920', 'BG35_MagicItem_922', 'BG35_MagicItem_923',
  'BG35_MagicItem_925', 'BG36_108', 'BG36_108_G', 'BG36_111', 'BG36_111_G', 'BG36_510', 'BG36_510_G', 'BG36_622',
  'BG36_622_G', 'BG36_640', 'BG36_640_G', 'BG36_703', 'BG36_703_G', 'BG36_704', 'BG36_704_G', 'BG36_853',
  'BG36_853_G', 'BG36_921', 'BG36_921_G', 'BG36_MagicItem_211', 'BG36_MagicItem_404', 'BG36_MagicItem_404t', 'BG36_MagicItem_820', 'BG37_037',
  'BG37_037_G', 'BG37_110', 'BG37_110_G', 'BG37_173', 'BG37_173_G', 'BG37_328', 'BG37_328_G', 'BG37_Giant_524',
  'BG37_Giant_524_G', 'BG37_Giant_896', 'BG37_Giant_896_G',
]);
const spellReactors = () => SPELL_REACTORS;
const cardSd = (card, k) => card?.tags?.['TAG_SCRIPT_DATA_NUM_' + k] | 0;

// enchantments that give Resilient (Temple Keeper / Timewarped Story, Timewarped Mosher, Bronze Gatekeeper magnetized)
const RESILIENT_ENCH = new Set(['BG37_312e4', 'BG37_Giant_502e', 'BG37_Giant_532e', 'BG37_Giant_532_Ge']);
function entityFlags(m) {
  return (m.taunt ? F.TAUNT : 0) | (m.divineShield || m.tags?.[194] > 0 ? F.DS : 0) | (m.poisonous ? F.POISON : 0) | (m.venomous ? F.VENOM : 0)
    | (m.reborn ? F.REBORN : 0) | (m.windfury ? F.WINDFURY : 0) | (m.stealth ? F.STEALTH : 0) | (m.cleave ? F.CLEAVE : 0)
    | (m.resilient || m.tags?.[4983] > 0 || (m.enchantments || []).some((e) => RESILIENT_ENCH.has(e.cardId)) ? F.RESILIENT : 0);
}
function cardFlags(card) {
  const mech = new Set(card?.mechanics || []);
  return (mech.has('TAUNT') ? F.TAUNT : 0) | (mech.has('DIVINE_SHIELD') ? F.DS : 0) | (mech.has('POISONOUS') ? F.POISON : 0)
    | (mech.has('VENOMOUS') ? F.VENOM : 0) | (mech.has('REBORN') ? F.REBORN : 0) | (mech.has('WINDFURY') ? F.WINDFURY : 0)
    | (mech.has('MEGA_WINDFURY') ? F.MEGAWF : 0) | (mech.has('STEALTH') ? F.STEALTH : 0) | (isCleave(card) ? F.CLEAVE : 0)
    | (mech.has('KEYWORD_RESILIENT') ? F.RESILIENT : 0) | (/^BG31_HERO_811t10(_G)?$/.test(card?.id || '') ? F.CLEAVE : 0);
}

// look vanilla to the classifier but act in combat and are not implemented
const FORCE_COMBAT = new Set([]);
const isSupported = (cards, id) => !id || IMPLEMENTED.has(id) || (!FORCE_COMBAT.has(id) && classify(cards.getCard(id)) === 'vanilla');

// every board of the combat (Duos: the teammates' too)
const allSides = (bi) => [bi.playerBoard, bi.opponentBoard, bi.playerTeammateBoard, bi.opponentTeammateBoard].filter(Boolean);

/** @returns {string[]} card ids on the boards that the native engine cannot handle yet */
function blockers(battleInfo, cards) {
  const ids = new Set();
  for (const side of allSides(battleInfo)) {
    for (const m of side.board) {
      ids.add(m.cardId);
      for (const e of m.enchantments || []) {
        if (/^(BG37_Giant_825(_G)?e|BG37_321e)$/.test(e.cardId)) { ids.add(e.ent1CardId || e.cardId); continue; }  // needs the referenced card
        ids.add(e.cardId);
      }
    }
    for (const h of side.player.heroPowers || []) { ids.add(h.cardId); if (h.info?.cardId) ids.add(h.info.cardId); }
    for (const t of side.player.trinkets || []) ids.add(t.cardId);
    for (const s of side.player.secrets || []) ids.add(s.cardId);
  }
  // a side that casts spells in combat: every spell reactor on it must be implemented
  for (const side of allSides(battleInfo)) {
    if (!side.board.some((m) => [FX.RUNIC, FX.VINDICATOR, FX.SEAFLOOR, FX.TW_GNAWER].includes(EFFECTS[m.cardId]?.fx))) continue;
    const reactors = spellReactors();
    const on = [...side.board.map((m) => m.cardId), ...side.board.flatMap((m) => (m.enchantments || []).map((e) => e.cardId)),
      ...(side.player.trinkets || []).map((x) => x.cardId)];
    for (const id of on) if (reactors.has(id) && !(EFFECTS[id] && [FX.SHA, FX.MINDSLASHER, FX.HOOKTAIL, FX.CZARINA].includes(EFFECTS[id].fx)) && id !== 'BG36_MagicItem_402') ids.add('spell-reactor:' + id);
    for (const m of side.board) for (const e of m.enchantments || []) if (!ENCH_BITS[e.cardId] && /tavern spell/i.test(cards.getCard(e.cardId)?.text || '')) ids.add('spell-reactor:' + e.cardId);
  }
  for (const side of allSides(battleInfo)) {
    if (!side.board.some((m) => EFFECTS[m.cardId]?.fx === FX.DIREMUCK)) continue;
    for (const h of side.player.hand || []) if (h.cardId && isMurloc(cards.getCard(h.cardId))) ids.add(h.cardId);
  }
  for (const side of allSides(battleInfo)) {
    if (!side.board.some((m) => EFFECTS[m.cardId]?.fx === FX.SHADOW_DOUBT)) continue;
    for (const m of side.board) if (!HAND_ADD[m.cardId] && HAND_ADD_UNKNOWN.test(cards.getCard(m.cardId)?.text || '')) ids.add('hand-add:' + m.cardId);
  }
  for (const a of battleInfo.gameState?.anomalies || []) ids.add(a);
  return [...ids].filter((id) => id && (id.startsWith('spell-reactor:') || id.startsWith('hand-add:') || !isSupported(cards, id)));
}

// Secret Deity state from the secret entity (script data + raw tags as fallback)
function deityOf(player, cards) {
  const sec = (player.secrets || []).find((x) => x.cardId === 'BG_OldGod');
  if (!sec) return null;
  const tag = (name) => sec.tags?.[GameTag[name]];
  const pick = (...v) => v.find((x) => x !== undefined && x !== null);
  const remainingRaw = pick(sec.scriptDataNum1, tag('TAG_SCRIPT_DATA_NUM_1'));
  const atk = pick(tag('BACON_OLD_GOD_ATTACK'), sec.scriptDataNum2, tag('TAG_SCRIPT_DATA_NUM_2'), 1);
  const hp = pick(tag('BACON_OLD_GOD_HEALTH'), sec.scriptDataNum3, tag('TAG_SCRIPT_DATA_NUM_3'), 1);
  const dbf = pick(sec.scriptDataNum6, tag('TAG_SCRIPT_DATA_NUM_6'), tag('BACON_GLOBAL_OLD_GOD_DBID'), tag('BACON_EVOLUTION_CARD_ID'));
  const card = (dbf && cards.getCardFromDbfId(dbf)) || cards.getCard('BGFYM_000');
  const reborn = (player.trinkets || []).some((t) => t.cardId === 'BG36_MagicItem_416');
  const remaining = remainingRaw ?? (cardSd(card, 1) || 4);  // Deity (X): C'Thun 4, N'Zoth 3, Y'Shaarj 4
  return { remaining, atk, hp, cardId: card.id, reborn };
}

// Combat damage cap while more than 4 players are alive (5 before turn 4, 10 before turn 8, then 15; Duos 15)
function damageCap(battleInfo) {
  if (!battleInfo.options?.applyDamageCap) return 0;
  const alive = battleInfo.gameState?.numberOfPlayersAlive;
  if (!alive || alive <= 4) return 0;
  if (battleInfo.playerTeammateBoard || battleInfo.opponentTeammateBoard) return 15;
  const turn = battleInfo.gameState?.currentTurn || 0;
  return turn < 4 ? 5 : turn < 8 ? 10 : 15;
}

// minions of a Tavern tier in the Battlegrounds pool that the engine supports
const POOLS = new Map();
function poolOfTier(cards, tier) {
  if (!POOLS.has(tier)) POOLS.set(tier, cards.getCards().filter((c) => c.type === 'Minion' && c.isBaconPool && c.techLevel === tier && !c.premium
    && !c.id.endsWith('_G') && isSupported(cards, c.id)));
  return POOLS.get(tier);
}

// Tasty Lobster improvements so far: the Lobsters' own script data says it (+2/+1 per level, x2 golden);
// the player tag is not visible for the opponent
function lobsterLevel(side, gi) {
  let lvl = gi.TastyLobstersBuff | 0;
  for (const m of [...side.board, ...(side.player.hand || [])]) {
    if (m.cardId !== 'BG36_202' && m.cardId !== 'BG36_202_G') continue;
    const mult = m.cardId === 'BG36_202_G' ? 2 : 1;
    const h = m.scriptDataNum2 | 0;
    if (h > 0) lvl = Math.max(lvl, Math.round(h / mult) - 1);
  }
  return lvl;
}

function toProtocol(battleInfo, cards, { sims, threads, timeMs, seed = 0 }) {
  const out = [];
  out.push(`CAP ${damageCap(battleInfo)}`);
  out.push(`TURN ${battleInfo.gameState?.currentTurn | 0}`);
  const table = new Map(); // cardId -> idx
  const cardIdx = (id) => {
    if (table.has(id)) return table.get(id);
    const card = cards.getCard(id);
    const idx = table.size;
    table.set(id, idx);
    const e = EFFECTS[id] || E(FX.NONE);
    const tokenIdx = e.token ? cardIdx(e.token) : 0;
    if (process.env.BGSIM_TRACE) out.push(`NAME ${idx} ${(card?.name || id).replace(/\s+/g, '_')}`);
    const mech = card?.mechanics || [];
    const kind = (isAberration(card) ? 1 : 0) | (isBeetle(card) ? 2 : 0) | (mech.includes('DEATHRATTLE') ? 4 : 0)
      | (isBeast(card) ? 8 : 0) | (mech.includes('BACON_RALLY') ? 16 : 0) | (keepsScriptDataOnReborn(id) ? 32 : 0) | (isDragon(card) ? 64 : 0) | (isQuilboar(card) ? 128 : 0) | (isMurloc(card) ? 256 : 0) | (isUndead(card) ? 512 : 0) | (isElemental(card) ? 1024 : 0)
      | (hasRace(card, 'NAGA') ? 2048 : 0) | (hasRace(card, 'DEMON') ? 4096 : 0) | (hasRace(card, 'PIRATE') ? 8192 : 0) | (hasRace(card, 'MECH') ? 16384 : 0)
      | (card?.premium || /_G$/.test(id) || id.startsWith('TB_BaconUps_') ? 32768 : 0);
    out.push(`CARD ${idx} ${getEffectiveTechLevel(card, cards) || 1} ${card?.attack | 0} ${card?.health | 0} ${cardFlags(card)} ${kind} ${e.fx} ${e.p1} ${e.p2} ${tokenIdx} ${e.count} ${cardSd(card, 1)} ${cardSd(card, 2)} ${cardSd(card, 3)} ${cardSd(card, 4)}`);
    if (HAND_ADD[id]) out.push(`HANDADD ${idx} ${HAND_ADD[id]}`);
    return idx;
  };
  out.push(`TOKEN GOLEM ${cardIdx(GOLEM_TOKEN)}`);
  out.push(`TOKEN BEETLE ${cardIdx(BEETLE)}`);
  out.push(`TOKEN SNAKE ${cardIdx('EX1_554t')}`);
  out.push(`TOKEN COBRA ${cardIdx('BG_EX1_170')}`);
  out.push(`TOKEN CONVERTER ${cardIdx('BG36_318')}`);
  out.push(`TOKEN CONVERTER_G ${cardIdx('BG36_318_G')}`);
  out.push(`TOKEN WHELP ${cardIdx('BG22_HERO_305t')}`);
  out.push(`TOKEN TENTACLE ${cardIdx('BG23_HERO_201pt')}`);
  out.push(`TOKEN BLOOD_GOLEM ${cardIdx('BG30_MagicItem_442t')}`);
  out.push(`TOKEN FROSTLING ${cardIdx('BG26_537')}`);
  out.push(`TOKEN TENTACLE_AB ${cardIdx('BGFYM_002t')}`);
  const anyMin = (pred) => allSides(battleInfo).some((sd) => sd.board.some(pred));
  if (anyMin((m) => EFFECTS[m.cardId]?.fx === FX.CARRIER)) {
    out.push(`TOKEN INTERCEPTOR ${cardIdx('BG31_HERO_802pt1t')}`);
    out.push(`TOKEN INTERCEPTOR_G ${cardIdx('BG31_HERO_802pt1t_G')}`);
  }
  if (anyMin((m) => EFFECTS[m.cardId]?.fx === FX.FESTERGUT || (m.enchantments || []).some((e) => e.cardId === 'BG21_HERO_030pe'))) {
    for (let t = 1; t <= 7; t++) { const ids = poolOfTier(cards, t).map((c) => cardIdx(c.id)); if (ids.length) out.push(`POOLT ${t} ${ids.join(' ')}`); }
  }
  if (allSides(battleInfo).some((sd) => sd.board.some((m) => (m.enchantments || []).some((e) => /^BG32_172(_G)?e$/.test(e.cardId))))) {
    out.push(`TOKEN AUTOMATON ${cardIdx('BG_TTN_401')}`);
    out.push(`TOKEN AUTOMATON_G ${cardIdx('BG_TTN_401_G')}`);
  }
  out.push(`TOKEN SKELETON1 ${cardIdx('BG_ICC_026t')}`);
  // the token: a minion already carries the gift, or a Timewarped Nightmare on the board can give it during the combat
  if (allSides(battleInfo).some((sd) => sd.board.some((m) => /^BG37_Giant_822(_G)?$/.test(m.cardId)
    || (m.enchantments || []).some((e) => /^BG37_Giant_822/.test(e.cardId))))) {
    out.push(`TOKEN NIGHTMARE ${cardIdx('BG37_Giant_822')}`);
    out.push(`TOKEN NIGHTMARE_G ${cardIdx('BG37_Giant_822_G')}`);
  }
  if (allSides(battleInfo).some((sd) => (sd.player.heroPowers || []).some((h) => [21, 24].includes(HERO_FX[h.cardId]))
    || sd.board.some((m) => (m.enchantments || []).some((e) => e.cardId === 'BG22_HERO_001p_t1e')))) {
    out.push(`TOKEN EARTH ${cardIdx('BG22_HERO_001p_t1et')}`);
    out.push(`TOKEN MSCOUT ${cardIdx('EX1_506a')}`);
  }
  if (allSides(battleInfo).some((sd) => sd.board.some((m) => [FX.TW_ICKYIMP, FX.TW_CARETAKER].includes(EFFECTS[m.cardId]?.fx)))) {
    out.push(`TOKEN IMP ${cardIdx('BG_AV_309t')}`);
    out.push(`TOKEN SKELETON ${cardIdx('BG_ICC_026t')}`);
  }
  // sides 0/1 fight first; Duos: 2/3 = their teammates' boards, entering when 0/1 is empty
  [battleInfo.playerBoard, battleInfo.opponentBoard, battleInfo.playerTeammateBoard, battleInfo.opponentTeammateBoard].forEach((side, s) => {
    if (!side) return;
    out.push(`SIDE ${s} ${Math.max(1, side.player.hpLeft | 0)} ${side.player.tavernTier || 1}`);
    for (const m of side.board.slice(0, 7)) {
      const card = cards.getCard(m.cardId);
      const cf = cardFlags(card);
      const flags = entityFlags(m) | ((m.windfury && cf & F.MEGAWF) ? F.MEGAWF : 0) | (cf & F.CLEAVE);
      const ci = cardIdx(m.cardId);
      const sdArr = [1, 2, 3, 4].map((k) => m['scriptDataNum' + k] ?? cardSd(card, k)).map((v) => v | 0);
      if (EFFECTS[m.cardId]?.fx === FX.SURVIVOR && (m.enchantments || []).some((e) => e.cardId === 'BG35_814e')) sdArr[0] = 1e6;  // already got its Divine Shield
      if (EFFECTS[m.cardId]?.fx === FX.CRYPT_CRAWLER && m.scriptDataNum1 === 0) sdArr[0] = 1e6;
      if (EFFECTS[m.cardId]?.fx === FX.BATTLECRUISER) {  // upgrades: Yamato (damage, hits), Advanced Ballistics, Caduceus Reactor
        const en = m.enchantments || [], sum = (id) => en.filter((e) => e.cardId === id).reduce((a, e) => a + (e.tagScriptDataNum1 | 0), 0);
        const yam = en.filter((e) => e.cardId === 'BG31_HERO_801ptce');
        const loops = m.tags?.[4036] === 1 || en.some((e) => e.cardId === 'BG31_HERO_801ptie') ? 2 : 1;
        sdArr[0] = Math.max(0, ...yam.map((e) => e.tagScriptDataNum1 | 0)); sdArr[1] = yam.length * loops;
        sdArr[2] = sum('BG31_HERO_801ptde'); sdArr[3] = sum('BG31_HERO_801ptee');
      }  // mission done (bonus already in UndeadAttackBonus)
      const sdv = sdArr.join(' ');
      const ench = (m.enchantments || []).reduce((acc, e) => acc | (ENCH_BITS[e.cardId] || 0), 0);
      const dsc = m.divineShieldCharges || m.tags?.[194] || 1;  // 194 = DIVINE_SHIELD (value = charges)
      const gem = (m.enchantments || []).find((e) => e.cardId === 'BG20_GEMe');  // total stats from Blood Gems
      let cnt = (id) => (m.enchantments || []).filter((e) => e.cardId === id).length;
      // Polarizing Beatboxer copies modules magnetized to other minions without enchantment entities: when it has a Deathrattle,
      // assume one Auto Assembler copy per Auto Assembler module on the other friendly minions (approximation, log 2026-12-01)
      if (/^BG26_149(_G)?$/.test(m.cardId) && m.tags?.[217] === 1) {
        const own = cnt;
        const others = (id) => side.board.filter((o) => o !== m).reduce((a, o) => a + (o.enchantments || []).filter((e) => e.cardId === id).length, 0);
        cnt = (id) => (/^BG32_172(_G)?e$/.test(id) ? Math.max(own(id), others(id)) : own(id));
      }
      out.push(`MIN ${s} ${ci} ${m.attack | 0} ${m.health | 0} ${(m.maxHealth ?? m.health) | 0} ${flags} ${sdv} ${ench} ${dsc} ${gem?.tagScriptDataNum1 | 0} ${gem?.tagScriptDataNum2 | 0}`
        + ` ${cnt('BG37_900e')} ${cnt('BG37_Giant_822e')} ${cnt('BG37_Giant_822_Ge')} ${cnt('BG32_172e')} ${cnt('BG32_172_Ge')}`);
    }
    side.board.slice(0, 7).forEach((m, i) => {  // Deathrattles copied from another card ({0} = the enchantment's referenced card)
      for (const e of m.enchantments || []) {
        if (!e.ent1CardId) continue;
        if (/^BG37_Giant_825(_G)?e$/.test(e.cardId)) out.push(`XDR ${s} ${i} ${-1000 - cardIdx(e.ent1CardId)} ${e.cardId.includes('_G') ? 2 : 1}`);  // Graverobber: summon that minion
        if (e.cardId === 'BG37_321e') out.push(`XDR ${s} ${i} ${cardIdx(e.ent1CardId)} 1`);  // Cunning Chameleon: that minion's Deathrattle
      }
    });
    const gi = side.player.globalInfo || {};
    let auraA = 0, auraH = 0;
    for (const tr of side.player.trinkets || []) {
      if (tr.cardId === 'BG36_MagicItem_403') { auraA += tr.scriptDataNum1 ?? 1; }
      if (tr.cardId === 'BG36_MagicItem_403t') { auraA += tr.scriptDataNum1 ?? 2; auraH += tr.scriptDataNum2 ?? 1; }
    }
    const portrait = (side.player.trinkets || []).some((tr) => tr.cardId === 'BG36_MagicItem_402') ? 1 : 0;
    for (const sec of side.player.secrets || []) if (SECRETS[sec.cardId] && !sec.triggered) out.push(`SECRET ${s} ${SECRETS[sec.cardId]}`);
    // Lock and Load: the loaded minion is fired when there is space
    const lnl = (side.player.heroPowers || []).find((h) => h.cardId === 'BG22_HERO_000p_Alt');
    if (lnl && lnl.ready && !lnl.activated && lnl.info?.cardId) {
      const m = lnl.info;
      out.push(`LOCKLOAD ${s} ${cardIdx(m.cardId)} ${m.attack | 0} ${m.health | 0} ${entityFlags(m)}`);
    }
    // minions in hand that Diremuck Forager may summon (Murlocs)
    if (side.board.some((m) => [FX.DIREMUCK, FX.TW_SCOURFIN, FX.TW_BASSGILL, FX.SHREDDER].includes(EFFECTS[m.cardId]?.fx))) {
      for (const h of side.player.hand || []) {
        const c = cards.getCard(h.cardId);
        if (!h.cardId || c?.type !== 'Minion' || h.locked) continue;
        out.push(`HAND ${s} ${cardIdx(h.cardId)} ${h.attack | 0} ${h.health | 0} ${entityFlags(h)}`);
      }
    }
    // Flighty Scout in hand: summons itself at the start of combat
    for (const h of side.player.hand || []) {
      if ((h.cardId !== 'BG32_330' && h.cardId !== 'BG32_330_G') || h.locked) continue;
      const g = h.cardId === 'BG32_330_G' ? 2 : 1;
      out.push(`HANDSOC ${s} ${cardIdx(h.cardId)} ${(h.attack | 0) * g} ${(h.health | 0) * g} ${entityFlags(h)}`);
    }
    const boon = (side.player.secrets || []).find((x) => x.cardId === 'BG28_603');
    if (boon) out.push(`BOON ${s} ${boon.scriptDataNum3 ?? 2} ${boon.scriptDataNum1 ?? 2} ${boon.scriptDataNum2 ?? 2}`);
    const trs = (side.player.trinkets || []).map((tr) => tr.cardId);
    const trinketBits = (trs.includes('BG36_MagicItem_600') ? 1 : 0) | (trs.includes('BG30_MagicItem_546') ? 2 : 0)
      | (trs.includes('BG36_MagicItem_213') ? 4 : 0) | (trs.includes('BG32_MagicItem_306') ? 8 : 0) | (trs.includes('BG30_MagicItem_310') ? 16 : 0)
      | (trs.includes('BG32_MagicItem_283') ? 64 : 0) | (trs.includes('BG30_MagicItem_962') ? 128 : 0)
      | (trs.includes('BG30_MagicItem_442') ? 256 : 0) | (trs.includes('BG35_MagicItem_732') ? 512 : 0)
      | (trs.includes('BG30_MagicItem_952') ? 1024 : 0);
    if (trinketBits) out.push(`TRINKETS ${s} ${trinketBits}`);
    // Eternal Knights dead this game: player counter, or from a Knight's Eternal Legion enchantment
    let ek = gi.EternalKnightsDeadThisGame;
    if (ek === undefined) for (const m of side.board) {
      const leg = (m.enchantments || []).find((e) => e.cardId === 'BG25_008_e');
      if (leg && (m.cardId === 'BG25_008' || m.cardId === 'BG25_008_G')) ek = Math.round((leg.tagScriptDataNum1 | 0) / (m.cardId === 'BG25_008_G' ? 8 : 4));
    }
    if (ek) out.push(`EKDEAD ${s} ${ek}`);
    if (gi.ElementalsPlayedThisGame) out.push(`ELEMPLAYED ${s} ${gi.ElementalsPlayedThisGame}`);
    // Ancestral Automatons summoned this game: player counter, else an Automaton's aura enchantment (+3/+2 per other one), else unknown (0)
    if (side.board.some((m) => [FX.PROTO_BUILDER, FX.AUTOMATON].includes(EFFECTS[m.cardId]?.fx) || /^BG32_172/.test(m.cardId)
      || (m.enchantments || []).some((e) => /^BG32_172(_G)?e$/.test(e.cardId)))) {
      let n = gi.AstralAutomatonsSummonedThisGame | 0;
      if (!n) for (const m of side.board) if (EFFECTS[m.cardId]?.fx === FX.AUTOMATON) {
        const g = m.cardId.endsWith('_G') ? 2 : 1;
        const e = (m.enchantments || []).find((x) => x.cardId === 'BG_TTN_401e');
        n = Math.max(n, Math.round((e?.tagScriptDataNum1 | 0) / (3 * g)) + 1);
      }
      if (n) out.push(`AUTOMATON ${s} ${n}`);
    }
    // Deathly Striker: random Undead up to your Tier (supported ones only; the real pool depends on the lobby)
    if (side.board.some((m) => [FX.STRIKER, FX.SOULKEEPER].includes(EFFECTS[m.cardId]?.fx))) {
      const u = [];
      for (let t = 1; t <= (side.player.tavernTier || 1); t++) for (const c of poolOfTier(cards, t)) if (isUndead(c)) u.push(cardIdx(c.id));
      if (u.length) out.push(`POOLU ${s} ${u.join(' ')}`);
    }
    // Ghastcoiler: random Deathrattle minions (supported ones of every Tier)
    if (side.board.some((m) => EFFECTS[m.cardId]?.fx === FX.GHAST)) {
      const u = [];
      for (let t = 1; t <= 7; t++) for (const c of poolOfTier(cards, t)) if ((c.mechanics || []).includes('DEATHRATTLE') && EFFECTS[c.id]?.fx !== FX.GHAST) u.push(cardIdx(c.id));
      if (u.length) out.push(`POOLDR ${s} ${u.join(' ')}`);
    }
    // Timewarped Tide Razor: random Pirates (supported ones of every Tier)
    if (side.board.some((m) => [FX.TW_TIDERAZOR, FX.NELLIE].includes(EFFECTS[m.cardId]?.fx))) {
      const u = [];
      for (let t = 1; t <= 7; t++) for (const c of poolOfTier(cards, t)) if (hasRace(c, 'PIRATE')) u.push(cardIdx(c.id));
      if (u.length) out.push(`POOLPIR ${s} ${u.join(' ')}`);
    }
    // minions in hand (only our own are visible): Choral Mrrrglr, Costume Enthusiast
    if (side.board.some((m) => [FX.CHORAL, FX.COSTUME, FX.TW_MRRRGLR].includes(EFFECTS[m.cardId]?.fx))
      || (side.player.trinkets || []).some((tr) => tr.cardId === 'BG35_MagicItem_754')) {
      let sa = 0, sh = 0, ma = 0;
      for (const h of side.player.hand || []) {
        if (!h.cardId || cards.getCard(h.cardId)?.type !== 'Minion') continue;
        sa += h.attack | 0; sh += h.health | 0; ma = Math.max(ma, h.attack | 0);
      }
      out.push(`HANDST ${s} ${sa} ${sh} ${ma}`);
    }
    // Embrace Your Rage: random minion of your Tier (only the ones the engine supports; the lobby's tribes are unknown)
    if ((side.player.heroPowers || []).some((h) => h.cardId === 'TB_BaconShop_HP_103') && side.board.length < 7) {
      const pool = poolOfTier(cards, side.player.tavernTier || 1).map((c) => cardIdx(c.id));
      if (pool.length) out.push(`POOL ${s} ${pool.join(' ')}`);
    }
    // Undead Attack bonus "this game": newly summoned Undead get it (minions on the board already have it)
    let undead = gi.UndeadAttackBonus | 0;
    for (const m of side.board) for (const e of m.enchantments || []) if (e.cardId === 'BG25_011e2') undead = Math.max(undead, e.tagScriptDataNum1 | 0);
    for (const tr of side.player.trinkets || []) {  // Artisanal Urn: an aura (new Undead get it too)
      if (tr.cardId === 'BG30_MagicItem_989') undead += 3;
      if (tr.cardId === 'BG30_MagicItem_989t') undead += tr.scriptDataNum1 || 20;
    }
    if (undead) out.push(`UNDEADATK ${s} ${undead}`);
    // Goldrinn's Blessing (Timewarped Goldrinn etc.): "your Beasts have +X/+Y this game" — every Beast carries it as
    // Spirit of the Beast (X/Y in script data); minions on the board already have it, newly summoned Beasts get it
    let bA = 0, bH = 0;
    for (const m of side.board) for (const e of m.enchantments || []) if (e.cardId === 'BG34_Giant_362e2') { bA = Math.max(bA, e.tagScriptDataNum1 | 0); bH = Math.max(bH, e.tagScriptDataNum2 | 0); }
    if (bA || bH) out.push(`BEASTBONUS ${s} ${bA} ${bH}`);
    out.push(`HANDN ${s} ${Math.min(10, (side.player.hand || []).length)}`);
    const quill = (side.player.trinkets || []).find((tr) => tr.cardId === 'BG30_MagicItem_410' || tr.cardId === 'BG30_MagicItem_410t2');
    if (quill) out.push(`QUILL ${s} ${quill.scriptDataNum1 || (quill.cardId === 'BG30_MagicItem_410' ? 3 : 4)} ${quill.cardId === 'BG30_MagicItem_410t2' ? 1 : 0}`);
    for (const tr of side.player.trinkets || []) {
      const fx = TRINKET_FX[tr.cardId];
      if (fx) out.push(`TRINKET ${s} ${fx[0]} ${fx[1](tr, cards.getCard(tr.cardId)).join(' ')}`);
    }
    const lighting = (side.player.heroPowers || []).find((h) => h.cardId === 'TB_BaconShop_HP_085t');
    const lit = lighting ? (lighting.info2 || 1) : 0;  // Rakanishu's Tavern Lighting: Tavern spells +X/+X
    out.push(`GI ${s} ${gi.BloodGemAttackBonus | 0} ${gi.BloodGemHealthBonus | 0} ${(gi.TavernSpellAttackBuff | 0) + lit} ${(gi.TavernSpellHealthBuff | 0) + lit} ${lobsterLevel(side, gi)} ${auraA} ${auraH} ${portrait}`);
    for (const hp of side.player.heroPowers || []) {
      if (!HERO_FX[hp.cardId]) continue;
      const used = hp.cardId === 'BG22_HERO_003p' ? !(hp.info > 0) : hp.used;  // Stormpike: script data 1 = charge left
      // Broodmother: sd1 = Whelp stats; Tentacular: sd1 = Tentacle stats, sd2 = 1 while unused this combat
      const p1 = hp.info | 0, p2 = hp.info2 | 0;
      const u = hp.cardId === 'BG23_HERO_201p' ? !(p2 > 0) : used;
      out.push(`HERO ${s} ${HERO_FX[hp.cardId]} ${u ? 1 : 0} ${p1} ${p2} ${hp.info3 | 0}`);
    }
    const d = deityOf(side.player, cards);
    if (d) {
      // Y'Shaarj may resummon any Aberration that died: they are already in the table (they were on the board)
      out.push(`DEITY ${s} ${d.remaining | 0} ${d.atk | 0} ${d.hp | 0} ${cardIdx(d.cardId)} ${d.reborn ? 1 : 0}`);
    }
  });
  if (anyMin((m) => EFFECTS[m.cardId]?.fx === FX.EPIC_EGG)) {  // Brann's Epic Egg: supported Battlecry minions of every Tier
    const ids = [];
    for (let t = 1; t <= 7; t++) for (const c of poolOfTier(cards, t)) if ((c.mechanics || []).includes('BATTLECRY')) ids.push(cardIdx(c.id));
    if (ids.length) out.push(`POOLBC ${ids.join(' ')}`);
  }
  if (anyMin((m) => [FX.TOMB_DIVER, FX.SANDY].includes(EFFECTS[m.cardId]?.fx))) {  // golden versions (Sr. Tomb Diver, golden Sandy)
    for (const id of [...table.keys()]) {
      const card = cards.getCard(id);
      if (!card || card.type !== 'Minion' || card.premium || /_G$/.test(id)) continue;
      const g = (card.battlegroundsPremiumDbfId && cards.getCardFromDbfId?.(card.battlegroundsPremiumDbfId)) || cards.getCard(id + '_G');
      if (g?.id) out.push(`GOLD ${table.get(id)} ${cardIdx(g.id)}`);
    }
  }
  out.push(`RUN ${Math.round(sims)} ${threads} ${timeMs} ${seed}`);
  return out.join('\n') + '\n';
}

function stats(h) {
  const entries = Object.entries(h).map(([k, v]) => [+k, v]).sort((a, b) => a[0] - b[0]);
  const n = entries.reduce((s, [, v]) => s + v, 0);
  if (!n) return null;
  let sum = 0; for (const [k, v] of entries) sum += k * v;
  const pct = (p) => { let c = 0; for (const [k, v] of entries) { c += v; if (c >= p * n) return k; } return entries.at(-1)[0]; };
  return { avg: sum / n, min: entries[0][0], max: entries.at(-1)[0], p10: pct(0.1), p50: pct(0.5), p90: pct(0.9), dist: entries };
}

// native/bgsim(.exe) as a child process: protocol on stdin, result JSON on stdout.
// Killed after the time budget + 10 s, so a stuck run cannot leave the combat "simulating" forever.
function runBinary(protocol, timeMs) {
  return new Promise((resolve, reject) => {
    const p = spawn(BIN, [], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    let out = '', err = '';
    const timer = setTimeout(() => { err = `timed out after ${timeMs + 10000} ms`; p.kill('SIGKILL'); }, timeMs + 10000);
    p.stdout.on('data', (d) => { out += d; });
    p.stderr.on('data', (d) => { err += d; });
    p.stdin.on('error', () => {});  // process died before reading its input: 'close' reports it
    p.on('error', (e) => { clearTimeout(timer); reject(e); });
    p.on('close', (code) => {
      clearTimeout(timer);
      try { resolve(JSON.parse(out)); } catch { reject(new Error(`bgsim exit ${code}: ${err || out}`)); }
    });
    p.stdin.end(protocol);
  });
}

// Which build runs: Windows uses the WebAssembly build (Smart App Control blocks an unsigned bgsim.exe);
// BGSIM_ENGINE=wasm|exe forces one. Elsewhere the binary, or the wasm build if only that one exists.
function backend() {
  const env = process.env.BGSIM_ENGINE;
  if (env === 'wasm' || env === 'exe') return env;
  if (process.platform === 'win32') return wasm.available() ? 'wasm' : 'exe';
  return fs.existsSync(BIN) || !wasm.available() ? 'exe' : 'wasm';
}
const available = () => (backend() === 'wasm' ? wasm.available() : fs.existsSync(BIN));

async function run(battleInfo, cards, { sims = 10_000_000, threads = 6, timeMs = 3000, seed = 0 } = {}) {
  const protocol = toProtocol(battleInfo, cards, { sims, threads, timeMs, seed });
  const r = backend() === 'wasm' ? await wasm.run(protocol) : await runBinary(protocol, timeMs);
  const n = r.won + r.tied + r.lost, pc = (x) => (n ? (100 * x) / n : 0);
  return {
    final: true, engine: 'native', sims: n, elapsedMs: r.elapsedMs, rate: Math.round((n * 1000) / Math.max(1, r.elapsedMs)),
    won: pc(r.won), tied: pc(r.tied), lost: pc(r.lost), wonLethal: pc(r.wonLethal), lostLethal: pc(r.lostLethal),
    stderr: n ? 100 * Math.sqrt(0.25 / n) : null,
    damageWon: stats(r.dmgWon), damageLost: stats(r.dmgLost),
    myHp: battleInfo.playerBoard.player.hpLeft, oppHp: battleInfo.opponentBoard.player.hpLeft, errors: [],
  };
}

module.exports = { run, blockers, toProtocol, deityOf, damageCap, available, backend, IMPLEMENTED, EFFECTS, BIN };
