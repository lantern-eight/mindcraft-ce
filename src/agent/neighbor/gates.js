// SPDX-License-Identifier: CC0-1.0
// Gates, doors and trapdoors left as the bot found them: one it opened is shut behind it once it is through, as a
// player closes a pen's gate so the animals stay in. Only the bot's own: a gate it found open stays open.
//
// The pathfinder opens a closed gate or door on a route by clicking it from the step before (a "use" step on
// the node that walks into it). This adds the step that shuts it: a click on the same block once the bot
// stands a block past it, on the node after that, made the way the pathfinder makes its own clicks (it stops,
// turns and clicks, then walks on). Where the route ends a block past the gate, a last node where the bot
// already stands carries the click. Neither the pathfinder nor its routes are changed otherwise.
//
// What the bot opened is learned at its own clicks (`bot.activateBlock`), whoever asked for them: a click that
// went out on a gate that was shut makes it the bot's to shut. One a skill or the model's code opened, and one a
// walk opened but has no step to shut, is shut from where the bot stands once it is through it, or once it has
// left it alone a while (`toShut`, asked at every round of the modes): Mindcraft-CE's door_closing, which also
// shuts trapdoors. A click that would shut one is passed over when the gate is shut already, when someone else
// opened it after the walk was planned, or when something stands in it. Which click on a gate is the one that shuts it is known only for the route being walked: once
// that walk ends, a click on the gate is a plain click again, whoever makes it.
//
// The parts here are plain code over block positions, names and states; install.js hands in how to read them.

const REACH = 4.5;       // how far the bot's eyes may be from a gate's middle to click it: the game's reach
const EYES = 1.62;       // how far above its feet the bot's eyes are
const KEEP_MS = 120_000; // a gate the bot opened and walked away from stays its to shut for this long
const LEFT_MS = 8_000;   // a gate the bot opened and hasn't gone through is left open this long for it
const AGAIN_MS = 600;    // a click that shuts a gate, sent from where the bot stands, is sent again after this
const TRIES = 3;         // and given up on after this many: a later walk near it may still shut it

const cellOf = p => ({ x: Math.floor(p.x), y: Math.floor(p.y), z: Math.floor(p.z) });
const keyOf = p => `${Math.floor(p.x)},${Math.floor(p.y)},${Math.floor(p.z)}`;
const sameColumn = (a, b) => Math.floor(a.x) === Math.floor(b.x) && Math.floor(a.z) === Math.floor(b.z);
// How far a gate's middle is from the eyes of a bot standing at `at`.
const reachTo = (gate, at) => Math.hypot(Math.floor(gate.x) + 0.5 - at.x, Math.floor(gate.y) + 0.5 - (at.y + EYES),
    Math.floor(gate.z) + 0.5 - at.z);

/** Whether a block name is a gate or a door a hand opens: a fence gate, or a door or a trapdoor that isn't iron. */
export function isHandGate(name) {
    const n = String(name ?? '');
    return n.endsWith('fence_gate') || ((n.endsWith('_door') || n.endsWith('trapdoor')) && !n.includes('iron'));
}

const isTrapdoor = name => String(name ?? '').endsWith('trapdoor');
// A door is two blocks: the bot may click either half, and the lower one stands for it.
const lowerHalf = (position, block) => (String(block?.name ?? '').endsWith('_door') && block.half === 'upper'
    ? { x: position.x, y: position.y - 1, z: position.z } : position);

/**
 * @param {object} options
 * @param {(position: {x: number, y: number, z: number}) => ({name: string, open: boolean|null, half?: string}|null)} options.read -
 *   the gate at a cell as the bot knows it: its name (Java's), whether it is open (null when the bot can't
 *   tell) and, for a door, which half it is; null for no block known there
 * @param {(block: object) => ({name: string, open: boolean|null, half?: string}|null)} [options.readBlock] - the same
 *   of a block as the bot's click was handed it, from before the click; by default the cell is read again
 * @param {(position: object) => boolean} [options.occupied] - whether something stands in that cell now
 * @param {() => number} [options.now]
 */
