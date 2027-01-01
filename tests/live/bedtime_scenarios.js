// SPDX-License-Identifier: CC0-1.0
// Live scenarios for a bot that goes to bed by itself as the night falls (`sleep_by_itself`), which the other scripts about
// nights have off (no model calls, free to run).
//   node tests/live/bedtime_scenarios.js [--edition=java|bedrock] [--port=55957] [--only=<regex>] [--repeat=6] [--story]
// On Java it needs Node 22, Java 25 and a server jar: set MC_TEST_JAVA and MC_TEST_SERVER_JAR. On Bedrock it needs
// Docker (stage.js). The bot runs as night_field.js has it.
//
//   alone: with a bed in the bag, and with its own forty blocks off, it lies down as the night falls, and the night is over.
//   a zombie close by, which can't get at it: it doesn't lie down, and reads why.
//   at what a player asked for: it lies down once that is done.
//   at a job of its own, one call after another: the next one waits until it is up in the morning.
//   a player who goes to bed late: on a night it knows nothing of it goes first, gets up again when that was for nothing and
//     shuts itself in, and comes out to lie down when they do.
//   the nights after one like that: it lies down once they do.
//   a player who stays up where one sleeper is enough: the night is over, and it has found out.
import assert from 'node:assert/strict';
import Vec3 from 'vec3';
import { delay } from './stage.js';
import { FRIEND, G, playNights } from './night_field.js';

