// Rating & game history panel (content only; positioned/scaled by main.qml).
// Shows ONE block at a time — "Сесія" (since the program started) or "Останні 10" — chosen in the control window,
// or alternating every 10 s ("auto").
import QtQuick

Rectangle {
    id: root
    property real k: 1                 // panel scale (from the layout editor)
    function f(n) { return Math.round(n * k) }
    property var st: null          // /stats JSON
    property bool online: false
    property bool forceShow: false
    property string view: "auto"   // session | last10 | auto
    property bool autoSession: true
    signal toggleRequested(bool showingSession)

    MouseArea {
        anchors.fill: parent
        cursorShape: Qt.PointingHandCursor
        hoverEnabled: true
        onClicked: root.toggleRequested(root.showSession)
    }

    readonly property bool showSession: view === "session" || (view === "auto" && autoSession)
    readonly property var block: st ? (showSession ? st.session : st.last10) : null
    readonly property var games: st ? (showSession ? (st.sessionRecent || []) : (st.recent || [])) : []
    readonly property int cur: st && st.rating ? st.rating : 0

    implicitWidth: f(310)
    implicitHeight: col.implicitHeight + f(24)
    width: implicitWidth; height: implicitHeight
    radius: f(10)
    color: "#f20f1318"
    border.color: "#40ffffff"; border.width: f(1)
    // hidden while a combat is shown, so it does not compete with the prediction panel
    opacity: forceShow || (online && st && !st.inCombat) ? 1 : 0
    Behavior on opacity { NumberAnimation { duration: 200 } }

    Timer { interval: 10000; running: root.view === "auto"; repeat: true; onTriggered: root.autoSession = !root.autoSession }

    function placeColor(p) { return p === 1 ? "#facc15" : p <= 4 ? "#4ade80" : "#f87171" }
    function signed(n) { return (n > 0 ? "+" : "") + n }
    function shortTime(iso) { return Qt.formatDateTime(new Date(iso), "dd.MM hh:mm") }
    function num(v, digits) { return v === null || v === undefined ? "—" : (digits ? v.toFixed(digits) : String(v)) }
    function errText(e) {
        return ({ "not-running": "гра не запущена", "no-access": "немає дозволу: потрібен setcap (див. README)",
                  "strings-not-found": "дані ще не завантажені грою", "class-not-found": "не знайдено (оновлення гри?)",
                  "object-not-found": "відкрий вкладку БГ у грі" })[e] || e
    }

    Column {
        id: col
        x: f(14); y: f(12); width: parent.width - f(28); spacing: f(10)

        // header: which block + current rating
        Row {
            width: parent.width
            Column {
                width: parent.width - ratingText.width
                Text {
                    text: root.showSession ? "СЕСІЯ" : "ОСТАННІ 10 ІГОР"
                    color: "#e2e8f0"; font.pixelSize: f(15); font.bold: true; font.letterSpacing: 1
                }
                Text {
                    text: root.showSession
                        ? (st && st.session ? "з " + root.shortTime(st.session.startedAt) + (st.session.startRating ? " · старт " + st.session.startRating : "") : "")
                        : "рейтинг і місця за 10 останніх ігор"
                    color: "#8b96a1"; font.pixelSize: f(12)
                }
            }
            Text {
                id: ratingText
                text: root.cur ? root.cur : "—"
                color: "#f8fafc"; font.pixelSize: f(28); font.bold: true
            }
        }
        Text {
            visible: !!st && !!st.ratingError
            text: st && st.ratingError ? "рейтинг: " + root.errText(st.ratingError) : ""
            color: "#fbbf24"; font.pixelSize: f(12); width: parent.width; wrapMode: Text.Wrap
        }

        // big tiles
        Grid {
            columns: 3; columnSpacing: f(10); rowSpacing: f(8)
            width: parent.width
            Repeater {
                model: [
                    { label: "Рейтинг", value: !root.block || root.block.ratingDelta === null || root.block.ratingDelta === undefined ? "—" : root.signed(root.block.ratingDelta) + (!root.showSession && root.block.ratingKnown < root.block.games ? "*" : ""),
                      color: !root.block || !root.block.ratingDelta ? "#e2e8f0" : root.block.ratingDelta > 0 ? "#4ade80" : "#f87171" },
                    { label: "Ігор", value: root.num(root.block ? root.block.games : null), color: "#e2e8f0" },
                    { label: "Сер. місце", value: root.num(root.block && root.block.games ? root.block.avgPlace : null, 2), color: "#e2e8f0" },
                    { label: "Топ-4", value: root.block && root.block.games ? Math.round(root.block.top4 * 100) + "%" : "—", color: "#4ade80" },
                    { label: "Перші місця", value: root.num(root.block ? root.block.wins : null), color: "#facc15" }
                ]
                Column {
                    width: (col.width - f(20)) / 3
                    Text { text: modelData.value; color: modelData.color; font.pixelSize: f(22); font.bold: true }
                    Text { text: modelData.label; color: "#8b96a1"; font.pixelSize: f(12) }
                }
            }
        }

        Rectangle { width: parent.width; height: 1; color: "#33414d" }

        Text {
            visible: root.games.length === 0
            text: root.showSession ? "У цій сесії ще не було ігор" : "Ігор ще немає"
            color: "#8b96a1"; font.pixelSize: f(13)
        }
        Repeater {
            model: root.games
            Row {
                spacing: f(10)
                Text { width: f(20); text: modelData.place; color: root.placeColor(modelData.place); font.pixelSize: f(16); font.bold: true; horizontalAlignment: Text.AlignRight }
                Text { width: f(130); text: modelData.heroName; color: "#e2e8f0"; font.pixelSize: f(14); elide: Text.ElideRight }
                Text {
                    width: f(42); horizontalAlignment: Text.AlignRight
                    text: modelData.delta !== null && modelData.delta !== undefined ? root.signed(modelData.delta) : ""
                    color: modelData.delta > 0 ? "#4ade80" : "#f87171"; font.pixelSize: f(14); font.bold: true
                }
                Text { text: root.shortTime(modelData.start).slice(6); color: "#7d8893"; font.pixelSize: f(13) }
            }
        }
        Text {
            visible: !root.showSession && !!root.block && root.block.ratingKnown < root.block.games
            text: "* рейтинг відомий для " + (root.block ? root.block.ratingKnown : 0) + " з " + (root.block ? root.block.games : 0) + " ігор"
            color: "#7d8893"; font.pixelSize: f(12)
        }
    }
}
