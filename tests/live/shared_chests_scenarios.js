// SPDX-License-Identifier: CC0-1.0
// Live checks of chests that bots share (`share_chests`): the MindServer, two bots each in a process of its own, a person,
// and a real server. No model is asked: the script has each bot carry commands out, as its own idea or as somebody asked.
//   node tests/live/shared_chests_scenarios.js [--edition=java|bedrock] [--port=55986] [--mind-port=8097]
// On Java it needs Node 22, Java 25 and a server jar: set MC_TEST_JAVA and MC_TEST_SERVER_JAR. On Bedrock it needs
// Docker (stage.js).
//
//   1. Rhea puts a chest down and things in it. Bram takes from it and adds to it on its own idea, and reads whose it is.
//   2. A chest Rhea puts down for Sam, a person, stays shut to Bram, and so does one Sam says is theirs.
//   3. With nobody but the two bots in the game, a chest that one is told to put down is its own, and the other uses it.
//   4. What Rhea shared is still there to use when Rhea has left.
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { openStage, delay, waitFor, GROUND_Y } from './stage.js';
import { fairPlaySettings } from '../helpers/live_view.js';
import { joinWitness, startAgents } from '../helpers/whole_agent.js';
import { tempDir } from '../helpers/temp_dir.js';
import { createReport } from './bedrock_fixture.js';

const arg = name => process.argv.find(a => a.startsWith(`--${name}=`))?.split('=')[1];
const G = GROUND_Y, RHEA = 'Rhea', BRAM = 'Bram', SAM = 'Sam', PAGE = 'ADMIN';
const { step, summary } = createReport();
const spot = ({ x, y, z }) => `${x}, ${y}, ${z}`;

/** What a bot has written down about chests, from its own file. */
function book(name) {
    const folder = `bots/${name}/storage`;
    const files = existsSync(folder) ? readdirSync(folder).map(scope => path.join(folder, scope, 'chests.json')).filter(existsSync) : [];
    return files.flatMap(file => JSON.parse(readFileSync(file, 'utf8')).chests);
}

