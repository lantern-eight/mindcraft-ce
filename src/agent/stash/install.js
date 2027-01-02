// SPDX-License-Identifier: CC0-1.0
// Storing valuables, as a module of the agent (docs/storing-valuables.md): the bot puts away what it would hate to lose, in
// a chest at home or, far from it, in one camp chest that it comes back to.
//
// It does so between two jobs, and never as a job of its own that a model has to think of:
//   - before a call of the model's that takes the bot off somewhere or on with its digging (TOOL_CALL): gems whenever their
//     vein is done, the rest before the first such call of a job. Before a trip from home, all but what it packs;
//   - when it has stood idle for a few seconds (the mode `stash`).
// With a player it doesn't go off by itself. It says once what it carries and asks, and `!stash` is what a yes calls for.
//
// What goes, what stays for the job in hand (worth.js) and where to (spots.js) are decisions of their own. Whose a chest
// is, and putting things in one, are chest storage's (OWN_CHESTS): with that off there is nothing for this to do.
import { defineModule, runAlone } from '../framework/index.js';
import { SITUATION } from '../../models/points.js';
import { getItemCraftingRecipes, isHostile } from '../../utils/mcdata.js';
import { asAction } from '../action/as_action.js';
import { COMMANDS, TOOL_CALL } from '../commands/points.js';
import { RESPAWN_BED } from '../death_recovery/points.js';
import { homeOf, placeOf } from '../home.js';
import { isAlive } from '../library/alive.js';
import { everythingHad } from '../library/had.js';
import { isNight } from '../library/night.js';
import * as skills from '../library/skills.js';
import * as world from '../library/world.js';
import { whereFrom } from '../library/where.js';
import { execute } from '../modes.js';
import { savedPlacesOf } from '../points.js';
import { selfPrompterOf } from '../self_prompting/points.js';
import { OWN_CHESTS } from '../storage/points.js';
import { MODES } from '../tick/points.js';
import { toolResult } from '../tool_result.js';
import { askerOf } from '../turn/asker.js';
import { TURN } from '../turn/points.js';
import { canHaveChest, putDownChest } from './new_chest.js';
import { AT_HOME, chooseSpot, homeFrom, isTrip, LEAVES, wayTo, whereTo } from './spots.js';
import { countFamilies, GEM_ORES, heldBack, inWords, valueOf, worthStoring } from './worth.js';

export const MODE_NAME = 'stash';
/** From how many on each kind goes, and the distances, unless `stash_limits` says otherwise. */
export const LIMITS = Object.freeze({ gems: 1, metals: 6, dusts: 10, trip: 48, apart: 100 });

const LOOK_MS = 1000;          // how often the mode looks
const IDLE_MS = 8000;          // idle for so long, and nothing is coming
const ASK_MS = 5000;           // what is asked about has been in the bag for so long: the digging is done
const YES_MS = 5 * 60_000;     // how long the models are told that the bot asked
const AGAIN_MS = 10 * 60_000;  // after a try that failed
const CUT_MS = 60_000;         // after one that was cut short
const FETCHED_MS = 15 * 60_000; // what was fetched or made is for something: left in the bag for so long
const VEIN_MS = 3 * 60_000;    // gem ore in sight that is not mined by then is no vein being mined
const VEIN = 8;                // blocks to gem ore of the vein
const NEAR = 16;               // blocks: hostiles, a player beside the bot
const BESIDE = 4;              // a chest so near can be had from a shelter at night
const CAMP_NEAR = 32;          // a camp so near is emptied on the way home
const PICKED_MS = 10 * 60_000; // and what it held is not put away again on the way, for so long
const HURT = 10;               // health
const FETCHES = /^(fetchItem|takeFromChest|takeFromChestAt|getTool|bringItem|craftRecipe)$/;
const ROLES = new Set(['brain', 'task', 'conversation']);
const SHOWN = 3;               // chests a model is told of

export const stash = defineModule({
    name: 'stash_valuables',
    about: 'Puts diamonds and other valuables away in a chest at home, or in a camp far from it',
    enabled: config => config.stash_valuables === true,
    settings: ['stash_valuables', 'stash_limits'],
    setup,
});

/** Sets it up on an agent by hand: a test, a live scene. */
export const installStash = (agent, options) => runAlone(stash, agent, options);

/** The limits in force: those the settings give, where they are numbers. */
export const limitsOf = given => Object.fromEntries(Object.entries(LIMITS).map(([key, usual]) => [key, Number.isFinite(given?.[key]) && given[key] >= 0 ? given[key] : usual]));

