// bgsim â€” native Hearthstone Battlegrounds combat simulator.
// Written from the game rules.
//
// stdin protocol (whitespace-separated, one item per line):
//   CARD  <idx> <tier> <baseAtk> <baseHp> <baseFlags> <aberration 0|1> <effect> <p1> <p2>
//   SIDE  <side 0|1|2|3> <heroHp> <heroTier>   (Duos: 2/3 = the teammates of 0/1, entering when 0/1 is empty)
//   MIN   <side> <cardIdx> <atk> <hp> <maxHp> <flags>
//   DEITY <side> <remaining> <atk> <hp> <deityCardIdx> <reborn 0|1>
//   CAP   <max hero damage, 0 = none>
//   RUN   <maxSims> <threads> <timeMs> <seed>
// flags: 1 taunt, 2 divine shield, 4 poisonous, 8 venomous, 16 reborn, 32 windfury, 64 mega-windfury, 128 stealth, 256 cleave
// effects: 0 none, 1 C'Thun (p1 = multiplier), 2 Y'Shaarj (p1 = how many Aberrations to resummon),
//          3 Titus Rivendare (p1 = extra Deathrattle triggers), 4 Deathrattle: give your Deity +sd1/+sd2,
//          5 Deathrattle: summon p4 x token p3 (p1: 0 = token's own stats, 1 = sd1/sd2 [+ in-combat Beetle bonus])
//          6 Underrot Spawn (summon p4 x token p3, give your minions +sd1 Attack)
//          7 Turquoise Skitterer (Beetles +sd3/+sd4 this game, then summon p4 x sd1/sd2 Beetle p3)
//          8 Ravaging Scorpid (after a friendly minion attacks: Beetles +sd3/+sd4; Deathrattle: summon p4 Beetles)
//          9 Deathrattle with no combat effect
//         10 Fish of N'Zoth (p1 = copies of each Deathrattle it gains: 1, golden 2)
//         11 Flittering Bat (Rally: summon p4 x token p3 with sd1/sd2, left of itself)
//         12 Rally: play p1 Blood Gems on itself (Tusked Camper)   13 Rally: your Blood Gems +p1/+p1 (Sanguine Refiner)
//         14 Rally: play p1 Blood Gems on all your other minions (Bonker)
//         15 Whenever another friendly minion attacks, play p1 Blood Gems on it (Prodigious Tusker)
//         16 Rally: play sd1 Blood Gems on itself (Razorfen Vineweaver)
//         17 Tasty Lobster (Deathrattle: a random friendly Beast +2p1*(1+L)/+1p1*(1+L), then L+1)
//         18 De-volition-ist (after this attacks: damage = Attack*p1 to the highest-Health enemy)
//         19 Deathstrider (after a friendly Rally minion attacks: trigger your left-most Deathrattle p1 times)
//         20 Runic Arcanist (SoC: cast Shiny Ring p1 times)   21 Sha of Fear   22 Vicious Mindslasher (p1 = 1|2)
//         23 Geomagus Roogug (a Blood Gem played on it plays p1 Blood Gems on another friendly minion)
//         24 Heroic Broodmother (Rally: gain Divine Shield; SoC: attack immediately p1 times)
//         25 Electric Synthesizer (SoC: your other Dragons +p1/+p1)   26 Sanguine Champion (Deathrattle: Blood Gems +sd1/+sd2)
//         27 Hoarding Hyena (Rally: summon token p3 with its own stats, left of itself)
//         29 Glim Guardian (Rally: gain +sd1 Attack, or +2p1 if unknown)
//         32 Scarlet Skull (DR: random friendly Undead +p1/+2p1)  33 Mummifier (DR: p1 x a friendly Undead gains Reborn)
//         34 Leeroy (DR: destroy its killer)  35 Humming Bird (SoC: your Beasts +p1 Attack this combat, incl. new ones)
//         36 Lurking Leviathan (after you summon a Beast: give it +bonus Attack, bonus grows by 2p1)
//         37 Crimson Vindicator (Rally: cast Mighty Dragonbreath p1 times)  38 Plaguerunner (DR: your Undead +2p1 Attack)
//         39 Friendly Geist (DR: your Tavern spells +sd1 Attack)
// TRINKETS bit 4 = Lightfeather Sticker (SoC: your Rally minions gain Divine Shield)
//         31 Diremuck Forager (SoC: when you have space, summon the highest-Attack Murloc from hand, p1 times)
// HAND <side> <cardIdx> <atk> <hp> <flags>   a minion in hand (Diremuck Forager picks Murlocs)
// HERO effect 3 = Frostwolf Fervor (turn >= 7: when you have space, summon a copy of your highest-Attack minion)
//         30 Eternal Knight (when a friendly Eternal Knight dies, every friendly one gains its +sd1/+sd2; seen in real logs)
//         28 Wildfire Elemental (kills while attacking: excess damage to p1 = 1 random / 2 both neighbours)
//   ench 4096 / 8192 Spell Siphon (+3/+3 or +2/+2 per Tavern spell cast)
// BOON <side> <summonsLeft> <atk> <hp>   Boon of Beetles: when you have space, summon Taunt Beetles
// HANDSOC <side> <cardIdx> <atk> <hp> <flags>   Flighty Scout in hand: SoC summon it (stats already doubled if golden)
// LOCKLOAD <side> <cardIdx> <atk> <hp> <flags>  Lock and Load: when there is space, summon it; it attacks immediately
// SECRET <side> <code>   when a friendly minion is attacked (once each): 1 Autodefense Matrix, 2 Splitting Image,
//                        3 Pack Tactics, 4 Better Pack Tactics, 5 Snake Trap, 6 Venomstrike Trap, 7 Better Venomstrike Trap
//                        death phase: 8 Redemption, 9 Better Redemption, 10 Avenge (secret: random friendly +3/+2)
// TOKEN SNAKE|COBRA <cardIdx>
// TRINKETS <side> <bits>                1 = Converter Portrait (SoC: your Faceless Converters gain Reborn)
//                                       2 = Jar o' Gems (after a friendly Quilboar attacks: a Blood Gem on all your Quilboar)
// HERO effect 2 = Wingmen (SoC: left- and right-most minions +2/+1, attack immediately)
// GI <side> <gemA> <gemH> [<tavernSpellA> <tavernSpellH> <lobsterBuff> <auraA> <auraH> <mindslasherPortrait>]
// GI <side> <bloodGemAttackBonus> <bloodGemHealthBonus>     (a Blood Gem gives +(1+bonus)/+(1+bonus))
// MIN ... [sd1 sd2 sd3 sd4 [ench]]   ench bits: 1 Admiration, 2 Jaws of Death, 4 Defensive Sacrifice, 8 Hostility,
//   16 Offensive Sacrifice, 32 Resistance, 64 Transcendence, 128 Invulnerability, 256 Golemancy, 512 Worship,
//   1024 Doppelganger, 2048 Persisting Horror
// TOKEN GOLEM <cardIdx>
// TRINKET <side> <code> <v1> <v2> <v3> <v4>   trinkets with a combat effect (see enum Trk)
// HERO <side> <heroPowerEffect> <used 0|1>   (1 = Fire Invocation)
// CARD <idx> <tier> <baseAtk> <baseHp> <baseFlags> <kind bits: 1 Aberration, 2 Beetle, 4 has Deathrattle> <effect> <p1> <p2> [<p3> <p4>]
// BEASTBONUS <side> <atk> <hp>   Goldrinn's Blessing this game: Beasts summoned in combat get +atk/+hp
// MIN  <side> <cardIdx> <atk> <hp> <maxHp> <flags> [sd1 sd2 sd3 sd4]  (defaults: the card's script data)
// stdout: one JSON object with counts and damage histograms. Side 0 = the player.
#include <algorithm>
#ifndef BGSIM_WASM
#include <atomic>
#include <thread>
#endif
#include <chrono>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <iostream>
#include <sstream>
#include <string>
#include <vector>
#include <functional>

enum : uint32_t { TAUNT = 1, DS = 2, POISON = 4, VENOM = 8, REBORN = 16, WINDFURY = 32, MEGAWF = 64, STEALTH = 128, CLEAVE = 256, RESILIENT = 512 };
constexpr uint32_t BONUS_KW = TAUNT | DS | POISON | VENOM | REBORN | WINDFURY | RESILIENT;  // Bonus Keywords (BG37: Resilient replaced Stealth)
enum Effect : int { FX_NONE = 0, FX_CTHUN = 1, FX_YSHAARJ = 2, FX_TITUS = 3, FX_DR_BUFF_DEITY = 4,
                    FX_DR_SUMMON = 5, FX_UNDERROT = 6, FX_SKITTERER = 7, FX_SCORPID = 8, FX_NOOP_DR = 9, FX_FISH = 10, FX_BAT = 11,
                    FX_GEMS_SELF = 12, FX_REFINER = 13, FX_BONKER = 14, FX_TUSKER = 15, FX_VINEWEAVER = 16,
                    FX_LOBSTER = 17, FX_DEVOLITIONIST = 18, FX_DEATHSTRIDER = 19, FX_RUNIC = 20, FX_SHA = 21, FX_MINDSLASHER = 22,
                    FX_ROOGUG = 23, FX_BROODMOTHER = 24, FX_SYNTHESIZER = 25, FX_SANGUINE_CHAMPION = 26,
                    FX_HYENA = 27, FX_WILDFIRE = 28, FX_GLIM = 29, FX_ETERNAL_KNIGHT = 30, FX_DIREMUCK = 31,
                    FX_SCARLET = 32, FX_MUMMIFIER = 33, FX_LEEROY = 34, FX_HUMMINGBIRD = 35, FX_LEVIATHAN = 36,
                    FX_VINDICATOR = 37, FX_PLAGUERUNNER = 38, FX_GEIST = 39,
                    FX_WOLFPUP = 40, FX_EUDORA = 41, FX_HOPEBRINGER = 42, FX_UVA = 43, FX_UNDERDOG = 44, FX_CAGE_GNAWER = 45,
                    FX_RECRUITER = 46, FX_JELLY = 47, FX_BANSHEE = 48, FX_BANANA = 49, FX_GOLDRINN = 50, FX_SHADOWY = 51,
                    FX_HUMONGOZZ = 52, FX_BLUE_WHELP = 53,
                    FX_PUPPETEER = 54, FX_HOOKTAIL = 55, FX_CZARINA = 56, FX_SHADOW_DOUBT = 57, FX_PROMO_DRAKE = 58,
                    FX_RAVAGER = 59, FX_DEFLECTOR = 60, FX_TYCOON = 61, FX_SALVAGER = 62, FX_STRIKER = 63,
                    FX_AMBER = 64, FX_STRAIGHT_SHOT = 65,
                    FX_BOOM = 66, FX_CYCLIST = 67, FX_NADINA = 68, FX_KODO = 69, FX_JAILBIRD = 70, FX_SNAZZY = 71, FX_BILE = 72,
                    FX_SEAFLOOR = 73, FX_GHAST = 74, FX_CHORAL = 75, FX_COSTUME = 76, FX_HELLCALLER = 77, FX_SURVIVOR = 78,
                    FX_BRUISER = 79, FX_SKYGOLEM = 80,
                    // Timewarped
                    FX_TW_DRAGONLING = 81, FX_TW_GREENSKEEPER = 82, FX_TW_DEATHSWARMER = 83, FX_TW_PIPER = 84, FX_TW_SAUROLISK = 85,
                    FX_TW_BASSGILL = 86, FX_TW_SCOURFIN = 87, FX_TW_RAGNAROS = 88, FX_TW_GEOMANCER = 89, FX_TW_JAZZER = 90,
                    FX_TW_EMBALMER = 91, FX_TW_REDWHELP = 92, FX_TW_HYENA = 93, FX_TW_CHIMERA = 94, FX_TW_GEIST = 95, FX_TW_CHAMELEON = 96,
                    FX_TW_JUNGLEKING = 97, FX_TW_DUSKMAW = 98, FX_TW_BONKER = 99, FX_TW_SEAGLASS = 100, FX_TW_WARGHOUL = 101,
                    FX_TW_MRRRGLR = 102, FX_TW_PEGGY = 103, FX_TW_TIDERAZOR = 104, FX_TW_TAMUZO = 105, FX_TW_IMMORTAL = 106,
                    FX_TW_WHIRLOTRON = 107, FX_TW_LILQUILBOAR = 108, FX_TW_GHOULACABRA = 109, FX_TW_GEMSPLITTER = 110,
                    FX_TW_DEADSTOMPER = 111, FX_TW_CARETAKER = 112, FX_TW_HAWKSTRIDER = 113, FX_TW_ICKYIMP = 114, FX_TW_STONEDRAKE = 115,
                    FX_TW_COLLECTOR = 116, FX_TW_HAG = 117, FX_TW_MYTHRAX = 118, FX_TW_NESTSWARMER = 119,
                    // BG37 (Timewarped Tavern season 2)
                    FX_LAND_UPHEAVER = 120, FX_PROTO_BUILDER = 121, FX_HAMMER_HERO = 122, FX_SARONITE = 123, FX_CRYPT_CRAWLER = 124,
                    FX_TAINTED = 125, FX_EYESTALK = 126, FX_INFESTOR = 127, FX_PREACHER = 128, FX_HARDLIGHT = 129, FX_MECHEREL = 130,
                    FX_DEFENSE_MECH = 131, FX_NAPPER = 132, FX_WARDEN = 133, FX_REPLICATOR = 134, FX_SHACKLED = 135, FX_DJINNI = 136,
                    FX_DUELIST = 137, FX_GEOPRIESTESS = 138, FX_SERGEANT = 139, FX_PHALANX = 140, FX_TW_GNAWER = 141, FX_SPAWN_NZOTH = 142,
                    FX_BUBBLEBOT = 143, FX_EYE_GORATH = 144, FX_LIGHT_GEN = 145, FX_CONTORTIONIST = 146, FX_RIBBITING = 147, FX_SABERCAT = 148,
                    FX_NIGHTMARE = 149, FX_AUTOMATON = 150, FX_NZOTH = 151,
                    // older cards back in the BG37 pool
                    FX_KANGOR = 152, FX_DEFLECTOBOT = 153, FX_MACAW = 154, FX_MANTID = 155, FX_PEGGY = 156, FX_PRICKLY = 157,
                    FX_THUNDER_ABOM = 158, FX_CATACOMB = 159, FX_EVOKER = 160, FX_BLOODSNOUT = 161, FX_TW_GOLDRINN = 162,
                    // hero-power minions (Raynor / Artanis / Kerrigan / Sneed) and remaining Timewarped
                    FX_BATTLECRUISER = 163, FX_COLOSSUS = 164, FX_CARRIER = 165, FX_VOIDRAY = 166, FX_ZERGLING = 167, FX_HYDRALISK = 168,
                    FX_BANELING = 169, FX_LURKER = 170, FX_VIPER = 171, FX_ULTRALISK = 172, FX_SHREDDER = 173, FX_FESTERGUT = 174,
                    FX_NELLIE = 175, FX_TW_SMUGGLER = 176, FX_MUTALISK = 177,
                    // react to spells cast on them (Blood Gems played in combat are spells)
                    FX_THORNWITCH = 178, FX_MOONBEAST = 179,
                    // Duos: Buddies and Duos-only minions
                    FX_SPIRIT_AIR = 180, FX_TREANT = 181, FX_ECLIPSION = 182, FX_TAGGAWAG = 183, FX_EPIC_EGG = 184,
                    FX_SQUIRREL = 185, FX_TOMB_DIVER = 186, FX_ARFUS = 187, FX_BABY_YSHAARJ = 188, FX_SOULKEEPER = 189,
                    FX_SANDY = 190, FX_MOOSE = 191, FX_CTHRAX = 192 };
// effects carried by enchantments on a minion (bit mask)
enum Ench : int { E_ADMIRATION = 1, E_JAWS = 2, E_DEFSAC = 4, E_HOSTILITY = 8, E_OFFSAC = 16, E_RESIST = 32, E_TRANSC = 64,
                  E_INVULN = 128, E_GOLEM = 256, E_WORSHIP = 512, E_DOPPEL = 1024, E_PERSIST = 2048,
                  E_SIPHON3 = 4096, E_SIPHON2 = 8192, E_EMBRACE2 = 16384, E_EMBRACE1 = 32768, E_IMPENDING = 65536, E_FROSTLING = 131072, E_SKYDR = 262144,
                  E_EARTH = 524288, E_MKING = 1048576, E_FRAGRANT = 2097152, E_REPLICATE = 4194304 };
constexpr int SOC_ENCH = E_ADMIRATION | E_JAWS | E_HOSTILITY | E_RESIST | E_TRANSC | E_WORSHIP | E_DOPPEL;
static int GOLEM_CARD = -1;  // token for Golemancy (TOKEN GOLEM <idx>)
static int BEETLE_CARD = -1; // Beetle token (TOKEN BEETLE <idx>)
static int SNAKE_CARD = -1, COBRA_CARD = -1;
static int CONVERTER_CARDS[2] = {-1, -1};  // Faceless Converter (normal, golden)
static int IMP_CARD = -1, SKELETON_CARD = -1, EARTH_CARD = -1, MSCOUT_CARD = -1;  // Timewarped Icky Imp / Caretaker tokens
static int AUTOMATON_CARDS[2] = {-1, -1};
static std::vector<int> POOL_BC;      // supported Battlecry minions (Brann's Epic Egg)
static std::vector<int> GOLDEN_OF;    // card index -> its golden version (-1: none)
static std::vector<int> POOL_TIER[8];  // supported pool minions per Tier (Sneed's Replicate, Timewarped Festergut)
static int INTERCEPTOR_CARDS[2] = {-1, -1};  // Auto Assembler module Deathrattle
static int TENTACLE_AB_CARD = -1, NIGHTMARE_CARDS[2] = {-1, -1}, SKELETON_TOKEN = -1;  // Underrot Infestor tentacle, Timewarped Nightmare, Unholy Ritual skeleton
static int WHELP_CARD = -1, TENTACLE_CARD = -1, BLOOD_GOLEM_CARD = -1, FROSTLING_CARD = -1;  // Broodmother / Tentacular hero power tokens
enum Trk : int { T_REINFORCED = 1, T_ETERNAL_SOC = 2, T_HOLY_MALLET = 3, T_ANVIL = 4, T_STAFF_SCOURGE = 5, T_SLAMMA = 6, T_TIMEPIECE = 7,
                 T_PHYLACTERY = 8, T_INCENSE = 9, T_BEETLE_BAND = 10, T_FAERIE_SCALE = 11, T_KIBBLE = 12, T_BASSGILL_P = 13, T_RIBBON = 14,
                 T_MAMA_BEAR = 15, T_PROT_RING = 16, T_FANG = 17, T_SKYGOLEM_P = 18, T_DRAMALOC = 19, T_LIONFISH = 20, T_ETERNAL_UNDEAD = 21,
                 T_MYRMIDON = 22 };
// hero powers with a combat effect
enum HeroFx : int { HP_NONE = 0, HP_FIRE_INVOCATION = 1, HP_WINGMEN = 2, HP_FROSTWOLF = 3, HP_SPROUT = 4, HP_STORMPIKE = 5, HP_BROODMOTHER = 6, HP_TENTACULAR = 7, HP_TERON = 8, HP_EMBRACE = 9,
                    HP_DIE_INSECTS = 10, HP_CANNONS = 11, HP_NEFARIOUS = 12, HP_WAX = 13, HP_ALL_BURN = 14, HP_SWATTING = 15, HP_FRAGRANT = 16,
                    HP_AIM_LEFT = 17, HP_AIM_LOW = 18, HP_AIM_HIGH = 19, HP_AIM_RIGHT = 20, HP_EARTH = 21, HP_WATER = 22, HP_LIGHTNING = 23, HP_MURLOC_KING = 24, HP_ROKARA = 25 };
constexpr int GAINED_SUMMON = -1000;  // gained Deathrattle "summon <card>": GAINED_SUMMON - cardIdx
constexpr int GAINED_DEFSAC = -2, GAINED_OFFSAC = -3, GAINED_GOLEM = -4, GAINED_SKY = -5;  // enchantment Deathrattles gained by a Fish
enum Kind : int { K_ABERRATION = 1, K_BEETLE = 2, K_DEATHRATTLE = 4, K_BEAST = 8, K_RALLY = 16, K_KEEP_SD_ON_REBORN = 32, K_DRAGON = 64, K_QUILBOAR = 128, K_MURLOC = 256, K_UNDEAD = 512, K_ELEMENTAL = 1024, K_NAGA = 2048, K_DEMON = 4096, K_PIRATE = 8192, K_MECH = 16384, K_GOLDEN = 32768 };
constexpr int MAX_GAINED = 96;
constexpr int MAX_BOARD = 7;
constexpr int MAX_DMG = 256;
constexpr int MAX_DEATHS = 64;

struct CardDef {
  int tier = 1, baseAtk = 0, baseHp = 1;
  uint32_t baseFlags = 0;
  bool aberration = false, beetle = false, deathrattle = false, beast = false, rally = false, keepSd = false, dragon = false, quilboar = false, murloc = false, undead = false, elemental = false, naga = false, demon = false, pirate = false, mech = false, golden = false;
  int types = 0;  // tribe bits (Chimera / Mythrax), -1 = all
  int effect = FX_NONE, p1 = 0, p2 = 0, p3 = 0, p4 = 0;
  int handAdd = 0;  // cards its Deathrattle adds to your hand (HANDADD line)
  int sd[4] = {0, 0, 0, 0};  // card default script data
};
static std::vector<CardDef> CARDS;
static std::vector<std::string> NAMES;  // optional card names for tracing
static bool TRACE = false;
static int DAMAGE_CAP = 0;  // 0 = no cap
static int TURN = 0;        // TURN <n>
#define TR(...) do { if (TRACE) fprintf(stderr, __VA_ARGS__); } while (0)

struct Minion {
  int card;
  int atk, hp, maxHp;
  uint32_t flags;
  int sd1, sd2, sd3, sd4; // per-entity effect values (Deity buff size, Beetle stats, ...)
  int ench;              // Ench bits (effects from enchantments)
  int killer;            // uid of the minion that killed it (Leeroy)
  int dsc;               // Divine Shield charges (Toreth's Blessing: 3); used while DS is set
  int gemsA, gemsH;      // stats it got from Blood Gems (Blood Golem Sticker)
  int av;                // its own Avenge progress this combat
  int asmN, asmG;        // Auto Assembler modules magnetized to it (DR: summon a (golden) Ancestral Automaton)
  int rit, nm, nmG;      // Unholy Ritual enchantments (DR: two 1/1 Skeletons each); Timewarped Nightmare enchantments (DR: summon a (golden) Nightmare)
  bool imm;              // attacks immediately (next attacker of its side, out of order)
  uint32_t iflags;       // keywords at the start of combat (Persisting Horror keeps them)
  int ha;      // attack-order state this sweep: 0 = may attack, 1 = attacked (or waits for next sweep), 2 = cursor passed it
  int phase;   // death phase in which it was summoned (0 = initial board)
  int uid;     // identity (a Reborn copy is a new minion)
  bool dead;
  bool isDeity;
};

struct DeathRec { int card, atk, maxHp; bool deity; };
// a Deathrattle gained by a Fish of N'Zoth during this combat (with the source's script data)
struct GainedDR { int owner, card, sd1, sd2, sd3, sd4; };

struct Deity {
  bool has = false, triggered = false, reborn = false;
  int remaining = 4, atk = 1, hp = 1, card = -1;
  int ifr = 0;  // where to awaken (index from right of the last counted Aberration)
};

struct Side {
  Minion m[MAX_BOARD];
  int n = 0;
  int heroHp = 0, heroTier = 1;
  int heroFx = HP_NONE; bool heroUsed = false;
  int heroP1 = 0, heroP2 = 0;  // hero power values (Broodmother: Whelp stats; Tentacular: Tentacle stats)
  int heroAvenge = 0;          // Broodmother avenge progress this combat
  int quillN = 0, quillProg = 0;  // Quilligraphy Set: Avenge (N): Blood Gems +1 Health
  int handN = 0;               // cards in hand (max 10)
  int automN = 0;              // Ancestral Automatons summoned this game (each new one has +3/+2 per other)
  int elemPlayed = 0;          // Elementals played this game (Flourishing Frostling stats)
  int mechDead = 0;            // friendly Mechs that died this combat (Elementium Squirrel Bomb)
  int eclUsed = 0;             // Eclipsion Illidari: attacks made Immune so far
  int ekDead = 0;              // friendly Eternal Knights that died this game (new Knights have +sd1/+sd2 each)
  bool tentacleDone = false;
  bool teronPending = false; Minion teronCopy{};
  Minion ferment[3]; int nFerment = 0;
  int nPool = 0;
  int nPoolU = 0;
  int nPoolDr = 0;
  int nPoolPir = 0;  // random Pirates (Timewarped Tide Razor)  // random Deathrattle minions (Ghastcoiler)
  int handSumA = 0, handSumH = 0, handMaxA = 0;  // visible minions in hand (Choral Mrrrglr, Costume Enthusiast)  // random Undead (Deathly Striker)
  struct Got { int owner, card; } got[16]; int nGot = 0;  // cards a Deathly Striker got this combat
  struct Salv { int owner; Minion m; } salv[8]; int nSalv = 0;  // Stitched Salvager: copies of the minions it destroyed  // Embrace Your Rage: minions of your Tier it may summon  // Soul Fermenter: copies to resummon after your last minion dies  // Rapid Reanimation: exact copy to resummon when there is space
  int gemA = 0, gemH = 0;  // Blood Gem bonuses (grow in combat with Sanguine Refiner)
  int spellA = 0, spellH = 0;  // Tavern spell stat bonuses
  int lobster = 0;             // Tasty Lobster improvements
  int auraA = 0, auraH = 0;    // stats every minion summoned in combat gets (Hammer of Twilight)
  bool slasherPortrait = false;
  int boonLeft = 0, boonA = 2, boonH = 2;
  struct HandSoc { int card, atk, hp; uint32_t flags; } handSoc[10]; int nHandSoc = 0;
  bool lnlReady = false; HandSoc lnl{};
  HandSoc hand[10]; bool handUsed[10] = {}; int nHand = 0;
  struct Pending { int foragerUid, remaining; bool right; } pend[4]; int nPend = 0;
  bool frostDone = false;
  int beastAtk = 0, beastHp = 0, undeadAtk = 0;  // combat-long bonuses for Beasts (Humming Bird) / Undead (Plaguerunner), incl. new ones
  int secrets[6]; int nSecrets = 0;  // untriggered "when a friendly minion is attacked" secrets
  int trinketBits = 0;
  struct HeroX { int fx; bool used; int p1, p2, p3; } hx[4]; int nHx = 0;
  struct Trinket { int code, v[4], use; } trk[16]; int nTrk = 0;
  int skyA = 0, skyH = 0;      // Sky Golem Portrait Deathrattle stats
  int ekA = 0, ekH = 0;        // Eternal Knights' bonus gained this combat (Eternal Portrait)
  bool phylUsed = false;       // Deathly Phylactery: first Deathrattle each combat triggers an extra time
  bool quillBoth = false;      // Quilligraphy Set (greater): +1/+1 instead of +1 Health
  Deity deity;
  int beetleA = 0, beetleH = 0;  // "your Beetles have +X/+Y this game" gained during this combat
  DeathRec deaths[MAX_DEATHS];
  int nDeaths = 0;
  GainedDR gained[MAX_GAINED];
  int nGained = 0;
};

