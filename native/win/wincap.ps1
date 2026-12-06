# wincap — Windows helper for the BG rating OCR (used by src/ocr-rating.js). READ-ONLY: it only takes a picture of the
# Hearthstone window (PrintWindow, works while covered by other windows, not while minimized) and reads text in it with
# the OCR built into Windows (Windows.Media.Ocr). Nothing is sent anywhere; nothing in the game is touched.
# A plain PowerShell script on purpose: Smart App Control blocks unsigned .exe files, powershell.exe is signed.
#
# Protocol: one JSON request per stdin line, one JSON reply per stdout line.
#   request: {"refH":1080, "regions":[{"name":"rating","cx":485,"cy":235,"w":220,"h":60}, ...], "debugDir":"..."?}
#            cx = offset of the region centre from the window's horizontal centre, at a window height of refH
#            (the lobby UI scales with the height and stays centred); cy, w, h likewise.
#   reply:   {"ok":true, "w":1536, "h":864, "texts":{"rating":"6238", ...}}  or  {"ok":false, "error":"no-window"|...}
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object Text.UTF8Encoding($false)

Add-Type -AssemblyName System.Drawing
Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition @'
using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;
public static class WinCap {
  [StructLayout(LayoutKind.Sequential)] struct RECT { public int L, T, R, B; }
  [StructLayout(LayoutKind.Sequential)] struct POINT { public int X, Y; }
  [DllImport("user32.dll")] static extern bool GetClientRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] static extern bool ClientToScreen(IntPtr h, ref POINT p);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsWindow(IntPtr h);
  [DllImport("user32.dll")] static extern bool PrintWindow(IntPtr h, IntPtr hdc, uint flags);
  [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] static extern bool GetCursorPos(out POINT p);
  // mouse position relative to the window's client area + its size, "x|y|w|h" (real pixels); "" = no window / minimized
  // (leaderboard hover: src/pointer.js). Read-only: GetCursorPos only reads where the pointer is.
  public static string Cursor(IntPtr hwnd) {
    if (hwnd == IntPtr.Zero || !IsWindow(hwnd) || IsIconic(hwnd)) return "";
    RECT r; GetClientRect(hwnd, out r);
    POINT o = new POINT(); ClientToScreen(hwnd, ref o);
    POINT c; if (!GetCursorPos(out c)) return "";
    return (c.X - o.X) + "|" + (c.Y - o.Y) + "|" + (r.R - r.L) + "|" + (r.B - r.T);
  }
  public static bool Alive(IntPtr hwnd) { return hwnd != IntPtr.Zero && IsWindow(hwnd); }
  static WinCap() { SetProcessDPIAware(); }  // real pixels, not 125%-scaled ones

  // whole client area of the window; null + error when it cannot be captured
  public static Bitmap Capture(IntPtr hwnd, out string error) {
    error = null;
    if (hwnd == IntPtr.Zero || !IsWindow(hwnd)) { error = "no-window"; return null; }
    if (IsIconic(hwnd)) { error = "minimized"; return null; }
    RECT r; GetClientRect(hwnd, out r);
    int w = r.R - r.L, h = r.B - r.T;
    if (w < 200 || h < 150) { error = "capture-failed"; return null; }
    var bmp = new Bitmap(w, h, PixelFormat.Format32bppArgb);
    using (var g = Graphics.FromImage(bmp)) {
      IntPtr dc = g.GetHdc();
      bool ok = PrintWindow(hwnd, dc, 3);  // PW_CLIENTONLY | PW_RENDERFULLCONTENT (DirectX windows too)
      g.ReleaseHdc(dc);
      if (!ok || IsBlack(bmp)) {           // fallback: copy from the screen (only if the window is visible)
        POINT p = new POINT(); ClientToScreen(hwnd, ref p);
        g.CopyFromScreen(p.X, p.Y, 0, 0, new Size(w, h));
        if (IsBlack(bmp)) { bmp.Dispose(); error = "capture-failed"; return null; }
      }
    }
    return bmp;
  }

  static bool IsBlack(Bitmap b) {
    for (int y = b.Height / 8; y < b.Height; y += b.Height / 8)
      for (int x = b.Width / 8; x < b.Width; x += b.Width / 8) {
        Color c = b.GetPixel(x, y);
        if (c.R + c.G + c.B > 30) return false;
      }
    return true;
  }

  // crop the region, scale it up (OCR likes ~30+ px tall text), grayscale, stretch contrast, invert to dark-on-light
  public static byte[] Region(Bitmap img, double refH, double cx, double cy, double rw, double rh) {
    double k = img.Height / refH;
    int w = (int)Math.Round(rw * k), h = (int)Math.Round(rh * k);
    int x = (int)Math.Round(img.Width / 2.0 + cx * k - w / 2.0), y = (int)Math.Round(cy * k - h / 2.0);
    x = Math.Max(0, Math.Min(img.Width - w, x)); y = Math.Max(0, Math.Min(img.Height - h, y));
    double s = Math.Max(1.0, 3.0 / k);
    int ow = (int)(w * s), oh = (int)(h * s);
    var outb = new Bitmap(ow, oh, PixelFormat.Format24bppRgb);
    using (var g = Graphics.FromImage(outb)) {
      g.InterpolationMode = System.Drawing.Drawing2D.InterpolationMode.HighQualityBicubic;
      g.DrawImage(img, new Rectangle(0, 0, ow, oh), new Rectangle(x, y, w, h), GraphicsUnit.Pixel);
    }
    var d = outb.LockBits(new Rectangle(0, 0, ow, oh), ImageLockMode.ReadWrite, PixelFormat.Format24bppRgb);
    var px = new byte[d.Stride * oh];
    Marshal.Copy(d.Scan0, px, 0, px.Length);
    for (int yy = 0; yy < oh; yy++) for (int xx = 0; xx < ow; xx++) {
      int i = yy * d.Stride + xx * 3;
      double l = 0.299 * px[i + 2] + 0.587 * px[i + 1] + 0.114 * px[i];
      double v = (l - 0.40 * 255) / (0.50 * 255);           // like ImageMagick -level 40%,90%
      byte o = (byte)(255 - Math.Max(0, Math.Min(255, v * 255)));  // -negate
      px[i] = px[i + 1] = px[i + 2] = o;
    }
    Marshal.Copy(px, 0, d.Scan0, px.Length);
    outb.UnlockBits(d);
    using (var ms = new MemoryStream()) { outb.Save(ms, ImageFormat.Png); outb.Dispose(); return ms.ToArray(); }
  }

  public static byte[] Png(Bitmap b) { using (var ms = new MemoryStream()) { b.Save(ms, ImageFormat.Png); return ms.ToArray(); } }

  // ---- our icon on the overlay's windows (qml.exe shows Qt's own; the signed exe must not be modified) ----
  // The icons are loaded once and stay alive as long as this helper runs (Windows frees them when it exits).
  delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc f, IntPtr l);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] static extern IntPtr SendMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr LoadImage(IntPtr inst, string name, uint type, int cx, int cy, uint flags);
  [DllImport("user32.dll")] static extern int GetSystemMetrics(int i);
  // the process owning the foreground window: { pid, name } (panels show only while Hearthstone / BG Sim is active)
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  public static string Foreground() {
    IntPtr h = GetForegroundWindow();
    if (h == IntPtr.Zero) return "0|";
    uint pid; GetWindowThreadProcessId(h, out pid);
    string name = "";
    try { name = System.Diagnostics.Process.GetProcessById((int)pid).ProcessName; } catch { }
    return pid + "|" + name;
  }

  static IntPtr bigIcon, smallIcon; static string iconPath;
  public static int SetIcon(int pid, string ico) {
    if (ico != iconPath) {
      // IMAGE_ICON, LR_LOADFROMFILE; sizes the system uses for the taskbar / Alt+Tab (big) and title bars (small)
      bigIcon = LoadImage(IntPtr.Zero, ico, 1, GetSystemMetrics(11), GetSystemMetrics(12), 0x10);
      smallIcon = LoadImage(IntPtr.Zero, ico, 1, GetSystemMetrics(49), GetSystemMetrics(50), 0x10);
      iconPath = ico;
    }
    if (bigIcon == IntPtr.Zero) return -1;
    int n = 0;
    EnumWindows((h, l) => {
      uint p; GetWindowThreadProcessId(h, out p);
      if (p != (uint)pid) return true;
      if (SendMessage(h, 0x7F, (IntPtr)1, IntPtr.Zero) != bigIcon) {  // WM_GETICON ICON_BIG
        SendMessage(h, 0x80, (IntPtr)1, bigIcon);                       // WM_SETICON ICON_BIG
        SendMessage(h, 0x80, IntPtr.Zero, smallIcon);                   // WM_SETICON ICON_SMALL
        n++;
      }
      return true;
    }, IntPtr.Zero);
    return n;
  }
}
'@

