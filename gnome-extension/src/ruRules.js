// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 zickrian

// Isle in Russian: each line Isle shows is looked up as it is set on a label, while the session's language is
// Russian (LANG / LC_MESSAGES ru…, or ISLE_LANG=ru). Whole lines first, then a known start ("Updated 14:32"), then
// lines made only of dates' words. Made from the Windows build's ru.rs, with GNOME's own lines added.

const LINES = new Map([
["Transfers",
"Передачи"
],
["No transfers yet",
"Передач пока нет"
],
["Send a file from the Files tab, or share one from your phone",
"Отправьте файл со вкладки «Файлы» или поделитесь им с телефона"
],
["Not sent",
"Не отправлено"
],
["Not received",
"Не получено"
],
["Sent",
"Отправлено"
],
["Show in folder",
"Показать в папке"
],
["As the system",
"Как в системе"
],
["As the session, or your choice; Settings show it when opened again",
"Как в системе или на ваш выбор; окно настроек покажет его при следующем открытии"
],
[
"A button in the open island to take a screenshot",
"Кнопка в открытом острове для снимка экрана"
],
[
"A colour of your own",
"Свой цвет"
],
[
"A device’s battery low, at 20, 10 and 5%",
"Низкий заряд устройства: 20, 10 и 5%"
],
[
"A list of things to do",
"Список дел"
],
[
"A little room between the closed island and the windows below",
"Немного места между закрытым островом и окнами под ним"
],
[
"A notch-style island for GNOME. © 2026 zickrian, free software under the GPL.",
"Остров в стиле выреза для GNOME. © 2026 zickrian, свободная программа под GPL."
],
[
"A screenshot button in the open island, beside the AI sparkle",
"Кнопка снимка экрана в открытом острове, рядом с ✦ ИИ"
],
[
"A small tab",
"Маленькая вкладка"
],
[
"AI Agents",
"ИИ-агенты"
],
[
"AI Assistant",
"ИИ-ассистент"
],
[
"AI Usage",
"Лимиты ИИ"
],
[
"AI to answer",
"ИИ для ответов"
],
[
"About",
"О программе"
],
[
"About the AI",
"Об ИИ"
],
[
"About the AIs",
"Об ИИ"
],
[
"Accounts",
"Учётные записи"
],
[
"Add",
"Добавить"
],
[
"Add a City",
"Добавить город"
],
[
"Add a City…",
"Добавить город…"
],
[
"Add an app",
"Добавить приложение"
],
[
"Add calendars in Email & accounts",
"Добавьте календари в «Почта и учётные записи»"
],
[
"Add event",
"Добавить событие"
],
[
"Add to Reminders",
"Добавить в напоминания"
],
[
"Add to the Files tab",
"Добавить во вкладку «Файлы»"
],
[
"Added to Files",
"Добавлено в файлы"
],
[
"Added to Reminders",
"Добавлено в напоминания"
],
[
"Added · click to copy, or drag it into any app",
"Добавлено · нажмите, чтобы скопировать, или перетащите в приложение"
],
[
"Adding a to-do…",
"Добавляю задачу…"
],
[
"Adding it to your calendar…",
"Добавляю в календарь…"
],
[
"Add…",
"Добавить…"
],
[
"Agents",
"Агенты"
],
[
"Airplane mode",
"Режим полёта"
],
[
"Alert",
"Оповещение"
],
[
"Alerts",
"Оповещения"
],
[
"Alerts over full-screen apps",
"Оповещения поверх полноэкранных приложений"
],
[
"Alerts show over a video or game, then hide again; off, they wait until it leaves full screen",
"Оповещения показываются поверх видео или игры и снова прячутся; если выключено, ждут выхода из полноэкранного режима"
],
[
"All day",
"Весь день"
],
[
"All displays",
"Все экраны"
],
[
"All done",
"Всё готово"
],
[
"All, in rows",
"Все, строками"
],
[
"All, side by side",
"Все, рядом"
],
[
"Allow",
"Разрешить"
],
[
"Allow calendar access in Privacy & security",
"Разрешите доступ к календарю в «Конфиденциальность и защита»"
],
[
"Allow it here with the code it shows",
"Разрешите здесь по коду, который он показывает"
],
[
"Allow or deny, and when it is done · in Codex, type /hooks once and allow Ondaero",
"Разрешить или запретить, и когда готово · в Codex один раз наберите /hooks и разрешите Ondaero"
],
[
"Allow, deny or always allow, and when it is done",
"Разрешить, запретить или всегда разрешать, и когда готово"
],
[
"Allowed",
"Разрешено"
],
[
"Always",
"Всегда"
],
[
"Always allowed here",
"Здесь всегда разрешено"
],
[
"Amber",
"Янтарный"
],
[
"An extra clock at the left or right end of the bar. Click it to open the calendar",
"Дополнительные часы слева или справа на панели. Нажмите, чтобы открыть календарь"
],
[
"Android phone",
"Телефон Android"
],
[
"Android tablet",
"Планшет Android"
],
[
"Another install of Ondaero is running; wait for it, then try again",
"Уже идёт другая установка Ondaero; дождитесь её и попробуйте снова"
],
[
"Answer",
"Ответить"
],
[
"Answer it from here when it asks",
"Отвечайте отсюда, когда он спрашивает"
],
[
"Answer your coding agents from the island when they ask, and know when they are done. ",
"Отвечайте ИИ-агентам прямо из острова и узнавайте, когда они закончили. "
],
[
"Answers with your own sign-in; Ondaero runs its actions",
"Отвечает через ваш вход; действия выполняет Ondaero"
],
[
"App Usage",
"Экранное время"
],
[
"Apps",
"Приложения"
],
[
"Apps’ notifications in the island, with their buttons, as GNOME shows them",
"Уведомления приложений в острове, с кнопками, как в GNOME"
],
[
"As GNOME",
"Как в GNOME"
],
[
"As Windows",
"Как в Windows"
],
[
"As of",
"На"
],
[
"As system",
"Как в системе"
],
[
"Ask",
"Спросить"
],
[
"Ask again from the mic in the island.",
"Спросите снова через микрофон в острове."
],
[
"Ask again.",
"Спросите снова."
],
[
"Ask anything…",
"Спросите что угодно…"
],
[
"Asked to run it",
"Просит выполнить"
],
[
"Asking",
"Спрашиваю"
],
[
"Asking GitHub",
"Спрашиваю GitHub"
],
[
"Asking to run it…",
"Прошу разрешения запустить…"
],
[
"Asks GitHub once a day; nothing else is sent",
"Раз в день спрашивает GitHub; больше ничего не отправляется"
],
[
"Assistant",
"Ассистент"
],
[
"Assistant colour",
"Цвет ассистента"
],
[
"Attach",
"Прикрепить"
],
[
"Attaching screenshot…",
"Прикрепляю снимок экрана…"
],
[
"Auto-hide",
"Автоскрытие"
],
[
"Auto-start breaks",
"Автостарт перерывов"
],
[
"Auto-start focus",
"Автостарт фокуса"
],
[
"Automatic",
"Автоматически"
],
[
"Back to how Ondaero came; your data stays",
"Как было при установке; ваши данные останутся"
],
[
"Back to the player",
"Назад к плееру"
],
[
"Balanced",
"Сбалансированный"
],
[
"Base (82 MB)",
"Базовая (82 МБ)"
],
[
"Before each event with a time, with Join for a Meet, Zoom or Teams link",
"Перед каждым событием со временем, с кнопкой «Подключиться» для Meet, Zoom или Teams"
],
[
"Behaviour",
"Поведение"
],
[
"Beside a 12-hour clock",
"Рядом с 12-часовыми часами"
],
[
"Beside the 12-hour clock in the island and the top bar",
"Рядом с 12-часовыми часами в острове и на панели"
],
[
"Beside windows",
"Рядом с окнами"
],
[
"Bigger is more accurate, and slower; downloaded once",
"Больше — точнее, но медленнее; скачивается один раз"
],
[
"Black",
"Чёрный"
],
[
"Black top bar beside windows",
"Чёрная панель рядом с окнами"
],
[
"Black, glass, or clear glass that shows what is behind it, blurred",
"Чёрный, стекло или прозрачное стекло с размытием того, что позади"
],
[
"Black, or glass that shows what is behind it, blurred",
"Чёрный или стекло с размытым фоном"
],
[
"Bluetooth battery",
"Заряд Bluetooth"
],
[
"Bluetooth device",
"Bluetooth-устройство"
],
[
"Bluetooth devices and their battery, while one is connected",
"Bluetooth-устройства и их заряд, пока что-то подключено"
],
[
"Bluetooth: none",
"Bluetooth: нет"
],
[
"Bluetooth: off",
"Bluetooth: выкл"
],
[
"Bluetooth: on",
"Bluetooth: вкл"
],
[
"Book",
"Книга"
],
[
"Brain",
"Мозг"
],
[
"Break",
"Перерыв"
],
[
"Break is over",
"Перерыв окончен"
],
[
"Briefly show the new song when the track changes",
"Ненадолго показывать новую песню при смене трека"
],
[
"Briefly show the song when the track changes",
"Кратко показывать песню при смене трека"
],
[
"Brightness",
"Яркость"
],
[
"Built-in Display",
"Встроенный экран"
],
[
"Bull",
"Бык"
],
[
"Bunny",
"Кролик"
],
[
"Business",
"Бизнес"
],
[
"Calendar",
"Календарь"
],
[
"Calendar accounts, including Google Calendar",
"Аккаунты календаря, включая Google Календарь"
],
[
"Calendar and Timer",
"Календарь и таймер"
],
[
"Calendar events",
"События календаря"
],
[
"Calendar for new events",
"Календарь для новых событий"
],
[
"Calendars",
"Календари"
],
[
"Call",
"Звонок"
],
[
"Calls",
"Звонки"
],
[
"Calls in the island",
"Звонки в острове"
],
[
"Camera",
"Камера"
],
[
"Cancel",
"Отмена"
],
[
"Cancelling the reminder…",
"Отменяю напоминание…"
],
[
"Can’t reach the lyrics",
"Не удаётся получить текст песни"
],
[
"Can’t scan? Send the link another way",
"Не сканируется? Отправьте ссылку иначе"
],
[
"Caps Lock",
"Caps Lock"
],
[
"Capsule",
"Капсула"
],
[
"Capture button",
"Кнопка снимка экрана"
],
[
"Cat",
"Кот"
],
[
"Changing the brightness…",
"Меняю яркость…"
],
[
"Changing the volume…",
"Меняю громкость…"
],
[
"Charger connected",
"Зарядка подключена"
],
[
"Charger disconnected",
"Зарядка отключена"
],
[
"Charging",
"Заряжается"
],
[
"Charging and battery",
"Зарядка и батарея"
],
[
"Chat",
"Чат"
],
[
"Check for new versions",
"Проверять новые версии"
],
[
"Check now",
"Проверить сейчас"
],
[
"Check time",
"Проверить время"
],
[
"Check your connection · trying again soon",
"Проверьте подключение · скоро попробую снова"
],
[
"Checking which models your plan includes…",
"Проверяю, какие модели есть в вашем тарифе…"
],
[
"Chime when a focus session or break ends, and for reminders",
"Звук в конце фокуса или перерыва и для напоминаний"
],
[
"Choose",
"Выбрать"
],
[
"Circle",
"Круг"
],
[
"Classic",
"Классика"
],
[
"Claude Code, Codex (ChatGPT) and Antigravity. Install one, sign in, and Ondaero finds it",
"Claude Code, Codex (ChatGPT) и Antigravity. Установите один, войдите, и Ondaero его найдёт"
],
[
"Clear",
"Очистить"
],
[
"Clear Glass",
"Прозрачное стекло"
],
[
"Clear all",
"Очистить всё"
],
[
"Clear app usage",
"Очистить экранное время"
],
[
"Clear app usage?",
"Очистить экранное время?"
],
[
"Clear clipboard history?",
"Очистить историю буфера?"
],
[
"Clear glass: what is behind shows through",
"Прозрачное стекло: видно то, что позади"
],
[
"Clear history",
"Очистить историю"
],
[
"Clear the clipboard history",
"Очистить историю буфера обмена"
],
[
"Clear the conversation now",
"Очистить разговор сейчас"
],
[
"Clear the conversation?",
"Очистить разговор?"
],
[
"Clear…",
"Очистить…"
],
[
"Clipboard",
"Буфер обмена"
],
[
"Clipboard history (Super+V), the files tray and sharing with a phone",
"История буфера (Super+V), лоток файлов и передача на телефон"
],
[
"Clipboard history is off",
"История буфера выключена"
],
[
"Clipboard history, the files tray and sharing with a phone",
"История буфера, лоток файлов и обмен с телефоном"
],
[
"Clock",
"Часы"
],
[
"Clock in the island",
"Часы в острове"
],
[
"Clock in the top bar",
"Часы на панели"
],
[
"Close",
"Закрыть"
],
[
"Close other dialogs, then try again",
"Закройте другие окна и попробуйте снова"
],
[
"Cloud",
"Облако"
],
[
"Code",
"Код"
],
[
"Code to open the Shelf on your phone",
"Код, чтобы открыть Полку на телефоне"
],
[
"Codex (ChatGPT)",
"Codex (ChatGPT)"
],
[
"Colors",
"Цвета"
],
[
"Colour",
"Цвет"
],
[
"Combined use across all processors, and their temperature",
"Общая загрузка всех ядер и их температура"
],
[
"Connect Google Calendar",
"Подключить Google Календарь"
],
[
"Connected",
"Подключено"
],
[
"Connected Bluetooth devices and their battery; its tab shows while one is connected",
"Подключённые Bluetooth-устройства и их заряд; вкладка видна, пока что-то подключено"
],
[
"Controller",
"Геймпад"
],
[
"Controlling the music…",
"Управляю музыкой…"
],
[
"Conversation",
"Разговор"
],
[
"Copied",
"Скопировано"
],
[
"Copied from lately",
"Недавно копировали из"
],
[
"Copied: paste it into the report on GitHub",
"Скопировано: вставьте в отчёт на GitHub"
],
[
"Copies made in it are never kept",
"Копии из него не сохраняются"
],
[
"Copy",
"Копировать"
],
[
"Copy a bug report",
"Скопировать отчёт об ошибке"
],
[
"Copy command",
"Скопировать команду"
],
[
"Copy fix",
"Скопировать исправление"
],
[
"Copy link",
"Копировать ссылку"
],
[
"Copy the command",
"Скопировать команду"
],
[
"Coral",
"Коралловый"
],
[
"Could not delete event",
"Не удалось удалить событие"
],
[
"Could not read the screenshot. Paste it with Ctrl+V instead.",
"Не удалось прочитать снимок экрана. Вставьте его через Ctrl+V."
],
[
"Could not save event",
"Не удалось сохранить событие"
],
[
"Couldn't start sharing",
"Не удалось начать обмен"
],
[
"Couldn’t make the report; try again",
"Не удалось составить отчёт; попробуйте снова"
],
[
"Couldn’t save to Downloads",
"Не удалось сохранить в «Загрузки»"
],
[
"Couldn’t start sharing · is Ondaero’s service running?",
"Не удалось начать передачу · служба Ondaero запущена?"
],
[
"Couldn’t take a screenshot",
"Не удалось сделать снимок экрана"
],
[
"Couldn’t update",
"Не удалось обновить"
],
[
"Created",
"Создано"
],
[
"Custom",
"Свой"
],
[
"Dark",
"Тёмная"
],
[
"Dark frosted glass",
"Тёмное матовое стекло"
],
[
"Date",
"Дата"
],
[
"Date and time",
"Дата и время"
],
[
"Date only",
"Только дата"
],
[
"Date, YYYY-MM-DD",
"Дата, ГГГГ-ММ-ДД"
],
[
"Day",
"День"
],
[
"Day and time",
"День и время"
],
[
"Default",
"По умолчанию"
],
[
"Delete event",
"Удалить событие"
],
[
"Delete reminder",
"Удалить напоминание"
],
[
"Deletes it here and the AI's copy of it",
"Удаляет здесь и копию у ИИ"
],
[
"Deleting…",
"Удаляю…"
],
[
"Denied",
"Запрещено"
],
[
"Deny",
"Запретить"
],
[
"Description",
"Описание"
],
[
"Desktop",
"Рабочий стол"
],
[
"Devices",
"Устройства"
],
[
"Devices connecting, with their battery",
"Подключение устройств и их заряд"
],
[
"Disconnected",
"Отключено"
],
[
"Dismiss",
"Закрыть"
],
[
"Display",
"Экран"
],
[
"Display in use",
"Экран занят"
],
[
"Do Not Disturb",
"Не беспокоить"
],
[
"Do Not Disturb while focusing",
"«Не беспокоить» во время фокуса"
],
[
"Do Not Disturb: new ones wait here; urgent ones still show",
"Не беспокоить: новые ждут здесь, срочные всё равно показываются"
],
[
"Do not disturb is on",
"Режим «Не беспокоить» включён"
],
[
"Do not disturb while focusing",
"Не беспокоить во время фокуса"
],
[
"Do not disturb: new ones wait here",
"Не беспокоить: новые ждут здесь"
],
[
"Documents",
"Документы"
],
[
"Done",
"Готово"
],
[
"Done.",
"Готово."
],
[
"Dots when the camera or microphone is in use",
"Точки, когда работает камера или микрофон"
],
[
"Dots when the camera, microphone or screen sharing is in use",
"Точки, когда работают камера, микрофон или показ экрана"
],
[
"Download",
"Скачать"
],
[
"Download and upload as a graph beside their speeds",
"Загрузка и отдача графиком рядом со скоростью"
],
[
"Download and upload speeds",
"Скорость загрузки и отдачи"
],
[
"Downloading and installing; Settings can be closed",
"Скачивание и установка; настройки можно закрыть"
],
[
"Downloads",
"Загрузки"
],
[
"Downloads can’t be written to",
"В «Загрузки» нельзя записать"
],
[
"Dragging",
"Перетаскивание"
],
[
"Drawn",
"Нарисовано"
],
[
"Drop",
"Отпустить"
],
[
"Drop files here, then drag them into any app",
"Перетащите файлы сюда, потом в любое приложение"
],
[
"Drop to add it",
"Отпустите, чтобы добавить"
],
[
"Drop to keep it on the shelf",
"Отпустите, чтобы оставить на полке"
],
[
"Dropping files here isn’t set up; install Ondaero again to add it",
"Перетаскивание файлов не настроено; переустановите Ondaero"
],
[
"Duplicate",
"Дублировать"
],
[
"Enable",
"Включить"
],
[
"End",
"Конец"
],
[
"End time must be after start time",
"Конец должен быть позже начала"
],
[
"End time, HH:MM",
"Время окончания, ЧЧ:ММ"
],
[
"Ends",
"Конец"
],
[
"English",
"Английский"
],
[
"Error",
"Ошибка"
],
[
"Escape",
"Esc"
],
[
"Event",
"Событие"
],
[
"Event title",
"Название события"
],
[
"Every app’s time recorded so far is removed. This cannot be undone.",
"Всё записанное время приложений будет удалено. Это нельзя отменить."
],
[
"Every option goes back to its default. Your tasks, events, clipboard history and files stay.",
"Все настройки вернутся к исходным. Задачи, события, история буфера и файлы останутся."
],
[
"Everything stays on this computer.",
"Всё остаётся на этом компьютере."
],
[
"Everything you copied goes; pinned items stay",
"Всё скопированное удалится; закреплённое останется"
],
[
"Everything you copied is removed. Pinned items stay.",
"Всё скопированное будет удалено. Закреплённое останется."
],
[
"Extend",
"Расширить"
],
[
"Failed",
"Ошибка"
],
[
"Features, installing and updating",
"Возможности, установка и обновление"
],
[
"Fewer sessions",
"Меньше сессий"
],
[
"File",
"Файл"
],
[
"File Explorer could not show it",
"Проводник не смог это показать"
],
[
"File from phone",
"Файл с телефона"
],
[
"Files",
"Файлы"
],
[
"Files is full",
"Файлы заполнены"
],
[
"Finding your providers’ models…",
"Ищу модели ваших провайдеров…"
],
[
"Finished",
"Завершено"
],
[
"First",
"Первый"
],
[
"Focus",
"Фокус"
],
[
"Focus session done",
"Сессия фокуса завершена"
],
[
"Focus sessions and breaks",
"Сессии фокуса и перерывы"
],
[
"Follow Windows' mode for apps",
"Как режим приложений Windows"
],
[
"Forget every day recorded so far",
"Забыть все записанные дни"
],
[
"Free and open source, under the GNU General Public License",
"Свободная программа с открытым кодом под лицензией GNU GPL"
],
[
"From clear glass to dark smoked glass",
"От прозрачного до тёмного дымчатого стекла"
],
[
"From your phone · on the Shelf",
"С телефона · на Полке"
],
[
"Full · remove a file first",
"Заполнено · сначала уберите файл"
],
[
"Full · remove a file to add another",
"Заполнено · уберите файл, чтобы добавить другой"
],
[
"Fully charged",
"Полностью заряжено"
],
[
"GNOME’s world clocks are not available here",
"Мировые часы GNOME здесь недоступны"
],
[
"Get",
"Получить"
],
[
"Getting ready…",
"Готовлюсь…"
],
[
"Ghost",
"Призрак"
],
[
"Give the event a title",
"Дайте событию название"
],
[
"Glass",
"Стекло"
],
[
"Glow",
"Свечение"
],
[
"Glow colour",
"Цвет свечения"
],
[
"Go",
"Перейти"
],
[
"Go to the call",
"Перейти к звонку"
],
[
"Go to today",
"Перейти к сегодня"
],
[
"Google Calendar",
"Google Календарь"
],
[
"Graphite",
"Графит"
],
[
"Grows only with the notifications there; off, always at its tallest",
"Растёт только с уведомлениями; выкл — всегда максимальной высоты"
],
[
"Help",
"Справка"
],
[
"Hexagon",
"Шестиугольник"
],
[
"Hidden while sharing",
"Скрыто во время показа экрана"
],
[
"Hidden while you share your screen",
"Скрыто, пока вы показываете экран"
],
[
"Hide",
"Скрыть"
],
[
"Hide Ondaero from screen captures",
"Скрывать Ondaero при захвате экрана"
],
[
"Hide after",
"Скрывать через"
],
[
"Hide clipboard history while sharing",
"Скрывать историю буфера при показе экрана"
],
[
"Hide in full screen",
"Скрывать в полноэкранном режиме"
],
[
"Hide lyrics",
"Скрыть текст"
],
[
"Hide the closed island; alerts still show, and pointing at its place brings it back",
"Прятать закрытый остров; оповещения всё равно видны, а наведение на его место возвращает его"
],
[
"Hide the closed island; point at its place to bring it back",
"Скрывать закрытый остров; наведите на его место, чтобы вернуть"
],
[
"Hide the conversation",
"Скрыть разговор"
],
[
"Hide until it plays again",
"Скрыть, пока снова не заиграет"
],
[
"High performance",
"Высокая производительность"
],
[
"Home",
"Главная"
],
[
"Hover delay",
"Задержка наведения"
],
[
"Hovering",
"Наведение"
],
[
"How",
"Как"
],
[
"How can I help?",
"Чем помочь?"
],
[
"How far the closed island hangs below the top bar, in pixels",
"Насколько закрытый остров опущен под панель, в пикселях"
],
[
"How long an app’s notification stays in the island; the pointer on it holds it",
"Сколько уведомление приложения держится в острове; наведение задерживает его"
],
[
"How long the closed island waits with the pointer away",
"Сколько закрытый остров ждёт без указателя"
],
[
"How long the pointer rests before the island opens",
"Сколько ждать указатель, прежде чем остров откроется"
],
[
"How the assistant looks",
"Как выглядит ассистент"
],
[
"How the assistant looks, and the light it brings to the island.",
"Как выглядит ассистент и каким светом подсвечивает остров."
],
[
"How the closed island opens",
"Как открывается закрытый остров"
],
[
"Icon-only tabs",
"Вкладки только значками"
],
[
"Image",
"Изображение"
],
[
"Images",
"Изображения"
],
[
"In milliseconds",
"В миллисекундах"
],
[
"Indonesian",
"Индонезийский"
],
[
"Indonesian or English",
"Индонезийский или английский"
],
[
"Ink",
"Чернила"
],
[
"Install",
"Установить"
],
[
"Install Claude Code, Codex or Antigravity (agy), and sign in",
"Установите Claude Code, Codex или Antigravity (agy) и войдите"
],
[
"Install Claude Code, Codex, Grok, opencode, Pi or Antigravity (agy), and sign in",
"Установите Claude Code, Codex, Grok, opencode, Pi или Antigravity (agy) и войдите"
],
[
"Installed on this PC. Not signed in yet? Run claude in a terminal",
"Установлен на этом ПК. Не вошли? Запустите claude в терминале"
],
[
"Installed on this PC. Not signed in yet? Run codex login in a terminal",
"Установлен на этом ПК. Не вошли? Запустите codex login в терминале"
],
[
"Instrumental",
"Инструментал"
],
[
"Island",
"Остров"
],
[
"Island height",
"Высота острова"
],
[
"Island inside the top bar",
"Остров внутри панели"
],
[
"Ondaero Assistant",
"Ассистент Ondaero"
],
[
"Ondaero Assistant · Click to read more",
"Ассистент Ondaero · Нажмите, чтобы прочитать"
],
[
"Ondaero Calendar",
"Календарь Ondaero"
],
[
"Ondaero Settings",
"Настройки Ondaero"
],
[
"Ondaero asks GitHub once a day",
"Ondaero проверяет GitHub раз в день"
],
[
"Ondaero clock",
"Часы Ondaero"
],
[
"Ondaero couldn’t reach GitHub; check the internet connection",
"Ondaero не достучался до GitHub; проверьте интернет"
],
[
"Ondaero couldn’t take that",
"Ondaero не смог это принять"
],
[
"Ondaero couldn’t write its files; try again",
"Ondaero не смог записать файлы; попробуйте снова"
],
[
"Ondaero isn’t fully installed; install it again, then try this",
"Ondaero установлен не полностью; переустановите и попробуйте снова"
],
[
"Ondaero refused to start it: it was not the command shown",
"Ondaero не стал запускать: это не та команда, что была показана"
],
[
"Ondaero restarted",
"Ondaero перезапущен"
],
[
"Ondaero waits in the notification area, bottom right",
"Ondaero ждёт в области уведомлений справа внизу"
],
[
"Ondaero wants to run this",
"Ondaero хочет выполнить это"
],
[
"Ondaero wants to run this · asks for your password",
"Ondaero хочет запустить это · попросит пароль"
],
[
"Ondaero's Notifications page is open",
"Страница уведомлений Ondaero открыта"
],
[
"Ondaero’s service isn’t running",
"Служба Ondaero не запущена"
],
[
"It can’t be read",
"Не читается"
],
[
"It hides by itself while the bar is too full",
"Прячется сам, когда панель переполнена"
],
[
"It is no longer on the Shelf",
"Больше не на полке"
],
[
"Its colour",
"Его цвет"
],
[
"Its lengths, sessions and what starts on its own are set on the Timer page, under More.",
"Длительность, сессии и автозапуск настраиваются на странице «Таймер», в разделе «Ещё»."
],
[
"Its own space",
"Своё место"
],
[
"Its own space: windows stay below the island, as below a notch",
"Своё место: окна остаются под островом, как под вырезом"
],
[
"Join",
"Подключиться"
],
[
"Joined to the top of the screen, or floating free",
"Прикреплён к верху экрана или парит"
],
[
"Keep clipboard history",
"Хранить историю буфера"
],
[
"Keep copies from this app again",
"Снова сохранять копии из этого приложения"
],
[
"Keep the conversation",
"Сохранять разговор"
],
[
"Keep the lyrics open",
"Держать текст открытым"
],
[
"Keyboard",
"Клавиатура"
],
[
"Keyboard light",
"Подсветка клавиатуры"
],
[
"Known password managers are on the list from the start.",
"Известные менеджеры паролей уже в списке."
],
[
"Language",
"Язык"
],
[
"Large",
"Большой"
],
[
"Lavender",
"Лавандовый"
],
[
"Layout",
"Расположение"
],
[
"Leave a small tab at the top when the island hides",
"Оставлять маленький язычок сверху, когда остров скрыт"
],
[
"Left",
"Слева"
],
[
"Left out of screenshots, recordings and shared screens",
"Не попадает на скриншоты, записи и демонстрацию экрана"
],
[
"Let the AI read your recent notifications when you ask about them",
"Разрешить ИИ читать недавние уведомления, когда вы о них спрашиваете"
],
[
"Let the lyrics close",
"Дать тексту закрыться"
],
[
"Level",
"Уровень"
],
[
"Light bulb",
"Лампочка"
],
[
"Like a notch: the closed island never covers windows",
"Как вырез: закрытый остров никогда не закрывает окна"
],
[
"Limit",
"Лимит"
],
[
"Links",
"Ссылки"
],
[
"Links and files online can’t be kept",
"Ссылки и файлы из сети сохранить нельзя"
],
[
"Linux PC",
"ПК с Linux"
],
[
"Listen",
"Слушать"
],
[
"Listening…",
"Слушаю…"
],
[
"Live CPU, GPU, memory and network usage",
"Загрузка процессора, видеокарты, памяти и сети"
],
[
"Live preview",
"Живой предпросмотр"
],
[
"Locking the screen…",
"Блокирую экран…"
],
[
"Log Out",
"Выйти"
],
[
"Log out and back in to finish",
"Выйдите и войдите снова, чтобы закончить"
],
[
"Log out and back in to share with a phone",
"Выйдите и войдите снова, чтобы передавать на телефон"
],
[
"Logout",
"Выход"
],
[
"Long break",
"Длинный перерыв"
],
[
"Longer break",
"Длиннее перерыв"
],
[
"Longer long break",
"Длиннее большой перерыв"
],
[
"Longer work",
"Дольше работа"
],
[
"Look",
"Внешний вид"
],
[
"Look for new versions",
"Искать новые версии"
],
[
"Look up the playing song’s lyrics on LRCLIB",
"Искать текст играющей песни на LRCLIB"
],
[
"Looking for lyrics",
"Ищу текст песни"
],
[
"Looking through your apps…",
"Просматриваю ваши приложения…"
],
[
"Low battery",
"Низкий заряд"
],
[
"Lyrics",
"Текст песни"
],
[
"Lyrics are busy right now",
"Сервис текстов сейчас занят"
],
[
"Lyrics are off",
"Тексты песен выключены"
],
[
"Lyrics from NetEase too",
"Тексты также из NetEase"
],
[
"Magnifier",
"Лупа"
],
[
"Main display",
"Основной экран"
],
[
"Mark as done",
"Отметить выполненным"
],
[
"May leave it half installed",
"Может остаться установленным наполовину"
],
[
"Medium (823 MB)",
"Средняя (823 МБ)"
],
[
"Memory",
"Память"
],
[
"Message",
"Сообщение"
],
[
"Microphone",
"Микрофон"
],
[
"Mint",
"Мятный"
],
[
"Minutes before an event",
"Минут до события"
],
[
"Mixer",
"Микшер"
],
[
"Mobile",
"Мобильный"
],
[
"Model",
"Модель"
],
[
"Models",
"Модели"
],
[
"More",
"Ещё"
],
[
"More sessions",
"Больше сессий"
],
[
"More timer settings",
"Ещё настройки таймера"
],
[
"Most used",
"Чаще всего"
],
[
"Move down",
"Ниже"
],
[
"Move down: the tab goes right",
"Ниже: вкладка сдвинется вправо"
],
[
"Move up",
"Выше"
],
[
"Move up: the tab goes left",
"Выше: вкладка сдвинется влево"
],
[
"Moving the window…",
"Перемещаю окно…"
],
[
"Mug",
"Кружка"
],
[
"Multi-day event · Edit title",
"Многодневное событие · Изменить название"
],
[
"Music",
"Музыка"
],
[
"Music, timer and reminders need it",
"Нужна для музыки, таймера и напоминаний"
],
[
"Mute",
"Без звука"
],
[
"Mute the microphone",
"Выключить микрофон"
],
[
"Muted",
"Без звука"
],
[
"Name",
"Имя"
],
[
"Natural: each object’s own colours",
"Естественный: собственные цвета предметов"
],
[
"Needs your password",
"Нужен ваш пароль"
],
[
"Network",
"Сеть"
],
[
"Network graph",
"График сети"
],
[
"Never Keep Copies From",
"Не сохранять копии из"
],
[
"Never keep copies from",
"Не сохранять копии из"
],
[
"Never more than a day; then it is deleted, with the AI's copy",
"Не дольше суток; потом удаляется вместе с копией у ИИ"
],
[
"New chat",
"Новый чат"
],
[
"New event",
"Новое событие"
],
[
"New events go to",
"Новые события попадают в"
],
[
"New notification",
"Новое уведомление"
],
[
"New reminder",
"Новое напоминание"
],
[
"New song",
"Новая песня"
],
[
"Next",
"Далее"
],
[
"Next month",
"Следующий месяц"
],
[
"Night Light",
"Ночной свет"
],
[
"No AI is set up",
"ИИ не настроен"
],
[
"No City Found",
"Город не найден"
],
[
"No alerts in the island; its Notifications page still lists them",
"Без оповещений в острове; страница уведомлений их всё равно покажет"
],
[
"No apps playing sound",
"Ни одно приложение не играет звук"
],
[
"No battery info",
"Нет данных о заряде"
],
[
"No devices connected",
"Нет подключённых устройств"
],
[
"No events",
"Нет событий"
],
[
"No events · add one above",
"Нет событий · добавьте выше"
],
[
"No files on the shelf",
"На полке нет файлов"
],
[
"No limits reported yet",
"Лимиты ещё не получены"
],
[
"No lyrics for this song",
"Нет текста для этой песни"
],
[
"No metrics selected",
"Показатели не выбраны"
],
[
"No notifications",
"Нет уведомлений"
],
[
"No outputs",
"Нет устройств вывода"
],
[
"No reminders",
"Нет напоминаний"
],
[
"No reminders · add one with +",
"Нет напоминаний · добавьте через +"
],
[
"No shortcut opens it",
"Нет сочетания клавиш"
],
[
"No usage read yet",
"Данные ещё не прочитаны"
],
[
"No usage yet",
"Пока нет данных"
],
[
"None",
"Нет"
],
[
"None connected",
"Ничего не подключено"
],
[
"None installed",
"Ничего не установлено"
],
[
"Not Found",
"Не найдено"
],
[
"Not a picture",
"Это не картинка"
],
[
"Not checked yet",
"Ещё не проверено"
],
[
"Not checking for new versions",
"Новые версии не проверяются"
],
[
"Not done",
"Не выполнено"
],
[
"Not enough space in Downloads",
"Недостаточно места в «Загрузках»"
],
[
"Not found",
"Не найдено"
],
[
"Not on LRCLIB",
"Нет на LRCLIB"
],
[
"Not supported",
"Не поддерживается"
],
[
"Notch",
"Вырез"
],
[
"Nothing copied yet",
"Пока ничего не скопировано"
],
[
"Nothing found",
"Ничего не найдено"
],
[
"Nothing playing",
"Ничего не играет"
],
[
"Nothing timed today",
"Сегодня ничего по времени"
],
[
"Nothing to sing along to",
"Нечего подпевать"
],
[
"Notice",
"Уведомление"
],
[
"Notifications",
"Уведомления"
],
[
"Notifications, calls and timers show over a video or a game",
"Уведомления, звонки и таймеры поверх видео или игры"
],
[
"Off",
"Выкл."
],
[
"Off until Ondaero finds an AI: install one of the three below",
"Выключено, пока Ondaero не найдёт ИИ: установите один из трёх ниже"
],
[
"Off while the Shelf page is off (Tabs, above).",
"Выключено, пока выключена страница «Полка» (Вкладки, выше)."
],
[
"Offline",
"Нет сети"
],
[
"Offline · syncs once online",
"Офлайн · синхронизируется при подключении"
],
[
"Offline; open this page again in a few minutes",
"Нет сети; откройте страницу через несколько минут"
],
[
"Offline; showing the last numbers",
"Нет сети; показаны последние данные"
],
[
"Ok",
"ОК"
],
[
"On",
"Вкл."
],
[
"On GitHub; paste the report below in it",
"На GitHub; вставьте туда отчёт ниже"
],
[
"On battery",
"От батареи"
],
[
"On by default; off, Ondaero stops getting that agent's alerts.",
"Включено по умолчанию; если выключить, Ondaero перестанет получать оповещения этого агента."
],
[
"On click",
"По нажатию"
],
[
"On hover",
"При наведении"
],
[
"On the Shelf",
"На полке"
],
[
"On this computer",
"На этом компьютере"
],
[
"One at a time",
"По одному"
],
[
"One that copied lately, or one open now",
"Недавно копировавшее или открытое сейчас"
],
[
"Only as tall as needed",
"Высота по содержимому"
],
[
"Only files on this computer",
"Только файлы с этого компьютера"
],
[
"Only share on a network you trust",
"Делитесь только в доверенной сети"
],
[
"Opacity",
"Прозрачность"
],
[
"Open",
"Открыть"
],
[
"Open GitHub",
"Открыть GitHub"
],
[
"Open Ondaero",
"Открыть Ondaero"
],
[
"Open Online Accounts in GNOME Settings to manage your calendars.",
"Откройте «Сетевые учётные записи» в настройках GNOME, чтобы управлять календарями."
],
[
"Open Settings",
"Открыть настройки"
],
[
"Open Wi-Fi: others nearby could see the files · try a hotspot",
"Открытый Wi-Fi: файлы могут увидеть соседи · попробуйте точку доступа"
],
[
"Open now",
"Открыть сейчас"
],
[
"Open on hover",
"Открывать при наведении"
],
[
"Open terminal",
"Открыть терминал"
],
[
"Open the app first, then add it here",
"Сначала откройте приложение, потом добавьте его сюда"
],
[
"Open the assistant",
"Открыть ассистента"
],
[
"Open the island to read it",
"Откройте остров, чтобы прочитать"
],
[
"Open the island to read them",
"Откройте остров, чтобы прочитать"
],
[
"Open to start reading them",
"Откройте, чтобы начать читать"
],
[
"Open to-dos",
"Открытые задачи"
],
[
"Opening Chrome…",
"Открываю Chrome…"
],
[
"Opening Files first…",
"Сначала открываю файлы…"
],
[
"Opening Settings…",
"Открываю настройки…"
],
[
"Opening a terminal…",
"Открываю терминал…"
],
[
"Opening the file…",
"Открываю файл…"
],
[
"Opening the folder…",
"Открываю папку…"
],
[
"Opening the page…",
"Открываю страницу…"
],
[
"Opening your notifications…",
"Открываю уведомления…"
],
[
"Opens the assistant and listens",
"Открывает ассистента и слушает"
],
[
"Opens the assistant, ready to type to",
"Открывает ассистента для ввода"
],
[
"Optional",
"Необязательно"
],
[
"Order",
"Порядок"
],
[
"Other apps can still show banners",
"Другие приложения могут показывать баннеры"
],
[
"Out of sight",
"Скрыт"
],
[
"Out of the way of games, videos and anything full screen",
"Не мешать играм, видео и всему полноэкранному"
],
[
"Over full-screen apps",
"Поверх полноэкранных приложений"
],
[
"Over windows",
"Поверх окон"
],
[
"Pages",
"Страницы"
],
[
"Paint brush",
"Кисть"
],
[
"Paste with Ctrl+V",
"Вставьте через Ctrl+V"
],
[
"Path",
"Путь"
],
[
"Pause",
"Пауза"
],
[
"Peach",
"Персиковый"
],
[
"Pebble",
"Галька"
],
[
"Phone",
"Телефон"
],
[
"Phone can’t connect? ufw may block it",
"Телефон не подключается? Возможно, мешает ufw"
],
[
"Phone sharing stopped",
"Обмен с телефоном остановлен"
],
[
"Pick cards for Home in Settings → Pages → Home",
"Выберите карточки Главной в Настройки → Страницы → Главная"
],
[
"Pick event time",
"Выберите время события"
],
[
"Pick fewer for a cleaner island",
"Выберите меньше для более чистого острова"
],
[
"Pictures",
"Изображения"
],
[
"Pill",
"Капсула"
],
[
"Pin",
"Закрепить"
],
[
"Pinned",
"Закреплено"
],
[
"Pinned items are kept",
"Закреплённое сохраняется"
],
[
"Pins full · unpin one",
"Закреплённых максимум · открепите одно"
],
[
"Play or pause",
"Воспроизвести или пауза"
],
[
"Play something in Spotify or on YouTube",
"Включите что-нибудь в Spotify или на YouTube"
],
[
"Playing",
"Играет"
],
[
"Playing music…",
"Включаю музыку…"
],
[
"Plug in your charger soon",
"Скоро подключите зарядку"
],
[
"Plugged in, unplugged, full and low",
"Подключение, отключение, полный и низкий заряд"
],
[
"Pomodoro focus sessions and breaks",
"Помодоро: сессии фокуса и перерывы"
],
[
"Power saver",
"Экономия энергии"
],
[
"Press the mic in the island and speak.",
"Нажмите микрофон в острове и говорите."
],
[
"Press the new shortcut",
"Нажмите новое сочетание"
],
[
"Previous",
"Назад"
],
[
"Previous month",
"Предыдущий месяц"
],
[
"Privacy and start",
"Приватность и запуск"
],
[
"Privacy indicators",
"Индикаторы приватности"
],
[
"Programs",
"Программы"
],
[
"Pure music",
"Только музыка"
],
[
"Push the pointer up against the top of a full-screen app to show the island",
"Упритесь указателем в верх полноэкранного приложения, чтобы показать остров"
],
[
"Put the plans back in Ondaero’s own order",
"Вернуть тарифы в порядок Ondaero"
],
[
"Put the tabs back in Ondaero’s own order",
"Вернуть вкладки в порядок Ondaero"
],
[
"Quit Ondaero",
"Выйти из Ondaero"
],
[
"Raise",
"Поднять"
],
[
"Read notifications",
"Читать уведомления"
],
[
"Ready for another focus session?",
"Ещё одна сессия фокуса?"
],
[
"Ready to focus",
"Готов к фокусу"
],
[
"Received",
"Получено"
],
[
"Recording screen",
"Запись экрана"
],
[
"Refresh",
"Обновить"
],
[
"Refresh interval",
"Интервал обновления"
],
[
"Release to add it",
"Отпустите, чтобы добавить"
],
[
"Reminder",
"Напоминание"
],
[
"Reminders",
"Напоминания"
],
[
"Remove",
"Удалить"
],
[
"Remove from the shelf",
"Убрать с Полки"
],
[
"Remove image",
"Убрать изображение"
],
[
"Remove the shortcut",
"Убрать сочетание"
],
[
"Remove this city",
"Убрать этот город"
],
[
"Removes files or apps",
"Удаляет файлы или приложения"
],
[
"Removing the event…",
"Удаляю событие…"
],
[
"Removing the to-do…",
"Удаляю задачу…"
],
[
"Rename",
"Переименовать"
],
[
"Report",
"Сообщить"
],
[
"Report a problem",
"Сообщить о проблеме"
],
[
"Reset",
"Сбросить"
],
[
"Reset Order",
"Сбросить порядок"
],
[
"Reset all of Ondaero’s settings?",
"Сбросить все настройки Ondaero?"
],
[
"Reset all settings",
"Сбросить все настройки"
],
[
"Reset every setting?",
"Сбросить все настройки?"
],
[
"Reset order",
"Сбросить порядок"
],
[
"Reset the timer",
"Сбросить таймер"
],
[
"Resolve",
"Решить"
],
[
"Rest as",
"В покое"
],
[
"Rest before opening",
"Пауза перед открытием"
],
[
"Rest the pointer on a tab to turn to its page",
"Задержите указатель на вкладке, чтобы открыть её"
],
[
"Rest the pointer on the island to open it; a click always does",
"Задержите указатель на острове, чтобы открыть; клик открывает всегда"
],
[
"Restart",
"Перезапустить"
],
[
"Results",
"Результаты"
],
[
"Resume",
"Продолжить"
],
[
"Reveal in full screen",
"Показывать в полноэкранном режиме"
],
[
"Right",
"Справа"
],
[
"Rocket",
"Ракета"
],
[
"Rose",
"Розовый"
],
[
"Run",
"Выполнить"
],
[
"Running",
"Выполняется"
],
[
"Runs a script from the web",
"Запускает скрипт из интернета"
],
[
"Same Wi-Fi as this computer, or its hotspot",
"Та же сеть Wi-Fi, что у компьютера, или его точка доступа"
],
[
"Same time as here",
"Время как здесь"
],
[
"Save",
"Сохранить"
],
[
"Save changes",
"Сохранить"
],
[
"Save to Downloads",
"Сохранить в «Загрузки»"
],
[
"Saved in Ondaero instead",
"Сохранено в Ondaero"
],
[
"Saved to Downloads",
"Сохранено в «Загрузки»"
],
[
"Saving…",
"Сохраняю…"
],
[
"Scale",
"Масштаб"
],
[
"Scan the code with the camera",
"Отсканируйте код камерой"
],
[
"Scan with your phone",
"Отсканируйте телефоном"
],
[
"Screenshot copied",
"Снимок экрана скопирован"
],
[
"Search",
"Поиск"
],
[
"Search for a City",
"Найти город"
],
[
"Search for a city",
"Найти город"
],
[
"Search the clipboard history",
"Поиск по истории буфера"
],
[
"Searching the web…",
"Ищу в интернете…"
],
[
"Second",
"Второй"
],
[
"Seconds",
"Секунды"
],
[
"Seconds between samples while the page is open",
"Секунд между замерами, пока страница открыта"
],
[
"Seconds without the pointer on the island",
"Секунд без курсора на острове"
],
[
"See yourself and whoever you call, live in the open island",
"Видеть себя и собеседника прямо в открытом острове"
],
[
"See-through glass",
"Прозрачное стекло"
],
[
"Seekbar moves with the music",
"Полоса прогресса движется под музыку"
],
[
"Send",
"Отправить"
],
[
"Send the text you have selected, so the AI can work on it; never from terminals or password managers",
"Передавать выделенный текст ИИ для работы; никогда из терминалов и менеджеров паролей"
],
[
"Sessions",
"Сессии"
],
[
"Set",
"Задать"
],
[
"Set break minutes",
"Минуты перерыва"
],
[
"Set long break minutes",
"Минуты большого перерыва"
],
[
"Set sessions before a long break",
"Сессий до большого перерыва"
],
[
"Set shortcut",
"Задать сочетание"
],
[
"Set up",
"Настроить"
],
[
"Set work minutes",
"Минуты работы"
],
[
"Setting a reminder…",
"Ставлю напоминание…"
],
[
"Settings",
"Настройки"
],
[
"Settings opened there",
"Там открыты настройки"
],
[
"Several plans",
"Несколько планов"
],
[
"Shape",
"Форма"
],
[
"Share of a limit, in %",
"Доля лимита, в %"
],
[
"Share the Shelf with your phone",
"Открыть Полку на телефоне"
],
[
"Shelf",
"Полка"
],
[
"Shield",
"Щит"
],
[
"Short break",
"Короткий перерыв"
],
[
"Shortcut",
"Сочетание"
],
[
"Shortcuts",
"Сочетания клавиш"
],
[
"Shorter break",
"Короче перерыв"
],
[
"Shorter long break",
"Короче большой перерыв"
],
[
"Shorter work",
"Короче работа"
],
[
"Show",
"Показать"
],
[
"Show AI usage",
"Показывать лимиты ИИ"
],
[
"Show AM/PM",
"Показывать AM/PM"
],
[
"Show a second activity in its own pill",
"Показывать второе действие в отдельной капсуле"
],
[
"Show each activity in its own pill, up to three",
"Каждое событие в своей капсуле, до трёх"
],
[
"Show for",
"Показывать"
],
[
"Show lyrics",
"Показать текст"
],
[
"Show notifications from your apps",
"Показывать уведомления приложений"
],
[
"Show the conversation",
"Показать разговор"
],
[
"Show the date",
"Показывать дату"
],
[
"Show the new song",
"Показывать новую песню"
],
[
"Show them in the island instead of the centre of the screen",
"Показывать в острове, а не в центре экрана"
],
[
"Show up to three more notifications within the top half of the display",
"Показывать до трёх уведомлений в верхней половине экрана"
],
[
"Show world clocks",
"Показывать мировые часы"
],
[
"Show your notifications here?",
"Показывать уведомления здесь?"
],
[
"Showing the file in Files…",
"Показываю файл в «Файлах»…"
],
[
"Sign in",
"Войти"
],
[
"Sign in to Claude Code, Codex, Grok, Antigravity, OpenCode or Qwen Code and your plan shows up here.",
"Войдите в Claude Code, Codex, Grok, Antigravity, OpenCode или Qwen Code, и ваш тариф появится здесь."
],
[
"Sign in to an AI app (Claude Code, Codex, Grok, OpenCode…) to see your plan",
"Войдите в ИИ-приложение (Claude Code, Codex, Grok, OpenCode…), чтобы увидеть тариф"
],
[
"Signed in with Claude Code",
"Вход через Claude Code"
],
[
"Signed in with Codex",
"Вход через Codex"
],
[
"Signed in with Grok",
"Вход через Grok"
],
[
"Silence notifications during focus sessions, and restore them afterwards",
"Глушить уведомления во время фокуса и возвращать потом"
],
[
"Size",
"Размер"
],
[
"Sky",
"Небесный"
],
[
"Small (265 MB)",
"Малая (265 МБ)"
],
[
"Small tab",
"Маленький язычок"
],
[
"Something went wrong",
"Что-то пошло не так"
],
[
"Song title in the closed island",
"Название песни в закрытом острове"
],
[
"Song title in the island",
"Название песни в острове"
],
[
"Sounds",
"Звуки"
],
[
"Source code on GitHub",
"Исходный код на GitHub"
],
[
"Space below the island",
"Отступ под островом"
],
[
"Speak",
"Сказать"
],
[
"Speak instead",
"Сказать голосом"
],
[
"Speakers",
"Динамики"
],
[
"Speech bubble",
"Облачко"
],
[
"Speech recognition",
"Распознавание речи"
],
[
"Split pills",
"Раздельные капсулы"
],
[
"Spotify is not installed and nothing was named to play",
"Spotify не установлен, и не сказано, что включить"
],
[
"Spotify is not installed: searched YouTube Music in the browser",
"Spotify не установлен: ищу в YouTube Music в браузере"
],
[
"Sprout",
"Росток"
],
[
"Squircle",
"Сквиркл"
],
[
"Standard",
"Стандартный"
],
[
"Star",
"Звезда"
],
[
"Start",
"Старт"
],
[
"Start break",
"Начать перерыв"
],
[
"Start focus",
"Начать фокус"
],
[
"Start or pause",
"Старт или пауза"
],
[
"Start time, HH:MM",
"Время начала, ЧЧ:ММ"
],
[
"Start with Windows",
"Запускать вместе с Windows"
],
[
"Started a new chat",
"Начат новый чат"
],
[
"Starting the timer…",
"Запускаю таймер…"
],
[
"Starts",
"Начало"
],
[
"Still working",
"Ещё работаю"
],
[
"Stop",
"Стоп"
],
[
"Stop anyway",
"Всё равно остановить"
],
[
"Stop it from the red dot in the island",
"Остановите через красную точку в острове"
],
[
"Stop recording",
"Остановить запись"
],
[
"Stop the timer",
"Остановить таймер"
],
[
"Stopped",
"Остановлено"
],
[
"Stopped.",
"Остановлено."
],
[
"Super+V opens it too",
"Super+V тоже открывает"
],
[
"Switch tabs on hover",
"Переключать вкладки при наведении"
],
[
"Switching the power mode…",
"Меняю режим питания…"
],
[
"System",
"Система"
],
[
"System Monitor",
"Монитор системы"
],
[
"System monitor off",
"Монитор системы выключен"
],
[
"Tabs",
"Вкладки"
],
[
"Tabs show their icons only, for a clean, simple island",
"Вкладки показывают только значки, остров проще и чище"
],
[
"Take a break when you’re ready",
"Сделайте перерыв, когда будете готовы"
],
[
"Take a screenshot",
"Сделать снимок экрана"
],
[
"Taking a screenshot…",
"Делаю снимок экрана…"
],
[
"Taller page",
"Высокая страница"
],
[
"Teal",
"Бирюзовый"
],
[
"Text",
"Текст"
],
[
"Text, links, images and files you copy show up here",
"Здесь появляются скопированные тексты, ссылки, картинки и файлы"
],
[
"Text, links, images and files you copy. Passwords from password managers are never kept.",
"Текст, ссылки, картинки и файлы, которые вы копируете. Пароли из менеджеров паролей не сохраняются."
],
[
"That version isn’t on GitHub yet; try again later",
"Этой версии ещё нет на GitHub; попробуйте позже"
],
[
"The Notifications page opens taller than the others, by up to three notifications",
"Страница уведомлений открывается выше остальных, на высоту до трёх уведомлений"
],
[
"The Usage page and its warnings",
"Страница лимитов и её предупреждения"
],
[
"The assistant starts afresh; what was said is deleted here and from the AI's own history on this computer.",
"Ассистент начнёт заново; разговор удалится здесь и из истории ИИ на этом компьютере."
],
[
"The assistant stopped on an error",
"Ассистент остановился из-за ошибки"
],
[
"The call’s length, mute and a way back to it",
"Длительность звонка, выключение микрофона и переход к нему"
],
[
"The cards you pick under Home below; the island opens on it",
"Карточки, выбранные ниже; остров открывается на ней"
],
[
"The day beside the time on the closed island, as “Fri 6”",
"День рядом со временем на закрытом острове, как «Пт 6»"
],
[
"The disk is full; free some space and try again",
"Диск заполнен; освободите место и попробуйте снова"
],
[
"The download didn’t come through whole; try again",
"Скачалось не полностью; попробуйте снова"
],
[
"The island blends into the bar",
"Остров сливается с панелью"
],
[
"The island keeps at least one page",
"В острове остаётся хотя бы одна страница"
],
[
"The island, closed and open: larger type and signs, a taller bar round it",
"Остров, закрытый и открытый: крупнее текст и значки, выше полоса вокруг"
],
[
"The language you speak",
"Язык, на котором вы говорите"
],
[
"The light along the island's edge",
"Свет по краю острова"
],
[
"The list to look back at, and its unread dot; alerts show either way",
"Список, чтобы посмотреть потом, и точка непрочитанного; оповещения показываются в любом случае"
],
[
"The month, its events and world clocks",
"Месяц, его события и мировые часы"
],
[
"The network connection was lost",
"Соединение с сетью потеряно"
],
[
"The open island’s tabs, top here is left there. Use the arrows to reorder them and the switches to hide the ones you don’t use.",
"Вкладки открытого острова: верхняя здесь — левая там. Стрелками меняйте порядок, переключателями прячьте ненужные."
],
[
"The played part swells as loud as the song, from cava, only while the player is open",
"Проигранная часть пульсирует в такт песне (cava), только пока плеер открыт"
],
[
"The played part swells with the song, while the player is open",
"Сыгранная часть пульсирует в такт, пока плеер открыт"
],
[
"The player and lyrics, and the song in the closed island",
"Плеер и текст, и песня в закрытом острове"
],
[
"The shelf holds six at a time",
"На полке помещается шесть файлов"
],
[
"The shortcut and the ✦ in the open island. Off: Ondaero never asks an AI",
"Сочетание клавиш и ✦ в открытом острове. Выкл.: Ondaero никогда не обращается к ИИ"
],
[
"The song playing, its lyrics and its controls",
"Играющая песня, её текст и управление"
],
[
"The taller page grows with the notifications there are; off, it is always at its tallest",
"Высокая страница растёт вместе с уведомлениями; если выключено, она всегда максимальной высоты"
],
[
"The time in other cities on the Calendar page. The same list as GNOME’s calendar menu and Clocks app.",
"Время в других городах на странице «Календарь». Тот же список, что в меню календаря GNOME и в «Часах»."
],
[
"The title and artist take the clock’s place while music plays",
"Название и исполнитель вместо часов, пока играет музыка"
],
[
"The update didn’t finish; try again",
"Обновление не завершилось; попробуйте снова"
],
[
"The update didn’t start; try again",
"Обновление не началось; попробуйте снова"
],
[
"The ✦ in the open island and its shortcut",
"✦ в открытом острове и его сочетание клавиш"
],
[
"Then drag it into any app, or click to copy it",
"Потом перетащите в любое приложение или нажмите, чтобы скопировать"
],
[
"There is no conversation to clear",
"Нечего очищать"
],
[
"There’s no ready-made Ondaero for this computer; build it from source instead",
"Готового Ondaero для этого компьютера нет; соберите из исходников"
],
[
"Third",
"Третий"
],
[
"This computer’s network changed",
"Сеть этого компьютера сменилась"
],
[
"This network looks public · use your phone’s hotspot",
"Похоже, это общественная сеть · используйте точку доступа телефона"
],
[
"This version of Ondaero doesn’t support this GNOME yet; nothing was changed",
"Эта версия Ondaero ещё не поддерживает этот GNOME; ничего не изменено"
],
[
"Three AIs work with Ondaero",
"С Ondaero работают три ИИ"
],
[
"Ticking off the to-do…",
"Отмечаю задачу…"
],
[
"Time",
"Время"
],
[
"Time format",
"Формат времени"
],
[
"Time spent in each app, kept on this computer for 30 days",
"Время в каждом приложении, хранится на компьютере 30 дней"
],
[
"Timer",
"Таймер"
],
[
"Tiny (44 MB)",
"Крошечная (44 МБ)"
],
[
"Title",
"Название"
],
[
"Today",
"Сегодня"
],
[
"Tomorrow",
"Завтра"
],
[
"Too many files",
"Слишком много файлов"
],
[
"Too many files of that name in Downloads",
"Слишком много файлов с таким именем в «Загрузках»"
],
[
"Top Bar",
"Панель"
],
[
"Top bar",
"Верхняя панель"
],
[
"Top bar clock shows",
"Часы на панели показывают"
],
[
"Touch",
"Касание"
],
[
"Touchpad",
"Тачпад"
],
[
"Try Again",
"Попробовать снова"
],
[
"Try again",
"Попробовать снова"
],
[
"Try another spelling, or a bigger city nearby",
"Попробуйте другое написание или крупный город рядом"
],
[
"Try other words or another filter",
"Попробуйте другие слова или фильтр"
],
[
"Trying again in a moment",
"Повтор через мгновение"
],
[
"Turn it on below to hear when one is out",
"Включите ниже, чтобы узнать о выходе новой"
],
[
"Turn it on in Settings → Pages → Clipboard",
"Включите в Настройки → Страницы → Буфер обмена"
],
[
"Turn it on in Settings.",
"Включите в настройках."
],
[
"Turn off for an empty island; the open island still shows the time",
"Выключите для пустого острова; открытый остров всё равно показывает время"
],
[
"Turn off to let your theme or another extension style the bar",
"Выключите, чтобы панель оформляла тема или другое расширение"
],
[
"Turn on",
"Включить"
],
[
"Turn on CPU, memory, GPU or network in Settings.",
"Включите процессор, память, видеокарту или сеть в настройках."
],
[
"Turn on Do not disturb in Windows",
"Включить «Не беспокоить» в Windows"
],
[
"Turn them on in Ondaero’s settings",
"Включите в настройках Ondaero"
],
[
"Type a city’s name, like Tokyo or New York",
"Введите название города, например Токио или Нью-Йорк"
],
[
"Type instead",
"Напечатать"
],
[
"Typing it out…",
"Печатаю…"
],
[
"Unavailable",
"Недоступно"
],
[
"Under the day’s events; click them for more",
"Под событиями дня; нажмите для подробностей"
],
[
"Undo",
"Отменить"
],
[
"Uninstall",
"Удалить"
],
[
"Unmute the microphone",
"Включить микрофон"
],
[
"Unpin",
"Открепить"
],
[
"Until midnight",
"До полуночи"
],
[
"Untitled",
"Без названия"
],
[
"Update",
"Обновить"
],
[
"Update in a click; your things stay",
"Обновление в один клик; ваши данные останутся"
],
[
"Update it the way you installed it from the AUR, then log out and back in",
"Обновите так же, как ставили из AUR, затем выйдите и войдите снова"
],
[
"Update its package to get it",
"Обновите пакет, чтобы получить это"
],
[
"Updates",
"Обновления"
],
[
"Usage",
"Лимиты"
],
[
"Use HH:MM in 24-hour time",
"Используйте ЧЧ:ММ в 24-часовом формате"
],
[
"Use an app for a minute and it shows up here",
"Поработайте в приложении минуту, и оно появится здесь"
],
[
"Use as AMD, Intel or NVIDIA graphics report it",
"Загрузка, как её сообщают видеокарты AMD, Intel или NVIDIA"
],
[
"Use selected text",
"Использовать выделенный текст"
],
[
"Used and total RAM, and its share",
"Занятая и общая память и её доля"
],
[
"Versions, displays, settings, recent errors; nothing personal",
"Версии, экраны, настройки, недавние ошибки; ничего личного"
],
[
"Video call",
"Видеозвонок"
],
[
"Videos",
"Видео"
],
[
"Voice Assistant",
"Голосовой ассистент"
],
[
"Voice call",
"Голосовой звонок"
],
[
"Volume",
"Громкость"
],
[
"Volume and brightness",
"Громкость и яркость"
],
[
"Volume and output",
"Громкость и вывод"
],
[
"Warm",
"Тёплый"
],
[
"Warn again at",
"Повторно предупреждать при"
],
[
"Warn at",
"Предупреждать при"
],
[
"Warnings",
"Предупреждения"
],
[
"Watering can",
"Лейка"
],
[
"Website",
"Сайт"
],
[
"Week",
"Неделя"
],
[
"Weekly",
"Неделя"
],
[
"Weekly Opus",
"Opus за неделю"
],
[
"Weekly Opus limit",
"Недельный лимит Opus"
],
[
"What Home shows",
"Что показывает главная"
],
[
"What Home shows. Pick fewer for a cleaner island.",
"Что показывает Главная. Чем меньше, тем чище остров."
],
[
"What apps have said, newest first",
"Что сообщили приложения, сначала новые"
],
[
"What leaves this computer",
"Что уходит с компьютера"
],
[
"What you copy; passwords from password managers are never kept",
"Что вы копируете; пароли из менеджеров паролей не сохраняются"
],
[
"What’s installed, what works, and recent activity, ready to paste into a report",
"Что установлено, что работает и недавние действия — готово для отчёта"
],
[
"What’s on my calendar today?",
"Что у меня сегодня в календаре?"
],
[
"When LRCLIB has none; sends the song’s title and artist to music.163.com",
"Когда на LRCLIB нет; отправляет название и исполнителя на music.163.com"
],
[
"When it turns on or off",
"Когда включается или выключается"
],
[
"When the connection drops",
"Когда пропадает соединение"
],
[
"Where the hidden island waits for the pointer",
"Где спрятанный остров ждёт курсор"
],
[
"Whether the clock shows seconds",
"Показывать ли секунды"
],
[
"Which AI answers, signed in as you",
"Какой ИИ отвечает от вашего имени"
],
[
"Which plan comes first on the Usage page.",
"Какой тариф первым на странице лимитов."
],
[
"While a window reaches the top bar, maximized or tiled, the bar turns black",
"Когда окно доходит до панели (развёрнуто или прикреплено), панель становится чёрной"
],
[
"While you share or record your screen, nothing copied shows in the island. Off, it stays visible; anyone watching can see it.",
"Пока вы показываете или записываете экран, скопированное не видно в острове. Если выключить, оно видно всем, кто смотрит."
],
[
"Wi-Fi: none",
"Wi-Fi: нет"
],
[
"Wi-Fi: off",
"Wi-Fi: выкл"
],
[
"Wi-Fi: on",
"Wi-Fi: вкл"
],
[
"Window at the top",
"Окно сверху"
],
[
"Windows PC",
"ПК с Windows"
],
[
"Windows and the island",
"Окна и остров"
],
[
"Windows asks for your permission",
"Windows запрашивает разрешение"
],
[
"Windows could not open Settings",
"Windows не смогла открыть настройки"
],
[
"Windows could not open it",
"Windows не смогла это открыть"
],
[
"Windows is busy with its notification list",
"Windows занята списком уведомлений"
],
[
"Witch hat",
"Шляпа ведьмы"
],
[
"With Super, Ctrl or Alt",
"С Super, Ctrl или Alt"
],
[
"With more than one display, where the island is",
"Где остров, если экранов несколько"
],
[
"With more than one plan",
"Если тарифов больше одного"
],
[
"With the Apps page on, the app in front is timed. Five minutes without input pause it, unless a video keeps the screen awake.",
"Пока включена страница «Приложения», время активного приложения считается. Пять минут бездействия ставят счёт на паузу, если видео не держит экран."
],
[
"With the top bar",
"Вместе с панелью"
],
[
"Withdrawn",
"Отозвано"
],
[
"Work",
"Работа"
],
[
"Working on it…",
"Работаю…"
],
[
"Working…",
"Работаю…"
],
[
"World Clocks",
"Мировые часы"
],
[
"World clocks",
"Мировые часы"
],
[
"Yesterday",
"Вчера"
],
[
"You can unplug your charger",
"Можно отключить зарядку"
],
[
"Your AI",
"Ваш ИИ"
],
[
"Your AI plans’ limits, and warnings as one nears its end",
"Лимиты ваших ИИ-тарифов и предупреждения, когда лимит на исходе"
],
[
"Your clipboard shows again once sharing stops",
"Буфер обмена снова появится, когда показ экрана закончится"
],
[
"Your own colour",
"Свой цвет"
],
[
"Your own subscription",
"Ваша подписка"
],
[
"Your reminders, events and settings stay",
"Напоминания, события и настройки останутся"
],
[
"Your tasks, events and settings stay",
"Задачи, события и настройки останутся"
],
[
"Your to-do list",
"Ваш список дел"
],
[
"You’re all caught up",
"Всё прочитано"
],
[
"You’re up to date",
"Установлена последняя версия"
]
,
[
"Tasks",
"Задачи"
],
[
"My day",
"Мой день"
],
[
"Next 7 days",
"Следующие 7 дней"
],
[
"The hub is not reached",
"Хаб недоступен"
],
[
"Changes are kept here and sent once it is",
"Изменения сохранены здесь и уйдут, когда он появится"
],
[
"This computer has not joined a hub",
"Этот компьютер не подключён к хабу"
],
[
"Join it in Devices; your tasks come from there",
"Подключите его в «Устройствах» — задачи приходят оттуда"
],
[
"The hub no longer knows this computer",
"Хаб больше не знает этот компьютер"
],
[
"Join it again in Devices",
"Подключите его снова в «Устройствах»"
],
[
"New list",
"Новый список"
],
[
"Rename list",
"Переименовать список"
],
[
"Add a task",
"Добавить задачу"
],
[
"Planned for today and pinned",
"Запланировано на сегодня и закреплённые"
],
[
"Nothing planned for today",
"На сегодня ничего не запланировано"
],
[
"Nothing due",
"Сроков нет"
],
[
"No tasks",
"Задач нет"
],
[
"You can only view this list",
"Этот список можно только смотреть"
],
[
"Task",
"Задача"
],
[
"You can only view this task",
"Эту задачу можно только смотреть"
],
[
"Stays in My day, day after day, until done",
"Остаётся в «Моём дне» каждый день, пока не выполнена"
],
[
"In My day",
"В «Моём дне»"
],
[
"List",
"Список"
],
[
"Due",
"Срок"
],
[
"Due date",
"Срок"
],
[
"Time (HH:MM), empty for none",
"Время (ЧЧ:ММ), пусто — без времени"
],
[
"When to be reminded; the due date stays as it is",
"Когда напомнить; срок при этом не меняется"
],
[
"Remind me",
"Напомнить"
],
[
"Time (HH:MM)",
"Время (ЧЧ:ММ)"
],
[
"Repeat",
"Повтор"
],
[
"Never",
"Нет"
],
[
"Daily",
"Каждый день"
],
[
"Monthly",
"Каждый месяц"
],
[
"Yearly",
"Каждый год"
],
[
"daily",
"каждый день"
],
[
"weekly",
"каждую неделю"
],
[
"monthly",
"каждый месяц"
],
[
"yearly",
"каждый год"
],
[
"Note",
"Заметка"
],
[
"Tags",
"Метки"
],
[
"Add a tag",
"Добавить метку"
],
[
"Steps",
"Подзадачи"
],
[
"Add a step",
"Добавить подзадачу"
],
[
"Assigned to",
"Исполнители"
],
[
"Files come and go while the hub is reached",
"Файлы добавляются и удаляются, пока хаб доступен"
],
[
"The file did not open",
"Файл не открылся"
],
[
"The file was not removed",
"Файл не удалён"
],
[
"The file is too big for the hub",
"Файл слишком большой для хаба"
],
[
"The file was not attached",
"Файл не прикреплён"
],
[
"Comments",
"Комментарии"
],
[
"Write a comment",
"Написать комментарий"
],
[
"Delete task",
"Удалить задачу"
],
[
"Delete this task?",
"Удалить задачу?"
],
[
"It goes from all your devices",
"Она пропадёт со всех ваших устройств"
],
[
"Delete",
"Удалить"
],
[
"Me",
"Я"
],
[
"Attach a file",
"Прикрепить файл"
],
[
"Remove the tag",
"Убрать метку"
],
[
"Remove the step",
"Убрать подзадачу"
],
[
"Remove the file",
"Удалить файл"
],
[
"Delete the comment",
"Удалить комментарий"
],
[
"Every day",
"Каждый день"
],
[
"Every week",
"Каждую неделю"
],
[
"Every month",
"Каждый месяц"
],
[
"Every year",
"Каждый год"
]
]);