struct Rng {
  uint64_t s[4];
  static uint64_t splitmix(uint64_t &x) { uint64_t z = (x += 0x9e3779b97f4a7c15ULL); z = (z ^ (z >> 30)) * 0xbf58476d1ce4e5b9ULL; z = (z ^ (z >> 27)) * 0x94d049bb133111ebULL; return z ^ (z >> 31); }
  explicit Rng(uint64_t seed) { for (auto &v : s) v = splitmix(seed); }
  static uint64_t rotl(uint64_t x, int k) { return (x << k) | (x >> (64 - k)); }
  uint64_t next() { uint64_t r = rotl(s[1] * 5, 7) * 9, t = s[1] << 17; s[2] ^= s[0]; s[3] ^= s[1]; s[1] ^= s[2]; s[0] ^= s[3]; s[2] ^= t; s[3] = rotl(s[3], 45); return r; }
  int below(int n) { return (int)((next() >> 32) * (uint64_t)n >> 32); }
};

struct Dead { Minion m; int ifr; int order; };

// read-only random-pick pools per initial board (filled by parseInput; kept out of Side so a simulation does not copy them)
struct SidePools { int pool[256], poolU[256], poolDr[256], poolPir[256]; };
static SidePools POOLS[4];

struct Combat {
  Side sd[2];
  const Side *init4 = nullptr;  // the four initial boards (Duos: a minion's teammate is init4[cur ^ 2])
  int cur[2] = {0, 1};          // which initial board each side is fighting with
  int mateDeityA[2] = {0, 0}, mateDeityH[2] = {0, 0};  // team Deity buffs for the teammate still to enter
  int socMask = 3;  // sides whose Start of Combat runs (Duos: only the board entering mid-combat)
  const Side *mate[2] = {nullptr, nullptr};  // Duos: the teammate's board, still to enter (null: none / entered)
  Rng &rng;
  int nextUid = 1000;
  int curAttacker = -1;   // uid of the minion currently attacking
  int phaseNo = 0;        // death phase counter
  // pending "after this awakens" effects (C'Thun), resolved at the end of a death phase
  struct Awaken { int side, uid; };
  Awaken pendingAwaken[4]; int nPendingAwaken = 0;
  // dead minions of the death phase being processed (for index-from-right bookkeeping)
  Dead *phaseDead[2] = {nullptr, nullptr};
  int phaseDeadN[2] = {0, 0};

  explicit Combat(Rng &r) : rng(r) {}

  const CardDef &def(const Minion &x) const { return CARDS[x.card]; }
  // the entity's script data, or the card's default when the entity has none
  int sdv(const Minion &x, int k) const { int v = k == 1 ? x.sd1 : k == 2 ? x.sd2 : k == 3 ? x.sd3 : x.sd4; return v ? v : CARDS[x.card].sd[k - 1]; }
  const char *nm(const Minion &x) const { return x.card < (int)NAMES.size() && !NAMES[x.card].empty() ? NAMES[x.card].c_str() : "?"; }
  void dump(const char *what) {
    if (!TRACE) return;
    fprintf(stderr, "%-14s", what);
    for (int s = 0; s < 2; s++) {
      fprintf(stderr, s ? " || O:" : " P:");
      for (int i = 0; i < sd[s].n; i++) { const Minion &x = sd[s].m[i]; fprintf(stderr, " %s#%d %d/%d%s%s ha%d,", nm(x), x.uid, x.atk, x.hp, (x.flags & DS) ? " DS" : "", (x.flags & REBORN) ? " R" : "", x.ha); }
    }
    fprintf(stderr, "\n");
  }

  // ---- board manipulation ----
  // insert a minion so that `ifr` minions stay to its right; returns its index or -1 if the board is full
  int insertAt(int s, int ifr, Minion mm, bool aura = true) {
    Side &b = sd[s];
    if (b.n >= MAX_BOARD) { excessSummon(s, mm.card); return -1; }
    int pos = b.n - std::clamp(ifr, 0, b.n);
    mm.phase = phaseNo;
    if (aura) {
      mm.atk += b.auraA; mm.hp += b.auraH; mm.maxHp += b.auraH;
      if (CARDS[mm.card].beast) { mm.atk += b.beastAtk; mm.hp += b.beastHp; mm.maxHp += b.beastHp; }
      if (CARDS[mm.card].undead) mm.atk += b.undeadAtk;
    }
    if (b.heroFx == HP_SPROUT) { mm.atk += 1; mm.hp += 2; mm.maxHp += 2; mm.flags |= TAUNT; }
    for (int i = b.n; i > pos; i--) b.m[i] = b.m[i - 1];
    b.m[pos] = mm;
    b.n++;
    if (CARDS[mm.card].beast) {  // Lurking Leviathan: "whenever you summon a Beast"
      for (int i = 0; i < b.n; i++) {
        Minion &l = b.m[i];
        if (i == pos || l.dead || CARDS[l.card].effect != FX_LEVIATHAN) continue;
        int inc = 2 * std::max(1, CARDS[l.card].p1);
        int bonus = l.sd2 ? l.sd2 : l.sd1 ? l.sd1 : inc;
        b.m[pos].atk += bonus;
        l.sd1 = bonus; l.sd2 = bonus + inc;
      }
      for (int i = 0; i < b.n; i++)  // Banana Slamma: double / triple its Attack
        if (i != pos && !b.m[i].dead && CARDS[b.m[i].card].effect == FX_BANANA) b.m[pos].atk *= std::max(2, CARDS[b.m[i].card].p1);
    }
    if (CARDS[mm.card].effect == FX_AUTOMATON && aura) {  // Ancestral Automaton: +3/+2 (golden +6/+4) for each other one summoned this game
      int m = std::max(1, CARDS[mm.card].p1);
      b.m[pos].atk += 3 * m * b.automN; b.m[pos].hp += 2 * m * b.automN; b.m[pos].maxHp += 2 * m * b.automN;
      b.automN++;
    }
    if (aura) summonHooks(s, pos);
    for (int i = 0; i < b.n; i++) {  // Stalwart Kodo: give a summoned different minion double (golden: triple) its maximum stats
      Minion &k = b.m[i];
      if (i == pos || k.dead || def(k).effect != FX_KODO || def(b.m[pos]).effect == FX_KODO || k.av >= std::max(1, k.sd1 ? k.sd1 : 3)) continue;
      k.av++;
      int mult = def(k).p1 >= 2 ? 3 : 2;
      b.m[pos].atk += k.atk * mult; b.m[pos].hp += k.maxHp * mult; b.m[pos].maxHp += k.maxHp * mult;
    }
    return pos;
  }
  Side::Trinket *trinket(int s, int code) {
    for (int k = 0; k < sd[s].nTrk; k++) if (sd[s].trk[k].code == code) return &sd[s].trk[k];
    return nullptr;
  }
  // "after you summon a minion" (Timewarped Jungle King, Tamuzo, Deadstomper, Embalmer)
  void summonHooks(int s, int pos) {
    Side &b = sd[s];
    {
      Minion &t = b.m[pos];
      const CardDef &c = CARDS[t.card];
      Side::Trinket *tr;
      if ((tr = trinket(s, T_REINFORCED)) && tr->use < (tr->v[1] ? tr->v[1] : 5)) { tr->use++; t.flags |= DS; t.dsc = std::max(1, t.dsc); }
      if (c.beast && (tr = trinket(s, T_MAMA_BEAR))) { t.atk += tr->v[0]; t.hp += tr->v[1]; t.maxHp += tr->v[1]; }
      if (c.beast && trinket(s, T_SLAMMA)) t.atk *= 2;
      if (c.murloc && trinket(s, T_BASSGILL_P)) { t.flags |= DS; t.dsc = std::max(1, t.dsc); }
    }
    for (int i = 0; i < b.n; i++) {
      Minion &k = b.m[i];
      if (i == pos || k.dead) continue;
      int fx = def(k).effect;
      Minion &t = b.m[pos];
      if (fx == FX_BABY_YSHAARJ && def(t).tier == b.heroTier) {  // a minion of your Tier summoned: your minions +1/+1 (golden +2/+2)
        int v = std::max(1, def(k).p1);
        for (int j = 0; j < b.n; j++) if (!b.m[j].dead) { b.m[j].atk += v; b.m[j].hp += v; b.m[j].maxHp += v; }
      }
      if (fx == FX_TW_JUNGLEKING && CARDS[t.card].beast) { t.atk += sdv(k, 1); t.hp += sdv(k, 2); t.maxHp += sdv(k, 2); }
      if (fx == FX_TW_TAMUZO) { int m = def(k).p1 >= 2 ? 3 : 2; t.atk *= m; t.hp *= m; t.maxHp *= m; }
      if (fx == FX_TW_EMBALMER && k.av < sdv(k, 1)) { k.av++; t.flags |= REBORN; }
      if (fx == FX_DEFLECTOBOT && CARDS[t.card].mech) { k.atk += sdv(k, 1); gainKw(s, k, DS); }  // Deflect-o-Bot
      if (fx == FX_THUNDER_ABOM && CARDS[t.card].undead) { int a = sdv(k, 1), h = sdv(k, 2); k.atk += a; k.hp += h; k.maxHp += h; }
      if (fx == FX_TAINTED && CARDS[t.card].aberration) t.atk += sdv(k, 1);  // Tainted Tormentor: a summoned Aberration +sd1 Attack
      if (fx == FX_EYESTALK && CARDS[t.card].aberration) {  // Erupting Eyestalk: this and your Deity +sd1/+sd2
        int a = sdv(k, 1), h = sdv(k, 2);
        k.atk += a; k.hp += h; k.maxHp += h;
        buffDeity(s, a, h);
      }
      if (fx == FX_AUTOMATON && def(t).effect == FX_AUTOMATON) {  // other Ancestral Automatons: +3/+2 (golden +6/+4) per Automaton summoned
        int m = std::max(1, def(k).p1); k.atk += 3 * m; k.hp += 2 * m; k.maxHp += 2 * m;
      }
      if (fx == FX_TW_DEADSTOMPER) { int v = k.sd1 ? k.sd1 : 4 * std::max(1, def(k).p1); for (int j = 0; j < b.n; j++) if (!b.m[j].dead) b.m[j].atk += v; }
    }
  }
  // "your Undead have +v Attack this game" (new Undead get it too); Timewarped Sergeant improves after it gains Attack
  void undeadAttack(int s, int v) {
    Side &b = sd[s];
    b.undeadAtk += v;
    for (int j = 0; j < b.n; j++) if (!b.m[j].dead && CARDS[b.m[j].card].undead) { b.m[j].atk += v; atkGained(b.m[j], v); }
  }
  void atkGained(Minion &x, int v) {
    if (v <= 0) return;
    if (def(x).effect == FX_SERGEANT) { int step = def(x).sd[0] ? def(x).sd[0] : 3; x.sd1 = sdv(x, 1) + step; }
    int s = sideOf(x);  // Timewarped Whelp Smuggler: whenever a friendly minion gains Attack, give it +sd2 Health (golden twice)
    if (s >= 0) for (int i = 0; i < sd[s].n; i++) {
      const Minion &k = sd[s].m[i];
      if (!k.dead && def(k).effect == FX_TW_SMUGGLER) { int h = sdv(k, 2) * std::max(1, def(k).p1); x.hp += h; x.maxHp += h; }
    }
  }
  // "whenever you would summon an excess minion" (Saronite Colossus): your highest-Health minion +sd1/+sd2
  void excessSummon(int s, int card) {
    Side &b = sd[s];
    for (int i = 0; i < b.n; i++) {
      Minion &k = b.m[i];
      if (k.dead) continue;
      if (def(k).effect == FX_THUNDER_ABOM && CARDS[card].undead) { int a = sdv(k, 3), h = sdv(k, 4); k.atk += a; k.hp += h; k.maxHp += h; }
      if (def(k).effect == FX_CATACOMB) { int a = sdv(k, 1), h = sdv(k, 2); for (int j = 0; j < b.n; j++) if (!b.m[j].dead) { b.m[j].atk += a; b.m[j].hp += h; b.m[j].maxHp += h; atkGained(b.m[j], a); } }
      if (def(k).effect != FX_SARONITE) continue;
      int a = sdv(k, 1), h = sdv(k, 2);
      int best = -1, nb = 0;
      for (int j = 0; j < b.n; j++) if (!b.m[j].dead && b.m[j].hp > 0) {
        if (best < 0 || b.m[j].hp > b.m[best].hp) { best = j; nb = 1; }
        else if (b.m[j].hp == b.m[best].hp && rng.below(++nb) == 0) best = j;
      }
      if (best >= 0) { b.m[best].atk += a; b.m[best].hp += h; b.m[best].maxHp += h; }
    }
  }
  // a minion gains a keyword; Bonus Keywords trigger "whenever a friendly minion gains a Bonus Keyword"
  void gainKw(int s, Minion &x, uint32_t kw) {
    if (x.flags & kw) return;
    x.flags |= kw;
    if (kw & DS) x.dsc = std::max(1, x.dsc);
    if (!(kw & BONUS_KW) || s < 0) return;
    Side &b = sd[s];
    for (int i = 0; i < b.n; i++) {
      Minion &k = b.m[i];
      if (k.dead) continue;
      int fx = def(k).effect, m = std::max(1, def(k).p1);
      if (fx == FX_DJINNI) { int a = sdv(k, 1) * m, h = sdv(k, 2) * m; k.atk += a; k.hp += h; k.maxHp += h; }
      if (fx == FX_DUELIST) { int a = sdv(k, 1) * m, h = sdv(k, 2) * m; for (int j = 0; j < b.n; j++) if (!b.m[j].dead) { b.m[j].atk += a; b.m[j].hp += h; b.m[j].maxHp += h; atkGained(b.m[j], a); } }
      if (fx == FX_GEOPRIESTESS) { int q = sdv(k, 1); for (int j = 0; j < b.n; j++) if (!b.m[j].dead) playGems(s, b.m[j], q); }
    }
  }
  // after summoning for dead #order, dead minions further left now have more minions to their right
  void shiftLeftDead(int s, int order, int count) {
    for (int k = 0; k < phaseDeadN[s]; k++) if (phaseDead[s][k].order < order) phaseDead[s][k].ifr += count;
  }

  // stats of a newly summoned token with a "this game" bonus
  void tokenBonus(int s, int card, int &a, int &h) {
    if (CARDS[card].effect == FX_ETERNAL_KNIGHT) { a += sd[s].ekDead * CARDS[card].sd[0] + sd[s].ekA; h += sd[s].ekDead * CARDS[card].sd[1] + sd[s].ekH; }
  }
  Minion fresh(int card, int atk, int hp) {
    const CardDef &c = CARDS[card];
    Minion x{};
    x.card = card; x.atk = atk; x.hp = hp; x.maxHp = hp;
    x.flags = c.baseFlags; x.uid = nextUid++; x.dead = false; x.isDeity = false; x.ha = 0;
    x.sd1 = c.sd[0]; x.sd2 = c.sd[1]; x.sd3 = c.sd[2]; x.sd4 = c.sd[3]; x.ench = 0; x.iflags = x.flags; x.imm = false; x.killer = -1; x.dsc = 1; x.gemsA = x.gemsH = 0; x.av = 0; x.rit = x.nm = x.nmG = 0; x.asmN = x.asmG = 0;
    return x;
  }

  // ---- damage ----
  int sideOf(const Minion &t) const {
    for (int q = 0; q < 2; q++) if (&t >= sd[q].m && &t < sd[q].m + MAX_BOARD) return q;
    return -1;
  }
  // "after a friendly minion loses Divine Shield"
  void dsLost(const Minion &t) {
    int s = sideOf(t);
    if (s < 0) return;
    Side &b = sd[s];
    for (int i = 0; i < b.n; i++) {
      Minion &x = b.m[i];
      if (x.dead) continue;
      if (def(x).effect == FX_HAMMER_HERO) { int a = sdv(x, 1), h = sdv(x, 2); for (int j = 0; j < b.n; j++) if (!b.m[j].dead) { b.m[j].atk += a; b.m[j].hp += h; b.m[j].maxHp += h; atkGained(b.m[j], a); } }
      if (def(x).effect == FX_LIGHT_GEN) b.spellA += std::max(1, def(x).p1);
      if (def(x).effect == FX_MECHEREL && &x != &t && !(x.flags & DS) && x.hp > 0) gainKw(s, x, DS);
      if (def(x).effect == FX_TW_GEMSPLITTER) b.gemA += x.sd1 ? x.sd1 : std::max(1, def(x).p1);
      if (def(x).effect == FX_HOPEBRINGER) {  // permanently improves its Start of Combat buff by +4/+3 (golden +8/+6)
        int ba = def(x).sd[0] ? def(x).sd[0] : 4, bh = def(x).sd[1] ? def(x).sd[1] : 3;
        x.sd1 = (x.sd1 ? x.sd1 : ba) + ba; x.sd2 = (x.sd2 ? x.sd2 : bh) + bh;
      }
    }
  }
  // Timewarped Hardlight: after a friendly Divine Shield prevents damage, gain that much Attack (golden twice)
  void dsPrevented(const Minion &t, int amount) {
    int s = sideOf(t);
    if (s < 0) return;
    Side &b = sd[s];
    for (int i = 0; i < b.n; i++) if (!b.m[i].dead && def(b.m[i]).effect == FX_HARDLIGHT) b.m[i].atk += amount * std::max(1, def(b.m[i]).p1);
  }
  // "whenever this takes damage"
  void tookDamage(Minion &t) {
    int fx = def(t).effect;
    if (fx != FX_TW_DEATHSWARMER && fx != FX_TW_PIPER && fx != FX_TW_CHIMERA) return;
    int s = sideOf(t);
    if (s < 0) return;
    Side &b = sd[s];
    if (fx == FX_TW_DEATHSWARMER) {
      int v = t.sd1 ? t.sd1 : std::max(1, def(t).p1);
      undeadAttack(s, v);
    } else if (fx == FX_TW_PIPER) {
      int lim = t.sd3 ? t.sd3 : 3;
      if (t.av < lim) { t.av++; b.gemA += t.sd2 ? t.sd2 : std::max(1, def(t).p1); }
    } else {  // Chimera: a friendly minion of each type +sd1/+sd2 (golden twice)
      int a = t.sd1 ? t.sd1 : 2, h = t.sd2 ? t.sd2 : 1;
      for (int r = 0; r < std::max(1, def(t).p1); r++)
        for (int bit = 1; bit <= K_ABERRATION + K_MECH; bit <<= 1) {
          if (!(bit & (K_BEAST | K_DRAGON | K_QUILBOAR | K_MURLOC | K_UNDEAD | K_ELEMENTAL | K_NAGA | K_DEMON | K_PIRATE | K_MECH | K_ABERRATION))) continue;
          int cand[MAX_BOARD], nc = 0;
          for (int i = 0; i < b.n; i++) if (!b.m[i].dead && b.m[i].hp > 0 && (CARDS[b.m[i].card].types & bit)) cand[nc++] = i;
          if (!nc) continue;
          Minion &x = b.m[cand[rng.below(nc)]]; x.atk += a; x.hp += h; x.maxHp += h;
        }
    }
  }
  bool damage(Minion &t, int amount, Minion *src) {
    if (amount <= 0 || t.dead) return false;
    if (t.flags & DS) {
      if (--t.dsc <= 0) { t.flags &= ~DS; t.dsc = 0; dsLost(t); }
      dsPrevented(t, amount);
      return false;
    }
    t.hp -= amount;
    tookDamage(t);
    if (src && (src->flags & (POISON | VENOM))) {
      t.hp = 0;
      if (src->flags & VENOM) src->flags &= ~VENOM;
    }
    if (t.hp <= 0) { t.dead = true; if (src) t.killer = src->uid; }
    return true;
  }

  int pickTarget(Side &d) {
    int cand[MAX_BOARD], nc = 0, taunts[MAX_BOARD], nt = 0;
    for (int i = 0; i < d.n; i++) if (!(d.m[i].flags & STEALTH)) cand[nc++] = i;
    if (!nc) for (int i = 0; i < d.n; i++) cand[nc++] = i;
    for (int k = 0; k < nc; k++) {
      const Minion &x = d.m[cand[k]];
      bool taunt = (def(x).effect == FX_DEFLECTOR) ? (x.flags & DS) != 0 : (x.flags & TAUNT) != 0;  // Deflector: Taunt while it has Divine Shield
      if (taunt) taunts[nt++] = cand[k];
    }
    if (nt) return taunts[rng.below(nt)];
    return cand[rng.below(nc)];
  }

  // ---- Deity (Secret Deity / C'Thun / Y'Shaarj) ----
  // Whether an awakened Deity has to wait for the next attack sweep (mirrors the observed game behaviour)
  int deityAttackState(int s) {
    Side &b = sd[s];
    const Minion *prev = b.n ? &b.m[b.n - 1] : nullptr;
    int prevHa = prev ? prev->ha : -1;
    bool prevSummonedThisPhase = prev && prev->phase == phaseNo;
    bool cursorPassedFurtherLeft = false;
    for (int i = 0; i + 1 < b.n; i++) if (b.m[i].ha > 1) cursorPassedFurtherLeft = true;
    bool attackerHere = false, attackerDiedHere = false, rebornOwes = false;
    for (int i = 0; i < b.n; i++) if (b.m[i].uid == curAttacker) attackerHere = true;
    for (int k = 0; k < phaseDeadN[s]; k++) {
      const Minion &x = phaseDead[s][k].m;
      if (x.uid == curAttacker) attackerDiedHere = true;
      if ((x.flags & REBORN) && x.ha == 0 && curAttacker >= 0 && curAttacker != x.uid) rebornOwes = true;
    }
    bool awakenedOnOpponentAttack = curAttacker >= 0 && !attackerHere && !attackerDiedHere;
    bool sweepNotReachedPrev = prevHa <= 0 && !prevSummonedThisPhase && cursorPassedFurtherLeft && !awakenedOnOpponentAttack;
    bool leftOfPendingReborn = !prev && rebornOwes;
    if (prevHa > 1 || (prevHa == 1 && prevSummonedThisPhase) || sweepNotReachedPrev || leftOfPendingReborn) return 1;
    return 0;
  }

  void tryAwaken(int s, int order) {
    Deity &d = sd[s].deity;
    if (!d.has || d.triggered || d.remaining > 0 || sd[s].n >= MAX_BOARD) return;
    d.triggered = true;
    Minion g = fresh(d.card, std::max(0, d.atk), std::max(1, d.hp));
    g.isDeity = true;
    g.ha = deityAttackState(s);
    if (d.reborn) g.flags |= REBORN;
    if (insertAt(s, d.ifr, g) >= 0) {
      TR("awaken side %d %s %d/%d ifr %d ha %d\n", s, nm(g), g.atk, g.hp, d.ifr, g.ha);
      shiftLeftDead(s, order, 1);
      // "After this awakens": with nobody else alive it resolves at once (and has no one to give stats to);
      // otherwise it resolves at the end of the death phase (after Reborns).
      if (CARDS[d.card].effect == FX_CTHUN && sd[s].n > 1 && nPendingAwaken < 4) pendingAwaken[nPendingAwaken++] = {s, g.uid};
    }
  }

  void cthunSplit(int s, int uid) {
    Side &b = sd[s];
    int ci = -1;
    for (int i = 0; i < b.n; i++) if (b.m[i].uid == uid) ci = i;
    if (ci < 0) return;
    int others[MAX_BOARD], no = 0;
    for (int i = 0; i < b.n; i++) if (i != ci && !b.m[i].dead && b.m[i].hp > 0) others[no++] = i;
    if (!no) return;
    int mult = std::max(1, def(b.m[ci]).p1);
    auto split = [&](int total, int *share) {
      int base = total / no, rem = total - base * no;
      for (int k = 0; k < no; k++) share[k] = base;
      int left[MAX_BOARD], nl = no;
      for (int k = 0; k < no; k++) left[k] = k;
      while (rem > 0 && nl > 0) { int p = rng.below(nl); share[left[p]]++; left[p] = left[--nl]; rem--; }
    };
    int sa[MAX_BOARD], sh[MAX_BOARD];
    split(b.m[ci].atk * mult, sa);
    split(b.m[ci].hp * mult, sh);
    for (int k = 0; k < no; k++) { Minion &t = b.m[others[k]]; t.atk += sa[k]; t.hp += sh[k]; t.maxHp += sh[k]; }
    dump("cthun-split");
  }

  // attack-order state of something summoned where a minion died: copy the right neighbour's
  // (a dead minion the cursor had already passed hands over "wait for the next sweep")
  int spawnAttackState(int s, int pos, const Minion &dead) {
    Side &b = sd[s];
    if (dead.ha > 1) return 1;
    int right = pos + 1;
    return right < b.n ? b.m[right].ha : 0;
  }

