// hsmem — READ-ONLY reader of the Battlegrounds rating (and, with --races, the match's minion types) from a running Hearthstone.exe (Wine, Mono runtime).
// Never writes to the game process. Needs CAP_SYS_PTRACE when kernel.yama.ptrace_scope=1:
//   sudo setcap cap_sys_ptrace+ep hsmem
//
// How it finds the data without hard-coded offsets:
//   1. class name string "NetCacheBaconRatingInfo" in the loaded metadata
//   2. MonoClassField records {type*, name*, parent*, int offset} whose name is "<Rating>k__BackingField"
//      and whose parent MonoClass has a pointer to that class name   -> klass + field offsets
//   3. MonoVTable candidates (qword == klass), then objects whose first qword is such a vtable
// Output: JSON on stdout.
#define _GNU_SOURCE
#include <dirent.h>
#include <fcntl.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

typedef struct { uint64_t lo, hi; int w; } Region;
static Region *regs; static int nregs;
static int memfd;
static uint8_t *buf;
#define CHUNK (1u << 20)

static int find_pid(void) {
  DIR *d = opendir("/proc"); struct dirent *e; int found = 0;
  while ((e = readdir(d))) {
    int pid = atoi(e->d_name); if (pid <= 0) continue;
    char p[64], cmd[4096]; snprintf(p, sizeof p, "/proc/%d/cmdline", pid);
    int fd = open(p, O_RDONLY); if (fd < 0) continue;
    ssize_t n = read(fd, cmd, sizeof cmd - 1); close(fd); if (n <= 0) continue;
    cmd[n] = 0; // first argv only
    const char *base = strrchr(cmd, '\\'); base = base ? base + 1 : cmd;
    const char *b2 = strrchr(base, '/'); base = b2 ? b2 + 1 : base;
    if (strcasecmp(base, "Hearthstone.exe") == 0) { found = pid; break; }
  }
  closedir(d); return found;
}

static void load_maps(int pid) {
  char p[64]; snprintf(p, sizeof p, "/proc/%d/maps", pid);
  FILE *f = fopen(p, "r"); char line[1024]; int cap = 1024; regs = malloc(cap * sizeof *regs);
  while (fgets(line, sizeof line, f)) {
    uint64_t lo, hi; char perm[8];
    if (sscanf(line, "%lx-%lx %7s", &lo, &hi, perm) != 3) continue;
    if (perm[0] != 'r') continue;
    if (strstr(line, "[vvar]") || strstr(line, "[vsyscall]")) continue;
    if (nregs == cap) regs = realloc(regs, (cap *= 2) * sizeof *regs);
    regs[nregs++] = (Region){lo, hi, perm[1] == 'w'};
  }
  fclose(f);
}

static int rd(uint64_t addr, void *out, size_t n) { return pread(memfd, out, n, (off_t)addr) == (ssize_t)n; }
static uint64_t rq(uint64_t a) { uint64_t v = 0; rd(a, &v, 8); return v; }
static int32_t ri(uint64_t a) { int32_t v = 0; rd(a, &v, 4); return v; }
static int rstr(uint64_t a, char *out, int max) {
  if (!rd(a, out, max - 1)) { out[0] = 0; return 0; }
  out[max - 1] = 0; for (int i = 0; out[i]; i++) if (out[i] < 32 || out[i] > 126) { out[0] = 0; return 0; }
  return (int)strlen(out);
}

// --- scanning helpers ---
typedef struct { uint64_t *v; int n, cap; } Vec;
static void push(Vec *v, uint64_t x) { if (v->n == v->cap) v->v = realloc(v->v, (v->cap = v->cap ? v->cap * 2 : 64) * 8); v->v[v->n++] = x; }
static int cmpu(const void *a, const void *b) { uint64_t x = *(uint64_t *)a, y = *(uint64_t *)b; return x < y ? -1 : x > y; }
static int has(const Vec *set, uint64_t x) { return bsearch(&x, set->v, set->n, 8, cmpu) != NULL; }

