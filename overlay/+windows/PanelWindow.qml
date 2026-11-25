// A click-through overlay window holding one panel at (px, py) with scale s — Windows variant.
// Qt picks +windows/ automatically on Windows. Topmost tool window (no taskbar button, never takes focus).
// The game must run in "Windowed" or "Fullscreen windowed" mode: exclusive fullscreen hides every overlay.
import QtQuick
import QtQuick.Window

Window {
    id: w
    property real px: 0
    property real py: 0
    property real s: 1
    property string scopeName: "bg-sim"
    default property alias content: holder.data
    readonly property Item panel: holder.children.length ? holder.children[0] : null

    x: Math.round(px); y: Math.round(py)
    width: Math.max(1, Math.ceil(panel ? panel.width : 1))
    height: Math.max(1, Math.ceil(panel ? panel.height : 1))
    color: "transparent"
    property bool clickable: false  // set once at creation: a clickable panel blocks clicks to the game under it
    flags: (clickable ? 0 : Qt.WindowTransparentForInput)
           | Qt.FramelessWindowHint | Qt.WindowDoesNotAcceptFocus | Qt.WindowStaysOnTopHint | Qt.Tool
    visible: true
    // keep it above the game when the game window is brought to the front
    Timer { interval: 2000; running: w.visible; repeat: true; onTriggered: w.raise() }

    Item { id: holder }  // the panel itself applies the scale (k) to fonts/sizes — crisp text at any size
}