  // "Give your Deity +X/+Y": the one on the board (if any) and the stored stats of the Secret Deity
  void buffDeity(int s, int a, int h) {
    Side &b = sd[s];
    for (int i = 0; i < b.n; i++) if (b.m[i].isDeity && !b.m[i].dead) { b.m[i].atk += a; b.m[i].hp += h; b.m[i].maxHp += h; break; }
    if (b.deity.has) { b.deity.atk += a; b.deity.hp += h; }
  }

  // Duos: the teammate's board as it was at the start of combat (null: none)
  const Side *teammate(int s) {
    if (!init4) return nullptr;
    const Side &t = init4[cur[s] ^ 2];
    return t.heroHp > 0 ? &t : nullptr;
  }
  // "Give your team's Deities +a/+h" (C'Thrax Wrecker)
  void teamDeity(int s, const Minion &x) {
    int a = sdv(x, 1), h = sdv(x, 2);
    buffDeity(s, a, h);
    if (mate[s]) { mateDeityA[s] += a; mateDeityH[s] += h; }
  }
  // make a minion Golden: the golden card, plus the base stats once more
  void makeGolden(Minion &x) {
    if (CARDS[x.card].golden || x.card >= (int)GOLDEN_OF.size() || GOLDEN_OF[x.card] < 0) return;
    const CardDef &c = CARDS[x.card];
    x.atk += c.baseAtk; x.hp += c.baseHp; x.maxHp += c.baseHp;
    x.card = GOLDEN_OF[x.card];
    x.flags |= CARDS[x.card].baseFlags;
  }
  // copy of a teammate's minion (Sandy, Magnanimoose)
  Minion copyOf(const Minion &m) {
    Minion c = m; c.uid = nextUid++; c.dead = false; c.imm = false; c.ha = 0; c.killer = -1; c.av = 0;
    return c;
  }

  int deathrattleTriggers(int s) {
    int n = 1;
    for (int i = 0; i < sd[s].n; i++) if (!sd[s].m[i].dead && def(sd[s].m[i]).effect == FX_TITUS) n += std::max(1, def(sd[s].m[i]).p1);
    return n;
  }

  void buffBeetles(int s, int a, int h) {
    Side &b = sd[s];
    b.beetleA += a; b.beetleH += h;
    for (int i = 0; i < b.n; i++) if (def(b.m[i]).beetle && !b.m[i].dead) { b.m[i].atk += a; b.m[i].hp += h; b.m[i].maxHp += h; }
  }

  // summon `count` copies of `token` where the dead minion was
  void summonAt(int s, Dead &d, int token, int count, int atk, int hp) {
    for (int k = 0; k < count; k++) {
      Minion x = fresh(token, atk, std::max(1, hp));
      int pos = insertAt(s, d.ifr, x);
      if (pos < 0) continue;  // board full: each further summon still counts as an excess one (Catacomb Crasher, Abomination)
      sd[s].m[pos].ha = spawnAttackState(s, pos, d.m);
      shiftLeftDead(s, d.order, 1);
      TR("summon side %d %s %d/%d\n", s, nm(x), x.atk, x.hp);
    }
  }

  bool hasAnyDeathrattle(int s, const Minion &x) {
    if (hasDrEffect(def(x).effect) || def(x).deathrattle) return true;
    if (x.ench & (E_DEFSAC | E_OFFSAC | E_GOLEM | E_FROSTLING | E_SKYDR | E_EARTH | E_MKING | E_FRAGRANT)) return true;
    if (x.rit || x.nm || x.nmG || x.asmN || x.asmG || (x.ench & E_REPLICATE)) return true;
    for (int k = 0; k < sd[s].nGained; k++) if (sd[s].gained[k].owner == x.uid) return true;  // Fish / Whirl-O-Tron / copied Deathrattles
    return false;
  }

  // after a friendly minion attacked (before the death phase)
  void afterFriendlyAttack(int s, int attackerUid) {
    Side &b = sd[s];
    int ai = indexOf(s, attackerUid);
    // the attacker's own "after this attacks"
    if (ai >= 0 && def(b.m[ai]).effect == FX_DEVOLITIONIST) {
      Side &o = sd[1 - s];
      int best = -1, nb = 0, cand[MAX_BOARD];
      for (int i = 0; i < o.n; i++) {
        if (o.m[i].dead || o.m[i].hp <= 0) continue;
        if (best < 0 || o.m[i].hp > best) { best = o.m[i].hp; nb = 0; }
        if (o.m[i].hp == best) cand[nb++] = i;
      }
      if (nb) damage(o.m[cand[rng.below(nb)]], b.m[ai].atk * std::max(1, def(b.m[ai]).p1), nullptr);
    }
    bool rallyAttacker = ai >= 0 && def(b.m[ai]).rally;
    int uids[MAX_BOARD], nu = 0;  // snapshot: Deathrattle tokens inserted below shift the board
    for (int i = 0; i < b.n; i++) if (b.m[i].uid != attackerUid) uids[nu++] = b.m[i].uid;
    for (int k = 0; k < nu; k++) {
      int xi = indexOf(s, uids[k]);
      if (xi < 0) continue;
      const Minion x = b.m[xi];
      if (def(x).effect == FX_SCORPID) buffBeetles(s, x.sd3, x.sd4);
      if (def(x).effect == FX_DEATHSTRIDER && rallyAttacker) {
        for (int loop = 0; loop < std::max(1, def(x).p1); loop++) {
          int t = -1;
          for (int k = 0; k < b.n; k++) if (!b.m[k].dead && b.m[k].hp > 0 && hasAnyDeathrattle(s, b.m[k])) { t = k; break; }
          if (t < 0) break;
          triggerDeathrattles(s, b.m[t].uid);
        }
      }
    }
  }

  // Tavern spells cast during combat: 0 = Shiny Ring (+1/+1 to all), 1 = Mighty Dragonbreath (+3/+2, again for Dragons / Divine Shield)
  void castShinyRing(int s) { castSpell(s, 0); }
  void castSpell(int s, int spell) {
    Side &b = sd[s];
    int ga = 0;  // Humon'gozz: your Tavern spells give an extra +p1/+2p1
    for (int i = 0; i < b.n; i++) if (!b.m[i].dead && def(b.m[i]).effect == FX_HUMONGOZZ) ga += std::max(1, def(b.m[i]).p1);
    if (spell == 0) {
      int a = 1 + b.spellA + ga, h = 1 + b.spellH + 2 * ga;
      for (int i = 0; i < b.n; i++) if (!b.m[i].dead) { b.m[i].atk += a; b.m[i].hp += h; b.m[i].maxHp += h; }
    } else if (spell == 3) {  // Goldrinn's Blessing: your Beasts have +1/+1 this game (wherever they are)
      int a = 1 + b.spellA + ga, h = 1 + b.spellH + 2 * ga;
      b.beastAtk += a; b.beastHp += h;
      for (int i = 0; i < b.n; i++) if (!b.m[i].dead && CARDS[b.m[i].card].beast) { b.m[i].atk += a; b.m[i].hp += h; b.m[i].maxHp += h; }
    } else if (spell == 1) {
      int a = 3 + b.spellA + ga, h = 2 + b.spellH + 2 * ga;
      for (int i = 0; i < b.n; i++) {
        Minion &x = b.m[i];
        if (x.dead || x.hp <= 0) continue;
        int rep = 1 + (CARDS[x.card].dragon ? 1 : 0) + ((x.flags & DS) ? 1 : 0);
        x.atk += a * rep; x.hp += h * rep; x.maxHp += h * rep;
      }
    }
    if (Side::Trinket *tr = trinket(s, T_RIBBON))  // Bewitched Ribbon: +v3/+v4 while in combat
      for (int i = 0; i < b.n; i++) if (!b.m[i].dead) { b.m[i].atk += tr->v[2]; b.m[i].hp += tr->v[3]; b.m[i].maxHp += tr->v[3]; }
    // "whenever you cast a Tavern spell"
    for (int i = 0; i < b.n; i++) {
      Minion &x = b.m[i];
      if (x.dead) continue;
      if (x.ench & E_SIPHON3) { x.atk += 3; x.hp += 3; x.maxHp += 3; }
      if (def(x).effect == FX_BRUISER) { x.atk += def(x).sd[0]; x.hp += def(x).sd[1]; x.maxHp += def(x).sd[1]; }
      if (x.ench & E_SIPHON2) { x.atk += 2; x.hp += 2; x.maxHp += 2; }
      if (def(x).effect == FX_HOOKTAIL) {  // your minions +sd1 Attack (golden: twice)
        int v = (x.sd1 ? x.sd1 : 1) * std::max(1, def(x).p1);
        for (int k = 0; k < b.n; k++) if (!b.m[k].dead) b.m[k].atk += v;
      }
      if (def(x).effect == FX_CZARINA) {  // your minions with Divine Shield +sd1 Attack (+Health with Czarina Portrait)
        int v = x.sd1 ? x.sd1 : 4 * std::max(1, def(x).p1);
        for (int k = 0; k < b.n; k++) if (!b.m[k].dead && (b.m[k].flags & DS)) {
          b.m[k].atk += v;
          if (b.trinketBits & 64) { b.m[k].hp += v; b.m[k].maxHp += v; }
        }
      }
      if (def(x).effect == FX_SHA) {
        int sa = x.sd1 ? x.sd1 : 3 * std::max(1, def(x).p1), sh = x.sd2 ? x.sd2 : 3 * std::max(1, def(x).p1);
        for (int k = 0; k < b.n; k++) if (!b.m[k].dead) { b.m[k].atk += sa; b.m[k].hp += sh; b.m[k].maxHp += sh; }
        if (b.deity.has) { b.deity.atk += sa; b.deity.hp += sh; }
      }
      if (def(x).effect == FX_MINDSLASHER) {
        int m = std::max(1, def(x).p1), sa = m, sh = 2 * m;
        x.atk += sa; x.hp += sh; x.maxHp += sh;
        buffDeity(s, sa, sh);
        if (b.slasherPortrait) {
          if (i > 0) { b.m[i - 1].atk += sa; b.m[i - 1].hp += sh; b.m[i - 1].maxHp += sh; }
          if (i + 1 < b.n) { b.m[i + 1].atk += sa; b.m[i + 1].hp += sh; b.m[i + 1].maxHp += sh; }
        }
      }
    }
  }

  void playGems(int s, Minion &t, int q) {
    if (q <= 0) return;
    for (int k = 0; k < q; k++) {
      int a = (1 + sd[s].gemA), h = (1 + sd[s].gemH);
      t.atk += a; t.hp += h; t.maxHp += h; t.gemsA += a; t.gemsH += h;
      // Tenacious Thorn-witch: Mission (sd1 spells left) — then your Blood Gems give an extra +sd3/+sd4 this game
      if (def(t).effect == FX_THORNWITCH && t.sd1 > 0 && --t.sd1 == 0) { sd[s].gemA += t.sd3; sd[s].gemH += t.sd4; }
      // Elder Moonbeast: whenever you cast a spell on this, your Beasts +sd1/+sd2 this game (wherever they are)
      if (def(t).effect == FX_MOONBEAST) {
        Side &b = sd[s]; int ba = sdv(t, 1), bh = sdv(t, 2);
        b.beastAtk += ba; b.beastHp += bh;
        for (int i = 0; i < b.n; i++) if (!b.m[i].dead && CARDS[b.m[i].card].beast) { b.m[i].atk += ba; b.m[i].hp += bh; b.m[i].maxHp += bh; }
      }
      if (def(t).effect == FX_ROOGUG) {  // plays Blood Gems on a different friendly minion (not another Roogug)
        Side &b = sd[s];
        int cand[MAX_BOARD], nc = 0;
        for (int i = 0; i < b.n; i++) if (b.m[i].uid != t.uid && !b.m[i].dead && def(b.m[i]).effect != FX_ROOGUG) cand[nc++] = i;
        if (nc) playGems(s, b.m[cand[rng.below(nc)]], std::max(1, def(t).p1));
      }
    }
  }

  // "Rally"-style effects: when this minion attacks (target already chosen), before damage
  void onAttack(int s, Minion &att, int targetAtk) {
    {
      Side &b = sd[s];
      const CardDef &c = def(att);
      if (c.effect == FX_GEMS_SELF) playGems(s, att, c.p1);
      if (c.effect == FX_CTHRAX) teamDeity(s, att);  // Rally: your team's Deities +sd1/+sd2
      if (c.effect == FX_VINEWEAVER) playGems(s, att, att.sd1);
      if (c.effect == FX_REFINER) { b.gemA += c.p1; b.gemH += c.p1; }
      if (c.effect == FX_BROODMOTHER) { att.flags |= DS; att.dsc = std::max(1, att.dsc); }
      if (c.effect == FX_GLIM) att.atk += att.sd1 > 0 ? att.sd1 : 2 * std::max(1, c.p1);
      if (c.effect == FX_VINDICATOR) for (int k = 0; k < std::max(1, c.p1); k++) castSpell(s, 1);
      if (c.effect == FX_BONKER) for (int i = 0; i < b.n; i++) if (b.m[i].uid != att.uid && !b.m[i].dead) playGems(s, b.m[i], c.p1);
      if (c.effect == FX_WOLFPUP) for (int i = 0; i < b.n; i++) if (b.m[i].uid != att.uid && !b.m[i].dead) { b.m[i].atk += att.sd1; b.m[i].hp += att.sd2; b.m[i].maxHp += att.sd2; }
      if (c.effect == FX_UNDERDOG) att.atk += targetAtk * std::max(1, c.p1);
      if (c.effect == FX_BLUE_WHELP) b.spellH += att.sd1;
      {
        Side::Trinket *tr;
        if (c.dragon && !(att.flags & DS) && (tr = trinket(s, T_FAERIE_SCALE)) && tr->use < (tr->v[1] ? tr->v[1] : 3)) { tr->use++; att.flags |= DS; att.dsc = std::max(1, att.dsc); }
        if (c.beast && (tr = trinket(s, T_KIBBLE))) { att.atk += tr->v[0]; tr->v[0] += tr->v[3] ? tr->v[3] : 4; }
        if (c.beast && (tr = trinket(s, T_LIONFISH))) { att.atk += tr->v[0]; att.hp += tr->v[1]; att.maxHp += tr->v[1]; }
      }
      if (c.effect == FX_TW_BONKER) for (int i = 0; i < b.n; i++) if (b.m[i].uid != att.uid && !b.m[i].dead) playGems(s, b.m[i], att.sd1 ? att.sd1 : 2);
      if (c.effect == FX_TW_SEAGLASS && att.av < (att.sd2 ? att.sd2 : 2)) {  // double (golden: triple) its stats
        att.av++;
        int m = c.p1 >= 2 ? 3 : 2, dmg = std::max(0, att.maxHp - att.hp);
        att.atk *= m; att.maxHp *= m; att.hp = att.maxHp - dmg;
      }
      if (c.effect == FX_TW_COLLECTOR) {
        int g = 0;
        for (int i = 0; i < b.n; i++) if (!b.m[i].dead && CARDS[b.m[i].card].golden) g++;
        if (g >= 4) { att.flags |= DS; att.dsc = std::max(1, att.dsc); }
      }
      if (c.effect == FX_BILE)  // Rally: other friendly Murloc(s) without it gain Venomous
        for (int t = 0; t < std::max(1, c.p1); t++) {
          int cand[MAX_BOARD], nc = 0;
          for (int i = 0; i < b.n; i++) { const Minion &x = b.m[i]; if (x.uid != att.uid && !x.dead && CARDS[x.card].murloc && !(x.flags & (VENOM | POISON))) cand[nc++] = i; }
          if (!nc) break;
          b.m[cand[rng.below(nc)]].flags |= VENOM;
        }
      if (c.effect == FX_SEAFLOOR) {  // Rally: cast Chef's Choice on the minion to the right (a card to hand)
        int i = indexOf(s, att.uid);
        if (i >= 0 && i + 1 < b.n) for (int t = 0; t < std::max(1, c.p1); t++) { addToHand(s, 1); castSpell(s, 2); }
      }
      if (c.beast)  // Cage Gnawer: whenever a friendly Beast attacks, give your Beasts +sd1/+sd2
        for (int g = 0; g < b.n; g++) {
          if (b.m[g].dead || def(b.m[g]).effect != FX_CAGE_GNAWER) continue;
          int a = b.m[g].sd1, h = b.m[g].sd2;
          for (int i = 0; i < b.n; i++) if (!b.m[i].dead && CARDS[b.m[i].card].beast) { b.m[i].atk += a; b.m[i].hp += h; b.m[i].maxHp += h; }
        }
      if (c.rally)  // Bloodsnout Warlord: whenever a friendly Rally minion attacks, play sd1 Blood Gems on all your minions
        for (int g = 0; g < b.n; g++) {
          if (b.m[g].dead || def(b.m[g]).effect != FX_BLOODSNOUT) continue;
          int q = sdv(b.m[g], 1);
          for (int i = 0; i < b.n; i++) if (!b.m[i].dead) playGems(s, b.m[i], q);
        }
      if (c.effect == FX_BATTLECRUISER && att.sd3 > 0)  // Advanced Ballistics: Rally your other minions +sd3 Attack
        for (int i = 0; i < b.n; i++) if (b.m[i].uid != att.uid && !b.m[i].dead) { b.m[i].atk += att.sd3; atkGained(b.m[i], att.sd3); }
      if (c.effect == FX_HYDRALISK) att.atk += b.heroTier * std::max(1, c.p1);  // Rally: gain Attack equal to your Tier
      for (int g = 0; g < b.n; g++)  // Void Ray: whenever a friendly minion attacks, it and this +5 (golden +10) Attack
        if (!b.m[g].dead && def(b.m[g]).effect == FX_VOIDRAY) {
          int v = 5 * std::max(1, def(b.m[g]).p1);
          att.atk += v; atkGained(att, v);
          if (b.m[g].uid != att.uid) b.m[g].atk += v;
        }
      if (c.effect == FX_CONTORTIONIST) { b.spellA += sdv(att, 1); b.spellH += sdv(att, 2); }  // Rally: Tavern spells give an extra +sd1/+sd2
      if (c.beast) {  // Timewarped Cage Gnawer: whenever another friendly Beast attacks, cast Goldrinn's Blessing (golden twice)
        int casts = 0;
        for (int g = 0; g < b.n; g++) if (b.m[g].uid != att.uid && !b.m[g].dead && def(b.m[g]).effect == FX_TW_GNAWER) casts += std::max(1, def(b.m[g]).p1);
        for (int k = 0; k < casts; k++) castSpell(s, 3);
      }
      if (c.dragon)  // Roaring Recruiter: whenever another friendly Dragon attacks, give it +sd1/+sd2
        for (int g = 0; g < b.n; g++)
          if (b.m[g].uid != att.uid && !b.m[g].dead && def(b.m[g]).effect == FX_RECRUITER) { att.atk += b.m[g].sd1; att.hp += b.m[g].sd2; att.maxHp += b.m[g].sd2; }
      // other friendly minions reacting to this attack
      for (int i = 0; i < b.n; i++) {
        const Minion &x = b.m[i];
        if (x.uid != att.uid && !x.dead && def(x).effect == FX_TUSKER) playGems(s, att, def(x).p1);
      }
    }
    if (def(att).effect == FX_SCORPID) buffBeetles(s, att.sd3, att.sd4);
    if (def(att).effect == FX_TW_NESTSWARMER) { Minion src = att; nestSwarmer(s, src, nullptr, src.uid); return; }
    if (def(att).effect == FX_MACAW) {  // Rally: trigger your left-most Deathrattle except its own (golden twice)
      int myUid = att.uid, times = std::max(1, def(att).p1);  // att may point at another minion once tokens are inserted
      for (int t = 0; t < times; t++) {
        int u = -1;
        for (int i = 0; i < sd[s].n; i++) if (!sd[s].m[i].dead && sd[s].m[i].uid != myUid && hasAnyDeathrattle(s, sd[s].m[i])) { u = sd[s].m[i].uid; break; }
        if (u < 0) break;
        triggerDeathrattles(s, u);
      }
      return;
    }
    if (def(att).effect == FX_TW_GREENSKEEPER) {  // trigger your right-most Deathrattle (Battlecries are not simulated)
      int times = std::max(1, def(att).p1);
      for (int t = 0; t < times; t++) {
        int u = -1;
        for (int i = sd[s].n - 1; i >= 0; i--) if (!sd[s].m[i].dead && hasAnyDeathrattle(s, sd[s].m[i])) { u = sd[s].m[i].uid; break; }
        if (u < 0) break;
        triggerDeathrattles(s, u);
      }
      return;
    }
    if (def(att).effect == FX_HYENA) {
      int idx = indexOf(s, att.uid);
      if (idx >= 0) {
        const CardDef &t = CARDS[def(att).p3];
        Minion x = fresh(def(att).p3, t.baseAtk, std::max(1, t.baseHp));
        insertAt(s, sd[s].n - 1 - idx, x);
      }
      return;
    }
    if (def(att).effect == FX_BAT) {
      Side &b = sd[s];
      int idx = -1;
      for (int i = 0; i < b.n; i++) if (b.m[i].uid == att.uid) idx = i;
      if (idx < 0) return;
      const CardDef &c = def(att);
      int ifr = b.n - 1 - idx;  // summoned to its left
      int a = att.sd1, h = att.sd2;
      for (int k = 0; k < c.p4; k++) {
        Minion x = fresh(c.p3, a, std::max(1, h));
        if (insertAt(s, ifr, x) < 0) break;
        TR("rally summon side %d %s %d/%d\n", s, nm(x), x.atk, x.hp);
      }
    }
  }

  // "whenever this is attacked" effects of the defending minion
  void onAttacked(int ds, int defUid) {
    Side &b = sd[ds];
    int di = indexOf(ds, defUid);
    if (di < 0) return;
    int fx = def(b.m[di]).effect, m = std::max(1, def(b.m[di]).p1);
    if (b.m[di].flags & TAUNT)  // Wandering Treant: a friendly Taunt minion is attacked -> your minions +1/+1 (golden +2/+2)
      for (int g = 0; g < b.n; g++) {
        if (b.m[g].dead || def(b.m[g]).effect != FX_TREANT) continue;
        int v = std::max(1, def(b.m[g]).p1);
        for (int i = 0; i < b.n; i++) if (!b.m[i].dead) { b.m[i].atk += v; b.m[i].hp += v; b.m[i].maxHp += v; atkGained(b.m[i], v); }
      }
    if (fx == FX_NAPPER) addToHand(ds, m);
    if (fx == FX_DEFENSE_MECH) {  // give a different (golden: 2 different) friendly minion(s) Divine Shield
      int cand[MAX_BOARD], nc = 0;
      for (int i = 0; i < b.n; i++) if (i != di && !b.m[i].dead && b.m[i].hp > 0) cand[nc++] = b.m[i].uid;
      for (int t = 0; t < m && nc; t++) {
        int q = rng.below(nc), j = indexOf(ds, cand[q]);
        cand[q] = cand[--nc];
        if (j >= 0) gainKw(ds, b.m[j], DS);
      }
    }
  }
  // secrets of the defending side when one of its minions is attacked (before damage)
  void onBeingAttacked(int ds, int defUid) {
    Side &b = sd[ds];
    for (int k = 0; k < b.nSecrets; k++) {
      int code = b.secrets[k];
      if (code == 0 || code >= 8) continue;
      int di = indexOf(ds, defUid);
      if (di < 0) return;
      if (code == 1) {
        if (!(b.m[di].flags & DS)) { b.m[di].flags |= DS; b.m[di].dsc = 1; b.secrets[k] = 0; }
        continue;
      }
      if (b.n >= MAX_BOARD) continue;
      b.secrets[k] = 0;
      if (code == 2 || code == 3 || code == 4) {  // a copy of the attacked minion, to its left
        Minion c = b.m[di];
        c.uid = nextUid++; c.dead = false; c.imm = false;
        if (code != 4) { c.atk = 3; c.hp = 3; c.maxHp = 3; }
        if (code != 2) c.ha = b.m[di].ha; else c.ha = 0;
        insertAt(ds, b.n - 1 - di, c, false);
      } else if (code == 5 && SNAKE_CARD >= 0) {
        for (int t = 0; t < 3 && b.n < MAX_BOARD; t++) insertAt(ds, 0, fresh(SNAKE_CARD, CARDS[SNAKE_CARD].baseAtk, CARDS[SNAKE_CARD].baseHp));
      } else if ((code == 6 || code == 7) && COBRA_CARD >= 0) {
        Minion x = fresh(COBRA_CARD, CARDS[COBRA_CARD].baseAtk, CARDS[COBRA_CARD].baseHp);
        if (code == 7) x.flags |= REBORN;
        insertAt(ds, 0, x);
      }
    }
  }

  // ---- start of combat ----
  int indexOf(int s, int uid) { for (int i = 0; i < sd[s].n; i++) if (sd[s].m[i].uid == uid) return i; return -1; }

  bool hasSoc(const Minion &x) {
    int fx = def(x).effect;
    return (x.ench & SOC_ENCH) || fx == FX_RUNIC || fx == FX_BROODMOTHER || fx == FX_SYNTHESIZER || fx == FX_DIREMUCK || fx == FX_HUMMINGBIRD || fx == FX_HOPEBRINGER || fx == FX_UVA || fx == FX_PROMO_DRAKE || fx == FX_SALVAGER || fx == FX_AMBER || fx == FX_BOOM || fx == FX_CHORAL || fx == FX_COSTUME
        || fx == FX_TW_DRAGONLING || fx == FX_TW_RAGNAROS || fx == FX_TW_REDWHELP || fx == FX_TW_CHAMELEON || fx == FX_TW_MRRRGLR
        || fx == FX_TW_IMMORTAL || fx == FX_TW_WHIRLOTRON || fx == FX_TW_HAWKSTRIDER || fx == FX_TW_STONEDRAKE || fx == FX_TW_HAG || fx == FX_TW_MYTHRAX
        || fx == FX_BUBBLEBOT || fx == FX_EYE_GORATH || fx == FX_MANTID || fx == FX_EVOKER
        || (fx == FX_BATTLECRUISER && x.sd1 > 0) || fx == FX_ZERGLING || fx == FX_ULTRALISK
        || fx == FX_TAGGAWAG || fx == FX_SANDY;
  }