function setup(ctx) {
    const { agent, bot } = ctx;
    const limits = limitsOf(ctx.config.stash_limits);
    const asker = askerOf(agent);
    const chests = () => ctx.ask(OWN_CHESTS);
    const cell = p => ({ x: Math.floor(p.x), y: Math.floor(p.y), z: Math.floor(p.z) });
    const me = () => cell(bot.entity.position);
    const bag = () => world.getInventoryCounts(bot);
    const total = () => Object.values(bag()).reduce((sum, n) => sum + n, 0);
    // What reaches into the game, for a test to stand in for.
    const hands = {
        goTo: (spot, close) => skills.goToPosition(bot, spot.x, spot.y, spot.z, close),
        canHaveChest: () => canHaveChest(bot),
        putDownChest: () => putDownChest(bot),
        oreNear: () => world.getNearestBlocksWhere(bot, GEM_ORES.map(name => bot.registry.blocksByName[name]?.id).filter(id => id !== undefined), VEIN, 1).length > 0,
        hostileNear: () => world.getNearbyEntities(bot, NEAR).some(entity => isHostile(entity) && isAlive(bot, entity) && entity.lastSeenAt === undefined),
        playersNear: () => world.getNearbyPlayers(bot, NEAR).filter(player => player !== bot.entity && player.username !== bot.username).map(({ username }) => username),
        ...ctx.options.hands,
    };
    const inOverworld = () => /overworld/.test(bot.game?.dimension ?? 'overworld');

    // ---- What the work in hand needs ----

    const fetched = new Map(); // item -> { count, until }
    const system = () => agent.agentSystem;
    const jobText = () => {
        const job = system()?.currentDirective;
        return job ? [job.objective, job.briefing, ...[job.constraints ?? []].flat()].filter(Boolean).join('\n') : '';
    };
    const nextSteps = () => (system()?.brain?.goals?.active() ?? []).map(goal => goal.check_list?.find(step => !step.completed)?.description ?? goal.name).join('\n');
    const kept = () => {
        for (const [name, { until }] of fetched) if (Date.now() > until) fetched.delete(name);
        return fetched;
    };
    function heldNow() {
        const have = everythingHad(bot) ?? bag();
        const held = heldBack({ job: jobText(), goals: nextSteps(), forPlayer: asker.behind().asked === true }, {
            have, isItem: name => Boolean(bot.registry.itemsByName[name]),
            ingredientsOf: name => (getItemCraftingRecipes(name) ?? []).map(([made]) => made).find(made => Object.keys(countFamilies(made)).length) ?? null,
        });
        for (const [name, { count }] of kept()) {
            const value = valueOf(name);
            if (value) held[value.family] = (held[value.family] ?? 0) + count * value.each;
        }
        return held;
    }
    /** What stays when the bag is emptied: what the job names, what is held back, and what was fetched for it. */
    function packedBesides(held) {
        const words = ` ${jobText().toLowerCase().replace(/[^a-z0-9]+/g, ' ')} `, keep = {};
        for (const name of Object.keys(bag())) {
            const value = valueOf(name), spoken = name.replaceAll('_', ' ');
            if (value ? held[value.family] > 0 : words.includes(` ${spoken} `) || words.includes(` ${spoken}s `)) keep[name] = value ? Math.min(held[value.family], 1e6) : -1;
        }
        for (const [name, { count }] of kept()) keep[name] = keep[name] === -1 ? -1 : Math.max(keep[name] ?? 0, count);
        return keep;
    }

    // ---- When ----

    let seenOre = 0; // when gem ore came in sight
    function veinOpen() {
        if (!hands.oreNear()) { seenOre = 0; return false; }
        seenOre ||= Date.now();
        return Date.now() - seenOre < VEIN_MS;
    }
    const isSafe = () => bot.health > HURT && !bot.isSleeping && !hands.hostileNear();
    const darkOut = () => inOverworld() && isNight(bot);
    /** Whose company the bot is in, or null: a player who gave the job, or whom it follows, or who is beside it when idle. */
    function company() {
        const { asked, by } = asker.behind();
        if (asked) return by;
        const doing = [agent.actions?.currentActionLabel, agent.actions?.resume_name];
        if (doing.includes('action:followPlayer')) return 'the player';
        if (system()?.currentDirective || !agent.isIdle?.()) return null;
        return hands.playersNear()[0] ?? null;
    }
    const due = ({ betweenJobs, held = heldNow() }) => {
        const open = veinOpen();
        return worthStoring(bag(), limits, held, kind => (kind === 'gems' ? !open : betweenJobs));
    };

    // ---- Where ----

    const home = () => (inOverworld() ? homeOf(agent) : null);
    const atHome = spot => { const at = home(); return Boolean(at && spot) && wayTo(at, spot) <= AT_HOME; };
    async function settleHome(at) {
        savedPlacesOf(agent).rememberPlace('home', at.x, at.y, at.z);
        await agent.history?.save?.();
        console.log(`[stash] Home is now ${at.x}, ${at.y}, ${at.z}.`);
    }
    const at = ({ x, y, z }) => `${x}, ${y}, ${z}`;
    const chestWords = spot => (spot.by ? `${spot.by}'s chest at ${at(spot)}` : atHome(spot) ? `your chest at home (${at(spot)})` : `your camp chest at ${at(spot)}`);

    // ---- Putting away ----

    let busy = false, notBefore = 0, toldNoChest = false, picked = 0;

    /**
     * Walks to where valuables go, puts them there, and comes back when asked to.
     * @returns {Promise<{ok: boolean, text: string}>} the text is for the model, and may be empty
     */
    async function store(going, { empty = false, back = true, held = {} } = {}) {
        const start = me(), known = chests().list();
        if (inOverworld() && !home()) {
            const spot = homeFrom({ me: start, own: known.filter(chest => chest.own), bed: ctx.ask(RESPAWN_BED)?.() ?? null });
            if (spot) await settleHome(cell(spot));
        }
        const spot = chooseSpot({ me: start, home: home(), chests: known, apart: limits.apart });
        if (darkOut() && (spot.blocks > BESIDE || !skills.isSheltered(bot))) return { ok: false, text: '' };
        // One that is better than what it wears is put on, and no spare.
        await bot.armorManager?.equipAll?.();

        const words = [];
        let target = spot.kind === 'chest' ? { ...cell(spot.at), by: spot.at.by } : null;
        if (spot.kind !== 'new' && spot.blocks > 3 && !await hands.goTo(spot.at, 3) && wayTo(me(), spot.at) > NEAR)
            return { ok: false, text: '' };
        const newChest = async () => {
            const settles = inOverworld() && !home();
            target = await hands.putDownChest();
            if (!target) return false;
            chests().claim(target);
            if (settles) await settleHome(target);
            words.push(`You put a chest down at ${at(target)}${settles ? ' and saved the spot as "home"' : atHome(target) ? '' : ' as a camp'}.`);
            return true;
        };
        if (!target && !await newChest()) return { ok: false, text: noChest(going) };

        const before = countFamilies(bag()), carried = total();
        const put = async () => (empty && atHome(target) ? await chests().putAll(packedBesides(held), AT_HOME) : await chests().put(going.items, AT_HOME));
        const stored = () => Object.fromEntries(Object.entries(before).map(([family, n]) => [family, n - (countFamilies(bag())[family] ?? 0)]).filter(([, n]) => n > 0));
        const all = () => Object.keys(going.counts).every(family => stored()[family] > 0);
        let result = await put();
        // Full, or meant for something else.
        if (!all() && !bot.interrupt_code && hands.canHaveChest() && await newChest()) result = await put();
        const done = stored(), some = Object.keys(done).length > 0;
        const rest = empty && carried - total() > going.items.reduce((sum, { count }) => sum + count, 0);
        if (some) words.push(`You put ${inWords(done)} away in ${chestWords(target)}${rest ? ', with whatever else you need not carry' : ''}.`);
        else if (going.items.length) return { ok: false, text: `You could not put ${inWords(going.counts)} away: ${result.text || 'no chest took it.'}` };
        else if (rest) words.push(`You put what you need not carry away in ${chestWords(target)}.`);
        if (back && !bot.interrupt_code && wayTo(me(), start) > NEAR / 2) await hands.goTo(start, 2);
        return { ok: true, text: words.join(' ') };
    }

    /** Said once, until a chest can be had. */
    function noChest(going) {
        if (toldNoChest || hands.canHaveChest()) return '';
        toldNoChest = true;
        const far = nearestChest();
        return `You carry ${inWords(going.counts)} and have no chest ${far && 'near '}to put it in, nor the wood for one (3 logs make one).${far}`;
    }

    /** Which of the chests it may use is nearest, as a sentence with a space before it, or nothing. */
    function nearestChest() {
        const [chest] = chests().list().toSorted((a, b) => wayTo(me(), a) - wayTo(me(), b));
        return chest ? ` The nearest you may use is ${chestWords(chest)}: ${whereFrom(me(), chest)}.` : '';
    }

    /** Runs `store` as the bot's action. Null when it was cut short. */
    async function run(work, by) {
        busy = true;
        let ended = null;
        try {
            await by(async () => { ended = await work(); });
        } catch (error) { console.warn(`[stash] ${error.stack ?? error}`); } finally { busy = false; }
        if (ended?.ok) toldNoChest = false;
        else notBefore = Date.now() + (ended ? AGAIN_MS : CUT_MS);
        console.log(`[stash] ${ended ? ended.text || 'Not now.' : 'Cut short.'}`);
        return ended;
    }
    const beforeCall = work => run(work, fn => agent.actions.runAction(`mode:${MODE_NAME}`, fn, { timeout: 5 }));
    const ready = () => Boolean(chests()) && !busy && Boolean(bot.entity) && Date.now() >= notBefore;

    /** On the way home, what is in the camp it starts from comes along. */
    async function emptyCamp() {
        const from = me(), room = bot.inventory.emptySlotCount?.() ?? 0;
        const camp = chests().list().filter(chest => chest.own && !atHome(chest) && wayTo(from, chest) <= CAMP_NEAR)
            .map(chest => ({ ...chest, items: Object.entries(chest.items ?? {}).filter(([name]) => valueOf(name)) })).find(({ items }) => items.length);
        if (!camp || room <= camp.items.length) return null;
        return await beforeCall(async () => {
            if (wayTo(me(), camp) > 3 && !await hands.goTo(camp, 3)) return { ok: false, text: '' };
            const before = countFamilies(bag());
            for (const [name, count] of camp.items) await chests().take(name, count, 5);
            const got = Object.fromEntries(Object.entries(countFamilies(bag())).map(([family, n]) => [family, n - (before[family] ?? 0)]).filter(([, n]) => n > 0));
            if (!Object.keys(got).length) return { ok: false, text: '' };
            return { ok: true, text: `You took ${inWords(got)} along from ${chestWords(camp)}.` };
        });
    }

    // ---- Before a call of the model's ----

    let jobSeen = null; // the job whose first call away has been
    let turn = 0;       // with no Brain, the answer to a message is a job
    ctx.intercept(TURN, 'turn', (next, ...args) => { turn++; return next(...args); });
    const jobNow = () => system()?.currentDirective?.id ?? `turn ${turn}`;

    async function aheadOf(call) {
        const first = jobSeen !== jobNow();
        const to = whereTo(call, name => placeOf(agent, name)), base = home();
        const goesHome = Boolean(to && base) && !to.blocks && wayTo(to, base) <= AT_HOME;
        if (goesHome && !atHome(me())) {
            const got = await emptyCamp();
            if (got?.ok) picked = Date.now();
            return got;
        }
        if (Date.now() - picked < PICKED_MS && !atHome(me())) return null; // on its way home with it
        const held = heldNow();
        if (base && atHome(me()) && isTrip(to, base, limits.trip) && !goesHome) {
            jobSeen = jobNow();
            const going = worthStoring(bag(), { gems: 1, metals: 1, dusts: 1 }, held) ?? { counts: {}, items: [] };
            return await beforeCall(() => store(going, { empty: true, back: false, held }));
        }
        const going = due({ betweenJobs: first, held });
        if (!going) { if (first && !worthStoring(bag(), limits, held)) jobSeen = jobNow(); return null; }
        const done = await beforeCall(() => store(going, { empty: first, held, back: !(to && 'x' in to) }));
        if (done) jobSeen = jobNow();
        return done;
    }

    ctx.intercept(TOOL_CALL, 'record', async (next, call, how) => {
        if (FETCHES.test(call.name)) {
            const before = bag(), result = await next(call, how);
            for (const [name, n] of Object.entries(bag())) {
                // What comes out of a chest or off the table is for something. A metal that was smelted is only metal.
                const more = n - (before[name] ?? 0);
                if (more > 0) fetched.set(name, { count: more + (fetched.get(name)?.count ?? 0), until: Date.now() + FETCHED_MS });
            }
            return result;
        }
        if (!LEAVES.test(call.name) || !ready() || !agent.isIdle?.() || company() || !isSafe()) return await next(call, how);
        const words = [(await aheadOf(call))?.text];
        const result = await next(call, how);
        // Home again: what it brought goes in the chest there.
        if (picked && ready() && agent.isIdle?.() && atHome(me()) && isSafe() && !how.stopped()) {
            picked = 0;
            const held = heldNow(), going = worthStoring(bag(), { gems: 1, metals: 1, dusts: 1 }, held);
            if (going) words.push((await beforeCall(() => store(going, { empty: true, back: false, held })))?.text);
        }
        return withWords(result, words.filter(Boolean));
    });
    ctx.listen(bot, 'death', () => { fetched.clear(); picked = 0; });

    // ---- By itself, and with a player ----

    let lookedAt = 0, idleSince = 0, inBagSince = 0;
    let asked = null;            // { counts, by, at }: what the bot last asked about
    const askedAbout = new Set(); // families not to be asked about again while they are in the bag

    function askPlayer(by) {
        const going = due({ betweenJobs: true });
        for (const family of askedAbout) if (!worthStoring(bag(), limits, {}, () => true)?.counts[family]) askedAbout.delete(family);
        const fresh = Object.keys(going?.counts ?? {}).filter(family => !askedAbout.has(family));
        if (!fresh.length) { inBagSince = 0; return; }
        inBagSince ||= Date.now();
        if (Date.now() - inBagSince < ASK_MS) return;
        inBagSince = 0;
        Object.keys(going.counts).forEach(family => askedAbout.add(family));
        asked = { counts: going.counts, by, at: Date.now() };
        Promise.resolve(agent.openChat(`I'm carrying ${inWords(going.counts)}. Want me to put ${Object.keys(going.counts).length === 1 && Object.values(going.counts)[0] === 1 ? 'it' : 'them'} away in a chest?`))
            .catch(error => console.warn('[stash] Could not ask:', error.message));
    }

    const mode = {
        name: MODE_NAME,
        description: 'When idle, put diamonds and other valuables away in a chest at home or in a camp. With a player, ask once instead.',
        interrupts: ['all'],
        on: true,
        active: false,
        update() {
            const now = Date.now();
            if (now - lookedAt < LOOK_MS || !ready() || !(bot.health > 0)) return;
            lookedAt = now;
            const by = company();
            if (by) { idleSince = now; askPlayer(by); return; }
            if (!agent.isIdle?.() || system()?.currentDirective || selfPrompterOf(agent).isActive()) { idleSince = now; return; }
            if (now - (idleSince ||= now) < IDLE_MS || !isSafe()) return;
            const held = heldNow(), going = due({ betweenJobs: true, held });
            if (going) void run(() => store(going, { empty: true, held }), fn => execute(mode, agent, fn));
        },
    };
    ctx.register(MODES, mode);

    ctx.register(COMMANDS, {
        name: '!stash',
        description: 'Put the diamonds, metals, lapis and redstone you carry away in your own chest: the nearest one, at home or in a camp, or a new one where you are when both are far. You come back afterwards.',
        params: {},
        perform: asAction('stash', async () => {
            if (!chests()) return toolResult('failed', 'Your chests are not kept track of (store_and_fetch is off).');
            const going = worthStoring(bag(), { gems: 1, metals: 1, dusts: 1 });
            if (!going) return toolResult('ok', 'You carry no diamonds, metals, lapis or redstone.');
            busy = true;
            asked = null;
            try {
                const { ok, text } = await store(going);
                return toolResult(ok ? 'ok' : 'failed', text || `You could not put ${inWords(going.counts)} away now: ${darkOut() ? 'it is night' : hands.canHaveChest() ? 'the way to the chest failed' : 'you have no chest near, nor the wood for one (3 logs)'}.${nearestChest()}`);
            } finally { busy = false; }
        }, { timeout: 10 }),
    }, { action: true });

    // ---- What the models are told ----

    ctx.intercept(SITUATION, 'facts', (next, role) => {
        const lines = next(role);
        if (!ROLES.has(role) || !bot.entity || !chests()) return lines;
        const held = chests().list().map(chest => ({ chest, counts: countFamilies(chest.items ?? {}), blocks: wayTo(me(), chest) }))
            .filter(({ counts }) => Object.keys(counts).length).sort((a, b) => a.blocks - b.blocks).slice(0, SHOWN);
        const more = held.length ? [`Put away: ${held.map(({ chest, counts }) => `${inWords(counts)} in ${chestWords(chest)}`).join('; ')}.`] : [];
        if (asked && Date.now() - asked.at < YES_MS) more.push(`You asked ${asked.by} whether to put ${inWords(asked.counts)} away. On a yes, use stash.`);
        return [...lines, ...more];
    });
    return { mode, limits, home, due, store, company };
}

/** A call's result with lines before it. */
function withWords(result, words) {
    if (!words.length) return result;
    const text = [`[Before this: ${words.join(' ')}]`, typeof result === 'string' ? result : result?.text].filter(Boolean).join('\n');
    if (typeof result !== 'object' || result === null) return text;
    return { ...result, text, ...(result.message === result.text ? { message: text } : {}) };
}
