// System tray icon: shows the version, opens the control window, toggles the layout editor, quits BG Sim.
// Created from main.qml with Qt.createComponent, so a missing Qt.labs.platform module (e.g. Ubuntu without
// qml6-module-qt-labs-platform) only loses the tray, not the overlay.
// Windows: native tray (Qt's Windows platform plugin). Linux: StatusNotifierItem over D-Bus (KDE; GNOME needs the
// AppIndicator extension).
import QtQuick
import "i18n.js" as I
import Qt.labs.platform

SystemTrayIcon {
    id: tray
    required property var app
    function tx(s) { return I.tx(app.lang, s) }
    visible: true
    icon.source: Qt.resolvedUrl("bgsim.png")   // PNG: needs no Qt image-format plugin
    tooltip: "BG Sim " + app.versionText

    // left click (or double click): the control window
    onActivated: (reason) => {
        if (reason === SystemTrayIcon.Trigger || reason === SystemTrayIcon.DoubleClick) app.showControl()
    }

    menu: Menu {
        MenuItem { text: "BG Sim " + tray.app.versionText; enabled: false }
        MenuSeparator {}
        MenuItem { text: tx("Відкрити вікно BG Sim"); onTriggered: tray.app.showControl() }
        MenuItem {
            text: tray.app.edit ? tx("Готово (зберегти розташування)") : tx("Змінити розташування панелей")
            onTriggered: tray.app.setEdit(!tray.app.edit)
        }
        MenuSeparator {}
        MenuItem {
            visible: !!tray.app.update && tray.app.update.available && tray.app.update.supported
            text: tx("Оновити до ") + (tray.app.update ? tray.app.update.latest : "")
            onTriggered: tray.app.post("/update/install")
        }
        MenuItem { text: tx("Закрити програму"); onTriggered: tray.app.quit() }
    }
}
