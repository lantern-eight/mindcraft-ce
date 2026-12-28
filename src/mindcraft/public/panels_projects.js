// SPDX-License-Identifier: CC0-1.0
// The shared project lists at the top of the MindServer page (src/mindcraft/projects/): what the bots of each world do
// together, who has which part, and changing it. It shows once two bots share a world, or there is something on a list.
/* global esc, pretty, byId, agentsEl, socket */

let projectLists = [];
let projectForm = null; // the form that is open: { world, project, part }, `project` null for a new one, `part` null for new parts
let projectError = '';

const PART_STATES = { open: 'open', taken: '', done: 'done', stuck: 'stuck' };

/** Reads one line of the form's parts: "gather wool: 9 white_wool", "9 white wool" or words alone. */
function readPartLine(line) {
    const [, words, count, item] = line.match(/^(?:(.*?):\s*)?(\d+)\s+([a-z][a-z0-9_ ]*)$/i) ?? [];
    if (!count) return { what: line.trim() };
    const name = item.trim().toLowerCase().replace(/ /g, '_');
    return { what: words?.trim() || `get ${pretty(name)}`, item: name, count: Number(count) };
}

function projectButton(act, label, title, data) {
    return `<button class="quiet" data-act="${act}" data-given="${esc(JSON.stringify(data))}" title="${esc(title)}">${label}</button>`;
}

function partHTML(world, project, part, members) {
    if (projectForm?.part === part.id && projectForm.world === world) return `<li>${partFormHTML(part, members)}</li>`;
    const at = { world, project: project.id, part: part.id };
    const who = part.who ? `${part.who}${part.person ? ' (player)' : ''}` : '';
    const state = part.state === 'taken' ? who : `${PART_STATES[part.state]}${part.state === 'done' && who ? `, ${who}` : ''}`;
    const about = [part.item && `${part.state === 'done' ? '' : `${Math.min(part.had, part.count)} / `}${part.count} ${pretty(part.item)}`, part.place && `at ${part.place}`, part.note].filter(Boolean).join(' · ');
    return `<li class="part ${esc(part.state)}"><span class="part-no">#${Number(part.id)}</span><span class="part-text">${esc(part.text)}${about ? ` <span class="part-about">${esc(about)}</span>` : ''}</span>
        <span class="part-who">${esc(state)}</span>
        <span class="part-acts">${part.state === 'done' ? '' : `${projectButton('done', 'Done', 'Tick this part off', at)}${part.state === 'taken' ? projectButton('free', 'Free', `Take it from ${part.who}, for anyone`, at) : ''}${projectButton('edit', 'Edit', 'Change it, or give it to somebody', at)}`}${projectButton('drop', '✕', 'Take this part off the list', at)}</span></li>`;
}

function partFormHTML(part, members) {
    return `<form class="project-form" data-form="part">
        <label>Part <input type="text" name="text" value="${esc(part.text)}" maxlength="160" required></label>
        <label>Item <input type="text" name="item" value="${esc(part.item ?? '')}" placeholder="none" spellcheck="false" size="14"></label>
        <label>Count <input name="count" type="number" min="1" value="${part.count ?? ''}" class="short"></label>
        <label>Where <input type="text" name="place" value="${esc(part.place ?? '')}" maxlength="80" size="12"></label>
        <label>Who <input type="text" name="who" value="${esc(part.who ?? '')}" list="projectMembers" placeholder="anyone" size="12" spellcheck="false"></label>
        <datalist id="projectMembers">${members.map(name => `<option value="${esc(name)}">`).join('')}</datalist>
        <button class="primary">Save</button><button type="button" class="quiet" data-act="close">Cancel</button></form>`;
}

function newPartsFormHTML(project) {
    return `<form class="project-form" data-form="${project ? 'parts' : 'project'}">
        ${project ? '' : `<label>Name <input type="text" name="name" maxlength="80" required placeholder="Beds for everyone"></label><label>What for <input type="text" name="why" maxlength="160"></label>`}
        <label class="wide">Parts, one on each line <textarea name="parts" rows="3" required placeholder="gather wool: 9 white_wool&#10;craft the beds"></textarea></label>
        <button class="primary">Add</button><button type="button" class="quiet" data-act="close">Cancel</button></form>`;
}

