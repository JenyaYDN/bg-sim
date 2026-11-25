#!/usr/bin/env bash
# Desktop launcher: starts bg-sim in the background (no terminal). Does nothing if it is already running.
cd "$(dirname "$(readlink -f "$0")")"
if curl -s -m 1 http://127.0.0.1:8787/state >/dev/null 2>&1; then
  # already running: bring the control window back
  curl -s -m 1 -X POST http://127.0.0.1:8787/ui/show >/dev/null 2>&1
  exit 0
fi
mkdir -p data
setsid ./run.sh > data/run.log 2>&1 < /dev/null &
notify-send -a "BG Sim" "BG Sim запущено" "Налаштування й закриття — у вікні «BG Sim»" 2>/dev/null