  // Timewarped Start of Combat effects; returns true when the minion is gone
  bool twSoc(int s, int uid) {
    Side &b = sd[s];
    int i = indexOf(s, uid);
    if (i < 0) return true;
    int fx = def(b.m[i]).effect, p1 = std::max(1, def(b.m[i]).p1);
    auto buff = [&](Minion &x, int a, int h) { x.atk += a; x.hp += h; x.maxHp += h; };
    if (fx == FX_TW_DRAGONLING) {
      int v = b.heroTier * p1;
      for (int k = i - 1; k <= i + 1; k++) if (k >= 0 && k < b.n && !b.m[k].dead) buff(b.m[k], v, v);
    } else if (fx == FX_TW_RAGNAROS) {
      Side &o = sd[1 - s];
      int best = -1, nb = 0;
      for (int k = 0; k < o.n; k++) if (!o.m[k].dead && o.m[k].hp > 0) {
        if (best < 0 || o.m[k].hp > o.m[best].hp) { best = k; nb = 1; }
        else if (o.m[k].hp == o.m[best].hp && rng.below(++nb) == 0) best = k;
      }
      if (best >= 0) damage(o.m[best], b.m[i].atk * p1, nullptr);
    } else if (fx == FX_TW_REDWHELP) {
      Side &o = sd[1 - s];
      int cand[MAX_BOARD], nc = 0;
      for (int k = 0; k < o.n; k++) if (!o.m[k].dead && o.m[k].hp > 0) cand[nc++] = k;
      int v = b.m[i].sd1 ? b.m[i].sd1 : 3;
      for (int t = 0; t < 2 * p1 && nc; t++) { int q = rng.below(nc); damage(o.m[cand[q]], v, nullptr); cand[q] = cand[--nc]; }
    } else if (fx == FX_TW_CHAMELEON) {
      if (i > 0 && !b.m[i - 1].dead) {
        Minion c = b.m[i - 1];
        c.uid = b.m[i].uid; c.ha = b.m[i].ha; c.phase = b.m[i].phase; c.imm = b.m[i].imm; c.av = 0;
        if (p1 >= 2) { int dmg = std::max(0, c.maxHp - c.hp); c.atk *= 2; c.maxHp *= 2; c.hp = c.maxHp - dmg; }  // golden copy (approximation)
        b.m[i] = c;
        return false;
      }
    } else if (fx == FX_TW_MRRRGLR) {
      for (int k : {i - 1, i + 1}) if (k >= 0 && k < b.n && !b.m[k].dead && CARDS[b.m[k].card].murloc) buff(b.m[k], p1 * b.handSumA, p1 * b.handSumH);
    } else if (fx == FX_TW_IMMORTAL) {
      int a = 0, h = 0;
      for (int k : {i - 1, i + 1}) if (k >= 0 && k < b.n && !b.m[k].dead) { a += b.m[k].atk; h += b.m[k].hp; }
      buff(b.m[i], a * p1, h * p1);
    } else if (fx == FX_TW_STONEDRAKE) {
      buff(b.m[i], sdv(b.m[i], 1) * p1, sdv(b.m[i], 2) * p1);
    } else if (fx == FX_TW_HAG) {
      for (int k : {i + 1, p1 >= 2 ? i - 1 : -1}) if (k >= 0 && k < b.n && !b.m[k].dead && CARDS[b.m[k].card].undead) { b.m[k].flags |= REBORN; b.m[k].ench |= E_PERSIST; }
    } else if (fx == FX_TW_MYTHRAX) {
      int idx[MAX_BOARD], ni = 0;
      for (int k = 0; k < b.n; k++) if (k != i && !b.m[k].dead && def(b.m[k]).effect != FX_TW_MYTHRAX && CARDS[b.m[k].card].types) idx[ni++] = k;
      for (int k = ni - 1; k > 0; k--) { int j = rng.below(k + 1); std::swap(idx[k], idx[j]); }
      int used = 0, got = 0, a = 0, h = 0;
      for (int k = 0; k < ni && got < 3; k++) {  // single-type minions first would be smarter; random order is close enough
        int t = CARDS[b.m[idx[k]].card].types;
        int free = t & ~used;
        if (!free) continue;
        used |= free & -free; got++;
        a += b.m[idx[k]].atk; h += b.m[idx[k]].hp;
      }
      buff(b.m[i], a * p1, h * p1);
    } else if (fx == FX_TW_WHIRLOTRON) {  // copy the two left-most Deathrattles (gained, like a Fish)
      int got = 0;
      for (int k = 0; k < b.n && got < 2; k++) {
        const Minion &x = b.m[k];
        if (x.dead || def(x).effect == FX_TW_WHIRLOTRON) continue;
        if (CARDS[x.card].deathrattle || hasDrEffect(def(x).effect)) {
          got++;
          for (int c = 0; c < p1 && b.nGained < MAX_GAINED; c++) b.gained[b.nGained++] = {uid, x.card, x.sd1, x.sd2, x.sd3, x.sd4};
        }
        const int encs[3][2] = {{E_DEFSAC, GAINED_DEFSAC}, {E_OFFSAC, GAINED_OFFSAC}, {E_GOLEM, GAINED_GOLEM}};
        for (auto &e : encs) if (got < 2 && (x.ench & e[0])) {
          got++;
          for (int c = 0; c < p1 && b.nGained < MAX_GAINED; c++) b.gained[b.nGained++] = {uid, e[1], 0, 0, 0, 0};
        }
      }
    } else if (fx == FX_BUBBLEBOT) {  // adjacent minions get Divine Shield; ones that have it take sd1 more hits to break
      int extra = sdv(b.m[i], 1);
      int nb[2] = {i > 0 ? b.m[i - 1].uid : -1, i + 1 < b.n ? b.m[i + 1].uid : -1};
      for (int u : nb) {
        int k = u < 0 ? -1 : indexOf(s, u);
        if (k < 0 || b.m[k].dead) continue;
        if (b.m[k].flags & DS) b.m[k].dsc += extra; else gainKw(s, b.m[k], DS);
      }
    } else if (fx == FX_BATTLECRUISER) {  // Yamato Cannon: sd1 damage to the highest-Health enemy, sd2 times (Missile Pod)
      Side &o = sd[1 - s];
      for (int r = 0; r < std::max(1, b.m[i].sd2); r++) {
        int best = -1, nb = 0;
        for (int k = 0; k < o.n; k++) if (!o.m[k].dead && o.m[k].hp > 0) {
          if (best < 0 || o.m[k].maxHp > o.m[best].maxHp) { best = k; nb = 1; }
          else if (o.m[k].maxHp == o.m[best].maxHp && rng.below(++nb) == 0) best = k;
        }
        if (best >= 0) damage(o.m[best], b.m[i].sd1, nullptr);
      }
    } else if (fx == FX_ZERGLING) {  // summon a copy (golden: 2) of this to its right
      for (int r = 0; r < p1; r++) {
        int j = indexOf(s, uid);
        if (j < 0 || b.n >= MAX_BOARD) break;
        Minion c = b.m[j]; c.uid = nextUid++; c.ha = 0; c.imm = false;
        insertAt(s, b.n - 1 - j, c, false);
      }
    } else if (fx == FX_ULTRALISK) {  // double (golden: triple) its stats
      int mm = p1 >= 2 ? 3 : 2, dmg = std::max(0, b.m[i].maxHp - b.m[i].hp);
      b.m[i].atk *= mm; b.m[i].maxHp *= mm; b.m[i].hp = b.m[i].maxHp - dmg;
    } else if (fx == FX_EVOKER) {  // your Dragons +sd1/+sd2
      int a = sdv(b.m[i], 1), h = sdv(b.m[i], 2);
      for (int k = 0; k < b.n; k++) if (!b.m[k].dead && CARDS[b.m[k].card].dragon) buff(b.m[k], a, h);
    } else if (fx == FX_MANTID) {  // for each of your minion types: +sd1/+sd2 and a random Bonus Keyword (golden twice)
      int used = 0, alls = 0;
      for (int k = 0; k < b.n; k++) if (!b.m[k].dead) { int t = CARDS[b.m[k].card].types; if (t == (K_BEAST | K_DRAGON | K_QUILBOAR | K_MURLOC | K_UNDEAD | K_ELEMENTAL | K_NAGA | K_DEMON | K_PIRATE | K_MECH | K_ABERRATION)) alls++; else used |= t; }
      int types = __builtin_popcount(used) + alls;
      types = std::min(types, 11);
      int a = sdv(b.m[i], 1), h = sdv(b.m[i], 2);
      for (int r = 0; r < p1; r++) for (int t = 0; t < types; t++) {
        buff(b.m[i], a, h);
        const uint32_t pool[6] = {TAUNT, DS, VENOM, WINDFURY, REBORN, RESILIENT};
        uint32_t c[6]; int nc = 0;
        for (uint32_t k : pool) if (!(b.m[i].flags & k)) c[nc++] = k;
        if (nc) gainKw(s, b.m[i], c[rng.below(nc)]);
      }
    } else if (fx == FX_EYE_GORATH) {  // gain the stats of your Deity (golden: double)
      int a = -1, h = -1;
      for (int k = 0; k < b.n; k++) if (b.m[k].isDeity && !b.m[k].dead) { a = b.m[k].atk; h = b.m[k].hp; }
      if (a < 0 && b.deity.has) { a = b.deity.atk; h = std::max(1, b.deity.hp); }
      if (a >= 0) buff(b.m[i], a * p1, h * p1);
    } else if (fx == FX_TW_HAWKSTRIDER) {
      for (int t = 0; t < p1; t++) {
        int uids[MAX_BOARD], nu = 0;
        for (int k = 0; k < b.n; k++) uids[nu++] = b.m[k].uid;
        for (int k = 0; k < nu; k++) triggerDeathrattles(s, uids[k]);
      }
    }
    return indexOf(s, uid) < 0;
  }

  void heroSoc(int s, const Side::HeroX &h) {
    Side &b = sd[s], &o = sd[1 - s];
    auto ds = [&](Minion &x) { x.flags |= DS; x.dsc = std::max(1, x.dsc); };
    auto randomEnemies = [&](int n, int dmg) {
      int cand[MAX_BOARD], nc = 0;
      for (int k = 0; k < o.n; k++) if (!o.m[k].dead && o.m[k].hp > 0) cand[nc++] = k;
      for (int t = 0; t < n && nc; t++) { int q = rng.below(nc); damage(o.m[cand[q]], dmg, nullptr); cand[q] = cand[--nc]; }
    };
    auto alive = [&](Side &x, int k) { return !x.m[k].dead && x.m[k].hp > 0; };
    switch (h.fx) {
      case HP_DIE_INSECTS: if (h.used) randomEnemies(2, 8); break;
      case HP_CANNONS: if (h.used) randomEnemies(2, 4); break;
      case HP_NEFARIOUS: if (h.used) for (int k = 0; k < o.n; k++) if (alive(o, k)) damage(o.m[k], 1, nullptr); break;
      case HP_LIGHTNING: if (h.used) randomEnemies(5, 1); break;
      case HP_ALL_BURN: for (int q = 0; q < 2; q++) for (int k = 0; k < sd[q].n; k++) sd[q].m[k].atk += 2; break;
      case HP_SWATTING: if (b.n) { b.m[0].flags |= WINDFURY | TAUNT; ds(b.m[0]); } break;
      case HP_WATER: if (h.used) for (int k = b.n - 1; k >= 0; k--) if (alive(b, k)) { b.m[k].flags |= TAUNT; ds(b.m[k]); break; } break;
      case HP_EARTH:
        if (h.used) {
          int cand[MAX_BOARD], nc = 0;
          for (int k = 0; k < b.n; k++) if (alive(b, k)) cand[nc++] = k;
          for (int t = 0; t < 4 && nc; t++) { int q = rng.below(nc); b.m[cand[q]].ench |= E_EARTH; cand[q] = cand[--nc]; }
        }
        break;
      case HP_MURLOC_KING: if (h.used) for (int k = 0; k < b.n; k++) b.m[k].ench |= E_MKING; break;
      case HP_FRAGRANT: {
        int lo = -1, nl = 0;
        for (int k = 0; k < b.n; k++) if (alive(b, k)) {
          if (lo < 0 || b.m[k].atk < b.m[lo].atk) { lo = k; nl = 1; }
          else if (b.m[k].atk == b.m[lo].atk && rng.below(++nl) == 0) lo = k;
        }
        if (lo >= 0) b.m[lo].ench |= E_FRAGRANT;
        break;
      }
      case HP_WAX:  // Queen Wagtoggle's Wax Warband: passive Start of Combat (never "used"); p3 = the current +X/+X
        {
          int v = h.p3 > 0 ? h.p3 : 1;
          for (int bit = 1; bit <= K_MECH; bit <<= 1) {
            if (!(bit & (K_BEAST | K_DRAGON | K_QUILBOAR | K_MURLOC | K_UNDEAD | K_ELEMENTAL | K_NAGA | K_DEMON | K_PIRATE | K_MECH | K_ABERRATION))) continue;
            int cand[MAX_BOARD], nc = 0;
            for (int k = 0; k < b.n; k++) if (alive(b, k) && (CARDS[b.m[k].card].types & bit)) cand[nc++] = k;
            if (nc) { Minion &x = b.m[cand[rng.below(nc)]]; x.atk += v; x.hp += v; x.maxHp += v; }
          }
        }
        break;
      case HP_AIM_LEFT: case HP_AIM_RIGHT: case HP_AIM_LOW: case HP_AIM_HIGH: {
        int dmg = h.p2 > 0 ? h.p2 : 1, t = -1;
        for (int k = 0; k < o.n; k++) {
          if (!alive(o, k)) continue;
          if (h.fx == HP_AIM_LEFT) { t = k; break; }
          if (h.fx == HP_AIM_RIGHT) t = k;
          if (h.fx == HP_AIM_LOW && (t < 0 || o.m[k].hp < o.m[t].hp)) t = k;
          if (h.fx == HP_AIM_HIGH && (t < 0 || o.m[k].hp > o.m[t].hp)) t = k;
        }
        if (t >= 0) damage(o.m[t], dmg, nullptr);
        break;
      }
      default: break;
    }
  }

  void minionSoc(int s, int uid) {
    int i = indexOf(s, uid);
    if (i < 0) return;
    Side &b = sd[s];
    if (def(b.m[i]).effect == FX_SANDY) {  // transform into a copy (golden: golden copy) of the teammate's highest-Health minion
      const Side *t = teammate(s);
      if (!t || !t->n) return;
      int best = -1, nb = 0;
      for (int j = 0; j < t->n; j++) {
        if (best < 0 || t->m[j].hp > t->m[best].hp) { best = j; nb = 1; }
        else if (t->m[j].hp == t->m[best].hp && rng.below(++nb) == 0) best = j;
      }
      bool gold = def(b.m[i]).p1 >= 2;
      int ha = b.m[i].ha;
      b.m[i] = copyOf(t->m[best]); b.m[i].ha = ha;
      if (gold) makeGolden(b.m[i]);
      return;
    }
    if (def(b.m[i]).effect == FX_TAGGAWAG) {  // 4 minions of different types: gain the highest Attack and Health (golden x2)
      // types matched one per minion (a minion of several types covers one of them)
      int match[16]; for (int &x : match) x = -1;
      std::function<bool(int, unsigned &)> aug = [&](int mi, unsigned &seen) {
        unsigned ty = CARDS[b.m[mi].card].types;
        for (int t = 0; t < 16; t++) if ((ty >> t & 1) && !(seen >> t & 1)) {
          seen |= 1u << t;
          if (match[t] < 0 || aug(match[t], seen)) { match[t] = mi; return true; }
        }
        return false;
      };
      int nt = 0;
      for (int j = 0; j < b.n; j++) if (!b.m[j].dead) { unsigned seen = 0; if (aug(j, seen)) nt++; }
      if (nt < 4) return;
      int ha = 0, hh = 0;
      for (int j = 0; j < b.n; j++) if (!b.m[j].dead) { ha = std::max(ha, b.m[j].atk); hh = std::max(hh, b.m[j].hp); }
      int m = std::max(1, def(b.m[i]).p1);
      b.m[i].atk += ha * m; b.m[i].hp += hh * m; b.m[i].maxHp += hh * m;
      return;
    }
    if (def(b.m[i]).effect == FX_BROODMOTHER) {  // attack immediately (attack order is left as it was)
      int keep = b.m[i].ha;
      for (int k = 0; k < std::max(1, def(b.m[i]).p1); k++) {
        int j = indexOf(s, uid);
        if (j < 0 || sd[1 - s].n == 0 || sd[s].m[j].hp <= 0) break;
        strike(s, uid);
      }
      int j = indexOf(s, uid);
      if (j >= 0) sd[s].m[j].ha = keep;
      return;
    }
    if (def(b.m[i]).effect == FX_HUMMINGBIRD) {
      int x = std::max(1, def(b.m[i]).p1);
      b.beastAtk += x;
      for (int k = 0; k < b.n; k++) if (!b.m[k].dead && CARDS[b.m[k].card].beast) b.m[k].atk += x;
    }
    if (def(b.m[i]).effect == FX_DIREMUCK && b.nPend < 4) {
      bool anyHand = false;
      for (int k = 0; k < b.nHand; k++) if (!b.handUsed[k] && CARDS[b.hand[k].card].murloc) anyHand = true;
      b.pend[b.nPend++] = {uid, std::max(1, def(b.m[i]).p1), b.n >= MAX_BOARD || !anyHand};
    }
    if (def(b.m[i]).effect == FX_HOPEBRINGER) {
      int a = b.m[i].sd1, h = b.m[i].sd2;
      for (int k = 0; k < b.n; k++) if (!b.m[k].dead) { b.m[k].atk += a; b.m[k].hp += h; b.m[k].maxHp += h; }
    }
    if (def(b.m[i]).effect == FX_SALVAGER) {  // destroy the minion to the left (golden: both neighbours), remember exact copies
      int nb[2], nn = 0;
      if (i > 0) nb[nn++] = i - 1;
      if (def(b.m[i]).p1 >= 2 && i + 1 < b.n) nb[nn++] = i + 1;
      for (int k = 0; k < nn; k++) {
        Minion &t = b.m[nb[k]];
        if (t.dead || def(t).effect == FX_SALVAGER) continue;
        if (b.nSalv < 8) b.salv[b.nSalv++] = {uid, t};
        t.dead = true;
      }
    }
    if (twSoc(s, uid)) { processDeaths(); return; }
    i = indexOf(s, uid);
    if (i < 0) { processDeaths(); return; }
    if (def(b.m[i]).effect == FX_BOOM) {  // sd1 damage to all other minions (golden: twice)
      int v = b.m[i].sd1 ? b.m[i].sd1 : 3;
      for (int t = 0; t < std::max(1, def(b.m[i]).p1); t++)
        for (int q = 0; q < 2; q++) for (int k = 0; k < sd[q].n; k++) { Minion &x = sd[q].m[k]; if (x.uid != uid && !x.dead) damage(x, v, nullptr); }
      i = indexOf(s, uid);
      if (i < 0) { processDeaths(); return; }
    }
    if (def(b.m[i]).effect == FX_CHORAL) {  // gain the stats of the minions in your hand (golden: twice)
      int m = std::max(1, def(b.m[i]).p1);
      b.m[i].atk += m * b.handSumA; b.m[i].hp += m * b.handSumH; b.m[i].maxHp += m * b.handSumH;
    }
    if (def(b.m[i]).effect == FX_COSTUME) b.m[i].atk += std::max(1, def(b.m[i]).p1) * b.handMaxA;
    if (def(b.m[i]).effect == FX_AMBER) {  // another (golden: two other) friendly Dragon(s) +sd1/+sd2 and Divine Shield; prefers ones without it
      int a = b.m[i].sd1, h = b.m[i].sd2;
      int used[MAX_BOARD], nu = 0;
      for (int t = 0; t < std::max(1, def(b.m[i]).p1); t++) {
        int c1[MAX_BOARD], n1 = 0, c2[MAX_BOARD], n2 = 0;
        for (int k = 0; k < b.n; k++) {
          if (k == i || b.m[k].dead || !def(b.m[k]).dragon) continue;
          bool u = false; for (int q = 0; q < nu; q++) if (used[q] == b.m[k].uid) u = true;
          if (u) continue;
          c2[n2++] = k; if (!(b.m[k].flags & DS)) c1[n1++] = k;
        }
        int k = n1 ? c1[rng.below(n1)] : n2 ? c2[rng.below(n2)] : -1;
        if (k < 0) break;
        Minion &x = b.m[k];
        x.atk += a; x.hp += h; x.maxHp += h; x.flags |= DS; x.dsc = std::max(1, x.dsc);
        used[nu++] = x.uid;
      }
    }
    if (def(b.m[i]).effect == FX_PROMO_DRAKE) {  // your minions +sd4/+sd4
      int v = b.m[i].sd4;
      for (int k = 0; k < b.n; k++) if (!b.m[k].dead) { b.m[k].atk += v; b.m[k].hp += v; b.m[k].maxHp += v; }
    }
    if (def(b.m[i]).effect == FX_UVA) {
      int a = b.m[i].sd1, h = b.m[i].sd2;
      for (int k = 0; k < b.n; k++) if (k != i && !b.m[k].dead && def(b.m[k]).elemental) { b.m[k].atk += a; b.m[k].hp += h; b.m[k].maxHp += h; }
    }
    if (def(b.m[i]).effect == FX_SYNTHESIZER) {
      int v = std::max(1, def(b.m[i]).p1);
      for (int k = 0; k < b.n; k++) if (k != i && !b.m[k].dead && def(b.m[k]).dragon) { b.m[k].atk += v; b.m[k].hp += v; b.m[k].maxHp += v; }
    }
    if (def(b.m[i]).effect == FX_RUNIC) {
      for (int k = 0; k < std::max(1, def(b.m[i]).p1); k++) castShinyRing(s);
    }
    if (b.m[i].ench & E_TRANSC) {  // triple stats (damage already taken stays)
      int dmg = std::max(0, b.m[i].maxHp - b.m[i].hp);
      b.m[i].atk *= 3; b.m[i].maxHp *= 3; b.m[i].hp = b.m[i].maxHp - dmg;
    }
    if (b.m[i].ench & E_WORSHIP) {  // gain the stats of your Deity (awake or stored)
      int a = -1, h = -1;
      for (int k = 0; k < b.n; k++) if (b.m[k].isDeity && !b.m[k].dead) { a = b.m[k].atk; h = b.m[k].hp; }
      if (a < 0 && b.deity.has) { a = b.deity.atk; h = std::max(1, b.deity.hp); }
      if (a >= 0) { b.m[i].atk += a; b.m[i].hp += h; b.m[i].maxHp += h; }
    }
    if (b.m[i].ench & E_ADMIRATION) { if (i > 0) b.m[i].atk += b.m[i - 1].atk; }
    if (b.m[i].ench & E_HOSTILITY) { b.m[i].atk *= 2; }
    if (b.m[i].ench & E_RESIST) {
      int dmg = std::max(0, b.m[i].maxHp - b.m[i].hp);
      b.m[i].maxHp *= 2; b.m[i].hp = b.m[i].maxHp - dmg;
    }
    if ((b.m[i].ench & E_DOPPEL) && b.n < MAX_BOARD) {  // summon a copy of this (to its left)
      Minion c = b.m[i];
      c.uid = nextUid++; c.ha = 0;
      insertAt(s, b.n - 1 - i, c, false);  // a copy already carries the aura
      i = indexOf(s, uid);
    }
    if (b.m[i].ench & E_JAWS) triggerDeathrattles(s, uid);
    processDeaths();
  }

