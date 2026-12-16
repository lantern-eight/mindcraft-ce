// SPDX-License-Identifier: CC0-1.0
// Gates and doors left as the bot found them: one it opened to walk through is shut behind it, as a player
// closes a pen's gate so the animals stay in. Only the bot's own: a gate it found open stays open.
//
// The pathfinder opens a closed gate or door on a route by clicking it from the step before (a "use" step on
// the node that walks into it). This adds the step that shuts it: a click on the same block once the bot
// stands a block past it, on the node after that, made the way the pathfinder makes its own clicks (it stops,
// turns and clicks, then walks on). Where the route ends a block past the gate, a last node where the bot
// already stands carries the click. Neither the pathfinder nor its routes are changed otherwise.
//
// What the bot opened is learned at its own clicks (`bot.activateBlock`), whoever asked for them: a gate that
// was shut before the click and is open after it is the bot's to shut. And a click that would shut one is
// passed over when the gate is shut already, or when something stands in it. Which click on a gate is the one
// that shuts it is known only for the route being walked: once that walk ends, a click on the gate is a plain
// click again, whoever makes it.
//
// The parts here are plain code over block positions, names and states; install.js hands in how to read them.

const REACH = 4.5;       // how far the bot's eyes may be from a gate's middle to click it: the game's reach
const EYES = 1.62;       // how far above its feet the bot's eyes are
const KEEP_MS = 120_000; // a gate the bot opened and walked away from stays its to shut for this long

const cellOf = p => ({ x: Math.floor(p.x), y: Math.floor(p.y), z: Math.floor(p.z) });
const keyOf = p => `${Math.floor(p.x)},${Math.floor(p.y)},${Math.floor(p.z)}`;
const sameColumn = (a, b) => Math.floor(a.x) === Math.floor(b.x) && Math.floor(a.z) === Math.floor(b.z);
// How far a gate's middle is from the eyes of a bot standing at `at`.
const reachTo = (gate, at) => Math.hypot(Math.floor(gate.x) + 0.5 - at.x, Math.floor(gate.y) + 0.5 - (at.y + EYES),
    Math.floor(gate.z) + 0.5 - at.z);

/** Whether a block name is a gate or a door a hand opens: a fence gate, or a door that isn't iron. */
export function isHandGate(name) {
    const n = String(name ?? '');
    return n.endsWith('fence_gate') || (n.endsWith('_door') && !n.includes('iron'));
}

/**
 * @param {object} options
 * @param {(position: {x: number, y: number, z: number}) => ({name: string, open: boolean|null}|null)} options.read -
 *   the gate at a cell as the bot knows it: its name (Java's) and whether it is open (null when the bot can't
 *   tell); null for no block known there
 * @param {(position: object) => boolean} [options.occupied] - whether something stands in that cell now
 * @param {() => number} [options.now]
 */
