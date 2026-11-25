#!/usr/bin/env bash
# BG Sim installer for Ubuntu / Debian (works on other distros if the dependencies are already there).
# Run from the unpacked folder:  ./install.sh
set -e
cd "$(dirname "$(readlink -f "$0")")"
APP=$PWD
say() { printf '\033[1;36m==>\033[0m %s\n' "$*"; }
warn() { printf '\033[1;33m!!\033[0m %s\n' "$*"; }

# ---- 1. system packages ----
PKGS="nodejs curl libnotify-bin g++ make imagemagick tesseract-ocr tesseract-ocr-eng x11-utils qml-qt6 qt6-qpa-plugins qml6-module-qtquick qml6-module-qtquick-window \
qml6-module-qtquick-controls qml6-module-qtquick-layouts qml6-module-qtquick-templates qml6-module-qtqml-workerscript \
qml6-module-qt-labs-platform"
if command -v apt-get >/dev/null; then
  missing=""
  for p in $PKGS; do dpkg -s "$p" >/dev/null 2>&1 || missing="$missing $p"; done
  if [ -n "$missing" ]; then
    say "Потрібні пакети:$missing"
    sudo apt-get update && sudo apt-get install -y $missing
  fi
elif command -v pacman >/dev/null; then
  # Arch / CachyOS / Manjaro / EndeavourOS
  APKGS="nodejs curl libnotify gcc make imagemagick tesseract tesseract-data-eng xorg-xprop qt6-declarative layer-shell-qt"
  missing=""
  for p in $APKGS; do pacman -Qq "$p" >/dev/null 2>&1 || missing="$missing $p"; done
  if [ -n "$missing" ]; then
    say "Потрібні пакети:$missing"
    sudo pacman -S --needed --noconfirm $missing
  fi
else
  warn "Не Ubuntu/Debian/Arch: постав сам Node.js >= 18, Qt 6 (qml + QtQuick Controls/Layouts + Qt.labs.platform),"
  warn "g++, make, ImageMagick, tesseract з англійською мовою, xprop (див. INSTALL-Linux.md)."
fi

node_major=$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)
if [ "$node_major" -lt 18 ]; then
  warn "Node.js $node_major — застарий (треба 18+). На Ubuntu 22.04: sudo snap install node --classic"
  exit 1
fi

# ---- 2. C++ engine: build for this CPU (faster); the prebuilt portable one stays as fallback ----
if command -v g++ >/dev/null && command -v make >/dev/null; then
  say "Збираю рушій C++ під цей процесор…"
  if make -C native -s bgsim.local CXXFLAGS="-O3 -march=native -std=c++20 -pthread" >/dev/null 2>&1; then
    mv -f native/bgsim.local native/bgsim
  else
    warn "Збірка не вдалась — лишаю готовий універсальний bgsim"
  fi
fi
[ -x native/bgsim ] || { warn "native/bgsim відсутній"; exit 1; }

# ---- 3. Hearthstone folder + logging ----
HS=$(node -e 'process.stdout.write(require("./src/hsdir").findHsDir() || "")')
if [ -z "$HS" ]; then
  warn "Не знайшов Hearthstone у Wine-префіксі."
  read -r -p "Вкажи шлях до папки Hearthstone (де Hearthstone.exe): " HS
fi
[ -d "$HS" ] || { warn "Папки '$HS' не існує"; exit 1; }
mkdir -p data
node -e '
const fs=require("fs"),p="data/settings.json";let s={};try{s=JSON.parse(fs.readFileSync(p,"utf8"))}catch{}
s.hsDir=process.argv[1];fs.writeFileSync(p,JSON.stringify(s,null,1))' "$HS"
say "Hearthstone: $HS"

PREFIX=${HS%%/drive_c/*}
POWER='[Power]
LogLevel=1
FilePrinting=True
ConsolePrinting=False
ScreenPrinting=False
Verbose=True'
found=0
for u in "$PREFIX"/drive_c/users/*/; do
  case "$(basename "$u")" in Public) continue;; esac
  dir="$u/AppData/Local/Blizzard/Hearthstone"
  [ -d "$u/AppData" ] || continue
  mkdir -p "$dir"; cfg="$dir/log.config"; found=1
  if [ -f "$cfg" ] && grep -q '^\[Power\]' "$cfg"; then
    # make sure the [Power] section has the right values
    awk -v power="$POWER" 'BEGIN{skip=0} /^\[/{ if(skip){skip=0} } /^\[Power\]/{print power; skip=1; next} !skip{print}' "$cfg" > "$cfg.tmp" && mv "$cfg.tmp" "$cfg"
  else
    printf '%s\n' "$POWER" >> "$cfg"
  fi
  say "Логування увімкнено: $cfg"
done
[ $found = 1 ] || warn "Не знайшов drive_c/users/*/AppData у префіксі — log.config не створено"

# ---- 4. launcher ----
chmod +x run.sh launch.sh native/bgsim
mkdir -p ~/.local/share/applications
cat > ~/.local/share/applications/bg-sim.desktop <<DESK
[Desktop Entry]
Type=Application
Name=BG Sim
Comment=Hearthstone Battlegrounds combat predictor
Exec="$APP/launch.sh"
Icon=$APP/overlay/bgsim.png
Terminal=false
Categories=Game;
DESK
# taskbar icon on Wayland: the overlay's app_id is "bgsim.<qml binary name>" (main.qml sets the domain "bgsim")
for qb in qml6 qml; do
cat > ~/.local/share/applications/bgsim.$qb.desktop <<DESK
[Desktop Entry]
Type=Application
Name=BG Sim
Exec="$APP/launch.sh"
Icon=$APP/overlay/bgsim.png
Terminal=false
NoDisplay=true
DESK
done
say "Готово. Запуск: «BG Sim» у меню програм (або $APP/launch.sh)."
say "Якщо Hearthstone вже запущено — перезапусти його, щоб він почав писати лог."
