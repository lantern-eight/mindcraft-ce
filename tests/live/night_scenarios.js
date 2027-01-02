// SPDX-License-Identifier: CC0-1.0
// Live scenarios for a bot that has to get through a night without a bed, or out of the place it spent one in (no model
// calls, free to run). Nights in a bed are bed_scenarios.js's.
//   node tests/live/night_scenarios.js [--edition=java|bedrock] [--port=55957] [--only=<regex>] [--repeat=6] [--story] [--without]
// On Java it needs Node 22, Java 25 and a server jar: set MC_TEST_JAVA and MC_TEST_SERVER_JAR. On Bedrock it needs
// Docker (stage.js). The bot runs as night_field.js has it.
//
//   sealed in: the bot stands in a pit lined with someone's stone bricks on an andesite floor, closes the hole over its
//     head with dirt, and is told to go to the surface. It has to take its own dirt down again, and nothing of the
//     bricks. Dirt it placed for a player it opens too, and with `break_out` off it leaves it.
//   held in by others: in the same pit under a lid it placed for another bot, and in a closed hut of planks nobody has
//     said whose, it gets out through a few blocks and says which. Outside the hut, sent inside, it breaks nothing.
//   shelter: at night, `!shelter` in flat grass with nothing in the bag, against a hillside where the floor is someone's,
//     and on such a floor with blocks. The bot has to be shut in soon, keep whole with zombies outside, and open it and be
//     out in the morning. Told to walk somewhere, it opens it and goes. Hurt and hungry with meat in the bag, it eats in
//     there and its health comes back.
//   stay: at night in a pocket with one side open, the bot closes that side before it stays.
//   coming out in the morning: with zombies at the rim of its pit, creepers about it or a witch on the lid, the bot ends up
//     shut in and alive.
//   shelter by day: from a zombie, for a minute, and not with nothing about.
//   by itself: at nightfall with nobody to decide, and back from a death at night with nothing, with mobs coming up as they
//     do in any world: it has to be alive in the morning.
import assert from 'node:assert/strict';
import Vec3 from 'vec3';
import { delay, waitFor } from './stage.js';
import { G, NAME, playNights } from './night_field.js';

const WITHOUT = process.argv.includes('--without'); // no nights module, to count what a night at the spawn costs a bot then

