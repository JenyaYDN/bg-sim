# BG Sim on Windows: installation

**English** · [Українська](INSTALL-Windows.uk.md)

You need: Windows 10 or 11 (64-bit) and the English Hearthstone client (for rating recognition).
No administrator rights are needed: BG Sim installs for the current user only.

## Option 1: installer (recommended)
1. Download **`BG-Sim-setup.exe`** from [Releases](../../releases/latest).
2. Run it and click "Next".
   The program isn't code-signed, so Windows may show "Windows protected your PC".
   Click "More info" → "Run anyway".
3. At the end keep "Launch BG Sim" ticked, or start it later with the "BG Sim" shortcut on the desktop or in the Start menu.

If Windows blocks the installer completely (**Smart App Control** is on), use the zip archive instead.

## Option 2: zip archive
1. Download **`BG-Sim-windows-x64.zip`**.
2. **Before unpacking**, right-click the zip → "Properties" → tick **"Unblock"** at the bottom → "OK".
   Otherwise Windows with Smart App Control blocks the program ("Dangerous file extension from the Internet").
3. Unpack it anywhere (for example `Documents\BG-Sim`) and double-click **`BG Sim.cmd`**.
   The first start creates "BG Sim" shortcuts on the desktop and in the Start menu.

## First start
- BG Sim turns on the logging Hearthstone needs in
  `%LOCALAPPDATA%\Blizzard\Hearthstone\log.config` (the old file is kept next to it as `.bgsim-backup`).
  **If Hearthstone was already running, restart it.**
- In the game, use "Windowed" or "Windowed Fullscreen" mode: the panels can't be drawn over exclusive fullscreen.

## Using it
The interface is in Ukrainian; the main labels are translated below.
- **"BG Sim" window**: status (game, log, engine, rating), panel switches, settings,
  «Змінити розташування» (*Edit layout*: drag the panels with the mouse; resize with the corner or the mouse wheel),
  «Закрити програму» (*Quit*). The window's close button only hides it.
- **BG Sim tray icon** (next to the clock, possibly under the "^" arrow): click opens the window; right-click shows
  a menu with the version, *Edit layout* and *Quit*.
- **Prediction panel** appears at the start of every combat. By default the panels are shown only while the
  Hearthstone window is active (option «Лише коли активне вікно Hearthstone» in the BG Sim window).
- **Rating**: open the Battlegrounds lobby for a few seconds and BG Sim reads the number from the screen with the
  built-in Windows OCR. Only the Hearthstone window is captured; nothing is sent anywhere.
  Works while the game is covered by other windows, but not while it is minimised.

## Data and logs
`%LOCALAPPDATA%\BG Sim`: settings, panel layout, game history, the `run.log` log file.

## Troubleshooting
- **No panels.** The game must not be in exclusive fullscreen; check that the panels are switched on in the BG Sim window.
- **«лог не знайдено» (log not found).** Restart Hearthstone after the first start of BG Sim.
- **Rating isn't recognised.** Windows needs the English OCR language
  ("Settings" → "Time & language" → "Language" → add English (United States)); the game must not be minimised.

## Updating
Installer: just run the new `BG-Sim-setup.exe` (your data is kept). Zip: quit BG Sim and unpack the new archive
over the old one (remember to "Unblock" it first).

## Uninstalling
Installer: "Settings" → "Apps" → BG Sim → "Uninstall". Zip: delete the folder and the shortcuts.
Your data stays in `%LOCALAPPDATA%\BG Sim`; delete it by hand if you don't need it.
