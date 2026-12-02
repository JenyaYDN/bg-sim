// Leaderboard hover: the opponent's board from the last combat against me (content only; placed by main.qml
// next to the hovered hero icon). Data: /hover from the daemon ({ place, heroName, hp, dead, seen: { turn, turnsAgo,
// tier, result, damage, ghost, minions: [{ id, name, atk, hp, kw }] } | null }).
import QtQuick
import "i18n.js" as I

Rectangle {
    id: root
    property real k: 1
    function f(n) { return Math.round(n * k) }
    property string lang: "uk"
    function tx(s) { return I.tx(lang, s) }
    property var hover: null

    readonly property color surface: "#15181d"
    readonly property color ink: "#eef1f5"
    readonly property color ink2: "#9aa3ae"
    readonly property color good: "#53c556"
    readonly property color bad: "#f07172"
    readonly property var seen: hover ? hover.seen : null
    readonly property var minions: seen ? seen.minions : []

    implicitWidth: Math.max(head.implicitWidth, board.implicitWidth) + f(20)
    implicitHeight: col.implicitHeight + f(16)
    width: implicitWidth; height: implicitHeight
    radius: f(10)
    color: Qt.rgba(surface.r, surface.g, surface.b, 0.94)
    border.color: Qt.rgba(0.91, 0.71, 0.30, 0.55); border.width: Math.max(1, f(1))

    function ago(n) {
        if (n <= 0) return tx("цей хід")
        if (lang === "en") return n === 1 ? "1 turn ago" : n + " turns ago"
        const m10 = n % 10, m100 = n % 100
        const w = (m10 === 1 && m100 !== 11) ? "хід" : (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) ? "ходи" : "ходів"
        return n + " " + w + " тому"
    }
    function resultText(s) {
        if (!s || !s.result) return ""
        if (s.result === "won") return tx("ти виграв") + (s.damage ? " · " + s.damage : "")
        if (s.result === "lost") return tx("ти програв") + (s.damage ? " · −" + s.damage : "")
        return tx("нічия")
    }
    function kwColor(c) { return ({ T: "#a8a29e", D: "#facc15", R: "#60a5fa", V: "#4ade80", P: "#4ade80", W: "#c084fc", S: "#94a3b8" })[c] || "#94a3b8" }
    function kwName(c) { return ({ T: tx("Пров."), D: tx("Щит"), R: tx("Перер."), V: tx("Отр."), P: tx("Отр."), W: tx("Вітр."), S: tx("Невид.") })[c] || c }

    Column {
        id: col
        x: f(10); y: f(8)
        spacing: f(6)

        Row {
            id: head
            spacing: f(8)
            Text { text: root.hover ? root.hover.heroName : ""; color: root.ink; font.pixelSize: f(15); font.bold: true }
            Text {
                visible: !!root.seen
                anchors.baseline: parent.children[0].baseline
                text: root.seen ? (tx("таверна ") + root.seen.tier + "  ·  " + tx("хід ") + root.seen.turn + " (" + root.ago(root.seen.turnsAgo) + ")") : ""
                color: root.ink2; font.pixelSize: f(12)
            }
            Text {
                visible: text !== ""
                anchors.baseline: parent.children[0].baseline
                text: root.resultText(root.seen)
                color: root.seen && root.seen.result === "won" ? root.good : root.seen && root.seen.result === "lost" ? root.bad : root.ink2
                font.pixelSize: f(12); font.bold: true
            }
        }

        Text {
            visible: !root.seen
            text: root.hover && root.hover.dead ? tx("Вибув. З ним ще не бився.") : tx("Ще не бився з цим гравцем")
            color: root.ink2; font.pixelSize: f(13)
        }
        Text {
            visible: !!root.seen && root.minions.length === 0
            text: tx("Порожній стіл"); color: root.ink2; font.pixelSize: f(13)
        }

        Row {
            id: board
            visible: root.minions.length > 0
            spacing: f(5)
            Repeater {
                model: root.minions
                delegate: Column {
                    spacing: f(2)
                    width: f(74)
                    Item {
                        width: f(74); height: f(84)
                        Rectangle {  // frame: gold = divine shield, stone = taunt
                            anchors.fill: parent
                            radius: f(8)
                            color: "#0b0d10"
                            border.width: modelData.kw.indexOf("D") >= 0 || modelData.kw.indexOf("T") >= 0 ? f(3) : Math.max(1, f(1))
                            border.color: modelData.kw.indexOf("D") >= 0 ? "#facc15" : modelData.kw.indexOf("T") >= 0 ? "#a8a29e" : "#33ffffff"
                            clip: true
                            Image {
                                id: art
                                // newer cards are missing on the first CDN (403): try the next source, then show the name
                                readonly property var urls: ["https://static.zerotoheroes.com/hearthstone/cardart/256x/" + modelData.id + ".jpg",
                                                             "https://art.hearthstonejson.com/v1/256x/" + modelData.id + ".jpg"]
                                property int attempt: 0
                                anchors.fill: parent; anchors.margins: parent.border.width
                                source: attempt < urls.length ? urls[attempt] : ""
                                onStatusChanged: if (status === Image.Error) attempt++
                                // the 256x256 files hold ~190 px wide art centred on white: take only the middle
                                sourceClipRect: Qt.rect(36, 4, 184, 248)
                                fillMode: Image.PreserveAspectCrop
                                asynchronous: true; cache: true
                                opacity: modelData.kw.indexOf("S") >= 0 ? 0.55 : 1
                            }
                            Text {
                                visible: art.attempt >= art.urls.length
                                anchors.fill: parent; anchors.margins: root.f(5); anchors.bottomMargin: root.f(26)
                                text: modelData.name; color: root.ink; font.pixelSize: root.f(11)
                                wrapMode: Text.Wrap; elide: Text.ElideRight
                                horizontalAlignment: Text.AlignHCenter; verticalAlignment: Text.AlignVCenter
                            }
                        }
                        Row {  // other keywords
                            x: f(3); y: f(3); spacing: f(2)
                            Repeater {
                                model: modelData.kw.replace(/[DT]/g, "").split("").filter(function (c) { return c })
                                delegate: Rectangle {
                                    width: kt.implicitWidth + f(6); height: f(14); radius: f(4)
                                    color: "#d0101316"; border.color: root.kwColor(modelData); border.width: 1
                                    Text { id: kt; anchors.centerIn: parent; text: root.kwName(modelData); color: root.kwColor(modelData); font.pixelSize: f(9); font.bold: true }
                                }
                            }
                        }
                        Rectangle {  // attack
                            x: f(2); y: parent.height - height - f(2)
                            width: f(24); height: f(24); radius: width / 2
                            color: "#b45309"; border.color: "#fde68a"; border.width: 1
                            Text { anchors.centerIn: parent; text: modelData.atk; color: "white"; font.pixelSize: f(13); font.bold: true }
                        }
                        Rectangle {  // health
                            x: parent.width - width - f(2); y: parent.height - height - f(2)
                            width: f(24); height: f(24); radius: width / 2
                            color: "#b91c1c"; border.color: "#fecaca"; border.width: 1
                            Text { anchors.centerIn: parent; text: modelData.hp; color: "white"; font.pixelSize: f(13); font.bold: true }
                        }
                    }
                    Text {
                        width: parent.width
                        text: modelData.name; color: root.ink2; font.pixelSize: f(10)
                        elide: Text.ElideRight; horizontalAlignment: Text.AlignHCenter
                    }
                }
            }
        }
    }
}