// find byte pattern occurrences (returns addresses of pattern start)
static void scan_bytes(const uint8_t *pat, size_t plen, Vec *out, int max) {
  for (int r = 0; r < nregs; r++)
    for (uint64_t a = regs[r].lo; a < regs[r].hi; a += CHUNK - plen) {
      size_t n = regs[r].hi - a < CHUNK ? regs[r].hi - a : CHUNK;
      ssize_t got = pread(memfd, buf, n, (off_t)a);
      if (got >= (ssize_t)plen) {
        uint8_t *p = buf, *end = buf + got;
        while ((p = memmem(p, end - p, pat, plen))) { push(out, a + (p - buf)); if (out->n >= max) return; p++; }
      }
      if (n < CHUNK) break; // last piece of the region (unreadable chunks are just skipped)
    }
}
// find aligned qwords whose value is in `set`; records (location, value)
static void scan_ptrs(const Vec *set, Vec *loc, Vec *val) {
  for (int r = 0; r < nregs; r++) if (regs[r].w)
    for (uint64_t a = regs[r].lo; a < regs[r].hi; a += CHUNK) {
      size_t n = regs[r].hi - a < CHUNK ? regs[r].hi - a : CHUNK;
      ssize_t got = pread(memfd, buf, n, (off_t)a); if (got <= 0) continue;
      uint64_t *q = (uint64_t *)buf; size_t cnt = got / 8;
      for (size_t i = 0; i < cnt; i++) if (q[i] >= set->v[0] && q[i] <= set->v[set->n - 1] && has(set, q[i])) { push(loc, a + i * 8); push(val, q[i]); }
    }
}

static void print_objects(uint64_t klass, Vec *vt, char names[][64], int *offs, int nf, int ratingOff) {
  // objects: first qword == a vtable candidate; keep plausible ones, then count inbound references
  qsort(vt->v, vt->n, 8, cmpu);
  Vec ol = {0}, ov = {0}; if (vt->n) scan_ptrs(vt, &ol, &ov);
  Vec good = {0}, goodVt = {0};
  for (int i = 0; i < ol.n; i++) {
    uint64_t obj = ol.v[i];
    if (ov.v[i] == klass) continue;                       // MonoClass self/element pointers, not objects
    if (rq(ov.v[i]) != klass) continue;                   // a real MonoVTable starts with its klass
    int ok = 1;
    for (int f = 0; f < nf; f++) { int32_t v = ri(obj + offs[f]); if (v < 0 || v > 40000) ok = 0; }
    if (!ok || ri(obj + ratingOff) <= 0) continue;
    push(&good, obj); push(&goodVt, ov.v[i]);
  }
  // inbound references: the live instance is referenced from NetCache's dictionary
  int refs[256] = {0}; static uint64_t slots[256][8];
  if (good.n) {
    Vec gs = {0}; for (int i = 0; i < good.n; i++) push(&gs, good.v[i]);
    qsort(gs.v, gs.n, 8, cmpu);
    Vec rl = {0}, rv = {0}; scan_ptrs(&gs, &rl, &rv);
    for (int j = 0; j < rv.n; j++) for (int i = 0; i < good.n && i < 256; i++) if (rv.v[j] == good.v[i]) {
      if (refs[i] < 8) slots[i][refs[i]] = rl.v[j];
      refs[i]++;
    }
  }
  printf("\"objects\":[");
  for (int i = 0; i < good.n; i++) {
    printf("%s{\"addr\":\"0x%lx\",\"vtable\":\"0x%lx\",\"refs\":%d", i ? "," : "", good.v[i], goodVt.v[i], i < 256 ? refs[i] : 0);
    // where the references are: --peek re-reads just these slots (NetCache keeps its entry slot, the object changes)
    if (i < 256 && refs[i]) { printf(",\"slots\":["); for (int k = 0; k < refs[i] && k < 8; k++) printf("%s\"0x%lx\"", k ? "," : "", slots[i][k]); printf("]"); }
    for (int f = 0; f < nf; f++) {
      char key[64]; strcpy(key, names[f]); char *lt = strchr(key, '<'), *gt = strchr(key, '>');
      if (lt && gt) { *gt = 0; memmove(key, lt + 1, strlen(lt)); }
      printf(",\"%s\":%d", key, ri(good.v[i] + offs[f]));
    }
    printf("}");
  }
  printf("]");
}

