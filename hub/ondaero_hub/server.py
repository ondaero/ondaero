# SPDX-License-Identifier: GPL-3.0-or-later
"""Isle Sync's server: devices with their own tokens, one WebSocket each, and what they share (docs/sync.md,
docs/sync-protocol.md). The first hub's GET requests (/note, /events, /phone…) still work beside it, so devices move
over one at a time.
"""

from __future__ import annotations

import asyncio
import contextlib
import hmac
import json
import logging
import os
import secrets
import time
from dataclasses import dataclass, field
from typing import Any
from urllib.parse import quote, urlencode, urlsplit

from aiohttp import WSMsgType, web

from isle_hub.pomodoro import Pomodoro
from isle_hub.store import Device, Store, now_ms

log = logging.getLogger("isle-hub")

PAIR_SECONDS = 600
PAIR_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
KEEPALIVE = 25.0
RING_FRESH = 60.0
COMPUTERS = ("windows", "gnome", "other")
LEGACY_PHONE = "legacy-phone"
# What a device may tell the others (the battery is the server's own business).
FORWARDED = ("note", "call", "mixer")
# The settings every device shares, as they start.
SETTINGS = {"focus_quiet": True, "battery_low": 20, "battery_full": 80}
SETTINGS_MAX = 32 * 1024
# Finished focus sessions kept for the statistics.
FOCUS_DAYS = 60
# Files handed from one device to another: how big, and how long kept.
FILE_MAX = 512 * 1024 * 1024
FILE_HOURS = 24


@dataclass(slots=True)
class Pairing:
    code: str
    name: str
    kind: str
    until: float
    token: str | None = None
    device: Device | None = None


@dataclass(slots=True, eq=False)
class LegacyListener:
    name: str
    queue: asyncio.Queue[str | None] = field(default_factory=lambda: asyncio.Queue(maxsize=200))


@dataclass(slots=True)
class LegacyDevice:
    name: str
    kind: str
    battery: int | None = None
    charging: bool = False


