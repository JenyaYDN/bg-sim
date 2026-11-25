// BG Sim control window: a normal desktop window (not an overlay) with status, settings and quit.
import QtQuick
import QtQuick.Controls
import QtQuick.Layouts

ApplicationWindow {
    id: w
    required property var app
    title: "BG Sim" + (app.versionText ? " " + app.versionText : "")
    width: 440
    height: Math.min(760, Screen.desktopAvailableHeight - 80, layout.implicitHeight + 40)  // scrolls if the screen is small
    minimumWidth: 380
    visible: true

    property var status: null
    property bool quitAsk: false

    // closing the window only hides it; the launcher brings it back, «Закрити програму» stops everything
    onClosing: (close) => { close.accepted = false; w.hide() }

    Timer {
        interval: 1000; running: w.visible; repeat: true; triggeredOnStart: true
        onTriggered: app.get("/status", function (j) { w.status = j })
    }

    function dot(ok) { return ok ? "#22c55e" : "#ef4444" }
    function ago(s) { return s === null || s === undefined ? "—" : s < 60 ? s + " с тому" : Math.round(s / 60) + " хв тому" }
    function ratingErr(e) {
        return ({ "not-in-lobby": "відкрий лобі Battlegrounds", "no-tools": "немає tesseract / ImageMagick / xprop",
                  "no-window": "вікно гри не знайдено", "capture-failed": "не вдалося зняти вікно",
                  "not-readable": "не розпізнано", "reading": "читаю…",
                  "unsupported": "на Windows ще не готово", "minimized": "гру згорнуто — розгорни у лобі BG",
                  "no-ocr-language": "немає англійського OCR у Windows", "timeout": "OCR не відповідає",
                  "helper-exited": "помічник OCR зупинився" })[e] || e
    }
    function since(iso) { return iso ? Qt.formatDateTime(new Date(iso), "dd.MM hh:mm") : "—" }

    ScrollView {
        anchors.fill: parent
        contentWidth: availableWidth

        ColumnLayout {
            id: layout
            x: 16; y: 12
            width: w.width - 32
            spacing: 12

            // ---------------- status ----------------
            GroupBox {
                title: "Стан"
                Layout.fillWidth: true
                GridLayout {
                    anchors.fill: parent
                    columns: 3; columnSpacing: 8; rowSpacing: 6

                    Rectangle { width: 10; height: 10; radius: 5; color: w.dot(!!w.status && w.status.hearthstone.running) }
                    Label { text: "Hearthstone" }
                    Label {
                        Layout.fillWidth: true; horizontalAlignment: Text.AlignRight; elide: Text.ElideRight
                        text: !w.status ? "сервіс не відповідає" : w.status.hearthstone.running ? "запущено (pid " + w.status.hearthstone.pid + ")" : "не запущено"
                    }

                    Rectangle { width: 10; height: 10; radius: 5; color: w.dot(!!w.status && w.status.log.live && w.status.hearthstone.running) }
                    Label { text: "Захоплення логу" }
                    Label {
                        Layout.fillWidth: true; horizontalAlignment: Text.AlignRight; elide: Text.ElideRight
                        text: !w.status ? "—" : !w.status.log.file ? "лог не знайдено"
                            : (w.status.log.live ? "читаю" : "наздоганяю") + " · дані " + w.ago(w.status.log.lastDataAgoS)
                    }

                    Rectangle { width: 10; height: 10; radius: 5; color: w.status && w.status.inGame ? "#22c55e" : "#64748b" }
                    Label { text: "Гра" }
                    Label {
                        Layout.fillWidth: true; horizontalAlignment: Text.AlignRight
                        text: !w.status ? "—" : w.status.inGame ? (w.status.status === "simulating" ? "бій · рахую" : "у грі (Battlegrounds)") : "не в грі"
                    }

                    Rectangle { width: 10; height: 10; radius: 5; color: w.status && w.status.ratingError === "disabled" ? "#64748b" : w.dot(!!w.status && w.status.rating !== null && !w.status.ratingError) }
                    Label { text: "Рейтинг" }
                    Label {
                        Layout.fillWidth: true; horizontalAlignment: Text.AlignRight; elide: Text.ElideRight
                        text: !w.status ? "—" : w.status.ratingError === "disabled" ? "вимкнено"
                            : (w.status.rating !== null ? w.status.rating : "—") + (w.status.ratingError ? " · " + w.ratingErr(w.status.ratingError) : "")
                    }

                    Rectangle { width: 10; height: 10; radius: 5; color: w.dot(!!w.status && w.status.native.available && w.status.native.enabled) }
                    Label { text: "Рушій C++" }
                    Label {
                        Layout.fillWidth: true; horizontalAlignment: Text.AlignRight
                        text: !w.status ? "—" : !w.status.native.available ? (Qt.platform.os === "windows" ? "не зібрано (native\\build.cmd)" : "не зібрано (make -C native)") : w.status.native.enabled ? "увімкнено" : "вимкнено"
                    }

                    Item { width: 10; height: 10 }
                    Label { text: "Папка гри"; opacity: 0.7 }
                    Label { Layout.fillWidth: true; horizontalAlignment: Text.AlignRight; opacity: 0.7; elide: Text.ElideMiddle; text: w.status && w.status.hsDir ? w.status.hsDir : "—" }

                    Item { width: 10; height: 10 }
                    Label { text: "Сервіс"; opacity: 0.7 }
                    Label { Layout.fillWidth: true; horizontalAlignment: Text.AlignRight; opacity: 0.7; text: w.status ? "працює з " + w.since(w.status.startedAt) : "—" }
                }
            }

            // ---------------- panels ----------------
            GroupBox {
                title: "Панелі поверх гри"
                Layout.fillWidth: true
                ColumnLayout {
                    anchors.fill: parent
                    CheckBox {
                        text: "Прогноз бою"
                        checked: app.settings.showPrediction
                        onToggled: app.setSetting("showPrediction", checked)
                    }
                    CheckBox {
                        text: "Рейтинг та історія ігор"
                        checked: app.settings.showStats
                        onToggled: app.setSetting("showStats", checked)
                    }
                    RowLayout {
                        enabled: app.settings.showStats
                        Layout.leftMargin: 28
                        Label { text: "Показувати:" }
                        RadioButton { text: "Сесія"; checked: app.settings.statsView === "session"; onClicked: app.setSetting("statsView", "session") }
                        RadioButton { text: "Останні 10"; checked: app.settings.statsView === "last10"; onClicked: app.setSetting("statsView", "last10") }
                        RadioButton { text: "По черзі"; checked: !app.settings.statsView || app.settings.statsView === "auto"; onClicked: app.setSetting("statsView", "auto") }
                    }
                    CheckBox {
                        text: "Лише коли активне вікно Hearthstone"
                        checked: app.settings.panelsOnlyWhenHsActive !== false
                        onToggled: app.setSetting("panelsOnlyWhenHsActive", checked)
                    }
                    RowLayout {
                        Button {
                            text: app.edit ? "Готово" : "Змінити розташування"
                            highlighted: app.edit
                            onClicked: app.setEdit(!app.edit)
                        }
                        Button { text: "Скинути"; onClicked: { app.defaults(); app.save() } }
                    }
                    Label {
                        visible: app.edit
                        Layout.fillWidth: true; wrapMode: Text.Wrap; opacity: 0.8
                        text: "Перетягуй панелі мишею, кутова ручка або коліщатко — розмір. Esc або «Готово» — зберегти."
                    }
                }
            }

            // ---------------- simulation ----------------
            GroupBox {
                title: "Симуляція"
                Layout.fillWidth: true
                GridLayout {
                    anchors.fill: parent
                    columns: 2; columnSpacing: 10
                    CheckBox {
                        Layout.columnSpan: 2
                        text: "Рушій C++ (коли знає всі карти бою)"
                        checked: app.settings.useNative
                        onToggled: app.setSetting("useNative", checked)
                    }
                    Label { text: "Симуляцій на бій, тис." }
                    SpinBox {
                        from: 10; to: 10000; stepSize: 50
                        value: Math.round((app.settings.maxSims || 200000) / 1000)
                        onValueModified: app.setSetting("maxSims", value * 1000)
                    }
                    }
                    Label { text: "Рейтинг брати з"; visible: app.ratingSources.length > 1 }
                    ComboBox {
                        visible: app.ratingSources.length > 1
                        model: [ { t: "екрана лобі (OCR)", v: "ocr" }, { t: "вимкнено", v: "off" } ]
                                 .filter(function (o) { return app.ratingSources.indexOf(o.v) >= 0 })
                        textRole: "t"; valueRole: "v"
                        onModelChanged: currentIndex = indexOfValue(app.settings.ratingSource || "ocr")
                        Component.onCompleted: currentIndex = indexOfValue(app.settings.ratingSource || "ocr")
                        onActivated: app.setSetting("ratingSource", currentValue)
                    }
                    Label { text: "Потоки процесора" }
                    SpinBox {
                        from: 1; to: w.status ? w.status.cpus : 12
                        value: app.settings.threads
                        onValueModified: app.setSetting("threads", value)
                    }
                }
            }

            // ---------------- quit ----------------
            RowLayout {
                Layout.fillWidth: true
                Button { text: "Сховати вікно"; onClicked: w.hide() }
                Label {
                    Layout.fillWidth: true; horizontalAlignment: Text.AlignHCenter; opacity: 0.6
                    text: app.versionText ? "BG Sim " + app.versionText : ""
                }
                Button {
                    text: w.quitAsk ? "Точно закрити?" : "Закрити програму"
                    highlighted: w.quitAsk
                    onClicked: { if (w.quitAsk) app.quit(); else { w.quitAsk = true; quitReset.restart() } }
                    Timer { id: quitReset; interval: 3000; onTriggered: w.quitAsk = false }
                }
            }
            Label {
                Layout.fillWidth: true; wrapMode: Text.Wrap; opacity: 0.6; font.pixelSize: 11
                text: "Хрестик лише ховає це вікно — прогнози працюють далі. Відкрити його знову або закрити програму — "
                      + "іконка BG Sim у треї (біля годинника) або ярлик «BG Sim»."
            }
        }
    }
}
