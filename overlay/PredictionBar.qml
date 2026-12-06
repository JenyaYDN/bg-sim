// Compact combat prediction: one capsule row for the dark band above the opponent's portrait (top centre).
// Before / during the combat: win · tie · loss, average damage both ways, lethal odds, a thin win/tie/loss bar.
// After the combat: the actual result and how likely the prediction thought it was. Dots: this game's results.
import QtQuick
import "i18n.js" as I

Rectangle {
    id: root
    property real k: 1
    function f(n) { return Math.round(n * k) }
    property string lang: "uk"
    function tx(s) { return I.tx(lang, s) }
    property var st: null
    property bool online: false
    property bool forceShow: false
    property bool hasFs: false

    readonly property var c: st && st.combat ? st.combat : null
    readonly property var s: c && c.sim ? c.sim : null
    readonly property bool active: online && st && st.inGame && c !== null
    readonly property var act: c && c.actual ? c.actual : null
    readonly property var recent: st && st.recent ? st.recent : []

    readonly property color surface: "#15181d"
    readonly property color raised: "#272d35"
    readonly property color hairline: "#1affffff"
    readonly property color ink: "#eef1f5"
    readonly property color ink2: "#9aa3ae"
    readonly property color ink3: "#808994"
    readonly property color cWin: "#0aac23"
    readonly property color cTie: "#8a919c"
    readonly property color cLoss: "#dc3c3d"
    readonly property color tWin: "#53c556"
    readonly property color tLoss: "#f07172"
    readonly property color tGold: "#e8b64c"

    function pct(x) { return x === undefined || x === null ? "–" : (x >= 99.95 || x === 0 ? x.toFixed(0) : x.toFixed(1)) + "%" }
    readonly property string lead: !s ? "" : (s.won >= s.tied && s.won >= s.lost ? "won" : s.lost >= s.tied ? "lost" : "tied")
    readonly property var outcomes: [
        { key: "won", g: "✓", col: cWin, txt: tWin },
        { key: "tied", g: "=", col: cTie, txt: ink2 },
        { key: "lost", g: "✕", col: cLoss, txt: tLoss }
    ]

    implicitWidth: row.implicitWidth + f(28)
    implicitHeight: f(54)
    width: implicitWidth; height: implicitHeight
    radius: height / 2
    color: Qt.rgba(surface.r, surface.g, surface.b, 0.93)
    border.color: Qt.rgba(0.91, 0.71, 0.30, 0.45); border.width: Math.max(1, f(1))
    opacity: active || forceShow ? 1 : 0
    Behavior on opacity { NumberAnimation { duration: 200 } }

    Row {
        id: row
        anchors.centerIn: parent
        anchors.verticalCenterOffset: -f(3)
        spacing: f(12)

        // ---- before the result: win / tie / loss ----
        Row {
            visible: !root.act && !!root.s
            spacing: f(12)
            anchors.verticalCenter: parent.verticalCenter
            Repeater {
                model: root.outcomes
                Row {
                    spacing: f(5)
                    readonly property bool isLead: modelData.key === root.lead
                    anchors.verticalCenter: parent.verticalCenter
                    Rectangle { width: f(8); height: f(8); radius: f(4); color: modelData.col; anchors.verticalCenter: parent.verticalCenter }
                    Text {
                        anchors.verticalCenter: parent.verticalCenter
                        text: root.s ? root.pct(root.s[modelData.key]) : "–"
                        color: !root.s || parent.isLead ? root.ink : root.ink2
                        font.pixelSize: parent.isLead ? f(20) : f(15); font.bold: true
                    }
                }
            }
        }

        // ---- after the combat: the actual result ----
        Row {
            visible: !!root.act
            spacing: f(8)
            anchors.verticalCenter: parent.verticalCenter
            readonly property color tone: !root.act ? root.ink2 : root.act.result === "won" ? root.tWin : root.act.result === "lost" ? root.tLoss : root.ink2
            Text {
                anchors.verticalCenter: parent.verticalCenter
                text: root.act ? ({ won: "✓", lost: "✕", tie: "=" })[root.act.result] : ""
                color: parent.tone; font.pixelSize: f(20); font.bold: true
            }
            Text {
                anchors.verticalCenter: parent.verticalCenter
                text: root.act ? ({ won: tx("Перемога"), lost: tx("Поразка"), tie: tx("Нічия") })[root.act.result] + (root.act.damage ? "  " + (root.act.result === "won" ? "+" : "−") + root.act.damage : "") : ""
                color: root.ink; font.pixelSize: f(17); font.bold: true
            }
            // how likely the prediction thought this result was: one line, "шанс був 34%"
            Row {
                visible: !!root.s
                anchors.verticalCenter: parent.verticalCenter
                spacing: f(4)
                Text { anchors.baseline: pc.baseline; text: tx("шанс був"); color: root.ink3; font.pixelSize: f(11) }
                Text {
                    id: pc
                    text: root.s && root.act ? root.pct(root.s[({ won: "won", lost: "lost", tie: "tied" })[root.act.result]]) : ""
                    color: root.ink2; font.pixelSize: f(13); font.bold: true
                }
            }
        }

        // ---- waiting / unsupported ----
        Text {
            visible: !root.s && !root.act
            anchors.verticalCenter: parent.verticalCenter
            text: root.c && root.c.engine === "none" ? tx("не підтримується") : tx("рахую…")
            color: root.ink3; font.pixelSize: f(12)
        }

        Rectangle { visible: !!root.s; width: 1; height: f(26); color: root.hairline; anchors.verticalCenter: parent.verticalCenter }

        // ---- average damage: to you / to the enemy ----
        Column {
            visible: !!root.s
            anchors.verticalCenter: parent.verticalCenter
            spacing: -f(1)
            Row {
                spacing: f(8)
                // a direction with no damage at all is left out ("↑ –" was only noise)
                Text { visible: !!root.s && !!root.s.damageLost; text: "↓ " + (visible ? root.s.damageLost.avg.toFixed(1) : ""); color: root.tLoss; font.pixelSize: f(13); font.bold: true }
                Text { visible: !!root.s && !!root.s.damageWon; text: "↑ " + (visible ? root.s.damageWon.avg.toFixed(1) : ""); color: root.tWin; font.pixelSize: f(13); font.bold: true }
            }
            Text { text: tx("шкода тобі / супернику"); color: root.ink3; font.pixelSize: f(9) }
        }

        // ---- lethal odds (only before the result) ----
        Row {
            visible: !root.act && !!root.s && (root.s.lostLethal > 0 || root.s.wonLethal > 0)
            spacing: f(6)
            anchors.verticalCenter: parent.verticalCenter
            Rectangle {
                visible: !!root.s && root.s.lostLethal > 0
                height: f(24); width: ll.implicitWidth + f(14); radius: f(6)
                color: Qt.rgba(root.tLoss.r, root.tLoss.g, root.tLoss.b, 0.16)
                Text { id: ll; anchors.centerIn: parent; text: "☠ " + root.pct(root.s ? root.s.lostLethal : 0); color: root.tLoss; font.pixelSize: f(12); font.bold: true }
            }
            Rectangle {
                visible: !!root.s && root.s.wonLethal > 0
                height: f(24); width: wl.implicitWidth + f(14); radius: f(6)
                color: Qt.rgba(root.tGold.r, root.tGold.g, root.tGold.b, 0.16)
                Text { id: wl; anchors.centerIn: parent; text: "⚔ " + root.pct(root.s ? root.s.wonLethal : 0); color: root.tGold; font.pixelSize: f(12); font.bold: true }
            }
        }

        // ---- Duos: exact boards, or the turn of the oldest board taken from an earlier combat ----
        Rectangle {
            readonly property var d: root.c && root.c.meta ? root.c.meta.duo || null : null
            readonly property bool exact: !!d && d.mate.exact && d.oppMate.exact
            readonly property var turns: !d ? [] : [d.mate, d.oppMate].filter((x) => !x.exact).map((x) => x.turn || 0)
            visible: !!d && !root.act
            anchors.verticalCenter: parent.verticalCenter
            height: f(24); width: dt.implicitWidth + f(14); radius: f(6)
            color: exact ? Qt.rgba(1, 1, 1, 0.06) : Qt.rgba(root.tGold.r, root.tGold.g, root.tGold.b, 0.16)
            Text {
                id: dt; anchors.centerIn: parent; font.pixelSize: f(12); font.bold: true
                color: parent.exact ? root.ink2 : root.tGold
                text: !parent.d ? "" : parent.exact ? "⇄ 4/4"
                    : "⇄ ≈ " + (parent.turns.indexOf(0) >= 0 ? "?" : tx("хід ") + Math.min.apply(null, parent.turns))
            }
        }

        // ---- this game's results (last 8) ----
        Row {
            visible: root.recent.length > 0
            spacing: f(4)
            anchors.verticalCenter: parent.verticalCenter
            Rectangle { width: 1; height: f(26); color: root.hairline; anchors.verticalCenter: parent.verticalCenter }
            Item { width: f(4); height: 1 }
            Repeater {
                model: root.recent.slice(-8)
                Rectangle {
                    anchors.verticalCenter: parent.verticalCenter
                    width: f(9); height: f(9); radius: f(4.5)
                    color: modelData.result === "won" ? root.cWin : modelData.result === "lost" ? root.cLoss : root.cTie
                }
            }
        }
    }

    // thin win / tie / loss bar along the bottom edge (2px gaps, rounded ends)
    Item {
        id: seg
        visible: !!root.s
        x: f(22); width: parent.width - f(44); height: f(3)
        anchors.bottom: parent.bottom; anchors.bottomMargin: f(5)
        readonly property var parts: !root.s ? [] : root.outcomes.map((o) => ({ v: root.s[o.key] || 0, col: o.col })).filter((p) => p.v > 0)
        readonly property real gap: f(2)
        Row {
            spacing: seg.gap
            Repeater {
                model: seg.parts
                Rectangle {
                    height: seg.height; radius: height / 2
                    width: Math.max(seg.height, (seg.width - seg.gap * (seg.parts.length - 1)) * modelData.v / 100)
                    color: modelData.col
                }
            }
        }
    }
}