class Hub:
    def __init__(
        self, store: Store, setup_token: str, phone_url: str | None = None, data_dir: str | None = None
    ) -> None:
        self.store = store
        self.data_dir = data_dir
        self.settings: dict[str, Any] = {**SETTINGS, **(store.get("settings") or {})}
        self.focus_log: list[dict[str, int]] = store.get("focus_log") or []
        self._remind_task: asyncio.Task[None] | None = None
        self.setup_token = setup_token
        self.phone_url = phone_url
        self.sockets: dict[str, set[web.WebSocketResponse]] = {}
        self.devices: dict[str, Device] = {device.id: device for device in store.devices()}
        self.media: dict[str, dict[str, Any]] = {}
        self.pairings: dict[str, Pairing] = {}
        self.timer = Pomodoro.load(store.get("timer") or {})
        self._timer_task: asyncio.Task[None] | None = None
        # The first hub's listeners and what they are replayed as they come.
        self.legacy: set[LegacyListener] = set()
        self.legacy_phones: set[LegacyListener] = set()
        self.legacy_devices: dict[str, LegacyDevice] = {}
        self.legacy_lines: dict[str, str] = {}
        self.ringing: tuple[str, float] | None = None
        self.sent = 0

    # Who

    def device_of(self, request: web.Request) -> Device | None:
        header = request.headers.get("Authorization", "")
        bearer = header.startswith("Bearer ")
        token = header.removeprefix("Bearer ").strip() if bearer else request.query.get("token", "")
        if not token:
            return None
        device = self.store.device_by_token(token)
        return self.devices.get(device.id, device) if device else None

    def is_setup(self, token: str) -> bool:
        return bool(token) and hmac.compare_digest(token.encode(), self.setup_token.encode())

    def device_list(self) -> list[dict[str, Any]]:
        listed = [device.public(device.id in self.sockets) for device in self.devices.values()]
        for key, legacy in self.legacy_devices.items():
            listed.append(
                {
                    "id": key,
                    "name": legacy.name,
                    "kind": legacy.kind,
                    "battery": legacy.battery,
                    "charging": legacy.charging,
                    "online": True,
                    "last_seen_ms": 0,
                    "legacy": True,
                }
            )
        return listed

    # Sending

    async def send(self, message: dict[str, Any], to: str = "all", sender: str | None = None) -> int:
        """`message` to the devices `to` names (a device's id, "all", "others", "computers", "phones"); how many."""
        data = json.dumps(message, ensure_ascii=False)
        count = 0
        for device_id, sockets in list(self.sockets.items()):
            device = self.devices.get(device_id)
            if device is None or not self._addressed(device, to, sender):
                continue
            for socket in list(sockets):
                with contextlib.suppress(ConnectionError, RuntimeError):
                    await socket.send_str(data)
                    count += 1
        return count

    @staticmethod
    def _addressed(device: Device, to: str, sender: str | None) -> bool:
        match to:
            case "all":
                return True
            case "others":
                return device.id != sender
            case "computers":
                return device.kind in COMPUTERS and device.id != sender
            case "phones":
                return device.kind == "phone" and device.id != sender
            case _:
                return device.id == to

    def legacy_send(self, line: str, replay_key: str | None = None) -> None:
        if replay_key:
            self.legacy_lines[replay_key] = line
        for listener in list(self.legacy):
            with contextlib.suppress(asyncio.QueueFull):
                listener.queue.put_nowait(line)
        self.sent += 1

    async def device_changed(self, device_id: str) -> None:
        listed = next((item for item in self.device_list() if item["id"] == device_id), None)
        if listed:
            await self.send({"t": "device", "device": listed})

    # The timer

    async def timer_changed(self, transition: tuple[str, str] | None = None) -> None:
        self.store.put("timer", self.timer.dump())
        message: dict[str, Any] = {"t": "timer", "state": self.timer.state(now_ms())}
        if transition:
            message["finished"], message["next"] = transition
        await self.send(message)
        self._schedule_timer()

    def _schedule_timer(self) -> None:
        if self._timer_task:
            self._timer_task.cancel()
            self._timer_task = None
        if self.timer.ends_at_ms is not None:
            self._timer_task = asyncio.get_running_loop().create_task(self._timer_wake(self.timer.ends_at_ms))

    async def _timer_wake(self, at: int) -> None:
        await asyncio.sleep(max(0.0, (at - now_ms()) / 1000))
        lasted = self.timer.duration_ms
        transition = self.timer.tick(now_ms())
        if transition:
            self._timer_task = None
            if transition[0] == "focus":
                await self.focus_done(lasted)
            await self.timer_changed(transition)

    async def focus_done(self, lasted_ms: int) -> None:
        """A focus session ran to its end: kept for the statistics, and told."""
        entry = {"end_ms": now_ms(), "minutes": max(1, round(lasted_ms / 60000))}
        since = now_ms() - FOCUS_DAYS * 24 * 3600 * 1000
        self.focus_log = [kept for kept in self.focus_log if kept["end_ms"] >= since] + [entry]
        self.store.put("focus_log", self.focus_log)
        await self.send({"t": "focus_log", "entry": entry})

    # Shared settings: each key's last word wins.

    async def settings_changed(self, data: dict[str, Any]) -> None:
        merged = {**self.settings, **data}
        if len(json.dumps(merged)) > SETTINGS_MAX:
            return
        self.settings = merged
        self.store.put("settings", merged)
        await self.send({"t": "settings", "data": merged})

    # What the server itself tells: a low battery, a task's reminder.

    async def alert(self, title: str, text: str, about: Device | None = None) -> None:
        """A note from Isle to every device but the one it is about (over both the sockets and the first hub)."""
        data = {"app": "Isle", "title": title, "text": text}
        await self.send({"t": "event", "from": "hub", "kind": "note", "data": data}, "others", about and about.id)
        line = f"/note?{urlencode(data)}"
        for listener in list(self.legacy):
            if about is not None and listener.name == about.name:
                continue
            with contextlib.suppress(asyncio.QueueFull):
                listener.queue.put_nowait(line)

    async def battery_news(self, device: Device, before: int | None, level: int, charging: bool) -> None:
        low = int(self.settings.get("battery_low") or 0)
        full = int(self.settings.get("battery_full") or 0)
        if low and not charging and level <= low and (before is None or before > low):
            await self.alert("Батарея садится", f"{device.name}: осталось {level}%", device)
        elif full and charging and before is not None and before < full <= level:
            await self.alert("Заряжено", f"{device.name}: {level}%, можно отключать", device)

    def schedule_reminders(self) -> None:
        if self._remind_task:
            self._remind_task.cancel()
        self._remind_task = asyncio.get_running_loop().create_task(self._remind())

    async def _remind(self) -> None:
        last = self.store.get("reminded_ms")
        if last is None:
            last = now_ms()
            self.store.put("reminded_ms", last)
        while True:
            due = self.store.due_tasks(last)
            if not due:
                return
            await asyncio.sleep(max(0.0, (due[0]["due_ms"] - now_ms()) / 1000))
            now = now_ms()
            for task in self.store.due_tasks(last):
                if task["due_ms"] > now:
                    break
                await self.alert("Напоминание", task["title"])
            last = now
            self.store.put("reminded_ms", last)

    # What a device says over its socket

    async def received(self, device: Device, message: dict[str, Any]) -> None:
        kind = message.get("t")
        if kind == "event":
            await self.event(device, str(message.get("kind", "")), message.get("data") or {})
        elif kind == "settings":
            data = message.get("data")
            if isinstance(data, dict):
                await self.settings_changed(data)
        elif kind == "command":
            name = str(message.get("name", ""))
            args = message.get("args") or {}
            to = str(message.get("to", "others"))
            sent = await self.send({"t": "command", "from": device.id, "name": name, "args": args}, to, device.id)
            if name in ("reject", "find") and to in ("phones", "others", "all"):
                sent += await self.legacy_phone_ask(name)
            if name == "reject":
                await self.call_ended()
            log.info("%s asks %s of %s (%d)", device.name, name, to, sent)
        elif kind == "media":
            data = message.get("data")
            if isinstance(data, dict) and data.get("title"):
                data = {**data, "at_ms": int(data.get("at_ms") or now_ms())}
                self.media[device.id] = data
            else:
                data = None
                self.media.pop(device.id, None)
            await self.send({"t": "media", "device": device.id, "data": data}, "others", device.id)
        elif kind == "timer":
            transition = self.timer.apply(str(message.get("action", "")), message.get("args") or {}, now_ms())
            await self.timer_changed(transition)
        elif kind == "task":
            await self.task(message)
        elif kind == "rename":
            self.store.rename_device(device.id, str(message.get("name", "")))
            device.name = str(message.get("name", "")).strip()[:40] or device.name
            await self.device_changed(device.id)

    async def event(self, device: Device, kind: str, data: dict[str, Any]) -> None:
        """A note, a call or the battery: to the other devices, and to the first hub's listeners."""
        values = {key: str(value) for key, value in data.items() if value is not None}
        if kind == "battery":
            try:
                level = max(0, min(100, int(values.get("level", ""))))
            except ValueError:
                return
            charging = values.get("charging") in ("1", "true", "True")
            before = device.battery
            self.store.set_battery(device, level, charging)
            await self.battery_news(device, before, level, charging)
            await self.device_changed(device.id)
            if device.kind == "phone":
                self.legacy_send(f"/battery?{urlencode({'level': level})}", "battery")
            else:
                self.legacy_send(
                    "/device?"
                    + urlencode({"id": device.id, "name": device.name, "level": level, "charging": int(charging)}),
                    f"device:{device.id}",
                )
            return
        if kind not in FORWARDED:
            return
        await self.send({"t": "event", "from": device.id, "kind": kind, "data": data}, "others", device.id)
        if kind == "mixer":
            return
        line = f"/{kind}?{urlencode(values)}"
        if kind == "call":
            ring = call_state(values.get("state", "")) == "ring"
            self.ringing = (line, time.monotonic()) if ring else None
        self.legacy_send(line)

    async def call_ended(self) -> None:
        self.ringing = None
        self.legacy_send("/call?state=end")
        await self.send({"t": "event", "from": "hub", "kind": "call", "data": {"state": "end"}})

    async def task(self, message: dict[str, Any]) -> None:
        if message.get("op") == "delete":
            task_id = str(message.get("id", ""))
            updated = int(message.get("updated_ms") or now_ms())
            if self.store.delete_task(task_id, updated):
                await self.send({"t": "task", "op": "delete", "id": task_id, "updated_ms": updated})
                self.schedule_reminders()
            return
        kept = self.store.put_task(message.get("task") or {})
        if kept:
            await self.send({"t": "task", "op": "put", "task": kept})
            self.schedule_reminders()

    async def legacy_phone_ask(self, name: str) -> int:
        """`/reject` or `/find` to Isle Phone's first version (`/phone`), or, for a call, to MacroDroid."""
        count = 0
        for listener in list(self.legacy_phones):
            with contextlib.suppress(asyncio.QueueFull):
                listener.queue.put_nowait(f"/{name}")
                count += 1
        if count == 0 and name == "reject" and self.phone_url:
            count = int(await tell_phone(self.phone_url, self.setup_token))
        return count


