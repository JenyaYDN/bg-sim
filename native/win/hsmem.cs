// hsmem (C# port of native/linux/hsmem.c) - READ-ONLY reader of the Battlegrounds rating (and, with --races, the match's minion
// types) from a running Hearthstone. It never writes to the game process: Windows opens it with PROCESS_QUERY_INFORMATION |
// PROCESS_VM_READ only (VirtualQueryEx + ReadProcessMemory); Linux (for testing the port) reads /proc/PID/mem.
// Compiles with Windows PowerShell 5.1 Add-Type (C# 5: no interpolation, no ?. / out var / expression-bodied members).
// Modes (same as hsmem.c): no args = discovery; --fast KLASS VTABLE spec; --peek SLOTS KLASS VTABLE spec;
// --races [KLASS VTABLE offsets [OBJ]]; --selftest = scan our own process for a marker (proves enumeration + reads work).
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;

public static class HsMem {
  struct Region { public ulong Lo, Hi; public bool W; }
  [StructLayout(LayoutKind.Sequential)]
  struct MBI { public IntPtr BaseAddress, AllocationBase; public uint AllocationProtect, Align1; public ulong RegionSize; public uint State, Protect, Type, Align2; }

  [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint access, bool inherit, int pid);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
  [DllImport("kernel32.dll")] static extern IntPtr VirtualQueryEx(IntPtr h, IntPtr addr, out MBI mbi, IntPtr len);
  [DllImport("kernel32.dll")] static extern bool ReadProcessMemory(IntPtr h, IntPtr addr, byte[] buf, IntPtr size, out IntPtr read);
  [DllImport("libc", EntryPoint = "open")] static extern int c_open(string path, int flags);
  [DllImport("libc", EntryPoint = "pread")] static extern IntPtr c_pread(int fd, byte[] buf, UIntPtr n, long off);

  const uint PROCESS_QUERY_INFORMATION = 0x0400, PROCESS_VM_READ = 0x0010;  // read rights only, never PROCESS_VM_WRITE
  const int CHUNK = 1 << 20;
  static bool win;
  static IntPtr hProc;
  static int memfd;
  static List<Region> regs = new List<Region>();
  static byte[] buf = new byte[CHUNK];
  static StringBuilder o;

  // ---- backends ----
  static int FindPid() {
    if (win) {
      Process[] ps = Process.GetProcessesByName("Hearthstone");
      return ps.Length > 0 ? ps[0].Id : 0;
    }
    foreach (string d in Directory.GetDirectories("/proc")) {
      int pid; if (!int.TryParse(Path.GetFileName(d), out pid) || pid <= 0) continue;
      string cmd;
      try { cmd = File.ReadAllText(d + "/cmdline"); } catch (Exception) { continue; }
      if (cmd.Length == 0) continue;
      int z = cmd.IndexOf('\0'); if (z >= 0) cmd = cmd.Substring(0, z);  // first argv only
      int s = Math.Max(cmd.LastIndexOf('\\'), cmd.LastIndexOf('/'));
      if (string.Equals(cmd.Substring(s + 1), "Hearthstone.exe", StringComparison.OrdinalIgnoreCase)) return pid;
    }
    return 0;
  }

  static bool Open(int pid) {
    if (win) { hProc = OpenProcess(PROCESS_QUERY_INFORMATION | PROCESS_VM_READ, false, pid); return hProc != IntPtr.Zero; }
    memfd = c_open("/proc/" + pid + "/mem", 0);  // O_RDONLY
    return memfd >= 0;
  }

  static void AddRegion(ulong lo, ulong hi, bool w) {
    int n = regs.Count;
    if (n > 0 && regs[n - 1].Hi == lo && regs[n - 1].W == w) { Region r = regs[n - 1]; r.Hi = hi; regs[n - 1] = r; return; } // like one /proc maps line
    Region x = new Region(); x.Lo = lo; x.Hi = hi; x.W = w; regs.Add(x);
  }