// ---------------------------------------------------------------------------------------------
// --races: minion types of the current Battlegrounds match, from GameState
//   m_availableRacesInBattlegroundsExcludingAmalgam / m_missingRacesInBattlegrounds /
//   m_inactiveRacesInBattlegrounds  (each a List<TAG_RACE>; List: _items@16 _size@24; int[]: len@24 data@32)
// usage: hsmem --races                                   discovery (~1 min), prints klass/vtable/offsets for caching
//        hsmem --races KLASS VTABLE AV,MI,IN [OBJ]       fast: only scans for GameState objects (or reads OBJ)
static const char *race_name(int r) {
  switch (r) {
    case 11: return "UNDEAD"; case 14: return "MURLOC"; case 15: return "DEMON"; case 17: return "MECH";
    case 18: return "ELEMENTAL"; case 20: return "BEAST"; case 23: return "PIRATE"; case 24: return "DRAGON";
    case 43: return "QUILBOAR"; case 92: return "NAGA"; case 126: return "ABERRATION";
  }
  return NULL;
}
// reads a List<int>; returns count or -1 when it does not look like one
static int read_int_list(uint64_t list, int *out, int max) {
  if (!list || list >= (1ull << 47)) return -1;
  uint64_t items = rq(list + 16); int32_t size = ri(list + 24);
  if (size < 0 || size > max) return -1;
  if (!items) return size == 0 ? 0 : -1;
  uint64_t len = rq(items + 24);
  if (len < (uint64_t)size || len > 1024) return -1;
  if (size && !rd(items + 32, out, 4 * (size_t)size)) return -1;
  return size;
}
static void print_races(const char *key, const int *v, int n) {
  printf("\"%s\":[", key);
  for (int i = 0; i < n; i++) { const char *nm = race_name(v[i]); if (nm) printf("%s\"%s\"", i ? "," : "", nm); else printf("%s\"RACE_%d\"", i ? "," : "", v[i]); }
  printf("]");
}
// a GameState object: avail list holds 1..12 known tribes; the other lists are valid (or absent)
static int good_gamestate(uint64_t obj, const int *off, int *lists, int *counts) {
  for (int k = 0; k < 3; k++) {
    counts[k] = off[k] > 0 ? read_int_list(rq(obj + off[k]), lists + 16 * k, 16) : 0;
    if (counts[k] < 0) return 0;
    for (int i = 0; i < counts[k]; i++) if (!race_name(lists[16 * k + i])) return 0;
  }
  return counts[0] > 0;
}
static int races_mode(int pid, int argc, char **argv) {
  static const char *FN[3] = {"m_availableRacesInBattlegroundsExcludingAmalgam", "m_missingRacesInBattlegrounds", "m_inactiveRacesInBattlegrounds"};
  uint64_t klass = 0, vtable = 0, given = 0; int off[3] = {0, 0, 0};
  Vec vts = {0};
  if (argc >= 5) { // fast
    klass = strtoull(argv[2], 0, 16); vtable = strtoull(argv[3], 0, 16);
    sscanf(argv[4], "%d,%d,%d", &off[0], &off[1], &off[2]);
    if (argc >= 6) given = strtoull(argv[5], 0, 16);
    if (rq(vtable) != klass || off[0] <= 0) { printf("{\"error\":\"stale-cache\",\"pid\":%d}\n", pid); return 6; }
    push(&vts, vtable);
  } else { // discovery
    Vec cls = {0}, fs[3] = {{0}};
    // no leading NUL: the metadata string heap tail-merges names ("…GameState" may end a longer string)
    static const char C1[] = "GameState\0";
    scan_bytes((const uint8_t *)C1, sizeof C1 - 1, &cls, 1 << 16);
    Vec set = {0};
    for (int k = 0; k < 3; k++) {
      char pat[128]; int L = snprintf(pat + 1, sizeof pat - 1, "%s", FN[k]) + 2; pat[0] = 0;
      scan_bytes((const uint8_t *)pat, L, &fs[k], 16);
      for (int i = 0; i < fs[k].n; i++) push(&set, ++fs[k].v[i]);
    }
    if (!cls.n || !fs[0].n) { printf("{\"error\":\"strings-not-found\",\"pid\":%d}\n", pid); return 4; }
    qsort(cls.v, cls.n, 8, cmpu); qsort(set.v, set.n, 8, cmpu);
    Vec loc = {0}, val = {0}; scan_ptrs(&set, &loc, &val);
    // MonoClassField {type*, name*, parent*, int offset}; parent must name "GameState"
    for (int i = 0; i < loc.n; i++) {
      uint64_t F = loc.v[i] - 8, parent = rq(F + 16); int32_t o = ri(F + 24);
      if (!parent || o <= 0 || o > 0x1000) continue;
      int named = 0; for (int q = 0; q < 0x100 && !named; q += 8) named = has(&cls, rq(parent + q));
      if (!named || (klass && parent != klass)) continue;
      klass = parent;
      for (int k = 0; k < 3; k++) for (int j = 0; j < fs[k].n; j++) if (val.v[i] == fs[k].v[j]) off[k] = o;
    }
    if (!klass || !off[0]) { printf("{\"error\":\"class-not-found\",\"pid\":%d}\n", pid); return 5; }
    Vec ks = {0}; push(&ks, klass);
    Vec kl = {0}, kv = {0}; scan_ptrs(&ks, &kl, &kv);
    for (int i = 0; i < kl.n; i++) push(&vts, kl.v[i]); // every place pointing at klass; real vtables among them
  }
  int lists[48], counts[3];
  Vec objs = {0}, ovt = {0};
  if (given && rq(given) == vtable && good_gamestate(given, off, lists, counts)) { push(&objs, given); push(&ovt, vtable); }
  else {
    qsort(vts.v, vts.n, 8, cmpu);
    Vec ol = {0}, ov = {0}; if (vts.n) scan_ptrs(&vts, &ol, &ov);
    for (int i = 0; i < ol.n; i++) {
      if (rq(ov.v[i]) != klass || ov.v[i] == klass) continue;
      if (good_gamestate(ol.v[i], off, lists, counts)) { push(&objs, ol.v[i]); push(&ovt, ov.v[i]); }
    }
  }
  printf("{\"pid\":%d,\"klass\":\"0x%lx\",\"offsets\":\"%d,%d,%d\",%s\"objects\":[", pid, klass, off[0], off[1], off[2], argc >= 5 ? "\"fast\":true," : "");
  for (int i = 0; i < objs.n; i++) {
    good_gamestate(objs.v[i], off, lists, counts);
    printf("%s{\"addr\":\"0x%lx\",\"vtable\":\"0x%lx\",", i ? "," : "", objs.v[i], ovt.v[i]);
    print_races("available", lists, counts[0]); printf(",");
    print_races("missing", lists + 16, counts[1]); printf(",");
    print_races("inactive", lists + 32, counts[2]); printf("}");
  }
  printf("]}\n");
  return 0;
}

