# BG Sim on Windows: daemon (node src\main.js) + overlay (qml.exe overlay\main.qml). Ctrl+C or «Закрити програму» stops both.
#   powershell -ExecutionPolicy Bypass -File run.ps1           # with console output
#   powershell -ExecutionPolicy Bypass -File run.ps1 -Hidden   # used by «BG Sim.cmd»: output goes to data\run.log
# Looks for node.exe / qml.exe in runtime\ (packaged build) first, then on PATH / in the default Qt folder.
param([switch]$Hidden)
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
New-Item -ItemType Directory -Force data | Out-Null

function Find-Exe($local, $name, $globs) {
  if (Test-Path $local) { return (Resolve-Path $local).Path }
  $c = Get-Command $name -ErrorAction SilentlyContinue
  if ($c) { return $c.Source }
  foreach ($g in $globs) {
    $hit = Get-ChildItem $g -ErrorAction SilentlyContinue | Sort-Object FullName -Descending | Select-Object -First 1
    if ($hit) { return $hit.FullName }
  }
  return $null
}
$node = Find-Exe 'runtime\node.exe' 'node' @("$env:ProgramFiles\nodejs\node.exe")
$qml  = Find-Exe 'runtime\qt\qml.exe' 'qml' @('C:\Qt\6.*\msvc*_64\bin\qml.exe', 'C:\Qt\6.*\mingw*_64\bin\qml.exe')
if (-not $node) { throw 'node.exe not found (install Node.js LTS)' }
if (-not $qml)  { throw 'qml.exe (Qt 6) not found' }

# already running: just bring the control window back
try { Invoke-WebRequest -UseBasicParsing -TimeoutSec 1 http://127.0.0.1:8787/state | Out-Null
      Invoke-WebRequest -UseBasicParsing -TimeoutSec 1 -Method Post http://127.0.0.1:8787/ui/show | Out-Null
      exit 0 } catch {}

$log = Join-Path $PSScriptRoot 'data\run.log'
$common = @{ WorkingDirectory = $PSScriptRoot; PassThru = $true }
if ($Hidden) {
  $daemon = Start-Process $node 'src\main.js' @common -WindowStyle Hidden -RedirectStandardOutput $log -RedirectStandardError "$log.err"
} else {
  $daemon = Start-Process $node 'src\main.js' @common -NoNewWindow
}
Start-Sleep -Milliseconds 1200
$env:QT_FORCE_STDERR_LOGGING = '1'
$overlay = Start-Process $qml '-S windows overlay\main.qml' @common -NoNewWindow
try {
  while (-not $daemon.HasExited) {
    if ($overlay.HasExited) { break }
    Start-Sleep -Milliseconds 500
  }
} finally {
  foreach ($p in @($daemon, $overlay)) { if ($p -and -not $p.HasExited) { try { $p.Kill() } catch {} } }
}
