## v0.5.0 — Duos boards, reliability and security

**English**
- **Security and reliability review**: an audit of the app, the updater and the combat engine, with fixes. Updating is recommended.
- **Updates**: a downloaded update must pass its checksum, and if installing it fails halfway, the previous version is put back.
- **History and settings**: a damaged line no longer hides the rest of your game history; settings are saved safely; a failed save no longer stops BG Sim.
- **Combat engine**: fixes for Deathstrider and golden Monstrous Macaw, stricter checks of its input, faster simulations on simple boards.
- **Duos**: the prediction shows whether both teams' boards are exact (⇄ 4/4) or partly taken from an earlier combat; places in hero pick are coloured for 1–4.
- **Prediction panel**: cleaner damage line (a direction with no damage is hidden), "chance was" on one line.
- **Rating**: a rating change is no longer credited to a friendly or Duos game played after a ranked one.
- **Linux, optional**: `hsmem` reads the rating and lobby types from the game's memory, read-only (source only; see README).

**Українська**
- **Перевірка безпеки й надійності**: аудит програми, оновлювача й рушія боїв з виправленнями. Рекомендовано оновитися.
- **Оновлення**: завантажене оновлення має пройти перевірку контрольної суми, а якщо встановлення зірветься посередині — повертається попередня версія.
- **Історія й налаштування**: пошкоджений рядок більше не ховає решту історії ігор; налаштування зберігаються надійно; помилка збереження більше не зупиняє BG Sim.
- **Рушій боїв**: виправлено Deathstrider і золотого Monstrous Macaw, суворіша перевірка вхідних даних, швидші симуляції на простих столах.
- **Duos**: прогноз показує, чи обидва столи команд точні (⇄ 4/4), чи частково взяті з попереднього бою; місця у виборі героя забарвлюються для 1–4.
- **Панель прогнозу**: чистіший рядок шкоди (напрям без шкоди прихований), «шанс був» в один рядок.
- **Рейтинг**: зміна рейтингу більше не приписується дружній чи Duos-грі, зіграній після рангової.
- **Linux, необов'язково**: `hsmem` читає рейтинг і типи лобі з пам'яті гри, лише читання (тільки код; див. README).

## v0.4.0 — opponent boards, average places

**English**
- **Opponent board on hover**: point the mouse at an opponent's hero in the game's hero list (left) and BG Sim shows the board you met in your last combat against them — minions with attack / health and keywords, their tavern tier, how many turns ago and how the fight went. On/off: Settings → Panels → «Opponent board».
- **Hero pick**: the average place you (or all players, with community statistics) finished with each offered hero, above its portrait.
- **Lobby types**: the column of the lobby's minion types now also shows the average place when you played each type.
- To know where the mouse is, BG Sim reads only the pointer position (Windows: `GetCursorPos`; Linux: X11 `XQueryPointer`) — nothing is clicked or changed.

**Українська**
- **Стіл суперника при наведенні**: наведи мишку на героя суперника у списку героїв гри (зліва) — BG Sim покаже його стіл з вашого останнього бою: істоти з атакою / здоров'ям і ключовими словами, рівень таверни, скільки ходів тому і чим закінчився бій. Увімкнути/вимкнути: Налаштування → Панелі → «Стіл суперника».
- **Вибір героя**: над кожним запропонованим героєм — середнє місце, з яким ти (або всі гравці, зі спільною статистикою) ним закінчував.
- **Типи лобі**: стовпчик типів тепер показує й середнє місце, коли ти грав кожним типом.
- Щоб знати, де мишка, BG Sim читає лише позицію курсора (Windows: `GetCursorPos`; Linux: X11 `XQueryPointer`) — нічого не натискає й не змінює.

## v0.3.0 — lobby types, statistics, community statistics

**English**
- **Lobby minion types**: BG Sim works out the five minion types of the lobby during the game and shows them in a small column next to the game's hero list (Settings → Panels).
- New **Statistics** tab: your average place, top-4 and wins by hero, by lobby type and by the type you played.
- **Community statistics (optional)**: on the first start BG Sim asks once whether to share anonymous game statistics. If you agree, after each game it sends hero, place, lobby types, rating rounded to a 1000 bracket and how its predictions did — no BattleTag, account or names. In return you can see the statistics of all players («Whose statistics: all players»). You can switch it off any time (Settings → Statistics). Details: README → Privacy.
- The statistics server's source is in `server/` (Cloudflare Worker, free plan).

