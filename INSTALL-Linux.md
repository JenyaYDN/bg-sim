# BG Sim on Linux: installation

**English** · [Українська](INSTALL-Linux.uk.md)

You need: Linux x64 with kernel 6.1 or newer, Hearthstone running in Wine (Lutris, Bottles, Steam Proton or
`~/.wine`), the English game client (for rating recognition), and KDE Plasma 6, GNOME or another desktop with XWayland/X11.

## 1. Download
Download `bg-sim-linux-x64.tar.gz` from [Releases](../../releases/latest) and unpack it, for example into your home folder:
```sh
cd ~
tar xzf ~/Downloads/bg-sim-linux-x64.tar.gz
cd ~/bg-sim
```

## 2. Install
```sh
./install.sh
```
The script:
1. installs the required packages (asks for your `sudo` password): `apt` on **Ubuntu / Debian**, `pacman` on
   **Arch / CachyOS / Manjaro**;
2. builds the engine for your CPU (if that fails, the prebuilt portable engine stays);
3. looks for Hearthstone in Wine prefixes (Lutris, Bottles, Steam, `~/.wine`); if it can't find it, it asks for
   the folder that contains `Hearthstone.exe`;
4. turns on the logging the game needs (`log.config` in the prefix);
5. adds "BG Sim" to the applications menu.

Other distributions (Fedora, openSUSE…): install these packages yourself first, then run `./install.sh`:
Node.js 18+, Qt 6 (`qml`, QtQuick Controls / Layouts, Qt.labs.platform; on KDE also layer-shell-qt), g++, make,
ImageMagick, tesseract with English data, xprop.

## 3. Start
1. **Restart Hearthstone** if it was running (the game reads its logging settings only at start-up).
2. Start **BG Sim** from the applications menu (or run `~/bg-sim/launch.sh`).
3. In the game, use "Windowed" or "Windowed Fullscreen" mode: the panels can't be drawn over exclusive fullscreen.

## Using it
The interface is in Ukrainian; the main labels are translated below.
- **"BG Sim" window**: status (game, log, engine, rating), panel switches, settings,
  «Змінити розташування» (*Edit layout*: drag the panels with the mouse; resize with the corner or the mouse wheel),
  «Закрити програму» (*Quit*). The window's close button only hides it; bring it back from the applications menu
  or the tray icon.
- **Tray icon** (KDE out of the box; GNOME needs the "AppIndicator" extension): click opens the window; the menu has
  *Edit layout* and *Quit*.
- **Prediction panel** appears at the start of every combat. By default the panels are shown only while the
  Hearthstone window is active (option «Лише коли активне вікно Hearthstone» in the BG Sim window).
- **Rating**: open the Battlegrounds lobby for a few seconds and BG Sim reads the number from the screen.
  Works while the game is covered by other windows, but not while it is minimised. The Duos rating is read separately.

## Troubleshooting
- **No panels over the game.** Make sure the game isn't in exclusive fullscreen. You can force the overlay mode:
  `BGSIM_OVERLAY=x11 ./run.sh` (GNOME) or `BGSIM_OVERLAY=layershell ./run.sh` (KDE Plasma 6).
- **«лог не знайдено» (log not found).** Check the game folder shown in the BG Sim window. You can set it in
  `data/settings.json`: `"hsDir": "/path/to/Hearthstone"`, then restart BG Sim.
- **Rating isn't recognised.** You need `tesseract` with English data, ImageMagick and `xprop`, and the English game client.
- Log file: `~/bg-sim/data/run.log`. To run with output in the terminal: `cd ~/bg-sim && ./run.sh` (Ctrl+C stops it).

## Updating
Quit BG Sim, unpack the new archive over the old folder and run `./install.sh` again.
Your settings and history in `data/` are kept.

## Uninstalling
```sh
rm -rf ~/bg-sim ~/.local/share/applications/bg-sim.desktop ~/.local/share/applications/bgsim.qml*.desktop
```
You can leave the game's logging on (it does no harm) or remove the `[Power]` and `[LoadingScreen]` sections from
`…/drive_c/users/<name>/AppData/Local/Blizzard/Hearthstone/log.config`.
