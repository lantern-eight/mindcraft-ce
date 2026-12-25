// SPDX-License-Identifier: CC0-1.0
// Prints what the bots fail at, over all of them, the failures that ended the most jobs first (docs/failure-log.md).
//   npm run failures -- [--bot=<name>] [--top=30] [--dir=bots]
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { asTable, merged } from './failures.js';

const option = name => process.argv.find(arg => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
const dir = option('dir') ?? 'bots', only = option('bot'), top = Number(option('top') ?? 30);

let names = [];
try { names = readdirSync(dir, { withFileTypes: true }).filter(entry => entry.isDirectory()).map(entry => entry.name); } catch { /* no bot has run here */ }
const bots = [], lists = [];
for (const name of names.filter(each => !only || each === only)) {
    let text;
    try { text = readFileSync(path.join(dir, name, 'failures.json'), 'utf8'); } catch { continue; }
    try {
        lists.push(JSON.parse(text).failures ?? []);
        bots.push(name);
    } catch (error) { console.error(`${name}: failures.json cannot be read (${error.message})`); }
}
if (bots.length) console.log(`What ${bots.join(', ')} failed at:\n`);
console.log(asTable(merged(lists), { top: Number.isFinite(top) && top > 0 ? top : 30 }));