**Українська**
- **Типи істот лобі**: BG Sim визначає п'ять типів лобі під час гри й показує їх маленьким стовпчиком біля списку героїв (Налаштування → Панелі).
- Нова вкладка **«Статистика»**: середнє місце, топ-4 і перемоги за героями, за типами лобі та за типом, яким ти грав.
- **Спільна статистика (за бажанням)**: при першому запуску BG Sim один раз питає, чи ділитися анонімною статистикою. Якщо погодитись, після кожної гри надсилається герой, місце, типи лобі, рейтинг з точністю до тисячі та точність прогнозів — без BattleTag, акаунта та імен. Натомість видно статистику всіх гравців («Чия статистика: усіх гравців»). Вимкнути можна будь-коли (Налаштування → Статистика). Деталі: README → Приватність.
- Код сервера статистики — у `server/` (Cloudflare Worker, безкоштовний план).

## v0.2.3 — reliability fixes

**English**
- **Fix:** if Hearthstone closed or crashed in the middle of a game, BG Sim kept showing "in game" (the log ends without a game-over). It now notices that Hearthstone is no longer running and leaves the game.
- **Fix:** a stuck simulation could leave the prediction "simulating" for the rest of the game; the engine is now stopped after its time budget.
- **Fix:** with a non-English game client, card names split across two log reads could be garbled.
- Game history is saved safely (a crash while saving can no longer empty it).
- No rating reads while Hearthstone is closed, fewer background checks.

**Українська**
- **Виправлено:** якщо Hearthstone закрився або впав посеред гри, BG Sim далі показував «у грі» (лог обривається без кінця гри). Тепер BG Sim бачить, що гра закрита, і виходить з гри.
- **Виправлено:** зависла симуляція могла лишати прогноз у стані «симуляція» до кінця гри; тепер рушій зупиняється після ліміту часу.
- **Виправлено:** з неанглійським клієнтом гри назви карт на межі двох читань логу могли ламатися.
- Історія ігор зберігається надійно (збій під час запису більше не може її стерти).
- Рейтинг не зчитується, поки Hearthstone закритий; менше фонових перевірок.

## v0.2.2 — in-app updates, prediction bar above the opponent

**English**
- **Update button**: BG Sim checks GitHub for a new release and installs it from Settings → App (or the tray menu). The download is verified (SHA-256) and BG Sim restarts by itself. From this version on, future updates need just one click.
- New compact **prediction bar** at the top centre, above the opponent's portrait: win · tie · loss, average damage both ways, lethal odds. The big panel is still available (Settings → Panels → Prediction style).
- After a combat the prediction stays and shows the actual result, how likely it was, and dots for this game's earlier combats.
- The Buffs panel sits in the bottom-right corner by default and shows only buffs that matter for your board (e.g. Blood Gems only with Quilboar).
- **Fix:** the rating OCR could read an extra digit (471 → 4171).

**Українська**
- **Кнопка «Оновити»**: BG Sim сам перевіряє новий реліз на GitHub і встановлює його з Налаштування → Програма (або з меню в треї). Завантаження перевіряється (SHA-256), BG Sim перезапускається сам. Наступні оновлення — в один клік.
- Нова компактна **смуга прогнозу** зверху по центру, над портретом суперника: перемога · нічия · поразка, середня шкода, шанс леталу. Велика панель лишилась (Налаштування → Панелі → Вигляд прогнозу).
- Після бою прогноз не зникає: показує фактичний результат, яким був шанс, і крапки попередніх боїв цієї гри.
- Панель бафів за замовчуванням у правому нижньому куті й показує лише бафи, що стосуються твоїх міньйонів (наприклад, самоцвіти — лише коли є свині).
- **Виправлено:** OCR рейтингу міг прочитати зайву цифру (471 → 4171).

## v0.2.1 — new look, English UI, buff panel