  static void LoadMaps(int pid) {
    regs.Clear();
    if (!win) {
      foreach (string line in File.ReadAllLines("/proc/" + pid + "/maps")) {
        string[] f = line.Split(new char[] { ' ' }, StringSplitOptions.RemoveEmptyEntries);
        if (f.Length < 2 || f[1].Length < 2 || f[1][0] != 'r') continue;
        if (line.Contains("[vvar]") || line.Contains("[vsyscall]")) continue;
        string[] ab = f[0].Split('-');
        regs.Add(new Region { Lo = Convert.ToUInt64(ab[0], 16), Hi = Convert.ToUInt64(ab[1], 16), W = f[1][1] == 'w' });
      }
      return;
    }
    // Windows: committed, readable pages. 'r' = any protection except NOACCESS/GUARD (PAGE_READONLY 02, READWRITE 04, WRITECOPY 08,
    // EXECUTE_READ 20, EXECUTE_READWRITE 40, EXECUTE_WRITECOPY 80); 'w' (rw-p in maps) = READWRITE/WRITECOPY/EXECUTE_*WRITE*.
    ulong addr = 0;
    MBI m; int sz = Marshal.SizeOf(typeof(MBI));
    while (VirtualQueryEx(hProc, (IntPtr)(long)addr, out m, (IntPtr)sz) != IntPtr.Zero) {
      ulong lo = (ulong)(long)m.BaseAddress, hi = lo + m.RegionSize;
      bool readable = (m.Protect & 0xEE) != 0 && (m.Protect & 0x701) == 0; // also skip NOCACHE/WRITECOMBINE (GPU memory, slow)
      if (m.State == 0x1000 && readable) AddRegion(lo, hi, (m.Protect & 0xCC) != 0);
      if (hi <= addr || hi >= 0x7FFFFFFF0000UL) break;
      addr = hi;
    }
  }

  // returns the number of bytes read (like pread; a partial read is possible)
  static int ReadInto(ulong addr, byte[] b, int n) {
    if (win) {
      IntPtr got; if (!ReadProcessMemory(hProc, (IntPtr)(long)addr, b, (IntPtr)n, out got)) { return (int)(long)got; }
      return (int)(long)got;
    }
    long r = (long)c_pread(memfd, b, (UIntPtr)(uint)n, (long)addr);
    return r < 0 ? 0 : (int)r;
  }

  static bool Rd(ulong addr, byte[] b, int n) { return ReadInto(addr, b, n) == n; }
  static ulong Rq(ulong a) { byte[] b = new byte[8]; return Rd(a, b, 8) ? BitConverter.ToUInt64(b, 0) : 0; }
  static int Ri(ulong a) { byte[] b = new byte[4]; return Rd(a, b, 4) ? BitConverter.ToInt32(b, 0) : 0; }
  // printable-ASCII C string of up to max-1 chars; null when unreadable / not printable
  static string Rstr(ulong a, int max) {
    byte[] b = new byte[max - 1];
    if (!Rd(a, b, max - 1)) return null;
    int i = 0; for (; i < b.Length && b[i] != 0; i++) if (b[i] < 32 || b[i] > 126) return null;
    return Encoding.ASCII.GetString(b, 0, i);
  }

  // ---- scanning helpers ----
  static bool Has(List<ulong> set, ulong x) { return set.BinarySearch(x) >= 0; }

  static void ScanBytes(byte[] pat, List<ulong> outp, int max) {
    int plen = pat.Length, anchor = plen / 2;
    for (int r = 0; r < regs.Count; r++)
      for (ulong a = regs[r].Lo; a < regs[r].Hi; a += (ulong)(CHUNK - plen)) {
        int n = regs[r].Hi - a < (ulong)CHUNK ? (int)(regs[r].Hi - a) : CHUNK;
        int got = ReadInto(a, buf, n);
        for (int i = 0; i + plen <= got; i++) {
          if (buf[i + anchor] != pat[anchor]) continue;
          int k = 0; while (k < plen && buf[i + k] == pat[k]) k++;
          if (k == plen) { outp.Add(a + (ulong)i); if (outp.Count >= max) return; }
        }
        if (n < CHUNK) break;  // last piece of the region
      }
  }

  // aligned qwords whose value is in the sorted `set`; records (location, value)
  static void ScanPtrs(List<ulong> set, List<ulong> loc, List<ulong> val) {
    if (set.Count == 0) return;
    ulong mn = set[0], mx = set[set.Count - 1];
    for (int r = 0; r < regs.Count; r++) if (regs[r].W)
      for (ulong a = regs[r].Lo; a < regs[r].Hi; a += (ulong)CHUNK) {
        int n = regs[r].Hi - a < (ulong)CHUNK ? (int)(regs[r].Hi - a) : CHUNK;
        int got = ReadInto(a, buf, n); if (got <= 0) continue;
        int cnt = got / 8;
        for (int i = 0; i < cnt; i++) {
          ulong q = BitConverter.ToUInt64(buf, i * 8);
          if (q >= mn && q <= mx && Has(set, q)) { loc.Add(a + (ulong)(i * 8)); val.Add(q); }
        }
      }
  }

