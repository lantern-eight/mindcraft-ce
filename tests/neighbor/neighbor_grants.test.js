// SPDX-License-Identifier: CC0-1.0
// Grants: a player lets the bot break exact protected blocks, by typing it in chat. Never the model, never
// another bot; each block once, for ten minutes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createGrants, takeGrants, parseGrant } from '../../src/agent/neighbor/grants.js';
import { originOf } from '../../src/agent/turn/origin.js';
import { attach } from '../helpers/attach.js';
import { createProtector } from '../../src/agent/neighbor/protect.js';
import { handling } from '../helpers/turn.js';

test('a grant is read as a player types it: one block, or two corners of a small box', () => {
    assert.deepEqual(parseGrant('!allowBreak 10 64 -5'), { min: { x: 10, y: 64, z: -5 }, max: { x: 10, y: 64, z: -5 }, count: 1 });
    assert.deepEqual(parseGrant('!allowBreak(10, 64, -5)'), parseGrant('!allowBreak 10 64 -5'));
    assert.deepEqual(parseGrant('allowbreak 10.7 64 -5.2'), { min: { x: 10, y: 64, z: -6 }, max: { x: 10, y: 64, z: -6 }, count: 1 });
    assert.deepEqual(parseGrant('!allowBreak 2 64 0 0 65 1'), { min: { x: 0, y: 64, z: 0 }, max: { x: 2, y: 65, z: 1 }, count: 12 });
    assert.equal(parseGrant('can you allowBreak the door?')?.error, undefined, 'only a message that starts with it');
    assert.equal(parseGrant('can you allowBreak the door?'), null);
    assert.equal(parseGrant('hello'), null);
    assert.match(parseGrant('!allowBreak the plank').error, /Say which block/);
});

test('a box over 64 blocks, up to 32 a side, is read as a grant of what the bot built for that player only', () => {
    assert.deepEqual(parseGrant('!allowBreak 0 0 0 10 10 10'), { min: { x: 0, y: 0, z: 0 }, max: { x: 10, y: 10, z: 10 }, count: 1331, ownOnly: true });
    assert.equal(parseGrant('!allowBreak 0 64 0 31 95 31').count, 32 * 32 * 32, 'a whole house, 32 a side');
    assert.match(parseGrant('!allowBreak 0 64 0 32 70 5').error, /33 blocks across\. A box over 64 blocks may be at most 32 a side/);
    assert.equal(parseGrant('!allowBreak 0 64 0 3 64 15').ownOnly, undefined, '64 blocks or fewer: any protected block, as before');
});

test('a big box lets go of the blocks the bot built for the player who drew it, and nothing else in it', () => {
    const grants = createGrants();
    const tags = new Map([['1,64,0', 'kept'], ['2,64,0', 'kept'], ['3,64,0', 'kept'], ['4,64,0', 'built']]);
    const owners = new Map([['1,64,0', 'Steve'], ['2,64,0', 'Alex']]);
    const protector = createProtector({
        read: () => null, tagOf: (x, y, z) => tags.get(`${x},${y},${z}`) ?? null, ownerOf: (x, y, z) => owners.get(`${x},${y},${z}`) ?? null,
        grantsAt: (x, y, z) => grants.grantsAt(x, y, z),
    });
    const plank = x => ({ name: 'oak_planks', position: { x, y: 64, z: 0 } });
    grants.grant(parseGrant('!allowBreak 0 60 -5 10 70 5'), 'Steve');
    assert.equal(protector.refusal(plank(1)), null, 'the wall the bot built for Steve');
    assert.equal(protector.refusal(plank(2))?.why, 'kept', 'not the one it built for Alex');
    assert.equal(protector.refusal(plank(3))?.why, 'kept', 'not the bot\'s own');
    assert.equal(protector.refusal(plank(4))?.why, 'built', 'not someone else\'s build');
    assert.equal(protector.refusal(plank(5))?.why, 'made', 'not planks nobody knows about');
    // A small box is the grant it always was.
    grants.grant(parseGrant('!allowBreak 3 64 0 5 64 0'), 'Steve');
    assert.equal(protector.refusal(plank(3)), null);
    assert.equal(protector.refusal(plank(5)), null);
});