const stage = await openStage({ port: Number(arg('port') || 55986) });
const cmd = stage.cmd, dir = tempDir('shared-chests-live-');
let agents = [], sam = null;
try {
    await stage.keepLoaded(-16, -16, 16, 16);
    sam = await joinWitness(stage, SAM);
    await cmd(`tp ${SAM} 0.5 ${G} 8.5`);
    await cmd(`fill -12 ${G} -12 12 ${G + 7} 12 air`);
    await cmd(`fill -12 ${G - 1} -12 12 ${G - 1} 12 stone`);
    await cmd(`setworldspawn 0 ${G} 0`);
    stage.fillsFit();
    await stage.freezeDay();
    await stage.noSpawning();
    await stage.clearEntities();

    const transcript = path.join(dir, 'replies.json');
    writeFileSync(transcript, '[]');
    agents = await startAgents({ dir, spawnMs: 180000, profiles: [RHEA, BRAM].map(name => {
        rmSync(`bots/${name}`, { recursive: true, force: true }); // this script's own bots: nothing kept from its last run
        return { name, model: { api: 'replay', model: transcript }, embedding: false, cooldown: 0, use_function_calling: true,
            modes: { torch_placing: false, item_collecting: false, hunting: false, elbow_room: false, idle_staring: false } };
    }), settings: { ...stage.settings, ...fairPlaySettings(), mindserver_port: Number(arg('mind-port') || 8097), init_message: '', num_examples: 0, load_memory: false,
        world_memory: true, chest_sorting: true, store_and_fetch: true, share_chests: true } });
    await stage.letGo();
    const [rhea, bram] = agents;
    await waitFor(() => agents.every(agent => agent.state), 30000, () => rhea.log.slice(-3000));

    /** Has a bot carry a command out, asked by `from`, and gives its answer in words. */
    const does = async (agent, name, params = {}, from = agent.name) => {
        const { result, error } = await agent.ask('run-command', { name, params, from });
        if (error) throw new Error(`${agent.name}'s ${name}: ${error}`);
        return typeof result === 'string' ? result : JSON.stringify(result);
    };
    const stand = (name, x, z) => cmd(`tp ${name} ${x}.5 ${G} ${z}.5 180 20`);
    /** A bot puts a chest down about (x, z), and the other comes to stand before it. @returns {Promise<object>} the chest, as the bot wrote it down */
    async function putsChestDown(agent, x, z, from) {
        const known = book(agent.name).map(spot);
        await cmd(`give ${agent.name} chest 1`);
        await stand(agent.name, x, z);
        await delay(1500);
        const said = await does(agent, 'placeHere', { type: 'chest' }, from);
        const made = () => book(agent.name).find(chest => !known.includes(spot(chest)));
        await waitFor(made, 10000, () => `no new chest in the book: ${said}`);
        const chest = made();
        await stand(agent === rhea ? BRAM : RHEA, chest.x, chest.z + 3);
        await delay(2500); // to see it
        return chest;
    }
    const takes = (agent, { x, y, z }, item, num) => does(agent, 'takeFromChestAt', { x, y, z, item_name: item, num });
    const puts = (agent, { x, y, z }, item, num) => does(agent, 'putInChestAt', { x, y, z, item_name: item, num });
    const marks = ({ x, y, z }, owner) => does(rhea, 'markChest', { x, y, z, owner, sorting: 'same' }, SAM);

    let shared;
    await step('a bot uses the chest another put down, on its own idea, and reads whose it is', async () => {
        shared = await putsChestDown(rhea, 4, 0);
        assert.equal(shared.owner, 'me');
        await cmd(`give ${RHEA} iron_ingot 6`);
        await cmd(`give ${BRAM} dirt 5`);
        await delay(1000);
        assert.match(await puts(rhea, shared, 'iron_ingot', 6), /Put 6 iron_ingot/);
        await stand(RHEA, 9, 6);
        const listed = await does(bram, 'chests', { distance: 16 });
        assert.match(listed, new RegExp(`chest at ${spot(shared)}: Rhea's, shared with you`));
        assert.match(await takes(bram, shared, 'iron_ingot', 4), /^Took 4 iron_ingot from the chest at .*, which is Rhea's, shared with you\./);
        assert.match(await puts(bram, shared, 'dirt', 5), /Put 5 dirt/);
        await cmd(`tp ${SAM} ${shared.x}.5 ${G} ${shared.z + 2}.5`);
        await delay(1500);
        const inside = (await sam.readChest([shared.x, shared.y, shared.z])).filter(Boolean).map(({ name, count }) => `${name} ${count}`).sort();
        assert.deepEqual(inside, ['dirt 5', 'iron_ingot 2']);
        return { listed: listed.split('\n').find(line => line.includes(spot(shared))) };
    });

    await step('a chest put down for a person stays shut to the other bot, and so does one a person says is theirs', async () => {
        const sams = await putsChestDown(rhea, -4, 0, SAM);
        assert.equal(sams.owner, SAM);
        assert.match(await takes(bram, sams, 'iron_ingot', 1), /^Nobody has said whose the chest at/);
        await marks(shared, SAM);
        await stand(BRAM, shared.x, shared.z + 3);
        await delay(1500);
        assert.match(await takes(bram, shared, 'iron_ingot', 1), /^Nobody has said whose the chest at/);
        await marks(shared, RHEA);
        await delay(1000);
        assert.match(await takes(bram, shared, 'iron_ingot', 1), /^Took 1 iron_ingot/);
    });

    await step('with only bots in the game a chest is the one\'s that puts it down, whoever told it to', async () => {
        sam.quit();
        await delay(5000);
        const made = await putsChestDown(bram, 0, -6, PAGE);
        assert.equal(made.owner, 'me');
        await cmd(`give ${RHEA} dirt 3`);
        await delay(1000);
        assert.match(await puts(rhea, made, 'dirt', 3), /Put 3 dirt/);
    });

    await step('a chest stays shared when its maker has left', async () => {
        rhea.leave();
        await delay(5000);
        await stand(BRAM, shared.x, shared.z + 3);
        await delay(1500);
        assert.match(await takes(bram, shared, 'iron_ingot', 1), /^Took 1 iron_ingot .*Rhea's, shared with you/);
    });
} catch (error) {
    process.exitCode = 1;
    console.error(error);
} finally {
    console.log(JSON.stringify(summary()));
    await agents[0]?.stop();
    sam?.quit();
    await stage.stop();
    rmSync(dir, { recursive: true, force: true });
    process.exit(process.exitCode ?? 0);
}
