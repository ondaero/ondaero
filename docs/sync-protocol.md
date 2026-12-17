# Isle Sync — протокол (v1)

> **Устарело.** Это протокол 1 прежнего хаба на Python. Сейчас устройства работают по протоколу 2 через
> [ondaero-hub](https://github.com/ondaero/ondaero-hub) — описание в его
> [docs/protocol.md](https://github.com/ondaero/ondaero-hub/blob/main/docs/protocol.md). Ниже — для истории.

Сервер — `hub/isle_hub` (`python3 -m isle_hub`). Замысел — [sync.md](sync.md).

## Устройство и его токен

У каждого устройства свой токен; сервер хранит только его SHA-256.

| Запрос | Кто | Ответ |
|---|---|---|
| `POST /v1/register` `{"name","kind"}` | `Authorization: Bearer <токен настройки>` | `{"device", "token"}` |
| `POST /v1/pair/start` `{"name","kind"}` | любой | `{"pair_id", "code": "ABCD-EFGH", "expires_in"}` |
| `GET /v1/pair/<pair_id>` | тот, кто начал | `{"status":"pending"}` или `{"status":"approved","token","device"}` (один раз) |
| `POST /v1/pair/approve` `{"code"}` | устройство | `{"device"}` |
| `GET /v1/devices` | устройство | `{"devices": [...]}` |
| `DELETE /v1/devices/<id>` | устройство | `{"removed"}` |
| `POST /v1/files?name=<имя>` (тело — файл, до 512 МБ) | устройство | `{"id","name","size"}`; файл хранится сутки |
| `GET /v1/files/<id>` | устройство | сам файл |
| `GET /v1/app` | устройство | `{"version_code","version_name"}` свежей сборки Isle Phone (кладёт `phone/release.ps1`) |
| `GET /v1/app/apk` | устройство | сам APK |

`kind`: `phone`, `windows`, `gnome`, `other`. Токен настройки — бывший общий
токен хаба (`/etc/isle-hub/token`, `phone-token.txt` на устройствах): с ним
устройство регистрируется само, без кода.

## Соединение

`GET /v1/ws` — WebSocket; токен в `Authorization: Bearer …` или `?token=`.
Сервер пингует каждые 25 с. Сообщения — JSON-объекты с полем `t`.

Устройство (`device`): `{"id","name","kind","battery","charging","online","last_seen_ms"}`.

### От сервера

| `t` | Поля | Когда |
|---|---|---|
| `welcome` | `you`, `server_ms`, `devices`, `timer`, `tasks`, `media` (`{device_id: media}`), `settings`, `focus_log` | сразу после входа |
| `device` | `device` | устройство вошло, вышло, сменился заряд или имя |
| `device_removed` | `id` | устройство удалено |
| `event` | `from`, `kind` (`note`/`call`/`mixer`), `data` | событие другого устройства; `from: "hub"` — заметка самого сервера: батарея, напоминание задачи |
| `settings` | `data` — все общие настройки | общие настройки изменились |
| `focus_log` | `entry: {end_ms, minutes}` | фокус дошёл до конца (для статистики; сервер хранит 60 дней) |
| `command` | `from`, `name`, `args` | просьба этому устройству |
| `media` | `device`, `data` или `null` | у устройства заиграло, сменилось, кончилось |
| `timer` | `state`, иногда `finished`/`next` | таймер изменился; фаза закончилась |
| `task` | `op: "put"`, `task` / `op: "delete"`, `id`, `updated_ms` | задачу добавили, изменили, удалили |
| `pairing` | `code`, `name` | новое устройство просит войти |

Свои же `timer` и `task` устройство тоже получает обратно — так у всех одна
версия.

### От устройства

| `t` | Поля | Что делает сервер |
|---|---|---|
| `event` | `kind: "note"`, `data: {app,title,text,key,reply}` | остальным устройствам; `key` — ключ уведомления на телефоне, `reply: "1"` — на него можно ответить |
| `event` | `kind: "call"`, `data: {state,app,name,number}` | остальным; `state`: `ringing`, `missed`, `end` |
| `event` | `kind: "battery"`, `data: {level,charging}` | запоминает, шлёт всем `device`; при переходе порога из настроек — заметку остальным |
| `event` | `kind: "mixer"`, `data: {apps: [{id,name,level,muted}]}` | остальным (ответ компьютера на команду `mixer`) |
| `settings` | `data: {ключ: значение}` | сливает с общими настройками, шлёт всем `settings` |
| `command` | `to`, `name`, `args` | адресату: id устройства, `others`, `computers`, `phones`, `all` |
| `media` | `data: {title,artist,app,playing,position_ms,duration_ms,at_ms}` или `null` | остальным, помнит до выхода устройства |
| `timer` | `action`: `start`, `pause`, `stop`, `skip`, `phase` (`args.phase`), `config` (`args` = настройки), `set` (`args` = весь таймер, как его хранит сервер: так шлёт Windows, у которого свой таймер) | применяет, шлёт всем `timer` |
| `task` | `op: "put"`, `task: {id,title,done,done_at_ms,created_ms,updated_ms,due_ms}` | хранит, если новее; шлёт всем; в `due_ms` присылает всем заметку «Напоминание» |
| `task` | `op: "delete"`, `id`, `updated_ms` | то же |
| `rename` | `name` | новое имя устройства |

### Команды

| `name` | `args` | Кто выполняет |
|---|---|---|
| `reject` | — | телефон: отклонить звонок |
| `find` | — | телефон: громкий сигнал |
| `media` | `action`: `play_pause`, `next`, `previous` | устройство, где играет |
| `volume` | `level` 0–100 или `step` ±N, `mute` | компьютер |
| `dnd` | `on` | компьютер: «Не беспокоить» |
| `lock` | — | компьютер: заблокировать экран |
| `answer` | — | телефон: принять звонок (свой — через Android, мессенджера — его кнопкой) |
| `silence` | — | телефон: выключить звонок, пока звонят |
| `reply` | `key`, `text` | телефон: ответить на уведомление полем ответа самого приложения |
| `open` | `url` (только http/https) | открыть ссылку |
| `clip` | `text` | положить текст в буфер обмена |
| `file` | `id`, `name`, `size` | скачать файл из `/v1/files/<id>` в «Загрузки» |
| `key` | `key`: `next`, `previous` | компьютер: стрелка вправо или влево (слайды) |
| `power` | `action`: `sleep`, `shutdown` | компьютер: сон или выключение |
| `mixer` | `action`: `list`, `set` (`id`, `level` 0–100), `mute` (`id`, `muted`) | компьютер: звук приложений; отвечает событием `mixer` |

### Общие настройки

| Ключ | По умолчанию | Что значит |
|---|---|---|
| `focus_quiet` | `true` | во время фокуса: «Не беспокоить» на телефоне, без всплывающих уведомлений на компьютерах |
| `battery_low` | `20` | заметка остальным, когда батарея устройства опустилась до этого (0 — никогда) |
| `battery_full` | `80` | заметка, когда заряд дошёл до этого (0 — никогда) |
| `look` | — | внешний вид Isle Phone (одинаковый на всех телефонах человека) |

### Таймер

`state` — `TimerState` из `isle-core` и его настройки:
`{"phase":"idle|focus|short_break|long_break","running","ends_at_ms","started_at_ms","remaining_ms","duration_ms","completed_sessions","config":{focus_minutes,short_break_minutes,long_break_minutes,sessions_before_long_break,auto_start_breaks,auto_start_focus}}`.
Время — мс UTC; остаток устройство считает само от `ends_at_ms`, поправив на
разницу своих часов и `server_ms`.

### Задачи

`id` — строка, уникальная везде (UUID). Выигрывает изменение с большим
`updated_ms`; удаление хранится 30 дней.

## Прежний хаб

`/note`, `/call`, `/battery`, `/device`, `/events`, `/phone`, `/reject`,
`/find`, `/health` работают как раньше (с `?token=` настройки) и связаны с
новым: события из них уходят в WebSocket, события из WebSocket — в `/events`.
