// Player-wide buffs strip (content only; positioned/scaled by main.qml).
// One chip per buff that is above its base value: Tavern spells, Blood Gems, free refreshes, Undead Attack, ...
import QtQuick
import "i18n.js" as I

Rectangle {
    id: root
    property real k: 1                 // panel scale (from the layout editor)
    function f(n) { return Math.round(n * k) }
    property string lang: "uk"           // "uk" | "en" (from main.qml)
    function tx(s) { return I.tx(lang, s) }
    property var st: null              // /state JSON (st.buffs from the daemon)
    property bool online: false
    property bool forceShow: false     // edit mode: show sample chips so the panel can be placed

    readonly property color surface: "#15181d"
    readonly property color raised: "#272d35"
    readonly property color hairline: "#1affffff"
    readonly property color ink: "#eef1f5"
    readonly property color ink2: "#9aa3ae"

    readonly property var b: st && st.buffs ? st.buffs : null
    function plus(v) { return (v >= 0 ? "+" : "") + v }
    function pair(a, h) { return plus(a) + "/" + plus(h) }
    function any(p) { return !!p && (p[0] !== 0 || p[1] !== 0) }

    // chip list: label, value, glyph, tint (tint = identity next to the label, never the only cue)
    readonly property var chips: {
        const out = []
        const src = b || (forceShow ? { spell: [3, 5], gem: [1, 2], freeRefresh: 2, undeadAtk: 4 } : null)
        if (!src) return out
        if (any(src.spell)) out.push({ g: "✦", t: "#9887ef", v: pair(src.spell[0], src.spell[1]), l: tx("Заклинання") })
        if (any(src.gem)) out.push({ g: "◆", t: "#eb6263", v: (1 + src.gem[0]) + "/" + (1 + src.gem[1]), l: tx("Самоцвіт") })
        if (src.freeRefresh > 0) out.push({ g: "↻", t: "#338ced", v: String(src.freeRefresh), l: tx("Безкошт. реролли") })
        if (src.undeadAtk > 0) out.push({ g: "☠", t: "#00a888", v: plus(src.undeadAtk), l: tx("Атака нежиті") })
        if (any(src.elemental)) out.push({ g: "✺", t: "#e76624", v: pair(src.elemental[0], src.elemental[1]), l: tx("Елементалі") })
        if (any(src.pirate)) out.push({ g: "⚓", t: "#d28e05", v: pair(src.pirate[0], src.pirate[1]), l: tx("Пірати") })
        if (any(src.volumizer)) out.push({ g: "⚙", t: "#9aa3ae", v: pair(src.volumizer[0], src.volumizer[1]), l: tx("Волюмайзер") })
        if (any(src.beetle)) out.push({ g: "❖", t: "#0aac23", v: (2 + src.beetle[0]) + "/" + (2 + src.beetle[1]), l: tx("Жуки") })
        if (src.lobster > 0) out.push({ g: "≋", t: "#e24d8b", v: "×" + src.lobster, l: tx("Омар") })
        if (src.eternalKnights > 0) out.push({ g: "♞", t: "#9aa3ae", v: String(src.eternalKnights), l: tx("Полеглі лицарі") })
        if (src.automatons > 0) out.push({ g: "⚙", t: "#338ced", v: String(src.automatons), l: tx("Автомати") })
        return out
    }

    implicitWidth: Math.max(f(60), flow.childrenRect.width + f(16))
    implicitHeight: flow.implicitHeight + f(16)
    width: implicitWidth; height: implicitHeight
    radius: f(12)
    color: Qt.rgba(surface.r, surface.g, surface.b, 0.95)
    border.color: hairline; border.width: Math.max(1, f(1))
    opacity: (online && chips.length > 0) || forceShow ? 1 : 0
    Behavior on opacity { NumberAnimation { duration: 200 } }

    Flow {
        id: flow
        x: f(8); y: f(8)
        width: f(360) - f(16)
        spacing: f(6)
        Repeater {
            model: root.chips
            Rectangle {
                height: f(34); radius: f(8); color: root.raised
                width: row.implicitWidth + f(14)
                Row {
                    id: row
                    x: f(5); anchors.verticalCenter: parent.verticalCenter
                    spacing: f(7)
                    Item {
                        width: f(24); height: f(24)
                        anchors.verticalCenter: parent.verticalCenter
                        Rectangle { anchors.fill: parent; radius: f(6); color: modelData.t; opacity: 0.22 }
                        Text { anchors.centerIn: parent; text: modelData.g; color: modelData.t; font.pixelSize: f(14) }
                    }
                    Column {
                        anchors.verticalCenter: parent.verticalCenter
                        spacing: 0
                        Text { text: modelData.v; color: root.ink; font.pixelSize: f(13); font.bold: true }
                        Text { text: modelData.l; color: root.ink2; font.pixelSize: f(10) }
                    }
                }
            }
        }
    }
}
