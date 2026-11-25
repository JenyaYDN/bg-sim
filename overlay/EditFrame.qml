// Draggable / resizable outline of a panel inside the layout editor.
import QtQuick

Rectangle {
    id: f
    property string label: ""
    property real fx: 0
    property real fy: 0
    property real fs: 1
    property real baseW: 100
    property real baseH: 100
    property bool resizable: true
    signal moved(real x, real y)
    signal scaled(real s)

    x: fx; y: fy
    width: baseW * fs; height: baseH * fs
    color: "#1a3b82f6"
    border.color: drag.pressed || corner.pressed ? "#60a5fa" : "#93c5fd"
    border.width: 2
    radius: 10

    function clampScale(s) { return Math.max(0.5, Math.min(2.5, s)) }

    Text {
        visible: f.label.length > 1
        anchors.bottom: parent.top; anchors.bottomMargin: 4; anchors.left: parent.left
        text: f.label + (f.resizable ? "  " + Math.round(f.fs * 100) + "%" : "")
        color: "white"; font.pixelSize: 12; style: Text.Outline; styleColor: "black"
    }

    MouseArea {
        id: drag
        anchors.fill: parent
        cursorShape: Qt.SizeAllCursor
        property point start
        property real sx; property real sy
        onPressed: (m) => { start = mapToItem(null, m.x, m.y); sx = f.fx; sy = f.fy }
        onPositionChanged: (m) => {
            if (!pressed) return
            var p = mapToItem(null, m.x, m.y)
            var root = f.parent
            var nx = Math.max(0, Math.min(root.width - f.width, sx + p.x - start.x))
            var ny = Math.max(0, Math.min(root.height - f.height, sy + p.y - start.y))
            f.moved(nx, ny)
        }
        onWheel: (w) => { if (f.resizable) f.scaled(f.clampScale(f.fs + (w.angleDelta.y > 0 ? 0.05 : -0.05))) }
    }

    Rectangle {
        id: handle
        visible: f.resizable
        width: 16; height: 16; radius: 3
        anchors.right: parent.right; anchors.bottom: parent.bottom
        anchors.rightMargin: -6; anchors.bottomMargin: -6
        color: corner.pressed ? "#60a5fa" : "#93c5fd"
        MouseArea {
            id: corner
            anchors.fill: parent
            cursorShape: Qt.SizeFDiagCursor
            property point start
            property real s0
            onPressed: (m) => { start = mapToItem(null, m.x, m.y); s0 = f.fs }
            onPositionChanged: (m) => {
                if (!pressed) return
                var p = mapToItem(null, m.x, m.y)
                var w0 = f.baseW * s0
                f.scaled(f.clampScale(s0 * (w0 + p.x - start.x) / w0))
            }
        }
    }
}
