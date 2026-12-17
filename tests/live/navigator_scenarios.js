// SPDX-License-Identifier: CC0-1.0
// Live travel scenarios against a real server (no model calls, free to run).
//   node tests/live/navigator_scenarios.js [--edition=java|bedrock] [--port=55926]
// On Java it needs Node 22, Java 25 and a server jar: set MC_TEST_JAVA and MC_TEST_SERVER_JAR. On Bedrock it
// needs Docker and the `bedrock` branch's libraries (stage.js).
//
// The unit tests check the navigator's choices with pretend legs. These check it with the real
// pathfinder, the real recorder laying the trail, and the real travel skill a command would call.
//
// The scene is a U-shaped corridor cut into solid stone. Its two arms run side by side with a wall of
// dirt one block thick between them, so the far end of the corridor is two blocks from the near end
// through the wall, and 84 on foot. Dirt is quick to dig by hand, so without a known way travel finds
// it cheaper to go straight through. The last step shows that, for comparison.
//
// The planks and the gravel scenes use corridors of their own, the same shape, farther along: one walled up with planks someone
// puts up while the bot watches (good-neighbor rules on), one with gravel fallen across it.
import assert from 'node:assert/strict';
import path from 'node:path';
import Vec3 from 'vec3';
import rootSettings from '../../settings.js';
import { setSettings } from '../../src/agent/settings.js';
import { openStage, delay, waitFor } from './stage.js';
import { fairPlaySettings, LIVE_VIEW } from '../helpers/live_view.js';
import { recorderOf, storeOf } from '../../src/agent/memory/handle.js';
import { tempDir } from '../helpers/temp_dir.js';

const port = Number(process.argv.find(a => a.startsWith('--port='))?.split('=')[1] || 55926);
const NAME = 'Wayfinder';
const results = [];
const step = async (name, fn) => {
    const started = Date.now();
    const details = await fn();
    const result = { name, status: 'passed', durationMs: Date.now() - started, ...(details || {}) };
    results.push(result);
    console.log(JSON.stringify(result));
};

// The corridor. Arm A runs east along z = 0, the link joins the arms at its east end, arm B runs back
// west along z = 2. The dirt wall is everything between the arms.
const LENGTH = 40;
const START = { x: 0, y: 70, z: 0 };  // the west end of arm A
const FAR = { x: 0, y: 70, z: 2 };    // the west end of arm B: two blocks away, through the wall
const inCorridor = (x, y, z) => (y === 70 || y === 71) && x >= 0 && x <= LENGTH && (z === 0 || z === 2 || (z === 1 && x === LENGTH));
const inWall = (x, y, z) => (y === 70 || y === 71) && z === 1 && x >= 0 && x < LENGTH;

