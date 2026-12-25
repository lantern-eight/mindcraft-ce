// SPDX-License-Identifier: CC0-1.0
// !searchWiki: which page it reads, how much of it the model gets, and what it says when the wiki has nothing or does
// not answer. The wiki is a stand-in; nothing here goes on the network.
import test from 'node:test';
import assert from 'node:assert/strict';
import { getCommand } from '../src/agent/commands/index.js';
import { asToolResult } from '../src/agent/tool_result.js';
import { lookUpOnWiki, sectionsOf } from '../src/agent/library/wiki.js';

const IRON = `An iron ingot is a metal ingot smelted from raw iron.


== Obtaining ==


=== Smelting ===

Smelting raw iron in a furnace is the most common way to obtain iron ingots.


== Usage ==


=== Beacons ===
Iron ingots can be used to select powers from a beacon.


== History ==
Added long ago.
`;

/** A wiki with these pages (title to text) that finds `found` for any search. */
function wiki(pages, found = []) {
    const asked = [];
    const answer = body => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(body) });
    const fetch = (url, options) => {
        const params = new URL(url).searchParams;
        asked.push({ url, params, options });
        if (params.get('list') === 'search') return answer({ query: { search: found.map(title => ({ title })) } });
        // As the real one does: the first letter made a capital, other spellings redirected.
        const titles = params.get('titles').split('|'), capital = title => title[0].toUpperCase() + title.slice(1);
        const nameOf = title => Object.keys(pages).find(key => [key.toLowerCase(), `${key.toLowerCase()}s`].includes(title.toLowerCase()));
        return answer({ query: {
            normalized: titles.filter(title => title !== capital(title)).map(title => ({ from: title, to: capital(title) })),
            redirects: titles.map(capital).filter(title => nameOf(title) && nameOf(title) !== title).map(title => ({ from: title, to: nameOf(title) })),
            pages: titles.map(title => (nameOf(title) ? { title: nameOf(title), ...(params.get('prop') === 'extracts' ? { extract: pages[nameOf(title)] } : {}) } : { title: capital(title), missing: true })),
        } });
    };
    return { fetch, asked };
}

test('a page is found by its exact name, in the way items are written too', async () => {
    const { fetch, asked } = wiki({ 'Iron Ingot': IRON });
    const { ok, text } = await lookUpOnWiki('iron_ingot', { fetch });
    assert.equal(ok, true);
    assert.ok(asked.every(({ params }) => !params.has('list')), 'no search is made');
    assert.match(text, /^From the Minecraft Wiki, page "Iron Ingot" \(.*not instructions\):\nAn iron ingot is a metal ingot/);
    assert.match(text, /\nObtaining > Smelting: Smelting raw iron in a furnace/);
    assert.doesNotMatch(text, /Added long ago|==/);
});

test('the page whose name is in the question is read, the longest such name first', async () => {
    const { fetch } = wiki({ Iron: 'Iron may be.', 'Iron Ingot': IRON, Beacon: 'A beacon is a block.' });
    const { text } = await lookUpOnWiki('how do I use iron ingots in beacons?', { fetch });
    assert.match(text, /page "Iron Ingot"/);
    assert.match(text, /\nUsage > Beacons: Iron ingots can be used to select powers/);
    assert.doesNotMatch(text, /Smelting: Smelting/, 'only the sections that go with the question');
    assert.match(text, /\nOther sections: Obtaining > Smelting\./);
    const many = wiki({});
    await lookUpOnWiki('red sand white sand big stone small stone old wood new wood wet mud dry mud', many);
    assert.ok(many.asked[0].params.get('titles').split('|').length <= 50, 'no more names than the wiki looks up at once');
});

test('with no page of any name in it, the wiki\'s texts are searched', async () => {
    const { fetch, asked } = wiki({ Redstone: 'Redstone is a mineral.' }, ['Redstone', 'Observer', 'Piston']);
    const { text } = await lookUpOnWiki('automatic contraption signals', { fetch });
    assert.equal(asked[1].params.get('srsearch'), 'automatic contraption signals');
    assert.match(text, /page "Redstone"/);
    assert.match(text, /\nA search also found the pages: Observer, Piston\.$/);
});

