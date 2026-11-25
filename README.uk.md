# BG Sim — прогноз боїв Hearthstone Battlegrounds

[English](README.md) · **Українська**


На початку кожного бою програма бере обидва столи з логу гри, симулює бій сотні тисяч разів і
показує поверх гри:
- шанси **перемоги / нічиї / поразки**;
- очікувану шкоду в обидва боки й шанс леталу;
- рейтинг Battlegrounds та історію ігор (сесія, останні 10 ігор, середнє місце).

Програма **лише читає** лог гри (і на екрані лобі — число рейтингу). Вона нічого не змінює в грі,
не читає її пам'ять і не натискає нічого за тебе.

## Завантаження і встановлення

Готові пакети — на сторінці [**Releases**](../../releases/latest):

| Система | Файл | Інструкція |
|---|---|---|
| Windows 10 / 11 (x64) | `BG-Sim-setup.exe` або `BG-Sim-windows-x64.zip` | [INSTALL-Windows.uk.md](INSTALL-Windows.uk.md) |
| Linux x64 (Ubuntu / Debian / Arch / CachyOS…; гра у Wine, Lutris, Bottles або Steam Proton) | `bg-sim-linux-x64.tar.gz` | [INSTALL-Linux.uk.md](INSTALL-Linux.uk.md) |

Після встановлення **перезапусти Hearthstone**: програма вмикає в грі потрібне логування, і гра
читає це налаштування лише під час запуску.

## Як це працює
- `src/gamestate.js` читає `Power.log` і на початку бою знімає стан обох столів.
- `native/bgsim.cpp` — власний рушій бою на C++20, написаний за правилами гри й текстами карт.
  На Linux це звичайна програма, на Windows — WebAssembly всередині Node.js (так його не блокує Smart App Control).
  Підтримує ~99 % реальних боїв; якщо в бою є невідома карта, панель пише «не підтримується» та назву карти.
- `src/ocr-rating.js` — рейтинг: у лог гри він не пишеться, тому програма розпізнає його на екрані лобі
  Battlegrounds (Linux: ImageMagick + tesseract; Windows: вбудоване розпізнавання тексту Windows).
  Знімається лише вікно Hearthstone, і знімок нікуди не надсилається.
- `overlay/` — інтерфейс на Qt 6 / QML: панель прогнозу, панель рейтингу, вікно налаштувань, іконка в треї.
- Дані карт (`cards_enUS.json`) завантажуються під час роботи з `static.zerotoheroes.com`
  (через бібліотеку [@firestone-hs/reference-data](https://www.npmjs.com/package/@firestone-hs/reference-data), MIT).

## Збірка з вихідного коду
Linux:
```sh
npm ci
make -C native          # рушій під твій процесор
./run.sh                # демон + оверлей (Ctrl+C — зупинити)
```
Пакет для поширення: `tools/make-dist.sh` → `dist/bg-sim-linux-x64.tar.gz`.

Windows: Node.js, Qt 6.8 (msvc2022_64), Zig (`pip install ziglang`), Inno Setup 6, потім
`powershell -ExecutionPolicy Bypass -File tools\make-dist-win.ps1` → `dist\BG-Sim-setup.exe` і `dist\BG-Sim-windows-x64.zip`.

Готові пакети збирає GitHub Actions (`.github/workflows/release.yml`) для кожного тегу `v*`.

## Ліцензія
BG Sim — вільна програма під ліцензією **GNU GPL v3 або новішою** (див. [LICENSE](LICENSE)).
Сторонні компоненти та їхні ліцензії перелічено в `dist-files/THIRD_PARTY_NOTICES*.txt`.

Hearthstone® і Battlegrounds — торгові марки Blizzard Entertainment, Inc. Програма не пов'язана з Blizzard
і не схвалена нею.