// usage: hsmem                      full discovery
//        hsmem --fast KLASS VTABLE NAME:OFF[,NAME:OFF...]   only scan for objects (uses a previous discovery)
int main(int argc, char **argv) {
  int fast = argc > 1 && strcmp(argv[1], "--fast") == 0;
  int pid = find_pid();
  if (!pid) { printf("{\"error\":\"not-running\"}\n"); return 2; }
  char p[64]; snprintf(p, sizeof p, "/proc/%d/mem", pid);
  memfd = open(p, O_RDONLY);
  if (memfd < 0) { printf("{\"error\":\"no-access\",\"pid\":%d,\"hint\":\"sudo setcap cap_sys_ptrace+ep hsmem\"}\n", pid); return 3; }
  load_maps(pid);
  buf = malloc(CHUNK);
  if (argc > 1 && strcmp(argv[1], "--races") == 0) return races_mode(pid, argc, argv);
  char names[32][64]; int offs[32], nf = 0, ratingOff = -1;

  // --peek SLOT[,SLOT...] KLASS VTABLE spec: read the objects the given reference slots point to (no scan, ~1 ms)
  if (argc >= 6 && strcmp(argv[1], "--peek") == 0) {
    uint64_t klass = strtoull(argv[3], 0, 16), vtable = strtoull(argv[4], 0, 16);
    if (rq(vtable) != klass) { printf("{\"error\":\"stale-cache\",\"pid\":%d}\n", pid); return 6; }
    char *spec = strdup(argv[5]);
    for (char *t = strtok(spec, ","); t && nf < 32; t = strtok(NULL, ",")) {
      char *c = strchr(t, ':'); if (!c) continue; *c = 0;
      snprintf(names[nf], 64, "%s", t); offs[nf] = atoi(c + 1); nf++;
    }
    printf("{\"pid\":%d,\"klass\":\"0x%lx\",\"peek\":true,\"objects\":[", pid, klass);
    char *sl = strdup(argv[2]); int n = 0;
    for (char *t = strtok(sl, ","); t; t = strtok(NULL, ",")) {
      uint64_t slot = strtoull(t, 0, 16), obj = rq(slot);
      if (!obj || rq(obj) != vtable) continue; // slot reused for something else
      printf("%s{\"addr\":\"0x%lx\",\"vtable\":\"0x%lx\",\"slot\":\"0x%lx\"", n++ ? "," : "", obj, vtable, slot);
      for (int f = 0; f < nf; f++) printf(",\"%s\":%d", names[f], ri(obj + offs[f]));
      printf("}");
    }
    printf("]}\n");
    return 0;
  }
  if (fast && argc >= 5) {
    uint64_t klass = strtoull(argv[2], 0, 16), vtable = strtoull(argv[3], 0, 16);
    if (rq(vtable) != klass) { printf("{\"error\":\"stale-cache\",\"pid\":%d}\n", pid); return 6; }
    char *spec = strdup(argv[4]);
    for (char *t = strtok(spec, ","); t && nf < 32; t = strtok(NULL, ",")) {
      char *c = strchr(t, ':'); if (!c) continue; *c = 0;
      snprintf(names[nf], 64, "<%s>k__BackingField", t); offs[nf] = atoi(c + 1);
      if (!strcmp(t, "Rating")) ratingOff = offs[nf];
      nf++;
    }
    Vec vt = {0}; push(&vt, vtable);
    printf("{\"pid\":%d,\"klass\":\"0x%lx\",\"fast\":true,", pid, klass);
    print_objects(klass, &vt, names, offs, nf, ratingOff);
    printf("}\n");
    return 0;
  }

  // 1. strings
  Vec cls = {0}, rat = {0};
  static const char C1[] = "\0NetCacheBaconRatingInfo\0", C2[] = "\0<Rating>k__BackingField\0";
  scan_bytes((const uint8_t *)C1, sizeof C1 - 1, &cls, 64);
  scan_bytes((const uint8_t *)C2, sizeof C2 - 1, &rat, 256);
  for (int i = 0; i < cls.n; i++) cls.v[i]++;
  for (int i = 0; i < rat.n; i++) rat.v[i]++;
  if (!cls.n || !rat.n) { printf("{\"error\":\"strings-not-found\",\"pid\":%d}\n", pid); return 4; }

  // 2. pointers to those strings -> MonoClassField {type*, name*, parent*, offset} whose parent names our class
  Vec set = {0}, loc = {0}, val = {0};
  for (int i = 0; i < cls.n; i++) push(&set, cls.v[i]);
  for (int i = 0; i < rat.n; i++) push(&set, rat.v[i]);
  qsort(set.v, set.n, 8, cmpu);
  scan_ptrs(&set, &loc, &val);
  Vec clsSet = {0}; for (int i = 0; i < cls.n; i++) push(&clsSet, cls.v[i]); qsort(clsSet.v, clsSet.n, 8, cmpu);
  uint64_t klass = 0;
  for (int i = 0; i < loc.n && !klass; i++) {
    if (has(&clsSet, val.v[i])) continue;
    uint64_t F = loc.v[i] - 8;
    uint64_t parent = rq(F + 16); int32_t off = ri(F + 24);
    if (!parent || off <= 0 || off > 0x1000) continue;
    for (int o = 0; o < 0x100; o += 8) if (has(&clsSet, rq(parent + o))) { klass = parent; ratingOff = off; break; }
  }
  if (!klass) { printf("{\"error\":\"class-not-found\",\"pid\":%d}\n", pid); return 5; }

  // 3. everything pointing to klass: its field records + vtable candidates
  Vec ks = {0}; push(&ks, klass);
  Vec kl = {0}, kv = {0}; scan_ptrs(&ks, &kl, &kv);
  printf("{\"pid\":%d,\"klass\":\"0x%lx\",\"fields\":{", pid, klass);
  int first = 1; Vec vt = {0};
  for (int i = 0; i < kl.n; i++) {
    uint64_t X = kl.v[i]; char nm[64];
    int32_t off = ri(X + 8);
    if (rstr(rq(X - 8), nm, sizeof nm) > 3 && off > 0 && off < 0x1000 && strstr(nm, "k__BackingField")) {
      if (nf < 32) { strcpy(names[nf], nm); offs[nf++] = off; }
      printf("%s\"%s\":%d", first ? "" : ",", nm, off); first = 0;
    } else push(&vt, X);
  }
  printf("},\"ratingOffset\":%d,", ratingOff);
  print_objects(klass, &vt, names, offs, nf, ratingOff);
  printf("}\n");
  return 0;
}