const stage = await openStage({ port });
let bot;
try {
    setSettings({ ...rootSettings, ...stage.settings, ...fairPlaySettings(), world_memory: true });
    const { initBot } = await import('../../src/utils/mcdata.js');
    const { ActionManager } = await import('../../src/agent/action_manager.js');
    const { initModes } = await import('../../src/agent/modes.js');
    const { installFairPlay } = await import('../../src/agent/fairplay/install.js');
    const { installWorldMemory } = await import('../../src/agent/memory/index.js');
    const { memoryLinks } = await import('../../src/agent/library/memory_links.js');
    const { fairLegsOf } = await import('../../src/agent/legs/fair_legs.js');
    const { MemoryBank } = await import('../../src/agent/memory_bank.js');
    const { setTravelGuide } = await import('../../src/agent/library/travel_guide.js');
    const { installGoodNeighbor } = await import('../../src/agent/neighbor/install.js');
    const { guardBot } = await import('../../src/agent/neighbor/enforce.js');
    const skills = await import('../../src/agent/library/skills.js');

    bot = initBot(NAME);
    bot.on('error', error => console.error('Bot error:', error.message));
    await stage.join(bot);
    const cmd = stage.cmd;

    // The parts of a CE agent that skills and fair play use, without a model behind them.
    const agent = {
        name: NAME, bot, task: null, shut_up: true, last_sender: null, blocked_actions: [], memory_bank: new MemoryBank(),
        prompter: { profile: {}, getInitModes: () => ({}) },
        self_prompter: { isActive: () => false, stopLoop: () => {} },
        openChat: () => {}, handleMessage: () => {},
        clearBotLogs: () => { bot.output = ''; bot.interrupt_code = false; },
        requestInterrupt: () => {
            bot.interrupt_code = true; bot.stopDigging(); bot.pathfinder.setGoal(null); bot.clearControlStates(); bot.pvp?.stop();
        },
        isIdle: () => !agent.actions.executing,
    };
    agent.actions = new ActionManager(agent);
    initModes(agent);
    installWorldMemory(agent, { memoryDir: tempDir('navigator-live-'), links: memoryLinks });
    const handle = installFairPlay(agent);
    assert.ok(handle?.navigator, 'world memory is on, with a navigator');
    const trail = () => storeOf(agent).trail;
    // What the navigator did on each trip, for the checks below and for the record.
    const trips = [];
    const follow = handle.navigator.follow;
    handle.navigator.follow = async (...args) => {
        const started = Date.now();
        const result = await follow(...args);
        trips.push({ ...result, seconds: Number(((Date.now() - started) / 1000).toFixed(1)) });
        return result;
    };
    // Every block the bot starts to dig, with where it stood and who asked: when a walk that should break
    // nothing has broken something, this says which code dug.
    const digs = [];
    const callers = (from, to) => new Error().stack.split('\n').slice(from, to).map(line => line.trim().replace(/^at /, '').replace(/\(?\S*\/(src|node_modules|tests)\//, '($1/'));
    // The goal the pathfinder walks to, and who set it: the pathfinder digs for whatever goal it has.
    let goalNow = null;
    const setGoal = bot.pathfinder.setGoal;
    bot.pathfinder.setGoal = function (goal, ...rest) {
        goalNow = goal && { goal: `${goal.constructor?.name} ${goal.x},${goal.y},${goal.z}`, canDig: bot.pathfinder.movements?.canDig, by: callers(3, 10) };
        return setGoal.call(this, goal, ...rest);
    };
    const dig = bot.dig;
    bot.dig = function (block, ...rest) {
        const p = bot.entity.position;
        digs.push({ block: `${block?.name} ${block?.position}`, from: [p.x, p.y, p.z].map(n => Number(n.toFixed(1))), trips: trips.length,
            canDigNow: bot.pathfinder.movements?.canDig, for: goalNow, by: callers(3, 5) });
        return dig.call(this, block, ...rest);
    };
    const act = (label, fn) => agent.actions.runAction(label, fn, { timeout: 2 });
    const rawName = (x, y, z) => bot.blockAt(new Vec3(x, y, z))?.name; // the test may peek at the truth
    const settled = async () => { await delay(400); await waitFor(() => !recorderOf(agent).busy, 20000, () => 'the look-around never finished'); await delay(300); };
    // Waits for blocks the console just put across the way to have reached the bot. A busy server can take
    // seconds over a command, and a bot sent off before the blocks came would be past them when they did.
    const arrived = (name, x, z) => waitFor(() => rawName(x, 70, z) === name && rawName(x, 71, z) === name, 30000, () => `the ${name} at ${x}, 70, ${z} never came`);
    const walkTo = async (spot, near = 0) => {
        const result = await act('test:walk', () => skills.goToPosition(bot, spot.x, spot.y, spot.z, near));
        return result.text ?? result.message ?? '';
    };
    const distanceTo = spot => bot.entity.position.distanceTo(new Vec3(spot.x + 0.5, spot.y, spot.z + 0.5));

    /** Builds the corridor afresh. */
    const build = async () => {
        await cmd(`fill -3 69 -3 ${LENGTH + 3} 73 5 stone`);
        await cmd(`fill 0 70 0 ${LENGTH} 71 0 air`);
        await cmd(`fill 0 70 2 ${LENGTH} 71 2 air`);
        await cmd(`fill ${LENGTH} 70 1 ${LENGTH} 71 1 air`);
        await cmd(`fill 0 70 1 ${LENGTH - 1} 71 1 dirt`);
        await cmd('kill @e[type=item]');
    };
    /** Every cell of the scene that is not what was built, apart from the ones the test changed itself. */
    const changed = (allowed = () => false) => {
        const cells = [];
        for (let x = -3; x <= LENGTH + 3; x++) for (let y = 69; y <= 73; y++) for (let z = -3; z <= 5; z++) {
            const expected = inCorridor(x, y, z) ? 'air' : inWall(x, y, z) ? 'dirt' : 'stone';
            const name = rawName(x, y, z);
            if (name !== expected && !allowed(x, y, z)) cells.push(`${x},${y},${z}:${name}`);
        }
        return cells;
    };

    await build();
    await cmd(`tp ${NAME} ${START.x + 0.5} ${START.y} ${START.z + 0.5} -90 0`);
    await delay(2500);
    await settled();
    assert.deepEqual(changed(), [], 'the scene is as built');

    await step('it walks the corridor once, end to end, and back', async () => {
        // In stages, each a straight walk, so this first trip is ordinary travel and nothing else.
        const corners = [{ x: LENGTH, y: 70, z: 0 }, { x: LENGTH, y: 70, z: 2 }, FAR];
        // What each walk said and where it ended, for the record when one goes wrong: a walk that stops short
        // leaves the next one to start from the wrong place.
        const walks = [];
        // The way out is searched a slice at a time, 3 ms a tick, as on a machine with much else to do: the
        // search for an arm of the corridor then takes a dozen ticks, and the bot sets off on the part of the
        // route found so far while the rest is still being searched. A search that loses the corridor on the
        // way settles for the long way back and a dig through the wall between the arms. Only seeing all
        // around: through a screen the bot comes to each corner without having looked down the next arm, and a
        // search that thin runs out of its second before the bot has turned to look.
        const SLICE_MS = 3;
        const leg = async (corner, sliced = false) => {
            // The routes the pathfinder settled on, and any that dig, each with its cost, its length, how
            // many blocks it digs and where it leads first.
            const routes = [];
            const onPath = r => {
                const dug = r.path.reduce((n, node) => n + (node.toBreak?.length ?? 0), 0);
                if (r.status === 'partial' && !dug) return;
                const line = `${r.status} cost ${r.cost?.toFixed?.(1)} steps ${r.path.length} digs ${dug} via ${r.path.slice(0, 4).map(n => `${Math.floor(n.x)},${Math.floor(n.z)}`).join(' ')}`;
                if (routes.at(-1) !== line && routes.length < 8) routes.push(line);
                // A search that found no way: what the bot took the arm ahead to be, feet and head, where it changes.
                if (r.status === 'noPath' && routes.length < 8) {
                    const p = bot.entity.position.floored(), runs = [];
                    for (let x = Math.min(p.x, corner.x); x <= Math.max(p.x, corner.x); x++) {
                        const note = `${fairLegsOf(bot).cellNote(x, 70, p.z)} / ${fairLegsOf(bot).cellNote(x, 71, p.z)}`;
                        if (runs.at(-1)?.[1] !== note) runs.push([x, note]);
                    }
                    routes.push(`took the arm from ${p.x},${p.z} for ${runs.map(([x, note]) => `${x}: ${note}`).join('; ')}`);
                }
            };
            bot.on('path_update', onPath);
            // What the bot took the way to be once it had looked ahead, as the walk was about to plan: the two
            // cells toward the corner and their floors (? never seen, ~ only taken for it), and where it faced.
            const legs = fairLegsOf(bot);
            const lookAhead = legs.lookAhead;
            let looked = null;
            legs.lookAhead = async goal => {
                const result = await lookAhead(goal);
                const p = bot.entity.position.floored(), dx = Math.sign(corner.x - p.x), dz = Math.sign(corner.z - p.z);
                const note = (x, y, z) => { const b = legs.believed(x, y, z); return `${b?.name}${b?.unseen ? '?' : ''}${b?.inferred ? '~' : ''}`; };
                looked = { looked: result, yaw: Number(bot.entity.yaw.toFixed(2)), pitch: Number(bot.entity.pitch.toFixed(2)),
                    way: [1, 2].map(d => `${note(p.x + dx * d, p.y, p.z + dz * d)} on ${note(p.x + dx * d, p.y - 1, p.z + dz * d)}`) };
                return result;
            };
            const slice = bot.pathfinder.tickTimeout;
            if (sliced) bot.pathfinder.tickTimeout = SLICE_MS;
            let text;
            try { text = await walkTo(corner); } finally { bot.off('path_update', onPath); bot.pathfinder.tickTimeout = slice; legs.lookAhead = lookAhead; }
            const p = bot.entity.position;
            walks.push({ to: [corner.x, corner.z], at: [p.x, p.y, p.z].map(n => Number(n.toFixed(1))), text: text.replace(/\s+/g, ' ').slice(0, 160), looked, routes });
        };
        for (const corner of corners) await leg(corner, LIVE_VIEW === 'all');
        assert.ok(distanceTo(FAR) <= 1.5, `it reached the far end (the walks: ${JSON.stringify(walks)})`);
        for (const corner of [corners[1], corners[0], START]) await leg(corner);
        assert.ok(distanceTo(START) <= 1.5, 'and came back');
        assert.deepEqual(changed(), [], `walking it broke nothing (the walks: ${JSON.stringify(walks)}; the digs: ${JSON.stringify(digs)})`);
        // The way back was already known, so those walks followed the trail. The last one, the length
        // of an arm, is too far for one hop.
        const back = trips.at(-1);
        assert.equal(back.reached, 'end');
        assert.ok(back.hops >= 2, `the walk back down the arm took ${back.hops} hop`);
        // Each end's own crumb, in its own arm: the ends are two blocks apart through the wall, and a walk that
        // stopped at the far end less than a crumb's spacing past its last crumb leaves the start's nearer.
        const from = trail().nearest(START, { maxDistance: 5, filter: crumb => crumb.z < 1 });
        const to = trail().nearest(FAR, { maxDistance: 5, filter: crumb => crumb.z >= 2 });
        const route = trail().route(from?.id, to?.id);
        // What the trail holds when it doesn't: the two ends, the way between them with blocked links
        // counted, every link marked blocked, and what each walk and trip said.
        const held = () => {
            const any = from && to ? trail().route(from.id, to.id, { useBlocked: true }) : null;
            const blocked = [];
            for (const id of any?.ids ?? []) {
                const crumb = trail().get(id);
                for (const link of crumb.links) if (link.blocked) blocked.push(`${id}@${Math.floor(crumb.x)},${Math.floor(crumb.z)}->${link.to}`);
            }
            return JSON.stringify({ crumbs: trail().size, from, to, stops: route?.ids.length ?? null, stopsWithBlocked: any?.ids.length ?? null, blocked, walks, trips });
        };
        assert.ok(route && route.ids.length >= 8, `the trail joins the two ends the long way (${held()})`);
        return { crumbs: trail().size, routeStops: route.ids.length, routeSeconds: Number(route.seconds.toFixed(1)), lastWalkBack: back };
    });

    await step('sent to the far end, two blocks away through the wall, it walks round and breaks nothing', async () => {
        let farthestEast = -Infinity;
        const watch = () => { farthestEast = Math.max(farthestEast, bot.entity.position.x); };
        bot.on('move', watch);
        const started = Date.now();
        const text = await walkTo(FAR);
        bot.off('move', watch);
        assert.ok(distanceTo(FAR) <= 1.5, `it stopped ${distanceTo(FAR).toFixed(1)} blocks short: ${text}`);
        // What the walk said, what the navigator did, and the crumbs it had to go by at each end, when it dug.
        const went = () => {
            const here = bot.entity.position;
            const crumbs = spot => [0, 1, 2, 3].reduce((found, _) => {
                const crumb = trail().nearest(spot, { maxDistance: 12, filter: c => !found.some(f => f.id === c.id) });
                return crumb ? [...found, crumb] : found;
            }, []).map(c => `${c.id}@${c.x.toFixed(1)},${c.z.toFixed(1)}`);
            return JSON.stringify({ text, trip: trips.at(-1), at: [here.x, here.y, here.z].map(n => Number(n.toFixed(1))), current: trail().current,
                nearStart: crumbs(START), nearFar: crumbs(FAR), digs });
        };
        assert.deepEqual(changed(), [], `no block was broken or placed (${went()})`);
        assert.ok(farthestEast >= LENGTH - 1, `it went round by the far corner (x reached ${farthestEast.toFixed(1)})`);
        assert.match(text, /Following a way you have walked before/);
        assert.equal(trips.at(-1).reached, 'end', 'the navigator took it all the way');
        return { seconds: Number(((Date.now() - started) / 1000).toFixed(1)), text: text.trim().split('\n')[0], trip: trips.at(-1) };
    });

    await step('with the corridor walled up halfway, it says so and still gets back', async () => {
        await cmd('fill 20 70 2 20 71 2 stone'); // across arm B, between the bot and the corner
        await arrived('stone', 20, 2);
        await delay(800);
        const walled = (x, y, z) => x === 20 && z === 2 && (y === 70 || y === 71);
        const text = await walkTo(START);
        // Seeing all around, the bot sees the new wall down the corridor before it sets off, and says where it
        // is. Through a player's screen it faces away from it, walks on, and learns of it when it comes on
        // screen: it says the way is blocked, and may then take the short way through the dirt instead.
        if (LIVE_VIEW === 'all') assert.match(text, /The way you walked before is blocked near \d+, 70, 2: /);
        else assert.match(text, /The way you walked before is blocked near -?\d+, 70, -?\d+: /);
        assert.ok(distanceTo(START) <= 1.5, `it stopped ${distanceTo(START).toFixed(1)} blocks short: ${text}`);
        const dug = changed(walled);
        return { said: text.split('\n').filter(line => /blocked|Going around/.test(line)), dug, trip: trips.at(-1), wallStillThere: rawName(20, 70, 2) === 'stone' && rawName(20, 71, 2) === 'stone' };
    });

    /** The same U-shaped corridor with its near arm along z = Z0, built afresh, walked end to end and back. */
    const layCorridor = async Z0 => {
        await cmd(`fill -3 69 ${Z0 - 3} ${LENGTH + 3} 73 ${Z0 + 5} stone`);
        await cmd(`fill 0 70 ${Z0} ${LENGTH} 71 ${Z0} air`);
        await cmd(`fill 0 70 ${Z0 + 2} ${LENGTH} 71 ${Z0 + 2} air`);
        await cmd(`fill ${LENGTH} 70 ${Z0 + 1} ${LENGTH} 71 ${Z0 + 1} air`);
        await cmd(`fill 0 70 ${Z0 + 1} ${LENGTH - 1} 71 ${Z0 + 1} dirt`);
        await cmd('kill @e[type=item]');
        await cmd(`tp ${NAME} 0.5 70 ${Z0 + 0.5} -90 0`);
        await delay(2000);
        await settled();
        const corners = [{ x: LENGTH, y: 70, z: Z0 }, { x: LENGTH, y: 70, z: Z0 + 2 }, { x: 0, y: 70, z: Z0 + 2 }];
        for (const corner of corners) await walkTo(corner);
        for (const corner of [corners[1], corners[0], { x: 0, y: 70, z: Z0 }]) await walkTo(corner);
        await walkTo({ x: 0, y: 70, z: Z0 + 2 }); // to the far end by the known way, to start the scene there
        assert.ok(distanceTo({ x: 0, y: 70, z: Z0 + 2 }) <= 1.5, 'the bot is at the far end of the corridor');
    };
    /** What is not stone, dirt or air where it was built, in the corridor along z = Z0. */
    const changedAt = (Z0, allowed = () => false) => {
        const cells = [];
        for (let x = -3; x <= LENGTH + 3; x++) for (let y = 69; y <= 73; y++) for (let z = Z0 - 3; z <= Z0 + 5; z++) {
            const expected = inCorridor(x, y, z - Z0) ? 'air' : inWall(x, y, z - Z0) ? 'dirt' : 'stone';
            const name = rawName(x, y, z);
            if (name !== expected && !allowed(x, y, z)) cells.push(`${x},${y},${z}:${name}`);
        }
        return cells;
    };
    /** For the record when a walk back says the wrong thing: what the navigator did, where the bot ended, what it changed and holds. */
    const walkRecord = Z0 => {
        const p = bot.entity.position;
        const bag = Object.fromEntries(bot.inventory.items().map(item => [item.name, item.count]));
        return `[trip ${JSON.stringify(trips.at(-1))}; at ${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)}; changed ${JSON.stringify(changedAt(Z0))}; holds ${JSON.stringify(bag)}; digs ${JSON.stringify(digs.slice(-6))}]`;
    };
    /** Turns the bot to face down arm B from its west end, towards x = 20, as a player watching it would. */
    const faceEast = async () => { await bot.look(-Math.PI / 2, 0, true); await delay(300); await settled(); };

    await step('someone walls up the way back with planks as the bot watches: it digs neither through nor round, and says so', async () => {
        const Z0 = 20, START3 = { x: 0, y: 70, z: Z0 };
        const config = { good_neighbor: { protect_builds: true, protect_chests: true, protect_animals: true, protected_areas: [] } };
        assert.ok(installGoodNeighbor(agent, { config }), 'good-neighbor rules installed');
        await layCorridor(Z0);
        await faceEast();
        await cmd(`fill 20 70 ${Z0 + 2} 20 71 ${Z0 + 2} oak_planks`);
        await arrived('oak_planks', 20, Z0 + 2);
        await delay(800);
        await settled();
        const planks = (x, y, z) => x === 20 && z === Z0 + 2 && (y === 70 || y === 71);
        const text = await walkTo(START3);
        assert.match(text, /The way you walked before is blocked near \d+, 70, \d+: oak_planks someone built\./, `${text} ${walkRecord(Z0)}`);
        assert.match(text, /won't dig past or round it/);
        assert.deepEqual(changedAt(Z0, planks), [], 'nothing dug: not the dirt between the arms, not the stone round the planks');
        assert.equal(rawName(20, 70, Z0 + 2), 'oak_planks', 'the planks are where they were put');
        assert.ok(distanceTo(START3) > 1.5, 'so it could not get back');
        return { said: text.split('\n').filter(line => /blocked|dig|Going around/.test(line)), trip: trips.at(-1) };
    });

    await step('gravel fallen across the way is named, and the bot gets past it as before', async () => {
        guardBot(bot, null); // good-neighbor rules off again for the rest
        const Z0 = 40, START4 = { x: 0, y: 70, z: Z0 };
        await layCorridor(Z0);
        await faceEast();
        await cmd(`setblock 20 70 ${Z0 + 2} gravel`);
        await cmd(`setblock 20 71 ${Z0 + 2} gravel`);
        await arrived('gravel', 20, Z0 + 2);
        await delay(1500);
        await settled();
        const text = await walkTo(START4);
        assert.match(text, /The way you walked before is blocked near \d+, 70, \d+: gravel that fell in\./, `${text} ${walkRecord(Z0)}`);
        assert.doesNotMatch(text, /won't dig/);
        assert.ok(distanceTo(START4) <= 1.5, `it got back: ${text}`);
        return { said: text.split('\n').filter(line => /blocked|dig|Going around/.test(line)), trip: trips.at(-1) };
    });

    await step('for comparison: the same trip with no known way goes straight through the wall', async () => {
        // The scene is rebuilt and the guide taken away, so this is travel as it is without the trail.
        // What it does is reported, not asserted: it is here to show what the known way changes.
        setTravelGuide(null);
        await build();
        await cmd(`tp ${NAME} ${START.x + 0.5} ${START.y} ${START.z + 0.5} -90 0`);
        await delay(1500);
        await settled();
        let farthestEast = -Infinity;
        const watch = () => { farthestEast = Math.max(farthestEast, bot.entity.position.x); };
        bot.on('move', watch);
        await walkTo(FAR);
        bot.off('move', watch);
        return { reached: distanceTo(FAR) <= 1.5, dug: changed(), farthestEast: Number(farthestEast.toFixed(1)) };
    });

    await step('after all of that, the bot issued no command of its own', () => {
        stage.sentNoCommand(bot);
    });

    console.log(JSON.stringify({ status: 'passed', steps: results.length }));
} catch (error) {
    console.error(error);
    console.log(JSON.stringify({ status: 'failed', error: error.message, passedSteps: results.length }));
    process.exitCode = 1;
} finally {
    bot?.quit();
    await stage.stop();
}
