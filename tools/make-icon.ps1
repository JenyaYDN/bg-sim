# Draws the BG Sim icon (a dark rounded square with green / red bars and "BG") and saves it as a multi-size .ico.
#   powershell -File tools\make-icon.ps1 <out.ico>
param([Parameter(Mandatory)] [string]$Out)
Add-Type -AssemblyName System.Drawing
$sizes = 16, 24, 32, 48, 64, 256
$pngs = foreach ($s in $sizes) {
  $bmp = New-Object Drawing.Bitmap $s, $s
  $g = [Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = 'AntiAlias'; $g.TextRenderingHint = 'AntiAliasGridFit'
  $r = [single]($s * 0.18); $w = [single]($s - 1)
  $path = New-Object Drawing.Drawing2D.GraphicsPath
  $path.AddArc(0, 0, 2 * $r, 2 * $r, 180, 90); $path.AddArc($w - 2 * $r, 0, 2 * $r, 2 * $r, 270, 90)
  $path.AddArc($w - 2 * $r, $w - 2 * $r, 2 * $r, 2 * $r, 0, 90); $path.AddArc(0, $w - 2 * $r, 2 * $r, 2 * $r, 90, 90); $path.CloseFigure()
  $g.FillPath((New-Object Drawing.SolidBrush ([Drawing.Color]::FromArgb(255, 15, 19, 24))), $path)
  # win / tie / loss bar along the bottom
  $bh = [single]([Math]::Max(2, $s * 0.14)); $by = [single]($s * 0.74); $bx = [single]($s * 0.14); $bw = [single]($s * 0.72)
  $g.FillRectangle((New-Object Drawing.SolidBrush ([Drawing.Color]::FromArgb(255, 74, 222, 128))), $bx, $by, [single]($bw * 0.6), $bh)
  $g.FillRectangle((New-Object Drawing.SolidBrush ([Drawing.Color]::FromArgb(255, 203, 213, 225))), [single]($bx + $bw * 0.6), $by, [single]($bw * 0.12), $bh)
  $g.FillRectangle((New-Object Drawing.SolidBrush ([Drawing.Color]::FromArgb(255, 248, 113, 113))), [single]($bx + $bw * 0.72), $by, [single]($bw * 0.28), $bh)
  if ($s -ge 24) {
    $font = New-Object Drawing.Font 'Segoe UI', ([single]($s * 0.38)), ([Drawing.FontStyle]::Bold), ([Drawing.GraphicsUnit]::Pixel)
    $fmt = New-Object Drawing.StringFormat; $fmt.Alignment = 'Center'; $fmt.LineAlignment = 'Center'
    $g.DrawString('BG', $font, [Drawing.Brushes]::White, (New-Object Drawing.RectangleF 0, 0, $s, ([single]($s * 0.7))), $fmt)
  }
  $g.Dispose()
  $ms = New-Object IO.MemoryStream; $bmp.Save($ms, [Drawing.Imaging.ImageFormat]::Png); $bmp.Dispose()
  , $ms.ToArray()
}
# ICO container with PNG entries
$fs = [IO.File]::Create($Out); $bw = New-Object IO.BinaryWriter $fs
$bw.Write([uint16]0); $bw.Write([uint16]1); $bw.Write([uint16]$sizes.Count)
$offset = 6 + 16 * $sizes.Count
for ($i = 0; $i -lt $sizes.Count; $i++) {
  $s = $sizes[$i]; $d = $pngs[$i]
  $bw.Write([byte]($s % 256)); $bw.Write([byte]($s % 256)); $bw.Write([byte]0); $bw.Write([byte]0)
  $bw.Write([uint16]1); $bw.Write([uint16]32); $bw.Write([uint32]$d.Length); $bw.Write([uint32]$offset)
  $offset += $d.Length
}
foreach ($d in $pngs) { $bw.Write($d) }
$bw.Close()
# 256 px PNG next to it: the window icon for qml.exe (--qwindowicon; PNG needs no Qt image-format plugin)
[IO.File]::WriteAllBytes(($Out -replace '\.ico$', '.png'), $pngs[-1])
