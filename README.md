# BG Sim — Hearthstone Battlegrounds combat predictor

**English** · [Українська](README.uk.md)

At the start of every Battlegrounds combat BG Sim takes both boards from the game log, simulates the fight
hundreds of thousands of times with its own C++ engine and shows, in an overlay above the game:
- **win / tie / loss** odds;
- expected damage both ways and the chance of lethal;
- your Battlegrounds rating and game history (session, last 10 games, average place).

BG Sim **only reads** the game's log file (and, in the Battlegrounds lobby, the rating number on screen).
It never changes the game, never reads its memory and never clicks anything for you.

The program's interface is in Ukrainian for now.

## Download and install

Ready-made packages are on the [**Releases**](../../releases/latest) page:

| System | File | Guide |
|---|---|---|
| Windows 10 / 11 (x64) | `BG-Sim-setup.exe` or `BG-Sim-windows-x64.zip` | [INSTALL-Windows.md](INSTALL-Windows.md) |
| Linux x64 (Ubuntu / Debian / Arch / CachyOS…; game in Wine, Lutris, Bottles or Steam Proton) | `bg-sim-linux-x64.tar.gz` | [INSTALL-Linux.md](INSTALL-Linux.md) |

After installing, **restart Hearthstone**: BG Sim turns on the logging it needs, and the game reads that setting
only when it starts.

## How it works
- `src/gamestate.js` follows `Power.log` and captures both boards when a combat starts.
- `native/bgsim.cpp` is BG Sim's own C++20 combat engine, written from the game rules and the card texts.
  On Linux it is a normal program; on Windows it runs as WebAssembly inside Node.js, so Smart App Control
  does not block it. It supports ~99 % of real combats. If a combat has a card the engine doesn't know yet,
  the panel says «не підтримується» ("not supported") and names the card.
- `src/ocr-rating.js` reads the rating. The game doesn't write it to any log, so BG Sim recognises it on the
  Battlegrounds lobby screen (Linux: ImageMagick + tesseract; Windows: the built-in Windows OCR).
  Only the Hearthstone window is captured, and the image never leaves your PC.
- `overlay/` is the Qt 6 / QML interface: prediction panel, rating panel, settings window, tray icon.
- Card data (`cards_enUS.json`) is downloaded at run time from `static.zerotoheroes.com`
  through the [@firestone-hs/reference-data](https://www.npmjs.com/package/@firestone-hs/reference-data) library (MIT).

## Building from source
Linux:
```sh
npm ci
make -C native          # engine built for your CPU
./run.sh                # daemon + overlay (Ctrl+C stops both)
```
Distributable package: `tools/make-dist.sh` → `dist/bg-sim-linux-x64.tar.gz`.

Windows: install Node.js, Qt 6.8 (msvc2022_64), Zig (`pip install ziglang`) and Inno Setup 6, then run
`powershell -ExecutionPolicy Bypass -File tools\make-dist-win.ps1` → `dist\BG-Sim-setup.exe` and `dist\BG-Sim-windows-x64.zip`.

GitHub Actions (`.github/workflows/release.yml`) builds both packages for every `v*` tag and attaches them to the release.

## License
BG Sim is free software under the **GNU GPL v3 or later** (see [LICENSE](LICENSE)).
Third-party components and their licenses are listed in `dist-files/THIRD_PARTY_NOTICES*.txt`.

Hearthstone® and Battlegrounds are trademarks of Blizzard Entertainment, Inc. BG Sim is not affiliated with or
endorsed by Blizzard.