  // "when you have space" summons (Boon of Beetles), after the start of combat and after every death phase
  bool socDone = false;
  void summonWhenSpace() {
    if (!socDone) return;
    int first = rng.below(2);
    for (int t = 0; t < 2; t++) {
      int s = t == 0 ? first : 1 - first;
      Side &b = sd[s];
      if ((b.heroFx == HP_FROSTWOLF || (b.heroFx == HP_STORMPIKE && !b.heroUsed)) && TURN >= 7 && !b.frostDone && b.n < MAX_BOARD && b.n > 0) {
        b.frostDone = true;
        int best = -1, nb = 0, cand[MAX_BOARD];
        bool byHp = b.heroFx == HP_STORMPIKE;  // Stormpike Strength: highest Health; Frostwolf Fervor: highest Attack
        for (int i = 0; i < b.n; i++) {
          if (b.m[i].dead || b.m[i].hp <= 0) continue;
          int v = byHp ? b.m[i].hp : b.m[i].atk;
          if (best < 0 || v > best) { best = v; nb = 0; }
          if (v == best) cand[nb++] = i;
        }
        if (nb) {
          int ti = cand[rng.below(nb)];
          Minion c = b.m[ti];
          c.uid = nextUid++; c.imm = false;
          int ha = b.m[ti].ha > 1 ? 1 : (ti + 1 < b.n ? b.m[ti + 1].ha : 0);
          int pos = insertAt(s, b.n - 1 - ti, c, false);
          if (pos >= 0) b.m[pos].ha = ha;
        }
      }
      for (int p = 0; p < b.nPend; p++) {  // Diremuck Forager: the highest-Attack Murloc in hand
        Side::Pending &pe = b.pend[p];
        while (pe.remaining > 0 && b.n < MAX_BOARD) {
          int hi = -1;
          for (int k = 0; k < b.nHand; k++)
            if (!b.handUsed[k] && CARDS[b.hand[k].card].murloc && (hi < 0 || b.hand[k].atk > b.hand[hi].atk)) hi = k;
          if (hi < 0) { pe.remaining = 0; break; }
          b.handUsed[hi] = true; if (b.handN > 0) b.handN--;
          Minion x = fresh(b.hand[hi].card, b.hand[hi].atk, std::max(1, b.hand[hi].hp));
          x.flags = b.hand[hi].flags; x.iflags = x.flags;
          int fi = indexOf(s, pe.foragerUid);
          insertAt(s, (pe.right || fi < 0) ? 0 : b.n - 1 - fi, x);
          pe.remaining--;
        }
        if (b.n >= MAX_BOARD && pe.remaining > 0) pe.right = true;
      }
      if (b.nFerment > 0 && b.n == 0) {  // after your last minion died: resummon the Soul Fermenter minions
        for (int k = 0; k < b.nFerment; k++) {
          Minion c = b.ferment[k];
          c.uid = nextUid++; c.dead = false; c.ha = 0; c.imm = false; c.killer = -1;
          insertAt(s, 0, c, false);
        }
        b.nFerment = 0;
      }
      if (b.teronPending && b.n < MAX_BOARD) {
        b.teronPending = false;
        Minion c = b.teronCopy;
        c.uid = nextUid++; c.dead = false; c.ha = 0; c.imm = false; c.killer = -1;
        insertAt(s, 0, c, false);
      }
      if (b.heroFx == HP_TENTACULAR && !b.heroUsed && !b.tentacleDone && b.n < MAX_BOARD && TENTACLE_CARD >= 0) {
        b.tentacleDone = true;  // once per combat: a Taunt Tentacle on the right
        int v = std::max(1, b.heroP1);
        insertAt(s, 0, fresh(TENTACLE_CARD, v, v));
      }
      if (b.lnlReady && b.n < MAX_BOARD) {  // Lock and Load fires once
        b.lnlReady = false;
        Minion x = fresh(b.lnl.card, b.lnl.atk, std::max(1, b.lnl.hp));
        x.flags = b.lnl.flags; x.iflags = b.lnl.flags;
        int pos = insertAt(s, 0, x);
        if (pos >= 0 && nImm[s] < 8) immQ[s][nImm[s]++] = b.m[pos].uid;  // it attacks immediately
      }
      for (int i = 0; i < b.n && b.n < MAX_BOARD; i++) {  // Prototype Builder: once per combat when there is space, an Ancestral Automaton with its Bonus Keywords
        Minion &pb = b.m[i];
        if (pb.dead || pb.hp <= 0 || def(pb).effect != FX_PROTO_BUILDER || pb.av) continue;
        pb.av = 1;
        int tk = def(pb).p3, myUid = pb.uid;
        uint32_t kw = pb.flags & BONUS_KW;
        int pos = insertAt(s, b.n - 1 - i, fresh(tk, CARDS[tk].baseAtk, std::max(1, CARDS[tk].baseHp)));
        if (pos >= 0) {
          b.m[pos].flags |= kw; b.m[pos].iflags = b.m[pos].flags;
          if (kw & DS) b.m[pos].dsc = 1;
        }
        i = indexOf(s, myUid);
        if (i < 0) break;
      }
      while (b.boonLeft > 0 && b.n < MAX_BOARD && BEETLE_CARD >= 0) {
        Minion x = fresh(BEETLE_CARD, b.boonA + b.beetleA, std::max(1, b.boonH + b.beetleH));
        x.flags |= TAUNT;
        insertAt(s, 0, x);
        b.boonLeft--;
      }
    }
  }

  void startOfCombat(int &attacker) {
    int n0 = sd[0].n, n1 = sd[1].n;
    // trinkets
    for (int s = 0; s < 2; s++) {
      if (!(socMask >> s & 1)) continue;
      Side &b = sd[s];
      for (int k = 0; k < b.nTrk; k++) {
        const Side::Trinket &t = b.trk[k];
        auto ds = [&](Minion &x) { x.flags |= DS; x.dsc = std::max(1, x.dsc); };
        int L = -1, R = -1;
        switch (t.code) {
          case T_ETERNAL_SOC: for (int i = 0; i < b.n; i++) if (def(b.m[i]).effect == FX_ETERNAL_KNIGHT) b.m[i].flags |= TAUNT | REBORN; break;
          case T_HOLY_MALLET: if (b.n) { ds(b.m[0]); ds(b.m[b.n - 1]); } break;
          case T_ANVIL: for (int i = 0; i < b.n; i++) if (!CARDS[b.m[i].card].types) { int dmg = std::max(0, b.m[i].maxHp - b.m[i].hp); b.m[i].atk *= 3; b.m[i].maxHp *= 3; b.m[i].hp = b.m[i].maxHp - dmg; } break;
          case T_TIMEPIECE: for (int i = 0; i < b.n; i++) { int v = b.m[i].atk / 2; b.m[i].hp += v; b.m[i].maxHp += v; } break;
          case T_INCENSE:
            for (int i = 0; i < b.n; i++) if (CARDS[b.m[i].card].undead) { if (L < 0) L = i; R = i; }
            if (L >= 0) { b.m[L].flags |= REBORN; b.m[R].flags |= REBORN; }
            break;
          case T_PROT_RING: {
            int cand[MAX_BOARD], nc = 0;
            for (int i = 0; i < b.n; i++) if (CARDS[b.m[i].card].pirate) cand[nc++] = i;
            for (int q = 0; q < (t.v[0] ? t.v[0] : 4) && nc; q++) { int p = rng.below(nc); ds(b.m[cand[p]]); cand[p] = cand[--nc]; }
            break;
          }
          case T_FANG:
            b.beastAtk += t.v[0]; b.beastHp += t.v[1];
            for (int i = 0; i < b.n; i++) if (CARDS[b.m[i].card].beast) { b.m[i].atk += t.v[0]; b.m[i].hp += t.v[1]; b.m[i].maxHp += t.v[1]; }
            break;
          case T_SKYGOLEM_P: b.skyA = t.v[0]; b.skyH = t.v[1]; for (int i = 0; i < b.n; i++) b.m[i].ench |= E_SKYDR; break;
          case T_DRAMALOC: for (int i = 0; i < b.n; i++) if (CARDS[b.m[i].card].murloc) b.m[i].atk += b.handMaxA; break;
          case T_MYRMIDON:
            for (int i = 0; i < b.n; i++) if (CARDS[b.m[i].card].naga) { if (L < 0) L = i; R = i; }
            for (int i : {L, R == L ? -1 : R}) if (i >= 0) { int dmg = std::max(0, b.m[i].maxHp - b.m[i].hp); b.m[i].atk *= 2; b.m[i].maxHp *= 2; b.m[i].hp = b.m[i].maxHp - dmg; }
            break;
          default: break;
        }
      }
      if (b.trinketBits & 1)
        for (int i = 0; i < b.n; i++) if (b.m[i].card == CONVERTER_CARDS[0] || b.m[i].card == CONVERTER_CARDS[1]) b.m[i].flags |= REBORN;
      if (b.trinketBits & 4)
        for (int i = 0; i < b.n; i++) if (CARDS[b.m[i].card].rally) { b.m[i].flags |= DS; b.m[i].dsc = std::max(1, b.m[i].dsc); }
      if (b.trinketBits & 16)  // Rivendare Portrait: double the Health of your Titus Rivendares
        for (int i = 0; i < b.n; i++) if (def(b.m[i]).effect == FX_TITUS) { int dmg = std::max(0, b.m[i].maxHp - b.m[i].hp); b.m[i].maxHp *= 2; b.m[i].hp = b.m[i].maxHp - dmg; }
      if (b.trinketBits & 128) {  // Training Certificate: double the stats of your two lowest-Attack minions
        int idx[MAX_BOARD], ni = 0;
        for (int i = 0; i < b.n; i++) if (!b.m[i].dead) idx[ni++] = i;
        for (int i = ni - 1; i > 0; i--) { int j = rng.below(i + 1); std::swap(idx[i], idx[j]); }  // random tie-break
        std::stable_sort(idx, idx + ni, [&](int x, int y) { return b.m[x].atk < b.m[y].atk; });
        for (int k = 0; k < std::min(2, ni); k++) {
          Minion &x = b.m[idx[k]];
          int dmg = std::max(0, x.maxHp - x.hp);
          x.atk *= 2; x.maxHp *= 2; x.hp = x.maxHp - dmg;
        }
      }
      if (b.trinketBits & 1024) {  // Jarred Frostling: 3 random friendly Elementals get "Deathrattle: summon a Flourishing Frostling"
        int cand[MAX_BOARD], nc = 0;
        for (int i = 0; i < b.n; i++) if (!b.m[i].dead && CARDS[b.m[i].card].elemental) cand[nc++] = i;
        for (int k = 0; k < 3 && nc > 0; k++) { int p = rng.below(nc); b.m[cand[p]].ench |= E_FROSTLING; cand[p] = cand[--nc]; }
      }
      if (b.trinketBits & 512) {  // Soul Fermenter: destroy your 3 left-most minions, one at a time
        int uids[3], nu = 0;  // the 3 left-most at the start (not what their Deathrattles summon)
        for (int i = 0; i < b.n && nu < 3; i++) if (!b.m[i].dead) uids[nu++] = b.m[i].uid;
        for (int k = 0; k < nu; k++) {
          int i = indexOf(s, uids[k]);
          if (i < 0 || b.m[i].dead) continue;
          b.ferment[b.nFerment++] = b.m[i];
          b.m[i].dead = true;
          processDeaths();
        }
      }
      if (b.trinketBits & 8) {  // Herald Sticker: trigger all friendly Deathrattles (left to right)
        int uids[MAX_BOARD], nu = 0;
        for (int i = 0; i < b.n; i++) uids[nu++] = b.m[i].uid;
        for (int k = 0; k < nu; k++) {
          triggerDeathrattles(s, uids[k]);
        }
      }
    }
    processDeaths();
    // hero powers (pre-combat), in random side order
    int first = rng.below(2);
    for (int t = 0; t < 2; t++) {
      int s = t == 0 ? first : 1 - first;
      if (!(socMask >> s & 1)) continue;
      Side &b = sd[s];
      if (b.heroFx == HP_FIRE_INVOCATION && b.heroUsed) {
        for (int i = 0; i < b.n; i++) if (!b.m[i].dead && b.m[i].hp > 0) { b.m[i].atk *= 2; break; }
      }
      if (b.heroFx == HP_EMBRACE && b.nPool > 0 && b.n < MAX_BOARD) {  // summon a random minion of your Tier (on the right)
        int c = POOLS[cur[s]].pool[rng.below(b.nPool)];
        insertAt(s, 0, fresh(c, CARDS[c].baseAtk, std::max(1, CARDS[c].baseHp)));
      }
      for (int k = 0; k < b.nHx; k++) heroSoc(s, b.hx[k]);
      if (b.heroFx == HP_TERON) {  // Rapid Reanimation: destroy the marked minion, resummon an exact copy later
        for (int i = 0; i < b.n; i++) if (b.m[i].ench & E_IMPENDING) {
          b.teronCopy = b.m[i]; b.teronCopy.ench &= ~E_IMPENDING; b.teronPending = true;
          b.m[i].dead = true;
          break;
        }
      }
    }
    for (int t = 0; t < 2; t++) {  // Start of Combat Tavern spells waiting as secrets: 11 Upper Hand, 12 Sharing is Caring, 13 Brood of Nozdormu
      int s = t == 0 ? first : 1 - first;
      if (!(socMask >> s & 1)) continue;
      Side &b = sd[s], &o = sd[1 - s];
      for (int q = 0; q < b.nSecrets; q++) {
        int code = b.secrets[q];
        if (code < 11 || code > 13) continue;
        b.secrets[q] = 0;
        if (code == 11) {
          int cand[MAX_BOARD], nc = 0;
          for (int k = 0; k < o.n; k++) if (!o.m[k].dead && o.m[k].hp > 0) cand[nc++] = k;
          if (nc) { Minion &x = o.m[cand[rng.below(nc)]]; x.hp = 1; x.maxHp = 1; }
        } else if (code == 13) {
          if (b.n) b.m[0].atk *= 2;
        } else if (b.n && o.n) {  // the enemy minion facing your left-most one (boards are centred)
          double fx = -(b.n - 1) / 2.0, best = 1e9; int pick[2], np = 0;
          for (int k = 0; k < o.n; k++) {
            double dist = std::abs((k - (o.n - 1) / 2.0) - fx);
            if (dist < best - 1e-9) { best = dist; np = 0; }
            if (dist < best + 1e-9 && np < 2) pick[np++] = k;
          }
          const Minion &e = o.m[pick[rng.below(np)]];
          b.m[0].atk += e.atk; b.m[0].hp += e.hp; b.m[0].maxHp += e.hp;
        }
      }
    }
    processDeaths();  // hero power damage
    // Wingmen (Illidan): left- and right-most minions +2/+1 and attack immediately; who attacks first is kept
    bool forced = false;
    first = rng.below(2);
    for (int t = 0; t < 2; t++) {
      int s = t == 0 ? first : 1 - first;
      if (!(socMask >> s & 1)) continue;
      Side &b = sd[s];
      if (b.heroFx != HP_WINGMEN || b.n == 0 || sd[1 - s].n == 0) continue;
      forced = true;
      int u1 = b.m[0].uid, u2 = b.n > 1 ? b.m[b.n - 1].uid : -1;
      b.m[0].atk += 2; b.m[0].hp += 1; b.m[0].maxHp += 1;
      if (u2 >= 0) { Minion &r = b.m[b.n - 1]; r.atk += 2; r.hp += 1; r.maxHp += 1; }
      for (int u : {u1, u2}) {
        if (u < 0) continue;
        int i = indexOf(s, u);
        if (i < 0 || b.m[i].hp <= 0 || sd[1 - s].n == 0) continue;
        strike(s, u);
        i = indexOf(s, u);
        if (i >= 0) b.m[i].ha = 0;
      }
    }
    processDeaths();
    // minions in hand first (Flighty Scout), alternating sides starting with the first attacker
    {
      int hp_[2] = {socMask & 1 ? 0 : sd[0].nHandSoc, socMask & 2 ? 0 : sd[1].nHandSoc}, side = attacker;
      while (hp_[0] < sd[0].nHandSoc || hp_[1] < sd[1].nHandSoc) {
        if (hp_[side] >= sd[side].nHandSoc) { side = 1 - side; continue; }
        const Side::HandSoc &h = sd[side].handSoc[hp_[side]++];
        if (sd[side].n < MAX_BOARD) {
          Minion x = fresh(h.card, h.atk, std::max(1, h.hp));
          x.flags = h.flags; x.iflags = h.flags;
          insertAt(side, 0, x);
        }
        side = 1 - side;
      }
    }
    // minions: alternate sides starting with the first attacker, left to right; minions without SoC take no turn
    int q[2][MAX_BOARD], nq[2] = {0, 0}, pos[2] = {0, 0};
    for (int s = 0; s < 2; s++) if (socMask >> s & 1) for (int i = 0; i < sd[s].n; i++) q[s][nq[s]++] = sd[s].m[i].uid;
    int side = attacker;
    while (pos[0] < nq[0] || pos[1] < nq[1]) {
      if (pos[side] >= nq[side]) { side = 1 - side; continue; }
      int uid = q[side][pos[side]++];
      int i = indexOf(side, uid);
      bool alive = i >= 0 && !sd[side].m[i].dead && sd[side].m[i].hp > 0;
      if (i >= 0 && !hasSoc(sd[side].m[i])) continue;
      if (i < 0 && false) continue;
      if (alive) minionSoc(side, uid);
      side = 1 - side;
    }
    socDone = true;
    summonWhenSpace();
    drainImmediate();
    if (!forced && (sd[0].n != n0 || sd[1].n != n1)) {  // summons may change who attacks first
      attacker = sd[0].n > sd[1].n ? 0 : sd[1].n > sd[0].n ? 1 : rng.below(2);
    }
  }

  // ---- Fish of N'Zoth ----
  // after other friendly Deathrattle minions died: every living Fish gains their Deathrattles (with their values)
  void fishRemember(int s, Dead *dead, int nd) {
    Side &b = sd[s];
    for (int i = 0; i < b.n; i++) {
      const Minion &f = b.m[i];
      if (f.dead || def(f).effect != FX_FISH) continue;
      int copies = std::max(1, def(f).p1);
      for (int k = 0; k < nd; k++) {
        const Minion &x = dead[k].m;
        if (def(x).effect == FX_FISH) continue;
        if (CARDS[x.card].deathrattle)
          for (int c = 0; c < copies && b.nGained < MAX_GAINED; c++) b.gained[b.nGained++] = {f.uid, x.card, x.sd1, x.sd2, x.sd3, x.sd4};
        const int encs[4][2] = {{E_DEFSAC, GAINED_DEFSAC}, {E_OFFSAC, GAINED_OFFSAC}, {E_GOLEM, GAINED_GOLEM}, {E_SKYDR, GAINED_SKY}};
        for (auto &e : encs) if (x.ench & e[0])
          for (int c = 0; c < copies && b.nGained < MAX_GAINED; c++) b.gained[b.nGained++] = {f.uid, e[1], 0, 0, 0, 0};
      }
    }
  }

  // ---- deathrattles ----
  static bool hasDrEffect(int fx) {
    return fx == FX_YSHAARJ || fx == FX_DR_BUFF_DEITY || fx == FX_DR_SUMMON || fx == FX_UNDERROT || fx == FX_SKITTERER || fx == FX_SCORPID
        || fx == FX_LOBSTER || fx == FX_SANGUINE_CHAMPION || fx == FX_SCARLET || fx == FX_MUMMIFIER || fx == FX_LEEROY
        || fx == FX_PLAGUERUNNER || fx == FX_GEIST || fx == FX_EUDORA || fx == FX_GOLDRINN || fx == FX_PUPPETEER || fx == FX_SALVAGER || fx == FX_STRIKER
        || fx == FX_CYCLIST || fx == FX_NADINA || fx == FX_GHAST
        || fx == FX_TW_JAZZER || fx == FX_TW_GEIST || fx == FX_TW_LILQUILBOAR || fx == FX_TW_CARETAKER || fx == FX_TW_ICKYIMP
        || fx == FX_TW_TIDERAZOR || fx == FX_TW_NESTSWARMER || fx == FX_TW_SCOURFIN || fx == FX_TW_BASSGILL || fx == FX_TW_WARGHOUL
        || fx == FX_LAND_UPHEAVER || fx == FX_INFESTOR || fx == FX_REPLICATOR || fx == FX_SERGEANT || fx == FX_PHALANX || fx == FX_SPAWN_NZOTH
        || fx == FX_NIGHTMARE || fx == FX_NZOTH || fx == FX_KANGOR || fx == FX_PRICKLY || fx == FX_TW_GOLDRINN
        || fx == FX_SPIRIT_AIR || fx == FX_EPIC_EGG || fx == FX_SQUIRREL || fx == FX_TOMB_DIVER || fx == FX_SOULKEEPER || fx == FX_MOOSE || fx == FX_CTHRAX
        || fx == FX_BATTLECRUISER || fx == FX_BANELING || fx == FX_SHREDDER || fx == FX_FESTERGUT || fx == FX_NELLIE;
  }

  // Defensive Sacrifice: give this minion's max Health to another random friendly minion
  void defensiveSacrifice(int s, const Dead &d) {
    Side &b = sd[s];
    int cand[MAX_BOARD], nc = 0;
    for (int i = 0; i < b.n; i++) if (!b.m[i].dead && b.m[i].hp > 0 && b.m[i].uid != d.m.uid) cand[nc++] = i;
    if (!nc || d.m.maxHp <= 0) return;
    Minion &t = b.m[cand[rng.below(nc)]];
    t.hp += d.m.maxHp; t.maxHp += d.m.maxHp;
  }

  // Offensive Sacrifice: give this minion's Attack to another random friendly minion
  void offensiveSacrifice(int s, const Dead &d) {
    Side &b = sd[s];
    int cand[MAX_BOARD], nc = 0;
    for (int i = 0; i < b.n; i++) if (!b.m[i].dead && b.m[i].hp > 0 && b.m[i].uid != d.m.uid) cand[nc++] = i;
    if (!nc || d.m.atk <= 0) return;
    b.m[cand[rng.below(nc)]].atk += d.m.atk;
  }
  // Golemancy: summon a Golem with this minion's stats
  void golemancy(int s, Dead &d) {
    if (GOLEM_CARD < 0) return;
    summonAt(s, d, GOLEM_CARD, 1, d.m.atk, d.m.maxHp);
  }
  void skyDeathrattle(int s) {
    Side &b = sd[s];
    for (int i = 0; i < b.n; i++) if (!b.m[i].dead) { b.m[i].atk += b.skyA; b.m[i].hp += b.skyH; b.m[i].maxHp += b.skyH; }
  }
  void enchantDeathrattle(int s, Dead &d, int code) {
    if (code <= GAINED_SUMMON) { int c = GAINED_SUMMON - code; if (c >= 0 && c < (int)CARDS.size()) summonAt(s, d, c, 1, CARDS[c].baseAtk, CARDS[c].baseHp); return; }
    if (code == GAINED_SKY) { skyDeathrattle(s); return; }
    if (code == GAINED_DEFSAC) defensiveSacrifice(s, d);
    else if (code == GAINED_OFFSAC) offensiveSacrifice(s, d);
    else if (code == GAINED_GOLEM) golemancy(s, d);
  }

  // every Deathrattle a minion has: gained ones (Fish), its card's, its enchantments'
  // cards added to a side's hand during combat (The Shadow of Doubt reacts)
  void addToHand(int s, int n) {
    Side &b = sd[s];
    for (int k = 0; k < n && b.handN < 10; k++) {
      b.handN++;
      for (int i = 0; i < b.n; i++) {
        const Minion &x = b.m[i];
        if (!x.dead && def(x).effect == FX_SHADOW_DOUBT) buffDeity(s, x.sd1, x.sd2);
        if (!x.dead && def(x).effect == FX_PEGGY)  // another friendly Pirate +sd1/+sd2 (golden twice)
          for (int r = 0; r < std::max(1, def(x).p1); r++) {
            int cand[MAX_BOARD], nc = 0;
            for (int j = 0; j < b.n; j++) if (j != i && !b.m[j].dead && b.m[j].hp > 0 && CARDS[b.m[j].card].pirate) cand[nc++] = j;
            if (nc) { Minion &t = b.m[cand[rng.below(nc)]]; t.atk += sdv(x, 1); t.hp += sdv(x, 2); t.maxHp += sdv(x, 2); }
          }
        if (!x.dead && def(x).effect == FX_TW_PEGGY)
          for (int r = 0; r < std::max(1, def(x).p1); r++)
            for (int j = 0; j < b.n; j++) if (!b.m[j].dead && CARDS[b.m[j].card].pirate) { b.m[j].atk += sdv(x, 1); b.m[j].hp += sdv(x, 2); b.m[j].maxHp += sdv(x, 2); }
      }
    }
  }

  // Death's Embrace: +2/+2 (or +1/+1) for each friendly Deathrattle triggered
  void deathrattlesTriggered(int s, int count) {
    if (count <= 0) return;
    Side &b = sd[s];
    for (int i = 0; i < b.n; i++) {
      Minion &x = b.m[i];
      if (!x.dead && def(x).effect == FX_TW_SAUROLISK) { x.atk += count * sdv(x, 1); x.hp += count * sdv(x, 2); x.maxHp += count * sdv(x, 2); }
      if (!x.dead && def(x).effect == FX_TW_GHOULACABRA)
        for (int j = 0; j < b.n; j++) if (!b.m[j].dead) { b.m[j].atk += count * sdv(x, 1); b.m[j].hp += count * sdv(x, 2); b.m[j].maxHp += count * sdv(x, 2); }
      if (!x.dead && def(x).effect == FX_SKYGOLEM) { x.atk += count * def(x).sd[0]; x.hp += count * def(x).sd[1]; x.maxHp += count * def(x).sd[1]; }
      if (x.dead || !(x.ench & (E_EMBRACE1 | E_EMBRACE2))) continue;
      int v = count * (((x.ench & E_EMBRACE2) ? 2 : 0) + ((x.ench & E_EMBRACE1) ? 1 : 0));
      x.atk += v; x.hp += v; x.maxHp += v;
    }
  }

