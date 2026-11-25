// Combat prediction panel (content only; positioned/scaled by main.qml).
import QtQuick

Rectangle {
    id: root
    property real k: 1                 // panel scale (from the layout editor)
    function f(n) { return Math.round(n * k) }
    property var st: null          // /state JSON
    property bool online: false
    property bool forceShow: false // edit mode: always visible
    readonly property var c: st && st.combat ? st.combat : null
    readonly property var s: c && c.sim ? c.sim : null
    readonly property bool active: online && st && st.inGame && c !== null
    readonly property var sn: c && c.sims ? c.sims.native : null

    implicitWidth: f(340)
    implicitHeight: col.implicitHeight + f(20)
    width: implicitWidth; height: implicitHeight
    radius: f(10)
    color: "#f20f1318"
    border.color: "#40ffffff"; border.width: f(1)
    opacity: active || forceShow ? 1 : 0
    Behavior on opacity { NumberAnimation { duration: 200 } }

    function pct(x) { return x === undefined || x === null ? "–" : (x >= 99.95 || x === 0 ? x.toFixed(0) : x.toFixed(1)) + "%" }
    function dmg(d) { return d ? d.avg.toFixed(1) + "  (" + d.p10 + "–" + d.p90 + ")" : "–" }
    function kfmt(n) { return n >= 1e6 ? (n / 1e6).toFixed(2) + "M" : n >= 1e3 ? (n / 1e3).toFixed(1) + "k" : String(n) }

    Column {
        id: col
        x: f(12); y: f(10)
        width: parent.width - f(24)
        spacing: 6

        Row {
            width: parent.width
            Text { text: c ? ("Бій #" + c.meta.index + " · хід " + c.meta.turn) : "Прогноз бою"; color: "#b0bac5"; font.pixelSize: f(12) }
            Item { width: parent.width - 220; height: 1 }
            Text {
                text: s ? ("C++" + (s.final ? "" : " …")) : (c ? (c.engine === "none" ? "не підтримується" : "симуляція…") : "")
                color: "#7d8893"; font.pixelSize: f(12)
            }
        }

        Row {
            width: parent.width
            Repeater {
                model: [
                    { label: "ПЕРЕМОГА", v: s ? s.won : null, col: "#4ade80" },
                    { label: "НІЧИЯ", v: s ? s.tied : null, col: "#cbd5e1" },
                    { label: "ПОРАЗКА", v: s ? s.lost : null, col: "#f87171" }
                ]
                Column {
                    width: col.width / 3
                    Text { anchors.horizontalCenter: parent.horizontalCenter; text: root.pct(modelData.v); color: modelData.col; font.pixelSize: f(26); font.bold: true }
                    Text { anchors.horizontalCenter: parent.horizontalCenter; text: modelData.label; color: "#8b96a1"; font.pixelSize: f(12); font.letterSpacing: 1 }
                }
            }
        }

        Rectangle {
            width: parent.width; height: 6; radius: 3; color: "#33414d"; clip: true
            Row {
                anchors.fill: parent
                Rectangle { height: parent.height; width: s ? parent.width * s.won / 100 : 0; color: "#4ade80" }
                Rectangle { height: parent.height; width: s ? parent.width * s.tied / 100 : 0; color: "#cbd5e1" }
                Rectangle { height: parent.height; width: s ? parent.width * s.lost / 100 : 0; color: "#f87171" }
            }
        }

        // both engines side by side (the big numbers above come from the main one)
        Column {
            width: parent.width; spacing: 1
            Repeater {
                model: 1
                Row {
                    spacing: 6
                    readonly property var r: root.sn
                    readonly property bool main: c && ((index === 0) === (c.engine === "native"))
                    Text { width: f(66); text: "C++"; color: main ? "#e2e8f0" : "#8b96a1"; font.pixelSize: f(12); font.bold: main }
                    Text {
                        visible: !!parent.r
                        text: parent.r ? ("<font color='#86efac'>" + root.pct(parent.r.won) + "</font>  <font color='#cbd5e1'>" + root.pct(parent.r.tied) + "</font>  <font color='#fca5a5'>" + root.pct(parent.r.lost) + "</font>") : ""
                        textFormat: Text.RichText; font.pixelSize: f(12)
                    }
                    Text {
                        visible: !!parent.r
                        text: parent.r ? root.kfmt(parent.r.sims) + " сим" : ""
                        color: "#7d8893"; font.pixelSize: f(12)
                    }
                    Text {
                        visible: !parent.r
                        width: col.width - 72; elide: Text.ElideRight
                        text: index === 0
                            ? (c && c.engine !== "native" ? "немає карт: " + (c.nativeBlockers || []).join(", ") + (c.nativeBlockedCount > 3 ? " +" + (c.nativeBlockedCount - 3) : "") : "…")
                            : (c && c.engine === "native" ? "рахує…" : "…")
                        color: "#7d8893"; font.pixelSize: f(12)
                    }
                }
            }
        }

        Grid {
            columns: 2; columnSpacing: 10; rowSpacing: 2
            Text { text: "Шкода тобі:"; color: "#8b96a1"; font.pixelSize: f(12) }
            Text { text: s ? root.dmg(s.damageLost) : "–"; color: "#fca5a5"; font.pixelSize: f(12) }
            Text { text: "Шкода суперу:"; color: "#8b96a1"; font.pixelSize: f(12) }
            Text { text: s ? root.dmg(s.damageWon) : "–"; color: "#86efac"; font.pixelSize: f(12) }
            Text { text: "Летал:"; color: "#8b96a1"; font.pixelSize: f(12); visible: !!s && (s.wonLethal > 0 || s.lostLethal > 0) }
            Text {
                visible: !!s && (s.wonLethal > 0 || s.lostLethal > 0)
                text: s ? ("ти вбиваєш " + root.pct(s.wonLethal) + " · тебе " + root.pct(s.lostLethal)) : ""
                color: s && s.lostLethal > 0 ? "#ef4444" : "#facc15"; font.pixelSize: f(12); font.bold: true
            }
        }

        Text {
            visible: !!c && !!c.actual
            text: c && c.actual ? ("Факт: " + ({ won: "перемога", lost: "поразка", tie: "нічия" })[c.actual.result] + (c.actual.damage ? " " + c.actual.damage : "")) : ""
            color: "#93c5fd"; font.pixelSize: f(12)
        }
        Text {
            visible: !!s && !!s.errors && s.errors.length > 0
            text: "⚠ помилка симулятора"
            color: "#fbbf24"; font.pixelSize: f(12)
        }
    }
}