test('two players\' grants over the same cells are each their own: neither takes the other\'s place', () => {
    const grants = createGrants();
    const tags = new Map([['1,64,0', 'kept'], ['2,64,0', 'kept']]);
    const owners = new Map([['1,64,0', 'Alice'], ['2,64,0', 'Alice']]);
    const protector = createProtector({
        read: () => null, tagOf: (x, y, z) => tags.get(`${x},${y},${z}`) ?? null, ownerOf: (x, y, z) => owners.get(`${x},${y},${z}`) ?? null,
        grantsAt: (x, y, z) => grants.grantsAt(x, y, z),
    });
    const plank = x => ({ name: 'oak_planks', position: { x, y: 64, z: 0 } });
    // Alice draws a big box over her hut, then Bob grants one block in it: Alice's still holds there.
    grants.grant(parseGrant('!allowBreak 0 60 -5 10 70 5'), 'Alice');
    grants.grant(parseGrant('!allowBreak 1 64 0'), 'Bob');
    assert.equal(protector.refusal(plank(1)), null, 'Alice\'s box still frees her block where Bob granted too');
    // The other way round: Bob grants a cell first, then Alice's big box covers it as well.
    grants.grant(parseGrant('!allowBreak 2 64 0'), 'Bob');
    grants.grant(parseGrant('!allowBreak 0 60 -5 12 70 5'), 'Alice');
    assert.equal(protector.refusal(plank(2)), null, 'her box isn\'t skipped where Bob granted first');
    assert.deepEqual(grants.grantsAt(2, 64, 0), [{ by: 'Alice', ownOnly: true }, { by: 'Bob', ownOnly: false }].sort((a, b) => a.by.localeCompare(b.by)));
    // Bob alone can't let go of what was built for Alice.
    grants.use(2, 64, 0);
    grants.grant(parseGrant('!allowBreak 2 64 0'), 'Bob');
    assert.equal(protector.refusal(plank(2))?.why, 'kept');
});

test('a player holds only so many grants at once: big boxes cost the same at any size, and the oldest go first', () => {
    const grants = createGrants();
    for (let i = 0; i < 300; i++) grants.grant(parseGrant(`!allowBreak ${i * 40} 0 0 ${i * 40 + 31} 31 31`), 'Spammer');
    assert.equal(grants.size, 4, 'four big boxes, the newest');
    assert.deepEqual(grants.grantsAt(0, 0, 0), [], 'the first box was let go');
    assert.deepEqual(grants.grantsAt(299 * 40, 0, 0), [{ by: 'Spammer', ownOnly: true }]);
    for (let i = 0; i < 20; i++) grants.grant(parseGrant(`!allowBreak ${i * 4} 100 0 ${i * 4 + 3} 103 3`), 'Spammer');
    assert.equal(grants.size, 4 + 256, 'and 256 cells of small boxes');
    assert.deepEqual(grants.grantsAt(0, 100, 0), [], 'the oldest cells were let go');
    assert.deepEqual(grants.grantsAt(79, 103, 3), [{ by: 'Spammer', ownOnly: false }]);
    grants.grant(parseGrant('!allowBreak 5 5 5'), 'Steve');
    assert.deepEqual(grants.grantsAt(5, 5, 5), [{ by: 'Steve', ownOnly: false }], 'another player\'s grant is untouched');
});

test('a granted block may be broken once, and for ten minutes only', () => {
    let t = 0;
    const grants = createGrants({ now: () => t });
    grants.grant(parseGrant('!allowBreak 1 64 0 2 64 0'), 'Steve');
    assert.deepEqual(grants.grantsAt(1, 64, 0), [{ by: 'Steve', ownOnly: false }]);
    assert.deepEqual(grants.grantsAt(3, 64, 0), [], 'only the cells granted');
    grants.use(1, 64, 0);
    assert.deepEqual(grants.grantsAt(1, 64, 0), [], 'used up');
    assert.equal(grants.size, 1);
    t = 10 * 60 * 1000;
    assert.deepEqual(grants.grantsAt(2, 64, 0), [], 'run out');
    assert.equal(grants.size, 0);
});

test('a granted block is let through before every other rule, a protected area too', () => {
    const grants = createGrants();
    const area = { name: 'Base', contains: () => true };
    const protector = createProtector({ read: () => null, tagOf: () => 'built', areas: [area], grantsAt: (x, y, z) => grants.grantsAt(x, y, z) });
    const plank = { name: 'oak_planks', position: { x: 5, y: 64, z: 5 } };
    assert.equal(protector.refusal(plank).why, 'area');
    grants.grant(parseGrant('!allowBreak 5 64 5'), 'Alex');
    assert.equal(protector.refusal(plank), null);
    assert.equal(protector.refusal({ ...plank, position: { x: 6, y: 64, z: 5 } }).why, 'area', 'the block beside it is still protected');
});

/** An agent whose own handleMessage records what reached it. */
function chatAgent() {
    const reached = [], said = [];
    const agent = { name: 'Bot', bot: new EventEmitter(), handleMessage: handling(async (source, message) => { reached.push([source, message]); return false; }) };
    return { agent, reached, said };
}

