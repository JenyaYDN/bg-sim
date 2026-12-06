// Average place above each hero offered in the hero pick (content only; positioned/scaled by main.qml).
// One badge per hero, spaced like the game's hero portraits (gap from main.qml, follows the screen height).
// Number shown: all players' average when there are enough games, else my own; the second line gives the other one.
import QtQuick
import "i18n.js" as I

Item {
    id: root
    property real k: 1                 // panel scale (from the layout editor): badge size, not the spacing
    function f(n) { return Math.round(n * k) }
    property string lang: "uk"
    function tx(s) { return I.tx(lang, s) }
    property var st: null              // /state JSON (st.heroChoice from the daemon)
    property bool online: false
    property bool forceShow: false     // edit mode: sample badges so the row can be placed
    property real gap: 344             // centre-to-centre distance of the game's hero portraits, px

    readonly property int minAll: 20   // all players' number is used from this many games

    readonly property color surface: "#15181d"
    readonly property color ink: "#eef1f5"
    readonly property color ink2: "#9aa3ae"
    readonly property color good: "#53c556"
    readonly property color bad: "#f07172"

    readonly property var heroes: st && st.heroChoice && st.heroChoice.length ? st.heroChoice
        : forceShow ? [{ name: "A", all: { games: 1520, avg: 3.91 }, own: { games: 6, avg: 3.5 } }, { name: "B", own: { games: 2, avg: 5.5 } },
                       { name: "C", all: { games: 870, avg: 4.62 } }, { name: "D" }] : []

    function fmt(v) { return v.toFixed(2) }
    function count(n) { return n >= 1000 ? (n / 1000).toFixed(1) + "k" : String(n) }
    readonly property bool duos: !!st && st.mode === "duos"   // Duos places are 1–4
    function tint(v) { return v <= (duos ? 2.0 : 4.0) ? good : v >= (duos ? 3.0 : 5.0) ? bad : ink }
    // { big, bigTint, line } for one hero
    function view(h) {
        const all = h.all && h.all.games >= minAll ? h.all : null
        const own = h.own || null
        if (all) return { big: fmt(all.avg), t: tint(all.avg), line: tx("усі") + " · " + count(all.games) + (own ? "   " + tx("мої") + " " + fmt(own.avg) + " (" + own.games + ")" : "") }
        if (own) return { big: fmt(own.avg), t: tint(own.avg), line: tx("мої ігри") + ": " + own.games }
        return { big: "—", t: ink2, line: tx("немає даних") }
    }

    readonly property real badgeW: f(150)
    width: heroes.length ? (heroes.length - 1) * gap + badgeW : 1
    height: f(58)
    opacity: (online && heroes.length > 0) || forceShow ? 1 : 0
    Behavior on opacity { NumberAnimation { duration: 200 } }

    Repeater {
        model: root.heroes
        Rectangle {
            readonly property var v: root.view(modelData)
            x: index * root.gap
            width: root.badgeW; height: root.height
            radius: f(12)
            color: Qt.rgba(root.surface.r, root.surface.g, root.surface.b, 0.9)
            border.color: Qt.rgba(0.91, 0.71, 0.30, 0.45); border.width: Math.max(1, f(1))
            Column {
                anchors.centerIn: parent
                spacing: f(1)
                Row {
                    anchors.horizontalCenter: parent.horizontalCenter
                    spacing: f(6)
                    Text { text: tx("сер. місце"); color: root.ink2; font.pixelSize: f(11); anchors.baseline: num.baseline }
                    Text { id: num; text: v.big; color: v.t; font.pixelSize: f(24); font.bold: true }
                }
                Text { anchors.horizontalCenter: parent.horizontalCenter; text: v.line; color: root.ink2; font.pixelSize: f(11) }
            }
        }
    }
}
