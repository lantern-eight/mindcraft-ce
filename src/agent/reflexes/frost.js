// SPDX-License-Identifier: CC0-1.0
// The freezing reflex, `freezing_safety`: a piece of leather on when the bot starts to freeze, and a word to
// the model when it has none.
//
// A player freezes in powder snow, and from Java Edition 26.4 and Bedrock 1.26.70 under the Freezing effect too (a frostbite's hand
// gives it for three seconds a hit; a potion or an arrow for longer). Frost creeps over the screen for seven
// seconds, and once it covers it the player loses health every two seconds (1 in powder snow, 1.5 under the
// effect) until they thaw, which takes three and a half seconds more. One piece of leather armor stops all of
// it: the frost never starts, though the effect stays listed. All of that measured on a live 26.4 server.
//
// So, each round, while the bot is freezing:
//   - **No leather on, a leather piece carried:** it puts the piece on. Over an empty slot if it has one, else
//     in place of its boots or its helmet first, which carry the least armor. That is an action of its own, as
//     any reflex's move is, so what the bot was doing is interrupted and the model is told why. What the leather
//     took the place of goes back on once the bot has been thawed for a few seconds and is idle.
//   - **No leather at all, and half frozen:** the model is told, once a freeze, in the behavior log (and in chat
//     where behavior is narrated): what is freezing it, what that costs, and what stops it. Nothing is
//     interrupted: a brush with a frostbite thaws by itself, and getting out of powder snow is the walk's own.
//
// How frozen the bot is comes from the edition seam (`frostOf`): what a player sees as frost on the screen.
// A freeze's damage is no hit. The game sends no hit with it (no `hurt_animation` on Java; on Bedrock a hurt
// that pushes nowhere has no side), so the mob reflex's "unseen hits" never counts it.
import convoManager from '../conversation.js';
import settings from '../settings.js';
import { worldQueries } from '../library/world_queries.js';
import { editionOf } from '../edition/index.js';

export const MODE_NAME = 'freezing_safety';

export const TELL_AT = 0.5;         // of frozen through: three and a half seconds of freezing with no let-up
const THAWED_MS = 5000;             // thawed this long, the freeze is over: what the leather replaced goes back on
const RETRY_MS = 3000;              // after a piece that wouldn't go on, the wait before the next try
// The leather pieces and where each is worn, in the order they are tried when every slot is taken: the ones
// that carry the least armor first.
const LEATHER = [['leather_boots', 'feet'], ['leather_helmet', 'head'], ['leather_leggings', 'legs'], ['leather_chestplate', 'torso']];
const SLOTS = { head: 5, torso: 6, legs: 7, feet: 8 }; // mineflayer's inventory slots, where the bot can't say

/**
 * The leather piece to put on, or null: the bot is freezing (frost on it, or the effect), wears no leather
 * and carries a piece. An empty slot is filled before a worn piece is swapped out.
 * @param {object} state
 * @param {number} state.frost - 0 (none) to 1 (frozen through)
 * @param {boolean} state.effect - whether the Freezing effect is on the bot
 * @param {{head?: string|null, torso?: string|null, legs?: string|null, feet?: string|null}} state.worn
 * @param {string[]} state.carried - the names of what is in the bag
 * @returns {{item: string, slot: string, replaces: string|null}|null}
 */
export function leatherToWear({ frost, effect, worn = {}, carried = [] }) {
    if (!(frost > 0) && !effect) return null;
    if (Object.values(worn).some(name => name?.startsWith('leather_'))) return null;
    const have = LEATHER.filter(([item]) => carried.includes(item));
    const pick = have.find(([, slot]) => !worn[slot]) ?? have[0];
    return pick ? { item: pick[0], slot: pick[1], replaces: worn[pick[1]] ?? null } : null;
}

/**
 * What to tell the model about a freeze it can do nothing about by itself, or null: half frozen or more, with
 * no leather on (a piece carried is put on instead, and said then).
 * @param {object} state - as for leatherToWear, with `inSnow`: whether the bot stands in powder snow
 * @returns {string|null}
 */
export function freezeWarning({ frost, effect, inSnow, worn = {} }) {
    if (!(frost >= TELL_AT) || Object.values(worn).some(name => name?.startsWith('leather_'))) return null;
    const cause = inSnow ? 'I am freezing in powder snow' : effect ? 'I am freezing (the Freezing effect)' : 'I am freezing';
    const until = inSnow ? 'until I get out of it and thaw' : effect ? 'until it wears off and I thaw' : 'until I thaw';
    return `${cause}: once frozen through I lose health every 2 seconds ${until}. Wearing any piece of leather armor stops it.`;
}

const wornOf = bot => Object.fromEntries(Object.keys(SLOTS).map(slot => {
    const at = typeof bot.getEquipmentDestSlot === 'function' ? bot.getEquipmentDestSlot(slot) : SLOTS[slot];
    return [slot, bot.inventory?.slots?.[at ?? SLOTS[slot]]?.name ?? null];
}));

/** Whether the Freezing effect is on the bot, by the game's own name for it (none in an older game). */
function hasFreezing(bot) {
    const id = bot.registry?.effectsByName?.Freezing?.id;
    return id !== undefined && Boolean(bot.entity?.effects?.[id]);
}

function inPowderSnow(bot) {
    const at = bot.entity.position;
    const read = y => worldQueries().believedAt(bot, { x: Math.floor(at.x), y: Math.floor(at.y + y), z: Math.floor(at.z) });
    return [0, 1].some(y => read(y)?.name === 'powder_snow');
}

