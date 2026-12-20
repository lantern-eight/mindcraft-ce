// SPDX-License-Identifier: CC0-1.0
// A close-up of one spot on a routing head-to-head route: puts the "ours" bot there and has it travel once
// toward the route's end, logging every route the pathfinder plans, every time it gives one up and why, every
// block it places or fails to place, and where it is each second. For finding out why a trip stalled or fell
// where a head-to-head record says it did. No model calls, free to run.
//   node tests/live/routing_replay.js --route=lake --at=-124,92,891 [--back] [--seconds=120] [--tour]
//        [--give=dirt:32] [--tp] [--there-first] [--first-seconds=900] [--edition=java|bedrock] [--port=56990]
//        [--steps=6] [--beliefs=x0,y0,z0,x1,y1,z1 [--belief-every=30] [--look-first]] [--corridor]
//        [--planner=stretches|tiles|heights|far]
//        [--heights=x0,z0,x1,z1] [--land=x0,y0,z0,x1,y1,z1]
//        [--out=file.json] [--snapshots] [--maps[=kinds]]
// --at is where the bot starts (its feet). It gets there as a head-to-head trip does, spread and walked to the
// start; --tp then teleports it exactly there (on Bedrock a teleport can land a block off). --back travels to
// the route's start instead of its end, as a trip back does. --tour walks the route's tour first, as
// mountain-seen does. It is given what a trip on the route is given (a cave route's pickaxe), and --give hands
// it more. --there-first travels to the other end first, so that the trip replayed is made from memory of the
// way, as a trip back is.
//
// On Java it makes its own server on a fresh copy of the seeded land (MC_TEST_JAVA, MC_TEST_SERVER_JAR, as for
// routing_head_to_head.js). On Bedrock it starts a throwaway server on the same land (bedrock_fixture.js), or
// uses the one BEDROCK_TEST_HOST names, reset first if BEDROCK_TEST_RESET is set; it runs on the bedrock
// branch's libraries.
// --out saves the trip as a head-to-head records it, with more than a head-to-head keeps: where the bot was every
// second, and every route the pathfinder planned. tests/live/route_map.js draws it. --snapshots also keeps the
// blocks really round the bot (17 x 17 across, 4 down to 5 up) whenever it is stuck, finds no route, or ends
// short, which the close-ups and the route page draw in 3D: what the bot was up against there. (A picture from
// the bot's eyes would be better, but Mindcraft-CE's camera, prismarine-viewer, draws no game version past
// 1.21.4.) --maps draws the pictures when the replay ends (all kinds, or the ones named), and saves the trip first
// if --out wasn't given. All three are off by default.
//
// The land is the same, but a replay isn't the trip: the bot knows only what it sees here, and nothing the trip
// dug or placed is there, so a stall that came from those may not come back. Run it a few times.
import Vec3 from 'vec3';
import { once } from 'node:events';
import { spawnSync } from 'node:child_process';
import rootSettings from '../../settings.js';
import { setSettings } from '../../src/agent/settings.js';
import { delay } from './vanilla_fixture.js';
import { fairPlaySettings } from '../helpers/live_view.js';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { ROUTES, seedOf, contenderSettings, standInAgent, setUpContender, tourAndPlace, walk } from './routing_meter.js';
import { corridorPlanOf, tileMapOf } from '../../src/agent/corridor/walker.js';
import { UNSEEN } from '../../src/agent/corridor/tiles.js';

