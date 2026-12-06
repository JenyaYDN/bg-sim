// The lobby's minion types (content only; positioned/scaled by main.qml).
// Found from the minions the Tavern offers, so early in a game some are still unknown: shown as "?".
import QtQuick
import "i18n.js" as I
import "tribes.js" as Tr

Rectangle {
    id: root
    property real k: 1                 // panel scale (from the layout editor)
    function f(n) { return Math.round(n * k) }
    property string lang: "uk"         // "uk" | "en" (from main.qml)
    function tx(s) { return I.tx(lang, s) }
    property var st: null              // /state JSON (st.tribes from the daemon)
    property bool online: false
    property bool forceShow: false     // edit mode: sample types so the panel can be placed

    readonly property color surface: "#15181d"
    readonly property color hairline: "#1affffff"
    readonly property color ink: "#eef1f5"
    readonly property color ink2: "#9aa3ae"
    readonly property color good: "#53c556"
    readonly property color bad: "#f07172"
    readonly property bool anyPlace: items.some(function (it) { return !!it.p })

    readonly property var info: st && st.tribes ? st.tribes
                                : forceShow ? { found: ["DEMON", "MURLOC", "PIRATE", "UNDEAD"], total: 5,
                                                place: { DEMON: { all: { games: 900, avg: 4.21 } }, MURLOC: { own: { games: 4, avg: 3.75 } }, PIRATE: {}, UNDEAD: { all: { games: 50, avg: 4.88 } } } } : null
    // average place when I played this type: all players' (from 20 games), else mine; "" = no games yet
    readonly property int minAll: 20
    function place(t) {
        const p = info && info.place ? info.place[t] : null
        if (!p) return null
        if (p.all && p.all.games >= minAll) return p.all
        return p.own || null
    }
    // found types, then a "?" for each one not seen yet
    readonly property var items: {
        if (!info) return []
        const out = info.found.map(function (t) { return { t: Tr.name(lang, t), c: Tr.color(t), known: true, p: place(t) } })
        for (let i = info.found.length; i < info.total; i++) out.push({ t: "?", c: "#5b636e", known: false, p: null })
        return out
    }

    // a narrow column: fits the dark strip left of the game's hero leaderboard without covering it
    implicitWidth: Math.max(col.implicitWidth, f(96)) + f(20)
    implicitHeight: col.implicitHeight + f(18)
    width: implicitWidth; height: implicitHeight
    radius: f(10)
    color: Qt.rgba(surface.r, surface.g, surface.b, 0.92)
    border.color: Qt.rgba(0.91, 0.71, 0.30, 0.45); border.width: Math.max(1, f(1))
    opacity: (online && items.length > 0) || forceShow ? 1 : 0
    Behavior on opacity { NumberAnimation { duration: 200 } }

    Column {
        id: col
        x: f(10); y: f(9)
        spacing: f(6)
        Text { text: root.anyPlace ? tx("Типи · сер. місце") : tx("Типи"); color: root.ink2; font.pixelSize: f(11) }
        Rectangle { width: Math.max(col.width, f(96)); height: 1; color: root.hairline }
        Repeater {
            model: root.items
            Row {
                spacing: f(7)
                Rectangle {
                    width: f(10); height: f(10); radius: width / 2; color: modelData.c
                    anchors.verticalCenter: parent.verticalCenter
                }
                Text {
                    // names share one width so the places line up
                    width: root.anyPlace ? f(82) : implicitWidth
                    text: modelData.t; font.pixelSize: f(14); font.bold: modelData.known
                    color: modelData.known ? root.ink : root.ink2
                    anchors.verticalCenter: parent.verticalCenter
                }
                Text {
                    visible: root.anyPlace
                    width: f(34); horizontalAlignment: Text.AlignRight
                    text: modelData.p ? modelData.p.avg.toFixed(1) : (modelData.known ? "—" : "")
                    color: !modelData.p ? root.ink2 : modelData.p.avg <= (root.st && root.st.mode === "duos" ? 2.0 : 4.0) ? root.good : modelData.p.avg >= (root.st && root.st.mode === "duos" ? 3.0 : 5.0) ? root.bad : root.ink
                    font.pixelSize: f(14); font.bold: !!modelData.p
                    anchors.verticalCenter: parent.verticalCenter
                }
            }
        }
    }
}