await playNights(async field => {
    const { bot, agent, night, config, stage, cmd, step, JAVA, BED } = field;
    const { act, until, bedsAlong, holds, carries, reads } = field;
    const { nightOn, nextField, leavesBehind, withFriend, daysPass } = field;

    /** Plays an evening with the days passing and the bot going to bed by itself. `lay`: the time of day it lay down at, once it has. `day`: the first one after the night. */
    async function evening(play) {
        const seen = { lay: null, day: null };
        const lies = () => { seen.lay = bot.time.timeOfDay; };
        bot.on('sleep', lies);
        config.sleep_by_itself = true;
        await daysPass(true);
        const liesDown = (ms = 45000) => until(() => seen.lay !== null, ms, () => `it did not lie down by ${bot.time.timeOfDay}, and reads "${reads()}". It is at ${agent.actions.currentActionLabel || 'nothing'}, and stands like this: ${JSON.stringify({ ...night.view(), known: night.company.known })}`);
        const sleepsThrough = async ms => {
            await liesDown(ms);
            await until(() => bot.time.timeOfDay < 12000 && (seen.day ??= bot.time.timeOfDay) !== null && !bot.isSleeping && agent.isIdle(), 40000, () => 'it is not up in the morning');
        };
        try { return await play({ seen, liesDown, sleepsThrough }); } finally {
            bot.removeListener('sleep', lies);
            config.sleep_by_itself = false;
            await daysPass(false);
        }
    }
    const nightHasFallen = () => until(() => bot.time.timeOfDay > 12900, 60000, () => 'the night does not come');
    const inTime = seen => assert.ok(seen.lay < 13200, `it lay down at ${seen.lay}`);

    await step('with a bed in the bag: it lies down as the night falls', async () => {
        const x = nextField();
        await nightOn({ x, time: 12250, items: [`${BED} 1`] });
        return await evening(async ({ seen, sleepsThrough }) => {
            const before = reads();
            assert.match(before, /You carry a bed\. You lie down in it by yourself as the night falls\./);
            await sleepsThrough();
            inTime(seen);
            assert.deepEqual([bedsAlong(x - 5, x + 5), carries(/bed$/)], [[], 1], 'the bed is back in the bag');
            return { before, ...seen };
        });
    });
    await step('with its own bed forty blocks off: it sets out in time to be there', async () => {
        const { x } = await leavesBehind([BED], { away: 42, time: 11700 });
        try {
            return await evening(async ({ seen, sleepsThrough }) => {
                await sleepsThrough(75000);
                inTime(seen);
                assert.deepEqual([bedsAlong(x, x + 5).length, carries(/bed$/)], [0, 1], 'it slept in that bed, and took it along');
                return seen;
            });
        } finally { await cmd(`fill ${x} ${G} -5 ${x + 5} ${G} 5 air`); }
    });
    await step('with a zombie behind glass close by: not in bed, and it reads why', async () => {
        const x = nextField();
        await nightOn({ x, time: 12300, items: [`${BED} 1`] });
        await cmd(`fill ${x + 5} ${G} -1 ${x + 7} ${G + 2} 1 glass`);
        await cmd(`fill ${x + 6} ${G} 0 ${x + 6} ${G + 1} 0 air`);
        await stage.summonStill('zombie', x + 6.5, G, 0.5);
        try {
            return await evening(async ({ seen }) => {
                let why = '';
                await until(() => { why ||= reads().match(/You could not [^.]*\./)?.[0] ?? ''; return why; }, 60000, () => `it reads "${reads()}"`);
                assert.match(why, /You could not (go to sleep with a zombie \d+ blocks away|sleep: .*monsters nearby)/);
                assert.equal(seen.lay, null, 'it did not lie down');
                return { why };
            });
        } finally { await stage.clearEntities(); await cmd(`fill ${x + 5} ${G} -1 ${x + 7} ${G + 2} 1 air`); }
    });
    await step('in the middle of what a player asked for: once that is done', async () => {
        const x = nextField();
        await nightOn({ x, time: 12300, items: [`${BED} 1`] });
        agent.taskAgent = { is_running: true, source: 'Steve' };
        let given = false;
        const order = act('action:stay', async () => { bot.modes.pause('unstuck'); while (!given && !bot.interrupt_code) await delay(200); return !bot.interrupt_code; });
        try {
            return await evening(async ({ seen, sleepsThrough }) => {
                await nightHasFallen();
                assert.ok(seen.lay === null && !agent.isIdle(), 'it is at what it was asked for still');
                given = true;
                await order;
                agent.taskAgent = null;
                await sleepsThrough();
                return seen;
            });
        } finally { given = true; agent.taskAgent = null; }
    });

    await step('in the middle of a job of its own: what it starts next waits until the morning', async () => {
        const x = nextField();
        await nightOn({ x, time: 12300, items: [`${BED} 1`] });
        agent.taskAgent = { is_running: true, source: 'system' };
        let over = false;
        const answers = [], work = () => act('action:stay', async () => { bot.modes.pause('unstuck'); for (let n = 0; n < 10 && !bot.interrupt_code; n++) await delay(200); return !bot.interrupt_code; });
        const job = (async () => { while (!over) answers.push({ at: bot.time.timeOfDay, ...await work() }); })();
        try {
            return await evening(async ({ seen, liesDown }) => {
                await liesDown();
                inTime(seen);
                await until(() => bot.time.timeOfDay < 12000 && !bot.isSleeping, 40000, () => 'the night is not over');
                over = true;
                await job;
                const cut = answers.filter(({ success }) => !success);
                assert.deepEqual(cut.map(({ message }) => message.match(/^Stopped by nights: [^.]*\./)?.[0]), ['Stopped by nights: the night falls, and you go to bed by yourself.']);
                assert.ok(answers.at(-1).at > 12000 && answers.at(-1).success, `the one after that began in the evening, and was done in the morning: ${JSON.stringify(answers.slice(-2))}`);
                return { ...seen, calls: answers.length };
            });
        } finally { over = true; agent.taskAgent = null; }
    });

    /** An evening with a player who stays up nine blocks off. `liesToo`: they lie down after all, in a bed of their own. */
    async function eveningWith(friend, play) {
        const x = nextField();
        await nightOn({ x, time: 12300, items: [`${BED} 1`] });
        await cmd(`tp ${FRIEND} ${x - 9.5} ${G} 0.5`);
        await stage.bed(x - 8, G, 0);
        const isHead = block => block?.getProperties?.().part === 'head' || Boolean(block?.getProperties?.().head_piece_bit);
        const liesToo = () => friend.sleep([0, 1].map(z => friend.blockAt(new Vec3(x - 8, G, z))).find(isHead));
        try { return await evening(of => play({ ...of, liesToo })); } finally { await cmd(`fill ${x - 10} ${G} -3 ${x + 5} ${G} 3 air`); }
    }
    /** What the bot has made of a night that everybody slept through: no more than that they do. */
    async function sleptTogether() {
        await delay(3000);
        assert.deepEqual(night.company.known, { withoutAll: false, nightsOff: 0 });
    }
    await step('with a player who goes to bed late: it goes first, gets up for nothing, and comes out of its shelter when they lie down', async () => await withFriend(async friend => {
        night.company.recall(null);
        return await eveningWith(friend, async ({ seen, liesDown, sleepsThrough, liesToo }) => {
            assert.match(reads(), /You lie down in it by yourself as the night falls/);
            await liesDown();
            inTime(seen);
            await until(() => holds(), 90000, () => 'it did not get up again to shut itself in');
            assert.deepEqual(night.company.known, { withoutAll: false, nightsOff: 4 }, 'this night and three more');
            const first = seen.lay;
            seen.lay = null;
            await liesToo();
            await sleepsThrough();
            await sleptTogether();
            return { first, ...seen };
        });
    }));
    await step('with a player in the nights after one it lay in bed for nothing: once they lie down', async () => await withFriend(async friend => await eveningWith(friend, async ({ seen, sleepsThrough, liesToo }) => {
        night.company.recall({ nightsOff: 3 });
        const before = reads();
        assert.match(before, /You carry a bed\. The last time you lay down with others in the world the night was not skipped/);
        await nightHasFallen();
        assert.equal(seen.lay, null, 'it stays up with them');
        await liesToo();
        await sleepsThrough();
        await sleptTogether();
        return { before, ...seen };
    })));
    await step('with a player who stays up where one sleeper is enough: the night is over, and it has found out', async () => await withFriend(async friend => {
        const enough = percent => cmd(`gamerule ${JAVA ? 'players_sleeping_percentage' : 'playerssleepingpercentage'} ${percent}`);
        night.company.recall(null);
        await enough(1);
        try {
            return await eveningWith(friend, async ({ seen, sleepsThrough }) => {
                await sleepsThrough();
                inTime(seen);
                await until(() => night.company.known.withoutAll, 15000, () => `it makes ${JSON.stringify(night.company.known)} of it`);
                return seen;
            });
        } finally { await enough(100); }
    }));
});
