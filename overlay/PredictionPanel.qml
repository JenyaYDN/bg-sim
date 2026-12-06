// Combat prediction panel (content only; positioned/scaled by main.qml).
// Layout: header · three outcome tiles · thin segmented bar · damage interval plots · status chips.
import QtQuick
import "i18n.js" as I

Rectangle {
    id: root
    property real k: 1                 // panel scale (from the layout editor)
    function f(n) { return Math.round(n * k) }
    property string lang: "uk"           // "uk" | "en" (from main.qml)
    function tx(s) { return I.tx(lang, s) }
    property var st: null          // /state JSON
    property bool online: false
    property bool forceShow: false // edit mode: always visible
    readonly property var c: st && st.combat ? st.combat : null
    readonly property var s: c && c.sim ? c.sim : null
    readonly property bool active: online && st && st.inGame && c !== null
    readonly property var sn: c && c.sims ? c.sims.native : null

    // palette (dark overlay; validated: outcome colours CVD ΔE ≥ 12, contrast ≥ 3:1 on the surface)
    readonly property color surface: "#15181d"
    readonly property color raised: "#272d35"
    readonly property color hairline: "#1affffff"
    readonly property color ink: "#eef1f5"
    readonly property color ink2: "#9aa3ae"
    readonly property color ink3: "#808994"
    readonly property color cWin: "#0aac23"
    readonly property color cTie: "#8a919c"
    readonly property color cLoss: "#dc3c3d"
    readonly property color tWin: "#53c556"     // text on dark for "good"
    readonly property color tLoss: "#f07172"    // text on dark for "bad"
    readonly property color tGold: "#e8b64c"

    implicitWidth: f(340)
    implicitHeight: col.implicitHeight + f(28)
    width: implicitWidth; height: implicitHeight
    radius: f(14)
    color: Qt.rgba(surface.r, surface.g, surface.b, 0.95)
    border.color: hairline; border.width: Math.max(1, f(1))
    opacity: active || forceShow ? 1 : 0
    Behavior on opacity { NumberAnimation { duration: 200 } }

    function pct(x) { return x === undefined || x === null ? "–" : (x >= 99.95 || x === 0 ? x.toFixed(0) : x.toFixed(1)) + "%" }
    function kfmt(n) { return n >= 1e6 ? (n / 1e6).toFixed(1) + "M" : n >= 1e3 ? (n / 1e3).toFixed(0) + "k" : String(n) }
    readonly property var outcomes: [
        { key: "won", label: tx("Перемога"), col: cWin },
        { key: "tied", label: tx("Нічия"), col: cTie },
        { key: "lost", label: tx("Поразка"), col: cLoss }
    ]
    // after the combat (the client finished animating it): the panel turns into "Last combat"
    readonly property var act: c && c.actual ? c.actual : null
    readonly property bool after: !!act
    readonly property var recent: st && st.recent ? st.recent : []
    readonly property string actKey: act ? ({ won: "won", lost: "lost", tie: "tied" })[act.result] : ""
    readonly property color actTone: !act ? ink2 : act.result === "won" ? tWin : act.result === "lost" ? tLoss : ink2
    readonly property color actFill: !act ? cTie : act.result === "won" ? cWin : act.result === "lost" ? cLoss : cTie
    readonly property string lead: !s ? "" : (s.won >= s.tied && s.won >= s.lost ? "won" : s.lost >= s.tied ? "lost" : "tied")
    // common scale for both damage plots
    readonly property real dmgMax: {
        if (!s) return 1
        let m = 1
        for (const d of [s.damageWon, s.damageLost]) if (d) m = Math.max(m, d.p90, d.avg)
        if (act) m = Math.max(m, act.damage | 0)
        return m
    }

    Column {
        id: col
        x: f(16); y: f(14)
        width: parent.width - f(32)
        spacing: f(12)

        // ---- header ----
        Item {
            width: parent.width; height: Math.max(title.height, pill.height)
            Text {
                id: title
                anchors.verticalCenter: parent.verticalCenter
                text: !c ? tx("Прогноз бою") : root.after ? (tx("Останній бій") + tx("  ·  хід ") + c.meta.turn)
                                               : (tx("Бій ") + c.meta.index + tx("  ·  хід ") + c.meta.turn)
                color: ink2; font.pixelSize: f(12); font.weight: Font.DemiBold; font.letterSpacing: f(0.5)
            }
            Rectangle {
                id: pill
                anchors.right: parent.right; anchors.verticalCenter: parent.verticalCenter
                height: pillText.implicitHeight + f(6); width: pillText.implicitWidth + f(16); radius: height / 2
                color: raised; visible: pillText.text !== ""
                Text {
                    id: pillText
                    anchors.centerIn: parent
                    text: s ? (s.final ? kfmt(s.sims) + tx(" симуляцій") : tx("рахую…"))
                            : (c ? (c.engine === "none" ? tx("не підтримується") : tx("рахую…")) : "")
                    color: ink3; font.pixelSize: f(11)
                }
            }
        }

        // ---- after the combat: the actual result, and how likely the prediction thought it was ----
        Rectangle {
            visible: root.after
            width: parent.width; height: f(54); radius: f(10)
            color: Qt.rgba(root.actFill.r, root.actFill.g, root.actFill.b, 0.16)
            border.color: Qt.rgba(root.actFill.r, root.actFill.g, root.actFill.b, 0.45); border.width: Math.max(1, f(1))
            Row {
                x: f(12); anchors.verticalCenter: parent.verticalCenter; spacing: f(10)
                Text {
                    anchors.verticalCenter: parent.verticalCenter
                    text: root.act ? ({ won: "✓", lost: "✕", tie: "=" })[root.act.result] : ""
                    color: root.actTone; font.pixelSize: f(24); font.bold: true
                }
                Column {
                    anchors.verticalCenter: parent.verticalCenter
                    Text {
                        text: root.act ? ({ won: tx("Перемога"), lost: tx("Поразка"), tie: tx("Нічия") })[root.act.result] : ""
                        color: ink; font.pixelSize: f(18); font.bold: true
                    }
                    Text {
                        text: !root.act ? "" : root.act.result === "won" ? tx("Шкода супернику") + ": " + root.act.damage
                            : root.act.result === "lost" ? tx("Шкода тобі") + ": " + root.act.damage : tx("без шкоди")
                        color: ink2; font.pixelSize: f(11)
                    }
                }
            }
            Column {
                visible: !!s
                anchors.right: parent.right; anchors.rightMargin: f(12); anchors.verticalCenter: parent.verticalCenter
                Text { anchors.right: parent.right; text: tx("шанс був"); color: ink3; font.pixelSize: f(11) }
                Text { anchors.right: parent.right; text: root.pct(s && root.actKey ? s[root.actKey] : null); color: ink; font.pixelSize: f(16); font.bold: true }
            }
        }

        Text { visible: root.after && !!s; text: tx("Прогноз"); color: ink3; font.pixelSize: f(11); bottomPadding: -f(8) }

        // ---- outcome tiles ----
        Row {
            width: parent.width
            Repeater {
                model: root.outcomes
                Column {
                    width: col.width / 3
                    spacing: f(2)
                    readonly property bool isLead: modelData.key === root.lead
                    Row {
                        spacing: f(6)
                        Rectangle { width: f(8); height: f(8); radius: f(4); color: modelData.col; anchors.verticalCenter: parent.verticalCenter }
                        Text { text: modelData.label; color: ink2; font.pixelSize: f(12) }
                    }
                    Text {
                        text: root.pct(s ? s[modelData.key] : null)
                        color: !s || parent.isLead ? ink : ink2
                        font.pixelSize: root.after ? f(parent.isLead ? 20 : 17) : f(parent.isLead ? 30 : 24); font.bold: true
                        height: root.after ? f(26) : f(36); verticalAlignment: Text.AlignBottom
                    }
                }
            }
        }

        // ---- thin segmented bar: one whole split into win / tie / loss (2px surface gaps, rounded ends) ----
        Item {
            id: seg
            width: parent.width; height: f(8)
            readonly property var parts: !s ? [] : root.outcomes.map((o) => ({ v: s[o.key] || 0, col: o.col })).filter((p) => p.v > 0)
            readonly property real gap: f(2)
            Rectangle { anchors.fill: parent; radius: height / 2; color: raised; visible: seg.parts.length === 0 }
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

        // ---- damage: interval plot (p10–p90 range, dot = average) on one shared scale ----
        Column {
            width: parent.width; spacing: f(8)
            visible: !!s
            Repeater {
                model: [
                    { label: tx("Шкода тобі"), d: s ? s.damageLost : null, col: root.cLoss, a: !root.act ? null : root.act.result === "lost" ? (root.act.damage | 0) : 0 },
                    { label: tx("Шкода супернику"), d: s ? s.damageWon : null, col: root.cWin, a: !root.act ? null : root.act.result === "won" ? (root.act.damage | 0) : 0 }
                ]
                Item {
                    width: col.width; height: f(18)
                    Text { id: dl; width: f(112); anchors.verticalCenter: parent.verticalCenter; text: modelData.label; color: ink2; font.pixelSize: f(12) }
                    Item {
                        id: track
                        anchors.left: dl.right; anchors.leftMargin: f(6); anchors.right: dv.left; anchors.rightMargin: f(10)
                        anchors.verticalCenter: parent.verticalCenter; height: f(8)
                        readonly property real sx: width / root.dmgMax
                        Rectangle { anchors.verticalCenter: parent.verticalCenter; width: parent.width; height: f(4); radius: f(2); color: raised }
                        Rectangle {   // p10–p90
                            visible: !!modelData.d
                            anchors.verticalCenter: parent.verticalCenter
                            x: modelData.d ? modelData.d.p10 * track.sx : 0
                            width: modelData.d ? Math.max(f(4), (modelData.d.p90 - modelData.d.p10) * track.sx) : 0
                            height: f(4); radius: f(2); color: modelData.col; opacity: 0.45
                        }
                        Rectangle {   // average, with a surface ring
                            visible: !!modelData.d
                            anchors.verticalCenter: parent.verticalCenter
                            width: f(12); height: f(12); radius: f(6); color: modelData.col
                            border.color: root.surface; border.width: f(2)
                            x: modelData.d ? Math.min(track.width - width, Math.max(0, modelData.d.avg * track.sx - width / 2)) : 0
                        }
                        Rectangle {   // after the combat: the actual damage
                            visible: modelData.a !== null && modelData.a !== undefined
                            anchors.verticalCenter: parent.verticalCenter
                            width: f(3); height: f(16); radius: f(1); color: root.ink
                            x: Math.min(track.width - width, Math.max(0, (modelData.a || 0) * track.sx - width / 2))
                        }
                    }
                    Text {
                        id: dv
                        anchors.right: parent.right; anchors.verticalCenter: parent.verticalCenter
                        width: f(70); horizontalAlignment: Text.AlignRight; textFormat: Text.StyledText
                        text: modelData.a !== null && modelData.a !== undefined
                            ? "<b>" + modelData.a + "</b>" + (modelData.d ? "  <font color='" + ink3 + "'>~" + modelData.d.avg.toFixed(1) + "</font>" : "")
                            : !modelData.d ? "<font color='" + ink3 + "'>—</font>"
                            : modelData.d.avg.toFixed(1) + (modelData.d.p10 !== modelData.d.p90 ? "  <font color='" + ink3 + "'>" + modelData.d.p10 + "–" + modelData.d.p90 + "</font>" : "")
                        color: ink; font.pixelSize: f(12); font.features: { "tnum": 1 }
                    }
                }
            }
        }

        // ---- engines side by side (dev only) ----

        // ---- status chips ----
        Flow {
            width: parent.width; spacing: f(6)
            visible: implicitHeight > 0
            Chip {   // lethal for you: the most important warning
                visible: !root.after && !!s && s.lostLethal > 0
                icon: "☠"; text: tx("Летал тобі ") + root.pct(s ? s.lostLethal : 0)
                tone: root.tLoss
            }
            Chip {
                visible: !root.after && !!s && s.wonLethal > 0
                icon: "⚔"; text: tx("Летал супернику ") + root.pct(s ? s.wonLethal : 0)
                tone: root.tGold
            }
            Chip {
                visible: !!c && !s && c.engine !== "native" && (c.nativeBlockers || []).length > 0
                icon: "⚠"; tone: root.tGold
                text: c ? tx("Не враховано: ") + (c.nativeBlockers || []).join(", ") + (c.nativeBlockedCount > 3 ? " +" + (c.nativeBlockedCount - 3) : "") : ""
            }
            Chip {
                visible: false   // the result banner shows it now
                icon: c && c.actual ? ({ won: "✓", lost: "✕", tie: "=" })[c.actual.result] : ""
                tone: c && c.actual ? ({ won: root.tWin, lost: root.tLoss, tie: root.ink2 })[c.actual.result] : root.ink2
                text: c && c.actual ? (tx("Факт: ") + ({ won: tx("перемога"), lost: tx("поразка"), tie: tx("нічия") })[c.actual.result] + (c.actual.damage ? " · " + c.actual.damage : "")) : ""
            }
            Chip {   // Duos: which of the four boards are exact; the others are the last ones seen
                visible: !!c && !!c.meta && !!c.meta.duo
                icon: "⇄"
                tone: root.duoExact ? root.ink2 : root.tGold
                text: root.duoText
            }
            Chip {
                visible: !!s && !!s.errors && s.errors.length > 0
                icon: "⚠"; text: tx("Помилка симулятора"); tone: root.tGold
            }
        }

        // ---- this game's combats: result + damage for each (oldest first) ----
        Column {
            width: parent.width; spacing: f(6)
            visible: root.recent.length > 0
            Rectangle { width: parent.width; height: 1; color: hairline }
            Text { text: tx("Ця гра"); color: ink3; font.pixelSize: f(11) }
            Flow {
                width: parent.width; spacing: f(4)
                Repeater {
                    model: root.recent
                    Rectangle {
                        readonly property color tone: modelData.result === "won" ? root.cWin : modelData.result === "lost" ? root.cLoss : root.cTie
                        height: f(22); width: rt.implicitWidth + f(12); radius: f(6)
                        color: Qt.rgba(tone.r, tone.g, tone.b, 0.2)
                        Text {
                            id: rt; anchors.centerIn: parent; font.pixelSize: f(11); font.bold: true
                            color: modelData.result === "won" ? root.tWin : modelData.result === "lost" ? root.tLoss : root.ink2
                            text: (modelData.result === "won" ? "✓" : modelData.result === "lost" ? "✕" : "=") + (modelData.damage ? " " + modelData.damage : "")
                        }
                    }
                }
            }
        }
    }

    // small rounded label with an icon; the tone tints the background, icon and text
    readonly property var duo: c && c.meta ? c.meta.duo || null : null
    readonly property bool duoExact: !!duo && duo.mate.exact && duo.oppMate.exact
    function duoPart(d, who) {
        if (d.exact) return ""
        if (!d.turn) return who + tx(": невідомо")
        return who + tx(": хід ") + d.turn
    }
    readonly property string duoText: !duo ? "" : duoExact ? tx("Дуо · усі 4 дошки")
        : tx("Дуо · приблизно — ") + [duoPart(duo.mate, tx("напарник")), duoPart(duo.oppMate, tx("2-й суперник"))].filter(function (x) { return x }).join(", ")

    component Chip: Rectangle {
        property string icon: ""
        property alias text: chipText.text
        property color tone: root.ink2
        height: chipRow.implicitHeight + root.f(8)
        width: Math.min(col.width, chipRow.implicitWidth + root.f(16))
        radius: root.f(6)
        color: Qt.rgba(tone.r, tone.g, tone.b, 0.14)
        Row {
            id: chipRow
            anchors.verticalCenter: parent.verticalCenter; x: root.f(8)
            spacing: root.f(6)
            Text { text: parent.parent.icon; color: parent.parent.tone; font.pixelSize: root.f(12); visible: text !== "" }
            Text {
                id: chipText
                color: parent.parent.tone; font.pixelSize: root.f(12); font.weight: Font.DemiBold
                width: Math.min(implicitWidth, col.width - root.f(40)); elide: Text.ElideRight
            }
        }
    }
}