const option = (name, fallback) => process.argv.find(a => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const flag = name => process.argv.includes(`--${name}`);
const route = ROUTES.find(r => r.name === option('route', null));
if (!route) throw new Error(`--route= one of ${ROUTES.map(r => r.name).join(', ')}`);
const [x, y, z] = (option('at', '') || '').split(',').map(Number);
if (![x, y, z].every(Number.isFinite)) throw new Error('--at=x,y,z where the bot starts');
const edition = option('edition', 'java');
const SEED = seedOf(route);
const seconds = Number(option('seconds', 120));
const NAME = 'H2HOurs';
// How many of each route's steps to log (--steps=); the first few say where it is headed, all of them say how.
const routeSteps = Number(option('steps', 6));

let server, settings;
if (edition === 'bedrock') {
    const { bedrockTestServer, bedrockTestSettings } = await import('./bedrock_fixture.js');
    server = await bedrockTestServer({ world: { levelType: 'DEFAULT', seed: SEED, viewDistance: 10 } });
    if (!server.hasConsole) throw new Error('A replay is set up from the server console: set BEDROCK_TEST_CONSOLE');
    if (!server.throwaway && process.env.BEDROCK_TEST_RESET) {
        await server.fresh();
        await delay(10000);
    }
    settings = bedrockTestSettings(server);
} else {
    const { seededLand, serverOnLand } = await import('../helpers/seeded_land.js');
    const { GAME_VERSION } = await import('../helpers/game_version.js');
    const port = Number(option('port', 56990));
    server = await serverOnLand(await seededLand({ seed: SEED }), port, { 'view-distance': 10, 'simulation-distance': 6 });
    settings = { host: '127.0.0.1', port, minecraft_version: GAME_VERSION, minecraft_edition: 'java', auth: 'offline' };
}
const cmd = server.command;
setSettings({ ...rootSettings, ...settings, ...contenderSettings('ours', { fairPlay: fairPlaySettings() }) });
const { initBot } = await import('../../src/utils/mcdata.js');
const { ActionManager } = await import('../../src/agent/action_manager.js');
const { initModes } = await import('../../src/agent/modes.js');
const { fairPlayAsAtStart } = await import('../helpers/fair_play_at_start.js');
const { MemoryBank } = await import('../../src/agent/memory_bank.js');
const skills = await import('../../src/agent/library/skills.js');

// Join, waiting out a Bedrock server that is still starting after a reset.
let bot = null;
for (let tries = 0; ; tries++) {
    bot = initBot(NAME);
    bot.on('error', error => console.error('Bot error:', error.message));
    try {
        await Promise.race([once(bot, 'spawn'), delay(30000).then(() => { throw new Error('no spawn within 30 s'); })]);
        break;
    } catch (error) {
        try { bot.quit(); } catch { /* gone already */ }
        if (tries >= 20) throw error;
        await delay(5000);
    }
}
await delay(2500);
const agent = standInAgent(NAME, bot, { ActionManager, MemoryBank });
const contest = await setUpContender({ contender: 'ours', agent, modules: { initModes, setUpFairPlay: fairPlayAsAtStart, skills }, bedrock: edition === 'bedrock' });
for (const line of [`gamemode survival ${NAME}`, `clear ${NAME}`, 'difficulty peaceful', 'time set noon', 'weather clear']) await cmd(line, 100);
const spread = edition === 'bedrock' ? `spreadplayers X Z 0 1 ${NAME}` : `spreadplayers X Z 0 1 false ${NAME}`;
await tourAndPlace({ bot, agent, name: NAME, route: { ...route, tour: flag('tour') ? route.tour : [], from: [x, y - 1, z] }, handle: contest.handle, cmd, spread });
// What a trip on the route is given (a cave route's pickaxe and dirt), as routing_head_to_head.js gives it, and
// --give on top: without the pickaxe a bot in a cave can't dig its way, and stalls where a trip wouldn't.
for (const [item, count] of route.give ?? []) await cmd(`give ${NAME} ${item} ${count}`, 300);
const give = option('give', null);
if (give) { const [item, count] = give.split(':'); await cmd(`give ${NAME} ${item} ${count ?? 32}`, 300); }
if (flag('tp')) { await cmd(`tp ${NAME} ${x} ${y} ${z}`, 300); await delay(3000); }
console.log('starting at', bot.entity.position.toString());

const t0 = Date.now();
const at = () => `${((Date.now() - t0) / 1000).toFixed(1)}s`;
const step = p => `${p.x},${p.y},${p.z}${p.toBreak?.length ? ` dig${p.toBreak.map(b => `(${b.x},${b.y},${b.z})`).join('')}` : ''}${p.toPlace?.length ? ` place${p.toPlace.length}` : ''}`;
// After the first steps, where the route ends and what the whole of it asks: how far it climbs, how many blocks
// it digs and places. A route planned through a mountain shows as one that digs a lot, wherever it starts.
const routeEnd = path => path.length ? ['|| END', step(path.at(-1)),
    'up', path.reduce((n, p, i) => n + Math.max(0, p.y - (path[i - 1]?.y ?? p.y)), 0),
    'digs', path.reduce((n, p) => n + (p.toBreak?.length ?? 0), 0),
    'places', path.reduce((n, p) => n + (p.toPlace?.length ?? 0), 0)] : [];
bot.on('path_update', r => console.log(at(), 'route', r.status, r.path.length, 'cost', r.cost?.toFixed?.(1), 'searched', r.visitedNodes, 'in', Math.round(r.time ?? 0), 'ms |', r.path.slice(0, routeSteps).map(step).join(' | '), ...routeEnd(r.path)));
// Each block the bot digs out or gives up digging, with where its feet are then: a fall begins at one of them.
for (const kind of ['diggingCompleted', 'diggingAborted']) {
    bot.on(kind, block => {
        const p = bot.entity.position;
        console.log(at(), kind === 'diggingCompleted' ? 'dug' : 'dig aborted', block?.name, String(block?.position), 'feet', p.x.toFixed(1), p.y.toFixed(1), p.z.toFixed(1));
    });
}
// Each drop of two or more on a whole route, with what fair legs take its landing for (the hole price's grounds).
bot.on('path_update', r => {
    if (r.status === 'partial') return;
    const drops = [];
    for (let i = 1; i < r.path.length && drops.length < 8; i++) {
        const from = r.path[i - 1], to = r.path[i], fall = Math.floor(from.y) - Math.floor(to.y);
        if (fall < 2) continue;
        const x = Math.floor(to.x), y = Math.floor(to.y), z = Math.floor(to.z);
        drops.push(`${x},${y},${z} down ${fall} from ${Math.floor(from.x)},${Math.floor(from.y)},${Math.floor(from.z)} ${JSON.stringify(contest.handle?.legs?.landing?.(x, y, z) ?? null)}`);
    }
    if (drops.length) console.log(at(), 'drops', drops.join(' | '));
});
bot.on('path_reset', reason => console.log(at(), 'gave up the route:', reason));
// For --out: where the bot was every second, every route planned and the snapshots, from the start of the trip the
// replay is about (`tripStart`, set when it begins), timed as the trip's own record is.
const mapsWanted = flag('maps') || option('maps', null) !== null;
const outFile = option('out', null) ?? (mapsWanted ? `server_data/replay-${route.name}-${Date.now()}.json` : null);
let tripStart = null;
const fineTrack = [], plans = [];
const tripSeconds = () => Math.round((Date.now() - tripStart) / 100) / 10;
if (outFile) bot.on('path_update', r => {
    if (tripStart === null || !r.path.length || plans.length >= 400) return;
    plans.push({ t: tripSeconds(), status: r.status, path: r.path.slice(0, 300).map(p => [p.x, p.y, p.z]) });
});
// --snapshots: the blocks round the bot, as they really are, when it is stuck or finds no route (one every ten
// seconds at most, 40 in all) and when the trip ends short. Read straight from the world: this is the test's
// record of what was there, not anything the bot decides by.
const snapshots = [];
let lastSnapshot = 0;
const snapshot = why => {
    if (!flag('snapshots') || !outFile || tripStart === null || snapshots.length >= 40 || Date.now() - lastSnapshot < 10000) return;
    lastSnapshot = Date.now();
    const p = bot.entity.position, feet = p.floored(), palette = [], index = new Map(), cells = [];
    for (let dy = -4; dy <= 5; dy++) for (let dz = -8; dz <= 8; dz++) for (let dx = -8; dx <= 8; dx++) {
        const name = bot.blockAt(feet.offset(dx, dy, dz))?.name;
        if (!name || /^(air|cave_air|void_air)$/.test(name)) continue;
        if (!index.has(name)) index.set(name, palette.push(name) - 1);
        cells.push([dx, dy, dz, index.get(name)]);
    }
    snapshots.push({ t: tripSeconds(), at: [p.x, p.y, p.z].map(v => Math.round(v * 10) / 10), feet: [feet.x, feet.y, feet.z],
        yaw: Math.round(bot.entity.yaw * 100) / 100, why, palette, cells });
    console.log(at(), 'snapshot', why, cells.length, 'blocks');
};
bot.on('path_reset', reason => { if (reason === 'stuck') snapshot('stuck'); });
bot.on('path_update', r => { if (r.status === 'noPath') snapshot('no route'); });
// When no route is found at all, what the bot has to work with and what boxes it in, once for each spot: the
// pickaxe it digs with (and its wear), the blocks it builds with, and the cells round its feet and head.
let noPathAt = null;
bot.on('path_update', r => {
    if (r.status !== 'noPath') return;
    const feet = bot.entity.position.floored(), key = feet.toString();
    if (key === noPathAt) return;
    noPathAt = key;
    const held = bot.inventory.items().map(i => `${i.name}x${i.count}${i.durabilityUsed ? `(worn ${i.durabilityUsed})` : ''}`).join(' ');
    const box = [];
    for (let dy = -1; dy <= 2; dy++) for (const [dx, dz] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]])
        box.push(`${dx},${dy},${dz}=${bot.blockAt(feet.offset(dx, dy, dz))?.name}`);
    console.log(at(), 'NO ROUTE at', key, '| has', held || 'nothing', '|', box.join(' '));
    // What the legs believe round the spot, a slice per height, north at the top: '.' seen open, '#' seen solid,
    // ',' never seen and taken for ground, 'H' never seen over open air and not taken for ground, and a letter for
    // the rule that guessed a cell: D deepRock, C caveRock, W walledIn, N shadowNoted, S shadow, c cover, b beyond,
    // o wasOpen.
    const legs = contest.handle?.legs;
    if (!legs?.cellNote) return;
    const LETTER = { deepRock: 'D', caveRock: 'C', walledIn: 'W', shadowNoted: 'N', shadow: 'S', cover: 'c', beyond: 'b', wasOpen: 'o', underWater: '~', iceSheet: 'i' };
    // Every cell the planner can reach from here, and for the ones farthest west the notes of the cells round
    // them: where the reachable ground ends, and what ends it.
    try {
        const movements = bot.pathfinder.movements, reached = new Map(), queue = [{ x: feet.x, y: feet.y, z: feet.z, remainingBlocks: 0 }];
        reached.set(`${feet.x},${feet.y},${feet.z}`, queue[0]);
        while (queue.length && reached.size < 400) {
            const node = queue.shift();
            for (const move of movements.getNeighbors(node)) {
                const k = `${Math.floor(move.x)},${Math.floor(move.y)},${Math.floor(move.z)}`;
                if (reached.has(k) || move.toBreak.length || move.toPlace.length) continue;
                reached.set(k, { x: Math.floor(move.x), y: Math.floor(move.y), z: Math.floor(move.z), remainingBlocks: 0 });
                queue.push(reached.get(k));
            }
        }
        const cells = [...reached.values()].sort((a, b) => a.x - b.x || a.z - b.z || a.y - b.y);
        console.log(at(), 'REACHED', cells.length, cells.map(c => `${c.x},${c.y},${c.z}`).join(' '));
        for (const c of cells.slice(0, 4)) {
            const round = [];
            for (let dy = -2; dy <= 3; dy++) for (const [dx, dz] of [[0, 0], [-1, 0], [0, 1], [0, -1], [-1, 1], [-1, -1]])
                round.push(`${dx},${dy},${dz}=${legs.cellNote(c.x + dx, c.y + dy, c.z + dz)}`);
            console.log(at(), 'EDGE', `${c.x},${c.y},${c.z}`, round.join(' | '));
        }
    } catch (error) { console.log(at(), 'REACHED failed', error.message); }
    console.log(at(), 'BELIEVED round', key, 'underground', legs.underground?.() ?? 'no');
    for (let dy = 3; dy >= -3; dy--) {
        const rows = [];
        for (let dz = -4; dz <= 4; dz++) {
            let row = '';
            for (let dx = -4; dx <= 4; dx++) {
                const note = legs.cellNote(feet.x + dx, feet.y + dy, feet.z + dz), [name, rule, hang] = note.split(' ');
                row += hang ? 'H' : !rule ? (/air/.test(name) ? '.' : '#') : rule === 'open' ? ',' : rule === 'seen' ? (/air/.test(name) ? '.' : '#') : (LETTER[rule] ?? '?');
            }
            rows.push(row);
        }
        console.log(`  y ${feet.y + dy}: ${rows.join(' | ')}`);
    }
});
// At a stuck reset, the cells round the step under way: what the route believed (`?` never seen, `~` a guess),
// what is really there, and what perception answers (`@` from memory). A bot pushing against something it
// believes isn't there shows up here.
let firstSteps = null;
bot.on('path_update', r => { firstSteps = r.path.slice(0, 2).map(n => n.hash); });
bot.on('path_reset', reason => {
    if (reason !== 'stuck' || !firstSteps?.length) return;
    const cell = (x, y, z) => {
        const believed = contest.handle?.legs?.believed?.(x, y, z), real = bot.blockAt(new Vec3(x, y, z));
        const seen = contest.handle?.perception?.believedAt?.(x, y, z, 24);
        const mark = believed ? `${believed.name}${believed.unseen ? '?' : ''}${believed.inferred ? '~' : ''}` : 'none';
        return `${x},${y},${z}=${mark}/${real?.name}[${seen ? `${seen.name}${seen.rememberedAt !== undefined ? `@${seen.rememberedAt}` : ''}` : '-'}]`;
    };
    const feet = bot.entity.position.floored();
    const cells = [[feet.x, feet.y + 2, feet.z]];
    for (const hash of firstSteps) { const [x, y, z] = hash.split(',').map(Number); for (const dy of [-1, 0, 1, 2]) cells.push([x, y + dy, z]); }
    console.log(at(), 'stuck at', bot.entity.position.toString(), 'yaw', bot.entity.yaw.toFixed(2), 'pitch', bot.entity.pitch.toFixed(2),
        'next', firstSteps.join(' '), '|', cells.map(c => cell(...c)).join(' '));
});
// Each dig, with where the bot stood: a dig that opens the floor under the bot shows up here, and what the route
// believed was under the dug block (`?` never seen, `~` a guess) against what was really there.
const dig = bot.dig.bind(bot);
bot.dig = async (block, ...rest) => {
    const p = bot.entity.position, b = block?.position;
    const under = b && contest.handle?.legs?.believed?.(b.x, b.y - 1, b.z);
    const mark = under ? `${under.name}${under.unseen ? '?' : ''}${under.inferred ? '~' : ''}` : 'none';
    console.log(at(), 'dig', block?.name, 'at', `${b?.x},${b?.y},${b?.z}`, 'from', `${p.x.toFixed(2)},${p.y.toFixed(2)},${p.z.toFixed(2)}`,
        'under it', `${mark}/${b ? bot.blockAt(b.offset(0, -1, 0))?.name : '-'}`);
    return dig(block, ...rest);
};
const place = bot.placeBlock.bind(bot);
bot.placeBlock = async (reference, face, ...rest) => {
    const p = bot.entity.position;
    const what = `against ${reference?.name} at ${reference?.position} face ${face} from ${p.x.toFixed(2)},${p.y.toFixed(2)},${p.z.toFixed(2)} ground ${bot.entity.onGround} asked ${at()}`;
    try { const done = await place(reference, face, ...rest); console.log(at(), 'placed', what); return done; }
    catch (error) { console.log(at(), 'PLACE FAILED', what, '-', error.message); throw error; }
};
// On Java the click is the block_place packet: where the bot's feet were, and how fast it rose, when it went out.
// A pillar's block is refused if the server still sees the body in the cell then.
if (edition !== 'bedrock') {
    const write = bot._client.write.bind(bot._client);
    bot._client.write = (name, params, ...rest) => {
        if (name === 'block_place') {
            const e = bot.entity, p = e.position;
            console.log(at(), 'click', `${params.location?.x},${params.location?.y},${params.location?.z}`, 'face', params.direction,
                'feet', `${p.x.toFixed(2)},${p.y.toFixed(3)},${p.z.toFixed(2)}`, 'vy', (e.velocity?.y ?? 0).toFixed(3), 'ground', e.onGround);
        }
        return write(name, params, ...rest);
    };
    bot._client.on('position', packet => console.log(at(), 'server moved the bot to', JSON.stringify(packet).slice(0, 160)));
}
// On Bedrock the server checks each move and sends a correction when it disagrees about where the bot is.
if (edition === 'bedrock') {
    bot._client.on('correct_player_move_prediction', packet => console.log(at(), 'server corrected the bot to',
        packet.position.x.toFixed(2), (packet.position.y - 1.62).toFixed(2), packet.position.z.toFixed(2), 'ground', packet.on_ground, '| bot thought', bot.entity.position.toString()));
}
// What fair legs believe of a box (--beliefs=), drawn a slice per z, top row highest, at the start and every
// --belief-every= seconds: '#' seen solid, 'E' ground guessed under what was seen, '.' seen open, ',' never
// seen (open ground to the planner), '~' water. A route that runs into a mountain is planned over what the bot
// believes is there, and this shows whether the mountain is in that belief at all. --look-first has the bot
// look round once before setting out, and draws the box again, to show what one look adds.
// The land of a box as it is (--heights=x0,z0,x1,z1), drawn once before the walk: a row per z, a column per
// x, each the last two digits of the height of the highest block to stand on, then the same again counting
// leaves and logs, which is the top of a wood. '??' is a column not loaded. It reads the world, to show a place
// a walk has trouble with; nothing the bot decides by comes from it.
const heightBox = option('heights', null)?.split(',').map(Number);
if (heightBox) {
    const [x0, z0, x1, z1] = heightBox, top = Math.floor(bot.entity.position.y) + 40;
    const wood = /leaves|log|vine/;
    const draw = (label, counts) => {
        console.log(at(), 'HEIGHTS', label, `x ${x0}..${x1}, a row per z from ${z0}`);
        for (let z = z0; z <= z1; z++) {
            let row = '';
            for (let x = x0; x <= x1; x++) {
                let found = null;
                for (let y = top; y > top - 110 && found === null; y--) {
                    const block = bot.blockAt(new Vec3(x, y, z), false);
                    if (!block) break;
                    if (block.boundingBox === 'block' && counts(block.name)) found = y + 1;
                }
                row += (found === null ? '??' : String(found % 100).padStart(2, '0')) + ' ';
            }
            console.log(`${String(z).padStart(5)} ${row}`);
        }
    };
    draw('ground', name => !wood.test(name));
    draw('with the trees', () => true);
}
// The blocks of a box as they are (--land=x0,y0,z0,x1,y1,z1), drawn once before the walk: a level per y from
// the top down, a row per z, a column per x. '#' solid, '.' open, '~' water, 'i' ice, 's' sand or gravel (it
// falls), 'L' lava, '?' not loaded. It reads the world, as --heights does: for seeing what a dug way ran into.
const landBox = option('land', null)?.split(',').map(Number);
if (landBox) {
    const [x0, y0, z0, x1, y1, z1] = landBox;
    const mark = block => !block ? '?' : /water|kelp|seagrass/.test(block.name) ? '~' : /lava/.test(block.name) ? 'L'
        : /ice/.test(block.name) ? 'i' : /^(red_)?sand$|gravel/.test(block.name) ? 's' : block.boundingBox === 'block' ? '#' : '.';
    for (let y = y1; y >= y0; y--) {
        console.log(at(), 'LAND', `y ${y}, x ${x0}..${x1}, a row per z from ${z0}`);
        for (let z = z0; z <= z1; z++) {
            let row = '';
            for (let x = x0; x <= x1; x++) row += mark(bot.blockAt(new Vec3(x, y, z), false));
            console.log(`${String(z).padStart(5)} ${row}`);
        }
    }
}
const beliefBox = option('beliefs', null)?.split(',').map(Number);
const dumpBeliefs = label => {
    if (!beliefBox) return;
    const [x0, y0, z0, x1, y1, z1] = beliefBox, legs = contest.handle?.legs;
    if (!legs?.believed) return;
    console.log(at(), 'BELIEFS', label, `x ${x0}..${x1}`);
    for (let z = z0; z <= z1; z++) {
        const rows = [];
        for (let y = y1; y >= y0; y--) {
            let row = '';
            for (let x = x0; x <= x1; x++) {
                const b = legs.believed(x, y, z);
                row += /water/.test(b.name) ? '~' : b.boundingBox === 'block' ? (b.inferred ? 'E' : '#') : (b.unseen ? ',' : '.');
            }
            rows.push(`${String(y).padStart(4)} ${row}`);
        }
        console.log(`  z ${z}\n` + rows.join('\n'));
    }
};
if (beliefBox) {
    dumpBeliefs('start');
    if (flag('look-first')) {
        const { lookAround } = await import('../../src/agent/perception/look_around.js');
        await lookAround(bot, {}).catch(error => console.log('look failed', error?.message));
        dumpBeliefs('after a look round');
    }
    setInterval(() => dumpBeliefs('now'), Number(option('belief-every', 30)) * 1000).unref?.();
}
// The corridor plan of each leg of a long walk (--corridor): where the bot is, the line of tiles the plan takes
// with what each crossing costs ('!' where one is marked as failed), and the tile map round the bot, a row per
// tile of z: the height of each tile's ground as the map has it ('n' seen near by, bare seen from far off, '~'
// water, '.' not seen), '@' the bot's tile and '*' the tiles of the line. A walk that turns the wrong way at a
// mountain is planned over this picture, and it shows what the picture held when it turned.
let planSaid = null;
const dumpCorridor = () => {
    const plan = corridorPlanOf(bot);
    if (!plan || plan === planSaid) return;
    planSaid = plan;
    const { field, from, kept } = plan, map = tileMapOf(bot), p = bot.entity.position;
    const line = field.corridor(from, 12), onLine = new Map(line.map((tile, i) => [`${tile.tx},${tile.tz}`, i]));
    const out = [`${at()} CORRIDOR at ${Math.round(p.x)},${Math.round(p.y)},${Math.round(p.z)} tile ${from.tx},${from.tz} cost to go ${Math.round(field.toGo(from))}`];
    out.push('  line: ' + line.map((tile, i) => `${tile.tx},${tile.tz}` + (i ? `(${Math.round(map.cost(line[i - 1], tile, kept))}${map.markOf(line[i - 1], tile) ? '!' : ''})` : '')).join(' > '));
    for (let tz = from.tz - 7; tz <= from.tz + 7; tz++) {
        let row = String(tz).padStart(5) + ' ';
        for (let tx = from.tx - 9; tx <= from.tx + 9; tx++) {
            const survey = map.surveyOf(tx, tz), on = onLine.get(`${tx},${tz}`);
            let cell = ' . ';
            if (survey?.far) cell = String(Math.round(survey.y)).padStart(3) + (survey.wet ? '~' : '');
            else if (survey) {
                const seen = [...survey.heights].filter(height => height !== UNSEEN).sort((a, b) => a - b);
                cell = seen.length ? `${String(seen[seen.length >> 1]).padStart(3)}n` : ' n ';
            }
            row += (on === undefined ? ' ' : on === 0 ? '@' : '*') + cell.padEnd(5);
        }
        out.push(row);
    }
    console.log(out.join('\n'));
};
if (flag('corridor')) setInterval(dumpCorridor, 250).unref?.();
let deadEndsSaid = '[]', replanWhySaid = '{}', watchSaid = '';
const watched = [];
const each = setInterval(() => {
    const ends = JSON.stringify(contest.handle?.legs?.deadEnds?.() ?? []);
    if (ends !== deadEndsSaid) { deadEndsSaid = ends; console.log(at(), 'dead ends now', ends); }
    // Why fair legs asked for new plans so far, whenever that has changed.
    const why = JSON.stringify(contest.handle?.legs?.replanWhy ?? {});
    if (why !== replanWhySaid) {
        replanWhySaid = why;
        console.log(at(), 'plans asked for', why);
        // The cells of the last few steps found gone are watched from then on: what the bot takes them for
        // from wherever it goes next.
        const to = contest.handle?.legs?.replanWhy?.last?.to;
        if (to && !watched.includes(to)) { watched.push(to); if (watched.length > 3) watched.shift(); }
    }
    const watch = watched.map(hash => {
        const [x, y, z] = hash.split(',').map(Number);
        return `${hash} feet ${contest.handle.legs.cellNote?.(x, y, z)} head ${contest.handle.legs.cellNote?.(x, y + 1, z)}`;
    }).join(' | ');
    if (watch !== watchSaid) { watchSaid = watch; console.log(at(), 'watched', watch); }
    const p = bot.entity.position, c = bot.controlState;
    if (outFile && tripStart !== null) fineTrack.push([Math.round((Date.now() - tripStart) / 1000), ...[p.x, p.y, p.z].map(v => Math.round(v * 10) / 10)]);
    console.log(at(), 'at', p.x.toFixed(2), p.y.toFixed(2), p.z.toFixed(2), 'ground', bot.entity.onGround, 'keys', Object.keys(c).filter(k => c[k]).join('+') || '-',
        'in', bot.blockAt(p.floored())?.name, 'on', bot.blockAt(p.offset(0, -0.5, 0).floored())?.name,
        'underground', contest.handle?.legs?.underground?.() ?? 'no',
        ...(edition === 'bedrock' ? [] : ['sky', bot.world?.getSkyLight?.(p.floored()), 'skyOver', bot.world?.getSkyLight?.(p.floored().offset(0, 3, 0))]));
}, 1000);
// The travel is asked for as a trip asks for it: again whenever it comes back short, until the bot is there or
// the time is up. What the trip's record would hold (stalls, falls, refused blocks) is printed at the end.
const target = flag('back') ? route.from : route.to;
// A trip back is made by a bot that has just come the other way: it remembers that way, and the world holds what
// it dug and placed. --there-first makes that trip first (up to --first-seconds, 900 by default), then the one
// this replay is about.
if (flag('there-first')) {
    const first = await walk({ bot, agent, travelOnce: contest.travelOnce, to: flag('back') ? route.to : route.from, deadlineMs: Number(option('first-seconds', 900)) * 1000 });
    console.log(at(), 'FIRST TRIP', first.arrived ? `arrived in ${first.seconds} s` : `${first.left} blocks short`, '; now the trip itself');
}
tripStart = Date.now();
const trip = await walk({ bot, agent, travelOnce: contest.travelOnce, to: target, deadlineMs: seconds * 1000 });
if (!trip.arrived) { lastSnapshot = 0; snapshot('ended short'); }
clearInterval(each);
const { track, ...record } = trip;
console.log(at(), trip.arrived ? 'ARRIVED' : `DID NOT ARRIVE, ${trip.left} blocks short`, JSON.stringify(record, null, 1));
// The trip as a head-to-head file holds it, with the finer track, the plans and the snapshots, for route_map.js.
if (outFile) {
    const file = path.resolve(outFile);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify({ edition, contender: 'ours', replay: true, seed: SEED, at: [x, y, z],
        trips: [{ contender: 'ours', route: route.name, run: 1, leg: flag('back') ? 'back' : 'there', ...trip, fineTrack, plans, snapshots }] }, null, 1));
    console.log(at(), 'saved the trip to', file);
    if (mapsWanted) {
        const kinds = option('maps', null);
        spawnSync(process.execPath, ['tests/live/route_map.js', file, ...(kinds ? [`--kinds=${kinds}`] : [])], { stdio: 'inherit' });
    }
}
contest.stop();
try { bot.quit(); } catch { /* gone already */ }
await delay(1000);
await server.stop();
process.exit(0);