test('a player\'s grant in chat is taken and answered, and never reaches the model', async () => {
    const { agent, reached, said } = chatAgent();
    const grants = createGrants();
    attach(agent, ctx => takeGrants(ctx, { grants, say: text => said.push(text) }));
    assert.equal(await agent.handleMessage('Steve', '!allowBreak 3 70 -2'), true);
    assert.deepEqual(grants.grantsAt(3, 70, -2), [{ by: 'Steve', ownOnly: false }]);
    assert.deepEqual(reached, []);
    assert.deepEqual(said, ['Okay, Steve: I may break the block at 3, 70, -2, once each, in the next 10 minutes.']);
    await agent.handleMessage('Steve', '!allowBreak 0 64 0 1 65 0');
    assert.match(said.at(-1), /the 4 blocks from 0, 64, 0 to 1, 65, 0/);
    await agent.handleMessage('Steve', 'please break it');
    assert.deepEqual(reached, [['Steve', 'please break it']], 'anything else goes on as before');
});

test('the bot itself, the system and another bot can\'t grant: their messages go on untouched', async () => {
    const { agent, reached, said } = chatAgent();
    const grants = createGrants();
    attach(agent, ctx => takeGrants(ctx, { grants, origin: source => (source === 'OtherBot' ? 'bot' : originOf(agent, source)), say: text => said.push(text) }));
    for (const source of ['Bot', 'system', 'OtherBot']) await agent.handleMessage(source, '!allowBreak 1 2 3');
    assert.equal(grants.size, 0);
    assert.equal(reached.length, 3);
    assert.deepEqual(said, []);
});

test('a grant that can\'t be used is said back to the player, and grants nothing', async () => {
    const { agent, reached, said } = chatAgent();
    const grants = createGrants();
    attach(agent, ctx => takeGrants(ctx, { grants, say: text => said.push(text) }));
    await agent.handleMessage('Steve', '!allowBreak that plank');
    assert.equal(grants.size, 0);
    assert.deepEqual(reached, []);
    assert.match(said[0], /Say which block/);
});

test('the model has no command to grant with', async () => {
    const { getCommand } = await import('../../src/agent/commands/index.js');
    assert.equal(getCommand('!allowBreak'), undefined);
});

test('a player who draws a big box is told it covers only what the bot built for them; one too big is refused', async () => {
    const { agent, said } = chatAgent();
    const grants = createGrants();
    attach(agent, ctx => takeGrants(ctx, { grants, say: text => said.push(text) }));
    await agent.handleMessage('Steve', '!allowBreak 0 64 0 9 69 9');
    assert.equal(said[0], 'Okay, Steve: I may break what I built for you from 0, 64, 0 to 9, 69, 9, once each, in the next 10 minutes.');
    assert.deepEqual(grants.grantsAt(4, 66, 4), [{ by: 'Steve', ownOnly: true }]);
    await agent.handleMessage('Steve', '!allowBreak 0 64 0 40 65 0');
    assert.match(said[1], /That box is 41 blocks across/);
    assert.deepEqual(grants.grantsAt(35, 64, 0), []);
});

test('without world memory a big box is turned down, said plainly: whom the bot built for isn\'t known', async () => {
    const { agent, said } = chatAgent();
    const grants = createGrants();
    attach(agent, ctx => takeGrants(ctx, { grants, say: text => said.push(text), ownersKnown: () => false }));
    await agent.handleMessage('Alice', '!allowBreak 0 64 0 9 68 9');
    assert.match(said[0], /^I can't tell what I built for whom without my world memory, so a box over 64 blocks would let go of nothing: give a smaller box\.$/);
    assert.equal(grants.size, 0);
    await agent.handleMessage('Alice', '!allowBreak 0 64 0 3 64 3');
    assert.match(said[1], /^Okay, Alice: I may break the 16 blocks/, 'a small box is as it was');
});

test('the MindServer page\'s user lets the bot break blocks too; what turns on who they are asks for their name', async () => {
    const { agent, reached, said } = chatAgent();
    const grants = createGrants();
    attach(agent, ctx => takeGrants(ctx, { grants, say: text => said.push(text) }));
    await agent.handleMessage('ADMIN', '!allowBreak 3 70 -2');
    assert.deepEqual(grants.grantsAt(3, 70, -2), [{ by: 'ADMIN', ownOnly: false }]);
    assert.match(said[0], /^Okay: I may break the block at 3, 70, -2, once each, in the next 10 minutes\. What I built for a player only they can let go: if one of these is yours, I can't tell who you are/);
    await agent.handleMessage('ADMIN', '!allowBreak 0 64 0 9 69 9');
    assert.match(said[1], /covers only what I built for you, and I can't tell who you are: put your name in the game in the username box at the top of the MindServer page/);
    assert.deepEqual(grants.grantsAt(4, 66, 4), [], 'a big box of nobody\'s lets go of nothing');
    assert.deepEqual(reached, []);
});
