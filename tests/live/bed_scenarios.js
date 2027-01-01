// SPDX-License-Identifier: CC0-1.0
// Live scenarios for a bot with a bed: where one goes, which one it takes, the night in it, and who else has to lie in one;
// and for what a bot is told that died and came back to where it sleeps (no model calls, free to run).
//   node tests/live/bed_scenarios.js [--edition=java|bedrock] [--port=55957] [--only=<regex>] [--repeat=6] [--story]
// On Java it needs Node 22, Java 25 and a server jar: set MC_TEST_JAVA and MC_TEST_SERVER_JAR. On Bedrock it needs
// Docker (stage.js). The bot runs as night_field.js has it, and goes to bed when it is told to: what it does by itself is
// bedtime_scenarios.js's.
//
//   a bed set up where its head has no room every way, and where it has none at all: which way it lies, and what is said.
//     Leaf litter and shallow water make room for it.
//   going to bed: with no room right beside the bot for the bed it carries, in the evening, it goes to where there is some
//     and waits there. A bed walled off on the near side it walks round to, and from one the server refuses it says why.
//     Hurt and hungry with meat in the bag, it eats before it lies down.
//   a carried bed: put down, slept in, and back in the bag, also by a bot that stands in shallow water. One the bot had set
//     up to stay comes along as well, and one that somebody else set up doesn't.
//   its own bed out of sight, set up and never slept in: it reads of it as night comes, is told of it when it asks for a
//     shelter, and goes there. Farther off it is told where that is. And its chest and its bed are the "base" it walks to.
//   two beds: of its own and a nearer one of somebody else's the bot takes its own, and of two strangers' beds the one
//     with no villager living by it.
//   a second player who lies in the one bed about: it puts down its own.
//   a second player who is up: the night isn't skipped, so the bot gets up from a bed in the open, shuts itself in, and
//     says who was not in bed.
//   told after a death: the bot dies with things in its bag, by day of nothing in particular and at night of a zombie, and
//     in a world that keeps the bag. What it answers about its drops has to fit each.
import assert from 'node:assert/strict';
import Vec3 from 'vec3';
import { editionOf } from '../../src/agent/edition/index.js';
import { recorderOf } from '../../src/agent/memory/handle.js';
import { delay, waitFor } from './stage.js';
import { FRIEND, G, NAME, playNights } from './night_field.js';