  static string Hx(ulong v) { return "0x" + v.ToString("x"); }
  static ulong ParseHex(string s) {
    if (s.StartsWith("0x") || s.StartsWith("0X")) s = s.Substring(2);
    try { return Convert.ToUInt64(s, 16); } catch (Exception) { return 0; }
  }
  static int Atoi(string s) {
    int i = 0, sign = 1; long v = 0;
    while (i < s.Length && s[i] == ' ') i++;
    if (i < s.Length && (s[i] == '-' || s[i] == '+')) { if (s[i] == '-') sign = -1; i++; }
    while (i < s.Length && s[i] >= '0' && s[i] <= '9' && v < int.MaxValue) { v = v * 10 + (s[i] - '0'); i++; }
    return (int)(sign * v);
  }
  static string Err(string e, int pid) { return "{\"error\":\"" + e + "\",\"pid\":" + pid + "}"; }

  static void PrintObjects(ulong klass, List<ulong> vt, List<string> names, List<int> offs, int ratingOff) {
    int nf = names.Count;
    vt.Sort();
    List<ulong> ol = new List<ulong>(), ov = new List<ulong>(); ScanPtrs(vt, ol, ov);
    List<ulong> good = new List<ulong>(), goodVt = new List<ulong>();
    for (int i = 0; i < ol.Count; i++) {
      ulong obj = ol[i];
      if (ov[i] == klass) continue;
      if (Rq(ov[i]) != klass) continue;
      bool ok = true;
      for (int f = 0; f < nf; f++) { int v = Ri(obj + (ulong)offs[f]); if (v < 0 || v > 40000) ok = false; }
      if (!ok || Ri(obj + (ulong)ratingOff) <= 0) continue;
      good.Add(obj); goodVt.Add(ov[i]);
    }
    int[] refs = new int[256]; ulong[][] slots = new ulong[256][];
    for (int i = 0; i < 256; i++) slots[i] = new ulong[8];
    if (good.Count > 0) {
      List<ulong> gs = new List<ulong>(good); gs.Sort();
      List<ulong> rl = new List<ulong>(), rv = new List<ulong>(); ScanPtrs(gs, rl, rv);
      for (int j = 0; j < rv.Count; j++) for (int i = 0; i < good.Count && i < 256; i++) if (rv[j] == good[i]) {
        if (refs[i] < 8) slots[i][refs[i]] = rl[j];
        refs[i]++;
      }
    }
    o.Append("\"objects\":[");
    for (int i = 0; i < good.Count; i++) {
      o.Append(i > 0 ? "," : "").Append("{\"addr\":\"").Append(Hx(good[i])).Append("\",\"vtable\":\"").Append(Hx(goodVt[i])).Append("\",\"refs\":").Append(i < 256 ? refs[i] : 0);
      if (i < 256 && refs[i] > 0) {
        o.Append(",\"slots\":[");
        for (int k = 0; k < refs[i] && k < 8; k++) o.Append(k > 0 ? "," : "").Append("\"").Append(Hx(slots[i][k])).Append("\"");
        o.Append("]");
      }
      for (int f = 0; f < nf; f++) {
        string key = names[f]; int lt = key.IndexOf('<'), gt = key.IndexOf('>');
        if (lt >= 0 && gt > lt) key = key.Substring(lt + 1, gt - lt - 1);
        o.Append(",\"").Append(key).Append("\":").Append(Ri(good[i] + (ulong)offs[f]));
      }
      o.Append("}");
    }
    o.Append("]");
  }