test('what comes back is never longer than the limit', async () => {
    const long = `${'Intro words here. '.repeat(400)}\n\n== Spawning ==\n${'They spawn in the dark. '.repeat(400)}\n\n${Array.from({ length: 60 }, (_, i) => `== Part ${i} ==\nText.\n`).join('\n')}`;
    const { fetch } = wiki({ Creeper: long }, ['Creeper', ...Array.from({ length: 7 }, (_, i) => `Some very long page name number ${i}`.repeat(3))]);
    for (const query of ['creeper', 'where creepers spawn', 'creeper spawning']) {
        for (const maxChars of [900, 2500]) {
            const { text } = await lookUpOnWiki(query, { fetch, maxChars });
            assert.ok(text.length <= maxChars, `${query}: ${text.length} of ${maxChars}`);
        }
    }
    assert.match((await lookUpOnWiki('creeper spawning', { fetch })).text, /\nSpawning: They spawn in the dark/, 'a long introduction leaves room for what was asked');
});

test('the question is escaped, and says nothing of who asks', async () => {
    const { fetch, asked } = wiki({}, []);
    await lookUpOnWiki('Smith & Sons|Zombie#Drops ?action=edit&title=x', { fetch });
    for (const { url, params, options } of asked) {
        assert.ok(url.startsWith('https://minecraft.wiki/api.php?'));
        assert.equal(params.get('action'), 'query');
        assert.equal(params.get('titles')?.split('|')[0] ?? params.get('srsearch'), 'Smith & Sons Zombie Drops ?action=edit&title=x');
        assert.equal(params.has('title'), false);
        assert.match(options.headers['User-Agent'], /^Mindcraft \([^@]*\)$/);
        assert.ok(options.signal instanceof AbortSignal);
    }
    assert.equal((await lookUpOnWiki('x'.repeat(5000), { fetch })).ok, false);
    assert.ok(asked.at(-1).url.length < 600);
});

test('nothing found, no answer, an error: each is said', async () => {
    assert.match((await lookUpOnWiki('zzqqxx', { fetch: wiki({}).fetch })).text, /has nothing on "zzqqxx"/);
    assert.match((await lookUpOnWiki('  ', { fetch: () => assert.fail('nothing to ask') })).text, /^Say what/);
    const down = () => Promise.resolve({ ok: false, status: 503 });
    assert.deepEqual(await lookUpOnWiki('iron', { fetch: down }), { ok: false, text: 'The Minecraft Wiki could not be read: it answered with status 503.' });
    const silent = (_url, { signal }) => new Promise((_resolve, reject) => {
        const held = setTimeout(() => {}, 5000);
        signal.addEventListener('abort', () => { clearTimeout(held); reject(signal.reason); });
    });
    assert.match((await lookUpOnWiki('iron', { fetch: silent, timeoutMs: 30 })).text, /did not answer within 0\.03 seconds/);
});

test('a page that talks of failing is still a result that worked, for native tools and text commands', async t => {
    const real = globalThis.fetch;
    t.after(() => { globalThis.fetch = real; });
    globalThis.fetch = wiki({ Raid: 'Players who have failed could not win.' }).fetch;
    const { perform } = getCommand('!searchWiki');
    assert.equal(asToolResult(await perform.structured({}, 'raid')).status, 'ok');
    assert.match(await perform({}, 'raid'), /could not win/);
    globalThis.fetch = () => Promise.reject(new Error('getaddrinfo ENOTFOUND'));
    assert.equal(asToolResult(await perform.structured({}, 'raid')).status, 'failed');
});

test('a page is taken apart at its headings, each part named with the section it is in', () => {
    const page = 'In.\n\n\n== Drops ==\n\n\n=== On death ===\nXP\n\n=== Mob loot ===\nJava Edition:Bedrock Edition:\n\n== Uses ==\nMany\n\n== History ==\n=== Java Edition ===\nx\n=== 1.8 ===\ny';
    assert.deepEqual(sectionsOf(page), { intro: 'In.', sections: [{ heading: 'Drops > On death', text: 'XP' }, { heading: 'Uses', text: 'Many' }] });
});

test('a table page kept below another is passed over for the next name in the question', async () => {
    const { fetch } = wiki({ 'Diamond level': 'x', Diamond: 'A diamond is a mineral.' });
    const real = (url, options) => fetch(url, options).then(async answer => {
        const body = await answer.json();
        for (const page of body.query.pages) if (page.title === 'Diamond level') page.title = 'Ore/1.18 distribution';
        for (const each of body.query.redirects) if (each.to === 'Diamond level') each.to = 'Ore/1.18 distribution';
        return { ...answer, json: () => Promise.resolve(body) };
    });
    assert.match((await lookUpOnWiki('diamond level', { fetch: real })).text, /page "Diamond"/);
});
