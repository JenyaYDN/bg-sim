#!/usr/bin/env bash
# Start the bg-sim daemon + overlay (both panels, layout editor, control window). Ctrl+C stops everything.
# Overlay mode: layer-shell on KDE Plasma / wlroots (when the org.kde.layershell QML module is installed),
# otherwise X11 (XWayland) override-redirect windows — GNOME / Ubuntu. Force with BGSIM_OVERLAY=layershell|x11.
cd "$(dirname "$(readlink -f "$0")")"

QML=$(command -v qml6 || command -v /usr/lib/qt6/bin/qml || ls /usr/lib/*/qt6/bin/qml 2>/dev/null | head -1)
[ -n "$QML" ] || { echo "qml (Qt 6) not found — run ./install.sh" >&2; exit 1; }

mode=${BGSIM_OVERLAY:-}
if [ -z "$mode" ]; then
  mode=x11
  if [ "$XDG_SESSION_TYPE" = wayland ] && ! echo "$XDG_CURRENT_DESKTOP" | grep -qi gnome; then
    for d in /usr/lib/qt6/qml /usr/lib/*/qt6/qml /usr/lib64/qt6/qml; do
      [ -d "$d/org/kde/layershell" ] && mode=layershell && break
    done
  fi
fi

node src/main.js &
DAEMON=$!
trap 'kill $DAEMON $OVERLAY 2>/dev/null' EXIT INT TERM
sleep 1
echo "[bg-sim] overlay mode: $mode"
if [ "$mode" = x11 ]; then
  QT_QPA_PLATFORM=xcb QT_FORCE_STDERR_LOGGING=1 "$QML" -a widget --qwindowicon overlay/bgsim.png -S x11 overlay/main.qml &
else
  # the qml runtime (Qt >= 6.12) sends its own Qt logo through xdg-toplevel-icon, which KWin shows in the title bar;
  # without that interface the compositor takes the icon from bgsim.qml(6).desktop (matched by the app_id)
  QT_WAYLAND_DISABLED_INTERFACES=xdg_toplevel_icon_manager_v1 \
  QT_FORCE_STDERR_LOGGING=1 "$QML" -a widget --qwindowicon overlay/bgsim.png overlay/main.qml &
fi
OVERLAY=$!
wait $DAEMON