const STARTS = [["Due ", "Срок "], ["Overdue ", "Просрочено "], ["Reminder ", "Напоминание "], ["Repeats ", "Повтор: "], ["Steps ", "Подзадачи "], ["Files ", "Файлы "], ["Done ", "Готово "], ["Planned for ", "В плане на "], ["Sending to ", "Отправляю на "], ["Receiving from ", "Принимаю от "], ["Sent to ", "Отправлено на "], ["Received from ", "Получено от "], ["Not sent to ", "Не отправлено на "], ["Not received from ", "Не получено от "], ["Updated ", "Обновлено "], ["As of ", "На "], ["Version ", "Версия "], ["Install ", "Установить "], ["Find ", "Найти "], ["Searching the web for ", "Ищу в интернете: "]];

const DATE_WORDS = new Map([["AM", "AM"], ["APRIL", "АПРЕЛЬ"], ["AUGUST", "АВГУСТ"], ["Apr", "апр"], ["April", "Апрель"], ["Aug", "авг"], ["August", "Август"], ["DECEMBER", "ДЕКАБРЬ"], ["Dec", "дек"], ["December", "Декабрь"], ["FEBRUARY", "ФЕВРАЛЬ"], ["Feb", "фев"], ["February", "Февраль"], ["Fri", "Пт"], ["Friday", "Пятница"], ["JANUARY", "ЯНВАРЬ"], ["JULY", "ИЮЛЬ"], ["JUNE", "ИЮНЬ"], ["Jan", "янв"], ["January", "Январь"], ["Jul", "июл"], ["July", "Июль"], ["Jun", "июн"], ["June", "Июнь"], ["MARCH", "МАРТ"], ["MAY", "МАЙ"], ["Mar", "мар"], ["March", "Март"], ["May", "мая"], ["Mon", "Пн"], ["Monday", "Понедельник"], ["NOVEMBER", "НОЯБРЬ"], ["Nov", "ноя"], ["November", "Ноябрь"], ["OCTOBER", "ОКТЯБРЬ"], ["Oct", "окт"], ["October", "Октябрь"], ["PM", "PM"], ["SEPTEMBER", "СЕНТЯБРЬ"], ["Sat", "Сб"], ["Saturday", "Суббота"], ["Sep", "сен"], ["September", "Сентябрь"], ["Sun", "Вс"], ["Sunday", "Воскресенье"], ["Thu", "Чт"], ["Thursday", "Четверг"], ["Today", "Сегодня"], ["Tue", "Вт"], ["Tuesday", "Вторник"], ["Wed", "Ср"], ["Wednesday", "Среда"]]);

