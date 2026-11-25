// Full-screen layout editor window, X11 variant (GNOME / Ubuntu, run with QT_QPA_PLATFORM=xcb and qml -S x11).
// Override-redirect: stays above the (even full-screen) game; Esc may not reach it, the «Готово» button does.
import QtQuick
import QtQuick.Window

Window {
    color: "#40000000"
    x: 0; y: 0
    width: Screen.width; height: Screen.height
    flags: Qt.FramelessWindowHint | Qt.WindowStaysOnTopHint | Qt.X11BypassWindowManagerHint
    onVisibleChanged: if (visible) { raise(); requestActivate() }
}