export function createGateCloser({ read, readBlock = block => read(block.position), occupied = () => false, now = Date.now }) {
    // key -> {position, at, from, trap, entered, sent, tries}: gates the bot opened and has yet to shut
    const opened = new Map();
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
         * a gate is passed over when the gate is shut already, when someone else opened it, or when something
         * stands in it.
         * @returns {boolean}
         */
        beforeClick(position) {
            const gate = gateAt(position);
            if (!gate) return true;
            const cell = lowerHalf(position, gate);
            const key = keyOf(cell);
            // The route's clicks on a gate come in the order it walks: open, then shut. The pathfinder makes no
            // click to open a gate that stands open by the time the bot is at it, so one on an open gate is the
            // one that shuts it.
            const clicks = expected.get(key) ?? [];
            if (gate.open === true && clicks[0] === 'open') clicks.shift();
            if (clicks.shift() !== 'shut') return true;
            if (gate.open === false) { opened.delete(key); return false; }
            // One that someone else opened is theirs to shut.
            return opened.has(key) && !occupied(cell);
        },

        /**
         * Told of a click of the bot's that went out: one on a gate that was shut makes it the bot's to shut, one
         * on a gate that was open means it is no longer waiting. The click is taken at its word, as the server's
         * answer comes a moment later.
         * @param {object} block - the block as the click was handed it, from before the click
         * @param {{x: number, y: number, z: number}} at - where the bot stood when it clicked
         */
        noteClick(block, at) {
            if (!block?.position) return;
            const gate = readBlock(block);
            if (!gate || !isHandGate(gate.name)) return;
            const cell = cellOf(lowerHalf(block.position, gate));
            const key = keyOf(cell);
            if (gate.open !== false) { opened.delete(key); return; }
            // Which side of it the bot was on: once it is on the other side, it has been through. A trapdoor is
            // gone through up or down.
            const from = { x: at.x - cell.x - 0.5, y: at.y + 0.9 - cell.y - 0.5, z: at.z - cell.z - 0.5 };
            opened.set(key, { position: cell, at: now(), from, trap: isTrapdoor(gate.name), entered: false, sent: -Infinity, tries: 0 });
        },

        /**
         * The gates to shut now from where the bot stands, each with one click (Mindcraft-CE's door_closing): the
         * ones it opened that no walk has a step for, once it is through and out of the doorway, or once it has
         * left one it never went through for a while. Not while it is in one, not on anyone standing in one,
         * and only within reach. Asked again and again; a gate asked for is noted as sent.
         * @param {{x: number, y: number, z: number}} at - where the bot stands
         * @returns {{x: number, y: number, z: number}[]}
         */
        toShut(at) {
            forget();
            const due = [];
            const time = now();
            for (const [key, gate] of opened) {
                // The walk under way shuts it with its own step, or walks back through it.
                if (expected.has(key)) continue;
                const block = read(gate.position);
                if (!block) continue; // not known now: kept, until it is forgotten
                if (!isHandGate(block.name) || block.open === false) { opened.delete(key); continue; }
                if (block.open !== true || gate.tries >= TRIES) continue;
                const { x, y, z } = gate.position;
                const flat = Math.hypot(at.x - x - 0.5, at.z - z - 0.5);
                const level = gate.trap ? at.y < y + 0.9 && at.y + 1.8 > y + 0.1 : Math.abs(at.y - y) < 2;
                const here = flat < 0.8 && level;
                const side = gate.trap ? (at.y + 0.9 - y - 0.5) * gate.from.y
                    : (at.x - x - 0.5) * gate.from.x + (at.z - z - 0.5) * gate.from.z;
                // A bot on a ladder under a trapdoor has its head in its cell long before it is through.
                if ((here && !gate.trap) || side < 0) gate.entered = true;
                if (here) continue;
                if (!gate.entered && time - gate.at < LEFT_MS) continue;
                // A door swings into the cells beside it: not shut on the bot still beside it.
                if (!gate.trap && flat < 1.1) continue;
                if (reachTo(gate.position, at) > REACH || time - gate.sent < AGAIN_MS || occupied(gate.position)) continue;
                gate.sent = time;
                gate.tries++;
                due.push({ ...gate.position });
            }
            return due;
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
            const gates = new Map(); // key -> {position, from}: the gate, and the node the bot walks into it at (-1: none)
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
                // Planned again between the click that opened it and the step into it, the route has no click on it any
                // more and still walks through: it is shut from past it, as on the route that opened it.
                const into = path.findIndex(node => sameColumn(node, gate.position) && Math.abs(Math.floor(node.y) - gate.position.y) <= 1);
                gates.set(key, { position: gate.position, from: sameColumn(gate.position, at) ? 0 : into, earlier: true });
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
                    // Already out of it, and the route goes another way: shut it before the first step.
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