const MARKS = /^[0-9:.,\-–/•·]+$/;

/** `text` as Isle shows it in Russian; as it is where there is no translation. */
export function tr(text) {
    if (typeof text !== 'string' || !text)
        return text;
    const found = LINES.get(text);
    if (found !== undefined)
        return found;
    for (const [start, russian] of STARTS) {
        if (text.startsWith(start) && text.length > start.length) {
            const rest = text.slice(start.length);
            return russian + tr(rest);
        }
    }
    // A line of parts joined by " · ": each part looked up.
    if (text.includes(' · ')) {
        const parts = text.split(' · ');
        const out = parts.map(part => tr(part));
        if (out.some((part, i) => part !== parts[i]))
            return out.join(' · ');
    }
    // A date or a time: every word a day's or month's name, or digits and marks.
    let any = false;
    const out = [];
    for (const part of text.split(' ')) {
        const at = part.search(/[,.]/);
        const [word, tail] = at > 0 ? [part.slice(0, at), part.slice(at)] : [part, ''];
        const russian = DATE_WORDS.get(word);
        if (russian !== undefined) {
            any = true;
            out.push(russian + tail);
        } else if (MARKS.test(part)) {
            out.push(part);
        } else {
            return text;
        }
    }
    return any ? out.join(' ') : text;
}