  // ---- --races ----
  static string RaceName(int r) {
    switch (r) {
      case 11: return "UNDEAD"; case 14: return "MURLOC"; case 15: return "DEMON"; case 17: return "MECH";
      case 18: return "ELEMENTAL"; case 20: return "BEAST"; case 23: return "PIRATE"; case 24: return "DRAGON";
      case 43: return "QUILBOAR"; case 92: return "NAGA"; case 126: return "ABERRATION";
    }
    return null;
  }
  static int ReadIntList(ulong list, int[] outp, int outOff, int max) {
    if (list == 0 || list >= (1UL << 47)) return -1;
    ulong items = Rq(list + 16); int size = Ri(list + 24);
    if (size < 0 || size > max) return -1;
    if (items == 0) return size == 0 ? 0 : -1;
    ulong len = Rq(items + 24);
    if (len < (ulong)size || len > 1024) return -1;
    if (size > 0) {
      byte[] b = new byte[4 * size];
      if (!Rd(items + 32, b, 4 * size)) return -1;
      for (int i = 0; i < size; i++) outp[outOff + i] = BitConverter.ToInt32(b, 4 * i);
    }
    return size;
  }
  static void PrintRaces(string key, int[] v, int off, int n) {
    o.Append("\"").Append(key).Append("\":[");
    for (int i = 0; i < n; i++) {
      string nm = RaceName(v[off + i]);
      o.Append(i > 0 ? "," : "").Append("\"").Append(nm != null ? nm : "RACE_" + v[off + i]).Append("\"");
    }
    o.Append("]");
  }
  static bool GoodGameState(ulong obj, int[] off, int[] lists, int[] counts) {
    for (int k = 0; k < 3; k++) {
      counts[k] = off[k] > 0 ? ReadIntList(Rq(obj + (ulong)off[k]), lists, 16 * k, 16) : 0;
      if (counts[k] < 0) return false;
      for (int i = 0; i < counts[k]; i++) if (RaceName(lists[16 * k + i]) == null) return false;
    }
    return counts[0] > 0;
  }
  static byte[] Pat(string s) { return Encoding.ASCII.GetBytes(s); }

  static string RacesMode(int pid, string[] a) {
    string[] FN = { "m_availableRacesInBattlegroundsExcludingAmalgam", "m_missingRacesInBattlegrounds", "m_inactiveRacesInBattlegrounds" };
    ulong klass = 0, vtable = 0, given = 0; int[] off = new int[3];
    List<ulong> vts = new List<ulong>();
    bool fast = a.Length >= 4;
    if (fast) {
      klass = ParseHex(a[1]); vtable = ParseHex(a[2]);
      string[] os = a[3].Split(',');
      for (int k = 0; k < 3 && k < os.Length; k++) off[k] = Atoi(os[k]);
      if (a.Length >= 5) given = ParseHex(a[4]);
      if (Rq(vtable) != klass || off[0] <= 0) return Err("stale-cache", pid);
      vts.Add(vtable);
    } else {
      List<ulong> cls = new List<ulong>(), set = new List<ulong>();
      List<ulong>[] fs = { new List<ulong>(), new List<ulong>(), new List<ulong>() };
      // no leading NUL: the metadata string heap tail-merges names
      ScanBytes(Pat("GameState\0"), cls, 1 << 16);
      for (int k = 0; k < 3; k++) {
        ScanBytes(Pat("\0" + FN[k] + "\0"), fs[k], 16);
        for (int i = 0; i < fs[k].Count; i++) { fs[k][i]++; set.Add(fs[k][i]); }
      }
      if (cls.Count == 0 || fs[0].Count == 0) return Err("strings-not-found", pid);
      cls.Sort(); set.Sort();
      List<ulong> loc = new List<ulong>(), val = new List<ulong>(); ScanPtrs(set, loc, val);
      for (int i = 0; i < loc.Count; i++) {
        ulong F = loc[i] - 8, parent = Rq(F + 16); int ofs = Ri(F + 24);
        if (parent == 0 || ofs <= 0 || ofs > 0x1000) continue;
        bool named = false; for (int q = 0; q < 0x100 && !named; q += 8) named = Has(cls, Rq(parent + (ulong)q));
        if (!named || (klass != 0 && parent != klass)) continue;
        klass = parent;
        for (int k = 0; k < 3; k++) for (int j = 0; j < fs[k].Count; j++) if (val[i] == fs[k][j]) off[k] = ofs;
      }
      if (klass == 0 || off[0] == 0) return Err("class-not-found", pid);
      List<ulong> ks = new List<ulong>(); ks.Add(klass);
      List<ulong> kl = new List<ulong>(), kv = new List<ulong>(); ScanPtrs(ks, kl, kv);
      vts.AddRange(kl);
    }
    int[] lists = new int[48], counts = new int[3];
    List<ulong> objs = new List<ulong>(), ovt = new List<ulong>();
    if (given != 0 && Rq(given) == vtable && GoodGameState(given, off, lists, counts)) { objs.Add(given); ovt.Add(vtable); }
    else {
      vts.Sort();
      List<ulong> ol = new List<ulong>(), ov = new List<ulong>(); if (vts.Count > 0) ScanPtrs(vts, ol, ov);
      for (int i = 0; i < ol.Count; i++) {
        if (Rq(ov[i]) != klass || ov[i] == klass) continue;
        if (GoodGameState(ol[i], off, lists, counts)) { objs.Add(ol[i]); ovt.Add(ov[i]); }
      }
    }
    o.Append("{\"pid\":").Append(pid).Append(",\"klass\":\"").Append(Hx(klass)).Append("\",\"offsets\":\"")
      .Append(off[0]).Append(",").Append(off[1]).Append(",").Append(off[2]).Append("\",").Append(fast ? "\"fast\":true," : "").Append("\"objects\":[");
    for (int i = 0; i < objs.Count; i++) {
      GoodGameState(objs[i], off, lists, counts);
      o.Append(i > 0 ? "," : "").Append("{\"addr\":\"").Append(Hx(objs[i])).Append("\",\"vtable\":\"").Append(Hx(ovt[i])).Append("\",");
      PrintRaces("available", lists, 0, counts[0]); o.Append(",");
      PrintRaces("missing", lists, 16, counts[1]); o.Append(",");
      PrintRaces("inactive", lists, 32, counts[2]); o.Append("}");
    }
    o.Append("]}");
    return o.ToString();
  }