**English**
- **Fix:** the settings window did not open in v0.1.0 / v0.2.0 (a syntax error in the shipped `ControlWindow.qml`).
- New design: dark panels with a clear hierarchy, a win/tie/loss bar, damage range plots, lethal and result chips.
- Settings window split into tabs (Status · Panels · Simulation · App) with switches and short hints.
- **English UI** — Settings → App → Language (Auto follows the system language).
- New **Buffs** panel: Tavern spell bonus, Blood Gems, free refreshes, Undead Attack, Elemental/Pirate buffs, Beetles, Automatons and more — only what is above the base value.
- More combat effects: hero powers of Jim Raynor (Battlecruiser upgrades), Artanis, Kerrigan, Sneed, Rokara, Rakanishu; Start of Combat Tavern spells; cards that returned to the pool.
- Linux (KDE Wayland): the BG Sim icon is shown in the title bar and the task bar instead of the Qt logo.
- Windows: the settings window has its own dark title bar (no white system frame).

**Українська**
- **Виправлено:** у v0.1.0 / v0.2.0 не відкривалося вікно налаштувань.
- Новий дизайн панелей, вікно налаштувань із вкладками, **англійська мова** інтерфейсу (Налаштування → Програма → Мова).
- Нова панель **«Бафи»**: заклинання таверни, самоцвіти, безкоштовні реролли, атака нежиті та інше.
- Більше бойових ефектів (сили героїв Jim Raynor, Artanis, Kerrigan, Sneed, Rokara, Rakanishu; заклинання зі Start of Combat).
- Linux (KDE Wayland): іконка BG Sim у заголовку вікна й на панелі задач.
- Windows: власна темна верхня панель вікна налаштувань (без білої системної рамки).

## v0.2.0 — Timewarped Tavern season 2 (BG37)

**English**
- New **Resilient** keyword: minions take half damage when attacked (rounded up). Resilient is also a Bonus Keyword now.
- New Deity **N'Zoth** (falls asleep on death and reawakens after 3 more friendly Aberrations die); Deity (X) death counts are read per Deity.
- ~50 new BG37 combat cards: Prototype Builder / Ancestral Automaton, Hammer Hero, Timewarped Hardlight, Mecherel, Bubblebot, Defense Mechanism, Merciless Warden, Vindictive Preacher, Underrot Infestor, Saronite Colossus, Shackled Shade, Timewarped Sergeant, Phalanx, Amalgadon, Spawn of N'Zoth, Eye of Go'rath, Cage Gnawer, Nightmare, Replicator, and more.
- Cards that returned to the pool: Auto Assembler (incl. magnetized modules), Kangor's Apprentice, Deflect-o-Bot, Monstrous Macaw, Mantid Queen, Peggy Sturdybone, Catacomb Crasher, Thundering Abomination, Fire-forged Evoker, Bloodsnout Warlord, Manasaber, Three Lil' Quilboar and others.
- Hero powers: Jim Raynor's Battlecruiser upgrades, Artanis' Protoss and Kerrigan's Zerg minions, Sneed's Shredder and Replicate, Rokara, Rakanishu's Tavern Lighting, Bru'kan's Earth.
- Start of Combat Tavern spells: Upper Hand, Sharing is Caring, Brood of Nozdormu.
- Duos-only cards are not supported yet.

**Українська**
- Нове ключове слово **Resilient**: міньйон отримує половину шкоди, коли його атакують (з округленням вгору). Тепер це також бонусне ключове слово.
- Нове божество **N'Zoth** (після смерті засинає і прокидається після ще 3 смертей Aberration); лічильник Deity (X) читається для кожного божества.
- ~50 нових бойових карт BG37, карти, що повернулися в пул (зокрема Auto Assembler), сили героїв Jim Raynor, Artanis, Kerrigan, Sneed, Rokara, Rakanishu, Bru'kan, таверн-заклинання зі Start of Combat.
- Карти лише для Duos поки не підтримуються.

**Downloads / Завантаження**
- **Windows 10/11**: [BG-Sim-setup.exe]({{REPO}}/releases/download/{{TAG}}/BG-Sim-setup.exe) (installer / інсталятор) or [BG-Sim-windows-x64.zip]({{REPO}}/releases/download/{{TAG}}/BG-Sim-windows-x64.zip). Guide: [English]({{REPO}}/blob/main/INSTALL-Windows.md) · [Українська]({{REPO}}/blob/main/INSTALL-Windows.uk.md)
- **Linux x64**: [bg-sim-linux-x64.tar.gz]({{REPO}}/releases/download/{{TAG}}/bg-sim-linux-x64.tar.gz). Guide: [English]({{REPO}}/blob/main/INSTALL-Linux.md) · [Українська]({{REPO}}/blob/main/INSTALL-Linux.uk.md)

Restart Hearthstone after installing. / Після встановлення перезапусти Hearthstone.