# ---- Windows OCR (WinRT) from PowerShell 5.1 ----
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]
$null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics, ContentType = WindowsRuntime]
$null = [Windows.Globalization.Language, Windows.Globalization, ContentType = WindowsRuntime]
$asTask = [System.WindowsRuntimeSystemExtensions].GetMethods() |
  Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' } |
  Select-Object -First 1
function Wait-Op($op, [Type]$type) { $t = $asTask.MakeGenericMethod($type).Invoke($null, @($op)); $null = $t.Wait(10000); $t.Result }

$engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage([Windows.Globalization.Language]::new('en-US'))
if (-not $engine) { $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages() }

function Read-Png([byte[]]$png) {
  $ms = New-Object IO.MemoryStream(, $png)
  $ras = [System.IO.WindowsRuntimeStreamExtensions]::AsRandomAccessStream($ms)
  $dec = Wait-Op ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($ras)) ([Windows.Graphics.Imaging.BitmapDecoder])
  $sb = Wait-Op ($dec.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
  $res = Wait-Op ($engine.RecognizeAsync($sb)) ([Windows.Media.Ocr.OcrResult])
  ($res.Lines | ForEach-Object { $_.Text }) -join ' '
}

function Find-HsWindow([string]$name = 'Hearthstone') {  # another process name only for testing ("process" in the request)
  $p = Get-Process -Name $name -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1
  if ($p) { $p.MainWindowHandle } else { [IntPtr]::Zero }
}

