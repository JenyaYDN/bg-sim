import QtQuick

Rectangle {
    id: b
    property string text: ""
    property bool primary: false
    signal clicked()
    width: t.implicitWidth + 20; height: t.implicitHeight + 10
    radius: 6
    color: m.pressed ? (primary ? "#1d4ed8" : "#334155") : (primary ? "#2563eb" : (m.containsMouse ? "#334155" : "#1e293b"))
    border.color: "#50ffffff"
    Text { id: t; anchors.centerIn: parent; text: b.text; color: "white"; font.pixelSize: 13 }
    MouseArea { id: m; anchors.fill: parent; hoverEnabled: true; cursorShape: Qt.PointingHandCursor; onClicked: b.clicked() }
}
