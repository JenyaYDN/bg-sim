# hsmem - Windows wrapper for the read-only BG rating / lobby-tribes memory reader (native/win/hsmem.cs, used by src/history.js
# and src/memraces.js when ratingSource = hsmem). READ-ONLY: the C# opens Hearthstone with PROCESS_QUERY_INFORMATION |
# PROCESS_VM_READ only. A plain PowerShell script on purpose (Smart App Control blocks unsigned .exe files).
# shortcut: compiles the C# on every call (~1-2 s), a persistent helper like wincap.ps1 if peeks every 3 s cost too much CPU
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object Text.UTF8Encoding($false)
Add-Type -Path (Join-Path $PSScriptRoot 'hsmem.cs')
[Console]::Out.WriteLine([HsMem]::Run([string[]]$args))
