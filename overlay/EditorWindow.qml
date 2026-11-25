// Full-screen layout editor window (layer-shell variant: KDE Plasma / wlroots). X11 variant: +x11/EditorWindow.qml
import QtQuick
import QtQuick.Window
import org.kde.layershell 1.0 as LayerShell

Window {
    color: "#40000000"
    flags: Qt.FramelessWindowHint
    LayerShell.Window.scope: "bg-sim-editor"
    LayerShell.Window.layer: LayerShell.Window.LayerOverlay
    LayerShell.Window.anchors: LayerShell.Window.AnchorTop | LayerShell.Window.AnchorBottom | LayerShell.Window.AnchorLeft | LayerShell.Window.AnchorRight
    LayerShell.Window.keyboardInteractivity: LayerShell.Window.KeyboardInteractivityOnDemand
    LayerShell.Window.exclusionZone: -1
}
