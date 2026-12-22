<div align="center">

# Ondaero

**Одна экосистема для Windows, Linux и Android — в облаке Ondaero или на своём сервере.**

*One ecosystem for Windows, Linux and Android, in the Ondaero cloud or on your own server.*

[![License: GPL-3.0-or-later](https://img.shields.io/badge/license-GPL--3.0--or--later-blue.svg)](LICENSE)
![Windows](https://img.shields.io/badge/Windows-0078d4.svg)
![GNOME Shell 46–51](https://img.shields.io/badge/GNOME%20Shell-46%E2%80%9351-4a86cf.svg)
![Android 10+](https://img.shields.io/badge/Android-10%2B-3ddc84.svg)

</div>

Ondaero — это «остров» вверху экрана компьютера, приложение для Android и небольшой сервер, который
связывает все ваши устройства: что начато на одном, продолжается на другом.

## Что умеет

**Остров на компьютере** (Windows и Linux/GNOME):
- музыка с текстом песни в такт, системные уведомления, заряд;
- звонки с телефона — принять, без звука, отклонить; ответ на сообщение прямо из острова;
- таймер фокуса, задачи со сроками и напоминания, календарь;
- «Полка»: перетащите файл и отправьте на любое своё устройство;
- ассистент, работающий через ваших ИИ-агентов (Claude Code, Codex и другие).

**Телефон** (Android):
- таймер фокуса в строке состояния, «Не беспокоить» на время фокуса, виджеты;
- «Отправить через Ondaero»: ссылка, текст, фото или файл — на любое устройство;
- пульт для компьютера: музыка, громкость каждого приложения, сон и выключение, слайды;
- приложение само проверяет обновления.

**Сервер** (облако Ondaero или свой, например Raspberry Pi дома):
- общий таймер и задачи, уведомления телефона на компьютерах, файлы и буфер обмена между устройствами;
- тишина на всех устройствах во время фокуса;
- на своём сервере данные остаются у вас.

## Установка

| Компонент | Последний выпуск | Где работает |
|---|---|---|
| [Windows](https://github.com/ondaero/ondaero-windows) | [скачать](https://github.com/ondaero/ondaero-windows/releases/latest) | Windows 10 (2004+) и 11, x64 |
| [Android](https://github.com/ondaero/ondaero-android) | [скачать](https://github.com/ondaero/ondaero-android/releases/latest) | Android 10 и новее |
| [Linux](https://github.com/ondaero/ondaero-linux) | [скачать](https://github.com/ondaero/ondaero-linux/releases/latest) | GNOME Shell 46–51, x86_64 |
| [Ondaero Hub](https://github.com/ondaero/ondaero-hub), свой сервер | [выпуски](https://github.com/ondaero/ondaero-hub/releases/latest) | Linux с Docker, amd64 и arm64 |
| [Плагин для Obsidian](https://github.com/ondaero/obsidian-ondaero) | [скачать](https://github.com/ondaero/obsidian-ondaero/releases/latest) | Obsidian 1.11.4 и новее |
| Веб-приложение | [открыть](https://app.ondaero.com) | Chrome, Edge, Firefox, Safari |

Как установить и обновить, написано в README каждого компонента. Общий код Windows и Linux —
[ondaero-core](https://github.com/ondaero/ondaero-core).

Подключиться можно двумя способами: войти в аккаунт Ondaero по почте (сервер ведём мы) или поставить
[свой Ondaero Hub](https://github.com/ondaero/ondaero-hub#install-with-docker). Без подключения приложения для Windows и
Android работают только на этом устройстве.

iPhone и Mac не поддерживаются. Установщик для Windows пока не подписан.

## Что в этом репозитории

Здесь лежит прежний общий код, из которого выросли отдельные репозитории. Он не обновляется, а выпуск Isle 1.8.7 на
странице Releases — не текущая версия Ondaero. Файлы `README-isle.md`, `docs/`, `get.sh`, `CHANGELOG.md` и папки `hub`
и `phone` описывают прежние версии. Для установки и разработки используйте репозитории из таблицы.

## Происхождение и лицензия

Ondaero основан на **[Isle](https://github.com/zickrian/isle)** © zickrian и участники проекта,
распространяемом по лицензии GNU GPL версии 3 или новее. Ondaero значительно изменён и дополнен:
приложение для Android, сервер синхронизации, общий таймер и задачи, звонки и ответы, передача файлов
между устройствами, русский интерфейс. Описание исходного проекта — в [README-isle.md](README-isle.md).

Ondaero распространяется на тех же условиях — [GPL-3.0-or-later](LICENSE). Ondaero — независимый
проект и не связан с авторами Isle.
