// SPDX-License-Identifier: GPL-3.0-or-later

// Tasks, the first page of Ondaero's window (Settings' pages beside it): My day, the next seven days and each list,
// a task's page with its due date apart from its reminder (which may repeat), pinning, tags, steps, who it is for,
// files and comments, as the hub keeps them (tasksLink.js, taskRules.js). A list this person only views is shown,
// never changed. Changes made while the hub is away are kept and sent once it is reached.

import Adw from 'gi://Adw';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk';

import {patched} from './ruPatch.js';
import {tr} from './ruRules.js';
import * as Rules from './taskRules.js';
import {TasksLink, newId} from './tasksLink.js';

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const REPEAT_NAMES = ['Never', 'Every day', 'Every week', 'Every month', 'Every year'];

/** Text a GTK model or a tooltip holds (the Russian patch reaches labels only). */
const say = text => patched() ? tr(text) : text;

const today = () => Rules.dayOf(new Date());

/** "Today", "Tomorrow", "Wed, Dec 18" (and the year when it is not this one). */
function dayName(day) {
    if (day === today())
        return 'Today';
    if (day === Rules.addDays(today(), 1))
        return 'Tomorrow';
    if (day === Rules.addDays(today(), -1))
        return 'Yesterday';
    const [y, m, d] = day.split('-').map(Number);
    const date = new Date(y, m - 1, d);
    const year = y === new Date().getFullYear() ? '' : ` ${y}`;
    return `${DAYS[date.getDay()]}, ${MONTHS[m - 1]} ${d}${year}`;
}

function momentName(ms) {
    const date = new Date(ms);
    const time = `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
    return `${dayName(Rules.dayOf(date))} ${time}`;
}

/** What a row says of a task under its title, parts joined by " · ". */
function chips(state, task, {list = false} = {}) {
    const parts = [];
    if (task.due_date) {
        const late = !task.done && task.due_date < today();
        parts.push(`${late ? 'Overdue' : 'Due'} ${dayName(task.due_date)}${task.due_time ? ` ${task.due_time}` : ''}`);
    }
    if (task.remind_at_ms)
        parts.push(`Reminder ${momentName(task.remind_at_ms)}`);
    if (task.remind_at_ms && task.remind_repeat)
        parts.push(`Repeats ${task.remind_repeat}`);
    if (task.subtasks.length)
        parts.push(`Steps ${task.subtasks.filter(s => s.done).length}/${task.subtasks.length}`);
    if (task.attachments.length)
        parts.push(`Files ${task.attachments.length}`);
    for (const tag of task.tags)
        parts.push(`#${tag}`);
    const names = task.assignee_ids.map(id => personName(state, id)).filter(Boolean);
    if (names.length)
        parts.push(`For ${names.join(', ')}`);
    if (list) {
        const name = state.lists.find(l => l.id === task.list_id)?.name;
        if (name)
            parts.push(name);
    }
    return parts.join(' · ');
}

function personName(state, id) {
    if (id === state.me?.person_id)
        return 'Me';
    return state.members.find(m => m.person_id === id)?.name ?? '';
}

/** The views: My day, the week, then each list ("Space · List" when there is more than one space). */
function viewsOf(state) {
    const views = [['myday', 'My day'], ['week', 'Next 7 days']];
    const many = new Set(state.lists.map(l => l.space_id)).size > 1;
    for (const list of state.lists) {
        const space = state.spaces.find(s => s.id === list.space_id);
        views.push([`list:${list.id}`, many && space ? `${space.name} · ${list.name}` : list.name]);
    }
    return views;
}

const canChangeList = (state, list) => state.spaces.find(s => s.id === list?.space_id)?.role !== 'viewer';

// Whether two copies of a task say the same, stamps and files aside.
function sameTask(a, b) {
    const plain = ({updated_ms: _u, done_at_ms: _d, attachments: _f, ...rest}) => JSON.stringify(rest);
    return plain(a) === plain(b);
}