def call_state(state: str) -> str:
    state = state.lower()
    if any(word in state for word in ("пропущ", "missed", "пропущений")):
        return "missed"
    if any(word in state for word in ("ring", "incoming", "входящ", "вхідн")):
        return "ring"
    return "end"


async def tell_phone(url: str, token: str) -> bool:
    target = urlsplit(url)
    host, port = target.hostname or "", target.port or 80
    query = "&".join(part for part in (target.query, urlencode({"token": token})) if part)
    try:
        reader, writer = await asyncio.wait_for(asyncio.open_connection(host, port), 6)
        writer.write(f"GET {target.path or '/'}?{query} HTTP/1.1\r\nHost: {host}\r\nConnection: close\r\n\r\n".encode())
        await writer.drain()
        status = await asyncio.wait_for(reader.readline(), 6)
        writer.close()
    except (OSError, TimeoutError) as error:
        log.warning("phone not reached: %s", error)
        return False
    parts = status.decode("latin-1").split(" ")
    return len(parts) > 1 and parts[1].startswith("2")


HUB: web.AppKey[Hub] = web.AppKey("hub", Hub)


def hub_of(request: web.Request) -> Hub:
    return request.app[HUB]


async def body(request: web.Request) -> dict[str, Any]:
    try:
        data = await request.json()
    except (json.JSONDecodeError, UnicodeDecodeError):
        raise web.HTTPBadRequest(text="JSON expected") from None
    if not isinstance(data, dict):
        raise web.HTTPBadRequest(text="JSON object expected")
    return data