/**
 * The mode. Each round it reads how frozen the bot is, and puts leather on, tells the model, or puts back what
 * the leather replaced.
 * @param {object} [options]
 * @param {() => number} [options.now]
 */
export function createFrost({ now = Date.now } = {}) {
    let frozenAt = -Infinity;   // when the bot last had frost on it, or the effect
    let told = false;           // the model has been told of this freeze
    let replaced = null;        // {item, slot}: what a leather piece took the place of, to put back
    let failedAt = -Infinity;
    const mode = {
        name: MODE_NAME,
        description: 'Put on a piece of leather armor when freezing (powder snow, the Freezing effect), and say so when there is none to put on. Interrupts all actions to put it on; no action pauses it.',
        interrupts: ['all'],
        on: true,
        active: false,
        update: agent => round(agent),
    };

    function round(agent) {
        const bot = agent.bot;
        if (!mode.on || mode.active || !bot?.entity) return;
        if (bot.game?.gameMode === 'creative' || bot.game?.gameMode === 'spectator') return;
        const frost = editionOf(bot.registry).frostOf(bot)?.read() ?? 0;
        const effect = hasFreezing(bot);
        const worn = wornOf(bot);
        // Under the effect the freeze is still on, leather or no: the frost is back the moment the leather is off.
        if (frost > 0 || effect) frozenAt = now();
        else if (now() - frozenAt >= THAWED_MS) {
            // The freeze is over. What the leather replaced goes back on, when nothing else is going on.
            told = false;
            // It is remembered until it is on again, so a swap that fails or is cut short is tried again; it is
            // forgotten once the leather is off, or the piece is no longer in the bag.
            if (replaced && agent.isIdle() && now() - failedAt >= RETRY_MS) {
                if (worn[replaced.slot]?.startsWith('leather_') && bot.inventory.items().some(item => item.name === replaced.item))
                    act(agent, { ...replaced, replaces: null }, `Thawed: putting my ${spoken(replaced.item)} back on.`, null);
                else replaced = null;
            }
            return;
        }
        const carried = bot.inventory?.items?.().map(item => item.name) ?? [];
        const wear = now() - failedAt >= RETRY_MS && !bot.currentWindow ? leatherToWear({ frost, effect, worn, carried }) : null;
        if (wear) {
            act(agent, wear, `Freezing: putting on my ${spoken(wear.item)}, which stops it.`,
                `I was freezing and put on my ${spoken(wear.item)}, which stops it.`);
            return;
        }
        const warning = told ? null : freezeWarning({ frost, effect, inSnow: frost > 0 && inPowderSnow(bot), worn });
        if (warning) {
            told = true;
            say(agent, warning);
            bot.emit?.('threat_reflex', { event: 'told', at: performance.now(), reason: 'freezing', frost, mode: MODE_NAME });
        }
    }

    // Not awaited by the round: the equip runs as an action, and the round must not hold up the mode loop.
    function act(agent, wear, line, toModel) {
        put(agent, wear, line, toModel).catch(error => console.warn(`[${MODE_NAME}] ${error.stack ?? error}`));
    }

    async function put(agent, wear, line, toModel) {
        const bot = agent.bot;
        mode.active = true;
        const interrupted = agent.actions.currentActionLabel;
        say(agent, line);
        let result, done = false;
        try {
            result = await agent.actions.runAction(`mode:${MODE_NAME}`, async () => {
                const item = bot.inventory.items().find(carried => carried.name === wear.item);
                if (!item) return;
                await bot.equip(item, wear.slot);
                done = wornOf(bot)[wear.slot] === wear.item; // what is on is what counts, not that the call came back
            }, { timeout: 1 });
        } catch (error) {
            say(agent, `Could not put on my ${spoken(wear.item)}: ${error.message}`);
        } finally {
            mode.active = false;
        }
        if (!done) failedAt = now();
        else if (replaced?.item === wear.item) replaced = null; // back on
        else if (wear.replaces && !wear.replaces.startsWith('leather_')) replaced = { item: wear.replaces, slot: wear.slot };
        bot.emit?.('threat_reflex', { event: 'done', at: performance.now(), stance: 'wear', item: wear.item, worn: done, mode: MODE_NAME });
        if (toModel && done) tellModel(agent, interrupted, result, toModel);
    }

    function tellModel(agent, interrupted, result, text) {
        if (!interrupted || agent.actions.resume_func || agent.self_prompter?.isActive?.() || result?.interrupted) {
            agent.bot.modes.flushBehaviorLog?.();
            return;
        }
        const role = (convoManager.inConversation() ? agent.last_sender : null) ?? 'system';
        const logs = agent.bot.modes.flushBehaviorLog();
        agent.handleMessage(role, `(AUTO MESSAGE)Your previous action '${interrupted}' was interrupted by ${MODE_NAME}: ${text}`
            + `\nYour behavior log: ${logs}\nRespond accordingly.`);
    }

    return { mode, round, clear: () => { frozenAt = -Infinity; told = false; replaced = null; failedAt = -Infinity; } };
}

const spoken = name => name.replace(/_/g, ' ');

function say(agent, message) {
    agent.bot.modes.behavior_log += message + '\n';
    if (agent.shut_up || !settings.narrate_behavior) return;
    agent.openChat(message);
}
