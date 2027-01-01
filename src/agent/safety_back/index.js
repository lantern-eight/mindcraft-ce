// SPDX-License-Identifier: CC0-1.0
// Safety that comes back on, as a module of the agent (docs/threat-reflexes.md): a mode that keeps the bot alive, which
// the model switches off for the job in hand, is on again once that job is over, once the bot has died, or after five
// minutes. The model does it for a reason of the moment (it is driven off a hole it digs) and doesn't think of it again.
//
// Only what the model itself switches is given back. A player's `!setMode`, a switch on the MindServer page and a profile
// say how the bot is to be, and stay: they are no tool calls (TOOL_CALL), and any of them settles the mode here too.
import { TOOL_CALL } from '../commands/points.js';
import { MODE_SWITCH } from '../body/points.js';
import { defineModule, runAlone } from '../framework/index.js';
import { serverProxy } from '../mindserver_proxy.js';
import { selfPrompterOf } from '../self_prompting/points.js';
import { NEWS, TURN } from '../turn/points.js';

/** The modes that keep the bot alive. */
export const SAFETY = new Set(['lava_safety', 'drowning_safety', 'freezing_safety', 'out_of_water', 'self_preservation', 'creeper_safety', 'mob_safety', 'self_defense', 'nights']);
export const LONGEST_MS = 5 * 60_000;
const MINUTES = LONGEST_MS / 60_000;

export const safetyBack = defineModule({
    name: 'safety_back',
    about: 'A safety mode the model switched off comes back on when its job is over',
    enabled: config => config.safety_back === true,
    settings: ['safety_back'],
    setup,
});

/** Sets it up on an agent by hand (a test, a live scene). Answers null when the settings leave it off. */
export const installSafetyBack = (agent, options) => runAlone(safetyBack, agent, options);

export default safetyBack;

function setup(ctx) {
    const { agent, bot } = ctx;
    // A mode's name -> { job, timer }. `job` is the directive the model was at, or null when it was answering a message.
    const off = new Map();
    let news = [];  // what came back on with its job still going, until it is told
    let turns = 0;  // messages being answered

    // The MindServer keeps how the modes stand, and a restarted bot starts from it: a mode that is to come back is on there.
    const report = () => serverProxy.reportModes(bot.modes.getList().map(mode => (off.has(mode.name) ? { ...mode, on: true } : mode)));
    const forget = name => { clearTimeout(off.get(name)?.timer); return off.delete(name); };

    function giveBack(names) {
        const back = names.filter(name => forget(name) && bot.modes.exists(name) && !bot.modes.isOn(name));
        if (!back.length) return back;
        for (const name of back) bot.modes.setOn(name, true);
        console.log(`[safety] On again: ${back.join(', ')}.`);
        report();
        return back;
    }
    const jobOver = isOver => {
        news = [];
        giveBack([...off].filter(([, { job }]) => isOver(job)).map(([name]) => name));
    };

    ctx.intercept(TOOL_CALL, 'record', async (next, call, how) => {
        const name = call.arguments?.mode_name;
        if (call.name !== 'setMode' || !SAFETY.has(name)) return await next(call, how);
        const wasOn = bot.modes.exists(name) && bot.modes.isOn(name);
        const result = await next(call, how);
        if (!wasOn || bot.modes.isOn(name)) return result;
        off.set(name, {
            job: agent.agentSystem?.currentDirective?.id ?? null,
            timer: ctx.after(LONGEST_MS, () => { news.push(...giveBack([name])); }),
        });
        report();
        const words = `It comes back on by itself when this job is done, if you die, or after ${MINUTES} minutes. Only a player can keep it off, with !setMode or on the MindServer page.`;
        return typeof result === 'string' ? `${result} ${words}` : { ...result, text: `${result.text} ${words}` };
    });

    // Whoever switches a mode says how it stands from now on, so there is nothing to give back. `!setMode` then reports
    // every mode as it is, those that are to come back too, so that is put right after it.
    ctx.intercept(MODE_SWITCH, 'lock', (next, name, on) => {
        const done = next(name, on);
        if (done === false) return done;
        forget(name);
        if (off.size) queueMicrotask(report);
        return done;
    });

    if (agent.agentSystem?.events) ctx.listen(agent.agentSystem.events, 'directive', ({ current }) => jobOver(job => job !== null && job !== current?.id));
    // With no Brain the job is the answer to a message, or the goal the bot prompts itself with, a message at a time.
    ctx.intercept(TURN, 'turn', async (next, ...args) => {
        turns++;
        try { return await next(...args); }
        finally { if (--turns === 0 && !selfPrompterOf(agent).isActive()) jobOver(job => job === null); }
    });
    ctx.listen(bot, 'death', () => jobOver(() => true));

    ctx.register(NEWS, { name: 'safety_back', fresh() {
        const back = news;
        news = [];
        const line = () => {
            const on = back.filter(name => bot.modes.exists(name) && bot.modes.isOn(name));
            return on.length ? `[On again after ${MINUTES} minutes: ${on.join(', ')}]` : null;
        };
        return back.length ? [line] : [];
    } });

    // The setting switched off with a mode still to come back. A change of settings puts the modes back as they were once
    // the modules have changed (live_settings.js), so this waits until that is done.
    ctx.own(() => {
        const names = [...off.keys()];
        names.forEach(forget);
        if (names.length) queueMicrotask(() => { for (const name of names) if (bot.modes.exists(name)) bot.modes.setOn(name, true); });
    });
    return true;
}
