// SPDX-License-Identifier: GPL-3.0-or-later

// The hub's tasks as this computer keeps them (ondaero-hub docs/protocol.md, tasks from 0.8.0 to 0.10.0), with no
// GNOME around them: what a welcome, a put or a delete does to what is kept here, what a change made here sends, and
// which changes are still the hub's to hear. The island keeps them (sync.js, tasksBridge.js); the Tasks window
// (tasksWindow.js) reads and asks through the same rules. Last change wins by `updated_ms`, as at the hub.

export const REPEATS = ['daily', 'weekly', 'monthly', 'yearly'];
export const MAX_TAGS = 20;
export const MAX_TAG = 32;
export const MAX_SUBTASKS = 100;

/** Nothing kept yet. */
export function emptyState() {
    return {me: null, spaces: [], members: [], lists: [], tasks: {}, unsent: {}, comments: {}, online: false,
        offset: 0, at: 0};
}

/** A state read back (a file, perhaps an older one): every part there. */
export function stateOf(json) {
    const state = {...emptyState(), ...(json && typeof json === 'object' ? json : {})};
    for (const key of ['spaces', 'members', 'lists'])
        state[key] = Array.isArray(state[key]) ? state[key] : [];
    for (const key of ['tasks', 'unsent', 'comments'])
        state[key] = state[key] && typeof state[key] === 'object' && !Array.isArray(state[key]) ? state[key] : {};
    return state;
}

const strings = value => Array.isArray(value) ? value.filter(v => typeof v === 'string' && v) : [];

/** A task as the hub says it, every field there; a field the hub leaves out keeps what was known (`old`). */
export function taskOf(json, old = null) {
    const has = key => Object.prototype.hasOwnProperty.call(json, key);
    const pick = (key, fallback) => has(key) ? json[key] : old?.[key] ?? fallback;
    const subtasks = has('subtasks') ? (Array.isArray(json.subtasks) ? json.subtasks : [])
        .filter(s => s && s.id && typeof s.title === 'string')
        .map((s, i) => ({id: String(s.id), title: s.title, done: Boolean(s.done),
            position: Number.isFinite(s.position) ? s.position : i}))
        .sort((a, b) => a.position - b.position) : old?.subtasks ?? [];
    const attachments = has('attachments') ? (Array.isArray(json.attachments) ? json.attachments : [])
        .filter(a => a && a.id)
        .map(a => ({id: String(a.id), name: a.name ?? 'file', size: Number(a.size) || 0, mime: a.mime ?? '',
            created_ms: Number(a.created_ms) || 0, by: a.by ?? ''})) : old?.attachments ?? [];
    return {
        id: String(json.id),
        title: pick('title', ''),
        done: Boolean(pick('done', false)),
        done_at_ms: pick('done_at_ms', null),
        created_ms: Number(pick('created_ms', 0)) || 0,
        updated_ms: Number(pick('updated_ms', 0)) || 0,
        list_id: pick('list_id', null),
        note: pick('note', '') ?? '',
        due_date: pick('due_date', null),
        due_time: pick('due_time', null),
        plan_day: pick('plan_day', null),
        remind_at_ms: pick('remind_at_ms', null),
        remind_repeat: pick('remind_repeat', null),
        pinned: Boolean(pick('pinned', false)),
        tags: has('tags') ? strings(json.tags) : old?.tags ?? [],
        subtasks,
        assignee_ids: has('assignee_ids') ? strings(json.assignee_ids) : old?.assignee_ids ?? [],
        attachments,
    };
}

/** What a put says of a task: everything but its files (the hub's alone). */
export function putOf(task) {
    const {attachments: _files, ...rest} = task;
    return {t: 'task', op: 'put', task: {...rest, done_at_ms: task.done ? task.done_at_ms ?? task.updated_ms : null}};
}

/** Whether the hub's word on `id` at `updatedMs` settles a change made here. */
export function settles(state, id, updatedMs) {
    if (!(id in state.unsent))
        return false;
    const deletedMs = state.unsent[id];
    const mine = deletedMs ?? state.tasks[id]?.updated_ms;
    return mine === undefined || updatedMs >= mine;
}

/** A task put from the hub, into the state; an older one never undoes a change the hub has not had yet. */
export function heardPut(state, json) {
    const mine = state.tasks[json.id] ?? null;
    const theirs = taskOf(json, mine);
    const waiting = theirs.id in state.unsent;
    if (settles(state, theirs.id, theirs.updated_ms))
        delete state.unsent[theirs.id];
    if (!(waiting && mine && mine.updated_ms > theirs.updated_ms) && !(state.unsent[theirs.id] > 0))
        state.tasks[theirs.id] = theirs;
    return state;
}