/** Builds the Tasks page into the Settings `window`. */
export function tasksPage(window) {
    const page = new Adw.PreferencesPage({title: 'Tasks', name: 'tasks', icon_name: 'object-select-symbolic'});
    let view = 'myday';
    let views = [];
    let settingViews = false;
    let rebuild = 0;
    let editor = null;
    const toast = title => window.add_toast?.(new Adw.Toast({title}));

    const link = new TasksLink(what => {
        if (what.startsWith('comments:')) {
            editor?.commentsChanged(what.slice('comments:'.length));
            return;
        }
        schedule();
        editor?.stateChanged();
    });
    window.connect('close-request', () => {
        editor?.flush();
        link.destroy();
        return false;
    });

    // The top: which view, the hub's state, lists made and renamed, adding a task.
    const top = new Adw.PreferencesGroup();
    page.add(top);
    const viewRow = new Adw.ComboRow({title: 'Show', model: new Gtk.StringList()});
    top.add(viewRow);
    const away = new Adw.ActionRow({title: 'The hub is not reached',
        subtitle: 'Changes are kept here and sent once it is', visible: false});
    away.add_prefix(new Gtk.Image({icon_name: 'network-offline-symbolic'}));
    top.add(away);
    const listButtons = new Gtk.Box({spacing: 6});
    const newList = new Gtk.Button({icon_name: 'list-add-symbolic', tooltip_text: say('New list'),
        css_classes: ['flat']});
    const renameList = new Gtk.Button({icon_name: 'document-edit-symbolic', tooltip_text: say('Rename list'),
        css_classes: ['flat']});
    listButtons.append(renameList);
    listButtons.append(newList);
    top.set_header_suffix(listButtons);
    const add = new Adw.EntryRow({title: 'Add a task', show_apply_button: true});
    top.add(add);

    let groups = [];
    const clear = () => {
        for (const group of groups)
            page.remove(group);
        groups = [];
    };
    const group = (title, description = '') => {
        const made = new Adw.PreferencesGroup({title, description});
        page.add(made);
        groups.push(made);
        return made;
    };

    const taskRow = (task, showList) => {
        const state = link.state;
        const row = new Adw.ActionRow({title: task.title || 'Untitled', subtitle: chips(state, task, {list: showList}),
            use_markup: false, activatable: true, subtitle_lines: 2});
        const check = new Gtk.CheckButton({active: task.done, valign: Gtk.Align.CENTER,
            sensitive: !Rules.viewOnly(state, task), tooltip_text: say(task.done ? 'Not done' : 'Done')});
        check.add_css_class('selection-mode');
        check.connect('toggled', () => link.put({...link.state.tasks[task.id], done: check.active}));
        row.add_prefix(check);
        if (task.pinned)
            row.add_suffix(new Gtk.Image({icon_name: 'view-pin-symbolic', tooltip_text: say('Pinned')}));
        row.add_suffix(new Gtk.Image({icon_name: 'go-next-symbolic'}));
        row.connect('activated', () => openEditor(task.id));
        if (task.done)
            row.add_css_class('dim-label');
        return row;
    };

    const fillRows = (target, tasks, showList, empty) => {
        if (!tasks.length) {
            target.add(new Adw.ActionRow({title: empty, css_classes: ['dim-label']}));
            return;
        }
        for (const task of tasks)
            target.add(taskRow(task, showList));
    };

    const currentList = () => view.startsWith('list:')
        ? link.state.lists.find(l => l.id === view.slice(5)) ?? null : null;

    const fill = () => {
        rebuild = 0;
        const state = link.state;
        // The views' names; the one shown kept (a list gone: My day).
        const made = viewsOf(state);
        if (JSON.stringify(made) !== JSON.stringify(views)) {
            views = made;
            if (!views.some(([key]) => key === view))
                view = 'myday';
            settingViews = true;
            viewRow.model = Gtk.StringList.new(views.map(([, name]) => say(name)));
            viewRow.selected = Math.max(0, views.findIndex(([key]) => key === view));
            settingViews = false;
        }
        away.visible = link.status !== 'online';
        away.title = link.status === 'none' ? 'This computer has not joined a hub'
            : link.status === 'removed' ? 'The hub no longer knows this computer' : 'The hub is not reached';
        away.subtitle = link.status === 'none' ? 'Join it in Devices; your tasks come from there'
            : link.status === 'removed' ? 'Join it again in Devices' : 'Changes are kept here and sent once it is';
        const list = currentList();
        add.visible = link.status !== 'none' && (!list || canChangeList(state, list));
        newList.sensitive = link.online;
        renameList.visible = Boolean(list) && canChangeList(state, list);
        renameList.sensitive = link.online;

        clear();
        if (link.status === 'none' && Object.keys(state.tasks).length === 0)
            return;
        if (view === 'myday') {
            const tasks = Rules.myDay(state, today(), true);
            const open = tasks.filter(t => !t.done);
            fillRows(group(dayName(today()), 'Planned for today and pinned'), open, true, 'Nothing planned for today');
            const done = tasks.filter(t => t.done);
            if (done.length)
                fillRows(group(`Done ${done.length}`), done, true, '');
        } else if (view === 'week') {
            for (const [day, tasks] of Rules.week(state, today())) {
                if (tasks.length || day === today())
                    fillRows(group(dayName(day)), tasks, true, 'Nothing due');
            }
        } else if (list) {
            const tasks = Rules.inList(state, list.id, true);
            const viewer = !canChangeList(state, list);
            fillRows(group(list.name, viewer ? 'You can only view this list' : ''), tasks.filter(t => !t.done),
                false, 'No tasks');
            const done = tasks.filter(t => t.done);
            if (done.length)
                fillRows(group(`Done ${done.length}`), done, false, '');
        }
    };
    const schedule = () => {
        if (!rebuild)
            rebuild = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
                fill();
                return GLib.SOURCE_REMOVE;
            });
    };

    viewRow.connect('notify::selected', () => {
        if (settingViews)
            return;
        const key = views[viewRow.selected]?.[0];
        if (key && key !== view) {
            view = key;
            schedule();
        }
    });

    const addTask = () => {
        const title = add.text.trim();
        if (!title)
            return;
        const state = link.state;
        const list = currentList();
        const task = {id: newId(), title, done: false, list_id: list?.id ?? state.lists.find(l => l.default)?.id ?? null,
            plan_day: view === 'myday' ? today() : null, due_date: view === 'week' ? today() : null};
        link.put(task);
        add.text = '';
    };
    add.connect('apply', addTask);
    add.connect('entry-activated', addTask);

    // A list made or renamed: its name asked in a small dialog.
    const askName = (heading, initial, spaces, then) => {
        const dialog = new Adw.AlertDialog({heading});
        const box = new Gtk.Box({orientation: Gtk.Orientation.VERTICAL, spacing: 12});
        const entry = new Gtk.Entry({text: initial, activates_default: true, placeholder_text: 'Name'});
        box.append(entry);
        let picker = null;
        if (spaces.length > 1) {
            picker = new Gtk.DropDown({model: Gtk.StringList.new(spaces.map(s => s.name))});
            box.append(picker);
        }
        dialog.extra_child = box;
        dialog.add_response('cancel', 'Cancel');
        dialog.add_response('ok', 'Save');
        dialog.set_response_appearance('ok', Adw.ResponseAppearance.SUGGESTED);
        dialog.default_response = 'ok';
        dialog.connect('response', (_d, response) => {
            const name = entry.text.trim();
            if (response === 'ok' && name)
                then(name, picker ? spaces[picker.selected]?.id : spaces[0]?.id ?? null);
        });
        dialog.present(window);
    };
    newList.connect('clicked', () => {
        const spaces = link.state.spaces.filter(s => s.role !== 'viewer');
        askName('New list', '', spaces, (name, spaceId) => {
            const id = newId();
            if (link.putList({id, name, spaceId})) {
                view = `list:${id}`;
                views = [];
                schedule();
            }
        });
    });
    renameList.connect('clicked', () => {
        const list = currentList();
        if (list)
            askName('Rename list', list.name, [], name => link.putList({id: list.id, name}));
    });

    // A task's page, pushed over the window.
    const openEditor = id => {
        editor?.flush();
        const made = taskEditor(window, link, id, toast, () => {
            if (editor === made)
                editor = null;
        });
        editor = made;
    };

    fill();
    return page;
}

