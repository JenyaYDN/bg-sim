# Builds the shareable Windows package:  dist\BG-Sim\  +  dist\BG-Sim-windows-x64.zip  (+ setup.exe if Inno Setup is installed)
#   powershell -ExecutionPolicy Bypass -File tools\make-dist-win.ps1
# Contents: our code + the C++ engine as WebAssembly + signed node.exe + signed Qt runtime (windeployqt).
# NOT included: third-party battle simulators, src\pool.js / src\worker.js, hsmem binary (Linux memory reader; only hsmem.cs + hsmem.ps1 ship),
# tools\, data\ (personal data), native\*.cpp sources.
$ErrorActionPreference = 'Stop'
Set-Location (Join-Path $PSScriptRoot '..')
$ROOT = (Get-Location).Path
$OUT = Join-Path $ROOT 'dist\BG-Sim'
# Qt: QT_ROOT_DIR (set by CI's install-qt-action) or the newest C:\Qt\6.*\msvc*_64
$QTBIN = if ($env:QT_ROOT_DIR -and (Test-Path "$env:QT_ROOT_DIR\bin\qml.exe")) { "$env:QT_ROOT_DIR\bin" } else {
  (Get-ChildItem 'C:\Qt\6.*\msvc*_64\bin\qml.exe' | Sort-Object FullName -Descending | Select-Object -First 1).DirectoryName }
if (-not $QTBIN) { throw 'Qt 6 (msvc, 64-bit) not found: set QT_ROOT_DIR' }
$NODE = (Get-Command node).Source
$enc = New-Object Text.UTF8Encoding($false)
function Write-Text($path, $text) { [IO.File]::WriteAllText($path, ($text -replace "`r?`n", "`r`n"), $enc) }

if (Test-Path dist) { Remove-Item -Recurse -Force dist }
New-Item -ItemType Directory -Force "$OUT\native", "$OUT\node_modules\@firestone-hs", "$OUT\runtime\qt", "$OUT\licenses" | Out-Null

Write-Host '==> engine (WebAssembly)'
cmd /c native\win\build-wasm.cmd; if ($LASTEXITCODE) { throw 'wasm build failed' }
New-Item -ItemType Directory -Force "$OUT\native\win" | Out-Null
Copy-Item native\bgsim.wasm "$OUT\native\"
Copy-Item native\win\wincap.ps1, native\win\hsmem.cs, native\win\hsmem.ps1 "$OUT\native\win\"   # wincap.ps1: rating OCR helper (Windows OCR)

Write-Host '==> code'
Copy-Item -Recurse src "$OUT\src"
Remove-Item "$OUT\src\pool.js", "$OUT\src\worker.js" -ErrorAction SilentlyContinue   # dev-only (absent in the public repo)
Copy-Item -Recurse overlay "$OUT\overlay"
Remove-Item -Recurse "$OUT\overlay\+x11"
foreach ($m in '@firestone-hs\reference-data', '@firestone-hs\deckstrings', 'rxjs', 'tslib', 'zone.js') {
  Copy-Item -Recurse "node_modules\$m" "$OUT\node_modules\$m"
}
# only what node require()s at run time: drop ES-module copies, sources, source maps, type declarations
foreach ($d in '@firestone-hs\reference-data\dist\esm', 'rxjs\_esm5', 'rxjs\_esm2015', 'rxjs\src', 'rxjs\bundles', 'rxjs\migrations',
  'zone.js\lib', '@firestone-hs\deckstrings\.github') { if (Test-Path "$OUT\node_modules\$d") { Remove-Item -Recurse -Force "$OUT\node_modules\$d" } }
Get-ChildItem "$OUT\node_modules" -Recurse -File -Include *.map, *.d.ts, *.ts | Remove-Item -Force
$refVer =(Get-Content node_modules\@firestone-hs\reference-data\package.json -Raw | ConvertFrom-Json).version
$appVer = (Get-Content package.json -Raw | ConvertFrom-Json).version   # BG Sim version (src/version.js reads it)
Write-Text "$OUT\package.json" (@{ name = 'bg-sim'; version = $appVer; private = $true; dependencies = @{ '@firestone-hs/reference-data' = $refVer } } | ConvertTo-Json)

Write-Host '==> node.exe'
Copy-Item $NODE "$OUT\runtime\node.exe"

