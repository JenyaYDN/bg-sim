// Rating & game history panel (content only; positioned/scaled by main.qml).
// Shows ONE block at a time — "Сесія" (since the program started) or "Останні 10" — chosen in the control window,
// or alternating every 10 s ("auto").
import QtQuick
import "i18n.js" as I

Rectangle {
    id: root
    property real k: 1                 // panel scale (from the layout editor)
    function f(n) { return Math.round(n * k) }
    property string lang: "uk"           // "uk" | "en" (from main.qml)
    function tx(s) { return I.tx(lang, s) }
    property var st: null          // /stats JSON
    property bool online: false
    property bool forceShow: false
    property string view: "auto"   // session | last10 | auto
    property bool autoSession: true
    signal toggleRequested(bool showingSession)

    // palette shared with PredictionPanel (dark overlay)
    readonly property color surface: "#15181d"
    readonly property color raised: "#272d35"
    readonly property color hairline: "#1affffff"
    readonly property color ink: "#eef1f5"
    readonly property color ink2: "#9aa3ae"
    readonly property color ink3: "#808994"
    readonly property color tWin: "#53c556"
    readonly property color tLoss: "#f07172"
    readonly property color tGold: "#e8b64c"

    MouseArea {
        anchors.fill: parent
        cursorShape: Qt.PointingHandCursor
        hoverEnabled: true
        onClicked: root.toggleRequested(root.showSession)
    }

    readonly property bool duos: !!st && st.mode === "duos"   // statistics of the current mode only (Duos places 1–4)
    readonly property bool showSession: view === "session" || (view === "auto" && autoSession)
    readonly property var block: st ? (showSession ? st.session : st.last10) : null
    readonly property var games: st ? (showSession ? (st.sessionRecent || []) : (st.recent || [])) : []
    readonly property int cur: st && st.rating ? st.rating : 0

    implicitWidth: f(310)
    implicitHeight: col.implicitHeight + f(28)
    width: implicitWidth; height: implicitHeight
    radius: f(14)
    color: Qt.rgba(surface.r, surface.g, surface.b, 0.95)
    border.color: hairline; border.width: Math.max(1, f(1))
    // hidden while a combat is shown, so it does not compete with the prediction panel
    opacity: forceShow || (online && st && !st.inCombat) ? 1 : 0
    Behavior on opacity { NumberAnimation { duration: 200 } }

    Timer { interval: 10000; running: root.view === "auto"; repeat: true; onTriggered: root.autoSession = !root.autoSession }

    // place badge: 1st gold, top 4 green, bottom 4 red (number inside, so colour is never the only cue)
    function placeFill(p) { return p === 1 ? "#e8b64c" : p <= 4 ? "#0aac23" : "#dc3c3d" }
    function placeInk(p) { return p === 1 ? "#0b0b0b" : "#ffffff" }
    function signed(n) { return (n > 0 ? "+" : n < 0 ? "−" : "") + Math.abs(n) }
    function shortTime(iso) { return Qt.formatDateTime(new Date(iso), "dd.MM hh:mm") }
    function num(v, digits) { return v === null || v === undefined ? "—" : (digits ? v.toFixed(digits) : String(v)) }
    function errText(e) {
        return ({ "not-running": tx("гра не запущена"), "no-access": tx("немає дозволу: потрібен setcap (див. README)"),
                  "strings-not-found": tx("дані ще не завантажені грою"), "class-not-found": tx("не знайдено (оновлення гри?)"),
                  "object-not-found": tx("відкрий вкладку БГ у грі"),
                  "not-in-lobby": tx("відкрий лобі Battlegrounds"), "no-window": tx("оновиться в лобі BG"),
                  "minimized": tx("гру згорнуто"), "reading": tx("читаю…"), "not-readable": tx("не розпізнано") })[e] || e
    }

    Column {
        id: col
        x: f(16); y: f(14); width: parent.width - f(32); spacing: f(12)

        // header: which block + current rating (the one hero figure of this panel)
        Item {
            width: parent.width; height: Math.max(head.height, hero.height)
            Column {
                id: head
                anchors.verticalCenter: parent.verticalCenter
                width: parent.width - hero.width - f(8)
                spacing: f(2)
                Text {
                    text: (root.showSession ? tx("Сесія") : tx("Останні 10 ігор")) + (root.duos ? " · " + tx("Дуо") : "")
                    color: ink; font.pixelSize: f(15); font.bold: true
                }
                Text {
                    width: parent.width; elide: Text.ElideRight
                    text: root.showSession
                        ? (st && st.session ? tx("з ") + root.shortTime(st.session.startedAt) + (st.session.startRating ? tx("  ·  старт ") + st.session.startRating : "") : "")
                        : tx("рейтинг і місця")
                    color: ink3; font.pixelSize: f(11)
                }
            }
            Row {
                id: hero
                anchors.right: parent.right; anchors.verticalCenter: parent.verticalCenter
                spacing: f(8)
                // the block's rating change: the one figure with direction colour
                Rectangle {
                    readonly property var d: root.block ? root.block.ratingDelta : null
                    visible: d !== null && d !== undefined
                    anchors.verticalCenter: parent.verticalCenter
                    height: f(24); width: dl.implicitWidth + f(14); radius: f(12)
                    color: !d ? Qt.rgba(1, 1, 1, 0.06) : d > 0 ? Qt.rgba(root.tWin.r, root.tWin.g, root.tWin.b, 0.16) : Qt.rgba(root.tLoss.r, root.tLoss.g, root.tLoss.b, 0.16)
                    Text {
                        id: dl; anchors.centerIn: parent
                        text: parent.visible ? root.signed(parent.d) + (!root.showSession && root.block.ratingKnown < root.block.games ? "*" : "") : ""
                        color: !parent.d ? root.ink2 : parent.d > 0 ? root.tWin : root.tLoss
                        font.pixelSize: f(13); font.bold: true; font.features: { "tnum": 1 }
                    }
                }
                Column {
                    anchors.verticalCenter: parent.verticalCenter
                    Text {
                        anchors.right: parent.right
                        text: root.cur ? root.cur : "—"
                        color: ink; font.pixelSize: f(30); font.bold: true; font.features: { "tnum": 1 }
                    }
                    Text { anchors.right: parent.right; text: tx("рейтинг"); color: ink3; font.pixelSize: f(11) }
                }
            }
        }

        Rectangle {
            visible: !!st && !!st.ratingError
            width: Math.min(parent.width, errRow.implicitWidth + f(16)); height: errRow.implicitHeight + f(8); radius: f(6)
            color: Qt.rgba(root.tGold.r, root.tGold.g, root.tGold.b, 0.14)
            Row {
                id: errRow; x: f(8); anchors.verticalCenter: parent.verticalCenter; spacing: f(6)
                Text { text: "ⓘ"; color: root.tGold; font.pixelSize: f(12) }
                Text {
                    text: st && st.ratingError ? tx("Рейтинг: ") + root.errText(st.ratingError) : ""
                    color: root.tGold; font.pixelSize: f(12); font.bold: true
                    width: Math.min(implicitWidth, col.width - f(40)); elide: Text.ElideRight
                }
            }
        }

        // stat tiles: values in text ink; only the rating change carries direction colour
        Grid {
            columns: 4; columnSpacing: f(8); rowSpacing: f(8)
            width: parent.width
            Repeater {
                model: [
                    { label: tx("Ігор"), value: root.num(root.block ? root.block.games : null), color: root.ink },
                    { label: tx("Сер. місце"), value: root.num(root.block && root.block.games ? root.block.avgPlace : null, 2), color: root.ink },
                    { label: root.duos ? tx("Топ-2") : tx("Топ-4"), value: root.block && root.block.games ? Math.round(root.block.top4 * 100) + "%" : "—", color: root.ink },
                    { label: tx("Перші"), value: root.num(root.block ? root.block.wins : null), color: root.ink }
                ]
                Rectangle {
                    width: (col.width - f(24)) / 4; height: tile.implicitHeight + f(14)
                    radius: f(8); color: root.raised
                    Column {
                        id: tile; anchors.centerIn: parent; spacing: f(1)
                        Text { anchors.horizontalCenter: parent.horizontalCenter; text: modelData.value; color: modelData.color; font.pixelSize: f(18); font.bold: true; font.features: { "tnum": 1 } }
                        Text { anchors.horizontalCenter: parent.horizontalCenter; text: modelData.label; color: root.ink2; font.pixelSize: f(10) }
                    }
                }
            }
        }

        Text {
            visible: root.games.length === 0
            text: root.showSession ? tx("У цій сесії ще не було ігор") : tx("Ігор ще немає")
            color: ink3; font.pixelSize: f(12)
        }
        Column {
            width: parent.width; spacing: f(6)
            visible: root.games.length > 0
            Repeater {
                model: root.games
                Item {
                    width: col.width; height: f(24)
                    Rectangle {
                        id: badge
                        width: f(24); height: f(24); radius: f(6); anchors.verticalCenter: parent.verticalCenter
                        color: root.placeFill(modelData.place)
                        Text { anchors.centerIn: parent; text: modelData.place; color: root.placeInk(modelData.place); font.pixelSize: f(13); font.bold: true }
                    }
                    Text {
                        anchors.left: badge.right; anchors.leftMargin: f(10); anchors.right: delta.left; anchors.rightMargin: f(8)
                        anchors.verticalCenter: parent.verticalCenter
                        text: modelData.heroName; color: root.ink; font.pixelSize: f(13); elide: Text.ElideRight
                    }
                    Text {
                        id: delta
                        anchors.right: time.left; anchors.rightMargin: f(10); anchors.verticalCenter: parent.verticalCenter
                        width: f(48); horizontalAlignment: Text.AlignRight
                        readonly property bool known: modelData.delta !== null && modelData.delta !== undefined
                        // newest solo game, ended < 30 min ago: the server has not sent the new rating yet
                        readonly property bool waiting: !known && index === 0 && !modelData.duos && !!modelData.end
                            && Date.now() - Date.parse(modelData.end) < 30 * 60 * 1000 && !!st && st.ratingError !== "disabled"
                        text: known ? root.signed(modelData.delta) : waiting ? "···" : ""
                        color: !known ? root.ink3 : modelData.delta > 0 ? root.tWin : root.tLoss; font.pixelSize: f(13); font.bold: true
                        font.features: { "tnum": 1 }
                    }
                    Text {
                        id: time
                        anchors.right: parent.right; anchors.verticalCenter: parent.verticalCenter
                        text: root.shortTime(modelData.start).slice(6); color: root.ink3; font.pixelSize: f(12)
                        font.features: { "tnum": 1 }
                    }
                }
            }
        }
        Text {
            visible: !root.showSession && !!root.block && root.block.ratingKnown < root.block.games
            text: tx("* рейтинг відомий для ") + (root.block ? root.block.ratingKnown : 0) + tx(" з ") + (root.block ? root.block.games : 0) + tx(" ігор")
            color: ink3; font.pixelSize: f(11)
        }
    }
}
