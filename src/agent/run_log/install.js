// SPDX-License-Identifier: CC0-1.0
// The run log, as a module of the agent (docs/run-reports.md): what the bot's run came to, for whoever runs it.
//
// It looks at the bot once a second and writes into the run's trace (src/agent/training/, the RUN_RECORD slot):
//   - `sample`, every ten seconds: how the bot stands, and what the time since the last one went on (activity.js);
//   - `black_box`, for each death: the half minute before it, second by second, and what it took (black_box.js);
//   - `alarm`: trouble the bot does not get out of by itself, as it is raised and as it is over (alarms.js).
// An alarm is also said in the console and in the live log, so that it reaches a person while the bot plays.
//
// It only watches: nothing of it changes what the bot does, and no model is told of it.
import { defineModule, runAlone } from '../framework/index.js';
import { MODEL_CALL } from '../../models/points.js';
import { gettingUnstuck } from '../action/stuck_hold.js';
import { GOTO } from '../body/points.js';
import { lostItems } from '../death_recovery/decide.js';
import { LOG_LINE } from '../live_log/points.js';
import { SHUT_IN } from '../nights/points.js';
import { selfPrompterOf } from '../self_prompting/points.js';
import { RUN_RECORD } from '../training/points.js';
import { activityOf, Tally } from './activity.js';
import { Alarms } from './alarms.js';
import { BlackBox } from './black_box.js';
import { carried, moment, positionOf, sample } from './state.js';

const LOOK_MS = 1000;
const SAMPLE_MS = 10_000;
// How long after a respawn the bot has its bag back, in a world that keeps it.
const SETTLED_MS = 1000;
// A move shorter than this is a shuffle on the spot.
const MOVED_BLOCKS = 1.5;

/** The run log, as a module of the agent (docs/framework.md). */
export const runLog = defineModule({
    name: 'run_log',
    about: 'Writes down how a run goes: samples, where the time went, deaths and alarms',
    enabled: config => config.run_log === true,
    settings: ['run_log'],
    setup,
});

/** Sets it up on an agent by hand (a test, a live scene). `options.now` and `options.limits` (alarms.js) are for tests. */
export const installRunLog = (agent, options) => runAlone(runLog, agent, options);

const total = items => Object.values(items).reduce((sum, n) => sum + n, 0);
const apart = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