function projectHTML(world, project, members) {
    const done = project.parts.filter(part => part.state === 'done').length, at = { world, project: project.id };
    const adding = projectForm?.world === world && projectForm.project === project.id && projectForm.part === null;
    return `<details class="project" data-key="${esc(`${world}#${project.id}`)}"${project.closedAt ? '' : ' open'}><summary><strong>${esc(project.name)}</strong>
            <span class="part-about">${esc([project.asker && `for ${project.asker}`, project.why, `${done} of ${project.parts.length} done`].filter(Boolean).join(' · '))}</span></summary>
        <ul>${project.parts.map(part => partHTML(world, project, part, members)).join('')}</ul>
        ${adding ? newPartsFormHTML(project) : project.closedAt ? '' : projectButton('add', 'Add parts', 'Add parts to this project', at)}${projectButton('drop', 'Remove', 'Take the whole project off the list', at)}</details>`;
}

function projectsHTML(lists) {
    return lists.map(({ world, projects, changes, members }) => {
        const adding = projectForm?.world === world && projectForm.project === null;
        return `<div class="project-list"><div class="setup-head"><strong>Shared projects</strong>${lists.length > 1 ? `<span class="part-about">${esc(members.join(', ') || world)}</span>` : ''}
                ${projectButton('new', 'New project', 'Put something on the list for the bots to share', { world })}</div>
            ${adding ? newPartsFormHTML(null) : ''}
            ${[...projects].sort((a, b) => Boolean(a.closedAt) - Boolean(b.closedAt)).map(project => projectHTML(world, project, members)).join('') || (adding ? '' : '<span class="none">Nothing on the list. The bots put things on it when there is work to share.</span>')}
            ${changes.length ? `<div class="part-about">${changes.slice(-3).map(({ text }) => esc(text)).join(' ')}</div>` : ''}</div>`;
    }).join('') + (projectError ? `<p class="project-error" role="alert">${esc(projectError)}</p>` : '');
}

/** The lists there is a reason to show: two bots that can share, or something on it. */
function worthShowing(lists) { return lists.filter(({ members, projects }) => members.length > 1 || projects.length); }

function drawProjects() {
    const box = byId('projects'), lists = worthShowing(projectLists);
    box.hidden = !lists.length;
    // Each project stays folded or open as the reader has it.
    const folds = new Map([...box.querySelectorAll('details')].map(fold => [fold.dataset.key, fold.open]));
    box.innerHTML = projectsHTML(lists);
    for (const fold of box.querySelectorAll('details')) if (folds.has(fold.dataset.key)) fold.open = folds.get(fold.dataset.key);
}
/** A form that is being filled in stays as it is: what changed meanwhile shows once it is closed. */
function onProjects(lists) { projectLists = lists; if (!projectForm) drawProjects(); }

function openProjectForm(form) {
    projectForm = form;
    projectError = '';
    drawProjects();
    byId('projects').querySelector('form input, form textarea')?.focus();
}

/** Sends changes one after another, and shows the first that is refused. */
function changeProjects(world, changes) {
    const [first, ...rest] = changes;
    if (!first) { openProjectForm(null); return; }
    socket.emit('change-projects', world, first, res => {
        if (res?.error) { projectError = res.error; showProjectError(); return; }
        changeProjects(world, rest);
    });
}
function showProjectError() {
    byId('projects').querySelector('.project-error')?.remove();
    byId('projects').insertAdjacentHTML('beforeend', `<p class="project-error" role="alert">${esc(projectError)}</p>`);
}

function onProjectClick(event) {
    const button = event.target.closest('button[data-act]');
    if (!button) return;
    const { world, project = null, part = null } = JSON.parse(button.dataset.given ?? '{}');
    const act = button.dataset.act;
    if (act === 'close') openProjectForm(null);
    else if (act === 'new' || act === 'add' || act === 'edit') openProjectForm({ world, project, part });
    else changeProjects(world, [part === null ? { op: act, project } : { op: act, part }]);
}

/** What a filled-in form asks for. `before`: the part as it was, for a part's own form. */
function formChanges(kind, form, { project, part }, before) {
    const lines = () => form.parts.split('\n').filter(line => line.trim()).map(readPartLine);
    if (kind === 'project') return [{ op: 'add', project: { name: form.name, why: form.why, parts: lines() } }];
    if (kind === 'parts') return [{ op: 'extend', project, parts: lines() }];
    const item = form.item.trim(), who = form.who.trim();
    const changes = { text: form.text, item: item || null, count: item && form.count ? Number(form.count) : null, place: form.place };
    const same = changes.text === before.text && changes.item === (before.item ?? null) && changes.count === (before.count ?? null) && changes.place === (before.place ?? '');
    return [...(same ? [] : [{ op: 'edit', part, changes }]), ...(who === (before.who ?? '') ? [] : who ? [{ op: 'give', part, who }] : [{ op: 'free', part }])];
}

function onProjectSubmit(event) {
    event.preventDefault();
    const { world } = projectForm;
    const before = projectLists.find(list => list.world === world)?.projects.flatMap(({ parts }) => parts).find(({ id }) => id === projectForm.part) ?? {};
    changeProjects(world, formChanges(event.target.dataset.form, Object.fromEntries(new FormData(event.target)), projectForm, before));
}

/** Called by startPanels: puts the lists on the page. */
function startProjects() {
    agentsEl.insertAdjacentHTML('beforebegin', '<section class="projects" id="projects" aria-label="Shared projects" hidden></section>');
    byId('projects').addEventListener('click', onProjectClick);
    byId('projects').addEventListener('submit', onProjectSubmit);
    const ask = () => socket.emit('get-projects', res => { if (res?.lists) onProjects(res.lists); });
    socket.on('projects', onProjects);
    socket.on('connect', ask);
    ask();
}