# /v1: devices


async def register(request: web.Request) -> web.Response:
    """A device made with the server's setup token (self-host, or moving from the first hub)."""
    hub = hub_of(request)
    token = request.headers.get("Authorization", "").removeprefix("Bearer ").strip()
    if not hub.is_setup(token):
        raise web.HTTPForbidden(text="setup token expected")
    data = await body(request)
    device, own = hub.store.add_device(str(data.get("name", "")), str(data.get("kind", "")))
    hub.devices[device.id] = device
    log.info("registered %s (%s)", device.name, device.kind)
    await hub.device_changed(device.id)
    return web.json_response({"device": device.public(False), "token": own})


async def pair_start(request: web.Request) -> web.Response:
    """A device without a token asks to join: it shows the code, a device already in approves it."""
    hub = hub_of(request)
    data = await body(request)
    for key in [key for key, pairing in hub.pairings.items() if pairing.until < time.monotonic()]:
        del hub.pairings[key]
    if len(hub.pairings) > 50:
        raise web.HTTPTooManyRequests()
    code = "".join(secrets.choice(PAIR_ALPHABET) for _ in range(8))
    pair_id = secrets.token_urlsafe(16)
    hub.pairings[pair_id] = Pairing(
        code=code,
        name=str(data.get("name", ""))[:40],
        kind=str(data.get("kind", "")),
        until=time.monotonic() + PAIR_SECONDS,
    )
    await hub.send({"t": "pairing", "code": code, "name": data.get("name", "")})
    return web.json_response({"pair_id": pair_id, "code": f"{code[:4]}-{code[4:]}", "expires_in": PAIR_SECONDS})


