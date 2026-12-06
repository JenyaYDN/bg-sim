// BG Sim UI: click-through overlay panels (prediction, rating/history, buffs), a layout editor,
// and a normal control window (status, settings, quit).
// `curl -X POST 127.0.0.1:8787/ui/edit` toggles the layout editor, `/ui/show` brings the control window back.
import QtQuick
import "i18n.js" as I
import QtQuick.Window

QtObject {
    id: app
    readonly property string api: "http://127.0.0.1:8787"
    // Wayland app_id = <reversed domain>.<qml binary name> → "bgsim.qml6" (or "bgsim.qml"); KDE/GNOME take the taskbar
    // icon from the desktop file with that name (install.sh writes it). Must be set before any window is shown.
    readonly property bool _appId: (Qt.application.domain = "bgsim", true)
    readonly property int scrW: Qt.application.screens.length ? Qt.application.screens[0].width : 1920
    readonly property int scrH: Qt.application.screens.length ? Qt.application.screens[0].height : 1080

    // UI language: settings.language "auto" | "uk" | "en"; "auto" follows the system locale
    readonly property string lang: I.resolve(settings.language || "auto", Qt.locale().name)
    function tx(s) { return I.tx(lang, s) }
    property var st: null
    property var update: null      // /update: { current, latest, available, supported, state, progress, error }
    property var stats: null
    property bool online: false
    property bool edit: false
    property int lastEditSeq: -1
    property int lastShowSeq: -1
    property bool layoutLoaded: false
    // panels only while Hearthstone (or BG Sim itself) is the active window — the daemon reports Hearthstone as hsActive
    // (Windows: wincap fg; Linux: xprop _NET_ACTIVE_WINDOW); our own focused window counts via Qt.application.state
    readonly property bool panelsAllowed: !settings.panelsOnlyWhenHsActive || !st || st.hsActive !== false
                                          || Qt.application.state === Qt.ApplicationActive
    property var ratingSources: ["ocr", "hsmem", "off"]  // what this platform supports (Windows: ocr, off)
    property string versionText: ""  // "v0.1" (from the daemon: package.json)

    function showControl() { app.control.show(); app.control.raise(); app.control.requestActivate() }

    // tray icon (TrayIcon.qml); created dynamically so that a missing Qt.labs.platform module only loses the tray
    property var tray: null
    Component.onCompleted: {
        var c = Qt.createComponent("TrayIcon.qml")
        if (c.status === Component.Ready) tray = c.createObject(app, { app: app })
        else console.warn("[bg-sim] no tray icon: " + c.errorString())
    }
    property var settings: ({ showPrediction: true, showStats: true, showBuffs: true, showTribes: true, showHeroPick: true, predStyle: "bar", language: "auto", statsView: "auto", useNative: true, threads: 6, maxSims: 200000, ratingSource: "ocr" })

    // layout (logical px from the top-left screen corner; s = scale)
    property real predX: 20;  property real predY: 240; property real predS: 1
    property real statsX: scrW - 320; property real statsY: 90; property real statsS: 1
    // compact prediction bar (predStyle "bar"): top centre above the opponent until moved
    property real barX: 0; property real barY: 0; property real barS: 1; property bool barCustom: false
    readonly property bool useBar: (settings.predStyle || "bar") === "bar"
    property real buffsX: 20; property real buffsY: 160; property real buffsS: 1
    property bool buffsCustom: false   // false: the buffs strip sits in the bottom-right corner
    property real tribesX: 16; property real tribesY: 150; property real tribesS: 1
    property bool tribesCustom: false  // false: left of the game's hero leaderboard, level with its top
    property real heroX: 0; property real heroY: 0; property real heroS: 1
    property bool heroCustom: false    // false: the badges sit above the game's hero portraits
    // the game draws a centred 16:9 board: its left edge on wider screens
    readonly property real boardLeft: Math.max(0, (scrW - scrH * 16 / 9) / 2)
    // hero pick: centre-to-centre distance of the hero portraits (a share of the 16:9 board width)
    readonly property real heroGap: Math.round(scrH * 16 / 9 * 0.179)   // measured 1080p: plates at 454/799/1143/1484

    // keep a panel fully on screen (a layout saved on a bigger / unscaled screen may point outside this one)
    function cx(x, w) { return Math.max(0, Math.min(x, scrW - w)) }
    function cy(y, h) { return Math.max(0, Math.min(y, scrH - h)) }

    function defaults() {
        predX = 20; predY = 240; predS = 1
        statsX = scrW - 320; statsY = 90; statsS = 1
        buffsX = 20; buffsY = 160; buffsS = 1; buffsCustom = false
        tribesX = 16; tribesY = 150; tribesS = 1; tribesCustom = false
        heroX = 0; heroY = 0; heroS = 1; heroCustom = false
        barX = 0; barY = 0; barS = 1; barCustom = false
    }
    function layoutJson() {
        const l = { pred: { x: predX, y: predY, s: predS }, stats: { x: statsX, y: statsY, s: statsS } }
        if (tribesCustom) l.tribes = { x: tribesX, y: tribesY, s: tribesS }
        if (heroCustom) l.heropick = { x: heroX, y: heroY, s: heroS }
        if (buffsCustom) l.buffs = { x: buffsX, y: buffsY, s: buffsS }
        if (barCustom) l.bar = { x: barX, y: barY, s: barS }
        return l
    }
    function applyLayout(l) {
        if (!l) return
        if (l.pred) { predX = l.pred.x; predY = l.pred.y; predS = l.pred.s || 1 }
        if (l.stats) { statsX = l.stats.x; statsY = l.stats.y; statsS = l.stats.s || 1 }
        if (l.buffs) { buffsX = l.buffs.x; buffsY = l.buffs.y; buffsS = l.buffs.s || 1; buffsCustom = true }
        if (l.bar) { barX = l.bar.x; barY = l.bar.y; barS = l.bar.s || 1; barCustom = true }
        if (l.tribes) { tribesX = l.tribes.x; tribesY = l.tribes.y; tribesS = l.tribes.s || 1; tribesCustom = true }
        if (l.heropick) { heroX = l.heropick.x; heroY = l.heropick.y; heroS = l.heropick.s || 1; heroCustom = true }
    }
    function post(path, body) {
        var x = new XMLHttpRequest()
        x.open("POST", api + path)
        x.setRequestHeader("Content-Type", "application/json")
        x.send(body === undefined ? "" : JSON.stringify(body))
        return x
    }
    function save() { post("/ui", layoutJson()) }
    function get(path, cb) {
        var x = new XMLHttpRequest()
        x.onreadystatechange = function () {
            if (x.readyState !== XMLHttpRequest.DONE) return
            if (x.status === 200) { try { cb(JSON.parse(x.responseText)) } catch (e) {} }
            else if (path === "/state") app.online = false
        }
        x.open("GET", api + path)
        x.send()
    }
    function setEdit(on) {
        if (edit && !on) save()
        edit = on
    }
    function setSetting(key, value) {
        var s = Object.assign({}, settings)
        s[key] = value
        settings = s
        var patch = {}; patch[key] = value
        post("/settings", patch)
    }
    function quit() {
        if (edit) save()
        var x = post("/quit")
        x.onreadystatechange = function () { if (x.readyState === XMLHttpRequest.DONE) Qt.quit() }
        quitFallback.start()
    }
    property Timer quitFallback: Timer { interval: 1500; onTriggered: Qt.quit() }

    property Timer pollState: Timer {
        interval: 250; running: true; repeat: true; triggeredOnStart: true
        onTriggered: app.get("/state", function (j) { app.st = j; app.online = true })
    }
    // leaderboard hover: only polled while in a game (the daemon reads the pointer only then, too)
    property var hover: null
    property Timer pollHover: Timer {
        interval: 60; repeat: true
        running: app.online && !!app.st && app.st.inGame && app.settings.showPeek !== false && !app.edit
        onRunningChanged: if (!running) app.hover = null
        onTriggered: app.get("/hover", function (j) { app.hover = j.hover || null })
    }
    property Timer pollSlow: Timer {
        interval: 1000; running: true; repeat: true; triggeredOnStart: true
        onTriggered: {
            app.get("/stats", function (j) { app.stats = j })
            app.get("/update", function (j) { app.update = j })
            app.get("/ui", function (j) {
                if (j.settings) app.settings = j.settings
                if (j.ratingSources) app.ratingSources = j.ratingSources
                if (j.version) app.versionText = j.version
                if (!app.layoutLoaded) { app.applyLayout(j.layout); app.layoutLoaded = true; app.lastEditSeq = j.editSeq; app.lastShowSeq = j.showSeq; return }
                if (j.editSeq !== app.lastEditSeq) { app.lastEditSeq = j.editSeq; app.setEdit(!app.edit) }
                if (j.showSeq !== app.lastShowSeq) { app.lastShowSeq = j.showSeq; app.showControl() }
            })
        }
    }

    // ---- overlay panels ----
    property PanelWindow predWin: PanelWindow {
        scopeName: "bg-sim-prediction"
        visible: !app.useBar && ((app.settings.showPrediction && app.panelsAllowed) || app.edit)
        px: app.cx(app.predX, width); py: app.cy(app.predY, height); s: app.predS
        PredictionPanel { k: app.predS; lang: app.lang; st: app.st; online: app.online; forceShow: app.edit }
    }
    // clickable (click = Session <-> Last 10). The whole window disappears during combat so it never eats clicks then.
    property PanelWindow statsWin: PanelWindow {
        scopeName: "bg-sim-stats"
        clickable: true
        visible: app.edit || (app.settings.showStats && app.panelsAllowed && app.online && !!app.stats && !app.stats.inCombat)
        px: app.cx(app.statsX, width); py: app.cy(app.statsY, height); s: app.statsS
        StatsPanel {
            k: app.statsS; lang: app.lang; st: app.stats; online: app.online; forceShow: app.edit; view: app.settings.statsView || "auto"
            onToggleRequested: (showingSession) => app.setSetting("statsView", showingSession ? "last10" : "session")
        }
    }

    // compact prediction: one row in the dark band above the opponent's portrait
    property PanelWindow barWin: PanelWindow {
        scopeName: "bg-sim-prediction-bar"
        visible: app.useBar && ((app.settings.showPrediction && app.panelsAllowed) || app.edit)
        px: app.barCustom ? app.cx(app.barX, width) : Math.max(0, Math.round((app.scrW - width) / 2))
        py: app.barCustom ? app.cy(app.barY, height) : Math.round(4 * app.scrH / 1080); s: app.barS
        PredictionBar { k: app.barS; lang: app.lang; st: app.st; online: app.online; forceShow: app.edit }
    }

    // player-wide buffs (Tavern spells, Blood Gems, free refreshes, ...): click-through, shown all game long
    property PanelWindow buffsWin: PanelWindow {
        scopeName: "bg-sim-buffs"
        visible: app.edit || (app.settings.showBuffs !== false && app.panelsAllowed && app.online && !!app.st && app.st.inGame && !!app.st.buffs)
        // until moved in the editor it sits in the bottom-right corner, above the game's settings button
        px: app.buffsCustom ? app.cx(app.buffsX, width) : Math.max(0, app.scrW - width - 24)
        py: app.buffsCustom ? app.cy(app.buffsY, height) : Math.max(0, app.scrH - height - Math.round(90 * app.scrH / 1080)); s: app.buffsS
        BuffsPanel { k: app.buffsS; lang: app.lang; st: app.st; online: app.online; forceShow: app.edit }
    }

    // the lobby's minion types: click-through, shown all game long
    property PanelWindow tribesWin: PanelWindow {
        scopeName: "bg-sim-tribes"
        visible: app.edit || (app.settings.showTribes !== false && app.panelsAllowed && app.online && !!app.st && app.st.inGame && !!app.st.tribes)
        // default: in the dark strip left of the leaderboard (it starts ~230 px from the board's edge at 1080 p), level with its top
        px: app.tribesCustom ? app.cx(app.tribesX, width) : Math.round(app.boardLeft + 14 * app.scrH / 1080)
        py: app.tribesCustom ? app.cy(app.tribesY, height) : Math.round(170 * app.scrH / 1080); s: app.tribesS
        TribesPanel { k: app.tribesS; lang: app.lang; st: app.st; online: app.online; forceShow: app.edit }
    }

    // hero pick: average place above each offered hero (only while the pick is open)
    property PanelWindow heroWin: PanelWindow {
        scopeName: "bg-sim-heropick"
        visible: app.edit || (app.settings.showHeroPick !== false && app.panelsAllowed && app.online && !!app.st && app.st.inGame && !!app.st.heroChoice)
        // default: centred, in the band above the portraits
        px: app.heroCustom ? app.cx(app.heroX, width) : Math.max(0, Math.round((app.scrW - width) / 2 + 9 * app.scrH / 1080))
        py: app.heroCustom ? app.cy(app.heroY, height) : Math.round(240 * app.scrH / 1080); s: app.heroS
        HeroPickPanel { k: app.heroS; lang: app.lang; st: app.st; online: app.online; forceShow: app.edit; gap: app.heroGap }
    }

    // pointer on an opponent's hero icon in the game's leaderboard: the board I last fought, right of the icon
    property PanelWindow peekWin: PanelWindow {
        scopeName: "bg-sim-peek"
        visible: !!app.hover && app.panelsAllowed && app.settings.showPeek !== false
        readonly property real kk: app.scrH / 1080
        px: Math.round(app.boardLeft + 368 * kk)
        py: app.hover ? app.cy(Math.round((160 + 94 * (app.hover.place - 1) + 47) * kk - height / 2), height) : 0
        PeekPanel { k: Math.max(0.8, app.scrH / 1080); lang: app.lang; hover: app.hover }
    }

    // ---- layout editor: full-screen, takes input only while editing ----
    property Window editWin: EditorWindow {
        visible: app.edit

        Item {
            anchors.fill: parent
            focus: true
            Keys.onEscapePressed: app.setEdit(false)

            EditFrame {
                visible: app.settings.showPrediction && app.useBar
                label: tx("Прогноз бою")
                fx: app.barWin.px; fy: app.barWin.py; fs: app.barS
                baseW: app.barWin.panel ? app.barWin.panel.width / app.barS : 420
                baseH: app.barWin.panel ? app.barWin.panel.height / app.barS : 48
                onMoved: (x, y) => { app.barX = x; app.barY = y; app.barCustom = true }
                onScaled: (s) => { app.barS = s; if (!app.barCustom) { app.barX = app.barWin.px; app.barY = app.barWin.py; app.barCustom = true } }
            }
            EditFrame {
                visible: app.settings.showPrediction && !app.useBar
                label: tx("Прогноз бою")
                fx: app.cx(app.predX, width); fy: app.cy(app.predY, height); fs: app.predS
                baseW: app.predWin.panel ? app.predWin.panel.width / app.predS : 340
                baseH: app.predWin.panel ? app.predWin.panel.height / app.predS : 200
                onMoved: (x, y) => { app.predX = x; app.predY = y }
                onScaled: (s) => app.predS = s
            }
            EditFrame {
                visible: app.settings.showStats
                label: tx("Рейтинг та історія")
                fx: app.cx(app.statsX, width); fy: app.cy(app.statsY, height); fs: app.statsS
                baseW: app.statsWin.panel ? app.statsWin.panel.width / app.statsS : 300
                baseH: app.statsWin.panel ? app.statsWin.panel.height / app.statsS : 300
                onMoved: (x, y) => { app.statsX = x; app.statsY = y }
                onScaled: (s) => app.statsS = s
            }

            EditFrame {
                visible: app.settings.showBuffs !== false
                label: tx("Бафи")
                fx: app.buffsWin.px; fy: app.buffsWin.py; fs: app.buffsS
                baseW: app.buffsWin.panel ? app.buffsWin.panel.width / app.buffsS : 300
                baseH: app.buffsWin.panel ? app.buffsWin.panel.height / app.buffsS : 50
                onMoved: (x, y) => { app.buffsX = x; app.buffsY = y; app.buffsCustom = true }
                onScaled: (s) => { app.buffsS = s; if (!app.buffsCustom) { app.buffsX = app.buffsWin.px; app.buffsY = app.buffsWin.py; app.buffsCustom = true } }
            }

            EditFrame {
                visible: app.settings.showTribes !== false
                label: tx("Типи лобі")
                fx: app.tribesWin.px; fy: app.tribesWin.py; fs: app.tribesS
                baseW: app.tribesWin.panel ? app.tribesWin.panel.width / app.tribesS : 130
                baseH: app.tribesWin.panel ? app.tribesWin.panel.height / app.tribesS : 180
                onMoved: (x, y) => { app.tribesX = x; app.tribesY = y; app.tribesCustom = true }
                onScaled: (s) => { app.tribesS = s; if (!app.tribesCustom) { app.tribesX = app.tribesWin.px; app.tribesY = app.tribesWin.py; app.tribesCustom = true } }
            }

            EditFrame {
                visible: app.settings.showHeroPick !== false
                label: tx("Вибір героя")
                fx: app.heroWin.px; fy: app.heroWin.py; fs: app.heroS
                baseW: app.heroWin.panel ? app.heroWin.panel.width / app.heroS : 1000
                baseH: app.heroWin.panel ? app.heroWin.panel.height / app.heroS : 60
                onMoved: (x, y) => { app.heroX = x; app.heroY = y; app.heroCustom = true }
                onScaled: (s) => { app.heroS = s; if (!app.heroCustom) { app.heroX = app.heroWin.px; app.heroY = app.heroWin.py; app.heroCustom = true } }
            }

            Rectangle {
                anchors.horizontalCenter: parent.horizontalCenter
                y: 24
                width: bar.implicitWidth + 24; height: bar.implicitHeight + 16
                radius: 10; color: "#f20f1318"; border.color: "#60ffffff"
                Row {
                    id: bar; anchors.centerIn: parent; spacing: 12
                    Text { anchors.verticalCenter: parent.verticalCenter; color: "#cbd5e1"; font.pixelSize: 13
                           text: tx("Перетягуй панелі · кут або коліщатко — розмір · Esc — вийти") }
                    PanelButton { text: tx("Скинути"); onClicked: app.defaults() }
                    PanelButton { text: tx("Готово"); primary: true; onClicked: app.setEdit(false) }
                }
            }
        }
    }

    // ---- first start after installing / updating: ask once whether to share anonymous statistics ----
    // shown only once the daemon's settings are loaded (shareAsked === false there, not the QML defaults)
    property bool consentDone: false
    property var consent: null
    property Timer consentCheck: Timer {
        interval: 1500; running: app.layoutLoaded && !app.consentDone; repeat: true
        onTriggered: {
            if (app.settings.shareAsked !== false) { app.consentDone = true; return }
            if (app.consent) return
            const c = Qt.createComponent("ConsentWindow.qml")
            if (c.status !== Component.Ready) { console.warn("[bg-sim] consent window: " + c.errorString()); app.consentDone = true; return }
            app.consent = c.createObject(app, { app: app })
            app.consent.answered.connect(function (yes) {
                if (yes) app.setSetting("shareStats", true)
                app.setSetting("shareAsked", true)
                app.consentDone = true
                const w = app.consent; app.consent = null; w.hide(); w.destroy()
            })
            app.consent.show(); app.consent.raise(); app.consent.requestActivate()
        }
    }

    // ---- normal desktop window: status, settings, quit ----
    property ControlWindow control: ControlWindow { app: app }
}