  void allDeathrattles(int s, Dead &d) {
    int times = deathrattleTriggers(s);
    if (!sd[s].phylUsed && trinket(s, T_PHYLACTERY) && hasAnyDeathrattle(s, d.m)) { sd[s].phylUsed = true; times++; }
    int count = 0;
    {
      Side &b = sd[s];
      int n = b.nGained;
      for (int k = 0; k < n; k++) {
        if (b.gained[k].owner != d.m.uid) continue;
        GainedDR g = b.gained[k];
        count += times;
        if (g.card >= 0 && CARDS[g.card].handAdd) for (int t = 0; t < times; t++) addToHand(s, CARDS[g.card].handAdd);
        if (g.card < 0) { for (int t = 0; t < times; t++) enchantDeathrattle(s, d, g.card); continue; }
        if (!hasDrEffect(CARDS[g.card].effect)) continue;
        Dead copy = d;
        copy.m.card = g.card; copy.m.sd1 = g.sd1; copy.m.sd2 = g.sd2; copy.m.sd3 = g.sd3; copy.m.sd4 = g.sd4;
        for (int t = 0; t < times; t++) deathrattleOnce(s, copy);
        d.ifr = copy.ifr;
      }
    }
    if (hasDrEffect(CARDS[d.m.card].effect)) for (int t = 0; t < times; t++) deathrattleOnce(s, d);
    if (CARDS[d.m.card].handAdd) for (int t = 0; t < times; t++) addToHand(s, CARDS[d.m.card].handAdd);
    if (d.m.ench & E_DEFSAC) for (int t = 0; t < times; t++) defensiveSacrifice(s, d);
    if (d.m.ench & E_OFFSAC) for (int t = 0; t < times; t++) offensiveSacrifice(s, d);
    if (d.m.ench & E_GOLEM) for (int t = 0; t < times; t++) golemancy(s, d);
    if ((d.m.ench & E_FROSTLING) && FROSTLING_CARD >= 0) {
      const CardDef &f = CARDS[FROSTLING_CARD];
      int k = sd[s].elemPlayed;
      for (int t = 0; t < times; t++) summonAt(s, d, FROSTLING_CARD, 1, f.baseAtk + k * f.sd[0], f.baseHp + k * f.sd[1]);
    }
    // enchantments given in combat (after the older ones)
    if (d.m.ench & E_SKYDR) { count += times; for (int t = 0; t < times; t++) skyDeathrattle(s); }
    if ((d.m.ench & E_EARTH) && EARTH_CARD >= 0) { count += times; summonAt(s, d, EARTH_CARD, times, CARDS[EARTH_CARD].baseAtk, CARDS[EARTH_CARD].baseHp); }
    if ((d.m.ench & E_MKING) && MSCOUT_CARD >= 0) { count += times; summonAt(s, d, MSCOUT_CARD, times, CARDS[MSCOUT_CARD].baseAtk, CARDS[MSCOUT_CARD].baseHp); }
    if (d.m.ench & E_FRAGRANT) {  // Tamsin: give your other minions this minion's stats
      count += times;
      for (int t = 0; t < times; t++) for (int i = 0; i < sd[s].n; i++) { Minion &x = sd[s].m[i]; if (!x.dead && x.uid != d.m.uid) { x.atk += d.m.atk; x.hp += d.m.maxHp; x.maxHp += d.m.maxHp; } }
    }
    if (d.m.rit && SKELETON_TOKEN >= 0) { count += times * d.m.rit; summonAt(s, d, SKELETON_TOKEN, 2 * times * d.m.rit, 1, 1); }  // Unholy Ritual
    if (d.m.ench & E_REPLICATE) {  // Sneed's Replicate: a random minion from a Tier lower
      int t = std::max(1, def(d.m).tier - 1);
      count += times;
      for (int k = 0; k < times && !POOL_TIER[t].empty(); k++) { int c = POOL_TIER[t][rng.below((int)POOL_TIER[t].size())]; summonAt(s, d, c, 1, CARDS[c].baseAtk, CARDS[c].baseHp); }
    }
    for (int g = 0; g < 2; g++) {  // Auto Assembler modules: summon a (golden) Ancestral Automaton each
      int n = g ? d.m.asmG : d.m.asmN, c = AUTOMATON_CARDS[g];
      if (n && c >= 0) { count += times * n; summonAt(s, d, c, times * n, CARDS[c].baseAtk, CARDS[c].baseHp); }
    }
    for (int g = 0; g < 2; g++) {  // Timewarped Nightmare's gift: summon a (golden) Timewarped Nightmare
      int n = g ? d.m.nmG : d.m.nm, c = NIGHTMARE_CARDS[g];
      if (n && c >= 0) { count += times * n; summonAt(s, d, c, times * n, CARDS[c].baseAtk, CARDS[c].baseHp); }
    }
    if (def(d.m).deathrattle || hasDrEffect(def(d.m).effect)) count += times;
    for (int e : {E_DEFSAC, E_OFFSAC, E_GOLEM, E_FROSTLING}) if (d.m.ench & e) count += times;
    deathrattlesTriggered(s, count);
  }

  void deathrattle(int s, Dead &d) { allDeathrattles(s, d); }

  void deathrattleOnce(int s, Dead &d) {
    const CardDef &c = CARDS[d.m.card];
    {
      Side &b = sd[s];
      int m = std::max(1, c.p1);
      auto buff = [&](Minion &x, int a, int h) { x.atk += a; x.hp += h; x.maxHp += h; atkGained(x, a); };
      switch (c.effect) {
        case FX_SPIRIT_AIR:  // a random friendly minion (preferring one without Divine Shield, then Taunt, then Windfury) gets all three
          for (int r = 0; r < m; r++) {
            int cand[MAX_BOARD], nc = 0;
            for (uint32_t kw : {(uint32_t)DS, (uint32_t)TAUNT, (uint32_t)WINDFURY}) {
              for (int i = 0; i < b.n; i++) if (!b.m[i].dead && b.m[i].hp > 0 && !(b.m[i].flags & kw)) cand[nc++] = i;
              if (nc) break;
            }
            if (!nc) break;
            Minion &x = b.m[cand[rng.below(nc)]];
            gainKw(s, x, DS); gainKw(s, x, TAUNT); gainKw(s, x, WINDFURY);
          }
          return;
        case FX_EPIC_EGG:  // summon and get random Battlecry minion(s)
          for (int r = 0; r < m && !POOL_BC.empty(); r++) {
            int k = POOL_BC[rng.below((int)POOL_BC.size())];
            addToHand(s, 1);
            summonAt(s, d, k, 1, CARDS[k].baseAtk, CARDS[k].baseHp);
          }
          return;
        case FX_SOULKEEPER:  // summon 2 (golden 4) random Undead
          for (int r = 0; r < 2 * m && b.nPoolU; r++) {
            int k = POOLS[cur[s]].poolU[rng.below(b.nPoolU)];
            summonAt(s, d, k, 1, CARDS[k].baseAtk, CARDS[k].baseHp);
          }
          return;
        case FX_SQUIRREL: {  // 4 (golden 8) damage to a random enemy minion for each friendly Mech that died this combat
          Side &o = sd[1 - s];
          for (int r = 0; r < b.mechDead; r++) {
            int cand[MAX_BOARD], nc = 0;
            for (int k = 0; k < o.n; k++) if (!o.m[k].dead && o.m[k].hp > 0) cand[nc++] = k;
            if (!nc) break;
            damage(o.m[cand[rng.below(nc)]], 4 * m, nullptr);
          }
          return;
        }
        case FX_TOMB_DIVER:  // make your right-most minion (golden: 2) Golden
          for (int i = b.n - 1, r = 0; i >= 0 && r < m; i--) if (!b.m[i].dead && b.m[i].hp > 0) { makeGolden(b.m[i]); r++; }
          return;
        case FX_CTHRAX:
          teamDeity(s, d.m);
          return;
        case FX_MOOSE: {  // copies of (golden: 2) minions from the teammate's warband with 1 Health
          const Side *t = teammate(s);
          if (!t) return;
          int cand[MAX_BOARD], nc = 0;
          for (int j = 0; j < t->n; j++) if (CARDS[t->m[j].card].effect != FX_MOOSE) cand[nc++] = j;
          for (int r = 0; r < m && nc; r++) {
            int q = rng.below(nc), j = cand[q]; cand[q] = cand[--nc];
            Minion x = copyOf(t->m[j]); x.hp = 1; x.maxHp = 1;
            int pos = insertAt(s, d.ifr, x);
            if (pos < 0) break;
            b.m[pos].ha = spawnAttackState(s, pos, d.m);
            shiftLeftDead(s, d.order, 1);
          }
          return;
        }
        case FX_LAND_UPHEAVER: {  // your Elementals +sd1/+sd2 (golden twice)
          int a = sdv(d.m, 1) * m, h = sdv(d.m, 2) * m;
          for (int i = 0; i < b.n; i++) if (!b.m[i].dead && CARDS[b.m[i].card].elemental) buff(b.m[i], a, h);
          return;
        }
        case FX_SERGEANT:  // your other minions +sd1 Health
          for (int i = 0; i < b.n; i++) if (!b.m[i].dead && b.m[i].uid != d.m.uid) buff(b.m[i], 0, sdv(d.m, 1));
          return;
        case FX_PHALANX: {  // a friendly minion of each type +sd1/+sd2
          int a = sdv(d.m, 1), h = sdv(d.m, 2);
          for (int bit = 1; bit <= K_MECH; bit <<= 1) {
            if (!(bit & (K_BEAST | K_DRAGON | K_QUILBOAR | K_MURLOC | K_UNDEAD | K_ELEMENTAL | K_NAGA | K_DEMON | K_PIRATE | K_MECH | K_ABERRATION))) continue;
            int cand[MAX_BOARD], nc = 0;
            for (int i = 0; i < b.n; i++) if (!b.m[i].dead && b.m[i].hp > 0 && (CARDS[b.m[i].card].types & bit)) cand[nc++] = i;
            if (nc) buff(b.m[cand[rng.below(nc)]], a, h);
          }
          return;
        }
        case FX_KANGOR: {  // plain copies of your first 2 (golden 4) Mechs that died this combat
          int want = 2 * m, done = 0;
          for (int k = 0; k < b.nDeaths && done < want; k++) {
            const DeathRec &r = b.deaths[k];
            if (!CARDS[r.card].mech) continue;
            done++;
            summonAt(s, d, r.card, 1, CARDS[r.card].baseAtk, CARDS[r.card].baseHp);
          }
          return;
        }
        case FX_BATTLECRUISER: {  // Caduceus Reactor: your left-most minion +sd4/+sd4
          int v = d.m.sd4;
          if (v > 0) for (int i = 0; i < b.n; i++) if (!b.m[i].dead && b.m[i].hp > 0) { buff(b.m[i], v, v); break; }
          return;
        }
        case FX_BANELING: {  // its Attack as damage to a random enemy minion (golden twice)
          Side &o = sd[1 - s];
          for (int r = 0; r < m; r++) {
            int cand[MAX_BOARD], nc = 0;
            for (int k = 0; k < o.n; k++) if (!o.m[k].dead && o.m[k].hp > 0) cand[nc++] = k;
            if (!nc) break;
            damage(o.m[cand[rng.below(nc)]], d.m.atk, nullptr);
          }
          return;
        }
        case FX_SHREDDER:  // summon the highest-Health minion(s) from your hand with Divine Shield
          for (int r = 0; r < m; r++) {
            int hi = -1;
            for (int k = 0; k < b.nHand; k++) if (!b.handUsed[k] && (hi < 0 || b.hand[k].hp > b.hand[hi].hp)) hi = k;
            if (hi < 0 || b.n >= MAX_BOARD) break;
            b.handUsed[hi] = true; if (b.handN > 0) b.handN--;
            Minion x = fresh(b.hand[hi].card, b.hand[hi].atk, std::max(1, b.hand[hi].hp));
            x.flags = b.hand[hi].flags | DS; x.iflags = x.flags; x.dsc = 1;
            int pos = insertAt(s, d.ifr, x);
            if (pos < 0) break;
            b.m[pos].ha = spawnAttackState(s, pos, d.m);
            shiftLeftDead(s, d.order, 1);
          }
          return;
        case FX_FESTERGUT: {  // summon (and get) a random Undead Creation: two random Undead stitched together (approximation)
          std::vector<int> u;
          for (int t = 1; t < 8; t++) for (int c : POOL_TIER[t]) if (CARDS[c].undead) u.push_back(c);
          for (int r = 0; r < m && !u.empty(); r++) {
            int c1 = u[rng.below((int)u.size())], c2 = u[rng.below((int)u.size())];
            addToHand(s, 1);
            Minion x = fresh(c1, CARDS[c1].baseAtk + CARDS[c2].baseAtk, std::max(1, CARDS[c1].baseHp + CARDS[c2].baseHp));
            x.flags |= CARDS[c2].baseFlags; x.iflags = x.flags;
            int pos = insertAt(s, d.ifr, x);
            if (pos < 0) break;
            b.m[pos].ha = spawnAttackState(s, pos, d.m);
            shiftLeftDead(s, d.order, 1);
          }
          return;
        }
        case FX_NELLIE:  // summon (and get) the Pirate(s) crewing the ship: unknown, a random Pirate (approximation)
          for (int r = 0; r < m && b.nPoolPir; r++) {
            int c = POOLS[cur[s]].poolPir[rng.below(b.nPoolPir)];
            addToHand(s, 1);
            summonAt(s, d, c, 1, CARDS[c].baseAtk, CARDS[c].baseHp);
          }
          return;
        case FX_PRICKLY: b.gemA += m; return;  // your Blood Gems give an extra +1 (golden +2) Attack
        case FX_TW_GOLDRINN: for (int k = 0; k < 2 * m; k++) castSpell(s, 3); return;  // cast Goldrinn's Blessing twice (golden 4x)
        case FX_SPAWN_NZOTH: buffDeity(s, d.m.atk * m, d.m.maxHp * m); return;  // its maximum stats to your Deity (golden: double)
        case FX_INFESTOR:  // two (golden four) 1/1 Tentacles with this minion's Attack
          if (TENTACLE_AB_CARD >= 0)
            for (int k = 0; k < c.p4; k++) {
              Minion x = fresh(TENTACLE_AB_CARD, d.m.atk, 1);
              x.flags &= ~TAUNT; x.iflags = x.flags;
              int pos = insertAt(s, d.ifr, x);
              if (pos < 0) continue;
              b.m[pos].ha = spawnAttackState(s, pos, d.m);
              shiftLeftDead(s, d.order, 1);
            }
          return;
        case FX_REPLICATOR: {  // discard your sd1 right-most cards to summon a (golden) Timewarped Replicator
          int n = std::max(1, sdv(d.m, 1));
          if (b.handN < n) return;
          b.handN -= n;
          summonAt(s, d, c.p3, 1, CARDS[c.p3].baseAtk, CARDS[c.p3].baseHp);
          return;
        }
        case FX_NIGHTMARE: {  // a different friendly Undead gets "Deathrattle: summon a (golden) Timewarped Nightmare"
          int cand[MAX_BOARD], nc = 0;
          for (int i = 0; i < b.n; i++) if (!b.m[i].dead && b.m[i].hp > 0 && CARDS[b.m[i].card].undead && def(b.m[i]).effect != FX_NIGHTMARE) cand[nc++] = i;
          if (nc) { Minion &t = b.m[cand[rng.below(nc)]]; if (c.p1 >= 2) t.nmG++; else t.nm++; }
          return;
        }
        case FX_NZOTH: {  // Deity N'Zoth: return to sleep, reawaken after sd2 more friendly Aberrations die
          Deity &g = b.deity;
          if (!d.m.isDeity || !g.has) return;
          g.triggered = false;
          g.remaining = std::max(1, sdv(d.m, 2));
          return;
        }
        default: break;
      }
    }
    if (c.effect == FX_DR_BUFF_DEITY) { buffDeity(s, d.m.sd1, d.m.sd2); return; }
    if (c.effect == FX_SANGUINE_CHAMPION) { sd[s].gemA += d.m.sd1; sd[s].gemH += d.m.sd2; return; }
    if (c.effect == FX_GEIST) { sd[s].spellA += d.m.sd1; return; }
    if (c.effect == FX_TW_JAZZER) { sd[s].gemH += d.m.sd2 ? d.m.sd2 : 2 * std::max(1, c.p1); return; }
    if (c.effect == FX_TW_GEIST) { sd[s].spellA += sdv(d.m, 1); sd[s].spellH += sdv(d.m, 2); return; }
    if (c.effect == FX_TW_LILQUILBOAR) {
      int n = d.m.sd1 ? d.m.sd1 : 3 * std::max(1, c.p1);
      for (int i = 0; i < sd[s].n; i++) if (!sd[s].m[i].dead && sd[s].m[i].hp > 0 && CARDS[sd[s].m[i].card].quilboar) playGems(s, sd[s].m[i], n);
      return;
    }
    if (c.effect == FX_TW_CARETAKER && SKELETON_CARD >= 0) {  // five (golden ten) 1/1 Skeletons; the rest: Undead +sd1 Attack this game
      int want = 5 * std::max(1, c.p1), v = d.m.sd1 ? d.m.sd1 : 1;
      for (int k = 0; k < want; k++) {
        if (sd[s].n >= MAX_BOARD) {
          undeadAttack(s, v);
          continue;
        }
        summonAt(s, d, SKELETON_CARD, 1, CARDS[SKELETON_CARD].baseAtk, CARDS[SKELETON_CARD].baseHp);
      }
      return;
    }
    if (c.effect == FX_TW_ICKYIMP && IMP_CARD >= 0) { summonAt(s, d, IMP_CARD, 2 * std::max(1, c.p1), d.m.atk, d.m.maxHp); return; }
    if (c.effect == FX_TW_TIDERAZOR) {  // summon (and get) sd1 random Pirates
      Side &b = sd[s];
      int n = d.m.sd1 ? d.m.sd1 : 4 * std::max(1, c.p1);
      for (int k = 0; k < n && b.nPoolPir; k++) {
        int cc = POOLS[cur[s]].poolPir[rng.below(b.nPoolPir)];
        addToHand(s, 1);
        Minion x = fresh(cc, CARDS[cc].baseAtk, std::max(1, CARDS[cc].baseHp));
        int pos = insertAt(s, d.ifr, x);
        if (pos < 0) continue;
        b.m[pos].ha = spawnAttackState(s, pos, d.m);
        shiftLeftDead(s, d.order, 1);
      }
      return;
    }
    if (c.effect == FX_TW_NESTSWARMER) { nestSwarmer(s, d.m, &d, -1); return; }
    if (c.effect == FX_TW_SCOURFIN || c.effect == FX_TW_BASSGILL) {  // summon minion(s) from hand (Scourfin: random +sd1/+sd2; Bassgill: highest Health, Divine Shield)
      Side &b = sd[s];
      int times = c.effect == FX_TW_BASSGILL ? std::max(1, c.p1) : 1;
      for (int t = 0; t < times; t++) {
        int cand[10], nc = 0, hi = -1;
        for (int k = 0; k < b.nHand; k++) if (!b.handUsed[k]) { cand[nc++] = k; if (hi < 0 || b.hand[k].hp > b.hand[hi].hp) hi = k; }
        if (!nc || b.n >= MAX_BOARD) break;
        int k = c.effect == FX_TW_BASSGILL ? hi : cand[rng.below(nc)];
        const Side::HandSoc &h = b.hand[k];
        Minion x = fresh(h.card, h.atk, std::max(1, h.hp));
        x.flags = h.flags; x.iflags = h.flags;
        if (c.effect == FX_TW_SCOURFIN) { x.atk += sdv(d.m, 1); x.hp += sdv(d.m, 2); x.maxHp += sdv(d.m, 2); }
        else { x.flags |= DS; x.dsc = 1; }
        b.handUsed[k] = true; if (b.handN > 0) b.handN--;
        int pos = insertAt(s, d.ifr, x);
        if (pos < 0) break;
        b.m[pos].ha = spawnAttackState(s, pos, d.m);
        shiftLeftDead(s, d.order, 1);
      }
      return;
    }
    if (c.effect == FX_TW_WARGHOUL) {  // trigger an adjacent (golden: both) minion's Deathrattles
      Side &b = sd[s];
      int nb[2], nn = 0;
      int l = b.n - d.ifr - 1, r = b.n - d.ifr;
      for (int i : {l, r}) if (i >= 0 && i < b.n && !b.m[i].dead && def(b.m[i]).effect != FX_TW_WARGHOUL && hasAnyDeathrattle(s, b.m[i])) nb[nn++] = b.m[i].uid;
      if (!nn) return;
      int pick[2], np = 0;
      if (c.p1 >= 2) { for (int k = 0; k < nn; k++) pick[np++] = nb[k]; } else pick[np++] = nb[rng.below(nn)];
      for (int k = 0; k < np; k++) {
        triggerDeathrattles(s, pick[k]);
      }
      return;
    }
    if (c.effect == FX_CYCLIST) {  // your Naga +sd2/+sd4
      int a = d.m.sd2 ? d.m.sd2 : 2 * std::max(1, c.p1), h = d.m.sd4 ? d.m.sd4 : std::max(1, c.p1);
      for (int i = 0; i < sd[s].n; i++) { Minion &x = sd[s].m[i]; if (!x.dead && CARDS[x.card].naga) { x.atk += a; x.hp += h; x.maxHp += h; } }
      return;
    }
    if (c.effect == FX_NADINA) {  // Divine Shield to 3 (golden 6) friendly Dragons, ones without it first
      Side &b = sd[s];
      int want = 3 * std::max(1, c.p1);
      for (int pass = 0; pass < 2 && want > 0; pass++) {
        int cand[MAX_BOARD], nc = 0;
        for (int i = 0; i < b.n; i++) if (!b.m[i].dead && CARDS[b.m[i].card].dragon && !(b.m[i].flags & DS)) cand[nc++] = i;
        while (nc && want > 0) { int p = rng.below(nc); Minion &x = b.m[cand[p]]; x.flags |= DS; x.dsc = std::max(1, x.dsc); cand[p] = cand[--nc]; want--; }
        break;
      }
      return;
    }
    if (c.effect == FX_GHAST) {  // summon sd1 random Deathrattle minions
      Side &b = sd[s];
      int n = d.m.sd1 ? d.m.sd1 : 2 * std::max(1, c.p1);
      for (int k = 0; k < n && b.nPoolDr; k++) {
        int cc = POOLS[cur[s]].poolDr[rng.below(b.nPoolDr)];
        int a = CARDS[cc].baseAtk, h = CARDS[cc].baseHp; tokenBonus(s, cc, a, h);
        Minion x = fresh(cc, a, std::max(1, h));
        int pos = insertAt(s, d.ifr, x);
        if (pos < 0) continue;
        b.m[pos].ha = spawnAttackState(s, pos, d.m);
        shiftLeftDead(s, d.order, 1);
      }
      return;
    }
    if (c.effect == FX_PUPPETEER) { sd[s].spellH += d.m.sd1; return; }
    if (c.effect == FX_STRIKER) {  // summon the Undead it got from your hand
      Side &b = sd[s];
      for (int k = 0; k < b.nGot; k++) {
        if (b.got[k].owner != d.m.uid || b.got[k].card < 0) continue;
        int cc = b.got[k].card; b.got[k].card = -1;
        if (b.handN > 0) b.handN--;
        Minion x = fresh(cc, CARDS[cc].baseAtk, std::max(1, CARDS[cc].baseHp));
        int pos = insertAt(s, d.ifr, x);
        if (pos < 0) break;
        b.m[pos].ha = spawnAttackState(s, pos, d.m);
        shiftLeftDead(s, d.order, 1);
      }
      return;
    }
    if (c.effect == FX_SALVAGER) {  // summon exact copies of what it destroyed
      Side &b = sd[s];
      for (int k = 0; k < b.nSalv; k++) {
        if (b.salv[k].owner != d.m.uid) continue;
        Minion x = b.salv[k].m;
        x.uid = nextUid++; x.dead = false; x.imm = false; x.killer = -1;
        int pos = insertAt(s, d.ifr, x, false);
        if (pos < 0) break;
        b.m[pos].ha = spawnAttackState(s, pos, d.m);
        shiftLeftDead(s, d.order, 1);
      }
      return;
    }
    if (c.effect == FX_EUDORA) {  // give your minions +sd1/+sd2 (golden: twice)
      for (int r = 0; r < std::max(1, c.p1); r++)
        for (int i = 0; i < sd[s].n; i++) { Minion &x = sd[s].m[i]; if (!x.dead) { x.atk += d.m.sd1; x.hp += d.m.sd2; x.maxHp += d.m.sd2; } }
      return;
    }
    if (c.effect == FX_GOLDRINN) {  // your Beasts have +sd1/+sd2 (a player aura: new Beasts too)
      sd[s].beastAtk += d.m.sd1; sd[s].beastHp += d.m.sd2;
      for (int i = 0; i < sd[s].n; i++) { Minion &x = sd[s].m[i]; if (!x.dead && CARDS[x.card].beast) { x.atk += d.m.sd1; x.hp += d.m.sd2; x.maxHp += d.m.sd2; } }
      return;
    }
    if (c.effect == FX_SCARLET || c.effect == FX_MUMMIFIER) {
      Side &b = sd[s];
      int m = std::max(1, c.p1);
      for (int rep = 0; rep < (c.effect == FX_MUMMIFIER ? m : 1); rep++) {
        int cand[MAX_BOARD], nc = 0;
        for (int i = 0; i < b.n; i++) {
          const Minion &x = b.m[i];
          if (x.dead || x.hp <= 0 || !CARDS[x.card].undead) continue;
          if (c.effect == FX_MUMMIFIER && (CARDS[x.card].effect == FX_MUMMIFIER || (x.flags & REBORN))) continue;
          cand[nc++] = i;
        }
        if (!nc) break;
        Minion &t = b.m[cand[rng.below(nc)]];
        if (c.effect == FX_SCARLET) { t.atk += m; t.hp += 2 * m; t.maxHp += 2 * m; }
        else t.flags |= REBORN;
      }
      return;
    }
    if (c.effect == FX_LEEROY) {  // destroy the minion that killed this
      for (int side = 0; side < 2; side++) for (int i = 0; i < sd[side].n; i++)
        if (sd[side].m[i].uid == d.m.killer) { sd[side].m[i].dead = true; sd[side].m[i].hp = std::min(sd[side].m[i].hp, 0); }
      return;
    }
    if (c.effect == FX_PLAGUERUNNER) {
      int x = 2 * std::max(1, c.p1);
      undeadAttack(s, x);
      return;
    }
    if (c.effect == FX_LOBSTER) {
      Side &b = sd[s];
      int cand[MAX_BOARD], nc = 0;
      for (int i = 0; i < b.n; i++) if (!b.m[i].dead && b.m[i].hp > 0 && def(b.m[i]).beast) cand[nc++] = i;
      int mult = std::max(1, c.p1);
      if (nc) { Minion &t = b.m[cand[rng.below(nc)]]; int h = mult * (1 + b.lobster); t.atk += 2 * h; t.hp += h; t.maxHp += h; }
      b.lobster++;
      return;
    }
    if (c.effect == FX_DR_SUMMON) {
      const CardDef &t = CARDS[c.p3];
      int a = c.p1 ? d.m.sd1 : t.baseAtk, h = c.p1 ? d.m.sd2 : t.baseHp;
      if (t.beetle && c.p1) { a += sd[s].beetleA; h += sd[s].beetleH; }
      tokenBonus(s, c.p3, a, h);
      summonAt(s, d, c.p3, c.p4, a, h);
      return;
    }
    if (c.effect == FX_UNDERROT) {
      const CardDef &t = CARDS[c.p3];
      summonAt(s, d, c.p3, c.p4, t.baseAtk, t.baseHp);
      for (int i = 0; i < sd[s].n; i++) if (!sd[s].m[i].dead) sd[s].m[i].atk += d.m.sd1;
      return;
    }
    if (c.effect == FX_SKITTERER || c.effect == FX_SCORPID) {
      if (c.effect == FX_SKITTERER) buffBeetles(s, d.m.sd3, d.m.sd4);
      summonAt(s, d, c.p3, c.p4, d.m.sd1 + sd[s].beetleA, d.m.sd2 + sd[s].beetleH);
      return;
    }
    if (c.effect == FX_YSHAARJ) {
      int want = std::max(1, c.p1), done = 0;
      Side &b = sd[s];
      for (int k = 0; k < b.nDeaths && done < want; k++) {
        const DeathRec &r = b.deaths[k];
        if (r.deity || !CARDS[r.card].aberration) continue;
        Minion x = fresh(r.card, r.atk, std::max(1, r.maxHp));
        int pos = insertAt(s, d.ifr, x);
        if (pos < 0) continue;
        b.m[pos].ha = spawnAttackState(s, pos, d.m);
        shiftLeftDead(s, d.order, 1);
        done++;
      }
    }
  }

