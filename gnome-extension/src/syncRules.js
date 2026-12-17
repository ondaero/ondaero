// SPDX-License-Identifier: GPL-3.0-or-later

// Isle Sync's sums for GNOME (docs/sync-protocol.md), apart from the Shell: the shared timer as isled is told to
// follow it, the to-do list's changes both ways, and the song another device plays as the island shows it.

const CONFIG_KEYS = ['focus_minutes', 'short_break_minutes', 'long_break_minutes', 'sessions_before_long_break',
    'auto_start_breaks', 'auto_start_focus'];

/** A timer's config with its keys in one order, as text: two configs alike read alike. */
export function configKey(config) {
    return JSON.stringify(CONFIG_KEYS.map(key => config?.[key] ?? null));
}

/** What tells two timers apart for following: the phase, whether it runs, the config (times differ by the line's
 * delay). */
export function timerKey(state, config) {
    return `${state?.phase ?? 'idle'}|${Boolean(state?.running)}|${configKey(config)}`;
}

/** The calls (isled's Pomodoro1, as [method, ...args]) that bring the timer here to the server's. */
export function timerActions(here, hereConfig, there) {
    const actions = [];
    const config = there?.config;
    if (config && configKey(config) !== configKey(hereConfig)) {
        const whole = {};
        for (const key of CONFIG_KEYS)
            whole[key] = config[key];
        actions.push(['SetConfig', JSON.stringify(whole)]);
    }
    const phase = there?.phase ?? 'idle';
    const herePhase = here?.phase ?? 'idle';
    if (phase === 'idle') {
        if (herePhase !== 'idle')
            actions.push(['Stop']);
    } else if (phase !== herePhase) {
        actions.push(['StartPhase', phase]);
        if (!there.running)
            actions.push(['Pause']);
    } else if (Boolean(there.running) !== Boolean(here?.running)) {
        actions.push([there.running ? 'Start' : 'Pause']);
    }
    return actions;
}

/** The timer here told whole (`set`), as the server keeps it. */
export function timerMessage(state, config) {
    const args = {config: {}};
    for (const key of ['phase', 'running', 'ends_at_ms', 'started_at_ms', 'remaining_ms', 'duration_ms',
        'completed_sessions'])
        args[key] = state?.[key] ?? null;
    for (const key of CONFIG_KEYS)
        args.config[key] = config?.[key];
    if (args.phase === null)
        args.phase = 'idle';
    return {t: 'timer', action: 'set', args};
}

/** A random id in a UUID's form. */
export function newId(random = Math.random) {
    const hex = () => Math.floor(random() * 16).toString(16);
    const part = n => Array.from({length: n}, hex).join('');
    return `${part(8)}-${part(4)}-4${part(3)}-a${part(3)}-${part(12)}`;
}

/**
 * What the other devices have yet to hear of the tasks here (isled's list, `[{id, title, done, done_at_ms}]`):
 * `book` = {shared: {localId: sharedId}, known: {sharedId: [title, done]}}, brought up to date. The messages to send.
 */
export function taskChanges(items, book, now, makeId = newId) {
    const out = [];
    const here = new Set();
    for (const item of items ?? []) {
        let id = book.shared[item.id];
        if (!id) {
            id = makeId();
            book.shared[item.id] = id;
        }
        here.add(id);
        const known = book.known[id];
        if (known && known[0] === item.title && known[1] === Boolean(item.done))
            continue;
        book.known[id] = [item.title, Boolean(item.done)];
        out.push({
            t: 'task', op: 'put',
            task: {id, title: item.title, done: Boolean(item.done), done_at_ms: item.done_at_ms ?? null,
                created_ms: now, updated_ms: now},
        });
    }
    for (const id of Object.keys(book.known)) {
        if (!here.has(id)) {
            delete book.known[id];
            out.push({t: 'task', op: 'delete', id, updated_ms: now});
        }
    }
    // The ids of tasks gone, forgotten.
    const ids = new Set((items ?? []).map(item => String(item.id)));
    for (const local of Object.keys(book.shared)) {
        if (!ids.has(local))
            delete book.shared[local];
    }
    return out;
}

/** The local id of a task shared as `sharedId`, or null. */
export function localId(book, sharedId) {
    const found = Object.entries(book.shared).find(([, id]) => id === sharedId);
    return found ? Number(found[0]) : null;
}

