// SPDX-License-Identifier: CC0-1.0
// Leaves one bot alone in a survival world for hours, to see how far it gets (docs/run-reports.md, "A Long Play").
//   node tests/live/long_play.js --profile=<file.json> --minutes=240 [--edition=java|bedrock] [--usd=2]
//        [--seed=2026] [--name=<bot>] [--label=<text>] [--goal=<text>] [--nudge-after=60] [--save-every=30]
//        [--settings=<file.json>] [--rules=<file.json>] [--out=<folder>]
//   node tests/live/long_play.js --from=<a play's folder, or one of its saves/> --minutes=60 [the same options]
// A hosted model is PAID FOR, and hours of it add up: ask before running it. --usd= ends the play once that much is spent.
//
// It leaves a folder under server_data/plays/: the world and the bot's own folder every half hour and at the end, and a
// scorecard. Ctrl-C, or a file named `stop` in that folder, ends it early, with all of that written. The bot's
// traces go to training/ as always. Run it from the repository's folder. On Java it needs Node 22, Java 25 and a
// server jar: set MC_TEST_JAVA and MC_TEST_SERVER_JAR. On Bedrock it needs Docker.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import rootSettings from '../../settings.js';
import { asPage, span } from '../../src/agent/run_log/page.js';
import { playFolder, readPlay } from '../../src/agent/run_log/play.js';
import { scorecard } from '../../src/agent/run_log/scorecard.js';
import { Idle, PlayFolder, savedPlay, Spending } from '../helpers/long_play.js';
import { freePort, openPlayWorld } from '../helpers/play_world.js';
import { startAgent } from '../helpers/whole_agent.js';

const GOAL = 'Your long-term goal is a full set of diamond armor, worn: helmet, chestplate, leggings and boots. There is no rush, and nobody is here to ask, so decide everything yourself. Along the way, play freely: explore, find food, make a base with a bed, chests and a furnace, and follow whatever looks interesting. Stay alive. When one job is done, choose the next one yourself.';
const NUDGE = 'You have nothing under way. Nobody is here to ask, so choose what to do next yourself and carry on toward your goal.';
// The MindServer's own name for a message sent from its page.
const ASKER = 'ADMIN';
const MINUTE = 60_000;
// A bot out of the game for this long is not coming back: its process is given five restarts, which take less.
const GONE_MS = 10 * MINUTE;