async def pair_status(request: web.Request) -> web.Response:
    hub = hub_of(request)
    pairing = hub.pairings.get(request.match_info["pair_id"])
    if pairing is None or pairing.until < time.monotonic():
        raise web.HTTPNotFound(text="no such pairing")
    if pairing.token is None:
        return web.json_response({"status": "pending"})
    del hub.pairings[request.match_info["pair_id"]]
    assert pairing.device is not None
    return web.json_response({"status": "approved", "token": pairing.token, "device": pairing.device.public(False)})


async def pair_approve(request: web.Request) -> web.Response:
    hub = hub_of(request)
    approver = hub.device_of(request)
    if approver is None:
        raise web.HTTPUnauthorized()
    code = str((await body(request)).get("code", "")).upper().replace("-", "").replace(" ", "")
    pairing = next(
        (
            item
            for item in hub.pairings.values()
            if item.token is None and item.until >= time.monotonic() and hmac.compare_digest(item.code, code)
        ),
        None,
    )
    if pairing is None:
        raise web.HTTPNotFound(text="no such code")
    device, token = hub.store.add_device(pairing.name, pairing.kind)
    hub.devices[device.id] = device
    pairing.device, pairing.token = device, token
    log.info("%s let in %s (%s)", approver.name, device.name, device.kind)
    await hub.device_changed(device.id)
    return web.json_response({"device": device.public(False)})


async def devices_list(request: web.Request) -> web.Response:
    hub = hub_of(request)
    if hub.device_of(request) is None:
        raise web.HTTPUnauthorized()
    return web.json_response({"devices": hub.device_list()})


async def device_remove(request: web.Request) -> web.Response:
    hub = hub_of(request)
    if hub.device_of(request) is None:
        raise web.HTTPUnauthorized()
    device_id = request.match_info["device_id"]
    if not hub.store.remove_device(device_id):
        raise web.HTTPNotFound()
    hub.devices.pop(device_id, None)
    hub.media.pop(device_id, None)
    for socket in hub.sockets.pop(device_id, set()):
        await socket.close(code=4001, message=b"removed")
    await hub.send({"t": "device_removed", "id": device_id})
    return web.json_response({"removed": device_id})


