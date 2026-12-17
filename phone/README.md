# Isle Phone

The phone's side of Isle Sync (`hub/`, `docs/sync.md`), instead of MacroDroid. It joins the server with the setup
token and keeps one WebSocket open (`/v1/ws`); no port is open on the phone.

Its screens (tabs):

- **Главная**: the shared timer (start, pause, skip, reset), focus minutes today and over the week, today's events
  from the phone's own calendars, what plays on each device with ⏮ ⏯ ⏭ that go to that device, the devices and
  their battery;
- **Задачи**: the to-do list shared with every device; a task may have a due time, and every device is reminded then;
- **Пульт**: each computer's music, volume, Do Not Disturb (GNOME), screen lock, its apps' sound, sleep and power
  off, and the presentation clicker (the volume buttons turn the slides while the tab is open);
- **Настройки**: the look (Внешний вид), what every device shares (quiet while focusing, battery warnings), the
  update from the server, the server's addresses and setup token, the phone's name, letting a computer in by its
  code, what is told and the permissions.

Beyond the app: the timer as a Live Update (a chip in the status bar and on the lock screen, Android 16+), the shade
notification with quick actions and a task typed into it, Quick Settings tiles (timer, music), home screen widgets
(timer, open tasks), launcher shortcuts, and «Отправить через Isle» in the share sheet (to a computer or another
phone: a link opens there, text goes to its clipboard, files to its Downloads). The computers send the Shelf's files
the same way (the send button on a file, then the device). While the server is away the timer keeps counting and the last
known state shows; the phone gives the server its timer once back.

It tells the other devices the phone's notifications, its calls and messengers' (with the caller's name from the
contacts), its battery and what plays on it (any player with a media session). The computers may ask it to decline
the call ringing, answer it or quieten it, answer a message through the chat's own reply field, ring to be found
(an alarm at full volume for half a minute), play, pause or skip, and take a link, text or file.

## Build

JDK 17 and the Android SDK (platform 35, build-tools 35); `local.properties` names the SDK
(`sdk.dir=C:/Users/<you>/Android/Sdk`).

```powershell
$env:JAVA_HOME = "C:\Program Files\Microsoft\jdk-17.0.21.103-hotspot"
.\gradlew.bat assembleRelease lintRelease
```

The APK is `app/build/outputs/apk/release/app-release.apk`, signed with the debug key for now. Unit tests:
`.\gradlew.bat testReleaseUnitTest`.

## Release

Raise `versionCode` and `versionName` in `app/build.gradle.kts`, then:

```powershell
.\release.ps1
```

It runs the unit tests and lint, builds, and puts the APK and its version on the server (`-Server`, an ssh host name,
`/var/lib/isle-hub/app`). Each phone finds it in Настройки → Обновление (and looks by itself every six hours); Android
asks before it installs. The build must be signed with the same key as the one installed.

## Install and set up from the computer

With USB or wireless debugging on (`adb devices` lists the phone):

```powershell
adb install -r app\build\outputs\apk\release\app-release.apk
foreach ($p in 'READ_PHONE_STATE','READ_CALL_LOG','READ_CONTACTS','ANSWER_PHONE_CALLS','POST_NOTIFICATIONS','READ_CALENDAR') {
    adb shell pm grant app.isle.phone android.permission.$p
}
adb shell cmd notification allow_listener app.isle.phone/app.isle.phone.NoteListener
adb shell dumpsys deviceidle whitelist +app.isle.phone
adb shell "am start -n app.isle.phone/.MainActivity --es hubs 'http://<hub>:47800,http://<hub-lan>:47800' --es token '<phone-token.txt>'"
```

Or open Isle Phone and fill in the server's addresses and the setup token (Настройки), then allow what it lists.
On Samsung, add it to Settings → Battery → Background usage limits → Never sleeping apps.
The server's `/health` lists the phone under `online:` once it is connected.
