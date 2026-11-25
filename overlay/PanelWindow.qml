// A click-through layer-shell window that holds one panel at (px, py) with scale s.
import QtQuick
import QtQuick.Window
import org.kde.layershell 1.0 as LayerShell

Window {
    id: w
    property real px: 0
    property real py: 0
    property real s: 1
    property string scopeName: "bg-sim"
    default property alias content: holder.data
    readonly property Item panel: holder.children.length ? holder.children[0] : null

    width: Math.max(1, Math.ceil(panel ? panel.width : 1))
    height: Math.max(1, Math.ceil(panel ? panel.height : 1))
    color: "transparent"
    property bool clickable: false  // set once at creation: a clickable panel blocks clicks to the game under it
    flags: clickable ? (Qt.FramelessWindowHint | Qt.WindowDoesNotAcceptFocus)
                     : (Qt.FramelessWindowHint | Qt.WindowTransparentForInput | Qt.WindowDoesNotAcceptFocus)
    visible: true

    LayerShell.Window.scope: scopeName
    LayerShell.Window.layer: LayerShell.Window.LayerOverlay
    LayerShell.Window.anchors: LayerShell.Window.AnchorTop | LayerShell.Window.AnchorLeft
    LayerShell.Window.keyboardInteractivity: LayerShell.Window.KeyboardInteractivityNone
    LayerShell.Window.exclusionZone: -1
    LayerShell.Window.margins: ({ left: Math.round(px), top: Math.round(py), right: 0, bottom: 0 })

    Item { id: holder }  // the panel itself applies the scale (k) to fonts/sizes — crisp text at any size
}