/** A date chosen on a calendar: a button showing it. `onPick("YYYY-MM-DD")`. */
function dateButton(day, onPick) {
    const button = new Gtk.MenuButton({label: dayName(day), valign: Gtk.Align.CENTER});
    const calendar = new Gtk.Calendar();
    const [y, m, d] = day.split('-').map(Number);
    calendar.select_day(GLib.DateTime.new_local(y, m, d, 12, 0, 0));
    const popover = new Gtk.Popover({child: calendar});
    button.popover = popover;
    calendar.connect('day-selected', () => {
        const date = calendar.get_date();
        const picked = Rules.dayOf(new Date(date.get_year(), date.get_month() - 1, date.get_day_of_month()));
        button.label = dayName(picked);
        popover.popdown();
        onPick(picked);
    });
    return button;
}

/** The moment of a day and "HH:MM" here, in ms. */
function momentOf(day, time) {
    const [y, m, d] = day.split('-').map(Number);
    const [h, min] = time.split(':').map(Number);
    return new Date(y, m - 1, d, h, min).getTime();
}

function timeOfMoment(ms) {
    const date = new Date(ms);
    return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

/**
 * A task's page: every change kept at once (text a moment after typing stops), so nothing is lost by going back.
 * Returns {flush, stateChanged, commentsChanged}.
 */
function taskEditor(window, link, id, toast, onGone) {
    const state = () => link.state;
    const copy = task => task ? JSON.parse(JSON.stringify(task)) : null;
    let draft = copy(state().tasks[id]);
    if (!draft)
        return null;
    const viewer = Rules.viewOnly(state(), draft);
    let typing = 0;

    const save = () => {
        if (viewer || !state().tasks[id])
            return;
        link.put({...draft, attachments: state().tasks[id].attachments});
    };
    const later = () => {
        if (typing)
            GLib.source_remove(typing);
        typing = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 700, () => {
            typing = 0;
            save();
            return GLib.SOURCE_REMOVE;
        });
    };
    const flush = () => {
        if (typing) {
            GLib.source_remove(typing);
            typing = 0;
            save();
        }
    };

    const body = new Adw.PreferencesPage();
    const view = new Adw.ToolbarView({content: body});
    const header = new Adw.HeaderBar();
    view.add_top_bar(header);
    const navigation = new Adw.NavigationPage({title: 'Task', child: view});

    // The title, whether it is done, pinned, in My day, and its list.
    const main = new Adw.PreferencesGroup({description: viewer ? 'You can only view this task' : ''});
    body.add(main);
    const title = new Adw.EntryRow({title: 'Title', text: draft.title});
    title.connect('changed', () => {
        draft.title = title.text;
        if (title.text.trim())
            later();
    });
    main.add(title);
    const done = new Adw.SwitchRow({title: 'Done', active: draft.done});
    done.connect('notify::active', () => {
        draft.done = done.active;
        save();
    });
    main.add(done);
    const pinned = new Adw.SwitchRow({title: 'Pinned', subtitle: 'Stays in My day, day after day, until done',
        active: draft.pinned});
    pinned.connect('notify::active', () => {
        draft.pinned = pinned.active;
        if (pinned.active && !draft.plan_day)
            draft.plan_day = today();
        save();
    });
    main.add(pinned);
    const planned = new Adw.SwitchRow({title: 'In My day', active: draft.plan_day === today(),
        subtitle: draft.plan_day && draft.plan_day !== today() ? `Planned for ${dayName(draft.plan_day)}` : ''});
    planned.connect('notify::active', () => {
        draft.plan_day = planned.active ? today() : null;
        save();
    });
    main.add(planned);
    const lists = state().lists.filter(l => canChangeList(state(), l) || l.id === draft.list_id);
    const listRow = new Adw.ComboRow({title: 'List', model: Gtk.StringList.new(lists.map(l => say(l.name))),
        selected: Math.max(0, lists.findIndex(l => l.id === (draft.list_id ?? state().lists.find(x => x.default)?.id)))});
    listRow.connect('notify::selected', () => {
        const list = lists[listRow.selected];
        if (list && list.id !== draft.list_id) {
            draft.list_id = list.id;
            // Someone given the task who is not in the new list's space is dropped by the hub; here too.
            const space = state().spaces.find(s => s.id === list.space_id);
            draft.assignee_ids = draft.assignee_ids.filter(p => state().members.some(m =>
                m.space_id === space?.id && m.person_id === p && m.role !== 'viewer'));
            save();
        }
    });
    main.add(listRow);

    // Due: a calendar date, with a time or without one.
    const dueGroup = new Adw.PreferencesGroup({title: 'Due'});
    body.add(dueGroup);
    const due = new Adw.ExpanderRow({title: 'Due date', show_enable_switch: true,
        enable_expansion: Boolean(draft.due_date), expanded: Boolean(draft.due_date)});
    dueGroup.add(due);
    const dueDay = new Adw.ActionRow({title: 'Date'});
    let dueButton = dateButton(draft.due_date ?? today(), day => {
        draft.due_date = day;
        save();
    });
    dueDay.add_suffix(dueButton);
    due.add_row(dueDay);
    const dueTime = new Adw.EntryRow({title: 'Time (HH:MM), empty for none', text: draft.due_time ?? ''});
    dueTime.connect('changed', () => {
        const time = Rules.timeOf(dueTime.text);
        const bad = dueTime.text.trim() !== '' && !time;
        dueTime[bad ? 'add_css_class' : 'remove_css_class']('error');
        if (!bad && draft.due_date) {
            draft.due_time = time;
            later();
        }
    });
    due.add_row(dueTime);
    due.connect('notify::enable-expansion', () => {
        if (due.enable_expansion) {
            draft.due_date ??= today();
            draft.due_time = Rules.timeOf(dueTime.text);
            dueButton.label = dayName(draft.due_date);
        } else {
            draft.due_date = null;
            draft.due_time = null;
        }
        save();
    });

    // The reminder: a moment of its own, apart from the due date, which may repeat.
    const remindGroup = new Adw.PreferencesGroup({title: 'Reminder',
        description: 'When to be reminded; the due date stays as it is'});
    body.add(remindGroup);
    const remind = new Adw.ExpanderRow({title: 'Remind me', show_enable_switch: true,
        enable_expansion: Boolean(draft.remind_at_ms), expanded: Boolean(draft.remind_at_ms)});
    remindGroup.add(remind);
    const firstMoment = () => {
        if (draft.due_date && draft.due_time)
            return momentOf(draft.due_date, draft.due_time);
        const next = new Date();
        next.setMinutes(0, 0, 0);
        next.setHours(next.getHours() + 1);
        return next.getTime();
    };
    let remindDay = Rules.dayOf(new Date(draft.remind_at_ms ?? firstMoment()));
    let remindTime = timeOfMoment(draft.remind_at_ms ?? firstMoment());
    const remindDayRow = new Adw.ActionRow({title: 'Date'});
    const remindButton = dateButton(remindDay, day => {
        remindDay = day;
        draft.remind_at_ms = momentOf(remindDay, remindTime);
        save();
    });
    remindDayRow.add_suffix(remindButton);
    remind.add_row(remindDayRow);
    const remindTimeRow = new Adw.EntryRow({title: 'Time (HH:MM)', text: remindTime});
    remindTimeRow.connect('changed', () => {
        const time = Rules.timeOf(remindTimeRow.text);
        remindTimeRow[time ? 'remove_css_class' : 'add_css_class']('error');
        if (time && draft.remind_at_ms) {
            remindTime = time;
            draft.remind_at_ms = momentOf(remindDay, remindTime);
            later();
        }
    });
    remind.add_row(remindTimeRow);
    const repeat = new Adw.ComboRow({title: 'Repeat', model: Gtk.StringList.new(REPEAT_NAMES.map(say)),
        selected: draft.remind_repeat ? Rules.REPEATS.indexOf(draft.remind_repeat) + 1 : 0});
    repeat.connect('notify::selected', () => {
        draft.remind_repeat = repeat.selected > 0 ? Rules.REPEATS[repeat.selected - 1] : null;
        save();
    });
    remind.add_row(repeat);
    remind.connect('notify::enable-expansion', () => {
        if (remind.enable_expansion) {
            draft.remind_at_ms = momentOf(remindDay, remindTime);
            draft.remind_repeat = repeat.selected > 0 ? Rules.REPEATS[repeat.selected - 1] : null;
        } else {
            draft.remind_at_ms = null;
            draft.remind_repeat = null;
        }
        save();
    });

    // The note.
    const noteGroup = new Adw.PreferencesGroup({title: 'Note'});
    body.add(noteGroup);
    const note = new Gtk.TextView({wrap_mode: Gtk.WrapMode.WORD_CHAR, top_margin: 10, bottom_margin: 10,
        left_margin: 12, right_margin: 12, accepts_tab: false});
    note.buffer.text = draft.note ?? '';
    note.buffer.connect('changed', () => {
        draft.note = note.buffer.text.slice(0, 60000);
        later();
    });
    const noteFrame = new Gtk.Frame({child: note, height_request: 90});
    noteFrame.add_css_class('view');
    noteGroup.add(noteFrame);

    // Tags.
    const tagGroup = new Adw.PreferencesGroup({title: 'Tags'});
    body.add(tagGroup);
    const tagBox = new Gtk.FlowBox({selection_mode: Gtk.SelectionMode.NONE, column_spacing: 6, row_spacing: 6,
        margin_bottom: 6});
    tagGroup.add(tagBox);
    const tagEntry = new Adw.EntryRow({title: 'Add a tag', show_apply_button: true});
    tagGroup.add(tagEntry);
    const showTags = () => {
        tagBox.remove_all();
        tagBox.visible = draft.tags.length > 0;
        for (const tag of draft.tags) {
            const chip = new Gtk.Button({css_classes: ['pill', 'small']});
            const content = new Gtk.Box({spacing: 4});
            content.append(new Gtk.Label({label: `#${tag}`}));
            if (!viewer)
                content.append(new Gtk.Image({icon_name: 'window-close-symbolic'}));
            chip.child = content;
            chip.tooltip_text = viewer ? '' : say('Remove the tag');
            chip.connect('clicked', () => {
                if (viewer)
                    return;
                draft.tags = draft.tags.filter(t => t !== tag);
                showTags();
                save();
            });
            tagBox.append(chip);
        }
    };
    const addTag = () => {
        const next = Rules.withTag(draft.tags, tagEntry.text);
        tagEntry.text = '';
        if (next !== draft.tags) {
            draft.tags = next;
            showTags();
            save();
        }
    };
    tagEntry.connect('apply', addTag);
    tagEntry.connect('entry-activated', addTag);
    showTags();

    // Steps (subtasks).
    const stepGroup = new Adw.PreferencesGroup({title: 'Steps'});
    body.add(stepGroup);
    let stepRows = [];
    const stepEntry = new Adw.EntryRow({title: 'Add a step', show_apply_button: true});
    const showSteps = () => {
        for (const row of stepRows)
            stepGroup.remove(row);
        stepRows = [];
        stepGroup.remove(stepEntry);
        for (const step of draft.subtasks) {
            const row = new Adw.ActionRow({title: step.title, use_markup: false});
            const check = new Gtk.CheckButton({active: step.done, valign: Gtk.Align.CENTER});
            check.connect('toggled', () => {
                draft.subtasks = draft.subtasks.map(s => s.id === step.id ? {...s, done: check.active} : s);
                save();
            });
            row.add_prefix(check);
            const remove = new Gtk.Button({icon_name: 'user-trash-symbolic', valign: Gtk.Align.CENTER,
                css_classes: ['flat'], tooltip_text: say('Remove the step')});
            remove.connect('clicked', () => {
                draft.subtasks = draft.subtasks.filter(s => s.id !== step.id);
                showSteps();
                save();
            });
            row.add_suffix(remove);
            stepGroup.add(row);
            stepRows.push(row);
        }
        stepGroup.add(stepEntry);
        stepGroup.title = draft.subtasks.length
            ? `Steps ${draft.subtasks.filter(s => s.done).length}/${draft.subtasks.length}` : 'Steps';
    };
    const addStep = () => {
        const next = Rules.withSubtask(draft.subtasks, stepEntry.text, newId);
        stepEntry.text = '';
        if (next !== draft.subtasks) {
            draft.subtasks = next;
            showSteps();
            save();
        }
    };
    stepEntry.connect('apply', addStep);
    stepEntry.connect('entry-activated', addStep);
    showSteps();

    // Who it is for: the owners and editors of its space, when the space is shared.
    const whoGroup = new Adw.PreferencesGroup({title: 'Assigned to'});
    body.add(whoGroup);
    let whoRows = [];
    const showWho = () => {
        for (const row of whoRows)
            whoGroup.remove(row);
        whoRows = [];
        whoGroup.visible = Rules.shared(state(), draft);
        for (const member of Rules.assignable(state(), draft)) {
            const row = new Adw.ActionRow({title: personName(state(), member.person_id) || member.name,
                use_markup: false});
            const check = new Gtk.CheckButton({active: draft.assignee_ids.includes(member.person_id),
                valign: Gtk.Align.CENTER});
            check.connect('toggled', () => {
                draft.assignee_ids = check.active
                    ? [...new Set([...draft.assignee_ids, member.person_id])]
                    : draft.assignee_ids.filter(p => p !== member.person_id);
                save();
            });
            row.add_prefix(check);
            row.activatable_widget = check;
            whoGroup.add(row);
            whoRows.push(row);
        }
    };
    showWho();

    // Files: kept by the hub; opened from here, put on and taken off while it is reached.
    const fileGroup = new Adw.PreferencesGroup({title: 'Files'});
    body.add(fileGroup);
    const attach = new Gtk.Button({icon_name: 'mail-attachment-symbolic', tooltip_text: say('Attach a file'),
        css_classes: ['flat'], visible: !viewer});
    fileGroup.set_header_suffix(attach);
    let fileRows = [];
    const showFiles = () => {
        for (const row of fileRows)
            fileGroup.remove(row);
        fileRows = [];
        attach.sensitive = link.online;
        const files = state().tasks[id]?.attachments ?? [];
        fileGroup.description = files.length || link.online ? '' : 'Files come and go while the hub is reached';
        for (const file of files) {
            const row = new Adw.ActionRow({title: file.name, subtitle: Rules.sizeText(file.size), use_markup: false,
                activatable: true});
            row.add_prefix(new Gtk.Image({icon_name: 'text-x-generic-symbolic'}));
            row.connect('activated', async () => {
                const problem = await link.open(file);
                if (problem)
                    toast(problem === 'offline' ? 'The hub is not reached' : 'The file did not open');
            });
            if (!viewer) {
                const remove = new Gtk.Button({icon_name: 'user-trash-symbolic', valign: Gtk.Align.CENTER,
                    css_classes: ['flat'], tooltip_text: say('Remove the file'), sensitive: link.online});
                remove.connect('clicked', async () => {
                    remove.sensitive = false;
                    if (!await link.detach(id, file.id)) {
                        remove.sensitive = true;
                        toast('The file was not removed');
                    }
                });
                row.add_suffix(remove);
            }
            fileGroup.add(row);
            fileRows.push(row);
        }
    };
    attach.connect('clicked', () => {
        const dialog = new Gtk.FileDialog({title: 'Attach a file'});
        dialog.open(window, null, async (_d, result) => {
            let file;
            try {
                file = dialog.open_finish(result);
            } catch {
                return;
            }
            attach.sensitive = false;
            const problem = await link.attach(id, file);
            attach.sensitive = link.online;
            if (problem) {
                toast({'too big': 'The file is too big for the hub', viewer: 'You can only view this task',
                    offline: 'The hub is not reached'}[problem] ?? 'The file was not attached');
            }
        });
    });
    showFiles();

    // Comments, when the space is shared.
    const talkGroup = new Adw.PreferencesGroup({title: 'Comments'});
    body.add(talkGroup);
    let talkRows = [];
    const talkEntry = new Adw.EntryRow({title: 'Write a comment', show_apply_button: true, visible: !viewer});
    const showTalk = () => {
        for (const row of talkRows)
            talkGroup.remove(row);
        talkRows = [];
        talkGroup.remove(talkEntry);
        talkGroup.visible = Rules.shared(state(), draft);
        const me = state().me?.person_id;
        for (const comment of state().comments[id] ?? []) {
            const row = new Adw.ActionRow({title: comment.text, use_markup: false, title_lines: 0,
                subtitle: `${comment.by === me ? 'Me' : comment.by_name ?? ''} · ${momentName(comment.created_ms)}`});
            if (comment.by === me && !viewer) {
                const remove = new Gtk.Button({icon_name: 'user-trash-symbolic', valign: Gtk.Align.CENTER,
                    css_classes: ['flat'], tooltip_text: say('Delete the comment'), sensitive: link.online});
                remove.connect('clicked', () => link.uncomment(comment.id));
                row.add_suffix(remove);
            }
            talkGroup.add(row);
            talkRows.push(row);
        }
        talkGroup.add(talkEntry);
        talkEntry.sensitive = link.online;
    };
    const sendComment = () => {
        const text = talkEntry.text.trim();
        if (!text || !link.online)
            return;
        link.comment(id, text.slice(0, 10000));
        talkEntry.text = '';
    };
    talkEntry.connect('apply', sendComment);
    talkEntry.connect('entry-activated', sendComment);
    showTalk();
    if (Rules.shared(state(), draft))
        link.askComments(id);

    // Deleting it.
    if (!viewer) {
        const end = new Adw.PreferencesGroup();
        body.add(end);
        const remove = new Gtk.Button({label: 'Delete task', halign: Gtk.Align.CENTER,
            css_classes: ['destructive-action', 'pill']});
        remove.connect('clicked', () => {
            const dialog = new Adw.AlertDialog({heading: 'Delete this task?',
                body: 'It goes from all your devices'});
            dialog.add_response('cancel', 'Cancel');
            dialog.add_response('go', 'Delete');
            dialog.set_response_appearance('go', Adw.ResponseAppearance.DESTRUCTIVE);
            dialog.connect('response', (_d, response) => {
                if (response !== 'go')
                    return;
                if (typing)
                    GLib.source_remove(typing);
                typing = 0;
                link.delete(id);
                window.pop_subpage();
            });
            dialog.present(window);
        });
        end.add(remove);
    }

    // A viewer sees everything and changes nothing; a file still opens.
    if (viewer) {
        for (const widget of [title, done, pinned, planned, listRow, due, remind, note, tagEntry, stepEntry])
            widget.sensitive = false;
        tagEntry.visible = false;
        stepEntry.visible = false;
        for (const row of [...stepRows, ...whoRows])
            row.sensitive = false;
    }

    navigation.connect('hidden', () => {
        flush();
        onGone();
    });
    window.push_subpage(navigation);

    return {
        flush,
        stateChanged() {
            const task = state().tasks[id];
            if (!task) {
                window.pop_subpage();
                return;
            }
            // The hub's word on what is not being typed: files, and who may be given it.
            if (!typing && !(id in state().unsent) && !sameTask(task, draft)) {
                draft = copy(task);
                done.active = draft.done;
                pinned.active = draft.pinned;
                showTags();
                showSteps();
            }
            showWho();
            showFiles();
        },
        commentsChanged(taskId) {
            if (taskId === id)
                showTalk();
        },
    };
}