/**
 * The calls (isled's Todo1, as [method, ...args]) that bring the list here to the server's `tasks`; with `whole`, the
 * tasks shared before and gone there go here too. A task to add is `['Add', title, sharedId, done]`: its id comes
 * back with it. `book.known` is what the server now has.
 */
export function taskActions(items, book, tasks, whole) {
    const actions = [];
    const byId = new Map((items ?? []).map(item => [item.id, item]));
    for (const task of tasks) {
        book.known[task.id] = [task.title, Boolean(task.done)];
        const id = localId(book, task.id);
        const item = id === null ? null : byId.get(id);
        if (!item) {
            actions.push(['Add', task.title, task.id, Boolean(task.done)]);
            continue;
        }
        if (task.title && item.title !== task.title)
            actions.push(['Rename', id, task.title]);
        if (Boolean(item.done) !== Boolean(task.done))
            actions.push(['SetDone', id, Boolean(task.done)]);
    }
    if (whole) {
        const there = new Set(tasks.map(task => task.id));
        for (const [local, shared] of Object.entries(book.shared)) {
            if (!there.has(shared) && byId.has(Number(local)))
                actions.push(['Remove', Number(local)]);
        }
        for (const id of Object.keys(book.known)) {
            if (!there.has(id))
                delete book.known[id];
        }
    }
    return actions;
}

/** The song playing here as the other devices hear of it; null for none. */
export function mediaMessage(nowPlaying, serverNow) {
    if (!nowPlaying?.available || !nowPlaying.title)
        return null;
    return {
        title: nowPlaying.title,
        artist: nowPlaying.artist ?? '',
        app: nowPlaying.identity ?? '',
        playing: nowPlaying.status === 'Playing',
        position_ms: Math.round((nowPlaying.position_us ?? 0) / 1000 +
            (nowPlaying.status === 'Playing' ? serverNow - nowPlaying.sampled_at_ms : 0)),
        duration_ms: Math.round((nowPlaying.length_us ?? 0) / 1000),
        at_ms: serverNow,
    };
}

// One playing comes first, then the one told last.
const rank = data => (data.playing ? 1e15 : 0) + (data.at_ms ?? 0);

/** The song of another device to show (the one playing told last), as [deviceId, data]; null for none. */
export function remoteOnShow(media, me) {
    let best = null;
    for (const [device, data] of Object.entries(media ?? {})) {
        if (device === me || !data?.title)
            continue;
        if (!best || rank(data) > rank(best[1]))
            best = [device, data];
    }
    return best;
}

/** Another device's song as isled's NowPlaying, its artist saying where; `localNow` and `offset` for its position. */
export function remoteNowPlaying(device, data, name, localNow, offset) {
    const place = name || 'другом устройстве';
    const late = data.playing ? Math.max(0, localNow + offset - (data.at_ms ?? 0)) : 0;
    return {
        available: true,
        identity: data.app ?? '',
        desktop_entry: '',
        status: data.playing ? 'Playing' : 'Paused',
        title: data.title,
        artist: data.artist ? `${data.artist} · на ${place}` : `на ${place}`,
        album: '',
        art_path: '',
        length_us: Math.round((data.duration_ms ?? 0) * 1000),
        position_us: Math.round(((data.position_ms ?? 0) + late) * 1000),
        sampled_at_ms: localNow,
        rate: 1,
        can_go_next: true,
        can_go_previous: true,
        can_play_pause: true,
        can_seek: false,
        resting: false,
        remote: device,
    };
}

/** What the island shows: the song playing here, else one playing elsewhere, else the one paused here, else the
 * last elsewhere. */
export function shownNowPlaying(local, remote) {
    const here = local?.available && local.title;
    if (here && local.status === 'Playing')
        return local;
    if (remote && (remote.status === 'Playing' || !here))
        return remote;
    return local;
}

/** A web link alone (only those open on another device). */
export function isLink(text) {
    return /^https?:\/\/\S+$/.test((text ?? '').trim());
}

/** A file name safe for this disk: no folders, no control characters. */
export function fileName(name) {
    const cleaned = [...String(name ?? '')].map(c => c < ' ' || c === '/' || c === '\\' ? '_' : c).join('')
        .trim().replace(/^\.+|\.+$/g, '');
    return cleaned.slice(0, 120) || 'file';
}

/** Whether to keep quiet: the shared timer on a running focus, and the shared settings want quiet then. */
export function focusQuiet(timer, settings) {
    return settings?.focus_quiet !== false && timer?.phase === 'focus' && timer?.running === true;
}