export function heardDelete(state, id, updatedMs = 0) {
    if (settles(state, id, updatedMs))
        delete state.unsent[id];
    const mine = state.tasks[id];
    if (!(id in state.unsent && mine && mine.updated_ms > updatedMs))
        delete state.tasks[id];
    delete state.comments[id];
    return state;
}

/** The hub's whole list (its welcome) beside the changes it has not had: what to keep, the rest still to send. */
export function heardWelcome(state, message) {
    state.me = message.me ?? state.me;
    if (Array.isArray(message.spaces))
        state.spaces = message.spaces;
    if (Array.isArray(message.members))
        state.members = message.members;
    if (Array.isArray(message.lists))
        state.lists = message.lists.slice().sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
    const server = {};
    for (const json of message.tasks ?? [])
        server[json.id] = taskOf(json, state.tasks[json.id] ?? null);
    const still = {};
    for (const [id, deletedMs] of Object.entries(state.unsent)) {
        const theirs = server[id];
        if (deletedMs) {
            if (theirs && theirs.updated_ms < deletedMs) {
                delete server[id];
                still[id] = deletedMs;
            }
        } else {
            const mine = state.tasks[id];
            if (mine && (!theirs || mine.updated_ms > theirs.updated_ms)) {
                server[id] = mine;
                still[id] = null;
            }
        }
    }
    state.tasks = server;
    state.unsent = still;
    return state;
}

export function heardList(state, list) {
    state.lists = [...state.lists.filter(l => l.id !== list.id), list].sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
    return state;
}

export function heardSpace(state, space) {
    state.spaces = [...state.spaces.filter(s => s.id !== space.id), space];
    return state;
}

export function heardMember(state, member) {
    state.members = [...state.members.filter(m => !(m.space_id === member.space_id && m.person_id === member.person_id)),
        member];
    return state;
}

/** Someone left a space; if it is this person, the space's lists and tasks go too (the hub sends no deletes). */
export function heardLeave(state, spaceId, personId) {
    state.members = state.members.filter(m => !(m.space_id === spaceId && m.person_id === personId));
    if (personId && personId === state.me?.person_id) {
        const gone = new Set(state.lists.filter(l => l.space_id === spaceId).map(l => l.id));
        state.lists = state.lists.filter(l => !gone.has(l.id));
        state.spaces = state.spaces.filter(s => s.id !== spaceId);
        for (const [id, task] of Object.entries(state.tasks)) {
            if (gone.has(task.list_id))
                delete state.tasks[id];
        }
    }
    return state;
}

export function heardComment(state, comment) {
    const list = (state.comments[comment.task_id] ?? []).filter(c => c.id !== comment.id);
    state.comments[comment.task_id] = [...list, comment].sort((a, b) => a.created_ms - b.created_ms);
    return state;
}

export function heardUncomment(state, id, taskId) {
    for (const key of taskId ? [taskId] : Object.keys(state.comments))
        state.comments[key] = (state.comments[key] ?? []).filter(c => c.id !== id);
    return state;
}

/** A change made here: newer than what was known, kept, and the put to send (now or when the hub is back). */
export function changeHere(state, task, now) {
    const old = state.tasks[task.id];
    const stamp = Math.max(now, (old?.updated_ms ?? 0) + 1);
    const next = {...taskOf(task, old ?? null), attachments: old?.attachments ?? [], updated_ms: stamp,
        created_ms: old?.created_ms || task.created_ms || stamp};
    if (next.done && !old?.done)
        next.done_at_ms = stamp;
    state.tasks[next.id] = next;
    state.unsent[next.id] = null;
    return putOf(next);
}

/** A task deleted here: gone at once, and the delete to send. */
export function deleteHere(state, id, now) {
    const stamp = Math.max(now, (state.tasks[id]?.updated_ms ?? 0) + 1);
    delete state.tasks[id];
    delete state.comments[id];
    state.unsent[id] = stamp;
    return {t: 'task', op: 'delete', id, updated_ms: stamp};
}

/** Every change the hub has not confirmed, again (each is taken once, by its stamp). */
export function unsentMessages(state) {
    return Object.entries(state.unsent).map(([id, deletedMs]) => deletedMs
        ? {t: 'task', op: 'delete', id, updated_ms: deletedMs}
        : state.tasks[id] ? putOf(state.tasks[id]) : null).filter(Boolean);
}

/** The space a task is in: its list's, else the default list's. */
export function spaceOf(state, task) {
    const list = state.lists.find(l => l.id === task?.list_id) ?? state.lists.find(l => l.default);
    return state.spaces.find(s => s.id === list?.space_id) ?? null;
}