await playNights(async field => {
    const { bot, agent, stage, cmd, trace, step, JAVA, BED, skills, ask } = field;
    const { act, command, ends, reads, setsUp, until, cellsWhere, bedsAlong, comesToKnow, spot, holds, carries } = field;
    const { flatLand, nightOn, nextField, leavesBehind, withFriend, daysPass, hurtAndHungry } = field;
    const { AFTER_DEATH } = await import('../../src/agent/agents/points.js');
    const { LOST_THINGS } = await import('../../src/agent/death_recovery/points.js');
    const { lookAround } = await import('../../src/agent/perception/look_around.js');

    // ---- Told after a death ----
    const SPAWN = { x: 0, z: 0 };
    /** The bot dies `away` from where it comes back ([x, z]), with a pickaxe and some dirt, and is asked about it. `then` is done while its things still lie there. */
    async function dieAndAsk({ time, away, zombie = false, keep = false, then = () => {} }) {
        await flatLand(SPAWN);
        await cmd(`setworldspawn ${SPAWN.x} ${G} ${SPAWN.z}`);
        await cmd(`gamerule ${JAVA ? 'respawn_radius' : 'spawnradius'} 0`); // not ten blocks on, where it sees what it lost and picks it up
        await cmd(`gamerule ${stage.edition === 'java' ? 'keep_inventory' : 'keepinventory'} ${keep}`);
        await cmd(`time set ${time}`);
        await stage.healing(false);
        try {
            await cmd(`give ${NAME} iron_pickaxe 1`);
            await cmd(`give ${NAME} dirt 20`);
            const at = [SPAWN.x + away[0] + 0.5, G, SPAWN.z + away[1] + 0.5];
            await cmd(`tp ${NAME} ${at.join(' ')} 90 0`);
            if (zombie) await stage.summonStill('zombie', at[0] + 5, G, at[2]);
            await waitFor(() => bot.inventory.items().length === 2, 10000, () => `the bot holds ${bot.inventory.items().map(item => item.name)}`);
            await delay(1000);
            const back = new Promise(resolve => { bot.once('death', () => bot.once('spawn', resolve)); });
            // For half a second after a hit, a Java player takes no lesser one.
            if (zombie) { await stage.hurt(NAME, 19); await delay(1000); await stage.hitBy(NAME, 'zombie'); } else await stage.hurt(NAME, 100);
            await Promise.race([back, delay(20000).then(() => { throw new Error('the bot did not die and come back'); })]);
            await delay(5000);
            const text = await ask(bot, AFTER_DEATH)({ notes: [], times: 1, cut: null });
            trace.note(`told ${text}`);
            assert.ok(text, 'it says something of the death');
            await then();
            return text;
        } finally {
            await cmd(`gamerule ${stage.edition === 'java' ? 'keep_inventory' : 'keepinventory'} false`);
            await stage.healing(true);
            await cmd('time set noon');
            await stage.clearEntities();
        }
    }
    await step('told after a death by day: what was lost and where, and that there is time to fetch it, which it does', async () => {
        const lost = () => /[^.]*you lost[^.]*\./.exec(reads())?.[0]; // what it reads of the things on its way
        let line;
        const text = await dieAndAsk({ time: 'noon', away: [20, 0], then: async () => {
            line = lost();
            assert.equal(ask(bot, LOST_THINGS)().going, true);
            const hasIt = () => bot.inventory.items().some(item => item.name === 'iron_pickaxe');
            await act('test:back', async () => {
                await skills.goToPosition(bot, 20, G, 0, 1);
                // They lie scattered, and one behind it is not in view: it looks round, as an idle bot does.
                for (let round = 0; round < 3 && !hasIt(); round++) { await lookAround(bot, { since: Date.now() }); await skills.pickupNearbyItems(bot); }
            });
            await waitFor(hasIt, 5000, () => `it picks its things up, and is at ${bot.entity.position}`);
            await waitFor(() => !lost(), 5000, () => `nothing more is said of them, and it reads ${lost()}`);
        } });
        assert.match(text, /What you lost: 1 iron_pickaxe, 20 dirt\. It was dropped at 20, -60, 0 \(overworld\)/);
        assert.match(text, /\nIt is \d+ blocks away, about \d+ s on foot, and lies there for 4 min \d+ s more, so there is time\./);
        assert.match(line, /The things you lost lie \d+ blocks [a-z-]+, at 20, -60, 0: about \d+ s on foot, and they lie there for 4 min/);
        return { text, line };
    });
    await step('told after a death at night by a zombie: what it takes, and what speaks against it', async () => {
        const text = await dieAndAsk({ time: 18000, away: [-24, 0], zombie: true });
        assert.match(text, /What you lost: 1 iron_pickaxe, \d+ dirt/);
        assert.match(text, /\nIt is \d+ blocks away, about \d+ s on foot, and lies there for 4 min \d+ s more\. It is night, you died there to a mob \(zombie\), and you carry nothing to fight with\./);
        return { text };
    });
    await step('told after a death in a world that keeps the bag: nothing was dropped', async () => {
        const text = await dieAndAsk({ time: 'noon', away: [0, 30], keep: true });
        assert.match(text, /^Nothing was dropped/);
        return { text };
    });

    // ---- Beds ----
    /** Changes a field with the bot elsewhere, so that it finds the place as it is and has watched nobody build it. */
    const layFirst = async (x, lay) => { await stage.keepLoaded(x - 16, -16, x + 16, 16); await lay(x); };
    for (const [what, lay, places, states, dy = 0] of [
        ['with a wall behind the spot: it lies along the wall', x => cmd(`fill ${x + 3} ${G} -2 ${x + 3} ${G + 1} 2 stone`), true],
        ['facing a drop: its head lies over it', x => cmd(`fill ${x + 3} ${G - 2} -1 ${x + 4} ${G - 1} 1 air`), true, { facing: 'east' }],
        ['with no room for its head: it stays in the bag, and the answer says what is in the way', async x => {
            for (const [dx, dz] of [[3, 0], [2, 1], [2, -1]]) await cmd(`setblock ${x + dx} ${G} ${dz} stone`);
            await cmd(`setblock ${x + 1} ${G} 0 oak_planks`);
        }, false],
        ['on leaf litter', x => cmd(`fill ${x + 1} ${G} -1 ${x + 3} ${G} 1 leaf_litter`), true],
        ['in shallow water', x => cmd(`fill ${x + 1} ${G - 1} -1 ${x + 3} ${G - 1} 1 water`), true, undefined, -1],
    ]) {
        if (states && !JAVA) continue; // Bedrock wants ground under both halves
        await step(`a bed set up ${what}`, async () => {
            const x = nextField();
            await layFirst(x, lay);
            await nightOn({ x, time: 1000, items: [`${BED} 1`] });
            const { success, message } = await act('action:placeHere', () => skills.placeBlock(bot, BED, x + 2, G + dy, 0, 'bottom', false, states));
            await delay(600);
            const beds = cellsWhere(name => /(^|_)bed$/.test(name ?? ''), [x - 1, G - 2, -3], [x + 5, G + 1, 3]);
            const halves = [...message.matchAll(/\((-?\d+), (-?\d+), (-?\d+)\)/g)].map(([, ...cell]) => cell.join());
            if (places) {
                assert.equal(beds.length, 2, `it stands: ${success} ${message}`);
                assert.ok(beds.every(cell => halves.includes(cell)), `the answer says where both halves are, ${beds.join(' and ')}: ${message}`);
            } else {
                assert.deepEqual(beds, []);
                assert.match(message, /no room for its head\. In the way: .*stone at .*planks at/);
            }
            return { beds, said: message.trim().split('\n').slice(-3) };
        });
    }
    await step('a carried bed: put down, slept in, and picked up again', async () => {
        const x = nextField();
        await nightOn({ x, time: 14000, items: [`${BED} 1`] });
        await daysPass(true);
        try {
            const said = await ends(command('!goToBed'));
            assert.match(String(said), /woken up/);
            const day = bot.time.timeOfDay;
            assert.ok(day < 12000 || day > 23000, `the night went by: ${day}`);
            assert.equal(carries(/bed$/), 1, `the bed is back in the bag: ${said}`);
            assert.deepEqual(bedsAlong(x - 5, x + 5), [], 'and none stands');
            return { said: String(said).trim().split('\n').slice(-3) };
        } finally { await daysPass(false); }
    });

    await step('a carried bed in shallow water: it is taken to where there are dry leaves, and slept in there', async () => {
        const x = nextField();
        await layFirst(x, async () => {
            await cmd(`fill ${x - 11} ${G - 1} -11 ${x + 11} ${G - 1} 11 water`);
            await cmd(`fill ${x + 5} ${G - 1} -1 ${x + 7} ${G - 1} 1 grass_block`);
            await cmd(`fill ${x + 5} ${G} -1 ${x + 7} ${G} 1 leaf_litter`);
        });
        await nightOn({ x, time: 14000, items: [`${BED} 1`] });
        await daysPass(true);
        let lay = null;
        const lies = () => { lay = bot.entity.position.clone(); };
        bot.once('sleep', lies);
        try {
            const said = await ends(command('!goToBed'));
            assert.match(String(said), /woken up/);
            assert.ok(lay && lay.y > G - 0.5 && Math.abs(lay.x - x - 6.5) < 2.5, `it lay at ${lay}: ${said}`);
            assert.equal(carries(/bed$/), 1, `the bed is back in the bag: ${said}`);
            return { lay: [lay.x, lay.y, lay.z], said: String(said).trim().split('\n').slice(-3) };
        } finally { bot.removeListener('sleep', lies); await daysPass(false); }
    });
    await step('a carried bed on ground with no room beside the bot, asked for in the evening: it goes where there is some first', async () => {
        const x = nextField();
        await nightOn({ x, time: 12100, items: [`${BED} 1`] });
        // Stones on every other cell, as on a broken slope: no two free cells in a row, and none level with each other.
        for (let dx = -3; dx <= 3; dx++) for (let dz = -3; dz <= 3; dz++) if ((dx + dz) % 2) await cmd(`setblock ${x + dx} ${G} ${dz} stone`);
        await delay(500);
        let lay = null;
        const lies = () => { lay = bot.entity.position.clone(); };
        bot.once('sleep', lies);
        const sleeping = command('!goToBed');
        try {
            // At its place while there is light left, and then it waits.
            await until(() => bot.entity.position.distanceTo(new Vec3(x + 0.5, G, 0.5)) > 2, 20000, () => 'it did not go to where the bed fits');
            const at = spot();
            await daysPass(true);
            const said = await ends(sleeping);
            assert.match(String(said), /woken up/);
            assert.ok(lay && Math.max(Math.abs(lay.x - x - 0.5), Math.abs(lay.z - 0.5)) > 3, `it lay at ${lay}: ${said}`);
            assert.equal(carries(/bed$/), 1, `the bed is back in the bag: ${said}`);
            return { waitedAt: at, said: String(said).trim().split('\n').slice(-5) };
        } finally { bot.removeListener('sleep', lies); await daysPass(false); }
    });
    await step('a bed with a zombie in the ground close by: it says in the server\'s words why it can\'t sleep', async () => {
        const x = nextField();
        await nightOn({ x, time: 14000 });
        await stage.bed(x + 2, G, 0);
        await bot.lookAt(new Vec3(x + 2.8, G, 0.8), true);
        await comesToKnow(x, x + 5);
        await cmd(`fill ${x + 5} ${G - 3} 0 ${x + 5} ${G - 2} 0 air`);
        await stage.summonStill('zombie', x + 5.5, G - 3, 0.5);
        await delay(1000);
        try {
            const said = String(await command('!goToBed'));
            assert.match(said, /You could not sleep: [^(]*monsters nearby/);
            return { said: said.trim().split('\n').slice(-2) };
        } finally {
            await stage.clearEntities();
            await cmd(`fill ${x} ${G} -3 ${x + 5} ${G} 3 air`);
        }
    });
    await step('a bed walled off on the near side: it walks round to where it sees it, and sleeps', async () => {
        const x = nextField();
        await nightOn({ x, time: 14000 });
        await stage.bed(x + 3, G, 0);
        await bot.lookAt(new Vec3(x + 3.8, G, 0.8), true);
        await comesToKnow(x, x + 5);
        await bot.look(Math.PI / 2, 0, true);
        await cmd(`fill ${x + 2} ${G} -2 ${x + 2} ${G + 1} 3 cobblestone`);
        await delay(1000);
        await daysPass(true);
        try {
            const said = await ends(command('!goToBed'));
            assert.match(String(said), /woken up/);
            assert.equal(cellsWhere(name => name === 'cobblestone', [x + 2, G, -2], [x + 2, G + 1, 3]).length, 12, 'the wall stands');
            return { said: String(said).trim().split('\n').slice(-3) };
        } finally { await daysPass(false); await cmd(`fill ${x} ${G} -3 ${x + 5} ${G + 1} 3 air`); }
    });

    for (const own of [true, false]) {
        await step(`a bed ${own ? 'it set up itself comes along' : 'somebody else set up stays'} after the night`, async () => {
            const x = nextField();
            await nightOn({ x, time: 14000, items: own ? [`${BED} 1`] : [] });
            const beds = () => bedsAlong(x - 5, x + 5);
            if (own) await setsUp(BED, x + 2); else await stage.bed(x + 2, G, 0);
            await delay(1000);
            assert.equal(beds().length, 2, `the bed is set up: ${bot.output}`);
            // The bot comes by, and looks away again: from here on it knows the bed from memory.
            await bot.lookAt(new Vec3(x + 2.8, G, 0.8), true);
            // A look-around takes a few seconds on a busy machine, and what it has not come to when the bot turns away is not known.
            await comesToKnow(x - 5, x + 5);
            await bot.look(Math.PI / 2, 0, true);
            await delay(500);
            // Which half, and in what state: a bed is slept in at its head.
            const known = z => { const at = recorderOf(agent)?.view.get(x + 2, G, z); return at ? `${at.name} ${JSON.stringify(at.state)}` : 'nothing'; };
            const knew = `${known(0)} and ${known(1)}, look-around ${recorderOf(agent)?.busy ? 'under way' : 'over'}, facing ${bot.entity.yaw.toFixed(1)}`;
            await daysPass(true);
            try {
                const said = await ends(command('!goToBed'));
                assert.match(String(said), /woken up/, `${String(said).trim()} It knew of ${knew}`);
                assert.deepEqual([beds().length, carries(/bed$/)], own ? [0, 1] : [2, 0], `where the bed is: ${said}`);
                return { said: String(said).trim().split('\n').slice(-3), knew };
            } finally {
                await daysPass(false);
                await cmd(`fill ${x} ${G} -3 ${x + 5} ${G} 3 air`); // or the bot comes back here from its next death
            }
        });
    }
    for (const own of [true, false]) {
        await step(own ? 'two beds: its own, though the other is nearer' : 'two beds: not the nearer one, which a villager lives by', async () => {
            const x = nextField();
            const near = x + 2, far = own ? x + 5 : x + 22;
            await nightOn({ x, time: 14000, items: own ? [`${BED} 1`] : [] });
            if (own) await setsUp(BED, far); else {
                await stage.bed(far, G, 0);
                // Penned in, so that it stays by the near bed on either edition, and out of it.
                await cmd(`fill ${x - 3} ${G} -1 ${x - 1} ${G} 1 oak_fence`);
                await cmd(`setblock ${x - 2} ${G} 0 air`);
                await stage.summonVillager(x - 1.5, G, 0.5, { job: 'unemployed' });
            }
            await stage.bed(near, G, 0);
            const beds = at => cellsWhere(name => /(^|_)bed$/.test(name ?? ''), [at - 1, G, -2], [at + 1, G, 2]).length;
            // It looks about where it stands, so that it has seen both beds, and who is there.
            for (const yaw of [-Math.PI / 2, Math.PI, Math.PI / 2, 0]) { await bot.look(yaw, -0.15, true); await (yaw === -Math.PI / 2 ? comesToKnow(x, far + 1) : delay(1000)); }
            assert.deepEqual([beds(near), beds(far)], [2, 2], `both beds are set up: ${bot.output}`);
            let lay = null;
            const lies = () => { lay = bot.entity.position.clone(); };
            bot.once('sleep', lies);
            await daysPass(true);
            try {
                const said = await ends(command('!goToBed'));
                assert.match(String(said), /woken up/);
                assert.ok(lay && Math.abs(lay.x - far) < 2, `it slept at ${lay}, and its bed is at ${far}: ${said}`);
                assert.deepEqual([beds(near), beds(far)], own ? [2, 0] : [2, 2], 'its own comes along, and somebody else\'s stays');
                return { lay: [lay.x, lay.z].map(n => Number(n.toFixed(1))), near, far };
            } finally {
                bot.removeListener('sleep', lies);
                await daysPass(false);
                await cmd(`fill ${x - 3} ${G} -3 ${far + 1} ${G} 3 air`); // or the bot comes back here from its next death
            }
        });
    }
    await step('its own bed out of sight, never slept in: named as night comes, in place of a shelter too, and it goes there', async () => {
        const { x, leaves } = await leavesBehind([BED], { away: 140, time: 11000 });
        try {
            const where = new RegExp(`bed \\d+ blocks west, at (${x + 2}|${x + 3}), ${G}, -\\d\\.`), far = reads();
            assert.match(far, new RegExp(`You have a ${where.source}`));
            const none = String(await command('!goToBed'));
            assert.match(none, /Could not find a bed to sleep in: you know of none within 32 blocks, and carry none\. You remember .*west.*your own/);
            await leaves(44);
            await cmd('time set 12000');
            const offered = String(await command('!shelter'));
            assert.match(offered, where);
            assert.ok(!holds(), 'and it is not shut in');
            await daysPass(true);
            const said = await ends(command('!goToBed'), 90000);
            assert.match(String(said), /woken up/);
            assert.deepEqual([bedsAlong(x, x + 5).length, carries(/bed$/)], [0, 1], `it slept in that bed, and took it along: ${said}`);
            return { far, none: none.trim().split('\n').at(-1), offered: offered.trim().split('\n').at(-1), said: String(said).trim().split('\n').slice(-3) };
        } finally { await daysPass(false); await cmd(`fill ${x} ${G} -5 ${x + 5} ${G} 5 air`); }
    });
    await step('its own chest and bed out of sight, by no name: "base" is where they stand', async () => {
        const { x } = await leavesBehind([BED, 'chest'], { away: 60, time: 1000 });
        try {
            const said = String(await ends(command('!goToPlace', 'base')));
            const from = bot.entity.position.distanceTo(new Vec3(x + 2.5, G, 0.5));
            assert.ok(from < 5, `it is ${from.toFixed(1)} blocks from its chest: ${said}`);
            return { said: said.trim().split('\n').slice(-2), from: Number(from.toFixed(1)) };
        } finally { await cmd(`fill ${x} ${G} -5 ${x + 5} ${G} 5 air`); }
    });
    await step('going to bed hurt and hungry with meat in the bag: it eats before it lies down', async () => {
        const x = nextField();
        await nightOn({ x, time: 14000, items: ['beef 3'] });
        await stage.bed(x + 2, G, 0);
        await bot.lookAt(new Vec3(x + 2.8, G, 0.8), true);
        await comesToKnow(x, x + 5);
        const beef = () => carries(/^beef$/), before = await hurtAndHungry();
        await daysPass(true);
        try {
            const said = await ends(command('!goToBed'));
            assert.match(String(said), /woken up/);
            assert.ok(bot.food > before.food && beef() > 0, `hunger ${before.food} to ${bot.food}, and ${beef()} beef left: ${said}`);
            return { before, after: { health: bot.health, food: bot.food, beef: beef() } };
        } finally { await daysPass(false); await cmd(`fill ${x} ${G} -3 ${x + 5} ${G} 3 air`); }
    });

    // The scenes with a second player come last (night_field.js).
    await step('the one bed near by with a player in it: it sleeps in the one it carries', async () => await withFriend(async friend => {
        const x = nextField();
        await nightOn({ x, time: 14000, items: [`${BED} 1`] });
        await stage.bed(x + 4, G, 0);
        await cmd(`tp ${FRIEND} ${x + 5.5} ${G} 0.5`);
        await bot.lookAt(new Vec3(x + 4.8, G, 0.8), true);
        await comesToKnow(x, x + 6);
        try {
            const stands = bedsAlong(x, x + 6), heads = stands.map(cell => friend.blockAt(new Vec3(...cell.split(',').map(Number)))).filter(block => block.getProperties().part === 'head' || block.getProperties().head_piece_bit);
            await friend.sleep(heads[0]);
            await delay(2000);
            await daysPass(true);
            const said = await ends(command('!goToBed'));
            assert.match(String(said), /woken up/);
            assert.doesNotMatch(String(said), /occupied|no longer available|Could not/);
            assert.deepEqual([bedsAlong(x - 10, x + 10), carries(/bed$/)], [stands, 1], 'theirs stands, and its own is back in the bag');
            return { said: String(said).trim().split('\n').slice(-3) };
        } finally { await daysPass(false); await cmd(`fill ${x} ${G} -3 ${x + 6} ${G} 3 air`); }
    }));
    await step('a night with somebody else up: it says who is not in bed', async () => await withFriend(async () => {
        const x = nextField(), heard = [];
        let over = null;
        try {
            over = editionOf(bot.registry).onSleepers(bot, count => heard.push(count));
            await nightOn({ x, time: 14000 });
            await cmd(`tp ${FRIEND} ${x - 12.5} ${G} 0.5`);
            await stage.bed(x + 2, G, 0);
            await bot.lookAt(new Vec3(x + 2.8, G, 0.8), true);
            await comesToKnow(x, x + 5);
            const night = command('!goToBed');
            await until(() => bot.isSleeping, 20000, () => 'it did not lie down');
            await until(() => !bot.isSleeping, 60000, () => 'it lies there still');
            await until(() => holds(), 45000, () => 'it is not shut in');
            await cmd('time set 1000');
            const said = await ends(night);
            assert.match(String(said), /The night was not skipped: that takes everybody in the world lying in a bed\. Not in bed: Tess\./);
            assert.ok(heard.some(({ asleep, of }) => asleep === 1 && of === 2), `the game's own count: ${JSON.stringify(heard)}`);
            return { heard, said: String(said).trim().split('\n').slice(-4) };
        } finally {
            over?.();
            await cmd(`fill ${x} ${G} -3 ${x + 5} ${G} 3 air`);
        }
    }));
});
