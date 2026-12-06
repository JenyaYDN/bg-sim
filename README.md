# BG Sim — Hearthstone Battlegrounds combat predictor

**English** · [Українська](README.uk.md)

At the start of every Battlegrounds combat BG Sim takes both boards from the game log, simulates the fight
hundreds of thousands of times with its own C++ engine and shows, in an overlay above the game:
- **win / tie / loss** odds;
- expected damage both ways and the chance of lethal;
- your Battlegrounds rating and game history (session, last 10 games, average place);
- the board of any opponent you have fought: point at their hero in the game's hero list.

BG Sim **only reads** the game's log file (and, in the Battlegrounds lobby, the rating number on screen;
in a game, where the mouse pointer is, for the hero list).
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
- `native/linux/hsmem.c` (Linux, optional) reads the rating and the lobby's minion types straight from the game's memory,
  **read-only** (it never writes to the game). Build and allow it once, then pick «пам'яті гри (hsmem)» in the
  settings: `make -C native/linux hsmem && sudo setcap cap_sys_ptrace+ep native/linux/hsmem`
  (repeat `setcap` after every rebuild). Without it BG Sim uses OCR as above.
- `overlay/` is the Qt 6 / QML interface: prediction panel, rating panel, settings window, tray icon.
- Card data (`cards_enUS.json`) is downloaded at run time from `static.zerotoheroes.com`
  through an MIT-licensed card reference library (see `dist-files/THIRD_PARTY_NOTICES.txt`).

## Privacy and community statistics

BG Sim works fully offline by default. On the first start it asks once whether you want to **share anonymous
statistics**; you can change the answer at any time (settings → «Statistics»). Only when it is on, after every
finished game BG Sim sends one record to the BG Sim statistics server (source in [`server/`](server/)):

- hero, final place, number of turns, mode, the lobby's minion types and your main type;
- your rating rounded down to a 1000 bracket (e.g. 6000), never the exact number;
- for each combat: turn, result, damage, the predicted chance of that result, and unsupported card ids;
- for a few combats (unsupported, surprising, or a 15% random sample) the two boards — card ids and stats only.

Not sent: your BattleTag, account, opponents' names or anything else from your computer; the server does not
store IP addresses. The record carries a random installation id (`data/install.json`) so the server can
drop duplicates; it is not linked to any account. In return the app downloads the aggregated statistics of all
players twice a day (hero and type placements per rating bracket), shown under «Whose statistics: all players».

## Building from source
Linux:
```sh
npm ci
make -C native          # engine built for your CPU
make -C native/linux xcursor  # optional (needs libX11 headers): opponent board on hover over the hero list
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