/** Whether this person may only look at a task (a viewer of its space). */
export function viewOnly(state, task) {
    return spaceOf(state, task)?.role === 'viewer';
}

/** Who a task may be given to: the owners and editors of its space. */
export function assignable(state, task) {
    const space = spaceOf(state, task);
    return space ? state.members.filter(m => m.space_id === space.id && m.role !== 'viewer') : [];
}

/** Whether a task's space is shared (more than this person in it): comments and assignees show there. */
export function shared(state, task) {
    const space = spaceOf(state, task);
    return Boolean(space) && state.members.filter(m => m.space_id === space.id).length > 1;
}

/** "YYYY-MM-DD" of a day here. */
export function dayOf(date) {
    const pad = n => String(n).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function addDays(day, n) {
    const [y, m, d] = day.split('-').map(Number);
    return dayOf(new Date(y, m - 1, d + n));
}

const byDue = (a, b) => (a.due_date ?? '9999').localeCompare(b.due_date ?? '9999') ||
    (a.due_time ?? '99').localeCompare(b.due_time ?? '99') || a.created_ms - b.created_ms;

/** My day: chosen for today, and pinned ones chosen earlier and not done; pinned first. */
export function myDay(state, today, showDone = false) {
    return Object.values(state.tasks).filter(task => {
        const chosen = task.plan_day === today || (task.pinned && !task.done && task.plan_day && task.plan_day < today);
        return chosen && (showDone || !task.done);
    }).sort((a, b) => Number(b.pinned) - Number(a.pinned) || byDue(a, b));
}

/** The next seven days from today (late ones on today), by day: [[day, tasks]]. */
export function week(state, today) {
    const last = addDays(today, 6);
    const days = [];
    for (let i = 0; i < 7; i++)
        days.push([addDays(today, i), []]);
    for (const task of Object.values(state.tasks)) {
        if (task.done || !task.due_date || task.due_date > last)
            continue;
        const day = task.due_date < today ? today : task.due_date;
        days.find(([d]) => d === day)[1].push(task);
    }
    for (const [, tasks] of days)
        tasks.sort(byDue);
    return days;
}

/** A list's tasks (the default list takes those with none): open ones first, pinned on top. */
export function inList(state, listId, showDone = true) {
    const fallback = state.lists.find(l => l.default)?.id;
    return Object.values(state.tasks)
        .filter(task => (task.list_id ?? fallback) === listId && (showDone || !task.done))
        .sort((a, b) => Number(a.done) - Number(b.done) || Number(b.pinned) - Number(a.pinned) || byDue(a, b));
}

/** The tags with one more typed (# not needed), unless empty, already there or one too many. */
export function withTag(tags, typed) {
    const tag = (typed ?? '').trim().replace(/^#+/, '').trim().slice(0, MAX_TAG);
    if (!tag || tags.some(t => t.toLowerCase() === tag.toLowerCase()) || tags.length >= MAX_TAGS)
        return tags;
    return [...tags, tag];
}

/** The subtasks with one more typed at the end, unless empty or full. */
export function withSubtask(subtasks, typed, makeId) {
    const title = (typed ?? '').trim();
    if (!title || subtasks.length >= MAX_SUBTASKS)
        return subtasks;
    const position = Math.max(-1, ...subtasks.map(s => s.position)) + 1;
    return [...subtasks, {id: makeId(), title, done: false, position}];
}

/** "HH:MM" as typed ("9", "9:5", "0930"), or null. */
export function timeOf(text) {
    const digits = (text ?? '').trim();
    if (!digits)
        return null;
    const m = digits.match(/^(\d{1,2})(?::?(\d{1,2}))?$/);
    if (!m)
        return null;
    const [h, min] = [Number(m[1]), Number(m[2] ?? 0)];
    return h < 24 && min < 60 ? `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}` : null;
}

/** "YYYY-MM-DD" as typed (also "DD.MM.YYYY" and "MM/DD/YYYY"), or null. */
export function dateOf(text) {
    const t = (text ?? '').trim();
    let m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
    let [y, mo, d] = m ? [m[1], m[2], m[3]] : [];
    if (!m && (m = t.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/)))
        [d, mo, y] = [m[1], m[2], m[3]];
    else if (!m && (m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/)))
        [mo, d, y] = [m[1], m[2], m[3]];
    if (!m)
        return null;
    const date = new Date(Number(y), Number(mo) - 1, Number(d));
    if (date.getMonth() !== Number(mo) - 1)
        return null;
    return dayOf(date);
}

/** A file's size as people read it. */
export function sizeText(bytes) {
    if (bytes >= 1024 * 1024)
        return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
    if (bytes >= 1024)
        return `${Math.floor(bytes / 1024)} KB`;
    return `${bytes} B`;
}
