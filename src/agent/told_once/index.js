// SPDX-License-Identifier: CC0-1.0
// What a server says once and not again: the bot's operator level, which mobs were tied to a lead, and which players are on
// the locator bar. Whoever goes by one
// of them has to have listened from the start, and a module that is set up while the bot plays, because a setting
// changed, has not. This module goes by no setting, so it listens for as long as the bot is in the game, and a watch
// that is set up later begins with what has been said already.
//
// How a server says it is the edition's to know (src/agent/edition/). A watch asked for on a bot without this module
// (set up by hand) listens from then on.
import { editionOf } from '../edition/index.js';
import { defineModule } from '../framework/index.js';

const levels = new WeakMap(), leads = new WeakMap(), bars = new WeakMap(); // bot -> the one watch of it, while someone uses it

/** The bot's watch of a kind, started for its first user and stopped with its last. */
function use(watches, bot, start) {
    let watch = watches.get(bot);
    if (!watch) watches.set(bot, watch = { ...start(), users: 0 });
    watch.users++;
    let using = true;
    return { watch, release() {
        if (!using) return;
        using = false;
        if (--watch.users) return;
        watches.delete(bot);
        watch.stop();
    } };
}

/**
 * The bot's operator level as the server last gave it, 0 before it has said any.
 * @param {object} bot
 * @param {(level: number) => void} [told] - called whenever the server gives one
 * @returns {{level: number, stop: () => void}}
 */
export function watchOperatorLevel(bot, told = () => {}) {
    const { watch, release } = use(levels, bot, () => {
        const kept = { level: 0, hearers: new Set() };
        const stop = editionOf(bot.registry).onOperatorLevel(bot, level => {
            kept.level = level;
            for (const hear of [...kept.hearers]) hear(level);
        });
        return { kept, stop: () => stop?.() };
    });
    const hear = level => told(level); // its own, so that one stopped takes no other's away
    watch.kept.hearers.add(hear);
    return {
        get level() { return watch.kept.level; },
        stop() { watch.kept.hearers.delete(hear); release(); },
    };
}

/**
 * Which mobs are on a lead. Asked for once the bot knows its game's data.
 * @param {object} bot
 * @returns {{held: (entity: object) => boolean, stop: () => void}}
 */
export function watchLeads(bot) {
    const { watch, release } = use(leads, bot, () => {
        const kept = editionOf(bot.registry).leadWatch(bot);
        return { kept, stop: () => kept.stop() };
    });
    return { held: entity => watch.kept.held(entity), stop: release };
}

/**
 * Who is on the locator bar. Asked for once the bot knows its game's data.
 * @param {object} bot
 * @returns {{marks: () => object[], stop: () => void}} `marks`: the players on it now, as the edition seam gives them
 */
export function watchLocator(bot) {
    const { watch, release } = use(bars, bot, () => {
        const kept = editionOf(bot.registry).locatorWatch(bot);
        return { kept, stop: () => kept.stop() };
    });
    return { marks: () => watch.kept.marks(), stop: release };
}

export default defineModule({
    name: 'told_once',
    about: 'Keeps what the server says only once, for the modules set up after it was said',
    setup(ctx) {
        ctx.own(watchOperatorLevel(ctx.bot));
        ctx.at('plugins', life => { 
            if (!ctx.bot.registry) return;
            life.own(watchLeads(ctx.bot));
            life.own(watchLocator(ctx.bot));
        });
    },
});
