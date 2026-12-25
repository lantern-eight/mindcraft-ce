// SPDX-License-Identifier: CC0-1.0
// More sections for an agent's card on the MindServer page (index.html): its goals.
//
// This is a plain script, loaded before the page's own, and it uses the page's helpers (`esc`, `agentEl`,
// `toggleIcon`) and its socket. The page calls two functions of it: `panelSections`, for the sections' places on a
// card as it is drawn, and `startPanels`, once, when its own script has run. From then on each section fills itself
// in from what the MindServer sends.
/* global esc, pretty, agentEl, toggleIcon, socket */

// Which sections are open, by section and agent. A card that is drawn again keeps them.
const panelOpen = Object.create(null);
const isPanelOpen = (n, key) => panelOpen[key]?.[n] === true;

/** The sections, in the order they are on a card. `open` is called when one is opened. */
const PANELS = {
    goals: { title: 'Goals', icon: 'target' },
};

/** One section of a card, folded unless it was opened: its title, a few words beside it, and what is in it. */
function panelSection(n, key) {
    const { title, icon } = PANELS[key];
    const q = esc(JSON.stringify(n));
    const open = isPanelOpen(n, key);
    return `<div class="section">
        <button class="inv-toggle" aria-expanded="${open}" data-part="${key}Toggle" onclick='togglePanel(${q}, "${key}")'>
            <span class="chev">▸</span> ${toggleIcon(icon, n)} ${title} <span class="meta" data-part="${key}Meta"></span>
        </button>
        <div class="panel" data-part="${key}" ${open ? '' : 'hidden'}><span class="none">loading…</span></div>
    </div>`;
}

/** This file's sections of an agent's card. */
function panelSections(agent) {
    return Object.keys(PANELS).map(key => panelSection(agent.name, key)).join('');
}

function togglePanel(n, key) {
    const open = !isPanelOpen(n, key);
    (panelOpen[key] ??= Object.create(null))[n] = open;
    const box = agentEl(n, key);
    if (box) box.hidden = !open;
    agentEl(n, `${key}Toggle`)?.setAttribute('aria-expanded', String(open));
    if (open) PANELS[key].open?.(n);
}

/** Puts a section's contents in place, only when they changed, so that what is under the pointer stays there. */
function fillPanel(n, key, html, meta = null) {
    const box = agentEl(n, key);
    if (box && box.dataset.html !== html) { box.dataset.html = html; box.innerHTML = html; }
    const beside = agentEl(n, `${key}Meta`);
    if (beside && meta !== null) beside.textContent = beside.title = meta;
}

// ---- goals ----
// An agent's goals as its state has them. Every goal has a name and a status; the rest is shown when it is there.

/** A line of a goal's log: words, or words with the time they were written. */
function goalNote(entry) {
    if (typeof entry === 'string') return entry;
    const text = entry?.text ?? entry?.note ?? entry?.message ?? '';
    const at = entry?.at ?? entry?.ts ?? null;
    return `${Number.isFinite(at) ? `${new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })} ` : ''}${text}`;
}

/** One goal: what it is, how it stands, how far it has come, its steps, what it waits for and its last notes. */
function goalHTML(goal, counts) {
    const status = String(goal.status || 'active');
    const target = goal.target?.item && goal.target.count > 0 ? goal.target : null;
    const done = status === 'completed';
    const held = target ? (done ? target.count : Math.min(target.count, counts?.[target.item] ?? 0)) : 0;
    const steps = (Array.isArray(goal.check_list) ? goal.check_list : []).filter(step => step?.description);
    const waiting = !goal.waiting_for || done ? '' : typeof goal.waiting_for === 'object'
        ? goal.waiting_for.text ?? goal.waiting_for.what ?? goal.waiting_for.reason ?? JSON.stringify(goal.waiting_for) : String(goal.waiting_for);
    const log = (Array.isArray(goal.log) ? goal.log : []).slice(-3).map(goalNote).filter(Boolean);
    return `<div class="goal ${esc(status)}">
        <div class="goal-head"><span class="goal-name">${esc(goal.name)}</span><span class="goal-status ${esc(status)}">${esc(pretty(status))}</span>
            ${target ? `<span class="goal-count">${held} / ${target.count} ${esc(pretty(target.item))}</span>`
        : steps.length ? `<span class="goal-count">${steps.filter(step => step.completed).length} / ${steps.length} steps</span>` : ''}</div>
        ${target && !done ? `<div class="bar"><i style="width:${Math.round(100 * held / target.count)}%"></i></div>` : ''}
        ${goal.goal_description && !done ? `<div class="goal-about">${esc(goal.goal_description)}</div>` : ''}
        ${waiting ? `<div class="goal-waiting">waiting for ${esc(waiting)}</div>` : ''}
        ${steps.length && !done ? `<ul>${steps.map(step => `<li class="${step.completed ? 'done' : ''}">${esc(step.description)}</li>`).join('')}</ul>` : ''}
        ${log.length && !done ? `<div class="goal-log">${log.map(esc).join('<br>')}</div>` : ''}
    </div>`;
}

/** All of an agent's goals: the ones under way first, the most important on top, and the last few it finished. */
function goalsHTML(goals, counts) {
    const open = goals.filter(goal => goal.status !== 'completed').sort((a, b) => (b.priority ?? 1) - (a.priority ?? 1));
    const done = goals.filter(goal => goal.status === 'completed').slice(-5).reverse();
    return [...open, ...done].map(goal => goalHTML(goal, counts)).join('') || '<span class="none">no goals</span>';
}

function drawGoals(n, state) {
    const system = state.agentSystem || {};
    // the goal a player set with !goal is one more, with no name of its own
    const own = system.self_prompt ? [{ name: system.self_prompt.prompt, status: system.self_prompt.state, priority: Infinity }] : [];
    const goals = [...own, ...(system.goals || [])].filter(goal => goal?.name);
    const active = goals.filter(goal => goal.status !== 'completed').length;
    fillPanel(n, 'goals', goalsHTML(goals, state.inventory?.counts), goals.length ? `${active} active${goals.length > active ? ` · ${goals.length - active} done` : ''}` : 'none');
}

// ---- start ----

function onPanelState(states) {
    for (const [n, state] of Object.entries(states || {})) {
        if (!state || state.error) continue;
        drawGoals(n, state);
    }
}

/** Called by the page once its own script has run. */
function startPanels() {
    socket.on('state-update', onPanelState);
    // a card that was drawn again starts from what is known, not from "loading"
    socket.on('agents-status', () => onPanelState(window.lastStates));
}