await playNights(async field => {
    const { bot, agent, night, stage, cmd, step, skills, ask } = field;
    const { act, command, ends, until, rawName, cellsWhere, spot, holds, carries } = field;
    const { flatLand, nightOn, nextField, daysPass, mobsSpawn, hurtAndHungry } = field;
    const { getCommand } = await import('../../src/agent/commands/index.js');
    const { SAFE_PLACE } = await import('../../src/agent/nights/points.js');
    const { PROTECTOR } = await import('../../src/agent/neighbor/points.js');

    // ---- Sealed in ----
    // The ground is raised two blocks, so the pit has a floor of its own over the world's bedrock. Its top row is grass,
    // the rest of its walls stone bricks. `step`: a second cell beside it, a block higher, as a pit dug by steps has.
    let next = 0;
    async function sealedPit({ step: wide }) {
        const x = 40 * (++next % 5), z = 0, y = G - 1; // where its feet are
        await flatLand({ x, z, height: 2 });
        await cmd(`fill ${x - 2} ${y - 1} ${z - 2} ${x + 3} ${y + 1} ${z + 2} stone_bricks`);
        await cmd(`setblock ${x} ${y - 1} ${z} andesite`);
        await cmd(`fill ${x} ${y} ${z} ${x} ${y + 2} ${z} air`);
        if (wide) await cmd(`fill ${x + 1} ${y + 1} ${z} ${x + 1} ${y + 2} ${z} air`);
        await cmd(`give ${NAME} dirt 6`);
        await cmd(`tp ${NAME} ${x + 0.5} ${y} ${z + 0.5} -90 0`);
        await waitFor(() => bot.entity.position.distanceTo(new Vec3(x + 0.5, y, z + 0.5)) < 0.6, 10000, () => `the bot is at ${bot.entity.position}`);
        await delay(1500);
        const lids = [...(wide ? [[x + 1, y + 2, z]] : []), [x, y + 2, z]];
        return { x, y, z, lids, bricks: () => cellsWhere(name => name === 'stone_bricks', [x - 2, y - 1, z - 2], [x + 3, y + 1, z + 2]).length };
    }
    const closeUp = async (lids, source) => {
        agent.taskAgent = { is_running: true, source };
        try {
            const made = await act('test:closeUp', async () => {
                // It looks up at the hole's rim first, all round, as a player about to close it does.
                for (let quarter = 0; quarter < 4; quarter++) await bot.look(quarter * Math.PI / 2, 1.1, true);
                for (const [x, y, z] of lids) await skills.placeBlock(bot, 'dirt', x, y, z, 'side');
            });
            await delay(600);
            for (const [x, y, z] of lids) assert.ok(/dirt|grass/.test(rawName(x, y, z)), `the hole at ${x}, ${y}, ${z} is closed: ${made.message}`);
        } finally { agent.taskAgent = null; }
    };

    for (const wide of [false, true]) {
        await step(`sealed in by its own dirt, ${wide ? 'in a pit with a step' : 'in a pit one cell wide'}, the bot goes to the surface`, async () => {
            const pit = await sealedPit({ step: wide });
            await closeUp(pit.lids, 'system');
            const bricks = pit.bricks(), started = Date.now();
            const walk = await act('test:surface', () => skills.goToSurface(bot));
            const seconds = Number(((Date.now() - started) / 1000).toFixed(1));
            assert.ok(bot.entity.position.y >= pit.y + 2.9, `it is out: at ${spot()}. It said: ${walk.message}`);
            assert.equal(pit.bricks(), bricks, 'the bricks stand');
            return { seconds, at: spot() };
        });
    }

    await step('sealed in by dirt it placed for a player, the bot opens it and says so', async () => {
        const pit = await sealedPit({ step: false });
        await closeUp(pit.lids, 'Steve');
        const walk = await act('test:surface', () => skills.goToSurface(bot));
        assert.ok(bot.entity.position.y >= pit.y + 2.9, `it is out: at ${spot()}. It said: ${walk.message}`);
        assert.match(walk.message, /I broke what someone else had placed/);
        return { at: spot() };
    });
    await step('sealed in by dirt it placed for a player with break_out off, the bot leaves it and says it is shut in', async () => {
        const pit = await sealedPit({ step: false });
        await closeUp(pit.lids, 'Steve');
        const rules = ask(bot, PROTECTOR), allowed = rules.breaksOut;
        rules.breaksOut = () => false; // as the setting has it
        let walk;
        try { walk = await act('test:surface', () => skills.goToSurface(bot)); } finally { rules.breaksOut = allowed; }
        const [x, y, z] = pit.lids[0];
        assert.ok(/dirt|grass/.test(rawName(x, y, z)), `the lid stands. It said: ${walk.message}`);
        assert.match(walk.message, /shut in at/);
        return { said: walk.message.trim().split('\n').slice(-3) };
    });

    const { default: convoManager } = await import('../../src/agent/conversation.js');
    await step('held in under a lid it placed for another bot, the bot opens it and says so', async () => {
        convoManager.updateAgents([{ name: 'Juno' }]);
        try {
            const pit = await sealedPit({ step: false });
            await closeUp(pit.lids, 'Juno');
            const bricks = pit.bricks();
            const walk = await act('test:surface', () => skills.goToSurface(bot));
            assert.ok(bot.entity.position.y >= pit.y + 2.9, `it is out: at ${spot()}. It said: ${walk.message}`);
            assert.match(walk.message, /I broke what someone else had placed/);
            assert.ok(bricks - pit.bricks() <= 3, `it broke ${bricks - pit.bricks()} bricks`);
            return { at: spot(), bricks: bricks - pit.bricks() };
        } finally { convoManager.updateAgents([]); }
    });

    /** A closed hut of planks on flat grass, three by three inside, with the bot in it or outside. */
    async function closedHut({ inside }) {
        const x = 40 * (++next % 5), z = 0;
        await flatLand({ x, z });
        await cmd(`fill ${x - 2} ${G} ${z - 2} ${x + 2} ${G + 3} ${z + 2} oak_planks`);
        await cmd(`fill ${x - 1} ${G} ${z - 1} ${x + 1} ${G + 2} ${z + 1} air`);
        await cmd(`fill ${x - 2} ${G - 1} ${z - 2} ${x + 2} ${G - 1} ${z + 2} stone_bricks`);
        await cmd(`tp ${NAME} ${x + 0.5} ${G} ${z + (inside ? 0.5 : 7.5)} 180 0`);
        await delay(1500);
        await act('test:look', async () => { for (const pitch of [-0.8, 0.6]) for (let quarter = 0; quarter < 4; quarter++) { await bot.look(quarter * Math.PI / 2, pitch, true); await delay(150); } });
        return { x, z, planks: () => cellsWhere(name => name === 'oak_planks', [x - 2, G, z - 2], [x + 2, G + 3, z + 2]).length };
    }
    await step('held in by a hut somebody closed, the bot gets out through two or three planks and says so', async () => {
        const hut = await closedHut({ inside: true }), planks = hut.planks();
        const walk = await act('test:out', () => skills.goToPosition(bot, hut.x + 8, G, hut.z, 1));
        assert.ok(Math.abs(bot.entity.position.x - hut.x) > 3, `it is out: at ${spot()}. It said: ${walk.message}`);
        assert.match(walk.message, /I broke what someone else had placed/);
        const broke = planks - hut.planks();
        assert.ok(broke >= 1 && broke <= 3, `it broke ${broke} planks`);
        return { at: spot(), broke };
    });
    await step('sent into a closed hut from outside, the bot breaks nothing of it', async () => {
        const hut = await closedHut({ inside: false }), planks = hut.planks();
        const walk = await act('test:in', () => skills.goToPosition(bot, hut.x, G, hut.z, 0));
        assert.equal(hut.planks(), planks, `the hut stands. It said: ${walk.message}`);
        return { at: spot() };
    });

    // ---- Shelter ----
    /** Nothing waits outside any more, and the bot does not have to sit out how long it counts on something it noticed. */
    async function theyAreGone() {
        await stage.clearEntities();
        night.outside.forget();
    }
    /** The bot is shut in, two zombies come up beside it and don't get at it, and in the morning it is out again. */
    async function throughTheNight(kind, making) {
        const started = Date.now();
        await until(() => holds() && night.shelter.now?.closed, 45000, () => 'it is not shut in');
        const seconds = Number(((Date.now() - started) / 1000).toFixed(1));
        assert.equal(night.shelter.now.kind, kind);
        const inside = spot();
        await stage.summon('zombie', inside[0] + 4, G, inside[2] + 1);
        await stage.summon('zombie', inside[0] - 4, G, inside[2] - 1);
        await delay(12000);
        assert.ok(holds(), `it is still shut in, at ${spot()}: ${bot.output}`);
        assert.ok(bot.health >= 20, `nothing got at it: health ${bot.health}`);
        await theyAreGone();
        await cmd('time set 590');
        await daysPass(true);
        const result = await ends(making);
        await daysPass(false);
        await until(() => bot.entity.position.y >= G - 0.1, 5000, () => 'it did not climb out');
        return { seconds, inside, out: spot(), said: String(result).trim().split('\n').slice(-3) };
    }
    await step('shelter in flat grass with nothing: a pit with a lid, whole until morning', async () => {
        await nightOn({ x: nextField() });
        return throughTheNight('pit', command('!shelter'));
    });
    await step('shelter in a hillside, where the floor is not to be dug', async () => {
        await nightOn({ x: nextField(), floor: 'stone_bricks', hill: true });
        return throughTheNight('hillside', command('!shelter'));
    });
    await step('shelter on a floor that is not to be dug: walls from the bag', async () => {
        await nightOn({ x: nextField(), floor: 'stone_bricks', items: ['dirt 12'] });
        return throughTheNight('walls', command('!shelter'));
    });
    await step('told to stay at night in a pocket with one side open: it closes that side first, and nothing gets in', async () => {
        const x = nextField();
        await nightOn({ x, floor: 'stone_bricks', items: ['dirt 10'] });
        // The hill comes up round it, with the pocket it stands in open to the west alone.
        await cmd(`fill ${x} ${G} -4 ${x + 7} ${G + 4} 4 dirt`);
        await cmd(`fill ${x} ${G} 0 ${x} ${G + 1} 0 air`);
        await cmd(`tp ${NAME} ${x + 0.5} ${G} 0.5 90 0`);
        await delay(1500);
        await until(() => night.view().open, 8000, () => 'an open side is not taken for open');
        const staying = getCommand('!stay', agent).perform(agent, -1, false);
        await until(holds, 15000, () => 'the side is not closed');
        await stage.summon('zombie', x - 3, G, 0);
        await delay(10000);
        assert.ok(holds() && bot.health >= 20, `nothing got at it: health ${bot.health}`);
        await stage.clearEntities();
        await agent.actions.stop();
        await staying;
        return { at: spot() };
    });
    await step('in the morning with creepers beside it: it looks out, shuts itself in again, and comes out once they are gone', async () => {
        const x = nextField();
        await nightOn({ x, floor: 'stone_bricks', items: ['dirt 12'] });
        const making = command('!shelter');
        await until(() => holds() && night.shelter.now?.closed, 45000, () => 'it is not shut in');
        assert.equal(night.shelter.now.kind, 'walls');
        const [bx, , bz] = spot();
        // One on each side, since which side it opens is its own choice. They make no sound: it has to look.
        for (const [dx, dz] of [[6, 0], [-6, 0], [0, 6], [0, -6]]) await stage.summonStill('creeper', bx + dx, G, bz + dz);
        let looks = 0;
        const dug = () => { looks++; };
        bot.on('diggingCompleted', dug);
        try {
            await cmd('time set 1000');
            await until(() => looks > 0, 30000, () => 'it never looked out');
            await delay(8000);
            assert.ok(holds(), `it is shut in again, at ${spot()}: ${bot.output}`);
            assert.equal(night.outside.near()?.name, 'creeper');
            await theyAreGone();
            const said = await ends(making, 90000);
            assert.match(String(said), /It is morning, and you are out again/);
            assert.equal(holds(), false);
            return { looks, said: String(said).trim().split('\n').slice(-2) };
        } finally { bot.off('diggingCompleted', dug); }
    });
    // ---- Coming out of a pit ----
    /** Shut in its pit in flat grass, at night. Where the lid is: the ground's top layer. `hurt`: it goes in like that. */
    async function inItsPit({ hurt = 0 } = {}) {
        const x = nextField();
        await nightOn({ x });
        if (hurt) {
            await stage.healing(false);
            await stage.hurt(NAME, hurt);
            await until(() => bot.health <= 20 - hurt, 5000, () => 'it is not hurt');
        }
        const making = command('!shelter');
        await until(() => holds() && night.shelter.now?.closed, 45000, () => 'it is not shut in');
        assert.equal(night.shelter.now.kind, 'pit');
        const { inside } = night.shelter.now;
        return { making, lid: { x: inside.x, y: inside.y + 2, z: inside.z } };
    }
    for (const hit of [false, true]) {
        await step(`in the morning, badly hurt, with zombies at the rim of its pit${hit ? ', and hit as it looks out' : ''}: the lid goes back on`, async () => {
            const { making, lid } = await inItsPit({ hurt: 14 });
            // One on either side, in the shade, so that the sun leaves them be. It is not to hear them: this is about what it sees.
            for (const side of [-1, 1]) {
                await cmd(`setblock ${lid.x + side} ${G + 2} ${lid.z} stone`);
                await stage.summonStill('zombie', lid.x + side + 0.5, G, lid.z + 0.5);
            }
            const { heard } = night.outside;
            night.outside.heard = () => {};
            let looks = 0, died = false, ran = 0;
            const dug = () => { looks++; if (hit && looks === 1) stage.hurt(NAME, 1).catch(() => {}); };
            const onDeath = () => { died = true; }, onReflex = ({ event }) => { if (event === 'decided') ran++; };
            bot.on('diggingCompleted', dug); bot.on('death', onDeath); bot.on('threat_reflex', onReflex);
            try {
                await cmd('time set 1000');
                await until(() => looks > 0, 45000, () => 'it never looked out');
                await delay(8000);
                assert.ok(!died && holds(), `it is shut in again, ${died ? 'dead' : 'alive'}, at ${spot()}, after ${ran} runs: ${bot.output}`);
                await theyAreGone();
                await until(() => !holds() && bot.entity.position.y >= G - 0.1, 60000, () => 'it did not come out');
                await ends(making, 5000);
                return { looks, ran, health: bot.health };
            } finally {
                night.outside.heard = heard;
                bot.off('diggingCompleted', dug); bot.off('death', onDeath); bot.off('threat_reflex', onReflex);
            }
        });
    }
    await step('in the morning with a witch on the lid: it hears her, and the lid stays shut until she is gone', async () => {
        const { making, lid } = await inItsPit();
        for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) await cmd(`setblock ${lid.x + dx} ${G} ${lid.z + dz} oak_fence`);
        await stage.summon('witch', lid.x + 0.5, G, lid.z + 0.5);
        const times = [], started = Date.now();
        const { heard } = night.outside;
        night.outside.heard = sound => { if (/witch/.test(sound.subject)) times.push([Math.round((Date.now() - started) / 1000), sound.text]); heard(sound); };
        try {
            await until(() => night.outside.near()?.name === 'witch', 60000, () => `it did not hear the witch: ${JSON.stringify(times)}`);
            await cmd('time set 1000');
            for (let i = 0; i < 26; i++) { // longer than it takes a witch to be heard again
                assert.ok(holds() && bot.health >= 20, `after ${i} s in the morning it is ${holds() ? 'shut in' : 'open'}, health ${bot.health}. It heard ${JSON.stringify(times)}`);
                await delay(1000);
            }
            await theyAreGone();
            const said = await ends(making, 90000);
            assert.match(String(said), /It is morning, and you are out again/);
            return { times, said: String(said).trim().split('\n').slice(-2) };
        } finally { night.outside.heard = heard; }
    });
    await step('shelter, hurt and hungry with meat in the bag: it eats in there, and comes out whole', async () => {
        await nightOn({ x: nextField(), items: ['beef 8'] });
        const beef = () => carries(/^beef$/), before = await hurtAndHungry(), making = command('!shelter');
        await until(() => holds() && night.shelter.now?.closed, 45000, () => 'it is not shut in');
        await until(() => bot.health > 18, 120000, () => `its health is ${bot.health}, its hunger ${bot.food}, and it has ${beef()} beef`);
        const after = { health: bot.health, food: bot.food, beef: beef() };
        assert.ok(after.beef > 0 && after.beef < 8, `it has ${after.beef} of its 8 pieces`);
        await cmd('time set 1000');
        const said = await ends(making, 90000);
        return { before, after, said: String(said).trim().split('\n').slice(-3) };
    });
    await step('shelter, and told to go somewhere: it opens it and goes', async () => {
        const x = nextField();
        await nightOn({ x });
        const making = command('!shelter');
        await until(() => holds() && night.shelter.now?.closed, 45000, () => 'it is not shut in');
        await delay(2000);
        const walk = await act('test:walk', () => skills.goToPosition(bot, x + 0.5, G, 8.5, 1), 2);
        await making;
        assert.ok(bot.entity.position.distanceTo(new Vec3(x + 0.5, G, 8.5)) < 3, `it is where it was sent: at ${spot()}. It said: ${walk.message}`);
        return { at: spot() };
    });

    await step('shelter by day: not with nothing about, and from a zombie for a minute', async () => {
        const x = nextField();
        await nightOn({ x, time: 'noon' });
        const about = JSON.stringify({ known: night.outside.near(), inView: night.facts().hostiles });
        assert.match(String(await command('!shelter')), /no hostile mob is near/, `it took something for a hostile mob: ${about}`);
        await stage.summonStill('zombie', x + 12, G, 0);
        const summoned = Date.now();
        await bot.lookAt(new Vec3(x + 12, G + 1, 0), true);
        await until(() => night.facts().hostiles.length, 15000, () => `it does not see the zombie: ${JSON.stringify(Object.values(bot.entities).map(({ name, position }) => `${name} ${position}`))}`);
        const started = Date.now();
        const said = await ends(command('!shelter'), 150000);
        assert.match(String(said), /shut yourself in.*You hid for 1 min/s);
        await until(() => bot.entity.position.y >= G - 0.1, 5000, () => 'it did not climb out');
        return { seenAfterMs: started - summoned, seconds: Math.round((Date.now() - started) / 1000), said: String(said).trim().split('\n').slice(-3) };
    });

    await step('with no model to decide, by day: it shuts itself in and stays, whatever lies outside, until it may come out', async () => {
        await nightOn({ x: nextField(), time: 'noon' });
        const place = ask(agent, SAFE_PLACE);
        assert.equal(place.needed(), true);
        assert.equal(place.safe(), false, 'out in the open');
        place.go();
        await until(() => holds(), 60000, () => `it did not shut itself in: ${bot.output}`);
        const inside = spot();
        for (let i = 0; i < 20; i++) {
            assert.equal(place.safe(), true, `it came out by itself after ${i} seconds, to ${spot()}`);
            await delay(1000);
        }
        place.over();
        await until(() => bot.entity.position.y >= G - 0.1 && !holds(), 40000, () => 'it did not come out again');
        return { inside, out: spot() };
    });

    await step('shelter by day with nothing about, badly hurt: it goes in, and comes out better', async () => {
        await nightOn({ x: nextField(), time: 'noon' });
        await stage.healing(false); // well fed, it would be past the worst before it has looked about
        await stage.hurt(NAME, 12);
        await until(() => bot.health <= 10, 5000, () => 'it is not hurt');
        const before = bot.health, making = command('!shelter');
        await until(() => holds(), 45000, () => 'it is not shut in');
        await stage.healing(true);
        const said = await ends(making, 260000);
        assert.match(String(said), /shut yourself in.*You hid for/s);
        const after = bot.health;
        assert.ok(after > before, `its health came back: from ${before} to ${after}`);
        return { before, after, said: String(said).trim().split('\n').slice(-2) };
    });

    // ---- By itself ----
    await step('by itself: at nightfall in the open, with nobody to decide, it shuts itself in', async () => {
        await nightOn({ x: nextField(), time: 12600 });
        await until(() => holds(), 75000, () => `it did nothing about the night, which it saw as ${JSON.stringify(night.view())}`);
        const inside = spot();
        await cmd('time set 1000');
        await until(() => bot.entity.position.y >= G - 0.1, 30000, () => 'it did not come out in the morning');
        return { inside, out: spot() };
    });
    await step('by itself: back from a death at night with nothing, it lives to the morning', async () => {
        await flatLand({ x: 0, z: 0 });
        await cmd(`setworldspawn 0 ${G} 0`);
        await cmd('time set 18000');
        await daysPass(true);
        await cmd('difficulty normal');
        let deaths = 0;
        const onDeath = () => { deaths++; };
        bot.on('death', onDeath);
        try {
            await cmd(`tp ${NAME} 20.5 ${G} 0.5`);
            await mobsSpawn(true);
            await delay(25000); // the mobs of the night come up
            const before = deaths;
            await cmd(`kill ${NAME}`);
            await until(() => deaths > before && bot.health > 0, 15000, () => 'it did not come back');
            const started = Date.now();
            if (WITHOUT) { await delay(150000); return { deaths: deaths - before - 1, seconds: 150 }; }
            // Shut in for good: a mob that dropped in with it can still be the end of that.
            let since = null;
            await until(() => { since = holds() ? since ?? Date.now() : null; return since !== null && Date.now() - since > 4000; }, 150000, () => 'it is not shut in');
            const seconds = Number(((since - started) / 1000).toFixed(1)), inside = spot(), dead = deaths - before - 1;
            await delay(30000);
            assert.equal(deaths - before - 1, dead, `it died in its shelter: ${bot.output}`);
            await mobsSpawn(false);
            await theyAreGone();
            await cmd('time set 23900');
            await until(() => bot.time.timeOfDay < 12000, 20000, () => 'morning never came');
            await until(() => bot.entity.position.y >= G - 0.1 && !holds(), 90000, () => 'it did not come out in the morning');
            // Where a world is thick with mobs a bare-handed bot can lose a life or two on its way to safety.
            assert.ok(dead <= 3, `it died ${dead} times more before it was safe`);
            return { deaths: dead, seconds, inside };
        } finally {
            bot.off('death', onDeath);
            await mobsSpawn(false);
            await daysPass(false);
            await cmd('difficulty easy');
            await cmd('time set noon');
            await stage.clearEntities();
        }
    });
}, { without: WITHOUT ? ['nights'] : [] });