function setup(ctx) {
    const { agent, bot } = ctx;
    const now = ctx.options.now ?? Date.now;
    const record = (type, fields) => ctx.ask(RUN_RECORD)?.(type, fields);
    const alarms = new Alarms({ now, limits: ctx.options.limits, tell(alarm) {
        record('alarm', alarm);
        ctx.ask(LOG_LINE)?.('alarm', { status: alarm.state, text: alarm.text });
        console.warn(`[alarm] ${agent.name}: ${alarm.kind.replaceAll('_', ' ')}${alarm.state === 'cleared' ? ', over' : ''}. ${alarm.text}`);
    } });

    const asking = watchModels(ctx, alarms);
    watchWalks(ctx, alarms);

    // ---- Once a second ----

    const tally = new Tally(), box = new BlackBox();
    let lookedAt = null, sampledAt = null;
    let before = null;          // where the bot was at the last look
    let place = null;           // where it last got anywhere
    let walked = 0;             // for how long it has been on a walk since, in milliseconds
    let bags = [];              // its bag at the last two looks, the newest first
    let latest = { activity: 'idle', action: '' };

    const alive = () => bot.isAlive !== false && bot.health > 0;
    function look() {
        const pos = positionOf(bot);
        if (!pos) return;
        const at = now(), ms = lookedAt === null ? 0 : at - lookedAt;
        const { actions } = agent, legs = bot.pathfinder;
        const action = actions?.executing ? actions.currentActionLabel || 'an action' : '';
        const handsBusy = Boolean(bot.targetDigBlock || legs?.isMining?.() || legs?.isBuilding?.());
        const onRoute = Boolean(legs?.isMoving?.());
        if (!place || handsBusy || apart(pos, place) >= MOVED_BLOCKS) { place = pos; walked = 0; }
        else if (onRoute) walked += ms;
        const activity = activityOf({
            alive: alive(), sleeping: Boolean(bot.isSleeping), action, gettingUnstuck: gettingUnstuck(agent), shutIn: ctx.ask(SHUT_IN)(),
            onRoute, handsBusy, stillFor: walked / 1000,
            speed: before && ms > 0 ? apart(pos, before) / ms * 1000 : 0, asking: asking.size > 0,
        });
        latest = { activity, action };
        tally.add(activity, ms);
        if (alive()) {
            box.put(at, moment(bot, latest));
            bags = [carried(bot), ...bags].slice(0, 2);
        }
        alarms.look({ activity, ms, pos, wanted: wanted(agent), limit: limitOf(agent) });
        before = pos;
        lookedAt = at;
        if (sampledAt === null || at - sampledAt >= SAMPLE_MS) takeSample(at);
    }
    function takeSample(at = now()) {
        if (!positionOf(bot)) return;
        sampledAt = at;
        record('sample', {
            ...sample(bot, { ...latest, asking: [...new Set(asking.values())], job: agent.agentSystem?.currentDirective?.id ?? null, usd: agent.prompter?.usage?.sessionCost ?? null }),
            time: tally.take(),
        });
    }
    // A look that fails is one look lost, and never the bot's trouble.
    const safely = fn => { try { fn(); } catch (error) { console.warn('[run log]', error?.stack ?? error); } };
    ctx.at('firstSpawn', () => ctx.every(LOOK_MS, () => safely(look)));

    // ---- Deaths ----

    let death = null; // the last one, until it is known what it took
    const settle = ({ back = false } = {}) => safely(() => {
        if (!death) return;
        const { at, bag, pos, dim, seconds } = death;
        death = null;
        // Until it is back, a full bag can be one that nobody has emptied yet.
        const lost = lostItems(bag, carried(bot)), known = back || total(lost) > 0;
        record('black_box', { diedAt: at, pos, dim, lost: known ? lost : null, seconds });
    });
    ctx.listen(bot, 'death', () => safely(() => {
        settle(); // it died again before it had its bag back
        const at = now();
        // A server can empty the bag a moment before it says that the bot is dead.
        const bag = [carried(bot), ...bags].reduce((best, items) => (total(items) > total(best) ? items : best), {});
        death = { at, bag, pos: positionOf(bot), dim: bot.game?.dimension ?? null, seconds: box.take(at) };
        bags = [];
        before = place = null;
        alarms.died();
    }));
    ctx.at('spawn', life => { if (death) life.after(SETTLED_MS, () => settle({ back: true })); });

    // ---- The end ----

    const finish = () => { settle(); safely(() => takeSample()); };
    ctx.at('end', finish);
    ctx.own(() => { if (lookedAt !== null) finish(); }); // switched off while the bot plays
    return { alarms, look, finish };
}

/** The requests that are out, by role, kept as they come and go. How each ended is told to the alarms. */
function watchModels(ctx, alarms) {
    const out = new Map();
    let count = 0;
    ctx.intercept(MODEL_CALL, 'record', async (next, request, send) => {
        const id = ++count, role = request?.role ?? 'text';
        out.set(id, role);
        try {
            const reply = await next(request, send);
            alarms.asked(role);
            return reply;
        } catch (error) {
            // One that was called off, or that a usage limit kept from going out, says nothing of the model.
            if (error?.message !== 'Request cancelled' && error?.name !== 'AbortError' && !String(error?.code ?? '').startsWith('budget_')) alarms.asked(role, error);
            throw error;
        } finally { out.delete(id); }
    });
    return out;
}

/** Tells the alarms how far each walk got. */
function watchWalks(ctx, alarms) {
    const { bot } = ctx;
    let from = null;
    ctx.listen(bot, 'goal_updated', goal => { if (goal) from ??= positionOf(bot); });
    ctx.observe(GOTO, ({ outcome }) => {
        const to = positionOf(bot), began = from;
        from = null;
        // One that was stopped for something else has not failed.
        if (began && to && (outcome === 'done' || !bot.interrupt_code)) alarms.walked(apart(began, to), outcome === 'done');
    });
}

/** Whether the bot has something to do: a job, an open goal, or a goal it prompts itself toward. A player's stop ends that. */
function wanted(agent) {
    const system = agent.agentSystem;
    if (system?.held) return false;
    return Boolean(system?.currentDirective || system?.brain?.goals?.active?.().length || selfPrompterOf(agent)?.isActive?.());
}

/** What keeps the bot from asking its models, in words, or null. */
function limitOf(agent) {
    const state = agent.prompter?.usage?.standing?.().state ?? 'ok';
    return state === 'ok' ? null : state === 'paused' ? 'a usage limit is reached.' : 'a usage limit is set, and what its models use can\'t be measured.';
}