async def socket(request: web.Request) -> web.WebSocketResponse:
    hub = hub_of(request)
    device = hub.device_of(request)
    if device is None:
        raise web.HTTPUnauthorized(text="device token expected")
    ws = web.WebSocketResponse(heartbeat=KEEPALIVE, max_msg_size=256 * 1024)
    await ws.prepare(request)
    first = device.id not in hub.sockets
    hub.sockets.setdefault(device.id, set()).add(ws)
    hub.store.seen(device)
    log.info("%s (%s) connected", device.name, device.kind)
    await ws.send_json(
        {
            "t": "welcome",
            "you": device.public(True),
            "server_ms": now_ms(),
            "devices": hub.device_list(),
            "timer": hub.timer.state(now_ms()),
            "tasks": hub.store.tasks(),
            "media": hub.media,
            "settings": hub.settings,
            "focus_log": hub.focus_log,
        }
    )
    if first:
        await hub.device_changed(device.id)
    try:
        async for message in ws:
            if message.type != WSMsgType.TEXT:
                continue
            try:
                data = json.loads(message.data)
            except json.JSONDecodeError:
                continue
            if isinstance(data, dict):
                await hub.received(device, data)
    finally:
        sockets = hub.sockets.get(device.id, set())
        sockets.discard(ws)
        if not sockets:
            hub.sockets.pop(device.id, None)
            hub.store.seen(device)
            if hub.media.pop(device.id, None) is not None:
                await hub.send({"t": "media", "device": device.id, "data": None})
            await hub.device_changed(device.id)
        log.info("%s left", device.name)
    return ws


# The first hub's requests (GET with ?token=, the setup token)


def legacy_checked(request: web.Request) -> dict[str, str]:
    hub = hub_of(request)
    values = dict(request.query)
    if not hub.is_setup(values.pop("token", "")):
        raise web.HTTPForbidden()
    return values


async def legacy_told(request: web.Request) -> web.Response:
    """/note, /call, /battery, /device from MacroDroid or a computer of the first hub."""
    hub = hub_of(request)
    values = legacy_checked(request)
    path = request.path
    line = f"{path}?{urlencode(values)}"
    if path == "/battery":
        try:
            level = max(0, min(100, int(values.get("level", ""))))
        except ValueError:
            raise web.HTTPBadRequest() from None
        if not any(device.kind == "phone" for device in hub.devices.values()):
            hub.legacy_devices[LEGACY_PHONE] = LegacyDevice("Телефон", "phone", level)
            await hub.device_changed(LEGACY_PHONE)
        hub.legacy_send(line, "battery")
    elif path == "/device":
        device_id = values.get("id", "")[:40]
        if not device_id:
            raise web.HTTPBadRequest()
        try:
            level = max(0, min(100, int(values.get("level", ""))))
        except ValueError:
            raise web.HTTPBadRequest() from None
        key = f"legacy:{device_id}"
        name = values.get("name") or device_id
        charging = values.get("charging") in ("1", "true", "yes")
        # A computer joined by its own line under the same name: its battery, not a second device.
        joined = next((d for d in hub.devices.values() if d.name == name and d.kind != "phone"), None)
        if joined is not None:
            hub.store.set_battery(joined, level, charging)
            if hub.legacy_devices.pop(key, None) is not None:
                await hub.send({"t": "device_removed", "id": key})
            await hub.device_changed(joined.id)
        else:
            if key not in hub.legacy_devices and len(hub.legacy_devices) >= 20:
                raise web.HTTPBadRequest()
            hub.legacy_devices[key] = LegacyDevice(name, "other", level, charging)
            await hub.device_changed(key)
        hub.legacy_send(line, f"device:{device_id}")
    else:
        kind = path.removeprefix("/")
        if kind == "call":
            ring = call_state(values.get("state", "")) == "ring"
            hub.ringing = (line, time.monotonic()) if ring else None
        hub.legacy_send(line)
        # To the computers only: a phone shown its own notes again would tell them once more (MacroDroid sees
        # every notification, Isle Phone's too), round and round.
        await hub.send({"t": "event", "from": LEGACY_PHONE, "kind": kind, "data": values}, "computers")
    log.info("%s (first hub) → %d listening", path, len(hub.legacy))
    return web.Response(status=204)


