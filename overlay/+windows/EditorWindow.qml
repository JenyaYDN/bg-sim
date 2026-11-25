// Full-screen layout editor window — Windows variant (Qt picks +windows/ automatically).
import QtQuick
import QtQuick.Window

Window {
    color: "#40000000"
    x: 0; y: 0
    width: Screen.width; height: Screen.height
    flags: Qt.FramelessWindowHint | Qt.WindowStaysOnTopHint | Qt.Tool
    onVisibleChanged: if (visible) { raise(); requestActivate() }
}