  static void ParseSpec(string spec, bool backing, List<string> names, List<int> offs, ref int ratingOff) {
    foreach (string t in spec.Split(',')) {
      if (names.Count >= 32) break;
      int c = t.IndexOf(':'); if (c < 0) continue;
      string nm = t.Substring(0, c);
      names.Add(backing ? "<" + nm + ">k__BackingField" : nm); offs.Add(Atoi(t.Substring(c + 1)));
      if (backing && nm == "Rating") ratingOff = offs[offs.Count - 1];
    }
  }

  static string SelfTest() {
    win = Environment.OSVersion.Platform == PlatformID.Win32NT;
    int pid = Process.GetCurrentProcess().Id;
    byte[] marker = Pat("HSMEM-SELFTEST-" + Guid.NewGuid().ToString("N") + "-" + Guid.NewGuid().ToString("N"));
    if (!Open(pid)) return "{\"selftest\":false,\"error\":\"no-access\"}";
    LoadMaps(pid);
    List<ulong> found = new List<ulong>(); ScanBytes(marker, found, 1000);
    GC.KeepAlive(marker);
    return "{\"selftest\":true,\"found\":" + found.Count + ",\"regions\":" + regs.Count + "}";
  }

  // shortcut: the process handle is never closed, the OS closes it when this one-call process exits; close it if this becomes a persistent helper
  public static string Run(string[] args) {
    o = new StringBuilder();
    if (IntPtr.Size != 8) return "{\"error\":\"32-bit-powershell\"}"; // MBI layout and addresses assume 64-bit
    if (args.Length > 0 && args[0] == "--selftest") return SelfTest();
    win = Environment.OSVersion.Platform == PlatformID.Win32NT;
    bool fast = args.Length > 0 && args[0] == "--fast";
    int pid = FindPid();
    if (pid == 0) return "{\"error\":\"not-running\"}";
    if (!Open(pid)) return "{\"error\":\"no-access\",\"pid\":" + pid + ",\"hint\":\"" + (win ? "run BG Sim as the same user as the game" : "sudo setcap cap_sys_ptrace+ep hsmem") + "\"}";
    LoadMaps(pid);
    if (args.Length > 0 && args[0] == "--races") return RacesMode(pid, args);
    List<string> names = new List<string>(); List<int> offs = new List<int>(); int ratingOff = -1;

    if (args.Length >= 5 && args[0] == "--peek") {
      ulong klass = ParseHex(args[2]), vtable = ParseHex(args[3]);
      if (Rq(vtable) != klass) return Err("stale-cache", pid);
      ParseSpec(args[4], false, names, offs, ref ratingOff);
      o.Append("{\"pid\":").Append(pid).Append(",\"klass\":\"").Append(Hx(klass)).Append("\",\"peek\":true,\"objects\":[");
      int n = 0;
      foreach (string t in args[1].Split(',')) {
        if (t.Length == 0) continue;
        ulong slot = ParseHex(t), obj = Rq(slot);
        if (obj == 0 || Rq(obj) != vtable) continue;  // slot reused for something else
        o.Append(n++ > 0 ? "," : "").Append("{\"addr\":\"").Append(Hx(obj)).Append("\",\"vtable\":\"").Append(Hx(vtable)).Append("\",\"slot\":\"").Append(Hx(slot)).Append("\"");
        for (int f = 0; f < names.Count; f++) o.Append(",\"").Append(names[f]).Append("\":").Append(Ri(obj + (ulong)offs[f]));
        o.Append("}");
      }
      o.Append("]}");
      return o.ToString();
    }
    if (fast && args.Length >= 4) {
      ulong klass = ParseHex(args[1]), vtable = ParseHex(args[2]);
      if (Rq(vtable) != klass) return Err("stale-cache", pid);
      ParseSpec(args[3], true, names, offs, ref ratingOff);
      List<ulong> vt0 = new List<ulong>(); vt0.Add(vtable);
      o.Append("{\"pid\":").Append(pid).Append(",\"klass\":\"").Append(Hx(klass)).Append("\",\"fast\":true,");
      PrintObjects(klass, vt0, names, offs, ratingOff);
      o.Append("}");
      return o.ToString();
    }

    // 1. strings
    List<ulong> cls = new List<ulong>(), rat = new List<ulong>();
    ScanBytes(Pat("\0NetCacheBaconRatingInfo\0"), cls, 64);
    ScanBytes(Pat("\0<Rating>k__BackingField\0"), rat, 256);
    for (int i = 0; i < cls.Count; i++) cls[i]++;
    for (int i = 0; i < rat.Count; i++) rat[i]++;
    if (cls.Count == 0 || rat.Count == 0) return Err("strings-not-found", pid);

    // 2. pointers to those strings -> MonoClassField {type*, name*, parent*, offset} whose parent names our class
    List<ulong> set = new List<ulong>(cls); set.AddRange(rat); set.Sort();
    List<ulong> loc = new List<ulong>(), val = new List<ulong>(); ScanPtrs(set, loc, val);
    List<ulong> clsSet = new List<ulong>(cls); clsSet.Sort();
    ulong kl0 = 0;
    for (int i = 0; i < loc.Count && kl0 == 0; i++) {
      if (Has(clsSet, val[i])) continue;
      ulong F = loc[i] - 8, parent = Rq(F + 16); int off = Ri(F + 24);
      if (parent == 0 || off <= 0 || off > 0x1000) continue;
      for (int q = 0; q < 0x100; q += 8) if (Has(clsSet, Rq(parent + (ulong)q))) { kl0 = parent; ratingOff = off; break; }
    }
    if (kl0 == 0) return Err("class-not-found", pid);

    // 3. everything pointing to klass: its field records + vtable candidates
    List<ulong> ks = new List<ulong>(); ks.Add(kl0);
    List<ulong> kl = new List<ulong>(), kv = new List<ulong>(); ScanPtrs(ks, kl, kv);
    o.Append("{\"pid\":").Append(pid).Append(",\"klass\":\"").Append(Hx(kl0)).Append("\",\"fields\":{");
    bool first = true; List<ulong> vt = new List<ulong>();
    for (int i = 0; i < kl.Count; i++) {
      ulong X = kl[i]; int off = Ri(X + 8);
      string nm = Rstr(Rq(X - 8), 64);
      if (nm != null && nm.Length > 3 && off > 0 && off < 0x1000 && nm.Contains("k__BackingField")) {
        if (names.Count < 32) { names.Add(nm); offs.Add(off); }
        o.Append(first ? "" : ",").Append("\"").Append(nm).Append("\":").Append(off); first = false;
      } else vt.Add(X);
    }
    o.Append("},\"ratingOffset\":").Append(ratingOff).Append(",");
    PrintObjects(kl0, vt, names, offs, ratingOff);
    o.Append("}");
    return o.ToString();
  }
}