export function createGateCloser({ read, occupied = () => false, now = Date.now }) {
    const opened = new Map(); // key -> {position, at}: gates the bot opened and has yet to shut
    const expected = new Map(); // key -> the clicks the route being walked makes on that gate, in order

    const gateAt = position => {
        const block = read(position);
        return block && isHandGate(block.name) ? block : null;
    };
    const forget = () => {
        for (const [key, gate] of opened) if (now() - gate.at > KEEP_MS) opened.delete(key);
    };

    const closer = {
        /** The gates the bot opened and has yet to shut, as cells. */
        pending: () => [...opened.values()].map(gate => ({ ...gate.position })),

        /**
         * Told when the route being walked is done with: reached, stopped, or given up for another. Its clicks
         * are no longer coming, so a later click on one of its gates is not taken for the click that shuts it.
         */
        endWalk() {
            expected.clear();
        },

        /**
         * Asked before one of the bot's clicks on a block. Says whether to click: the click a route makes to shut
         * a gate is passed over when the gate is shut already, or when something stands in it. The answer carries
         * what to note once the click is done.
         * @returns {{click: boolean, opening: boolean}}
         */
        beforeClick(position) {
            const gate = gateAt(position);
            if (!gate) return { click: true, opening: false };
            const key = keyOf(position);
            // The route's clicks on a gate come in the order it walks: open, then shut.
            const meant = expected.get(key)?.shift();
            if (meant === 'shut') {
                if (gate.open === false) { opened.delete(key); return { click: false, opening: false }; }
                if (occupied(position)) return { click: false, opening: false };
                return { click: true, opening: false };
            }
            return { click: true, opening: gate.open === false };
        },

        /**
         * Told once a click went out: a gate it opened is noted, one it shut is no longer waiting. The click is
         * taken at its word, as the server's answer comes a moment later.
         */
        afterClick(position, { opening }) {
            const key = keyOf(position);
            if (opening) opened.set(key, { position: cellOf(position), at: now() });
            else opened.delete(key);
        },

        /**
         * Adds the steps that shut gates to a route the pathfinder is about to walk, in place: for each gate the
         * route opens, and each the bot opened before and is still near, a click on the node after the one a
         * block past it. Skipped for a gate the route walks back through.
         * @param {object[]} path - the route's nodes, each with x, y, z and its toPlace list
         * @param {{x: number, y: number, z: number}} at - where the bot stands
         * @returns {number} how many steps were added
         */
        addClosingSteps(path, at) {
            forget();
            expected.clear();
            if (!Array.isArray(path) || !path.length) return 0;
            const gates = new Map(); // key -> {position, from}: the gate, and the node the bot walks into it at
            path.forEach((node, index) => {
                for (const step of node.toPlace ?? []) {
                    if (!step?.useOne || step.closing) continue;
                    const position = { x: step.x, y: step.y, z: step.z };
                    if (gateAt(position)) gates.set(keyOf(position), { position: cellOf(position), from: index });
                }
            });
            // A gate the bot opened earlier is shut from this route too, while it is in reach and no one stands in
            // it. One out of reach stays the bot's to shut, from a later route that comes back near it, until it is
            // forgotten. One with someone in it gets no click, which would only stop the walk to be passed over:
            // a route the pathfinder hands over once it is clear adds it then.
            for (const [key, gate] of opened) {
                if (gates.has(key)) continue;
                if (reachTo(gate.position, at) > REACH || occupied(gate.position)) continue;
                gates.set(key, { position: gate.position, from: sameColumn(gate.position, at) ? 0 : -1, earlier: true });
            }
            let added = 0;
            for (const [key, gate] of gates) {
                expected.set(key, gate.earlier ? [] : ['open']);
                // The first node out of the gate's cell after the bot is in it: it stands there, a block past
                // the gate, when the click goes out.
                let past = -1;
                if (gate.from >= 0) {
                    for (let i = gate.from; i < path.length; i++) {
                        if (!sameColumn(path[i], gate.position)) { past = i; break; }
                    }
                    if (past < 0) continue; // the route ends in the gate: nothing to shut from
                }
                // A route that walks back through the gate wants it open.
                if (path.slice(past + 1).some(node => sameColumn(node, gate.position) && Math.abs(Math.floor(node.y) - gate.position.y) <= 1)) continue;
                const click = { ...gate.position, dx: 0, dy: 0, dz: 0, useOne: true, closing: true };
                if (past < 0) {
                    // Already out of it: shut it before the first step.
                    (path[0].toPlace ??= []).unshift(click);
                } else if (past + 1 < path.length) {
                    (path[past + 1].toPlace ??= []).unshift(click);
                } else {
                    // The route ends a block past the gate: a last node where the bot already stands.
                    const last = path[past];
                    path.push({ ...last, toBreak: [], toPlace: [click] });
                }
                expected.get(key).push('shut');
                added++;
            }
            return added;
        },
    };
    return closer;
}