async def legacy_stream(request: web.Request, phone: bool) -> web.StreamResponse:
    hub = hub_of(request)
    values = legacy_checked(request)
    name = (values.get("client") or ("phone" if phone else "isle"))[:40]
    listener = LegacyListener(name)
    pool = hub.legacy_phones if phone else hub.legacy
    response = web.StreamResponse(headers={"Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-cache"})
    await response.prepare(request)
    if not phone:
        for line in hub.legacy_lines.values():
            listener.queue.put_nowait(line)
        if hub.ringing and time.monotonic() - hub.ringing[1] < RING_FRESH:
            listener.queue.put_nowait(hub.ringing[0])
    for old in [other for other in pool if other.name == name]:
        pool.discard(old)
        with contextlib.suppress(asyncio.QueueFull):
            old.queue.put_nowait(None)
    pool.add(listener)
    log.info("%s%s listens (first hub)", "phone " if phone else "", name)
    try:
        while True:
            try:
                line = await asyncio.wait_for(listener.queue.get(), KEEPALIVE)
            except TimeoutError:
                line = ":"
            if line is None:
                break
            await response.write(line.encode() + b"\n")
    except (ConnectionError, RuntimeError):
        pass
    finally:
        pool.discard(listener)
    return response


async def legacy_events(request: web.Request) -> web.StreamResponse:
    return await legacy_stream(request, phone=False)


async def legacy_phone(request: web.Request) -> web.StreamResponse:
    return await legacy_stream(request, phone=True)


async def legacy_ask(request: web.Request) -> web.Response:
    """/reject and /find from a computer of the first hub: to the phone, whichever app it runs."""
    hub = hub_of(request)
    legacy_checked(request)
    name = request.path.removeprefix("/")
    count = await hub.send({"t": "command", "from": "hub", "name": name, "args": {}}, "phones")
    count += await hub.legacy_phone_ask(name)
    if name == "reject" and count:
        await hub.call_ended()
    return web.Response(status=204 if count else 503)


# Files from one device to another (the share sheet's «Отправить на ПК»): kept a day, then gone.


def files_dir(hub: Hub) -> str:
    if not hub.data_dir:
        raise web.HTTPNotFound()
    path = os.path.join(hub.data_dir, "files")
    os.makedirs(path, exist_ok=True)
    return path


async def file_put(request: web.Request) -> web.Response:
    hub = hub_of(request)
    if hub.device_of(request) is None:
        raise web.HTTPUnauthorized()
    folder = files_dir(hub)
    old = time.time() - FILE_HOURS * 3600
    for name in os.listdir(folder):
        with contextlib.suppress(OSError):
            if os.path.getmtime(os.path.join(folder, name)) < old:
                os.remove(os.path.join(folder, name))
    name = os.path.basename(request.query.get("name", "") or "file")[:200]
    file_id = secrets.token_urlsafe(18)
    path = os.path.join(folder, file_id)
    size = 0
    try:
        with open(path, "wb") as out:
            async for chunk in request.content.iter_chunked(256 * 1024):
                size += len(chunk)
                if size > FILE_MAX:
                    raise web.HTTPRequestEntityTooLarge(max_size=FILE_MAX, actual_size=size)
                out.write(chunk)
    except BaseException:
        with contextlib.suppress(OSError):
            os.remove(path)
        raise
    with open(path + ".name", "w", encoding="utf-8") as out:
        out.write(name)
    return web.json_response({"id": file_id, "name": name, "size": size})


async def file_get(request: web.Request) -> web.StreamResponse:
    hub = hub_of(request)
    if hub.device_of(request) is None:
        raise web.HTTPUnauthorized()
    file_id = request.match_info["file_id"]
    if not file_id.replace("-", "").replace("_", "").isalnum():
        raise web.HTTPNotFound()
    path = os.path.join(files_dir(hub), file_id)
    if not os.path.isfile(path):
        raise web.HTTPNotFound()
    name = read(path + ".name") or "file"
    response = web.FileResponse(path)
    response.headers["Content-Disposition"] = f"attachment; filename*=UTF-8''{quote(name)}"
    return response


# Isle Phone's newest build, put there by phone/release.ps1: the app updates itself from it.