const option = (name, fallback = null) => process.argv.find(arg => arg.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const number = (name, fallback, least = 0) => {
    const value = Number(option(name, fallback));
    if (!(value >= least)) throw new Error(`--${name}= takes a number, ${least} or more`);
    return value;
};
const json = file => JSON.parse(readFileSync(file, 'utf8'));
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

const from = option('from') ? savedPlay(option('from')) : null;
const edition = option('edition', from?.play.edition ?? 'java');
if (!['java', 'bedrock'].includes(edition)) throw new Error('--edition= takes java or bedrock');
if (from && from.play.edition !== edition) throw new Error(`That world is of the ${from.play.edition} edition`);
const profileFile = option('profile', from?.profile);
if (!profileFile) throw new Error('--profile= names the profile of the bot that plays');
const profile = { use_brain_agent: true, ...json(profileFile) };
// A saved world knows its players by name: one that goes on under another name begins with an empty bag.
profile.name = option('name', from?.play.name ?? profile.name ?? 'LongPlay');
if (!/^\w{3,16}$/.test(profile.name)) throw new Error('A bot\'s name is 3 to 16 letters, digits and underscores: give one with --name=');
const minutes = number('minutes', 60), saveEvery = number('save-every', 30), nudgeAfter = number('nudge-after', 60);
const usd = option('usd') === 'none' ? Infinity : number('usd', 2);
const seed = option('seed', from?.play.seed ?? '2026');
const goal = option('goal', from ? null : GOAL);
const label = option('label', profile.name);
const given = option('settings') ? json(option('settings')) : {};
const rules = option('rules') ? json(option('rules')) : [];

const id = `${new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)}-${edition}-${randomBytes(2).toString('hex')}`;
const folder = new PlayFolder(path.resolve(option('out', path.join('server_data', 'plays', id))), {
    name: profile.name, label, edition, seed, minutes, goal, from: option('from'), limitUsd: Number.isFinite(usd) ? usd : null });
const { play } = folder;

let started = Date.now();
const say = text => console.log(`${span((Date.now() - started) / MINUTE).padStart(8)}  ${text}`);
console.log(`${profile.name} plays ${edition} for ${minutes} min, ${Number.isFinite(usd) ? `for at most $${usd}` : 'with no limit on what it spends'}. In ${folder.dir}`);

let world = null, agent = null, stopping = null, spent = 0;
let why;
try {
    world = await openPlayWorld({ edition, seed, from: from?.world ?? null });
    // The test servers' own answer to these is to end at once. Here the first one ends the play, and a second one that.
    for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
        process.removeAllListeners(signal);
        process.once(signal, () => { stopping = `it was stopped (${signal})`; });
    }
    folder.lend(from?.bot);
    agent = await startAgent({ profile, dir: folder.dir, spawnMs: 180_000, settings: { init_message: '', load_memory: true, ...given,
        ...world.settings, mindserver_port: await freePort(),
        training: { ...rootSettings.training, maxRunMb: 2000, ...given.training, capture: true, rules: [...rules, ...(given.training?.rules ?? rootSettings.training?.rules ?? [])] } } });
    await delay(5000);
    started = Date.now();
    if (goal) agent.tell(ASKER, goal);

    const spending = new Spending(), idle = new Idle(nudgeAfter * 1000), away = new Idle(GONE_MS);
    let job = '', printed = agent.log.length, savedAt = started, writtenAt = started;
    for (;;) {
        await delay(1000);
        const now = Date.now(), system = agent.state?.agentSystem, inGame = agent.status()?.in_game !== false;
        spent = spending.count(system?.usage);
        if (stopping) why = stopping;
        else if (existsSync(path.join(folder.dir, 'stop'))) why = 'it was stopped (the file `stop`)';
        else if (!agent.running) why = 'the agent\'s process ended';
        else if (away.look(inGame, now)) why = 'the bot left the game and did not come back';
        else if (spent >= usd) why = `it had spent $${usd}`;
        else if (now - started < minutes * MINUTE) why = null;
        else why = 'the time was up';
        if (why) break;

        const objective = system?.directive?.objective ?? '';
        if (objective && objective !== job) say(`job: ${objective.slice(0, 200)}`);
        job = objective;
        // Whole lines only: the last one may be on its way still.
        const end = agent.log.lastIndexOf('\n') + 1;
        for (const line of agent.log.slice(printed, end).split('\n')) if (line.includes('[alarm] ')) say(line.slice(line.indexOf('[alarm] ')));
        printed = Math.max(printed, end);
        if (idle.look(Boolean(job) || !system || !inGame, now)) {
            agent.tell(ASKER, NUDGE);
            play.nudges.push(now);
            say('nothing under way for a while: told to go on');
        }
        if (saveEvery && now - savedAt >= saveEvery * MINUTE) {
            savedAt = now;
            await folder.save(Math.round((now - started) / MINUTE), world.save)
                .then(dir => say(`saved to ${path.relative(folder.dir, dir)}, $${spent.toFixed(2)} so far`), error => say(`the world was not saved: ${error.message}`));
        }
        // Now and then, so that a play that is killed outright still says which runs it had.
        if (now - writtenAt >= MINUTE) { writtenAt = now; folder.write(); }
    }
} catch (error) {
    why = `it broke: ${error.message}`;
    console.error(error);
    process.exitCode = 1;
}

say(`over: ${why}`);
await agent?.stop().catch(error => say(`the agent did not stop: ${error.message}`));
if (agent) writeFileSync(path.join(folder.dir, 'agent.log'), agent.log);
if (world) {
    writeFileSync(path.join(folder.dir, 'server.log'), await Promise.resolve(world.log()).catch(() => ''));
    await world.close(path.join(folder.dir, 'world')).catch(error => { say(`the world was not kept: ${error.message}`); process.exitCode = 1; });
}
folder.takeBack();
folder.end(why, spent);
if (play.runs.length) {
    const { runs, ...extra } = playFolder(folder.dir), card = scorecard(await readPlay(runs, extra));
    writeFileSync(path.join(folder.dir, 'scorecard.json'), `${JSON.stringify(card, null, 2)}\n`);
    writeFileSync(path.join(folder.dir, 'scorecard.md'), asPage([card]));
    console.log(`\n${asPage([card])}`);
}
console.log(`All of it is in ${folder.dir}`);
process.exit();
