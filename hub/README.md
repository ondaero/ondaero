# Isle hub — Isle Sync server (Raspberry Pi)

> **Retired.** This Python hub (protocol 1, plain port 47800) is replaced by
> [ondaero-hub](https://github.com/ondaero/ondaero-hub), in Rust, with protocol 2 over TLS (port 47801). The Rust hub
> reads this hub's database and certificate; see its README, "Moving from the Python hub". The GNOME extension here
> uses protocol 2 and falls back to this hub's GET lines only while protocol 2 is down. What follows is kept for
> history.

One server for all of a person's devices (`docs/sync.md`, protocol in `docs/sync-protocol.md`): each device joins
with its own token and keeps a WebSocket (`/v1/ws`) open; the shared timer, to-dos, what plays where and the phone's
remote go over it. The first hub's GET lines (`/note`, `/call`, `/battery`, `/device`, `/events`, `/reject`,
`/find`) still work, bridged to the devices.

- Server: a Raspberry Pi (here `my-pi`), service `isle-hub` (`python3 -m isle_hub` in `/opt/isle-hub/`), state in
  `/var/lib/isle-hub/sync.db`, setup token in `/etc/isle-hub/token`; port 47800, reached at the home network address and, away from home, over a VPN (NetBird here).
- Devices join with the setup token (`POST /v1/register`) and keep their own token: Isle Phone in its settings,
  Isle for Windows in `%APPDATA%\Isle\sync-token.txt`, GNOME in `~/.config/isle/sync-token.txt`.
- Health: `http://<server>:47800/health?token=…` lists the devices online and the first hub's listeners.
- Tests: `PYTHONPATH=. uv run --with aiohttp --with pytest --with pytest-aiohttp pytest tests`.

## Another computer (laptop)

1. NetBird connected on it.
2. Install the custom Isle (`install-local.ps1`, or copy `isle.exe` to `%LOCALAPPDATA%\Programs\Isle\`).
3. Copy `%APPDATA%\Isle\phone-token.txt` from this PC to the same place on the laptop (secret: copy it,
   don't paste it into chats).
4. Create `%APPDATA%\Isle\hub.txt` (the VPN address first, then the home one):

   ```
   http://100.64.0.10:47800
   http://192.168.1.20:47800
   ```

5. Restart Isle. It shows up in `/health` under its computer name.

## A Linux laptop (GNOME)

The GNOME extension listens to the hub too (`gnome-extension/src/phoneHub.js`, `phoneRules.js`) and joins Isle Sync
(`sync.js`, `syncRules.js`, wired in `controller.js` and `daemon.js`). Install Isle 1.8.6 (`get.sh`), copy those
files over the extension's `src/`, put `hub.txt`
and `phone-token.txt` (mode 600) in `~/.config/isle/`, then log out and back in (Wayland loads extensions only at
login). `journalctl -b _COMM=gnome-shell | grep "Isle hub"` shows its line.

## A computer on the Devices page

`hub/linux/isle-battery-report` (a user service, `isle-battery-report.service`) tells the hub a Linux laptop's
battery: `/device?id=<host>&name=…&level=…&charging=0|1`, on a change and every 2 minutes. The hub keeps each
computer's last word for those who connect later; Isle for Windows shows it on Devices (⚡ while charging) until
10 minutes pass without a word. The name shown: `~/.config/isle/device-name.txt`.
Install: copy the script to `~/.local/bin/`, the unit to `~/.config/systemd/user/`, then
`systemctl --user enable --now isle-battery-report`.

## Updating the hub

```
tar cf - isle_hub | ssh my-pi 'sudo tar xf - -C /opt/isle-hub && sudo systemctl restart isle-hub'
```