async def app_info(request: web.Request) -> web.Response:
    hub = hub_of(request)
    if hub.device_of(request) is None:
        raise web.HTTPUnauthorized()
    text = read(os.path.join(hub.data_dir or "", "app", "app.json"))
    if not text:
        raise web.HTTPNotFound()
    return web.json_response(json.loads(text))


async def app_apk(request: web.Request) -> web.StreamResponse:
    hub = hub_of(request)
    if hub.device_of(request) is None:
        raise web.HTTPUnauthorized()
    path = os.path.join(hub.data_dir or "", "app", "isle-phone.apk")
    if not hub.data_dir or not os.path.isfile(path):
        raise web.HTTPNotFound()
    return web.FileResponse(path, headers={"Content-Type": "application/vnd.android.package-archive"})


async def health(request: web.Request) -> web.Response:
    hub = hub_of(request)
    token = request.query.get("token", "")
    if not hub.is_setup(token) and hub.device_of(request) is None:
        raise web.HTTPForbidden()
    online = ", ".join(sorted(hub.devices[key].name for key in hub.sockets if key in hub.devices)) or "nobody"
    first = ", ".join(sorted(listener.name for listener in hub.legacy)) or "nobody"
    phones = ", ".join(sorted(listener.name for listener in hub.legacy_phones)) or "none"
    return web.Response(text=f"online: {online}\nlistening: {first}\nphone app: {phones}\nsent: {hub.sent}\n")


def make_app(hub: Hub) -> web.Application:
    app = web.Application()
    app[HUB] = hub

    async def started(_app: web.Application) -> None:
        hub._schedule_timer()
        hub.schedule_reminders()

    async def stopping(_app: web.Application) -> None:
        # Open lines closed, so a restart takes a moment, not systemd's whole wait.
        for sockets in list(hub.sockets.values()):
            for ws in list(sockets):
                await ws.close(code=1001, message=b"restart")
        for listener in [*hub.legacy, *hub.legacy_phones]:
            with contextlib.suppress(asyncio.QueueFull):
                listener.queue.put_nowait(None)

    app.on_startup.append(started)
    app.on_shutdown.append(stopping)
    app.add_routes(
        [
            web.post("/v1/register", register),
            web.post("/v1/pair/start", pair_start),
            web.get("/v1/pair/{pair_id}", pair_status),
            web.post("/v1/pair/approve", pair_approve),
            web.get("/v1/devices", devices_list),
            web.delete("/v1/devices/{device_id}", device_remove),
            web.get("/v1/ws", socket),
            web.post("/v1/files", file_put),
            web.get("/v1/files/{file_id}", file_get),
            web.get("/v1/app", app_info),
            web.get("/v1/app/apk", app_apk),
            web.get("/note", legacy_told),
            web.get("/call", legacy_told),
            web.get("/battery", legacy_told),
            web.get("/device", legacy_told),
            web.get("/events", legacy_events),
            web.get("/phone", legacy_phone),
            web.get("/reject", legacy_ask),
            web.get("/find", legacy_ask),
            web.get("/health", health),
        ]
    )
    return app


def read(path: str) -> str:
    try:
        with open(path, encoding="utf-8") as file:
            return file.read().strip()
    except OSError:
        return ""


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    token = read(os.environ.get("ISLE_HUB_TOKEN_FILE", "/etc/isle-hub/token"))
    if len(token) < 16:
        raise SystemExit("the setup token is missing or too short")
    phone_url = read(os.environ.get("ISLE_HUB_PHONE_FILE", "/etc/isle-hub/phone-url")) or None
    database = os.environ.get("ISLE_HUB_DB", "/var/lib/isle-hub/sync.db")
    store = Store(database)
    port = int(os.environ.get("ISLE_HUB_PORT", "47800"))
    hub = Hub(store, token, phone_url, os.path.dirname(database))
    web.run_app(make_app(hub), port=port, print=None, access_log=None)