function Reply($obj) { [Console]::Out.WriteLine(($obj | ConvertTo-Json -Compress -Depth 4)); [Console]::Out.Flush() }

# no unsolicited "no-ocr-language" line here: replies must pair 1:1 with requests (each OCR request answers it below)
$script:hsWin = [IntPtr]::Zero
while ($null -ne ($line = [Console]::In.ReadLine())) {
  if (-not $line.Trim()) { continue }
  try {
    $req = $line | ConvertFrom-Json
    if ($req.cmd -eq 'fg') {  # {"cmd":"fg"} -> {"pid":123,"name":"Hearthstone"} of the foreground window
      $pid_, $name = [WinCap]::Foreground().Split('|', 2)
      Reply @{ ok = $true; pid = [int]$pid_; name = $name }; continue
    }
    if ($req.cmd -eq 'cursor') {  # {"cmd":"cursor"} -> {"x":..,"y":..,"w":..,"h":..} relative to Hearthstone's client area
      if (-not [WinCap]::Alive($script:hsWin)) { $script:hsWin = Find-HsWindow }  # cached: Get-Process is slow at 20 requests/s
      $c = [WinCap]::Cursor($(if ($req.process) { Find-HsWindow $req.process } else { $script:hsWin }))  # "process": tests only
      if (-not $c) { Reply @{ ok = $false; error = 'no-window' }; continue }
      $x, $y, $w, $h = $c.Split('|')
      Reply @{ ok = $true; x = [int]$x; y = [int]$y; w = [int]$w; h = [int]$h }; continue
    }
    if ($req.cmd -eq 'icon') {  # {"cmd":"icon","pid":123,"icon":"...\\bgsim.ico"} -> windows that got the icon now
      $n = [WinCap]::SetIcon([int]$req.pid, [string]$req.icon)
      Reply @{ ok = ($n -ge 0); changed = $n }; continue
    }
    if (-not $engine) { Reply @{ ok = $false; error = 'no-ocr-language' }; continue }
    $err = $null
    $img = [WinCap]::Capture((Find-HsWindow $(if ($req.process) { $req.process } else { 'Hearthstone' })), [ref]$err)
    if (-not $img) { Reply @{ ok = $false; error = $err }; continue }
    $texts = @{}
    foreach ($r in $req.regions) {
      $png = [WinCap]::Region($img, [double]$req.refH, [double]$r.cx, [double]$r.cy, [double]$r.w, [double]$r.h)
      if ($req.debugDir) { [IO.File]::WriteAllBytes((Join-Path $req.debugDir "ocr-$($r.name).png"), $png) }
      $texts[$r.name] = Read-Png $png
    }
    if ($req.debugDir) { [IO.File]::WriteAllBytes((Join-Path $req.debugDir 'ocr-window.png'), [WinCap]::Png($img)) }
    $w = $img.Width; $h = $img.Height; $img.Dispose()
    Reply @{ ok = $true; w = $w; h = $h; texts = $texts }
  } catch {
    Reply @{ ok = $false; error = 'exception'; message = "$($_.Exception.Message)" }
  }
}