  // ---- Avenge (hero power / trinkets): counts friendly deaths, progress starts at 0 each combat ----
  int immQ[2][8]; int nImm[2] = {0, 0};  // summoned minions that attack immediately (after the death phase)
  void avenge(int s, Dead &d) {
    Side &b = sd[s];
    if (b.heroFx == HP_BROODMOTHER && WHELP_CARD >= 0 && ++b.heroAvenge >= 4) {
      b.heroAvenge = 0;
      int v = std::max(1, b.heroP1);
      b.heroP1++;
      Minion x = fresh(WHELP_CARD, v, v);
      int pos = insertAt(s, d.ifr, x);
      if (pos >= 0) {
        b.m[pos].ha = spawnAttackState(s, pos, d.m);
        shiftLeftDead(s, d.order, 1);
        if (nImm[s] < 8) immQ[s][nImm[s]++] = b.m[pos].uid;
      }
    }
    for (int k = 0; k < b.nTrk; k++) {
      Side::Trinket &t = b.trk[k];
      if (t.code == T_STAFF_SCOURGE && ++t.use >= 5) {  // a random friendly Undead gains Reborn
        t.use = 0;
        int cand[MAX_BOARD], nc = 0;
        for (int i = 0; i < b.n; i++) if (!b.m[i].dead && b.m[i].hp > 0 && CARDS[b.m[i].card].undead && !(b.m[i].flags & REBORN)) cand[nc++] = i;
        if (nc) b.m[cand[rng.below(nc)]].flags |= REBORN;
      }
      if (t.code == T_BEETLE_BAND && BEETLE_CARD >= 0 && ++t.use >= t.v[2]) {  // summon v4 Taunt Beetles
        t.use = 0;
        for (int q = 0; q < std::max(1, t.v[3]); q++) {
          Minion x = fresh(BEETLE_CARD, t.v[0] + b.beetleA, std::max(1, t.v[1] + b.beetleH));
          x.flags |= TAUNT;
          int pos = insertAt(s, d.ifr, x);
          if (pos < 0) continue;
          b.m[pos].ha = spawnAttackState(s, pos, d.m);
          shiftLeftDead(s, d.order, 1);
        }
      }
    }
    if (b.quillN > 0 && ++b.quillProg >= b.quillN) { b.quillProg = 0; b.gemH += 1; if (b.quillBoth) b.gemA += 1; }
    for (int i = 0; i < b.n; i++) {  // minions' own Avenge
      Minion &x = b.m[i];
      if (x.dead || x.hp <= 0) continue;
      if (def(x).effect == FX_TYCOON && ++x.av >= std::max(1, x.sd1 ? x.sd1 : 5)) {  // summon an Eternal Knight that attacks immediately
        x.av = 0;
        int myUid = x.uid;
        int tk = def(x).p3, a = CARDS[tk].baseAtk, h = CARDS[tk].baseHp;
        tokenBonus(s, tk, a, h);
        Minion e = fresh(tk, a, std::max(1, h));
        int pos = insertAt(s, d.ifr, e);
        if (pos >= 0) {
          b.m[pos].ha = spawnAttackState(s, pos, d.m);
          shiftLeftDead(s, d.order, 1);
          if (nImm[s] < 8) immQ[s][nImm[s]++] = b.m[pos].uid;
          i = indexOf(s, myUid);  // indexes moved
          if (i < 0) break;
        }
        continue;
      }
      if (def(x).effect == FX_STRIKER && ++x.av >= std::max(1, x.sd1 ? x.sd1 : 4)) {  // get p1 random Undead
        x.av = 0;
        for (int k = 0; k < std::max(1, def(x).p1) && b.nPoolU > 0 && b.nGot < 16; k++) {
          if (b.handN >= 10) break;
          b.got[b.nGot++] = {x.uid, POOLS[cur[s]].poolU[rng.below(b.nPoolU)]};
          addToHand(s, 1);
        }
        continue;
      }
      if (def(x).effect == FX_TW_DUSKMAW && ++x.av >= std::max(1, sdv(x, 1))) {
        x.av = 0;
        for (int j = 0; j < b.n; j++) if (!b.m[j].dead && CARDS[b.m[j].card].dragon) { b.m[j].atk += sdv(x, 2); b.m[j].hp += sdv(x, 3); b.m[j].maxHp += sdv(x, 3); }
        continue;
      }
      if (def(x).effect == FX_TW_GEOMANCER && ++x.av >= std::max(1, x.sd1 ? x.sd1 : 5)) {
        x.av = 0; int v = std::max(1, def(x).p1); b.gemA += v; b.gemH += v; addToHand(s, 1);
        continue;
      }
      if (def(x).effect == FX_WARDEN && ++x.av >= std::max(1, sdv(x, 1))) {  // its Attack as damage to the highest-Health enemy (golden twice)
        x.av = 0;
        Side &o = sd[1 - s];
        for (int r = 0; r < std::max(1, def(x).p1); r++) {
          int best = -1, nb = 0;
          for (int k = 0; k < o.n; k++) if (!o.m[k].dead && o.m[k].hp > 0) {
            if (best < 0 || o.m[k].hp > o.m[best].hp) { best = k; nb = 1; }
            else if (o.m[k].hp == o.m[best].hp && rng.below(++nb) == 0) best = k;
          }
          if (best < 0) break;
          damage(o.m[best], x.atk, &x);
        }
        continue;
      }
      if (def(x).effect == FX_CARRIER && ++x.av >= 4) {  // summon an Interceptor (7/7 + sd1, golden 14), then improve
        x.av = 0;
        int g = def(x).p1 >= 2 ? 1 : 0, step = g ? 14 : 7, v = step + x.sd1;
        x.sd1 += step;
        int myUid = x.uid, ic = INTERCEPTOR_CARDS[g];
        if (ic >= 0) summonAt(s, d, ic, 1, v, v);
        i = indexOf(s, myUid);
        if (i < 0) break;
        continue;
      }
      if (def(x).effect == FX_LURKER) { int v = std::max(1, def(x).p1); x.atk += v; x.hp += v; x.maxHp += v; continue; }  // Avenge (1): +1/+1
      if (def(x).effect == FX_PREACHER && ++x.av >= std::max(1, sdv(x, 1))) { x.av = 0; buffDeity(s, sdv(x, 2), sdv(x, 3)); continue; }  // Deity +sd2/+sd3
      if (def(x).effect == FX_RIBBITING && ++x.av >= std::max(1, sdv(x, 1))) { x.av = 0; b.spellA += sdv(x, 2); b.spellH += sdv(x, 3); continue; }
      if (def(x).effect == FX_DEFLECTOR && ++x.av >= std::max(1, def(x).sd[0] ? def(x).sd[0] : 3)) { x.av = 0; x.flags |= DS; x.dsc = std::max(1, x.dsc); }
    }
    // Blood Golem Sticker: a friendly Quilboar died -> a Golem with the stats of its Blood Gems
    if ((b.trinketBits & 256) && BLOOD_GOLEM_CARD >= 0 && CARDS[d.m.card].quilboar && (d.m.gemsA > 0 || d.m.gemsH > 0))
      summonAt(s, d, BLOOD_GOLEM_CARD, 1, d.m.gemsA, std::max(1, d.m.gemsH));
  }

  // Timewarped Nest Swarmer: your Beetles +sd3/+sd4 this game, summon one (golden two) sd1/sd2 Beetle(s)
  void nestSwarmer(int s, const Minion &src, Dead *d, int leftOfUid) {
    buffBeetles(s, sdv(src, 3), sdv(src, 4));
    if (BEETLE_CARD < 0) return;
    int a = sdv(src, 1) + sd[s].beetleA, h = sdv(src, 2) + sd[s].beetleH;
    int n = def(src).p1 >= 2 ? 2 : 1;
    if (d) { summonAt(s, *d, BEETLE_CARD, n, a, h); return; }
    for (int k = 0; k < n; k++) {
      int i = indexOf(s, leftOfUid);
      if (i < 0) return;
      if (insertAt(s, sd[s].n - i, fresh(BEETLE_CARD, a, std::max(1, h))) < 0) return;
    }
  }
  // trigger every Deathrattle of a living minion (Herald Sticker, Hawkstrider, Greenskeeper)
  void triggerDeathrattles(int s, int uid) {
    int i = indexOf(s, uid);
    if (i < 0 || sd[s].m[i].dead || !hasAnyDeathrattle(s, sd[s].m[i])) return;
    Dead d{sd[s].m[i], sd[s].n - 1 - i, 1000};
    int keep = phaseDeadN[s]; phaseDeadN[s] = 0;
    allDeathrattles(s, d);
    phaseDeadN[s] = keep;
  }

  // Devout Hellcaller: after another friendly Demon deals damage, gain +sd1/+sd2
  void hellcaller(int s, int dealerUid) {
    Side &b = sd[s];
    for (int i = 0; i < b.n; i++) {
      Minion &x = b.m[i];
      if (x.uid == dealerUid || def(x).effect != FX_HELLCALLER || (x.dead && x.hp <= 0)) continue;
      int a = x.sd1 ? x.sd1 : def(x).sd[0], h = x.sd2 ? x.sd2 : def(x).sd[1];
      x.atk += a; x.hp += h; x.maxHp += h;
    }
  }
  // Scarlet Survivor: once it reaches sd1 Attack, gain Divine Shield (once)
  void survivors() {
    for (int s = 0; s < 2; s++) for (int i = 0; i < sd[s].n; i++) {
      Minion &x = sd[s].m[i];
      if (x.dead || def(x).effect != FX_SURVIVOR || x.av) continue;
      if (x.atk >= (x.sd1 ? x.sd1 : 6)) { x.av = 1; x.flags |= DS; x.dsc = std::max(1, x.dsc); }
    }
  }

  // secrets reacting to a friendly death: Redemption (copy with 1 Health), Better Redemption (exact copy), Avenge (+3/+2)
  void deathSecrets(int s, Dead *dl, int n) {
    Side &b = sd[s];
    for (int k = 0; k < n; k++) {
      Dead &d = dl[k];
      for (int q = 0; q < b.nSecrets; q++) {
        int code = b.secrets[q];
        if (code == 10) {
          int c[MAX_BOARD], nc = 0;
          for (int i = 0; i < b.n; i++) if (!b.m[i].dead && b.m[i].hp > 0) c[nc++] = i;
          if (!nc) continue;
          b.secrets[q] = 0;
          Minion &t = b.m[c[rng.below(nc)]]; t.atk += 3; t.hp += 2; t.maxHp += 2;
        } else if ((code == 8 || code == 9) && b.n < MAX_BOARD) {
          b.secrets[q] = 0;
          const CardDef &cd = def(d.m);
          Minion x = fresh(d.m.card, cd.baseAtk, std::max(1, cd.baseHp));
          x.hp = 1;
          if (cd.keepSd) { x.sd1 = d.m.sd1; x.sd2 = d.m.sd2; x.sd3 = d.m.sd3; x.sd4 = d.m.sd4; }
          if (code == 9) { x.atk = d.m.atk; x.maxHp = x.hp = d.m.maxHp; x.flags = d.m.iflags; x.ench = d.m.ench; }
          int pos = insertAt(s, d.ifr, x);
          if (pos < 0) continue;
          b.m[pos].ha = spawnAttackState(s, pos, d.m);
          shiftLeftDead(s, d.order, 1);
          TR("redemption side %d %s\n", s, nm(x));
        }
      }
    }
  }

  // ---- death phase ----
  void processDeaths() {
    survivors();
    processDeathsInner();
    survivors();
    summonWhenSpace();
    drainImmediate();
  }
  void drainImmediate() {
    for (int s = 0; s < 2; s++) {
      while (nImm[s] > 0) {
        int uid = immQ[s][0];
        for (int k = 1; k < nImm[s]; k++) immQ[s][k - 1] = immQ[s][k];
        nImm[s]--;
        int i = indexOf(s, uid);
        if (i < 0 || sd[s].m[i].hp <= 0 || sd[1 - s].n == 0) continue;
        int keep = sd[s].m[i].ha;
        strike(s, uid);
        i = indexOf(s, uid);
        if (i >= 0) sd[s].m[i].ha = keep;
      }
    }
  }

  void processDeathsInner() {
    for (int guard = 0; guard < 20; guard++) {
      Dead dead[2][MAX_BOARD]; int nd[2] = {0, 0};
      for (int s = 0; s < 2; s++) {
        Side &b = sd[s];
        int alive = 0;
        for (int i = b.n - 1; i >= 0; i--) {
          if (b.m[i].dead) dead[s][nd[s]++] = {b.m[i], alive, 0};
          else alive++;
        }
        std::reverse(dead[s], dead[s] + nd[s]);  // left to right
        for (int k = 0; k < nd[s]; k++) dead[s][k].order = k;
        int k = 0;
        for (int i = 0; i < b.n; i++) if (!b.m[i].dead) b.m[k++] = b.m[i];
        b.n = k;
      }
      if (!nd[0] && !nd[1]) return;
      phaseNo++;
      for (int s = 0; s < 2; s++) { phaseDead[s] = dead[s]; phaseDeadN[s] = nd[s]; }
      int first = rng.below(2);
      for (int t = 0; t < 2; t++) {
        int s = t == 0 ? first : 1 - first;
        if (!nd[s]) continue;
        tryAwaken(s, nd[s]);  // a Deity waiting for space
        for (int k = 0; k < nd[s]; k++) {  // the combat's death log includes this whole phase (Y'Shaarj sees it)
          Side &b = sd[s]; Dead &d = dead[s][k];
          if (b.nDeaths < MAX_DEATHS) b.deaths[b.nDeaths++] = {d.m.card, d.m.atk, d.m.maxHp, d.m.isDeity};
        }
        if (Side::Trinket *tr = trinket(s, T_ETERNAL_UNDEAD))
          for (int k = 0; k < nd[s]; k++) if (CARDS[dead[s][k].m.card].undead) {  // Eternal Portrait: your Eternal Knights +v1/+v2 this game
            Side &b = sd[s];
            b.ekA += tr->v[0]; b.ekH += tr->v[1];
            for (int i = 0; i < b.n; i++) { Minion &x = b.m[i]; if (!x.dead && def(x).effect == FX_ETERNAL_KNIGHT) { x.atk += tr->v[0]; x.hp += tr->v[1]; x.maxHp += tr->v[1]; } }
          }
        {  // friendly deaths: Crypt Crawler mission, Shackled Shade / Timewarped Sabercat (Deathrattle minions)
          Side &b = sd[s];
          int drDead = 0;
          for (int k = 0; k < nd[s]; k++) if (hasAnyDeathrattle(s, dead[s][k].m)) drDead++;
          for (int i = 0; i < b.n; i++) {
            Minion &x = b.m[i];
            if (x.dead) continue;
            int fx = def(x).effect;
            if (fx == FX_SHACKLED && drDead) {
              int v = drDead * sdv(x, 1);
              undeadAttack(s, v);
            }
            if (fx == FX_SABERCAT && drDead) b.spellA += drDead * sdv(x, 1);
            if (fx == FX_CRYPT_CRAWLER && x.av >= 0) {  // sd1 = deaths left; then your Undead +sd2 Attack this game (once)
              x.av += nd[s];
              if (x.av >= std::max(1, sdv(x, 1))) {
                x.av = -1000000;
                int v = sdv(x, 2);
                undeadAttack(s, v);
              }
            }
          }
        }
        for (int k = 0; k < nd[s]; k++) {  // "after a friendly minion kills an enemy": Mutalisk (+3 Attack), Rokara (the killer +1 Attack)
          int ku = dead[s][k].m.killer;
          if (ku < 0) continue;
          Side &o = sd[1 - s];
          int ki = indexOf(1 - s, ku);
          for (int i = 0; i < o.n; i++) if (!o.m[i].dead && def(o.m[i]).effect == FX_MUTALISK) o.m[i].atk += 3 * std::max(1, def(o.m[i]).p1);
          bool rokara = false;
          for (int h = 0; h < o.nHx; h++) if (o.hx[h].fx == HP_ROKARA) rokara = true;
          if (rokara && ki >= 0) { o.m[ki].atk += 1; atkGained(o.m[ki], 1); }
        }
        for (int k = 0; k < nd[s]; k++) if (CARDS[dead[s][k].m.card].beast) {  // Timewarped Hyena: a friendly Beast died
          Side &b = sd[s];
          for (int i = 0; i < b.n; i++) { Minion &x = b.m[i]; if (!x.dead && def(x).effect == FX_TW_HYENA) { x.atk += sdv(x, 1); x.hp += sdv(x, 2); x.maxHp += sdv(x, 2); } }
        }
        for (int k = 0; k < nd[s]; k++) {  // Shadowy Construct: gain a dying friendly minion's maximum stats (p1 times per combat)
          Side &b = sd[s];
          for (int i = 0; i < b.n; i++) {
            Minion &x = b.m[i];
            if (x.dead || def(x).effect != FX_SHADOWY || x.sd4 >= std::max(1, def(x).p1)) continue;
            x.sd4++; x.atk += dead[s][k].m.atk; x.hp += dead[s][k].m.maxHp; x.maxHp += dead[s][k].m.maxHp;
          }
        }
        for (int k = 0; k < nd[s]; k++) if (CARDS[dead[s][k].m.card].mech) sd[s].mechDead++;
        for (int k = 0; k < nd[s]; k++) deathrattle(s, dead[s][k]);
        fishRemember(s, dead[s], nd[s]);
        for (int k = 0; k < nd[s]; k++) avenge(s, dead[s][k]);
        deathSecrets(s, dead[s], nd[s]);
        for (int k = 0; k < nd[s]; k++) if (CARDS[dead[s][k].m.card].effect == FX_ETERNAL_KNIGHT) {
          Side &b = sd[s];
          b.ekDead++;
          for (int i = 0; i < b.n; i++) {
            Minion &x = b.m[i];
            if (!x.dead && def(x).effect == FX_ETERNAL_KNIGHT) { x.atk += x.sd1; x.hp += x.sd2; x.maxHp += x.sd2; }
          }
        }
        for (int k = 0; k < nd[s]; k++) {
          Dead &d = dead[s][k];
          Side &b = sd[s];
          Deity &g = b.deity;
          if (g.has && !g.triggered && CARDS[d.m.card].aberration && !d.m.isDeity) {
            if (g.remaining > 0) g.remaining--;
            g.ifr = d.ifr;
            tryAwaken(s, d.order);
          }
        }
      }
      first = rng.below(2);
      for (int t = 0; t < 2; t++) {
        int s = t == 0 ? first : 1 - first;
        for (int k = 0; k < nd[s]; k++) {
          Dead &d = dead[s][k];
          if (!(d.m.flags & REBORN)) continue;
          Minion r = d.m;
          const CardDef &c = def(d.m);
          r.atk = c.baseAtk; r.hp = 1; r.maxHp = std::max(1, c.baseHp);  // comes back with 1 Health; its maximum is the card's
          r.flags = c.baseFlags & ~REBORN;
          if (!c.keepSd) { r.sd1 = c.sd[0]; r.sd2 = c.sd[1]; r.sd3 = c.sd[2]; r.sd4 = c.sd[3]; }  // some cards keep their values
          r.ench = 0;
          r.dead = false; r.uid = nextUid++; r.dsc = 1; r.gemsA = r.gemsH = 0; r.av = 0; r.rit = r.nm = r.nmG = 0; r.asmN = r.asmG = 0;
          if (d.m.ench & E_PERSIST) {  // Persisting Horror: Reborn with full stats and Bonus Keywords
            r.atk = d.m.atk; r.maxHp = d.m.maxHp; r.hp = d.m.maxHp; r.flags = d.m.iflags & ~REBORN; r.ench = d.m.ench & ~E_PERSIST;
          }
          if (d.m.isDeity) {  // a reborn Deity comes back with its stored stats, 1 health
            r.atk = std::max(0, sd[s].deity.atk); r.isDeity = true;
          }
          int pos = insertAt(s, d.ifr, r);
          if (pos >= 0) {
            sd[s].m[pos].ha = spawnAttackState(s, pos, d.m);
            shiftLeftDead(s, d.order, 1);
            for (int i = 0; i < sd[s].n; i++) {  // "after a friendly minion is Reborn"
              Minion &x = sd[s].m[i];
              if (i == pos || x.dead) continue;
              if (def(x).effect == FX_JELLY || def(x).effect == FX_BANSHEE) { x.atk += x.sd1; x.hp += x.sd2; x.maxHp += x.sd2; }
              if (def(x).effect == FX_BANSHEE) { x.flags |= DS; x.dsc = std::max(1, x.dsc); }
              if (def(x).effect == FX_ARFUS) { int v = x.atk * std::max(1, def(x).p1); sd[s].m[pos].atk += v; atkGained(sd[s].m[pos], v); }  // Arfus
            }
            int ra = sd[s].m[pos].atk;
            for (int i = 0; i < sd[s].n; i++) {  // Snazzy Phantom: right-most Undead +A/+A (A = the reborn minion's Attack, golden x2)
              const Minion &x = sd[s].m[i];
              if (x.dead || def(x).effect != FX_SNAZZY || ra <= 0) continue;
              int v = ra * std::max(1, def(x).p1);
              for (int j = sd[s].n - 1; j >= 0; j--) if (!sd[s].m[j].dead && CARDS[sd[s].m[j].card].undead) { sd[s].m[j].atk += v; sd[s].m[j].hp += v; sd[s].m[j].maxHp += v; break; }
            }
          }
        }
      }
      phaseDeadN[0] = phaseDeadN[1] = 0;
      dump("after-deaths");
      for (int k = 0; k < nPendingAwaken; k++) cthunSplit(pendingAwaken[k].side, pendingAwaken[k].uid);
      nPendingAwaken = 0;
    }
  }

  // leftmost minion that can attack and has not attacked this sweep; when everyone has, a new sweep starts
  int findAttacker(Side &a, bool commit) {
    for (int i = 0; i < a.n; i++) if (a.m[i].imm && a.m[i].atk > 0) return i;  // "attacks immediately" goes first
    int first = -1, firstFree = -1;
    for (int i = 0; i < a.n; i++) {
      if (a.m[i].atk <= 0) continue;
      if (first < 0) first = i;
      if (firstFree < 0 && a.m[i].ha == 0) firstFree = i;
    }
    if (first < 0) return -1;
    if (firstFree >= 0) return firstFree;
    if (commit) for (int i = 0; i < a.n; i++) a.m[i].ha = 0;
    return first;
  }

