#!/usr/bin/env bash
# Builds the shareable package dist/bg-sim-linux-x64.tar.gz — C++ engine only, WITHOUT any third-party
# battle simulator and without personal data (data/, tools/) and without the memory reader (hsmem; the rating comes from OCR).
set -e
cd "$(dirname "$(readlink -f "$0")")/.."
OUT=dist/bg-sim
rm -rf dist && mkdir -p $OUT/native/linux $OUT/node_modules/@firestone-hs
cp -r src overlay $OUT/
rm -f $OUT/src/worker.js $OUT/src/pool.js $OUT/src/launcher.js
cp native/bgsim.cpp native/Makefile $OUT/native/
make -C native -s portable && mv native/bgsim.portable $OUT/native/bgsim
# leaderboard hover helper (libX11 only); without it the feature is just off
cp native/linux/xcursor.c native/linux/Makefile $OUT/native/linux/ && make -C native/linux -s xcursor && cp native/linux/xcursor $OUT/native/linux/xcursor
[ -f LICENSE ] && cp LICENSE $OUT/
for f in INSTALL-Linux.md INSTALL-Linux.uk.md; do [ -f $f ] && cp $f $OUT/; done
cp run.sh launch.sh dist-files/install.sh dist-files/README.md dist-files/THIRD_PARTY_NOTICES.txt $OUT/
for m in @firestone-hs/reference-data @firestone-hs/deckstrings rxjs tslib zone.js; do cp -r node_modules/$m $OUT/node_modules/$m; done
node -e '
const v=require("./node_modules/@firestone-hs/reference-data/package.json").version;
require("fs").writeFileSync(process.argv[1], JSON.stringify({ name: "bg-sim", version: require("./package.json").version, private: true,
  dependencies: { "@firestone-hs/reference-data": v } }, null, 2) + "\n")' $OUT/package.json
# guard: no third-party battle simulator may be in the package
if grep -rl --include=*.js "require(.@firestone-hs/simulate-bgs-battle" $OUT/src $OUT/overlay 2>/dev/null | grep -q . ; then
  echo "ERROR: third-party simulator referenced" >&2; exit 1; fi
[ ! -e $OUT/node_modules/@firestone-hs/simulate-bgs-battle ]
chmod +x $OUT/*.sh $OUT/native/bgsim
tar -C dist -czf dist/bg-sim-linux-x64.tar.gz bg-sim
ls -la dist/bg-sim-linux-x64.tar.gz