Write-Host "==> Qt runtime from $QTBIN"
Copy-Item "$QTBIN\qml.exe" "$OUT\runtime\qt\"
& "$QTBIN\windeployqt.exe" --qmldir overlay --no-translations --no-compiler-runtime --no-opengl-sw --no-system-d3d-compiler `
  --no-ffmpeg --skip-plugin-types tls,networkinformation,generic,imageformats,iconengines "$OUT\runtime\qt\qml.exe" | Out-Null
if ($LASTEXITCODE) { throw 'windeployqt failed' }
# app-local Microsoft C++ runtime (signed by Microsoft; lets qml.exe run without the VC++ redistributable)
foreach ($d in 'msvcp140.dll', 'msvcp140_1.dll', 'msvcp140_2.dll', 'vcruntime140.dll', 'vcruntime140_1.dll', 'concrt140.dll') {
  Copy-Item "$env:WINDIR\System32\$d" "$OUT\runtime\qt\"
}

Write-Host '==> icon, launcher, docs'
& "$PSScriptRoot\make-icon.ps1" "$OUT\bgsim.ico"; Remove-Item "$OUT\bgsim.png"   # shortcuts / installer icon
if (-not (Test-Path "$OUT\overlay\bgsim.ico")) { throw 'overlay\bgsim.ico missing (window icon)' }
Write-Text "$OUT\BG Sim.cmd" "@echo off`r`nrem Starts BG Sim (first start also creates Desktop / Start menu shortcuts).`r`nstart `"`" /min `"%~dp0runtime\node.exe`" `"%~dp0src\launcher.js`"`r`n"
Copy-Item dist-files\README-windows.txt "$OUT\README.txt"
if (Test-Path LICENSE) { Copy-Item LICENSE "$OUT\LICENSE.txt" }
foreach ($f in 'INSTALL-Windows.md', 'INSTALL-Windows.uk.md') { if (Test-Path $f) { Copy-Item $f "$OUT\" } }   # guides, English + Ukrainian   # BG Sim itself: GPL-3.0 (public repo)
Copy-Item dist-files\THIRD_PARTY_NOTICES-windows.txt "$OUT\THIRD_PARTY_NOTICES.txt"
if (Test-Path dist-files\licenses) { Copy-Item dist-files\licenses\* "$OUT\licenses\" } else { Write-Warning 'dist-files\licenses missing (Node.js / LGPL texts)' }

Write-Host '==> guard: nothing excluded may be in the package'
$bad = @()
if (Test-Path "$OUT\node_modules\@firestone-hs\simulate-bgs-battle") { $bad += 'simulate-bgs-battle package' }
$bad += Get-ChildItem $OUT -Recurse -File | Where-Object { $_.Name -match '^(pool|worker)\.js$' -and $_.DirectoryName -eq "$OUT\src" } | ForEach-Object { $_.FullName }
$bad += Get-ChildItem $OUT -Recurse | Where-Object { $_.Name -match 'hsmem' -and $_.Name -notin 'hsmem.cs', 'hsmem.ps1' } | ForEach-Object { $_.FullName }
$bad += Get-ChildItem "$OUT\src", "$OUT\overlay" -Recurse -File | Select-String -Pattern "require\(['""]@firestone-hs/simulate-bgs-battle" | ForEach-Object { $_.Path }
# main.js may only *probe* for the simulator (require.resolve inside try), which fails without the package
$bad = $bad | Where-Object { $_ -and $_ -notmatch 'src\\main\.js$' }
if ($bad) { throw "excluded content found:`n$($bad -join "`n")" }
if (Test-Path "$OUT\data") { throw 'data\ must not be shipped' }

Write-Host '==> zip'
Compress-Archive -Path $OUT -DestinationPath "$ROOT\dist\BG-Sim-windows-x64.zip" -CompressionLevel Optimal
$iscc = @("${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe", "$env:ProgramFiles\Inno Setup 6\ISCC.exe", "$env:LOCALAPPDATA\Programs\Inno Setup 6\ISCC.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1
if ($iscc) {
  Write-Host '==> setup.exe (Inno Setup)'
  & $iscc /Q "/DAppDir=$OUT" "/DOutDir=$ROOT\dist" "/DAppVer=$appVer" dist-files\bgsim-setup.iss
  if ($LASTEXITCODE) { throw 'Inno Setup failed' }
} else { Write-Warning 'Inno Setup not found: setup.exe skipped' }
Get-ChildItem dist -File | ForEach-Object { '{0,-32} {1,8:N1} MB' -f $_.Name, ($_.Length / 1MB) }
'{0,-32} {1,8:N1} MB' -f 'BG-Sim\ (unpacked)', ((Get-ChildItem $OUT -Recurse -File | Measure-Object Length -Sum).Sum / 1MB)