  // one attack of minion `uid` (with Windfury repeats); returns false if it could not attack
  bool strike(int s, int uid) {
    Side &a = sd[s], &d = sd[1 - s];
    int idx0 = indexOf(s, uid);
    if (idx0 < 0) return false;
    int times = (a.m[idx0].flags & MEGAWF) ? 4 : (a.m[idx0].flags & WINDFURY) ? 2 : 1;
    int prevAttacker = curAttacker;
    curAttacker = uid;
    for (int t = 0; t < times; t++) {
      int idx = -1;
      for (int i = 0; i < a.n; i++) if (a.m[i].uid == uid && !a.m[i].dead) idx = i;
      if (idx < 0 || d.n == 0 || a.m[idx].atk <= 0) break;
      Minion &att = a.m[idx];
      att.flags &= ~STEALTH;
      int ti = pickTarget(d);
      if (d.nSecrets) {  // defender's secrets may summon minions (indexes move)
        int defUid = d.m[ti].uid;
        onBeingAttacked(1 - s, defUid);
        ti = indexOf(1 - s, defUid);
        if (ti < 0) break;
      }
      {  // "whenever this is attacked" (Defense Mechanism, Nonchalant Napper)
        int defUid = d.m[ti].uid;
        onAttacked(1 - s, defUid);
        ti = indexOf(1 - s, defUid);
        if (ti < 0) break;
      }
      onAttack(s, att, d.m[ti].atk);  // Rally: after the target is chosen, before damage
      idx = indexOf(s, uid);
      if (idx < 0) break;
      if (CARDS[a.m[idx].card].effect == FX_JAILBIRD && !d.m[ti].dead) {  // Rally: a Golem with its stats (golden x2) attacks the target first
        Minion &j = a.m[idx];
        int mult = std::max(1, CARDS[j.card].p1);
        if (BLOOD_GOLEM_CARD >= 0 && a.n < MAX_BOARD) {
          Minion g = fresh(BLOOD_GOLEM_CARD, j.atk * mult, std::max(1, j.hp * mult));
          int gp = insertAt(s, a.n - idx, g);
          if (gp >= 0) {
            Minion &gm = a.m[gp]; gm.ha = 2;  // left of the cursor: next sweep
            Minion &tg = d.m[ti];
            int ga = gm.atk, ta = tg.atk;
            damage(tg, ga, &gm);
            damage(gm, ta, &tg);
          }
          idx = indexOf(s, uid);
          if (idx < 0) break;
        }
      }
      Minion &att2 = a.m[idx];
      bool eclImm = false;  // Eclipsion Illidari: your first (golden: two) attacking minion(s) Immune while attacking
      {
        int ch = 0;
        for (int g = 0; g < a.n; g++) if (!a.m[g].dead && def(a.m[g]).effect == FX_ECLIPSION) ch = std::max(ch, std::max(1, def(a.m[g]).p1));
        if (a.eclUsed < ch) { a.eclUsed++; eclImm = true; }
      }
      if (CARDS[att2.card].effect == FX_STRAIGHT_SHOT) {  // Rally: remove Reborn and Taunt from the target
        int tj = ti < d.n ? ti : -1;
        if (tj >= 0) d.m[tj].flags &= ~(REBORN | TAUNT);
      }
      if (CARDS[att2.card].effect == FX_RAVAGER) {  // Rally: its Attack as damage to the target and one (golden: both) neighbour(s)
        int v = att2.atk;
        int nb[2], nn = 0;
        if (ti > 0) nb[nn++] = ti - 1;
        if (ti + 1 < d.n) nb[nn++] = ti + 1;
        damage(d.m[ti], v, &att2);
        if (nn && CARDS[att2.card].p1 >= 2) for (int k = 0; k < nn; k++) damage(d.m[nb[k]], v, &att2);
        else if (nn) damage(d.m[nb[rng.below(nn)]], v, &att2);
      }
      if (CARDS[att2.card].effect == FX_COLOSSUS) {  // Rally: sd2 damage to the target's neighbours
        int v = sdv(att2, 2) ? sdv(att2, 2) : 2;
        int nb[2] = {ti > 0 ? d.m[ti - 1].uid : -1, ti + 1 < d.n ? d.m[ti + 1].uid : -1};
        for (int u : nb) { int k = u < 0 ? -1 : indexOf(1 - s, u); if (k >= 0) damage(d.m[k], v, &att2); }
      }
      Minion &def = d.m[ti];
      if (def.dead) {  // the target died before the attack landed: no combat damage
        afterFriendlyAttack(s, uid);
        processDeaths();
        continue;
      }
      int aAtk = att2.atk, dAtk = def.atk;
      TR("attack side %d %s#%d %d/%d -> %s#%d %d/%d\n", s, nm(att2), att2.uid, att2.atk, att2.hp, nm(def), def.uid, def.atk, def.hp);
      bool hadVenom = att2.flags & (VENOM | POISON);
      damage(def, (def.flags & RESILIENT) ? (aAtk + 1) / 2 : aAtk, &att2);  // Resilient: half damage when attacked (rounded up)
      if (CARDS[att2.card].effect == FX_WILDFIRE && def.dead && def.hp < 0) {  // excess damage to the neighbours
        int excess = -def.hp;
        int nb[2], nn = 0;
        if (ti > 0 && !d.m[ti - 1].dead) nb[nn++] = ti - 1;
        if (ti + 1 < d.n && !d.m[ti + 1].dead) nb[nn++] = ti + 1;
        Minion src = att2; if (hadVenom) src.flags |= VENOM; else src.flags &= ~(VENOM | POISON);
        if (nn && CARDS[att2.card].p1 >= 2) for (int k = 0; k < nn; k++) damage(d.m[nb[k]], excess, &src);
        else if (nn) damage(d.m[nb[rng.below(nn)]], excess, &src);
      }
      if (att2.flags & CLEAVE) {
        if (ti > 0) damage(d.m[ti - 1], aAtk, &att2);
        if (ti + 1 < d.n) damage(d.m[ti + 1], aAtk, &att2);
      }
      bool attHadDs = (att2.flags & DS) != 0;
      if (!(att2.ench & E_INVULN) && !eclImm && CARDS[att2.card].effect != FX_VIPER) damage(att2, dAtk, &def);  // Invulnerability / Viper: Immune while attacking  // Invulnerability: Immune while attacking
      if (CARDS[att2.card].demon && aAtk > 0) hellcaller(s, att2.uid);
      if (CARDS[def.card].demon && dAtk > 0 && !attHadDs) hellcaller(1 - s, def.uid);
      bool quil = CARDS[att2.card].quilboar;
      afterFriendlyAttack(s, uid);  // "after a friendly minion attacks" resolves before the death phase
      processDeaths();
      if (quil && (a.trinketBits & 2))  // Jar o' Gems (a trinket: after the death phase)
        for (int i = 0; i < a.n; i++) if (!a.m[i].dead && a.m[i].hp > 0 && CARDS[a.m[i].card].quilboar) playGems(s, a.m[i], 1);
    }
    curAttacker = prevAttacker;
    return true;
  }

  void enterMate(int k) {
    sd[k] = *mate[k]; mate[k] = nullptr; cur[k] = k + 2;
    if (sd[k].deity.has) { sd[k].deity.atk += mateDeityA[k]; sd[k].deity.hp += mateDeityH[k]; }
    TR("side %d: teammate enters (%d minions)\n", k, sd[k].n);
    dump("mate");
  }

  // Duos: the boards that entered get their Start of Combat; then the side with more minions attacks first
  int afterEntry(int mask) {
    int a = sd[0].n > sd[1].n ? 0 : sd[1].n > sd[0].n ? 1 : rng.below(2);
    socMask = mask; startOfCombat(a); socMask = 3;
    return a;
  }

  void attack(int s, int ai) {
    Side &a = sd[s];
    int uid = a.m[ai].uid;
    if (a.m[ai].imm) a.m[ai].imm = false;                // an immediate attack does not move the cursor
    else for (int i = 0; i < ai; i++) a.m[i].ha = 2;  // the cursor passes everything to its left
    strike(s, uid);
    for (int i = 0; i < a.n; i++) if (a.m[i].uid == uid) a.m[i].ha = 1;
  }

  int run() {
    dump("start");
    int s;
    if (sd[0].n != sd[1].n) s = sd[0].n > sd[1].n ? 0 : 1;
    else s = rng.below(2);
    startOfCombat(s);
    for (int step = 0; step < 4000; step++) {
      if (sd[0].n == 0 || sd[1].n == 0) {
        // Duos: an emptied board is replaced by the teammate's (as in the game)
        int mask = 0;
        for (int k = 0; k < 2; k++) if (sd[k].n == 0 && mate[k]) { enterMate(k); mask |= 1 << k; }
        if (!mask || sd[0].n == 0 || sd[1].n == 0) break;
        s = afterEntry(mask);
        continue;
      }
      int ai = findAttacker(sd[s], true);
      if (ai < 0) {
        if (findAttacker(sd[1 - s], false) < 0) {
          // stalemate: in Duos both boards are cleared and the teammates come in
          if (!mate[0] && !mate[1]) break;
          int mask = 0;
          for (int k = 0; k < 2; k++) { sd[k].n = 0; if (mate[k]) { enterMate(k); mask |= 1 << k; } }
          if (sd[0].n && sd[1].n) s = afterEntry(mask);
          continue;
        }
        s = 1 - s;
        continue;
      }
      attack(s, ai);
      s = 1 - s;
    }
    dump("end");
    if ((sd[0].n == 0) == (sd[1].n == 0)) return 0;
    int w = sd[0].n ? 0 : 1;
    int dmg = sd[w].heroTier;
    for (int i = 0; i < sd[w].n; i++) dmg += def(sd[w].m[i]).tier;
    if (mate[w])  // Duos: the teammate's board that did not fight counts too (up to 7 minions in all)
      for (int i = 0; i < mate[w]->n && sd[w].n + i < 7; i++) dmg += CARDS[mate[w]->m[i].card].tier;
    if (DAMAGE_CAP > 0) dmg = std::min(dmg, DAMAGE_CAP);
    return w == 0 ? dmg : -dmg;
  }
};

struct Totals {
  uint64_t won = 0, tied = 0, lost = 0, wonLethal = 0, lostLethal = 0;
  uint64_t dmgWon[MAX_DMG] = {0}, dmgLost[MAX_DMG] = {0};
};

struct RunParams { long long maxSims = 100000; int threads = 4; int timeMs = 5000; uint64_t seed = 0; };

// read the protocol (up to and including RUN); returns 0, or 2 on bad input (message in `err`)
static int parseInput(std::istream &is, Side init[4], RunParams &rp, std::string &err) {
  std::string line;
  int uid = 1, maxRef = -1;
  bool ran = false, negRef = false;
  auto ref = [&](int c) { if (c < 0) negRef = true; maxRef = std::max(maxRef, c); };  // card indices to check once all CARD lines are read
  auto side = [&](std::istringstream &in, int &s) { if ((in >> s) && s >= 0 && s <= 3) return true; err = "bad side"; return false; };
  while (std::getline(is, line)) {
    std::istringstream in(line);
    std::string cmd; in >> cmd;
    if (cmd == "CARD") {
      int idx; CardDef c; int kind;
      if (!(in >> idx) || idx < 0 || idx > 65535) { err = "bad card idx"; return 2; }
      in >> c.tier >> c.baseAtk >> c.baseHp >> c.baseFlags >> kind >> c.effect >> c.p1 >> c.p2;
      in >> c.p3 >> c.p4;
      in >> c.sd[0] >> c.sd[1] >> c.sd[2] >> c.sd[3];
      c.aberration = kind & K_ABERRATION; c.beetle = kind & K_BEETLE; c.deathrattle = kind & K_DEATHRATTLE; c.beast = kind & K_BEAST; c.rally = kind & K_RALLY; c.keepSd = kind & K_KEEP_SD_ON_REBORN; c.dragon = kind & K_DRAGON; c.quilboar = kind & K_QUILBOAR; c.murloc = kind & K_MURLOC; c.undead = kind & K_UNDEAD; c.elemental = kind & K_ELEMENTAL; c.naga = kind & K_NAGA; c.demon = kind & K_DEMON; c.pirate = kind & K_PIRATE; c.mech = kind & K_MECH; c.golden = kind & K_GOLDEN;
      c.types = kind & (K_BEAST | K_DRAGON | K_QUILBOAR | K_MURLOC | K_UNDEAD | K_ELEMENTAL | K_NAGA | K_DEMON | K_PIRATE | K_MECH | K_ABERRATION);
      if ((int)CARDS.size() <= idx) CARDS.resize(idx + 1);
      CARDS[idx] = c;
    } else if (cmd == "NAME") {
      int idx; std::string name; in >> idx; std::getline(in, name);
      if ((int)NAMES.size() <= idx) NAMES.resize(idx + 1);
      NAMES[idx] = name.size() > 1 ? name.substr(1, 14) : name;
    } else if (cmd == "TOKEN") {
      std::string what; int idx; in >> what >> idx; ref(idx);
      if (what == "GOLEM") GOLEM_CARD = idx;
      if (what == "IMP") IMP_CARD = idx;
      if (what == "EARTH") EARTH_CARD = idx;
      if (what == "MSCOUT") MSCOUT_CARD = idx;
      if (what == "SKELETON") SKELETON_CARD = idx;
      if (what == "BEETLE") BEETLE_CARD = idx;
      if (what == "SNAKE") SNAKE_CARD = idx;
      if (what == "COBRA") COBRA_CARD = idx;
      if (what == "CONVERTER") CONVERTER_CARDS[0] = idx;
      if (what == "CONVERTER_G") CONVERTER_CARDS[1] = idx;
      if (what == "WHELP") WHELP_CARD = idx;
      if (what == "TENTACLE") TENTACLE_CARD = idx;
      if (what == "BLOOD_GOLEM") BLOOD_GOLEM_CARD = idx;
      if (what == "FROSTLING") FROSTLING_CARD = idx;
      if (what == "TENTACLE_AB") TENTACLE_AB_CARD = idx;
      if (what == "AUTOMATON") AUTOMATON_CARDS[0] = idx;
      if (what == "INTERCEPTOR") INTERCEPTOR_CARDS[0] = idx;
      if (what == "INTERCEPTOR_G") INTERCEPTOR_CARDS[1] = idx;
      if (what == "AUTOMATON_G") AUTOMATON_CARDS[1] = idx;
      if (what == "NIGHTMARE") NIGHTMARE_CARDS[0] = idx;
      if (what == "NIGHTMARE_G") NIGHTMARE_CARDS[1] = idx;
      if (what == "SKELETON1") SKELETON_TOKEN = idx;
    } else if (cmd == "HANDADD") {
      int idx, n; in >> idx >> n; if (idx >= 0 && idx < (int)CARDS.size()) CARDS[idx].handAdd = n;
    } else if (cmd == "HANDN") {
      int s; if (!side(in, s)) return 2; in >> init[s].handN;
    } else if (cmd == "UNDEADATK") {
      int s; if (!side(in, s)) return 2; in >> init[s].undeadAtk;
    } else if (cmd == "BEASTBONUS") {  // Goldrinn's Blessing so far: newly summoned Beasts get +a/+h
      int s, a, h; if (!side(in, s)) return 2; in >> a >> h; init[s].beastAtk += a; init[s].beastHp += h;
    } else if (cmd == "POOL") {
      int s, c; if (!side(in, s)) return 2; while (in >> c) { ref(c); if (init[s].nPool < 256) POOLS[s].pool[init[s].nPool++] = c; }
    } else if (cmd == "POOLBC") {
      int c; while (in >> c) { ref(c); POOL_BC.push_back(c); }
    } else if (cmd == "GOLD") {  // GOLD card goldenCard
      int c, g; in >> c >> g;
      if (c >= 0) { if ((int)GOLDEN_OF.size() <= c) GOLDEN_OF.resize(c + 1, -1); GOLDEN_OF[c] = g; }
    } else if (cmd == "POOLT") {
      int t, c; in >> t; while (in >> c) { ref(c); if (t >= 0 && t < 8) POOL_TIER[t].push_back(c); }
    } else if (cmd == "XDR") {  // XDR side minionIndex code count: an extra Deathrattle on a minion (copied / gained)
      int s, i, code, n; if (!side(in, s)) return 2; in >> i >> code >> n;
      for (int k = 0; k < n && init[s].nGained < MAX_GAINED; k++) init[s].gained[init[s].nGained++] = {1000000 + i, code, 0, 0, 0, 0};
    } else if (cmd == "AUTOMATON") {
      int s; if (!side(in, s)) return 2; in >> init[s].automN;
    } else if (cmd == "ELEMPLAYED") {
      int s; if (!side(in, s)) return 2; in >> init[s].elemPlayed;
    } else if (cmd == "POOLDR") {
      int s, c; if (!side(in, s)) return 2; while (in >> c) { ref(c); if (init[s].nPoolDr < 256) POOLS[s].poolDr[init[s].nPoolDr++] = c; }
    } else if (cmd == "TRINKET") {
      int s; Side::Trinket t{}; if (!side(in, s)) return 2; in >> t.code >> t.v[0] >> t.v[1] >> t.v[2] >> t.v[3];
      if (init[s].nTrk < 16) init[s].trk[init[s].nTrk++] = t;
    } else if (cmd == "POOLPIR") {
      int s, c; if (!side(in, s)) return 2; while (in >> c) { ref(c); if (init[s].nPoolPir < 256) POOLS[s].poolPir[init[s].nPoolPir++] = c; }
    } else if (cmd == "HANDST") {
      int s; if (!side(in, s)) return 2; in >> init[s].handSumA >> init[s].handSumH >> init[s].handMaxA;
    } else if (cmd == "POOLU") {
      int s, c; if (!side(in, s)) return 2; while (in >> c) { ref(c); if (init[s].nPoolU < 256) POOLS[s].poolU[init[s].nPoolU++] = c; }
    } else if (cmd == "EKDEAD") {
      int s; if (!side(in, s)) return 2; in >> init[s].ekDead;
    } else if (cmd == "QUILL") {
      int s, both = 0; if (!side(in, s)) return 2; in >> init[s].quillN; if (in >> both) init[s].quillBoth = both != 0;
    } else if (cmd == "TURN") {
      in >> TURN;
    } else if (cmd == "HAND") {
      int s; Side::HandSoc h; if (!side(in, s)) return 2; in >> h.card >> h.atk >> h.hp >> h.flags;
      if (init[s].nHand < 10) init[s].hand[init[s].nHand++] = h;
    } else if (cmd == "SECRET") {
      int s, code; if (!side(in, s)) return 2; in >> code; if (init[s].nSecrets < 6) init[s].secrets[init[s].nSecrets++] = code;
    } else if (cmd == "LOCKLOAD") {
      int s; Side::HandSoc h; if (!side(in, s)) return 2; in >> h.card >> h.atk >> h.hp >> h.flags;
      init[s].lnl = h; init[s].lnlReady = true;
    } else if (cmd == "HANDSOC") {
      int s; Side::HandSoc h; if (!side(in, s)) return 2; in >> h.card >> h.atk >> h.hp >> h.flags;
      if (init[s].nHandSoc < 10) init[s].handSoc[init[s].nHandSoc++] = h;
    } else if (cmd == "BOON") {
      int s; if (!side(in, s)) return 2; in >> init[s].boonLeft >> init[s].boonA >> init[s].boonH;
    } else if (cmd == "TRINKETS") {
      int s; if (!side(in, s)) return 2; in >> init[s].trinketBits;
    } else if (cmd == "GI") {
      int s, portrait = 0; if (!side(in, s)) return 2; in >> init[s].gemA >> init[s].gemH;
      in >> init[s].spellA >> init[s].spellH >> init[s].lobster >> init[s].auraA >> init[s].auraH >> portrait;
      init[s].slasherPortrait = portrait != 0;
    } else if (cmd == "HERO") {
      int s, fx, used; if (!side(in, s)) return 2; in >> fx >> used;
      if (fx >= HP_DIE_INSECTS) {  // newer hero powers: a list (a hero may have two)
        Side::HeroX h{fx, used != 0, 0, 0, 0}; in >> h.p1 >> h.p2; if (!(in >> h.p3)) h.p3 = 0;
        if (init[s].nHx < 4) init[s].hx[init[s].nHx++] = h;
      } else {
        init[s].heroFx = fx; init[s].heroUsed = used != 0;
        in >> init[s].heroP1 >> init[s].heroP2;
      }
    } else if (cmd == "CAP") {
      in >> DAMAGE_CAP;
    } else if (cmd == "SIDE") { int s; if (!side(in, s)) return 2; in >> init[s].heroHp >> init[s].heroTier; }
    else if (cmd == "MIN") {
      int s; Minion m{}; if (!side(in, s)) return 2; in >> m.card >> m.atk >> m.hp >> m.maxHp >> m.flags;
      int v[4] = {INT32_MIN, INT32_MIN, INT32_MIN, INT32_MIN};
      in >> v[0] >> v[1] >> v[2] >> v[3];
      m.ench = 0; in >> m.ench;
      m.dsc = 1; { int c = 0; if (in >> c && c > 1) m.dsc = c; }
      m.gemsA = m.gemsH = 0; m.av = 0; in >> m.gemsA >> m.gemsH;
      m.rit = m.nm = m.nmG = 0; in >> m.rit >> m.nm >> m.nmG;
      m.asmN = m.asmG = 0; in >> m.asmN >> m.asmG;
      m.iflags = m.flags;
      if (m.card >= 0 && m.card < (int)CARDS.size()) for (int k = 0; k < 4; k++) if (v[k] == INT32_MIN) v[k] = CARDS[m.card].sd[k];
      m.sd1 = v[0]; m.sd2 = v[1]; m.sd3 = v[2]; m.sd4 = v[3];
      if (init[s].n < MAX_BOARD) { m.killer = -1; m.imm = false; m.ha = 0; m.phase = 0; m.uid = uid++; m.dead = false; m.isDeity = false; init[s].m[init[s].n++] = m; }
    } else if (cmd == "DEITY") {
      int s, rb; Deity d; d.has = true; if (!side(in, s)) return 2; in >> d.remaining >> d.atk >> d.hp >> d.card >> rb; d.reborn = rb != 0;
      init[s].deity = d;
    } else if (cmd == "RUN") { ran = true; in >> rp.maxSims >> rp.threads >> rp.timeMs >> rp.seed; break; }
  }
  if (!ran) { err = "no RUN line"; return 2; }
  if (negRef || maxRef >= (int)CARDS.size()) { err = "bad card index in pool/token"; return 2; }
  for (int s = 0; s < 4; s++)
    for (int k = 0; k < init[s].nGained; k++) if (init[s].gained[k].owner >= 1000000) {
      int i = init[s].gained[k].owner - 1000000;
      init[s].gained[k].owner = i < init[s].n ? init[s].m[i].uid : -1;
    }
  for (int s = 0; s < 4; s++) {
    for (int i = 0; i < init[s].n; i++) if (init[s].m[i].card < 0 || init[s].m[i].card >= (int)CARDS.size()) { err = "bad card index"; return 2; }
    if (init[s].deity.has && (init[s].deity.card < 0 || init[s].deity.card >= (int)CARDS.size())) { err = "bad deity card"; return 2; }
  }
  if (!rp.seed) rp.seed = (uint64_t)std::chrono::high_resolution_clock::now().time_since_epoch().count();
  if (getenv("BGSIM_TRACE")) { TRACE = true; rp.maxSims = std::min<long long>(rp.maxSims, 1); rp.threads = 1; }
  if (rp.threads < 1) rp.threads = 1;
  return 0;
}

// one worker: claims batches of simulations until the quota is reached or the time budget is spent
template <class Claim, class Stop>
static void simulateLoop(const Side init[4], Totals &T, uint64_t seed, long long maxSims, Claim claim, Stop stopped,
                         std::chrono::steady_clock::time_point t0, int timeMs) {
  Rng rng(seed);
  const int BATCH = 1024;
  while (!stopped()) {
    long long start = claim(BATCH);
    if (start >= maxSims) break;
    long long end = std::min<long long>(start + BATCH, maxSims);
    for (long long i = start; i < end; i++) {
      Combat c(rng);
      c.sd[0] = init[0]; c.sd[1] = init[1];
      c.init4 = init;
      c.mate[0] = init[2].heroHp > 0 ? &init[2] : nullptr; c.mate[1] = init[3].heroHp > 0 ? &init[3] : nullptr;
      int r = c.run();
      if (r > 0) { T.won++; T.dmgWon[std::min(r, MAX_DMG - 1)]++; if (r >= init[1].heroHp) T.wonLethal++; }
      else if (r < 0) { T.lost++; T.dmgLost[std::min(-r, MAX_DMG - 1)]++; if (-r >= init[0].heroHp) T.lostLethal++; }
      else T.tied++;
    }
    if (std::chrono::steady_clock::now() - t0 > std::chrono::milliseconds(timeMs)) break;
  }
}

// run the simulations; returns the result JSON (one line)
static std::string simulate(const Side init[4], const RunParams &rp) {
  auto t0 = std::chrono::steady_clock::now();
  std::vector<Totals> tot(rp.threads);
#ifdef BGSIM_WASM
  // WebAssembly build: single-threaded; the host runs several instances in parallel (src/native/wasm.js)
  long long claimed = 0;
  simulateLoop(init, tot[0], rp.seed + 0x1000193ULL, rp.maxSims,
               [&](int n) { long long s = claimed; claimed += n; return s; }, [] { return false; }, t0, rp.timeMs);
#else
  std::atomic<long long> claimed{0};
  std::atomic<bool> stop{false};
  std::vector<std::thread> pool;
  for (int t = 0; t < rp.threads; t++) {
    pool.emplace_back([&, t] {
      simulateLoop(init, tot[t], rp.seed + 0x1000193ULL * (t + 1), rp.maxSims,
                   [&](int n) { return claimed.fetch_add(n); }, [&] { return stop.load(std::memory_order_relaxed); }, t0, rp.timeMs);
      stop = true;  // time budget spent (or quota reached): the others stop after their current batch
    });
  }
  for (auto &th : pool) th.join();
#endif
  Totals S;
  for (auto &T : tot) {
    S.won += T.won; S.tied += T.tied; S.lost += T.lost; S.wonLethal += T.wonLethal; S.lostLethal += T.lostLethal;
    for (int i = 0; i < MAX_DMG; i++) { S.dmgWon[i] += T.dmgWon[i]; S.dmgLost[i] += T.dmgLost[i]; }
  }
  double ms = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - t0).count();
  auto hist = [](const uint64_t *h) {
    std::string o = "{"; bool f = true;
    for (int i = 0; i < MAX_DMG; i++) if (h[i]) { o += (f ? "\"" : ",\"") + std::to_string(i) + "\":" + std::to_string(h[i]); f = false; }
    return o + "}";
  };
  char head[320];
  snprintf(head, sizeof head, "{\"won\":%llu,\"tied\":%llu,\"lost\":%llu,\"wonLethal\":%llu,\"lostLethal\":%llu,\"elapsedMs\":%.1f,",
           (unsigned long long)S.won, (unsigned long long)S.tied, (unsigned long long)S.lost, (unsigned long long)S.wonLethal,
           (unsigned long long)S.lostLethal, ms);
  return std::string(head) + "\"dmgWon\":" + hist(S.dmgWon) + ",\"dmgLost\":" + hist(S.dmgLost) + "}\n";
}

#ifdef BGSIM_WASM
// WebAssembly (reactor) API. The host instantiates a fresh module instance per run, so globals start clean.
//   p = bgsim_input(len); write `len` bytes of protocol text at p; r = bgsim_run(len); read bgsim_result_len() bytes at r.
static char *g_in = nullptr;
static std::string g_out;
extern "C" __attribute__((export_name("bgsim_input"))) char *bgsim_input(int len) { free(g_in); g_in = (char *)malloc(len + 1); return g_in; }
extern "C" __attribute__((export_name("bgsim_run"))) const char *bgsim_run(int len) {
  std::istringstream is(std::string(g_in, len));
  static Side init[4];
  RunParams rp;
  std::string err;
  if (parseInput(is, init, rp, err)) g_out = "{\"error\":\"" + err + "\"}\n";
  else g_out = simulate(init, rp);
  return g_out.c_str();
}
extern "C" __attribute__((export_name("bgsim_result_len"))) int bgsim_result_len() { return (int)g_out.size(); }
#else
int main() {
  std::ios::sync_with_stdio(false);
  static Side init[4];
  RunParams rp;
  std::string err;
  if (parseInput(std::cin, init, rp, err)) { fprintf(stderr, "%s\n", err.c_str()); return 2; }
  fputs(simulate(init, rp).c_str(), stdout);
  return 0;
}
#endif
