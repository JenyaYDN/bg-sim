// Asked once, on the first start after installing / updating: share anonymous statistics or not.
// Neither answer is preselected; the choice can be changed any time in Settings → Statistics.
import QtQuick
import "i18n.js" as I
import QtQuick.Controls
import QtQuick.Controls.Material
import QtQuick.Layouts

ApplicationWindow {
    id: cw
    required property var app
    function tx(s) { return I.tx(app.lang, s) }
    title: "BG Sim — " + tx("Статистика")
    width: 460
    height: body.implicitHeight + 40
    minimumWidth: 420
    flags: Qt.Dialog
    Material.theme: Material.Dark
    Material.accent: "#e8b64c"
    Material.background: "#15181d"
    Material.foreground: "#eef1f5"
    color: "#15181d"

    signal answered(bool share)
    // closing the window counts as "no": the question is not asked again (Settings → Statistics changes it)
    onClosing: (close) => { cw.answered(false) }

    Rectangle {
      anchors.fill: parent
      color: "#15181d"
      ColumnLayout {
        id: body
        x: 20; y: 20
        width: cw.width - 40
        spacing: 12

        RowLayout {
            spacing: 10
            Image { source: "bgsim.png"; sourceSize.width: 32; sourceSize.height: 32; Layout.preferredWidth: 32; Layout.preferredHeight: 32 }
            Label { text: tx("Ділитися анонімною статистикою?"); font.pixelSize: 17; font.bold: true; Layout.fillWidth: true; wrapMode: Text.Wrap }
        }
        Label {
            Layout.fillWidth: true; wrapMode: Text.Wrap; color: "#cbd2da"; font.pixelSize: 13
            text: tx("Після кожної гри BG Sim може надсилати на сервер статистики: героя, місце, типи лобі, рейтинг (округлений до тисяч), а для боїв — прогноз, результат і частину дошок.")
        }
        Label {
            Layout.fillWidth: true; wrapMode: Text.Wrap; color: "#cbd2da"; font.pixelSize: 13
            text: tx("Нікнейми, BattleTag і точний рейтинг не надсилаються. З цих даних складається статистика всіх гравців (середнє місце героїв і типів) і покращується рушій прогнозу.")
        }
        Label {
            Layout.fillWidth: true; wrapMode: Text.Wrap; color: "#808994"; font.pixelSize: 12
            text: tx("Змінити це можна будь-коли: Налаштування → Статистика.")
        }
        RowLayout {
            Layout.fillWidth: true
            Layout.topMargin: 4
            Item { Layout.fillWidth: true }
            Button { text: tx("Ні, дякую"); flat: true; onClicked: cw.answered(false) }
            Button { text: tx("Так, ділитися"); highlighted: true; onClicked: cw.answered(true) }
        }
    }
    }
}
