// BG Sim control window: a normal desktop window (not an overlay) with status, settings and quit,
// split into tabs (Стан · Панелі · Симуляція · Статистика · Програма) so it stays small.
import QtQuick
import "i18n.js" as I
import "tribes.js" as Tr
import QtQuick.Controls
import QtQuick.Controls.Material
import QtQuick.Layouts

ApplicationWindow {
    id: w
    required property var app
    title: "BG Sim" + (app.versionText ? " " + app.versionText : "")
    width: 520
    height: Math.min(Screen.desktopAvailableHeight - 80, layout.implicitHeight + 24)  // scrolls if the screen is small
    minimumWidth: 480
    visible: true

    // Windows: no system title bar — our own header is the title bar (drag to move, minimize / hide buttons).
    // Linux keeps the system frame (KDE/GNOME decorations already follow the system theme).
    readonly property bool customFrame: Qt.platform.os === "windows" || app.customFrame === true
    flags: customFrame ? (Qt.Window | Qt.FramelessWindowHint) : Qt.Window

    // dark theme shared with the overlay panels
    Material.theme: Material.Dark
    Material.accent: "#e8b64c"
    Material.primary: "#272d35"
    Material.background: "#15181d"
    Material.foreground: "#eef1f5"
    color: customFrame ? "transparent" : "#15181d"
    background: Rectangle {
        color: "#15181d"
        radius: w.customFrame ? 10 : 0
        border.color: w.customFrame ? "#2effffff" : "transparent"; border.width: 1
    }
    readonly property color raised: "#1e232a"
    readonly property color ink2: "#9aa3ae"
    readonly property color ink3: "#808994"

    function tx(s) { return I.tx(app.lang, s) }
    property var status: null
    property alias tabIndex: tabs.currentIndex
    property bool quitAsk: false
    property string statsCut: "heroes"   // statistics tab: "heroes" | "lobby" | "mine"
    property string statsWho: "me"       // statistics tab: "me" (this computer) | "all" (all players, from the server)

    // closing the window only hides it; the launcher brings it back, «Закрити програму» stops everything
    onClosing: (close) => { close.accepted = false; w.hide() }

    Timer {
        interval: 1000; running: w.visible; repeat: true; triggeredOnStart: true
        onTriggered: app.get("/status", function (j) { w.status = j })
    }

    function dot(ok) { return ok ? "#0aac23" : "#dc3c3d" }
    function ago(s) { return s === null || s === undefined ? "—" : s < 60 ? s + tx(" с тому") : Math.round(s / 60) + tx(" хв тому") }
    function ratingErr(e) {
        return ({ "not-in-lobby": tx("відкрий лобі Battlegrounds"), "no-tools": tx("немає tesseract / ImageMagick / xprop"),
                  "no-window": tx("вікно гри не знайдено"), "capture-failed": tx("не вдалося зняти вікно"),
                  "not-readable": tx("не розпізнано"), "reading": tx("читаю…"), "no-hsmem": tx("hsmem не встановлено"),
                  "unsupported": tx("на Windows ще не готово"), "minimized": tx("гру згорнуто — розгорни у лобі BG"),
                  "no-ocr-language": tx("немає англійського OCR у Windows"), "timeout": tx("OCR не відповідає"),
                  "helper-exited": tx("помічник OCR зупинився") })[e] || e
    }
    // update row text for the App tab
    function updText(u) {
        if (!u) return "—"
        const v = (x) => (String(x).charAt(0) === "v" ? x : "v" + x)
        if (u.state === "checking") return tx("перевіряю…")
        if (u.state === "downloading") return tx("завантажую… ") + u.progress + "%"
        if (u.state === "installing") return tx("встановлюю — BG Sim перезапуститься")
        if (u.state === "error") return tx("не вдалося: ") + u.error
        if (u.available) return tx("доступна ") + v(u.latest) + (u.supported ? "" : tx(" — завантаж із GitHub"))
        return tx("у тебе остання версія") + " (" + v(u.current) + ")"
    }
    function since(iso) { return iso ? Qt.formatDateTime(new Date(iso), "dd.MM hh:mm") : "—" }

    ScrollView {
        anchors.fill: parent
        contentWidth: availableWidth

        ColumnLayout {
            id: layout
            x: 16; y: 12
            width: w.width - 32
            spacing: 10

            // ---------------- header (the title bar when customFrame) ----------------
            RowLayout {
                Layout.fillWidth: true
                spacing: 10
                DragHandler { enabled: w.customFrame; target: null; onActiveChanged: if (active) w.startSystemMove() }
                Image { source: "bgsim.png"; sourceSize.width: 32; sourceSize.height: 32; Layout.preferredWidth: 32; Layout.preferredHeight: 32 }
                ColumnLayout {
                    spacing: 0
                    Label { text: "BG Sim"; font.pixelSize: 18; font.bold: true }
                    Label { text: tx("прогноз боїв Battlegrounds"); color: w.ink2; font.pixelSize: 12 }
                }
                Item { Layout.fillWidth: true }
                Rectangle {   // live summary: green when the game and the log are being read
                    radius: height / 2; color: w.raised
                    implicitWidth: sumRow.implicitWidth + 16; implicitHeight: sumRow.implicitHeight + 8
                    Row {
                        id: sumRow; anchors.centerIn: parent; spacing: 6
                        Rectangle {
                            anchors.verticalCenter: parent.verticalCenter; width: 8; height: 8; radius: 4
                            color: !w.status ? "#dc3c3d" : w.status.inGame ? "#0aac23" : w.status.hearthstone.running ? "#e8b64c" : "#5b636e"
                        }
                        Label {
                            font.pixelSize: 11; color: w.ink2
                            text: !w.status ? tx("сервіс не відповідає") : w.status.inGame ? tx("у грі") : w.status.hearthstone.running ? tx("гра запущена") : tx("гра не запущена")
                        }
                    }
                }
                Row {
                    visible: w.customFrame
                    spacing: 2
                    Layout.alignment: Qt.AlignTop
                    Layout.topMargin: -4; Layout.rightMargin: -6
                    TitleButton { glyph: "—"; onClicked: w.showMinimized() }
                    TitleButton { glyph: "✕"; danger: true; onClicked: w.hide() }
                }
            }

            // ---------------- tabs ----------------
            TabBar {
                id: tabs
                Layout.fillWidth: true
                background: Rectangle { color: "transparent"; Rectangle { anchors.bottom: parent.bottom; width: parent.width; height: 1; color: "#1fffffff" } }
                TabButton { text: tx("Стан") }
                TabButton { text: tx("Панелі") }
                TabButton { text: tx("Симуляція") }
                TabButton { text: tx("Статистика") }
                TabButton { text: tx("Програма") + (app.update && app.update.available ? "  •" : "") }
            }

            StackLayout {
                Layout.fillWidth: true
                currentIndex: tabs.currentIndex

                // ---------------- Стан ----------------
                Card {
                    GridLayout {
                        width: parent.width
                        columns: 3; columnSpacing: 8; rowSpacing: 8

                        Rectangle { width: 10; height: 10; radius: 5; color: w.dot(!!w.status && w.status.hearthstone.running) }
                        Label { text: "Hearthstone" }
                        Label {
                            Layout.fillWidth: true; horizontalAlignment: Text.AlignRight; elide: Text.ElideRight; color: w.ink2
                            text: !w.status ? tx("сервіс не відповідає") : w.status.hearthstone.running ? tx("запущено (pid ") + w.status.hearthstone.pid + ")" : tx("не запущено")
                        }

                        Rectangle { width: 10; height: 10; radius: 5; color: w.dot(!!w.status && w.status.log.live && w.status.hearthstone.running) }
                        Label { text: tx("Захоплення логу") }
                        Label {
                            Layout.fillWidth: true; horizontalAlignment: Text.AlignRight; elide: Text.ElideRight; color: w.ink2
                            text: !w.status ? "—" : !w.status.log.file ? tx("лог не знайдено")
                                : (w.status.log.live ? tx("читаю") : tx("наздоганяю")) + tx(" · дані ") + w.ago(w.status.log.lastDataAgoS)
                        }

                        Rectangle { width: 10; height: 10; radius: 5; color: w.status && w.status.inGame ? "#0aac23" : "#5b636e" }
                        Label { text: tx("Гра") }
                        Label {
                            Layout.fillWidth: true; horizontalAlignment: Text.AlignRight; color: w.ink2
                            text: !w.status ? "—" : w.status.inGame ? (w.status.status === "simulating" ? tx("бій · рахую") : tx("у грі (Battlegrounds)")) : tx("не в грі")
                        }

                        Rectangle { width: 10; height: 10; radius: 5; color: w.status && w.status.ratingError === "disabled" ? "#5b636e" : w.dot(!!w.status && w.status.rating !== null && !w.status.ratingError) }
                        Label { text: tx("Рейтинг") }
                        Label {
                            Layout.fillWidth: true; horizontalAlignment: Text.AlignRight; elide: Text.ElideRight; color: w.ink2
                            text: !w.status ? "—" : w.status.ratingError === "disabled" ? tx("вимкнено")
                                : (w.status.rating !== null ? w.status.rating : "—") + (w.status.ratingError ? " · " + w.ratingErr(w.status.ratingError) : "")
                        }

                        Rectangle { width: 10; height: 10; radius: 5; color: w.dot(!!w.status && w.status.native.available && w.status.native.enabled) }
                        Label { text: tx("Рушій C++") }
                        Label {
                            Layout.fillWidth: true; horizontalAlignment: Text.AlignRight; color: w.ink2
                            text: !w.status ? "—" : !w.status.native.available ? (Qt.platform.os === "windows" ? tx("не зібрано (native\\win\\build.cmd)") : tx("не зібрано (make -C native)")) : w.status.native.enabled ? tx("увімкнено") : tx("вимкнено")
                        }

                        Rectangle { Layout.columnSpan: 3; Layout.fillWidth: true; height: 1; color: "#14ffffff" }

                        Item { width: 10; height: 10 }
                        Label { text: tx("Папка гри"); color: w.ink3 }
                        Label { Layout.fillWidth: true; horizontalAlignment: Text.AlignRight; color: w.ink3; elide: Text.ElideMiddle; text: w.status && w.status.hsDir ? w.status.hsDir : "—" }

                        Item { width: 10; height: 10 }
                        Label { text: tx("Сервіс"); color: w.ink3 }
                        Label { Layout.fillWidth: true; horizontalAlignment: Text.AlignRight; color: w.ink3; text: w.status ? tx("працює з ") + w.since(w.status.startedAt) : "—" }
                    }
                }

                // ---------------- Панелі ----------------
                Card {
                    ColumnLayout {
                        width: parent.width
                        spacing: 8
                        SwitchRow {
                            text: tx("Прогноз бою"); hint: tx("шанси, шкода і летал на початку кожного бою")
                            checked: app.settings.showPrediction
                            onToggled: (v) => app.setSetting("showPrediction", v)
                        }
                        ChoiceRow {
                            text: tx("Вигляд прогнозу")
                            enabled: app.settings.showPrediction
                            model: [ { t: tx("Смуга над суперником"), v: "bar" }, { t: tx("Панель"), v: "panel" } ]
                            value: app.settings.predStyle || "bar"
                            onActivated: (v) => app.setSetting("predStyle", v)
                        }
                        SwitchRow {
                            text: tx("Бафи"); hint: tx("заклинання, самоцвіти, безкоштовні реролли й інше")
                            checked: app.settings.showBuffs !== false
                            onToggled: (v) => app.setSetting("showBuffs", v)
                        }
                        SwitchRow {
                            text: tx("Типи лобі"); hint: tx("які типи міньйонів є в цій грі")
                            checked: app.settings.showTribes !== false
                            onToggled: (v) => app.setSetting("showTribes", v)
                        }
                        SwitchRow {
                            text: tx("Вибір героя"); hint: tx("середнє місце над кожним героєм")
                            checked: app.settings.showHeroPick !== false
                            onToggled: (v) => app.setSetting("showHeroPick", v)
                        }
                        SwitchRow {
                            text: tx("Стіл суперника"); hint: tx("наведи на іконку героя в лідерборді")
                            checked: app.settings.showPeek !== false
                            onToggled: (v) => app.setSetting("showPeek", v)
                        }
                        SwitchRow {
                            text: tx("Рейтинг та історія ігор"); hint: tx("між боями, коли прогноз схований")
                            checked: app.settings.showStats
                            onToggled: (v) => app.setSetting("showStats", v)
                        }
                        ChoiceRow {
                            text: tx("Що показувати")
                            enabled: app.settings.showStats
                            model: [ { t: tx("Сесія"), v: "session" }, { t: tx("Останні 10 ігор"), v: "last10" }, { t: tx("По черзі"), v: "auto" } ]
                            value: app.settings.statsView || "auto"
                            onActivated: (v) => app.setSetting("statsView", v)
                        }
                        ChoiceRow {
                            text: tx("Рейтинг брати з")
                            visible: app.ratingSources.length > 1
                            model: [ { t: tx("екрана лобі (OCR)"), v: "ocr" }, { t: tx("пам'яті гри (hsmem)"), v: "hsmem" }, { t: tx("вимкнено"), v: "off" } ]
                                     .filter(function (o) { return app.ratingSources.indexOf(o.v) >= 0 })
                            value: app.settings.ratingSource || "ocr"
                            onActivated: (v) => app.setSetting("ratingSource", v)
                        }
                        SwitchRow {
                            text: tx("Лише коли активне вікно гри"); hint: tx("ховати панелі, коли перемикаєшся на інші вікна")
                            checked: app.settings.panelsOnlyWhenHsActive !== false
                            onToggled: (v) => app.setSetting("panelsOnlyWhenHsActive", v)
                        }
                        Rectangle { Layout.fillWidth: true; Layout.topMargin: 4; height: 1; color: "#14ffffff" }
                        RowLayout {
                            Layout.topMargin: 2
                            Button {
                                text: app.edit ? tx("Готово") : tx("Змінити розташування")
                                highlighted: true
                                onClicked: app.setEdit(!app.edit)
                            }
                            Button { text: tx("Скинути"); flat: true; onClicked: { app.defaults(); app.save() } }
                        }
                        Label {
                            visible: app.edit
                            Layout.fillWidth: true; wrapMode: Text.Wrap; color: w.ink2; font.pixelSize: 12
                            text: tx("Перетягуй панелі мишею, кутова ручка або коліщатко — розмір. Esc або «Готово» — зберегти.")
                        }
                    }
                }

                // ---------------- Симуляція ----------------
                Card {
                    ColumnLayout {
                        width: parent.width
                        spacing: 8
                        SwitchRow {
                            text: tx("Рушій C++"); hint: tx("рахує бій, коли знає всі карти на столі")
                            checked: app.settings.useNative
                            onToggled: (v) => app.setSetting("useNative", v)
                        }
                        NumberRow {
                            text: tx("Симуляцій на бій, тис."); hint: tx("більше — точніше, але довше")
                            from: 10; to: 10000; stepSize: 50
                            value: Math.round((app.settings.maxSims || 200000) / 1000)
                            onModified: (v) => app.setSetting("maxSims", v * 1000)
                        }
                        NumberRow {
                            text: tx("Потоки процесора"); hint: w.status ? tx("доступно ") + w.status.cpus : ""
                            from: 1; to: w.status ? w.status.cpus : 12
                            value: app.settings.threads
                            onModified: (v) => app.setSetting("threads", v)
                        }
                    }
                }

                // ---------------- Статистика ----------------
                Card {
                    ColumnLayout {
                        id: statsTab
                        width: parent.width
                        spacing: 8
                        readonly property var bd: !app.stats ? null : w.statsWho === "all" ? app.stats.community : app.stats.breakdown
                        readonly property bool duos: !!app.stats && !!app.stats.breakdown && app.stats.breakdown.mode === "duos"
                        readonly property var rows: !bd || !bd.games ? [] : ((w.statsCut === "lobby" ? bd.lobby : w.statsCut === "mine" ? bd.mine : bd.heroes) || []).slice(0, 12)
                        SwitchRow {
                            text: tx("Ділитися анонімною статистикою")
                            hint: tx("без нікнеймів: герой, місце, типи, бої")
                            checked: app.settings.shareStats === true
                            onToggled: (v) => app.setSetting("shareStats", v)
                        }
                        Label {
                            visible: app.settings.shareStats === true && !!app.stats && !!app.stats.share && app.stats.share.queued > 0
                            color: w.ink3; font.pixelSize: 11
                            text: tx("чекають відправки: ") + (app.stats && app.stats.share ? app.stats.share.queued : 0)
                        }
                        Rectangle { Layout.fillWidth: true; height: 1; color: "#14ffffff" }
                        ChoiceRow {
                            text: tx("Чия статистика")
                            model: [ { t: tx("моя"), v: "me" }, { t: tx("усіх гравців"), v: "all" } ]
                            value: w.statsWho
                            onActivated: (v) => w.statsWho = v
                        }
                        ChoiceRow {
                            text: tx("Середнє місце")
                            model: [ { t: tx("за героями"), v: "heroes" }, { t: tx("за типами лобі"), v: "lobby" }, { t: tx("за моїм типом"), v: "mine" } ]
                            value: w.statsCut
                            onActivated: (v) => w.statsCut = v
                        }
                        Label {
                            Layout.fillWidth: true; wrapMode: Text.Wrap; color: w.ink3; font.pixelSize: 11
                            text: !statsTab.bd ? tx("немає даних")
                                : w.statsWho === "all" ? tx("Ігор: ") + statsTab.bd.games + tx(" · гравців: ") + (statsTab.bd.installs || 0)
                                  + (statsTab.bd.at ? tx(" · оновлено ") + w.since(statsTab.bd.at) : "")
                                : w.statsCut === "heroes"
                                ? (statsTab.duos ? tx("Дуо-ігор: ") : tx("Соло-ігор: ")) + statsTab.bd.games
                                : tx("Ігор із відомими типами: ") + statsTab.bd.withTribes + tx(" з ") + statsTab.bd.games
                                  + (w.statsCut === "lobby" ? tx(" · гра рахується для кожного з 5 типів лобі") : tx(" · мій тип — 3+ міньйони в останньому бою"))
                        }
                        // header + rows: name · games · average place · top 4 · wins
                        GridLayout {
                            Layout.fillWidth: true
                            columns: 5; columnSpacing: 10; rowSpacing: 5
                            Label { text: w.statsCut === "heroes" ? tx("Герой") : tx("Тип"); color: w.ink3; font.pixelSize: 11; Layout.fillWidth: true }
                            Label { text: tx("ігор"); color: w.ink3; font.pixelSize: 11; Layout.alignment: Qt.AlignRight }
                            Label { text: tx("сер. місце"); color: w.ink3; font.pixelSize: 11; Layout.alignment: Qt.AlignRight }
                            Label { text: statsTab.duos && w.statsWho !== "all" ? tx("топ-2") : tx("топ-4"); color: w.ink3; font.pixelSize: 11; Layout.alignment: Qt.AlignRight }
                            Label { text: tx("1-ші"); color: w.ink3; font.pixelSize: 11; Layout.alignment: Qt.AlignRight }
                            Repeater {
                                model: statsTab.rows.length * 5
                                Label {
                                    readonly property var r: statsTab.rows[Math.floor(index / 5)]
                                    readonly property int col: index % 5
                                    readonly property bool tribe: w.statsCut !== "heroes"
                                    Layout.fillWidth: col === 0
                                    Layout.alignment: col === 0 ? Qt.AlignLeft : Qt.AlignRight
                                    elide: Text.ElideRight
                                    font.pixelSize: 13
                                    font.bold: col === 2
                                    readonly property bool d2: statsTab.duos && w.statsWho !== "all"  // Duos places 1–4
                                    color: col === 2 ? (r.avgPlace <= (d2 ? 2 : 4) ? "#53c556" : r.avgPlace > (d2 ? 2.5 : 5) ? "#f07172" : "#eef1f5")
                                         : col === 0 && tribe ? Tr.color(r.key) : col === 0 ? "#eef1f5" : w.ink2
                                    text: col === 0 ? (tribe ? "● " + Tr.name(app.lang, r.key) : r.name)
                                        : col === 1 ? r.games
                                        : col === 2 ? r.avgPlace.toFixed(1)
                                        : col === 3 ? Math.round(r.top4 * 100) + "%"
                                        : r.wins
                                }
                            }
                        }
                        Label {
                            visible: statsTab.rows.length === 0
                            Layout.fillWidth: true; color: w.ink3; font.pixelSize: 12; wrapMode: Text.Wrap
                            text: tx("Ще немає ігор для цього розрізу — дані з'являться після наступних ігор.")
                        }
                    }
                }

                // ---------------- Програма ----------------
                Card {
                    ColumnLayout {
                        width: parent.width
                        spacing: 10
                        ChoiceRow {
                            text: tx("Мова")
                            model: [ { t: tx("Авто (як у системі)"), v: "auto" }, { t: "Українська", v: "uk" }, { t: "English", v: "en" } ]
                            value: app.settings.language || "auto"
                            onActivated: (v) => app.setSetting("language", v)
                        }
                        RowLayout {
                            Layout.fillWidth: true
                            ColumnLayout {
                                Layout.fillWidth: true; spacing: 0
                                Label { text: tx("Оновлення") }
                                Label {
                                    Layout.fillWidth: true; elide: Text.ElideRight; font.pixelSize: 11
                                    text: w.updText(app.update)
                                    color: app.update && app.update.available ? "#e8b64c" : app.update && app.update.state === "error" ? "#f07172" : w.ink3
                                }
                            }
                            Button {
                                readonly property var u: app.update
                                readonly property bool busy: !!u && (u.state === "checking" || u.state === "downloading" || u.state === "installing")
                                readonly property bool canInstall: !!u && u.available && u.supported
                                text: canInstall ? tx("Оновити") : tx("Перевірити")
                                highlighted: canInstall
                                flat: !canInstall
                                enabled: !busy
                                onClicked: app.post(canInstall ? "/update/install" : "/update/check")
                            }
                        }
                        RowLayout {
                            Label { text: tx("Версія"); color: w.ink2; Layout.fillWidth: true }
                            Label { text: app.versionText || "—" }
                        }
                        RowLayout {
                            Label { text: tx("Сторінка проєкту"); color: w.ink2; Layout.fillWidth: true }
                            Label {
                                text: "<a href='https://github.com/JenyaYDN/bg-sim'>GitHub</a>"; textFormat: Text.StyledText
                                linkColor: "#e8b64c"; onLinkActivated: (link) => Qt.openUrlExternally(link)
                                MouseArea { anchors.fill: parent; acceptedButtons: Qt.NoButton; cursorShape: Qt.PointingHandCursor }
                            }
                        }
                        Rectangle { Layout.fillWidth: true; height: 1; color: "#14ffffff" }
                        Label {
                            Layout.fillWidth: true; wrapMode: Text.Wrap; color: w.ink3; font.pixelSize: 12
                            text: tx("Хрестик лише ховає це вікно — прогнози працюють далі. Відкрити його знову або закрити програму — ")
                                  + tx("іконка BG Sim у треї (біля годинника) або ярлик «BG Sim».")
                        }
                        RowLayout {
                            Layout.fillWidth: true
                            Button { text: tx("Сховати вікно"); flat: true; onClicked: w.hide() }
                            Item { Layout.fillWidth: true }
                            Button {
                                text: w.quitAsk ? tx("Точно закрити?") : tx("Закрити програму")
                                highlighted: w.quitAsk
                                Material.accent: "#dc3c3d"
                                onClicked: { if (w.quitAsk) app.quit(); else { w.quitAsk = true; quitReset.restart() } }
                                Timer { id: quitReset; interval: 3000; onTriggered: w.quitAsk = false }
                            }
                        }
                    }
                }
            }
        }
    }

    // a section: rounded raised surface; children are laid out at full width
    component Card: Rectangle {
        default property alias content: body.data
        Layout.fillWidth: true
        implicitHeight: body.implicitHeight + 28
        radius: 12
        color: w.raised
        border.color: "#14ffffff"; border.width: 1
        Item { id: body; x: 14; y: 14; width: parent.width - 28; implicitHeight: childrenRect.height }
    }

    // a setting with a title, an optional one-line hint and a switch on the right
    component SwitchRow: RowLayout {
        id: sr
        property alias text: srTitle.text
        property string hint: ""
        property bool checked: false
        signal toggled(bool value)
        Layout.fillWidth: true
        ColumnLayout {
            Layout.fillWidth: true; spacing: 0
            Label { id: srTitle; Layout.fillWidth: true; elide: Text.ElideRight }
            Label { visible: sr.hint !== ""; text: sr.hint; color: w.ink3; font.pixelSize: 11; Layout.fillWidth: true; elide: Text.ElideRight }
        }
        Switch { checked: sr.checked; onToggled: sr.toggled(checked) }
    }

    // a setting with a drop-down on the right; `value` is the selected entry's v
    component ChoiceRow: RowLayout {
        id: cr
        property alias text: crTitle.text
        property var model: []
        property string value: ""
        signal activated(string value)
        Layout.fillWidth: true
        Label { id: crTitle; Layout.fillWidth: true; elide: Text.ElideRight }
        ComboBox {
            Layout.preferredWidth: 190
            implicitHeight: 40; topInset: 0; bottomInset: 0; font.pixelSize: 13
            model: cr.model; textRole: "t"; valueRole: "v"
            onModelChanged: currentIndex = indexOfValue(cr.value)
            Component.onCompleted: currentIndex = indexOfValue(cr.value)
            onActivated: cr.activated(currentValue)
        }
    }

    // a numeric setting with a spin box on the right
    component NumberRow: RowLayout {
        id: nr
        property alias text: nrTitle.text
        property string hint: ""
        property int from: 0
        property int to: 100
        property int stepSize: 1
        property int value: 0
        signal modified(int value)
        Layout.fillWidth: true
        ColumnLayout {
            Layout.fillWidth: true; spacing: 0
            Label { id: nrTitle; Layout.fillWidth: true; elide: Text.ElideRight }
            Label { visible: nr.hint !== ""; text: nr.hint; color: w.ink3; font.pixelSize: 11 }
        }
        SpinBox {
            implicitHeight: 40; implicitWidth: 140; topInset: 0; bottomInset: 0; font.pixelSize: 13
            from: nr.from; to: nr.to; stepSize: nr.stepSize; value: nr.value
            onValueModified: nr.modified(value)
        }
    }

    // a title-bar button (minimize / close) for the custom frame
    component TitleButton: Rectangle {
        id: tb
        property string glyph: ""
        property bool danger: false
        signal clicked()
        width: 32; height: 28; radius: 6
        color: ma.containsMouse ? (danger ? "#dc3c3d" : "#2a3038") : "transparent"
        Text {
            anchors.centerIn: parent; text: tb.glyph; font.pixelSize: 13
            color: ma.containsMouse && tb.danger ? "#ffffff" : w.ink2
        }
        MouseArea { id: ma; anchors.fill: parent; hoverEnabled: true; onClicked: tb.clicked() }
    }
}
