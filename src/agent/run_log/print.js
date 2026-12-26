// SPDX-License-Identifier: CC0-1.0
// Prints how a play went, on one page (docs/run-reports.md).
//   npm run scorecard -- [--bot=<name>[,<name>]] [--since=5h | --since=2026-01-31T18:00Z]     what bots of this checkout played
//   npm run scorecard -- --run=<run folder>[,<run folder>]                                    one play, by its runs
//   npm run scorecard -- <folder> [<another>]                                                 a run, or what tests/live/long_play.js left
// With several bots or folders the plays stand side by side. And for any of them:
//   --minutes=240    only that much of each, from its start, to compare plays of different lengths
//   --world=<folder> a saved Java world, for the game's own counts
//   --death=3        the half minute before that death instead, second by second
//   --json           the numbers as JSON; --out=<file> writes to a file
//   --root=<folder>  where the traces are, when not in training/
import { writeFileSync } from 'node:fs';
import { asBlackBox, asPage } from './page.js';
import { beganAt, botsUnder, playFolder, readPlay, runsSince } from './play.js';
import { scorecard } from './scorecard.js';

const option = name => process.argv.find(arg => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
const folders = process.argv.slice(2).filter(arg => !arg.startsWith('--'));

/** `90m`, `5h`, `2d` ago, or a time as it is written. */
function since(text) {
    if (!text) return null;
    const [, n, unit] = /^(\d+(?:\.\d+)?)([mhd])$/.exec(text) ?? [];
    const at = unit ? Date.now() - n * { m: 60_000, h: 3_600_000, d: 86_400_000 }[unit] : Date.parse(text);
    if (!Number.isFinite(at)) throw new Error(`--since= takes a time (2026-01-31T18:00Z) or how long ago (90m, 5h, 2d), not "${text}"`);
    return at;
}

async function plays() {
    if (folders.length) return await Promise.all(folders.map(async folder => { const { runs, ...extra } = playFolder(folder); return await readPlay(runs, extra); }));
    const world = option('world') ?? null, root = option('root') ?? 'training';
    if (option('run')) return [await readPlay(option('run').split(','), { world })];
    const from = since(option('since')), known = botsUnder(root);
    let bots = option('bot')?.split(',') ?? known;
    const missing = bots.filter(bot => !known.includes(bot));
    if (missing.length) throw new Error(`No runs of ${missing.join(', ')} in ${root}. There are runs of: ${known.join(', ') || 'nobody'}`);
    // With nothing asked for, the bot that played last.
    if (!option('bot') && from === null) bots = bots.map(bot => [bot, beganAt(runsSince(root, bot)[0] ?? '')]).filter(([, at]) => at).sort((a, b) => b[1] - a[1]).slice(0, 1).map(([bot]) => bot);
    const found = bots.map(bot => runsSince(root, bot, from)).filter(runs => runs.length);
    return await Promise.all(found.map(runs => readPlay(runs, { world })));
}

try {
    const minutes = option('minutes') === undefined ? null : Number(option('minutes'));
    if (minutes !== null && !(minutes > 0)) throw new Error('--minutes= takes a number of minutes');
    const cards = (await plays()).map(play => scorecard(play, { minutes }));
    if (!cards.length) throw new Error('No runs to make a scorecard of. A bot records them while `training` is on (docs/run-reports.md).');
    const death = option('death');
    const text = process.argv.includes('--json') ? `${JSON.stringify(cards, null, 2)}\n` : death ? asBlackBox(cards[0], Number(death)) : asPage(cards);
    if (option('out')) writeFileSync(option('out'), text);
    else process.stdout.write(text);
} catch (error) {
    console.error(error.message);
    process.exitCode = 1;
}
