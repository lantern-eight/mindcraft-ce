// SPDX-License-Identifier: CC0-1.0
// Listeners the kernel holds, and room for them on their emitter.
//
// Node warns of a leak at the eleventh listener of one event on one emitter. A bot has a dozen modules and
// plugins listening to its physics tick, so every start printed the warning, and one that meant something would
// have been lost in it. A listener the kernel attached is taken off again when its stretch ends and can't pile up,
// so it doesn't count: the emitter's limit is raised by as many as the kernel holds on its busiest event, and
// Node goes on counting everyone else's.

const held = new WeakMap(); // emitter -> {counts: Map(event -> listeners held), room: what the limit was raised by}

function makeRoom(emitter, event, change) {
    if (typeof emitter.setMaxListeners !== 'function' || typeof emitter.getMaxListeners !== 'function') return;
    if (!held.has(emitter)) held.set(emitter, { counts: new Map(), room: 0 });
    const kept = held.get(emitter);
    const count = (kept.counts.get(event) ?? 0) + change;
    if (count > 0) kept.counts.set(event, count);
    else kept.counts.delete(event);
    const room = Math.max(0, ...kept.counts.values());
    const limit = emitter.getMaxListeners();
    // A limit of 0 is none at all.
    if (limit > 0 && room !== kept.room) emitter.setMaxListeners(limit + room - kept.room);
    kept.room = room;
}

/**
 * Listens to `event` on an emitter.
 * @param {object} emitter
 * @param {string|symbol} event
 * @param {function} fn
 * @returns {() => void} takes the listener off, once
 */
export function listenOn(emitter, event, fn) {
    makeRoom(emitter, event, 1);
    emitter.on(event, fn);
    let on = true;
    return () => {
        if (!on) return;
        on = false;
        emitter.removeListener(event, fn);
        makeRoom(emitter, event, -1);
    };
}
