// SPDX-License-Identifier: CC0-1.0
// Good-neighbor rules over the chest skills the bot came with: the nearest chest is used only when it is the
// bot's to use. The rule is asked through library/chest_rule.js, and chest sorting installs it from its chest
// book. A fake room of chests. No server, no model.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ActionManager } from '../../src/agent/action_manager.js';
import { getCommand } from '../../src/agent/commands/index.js';
import { chestRefusal } from '../../src/agent/library/chest_rule.js';
import { CHEST_RULE } from '../../src/agent/library/points.js';
import { STORER } from '../../src/agent/storage/points.js';
import { ask } from '../../src/agent/framework/index.js';
import { createChestBook } from '../../src/agent/storage/chest_book.js';
import { chestUseRefusal } from '../../src/agent/storage/commands.js';
import { installStorage } from '../../src/agent/storage/install.js';
import { fakeChestBot } from '../helpers/fake_chest_bot.js';
import { answer } from '../helpers/slots.js';
import { tempDir } from '../helpers/temp_dir.js';
import { turnOf } from '../helpers/turn.js';

const row = (size, stacks = []) => Array.from({ length: size }, (_, i) => stacks[i] ?? null);
const posOf = id => Object.fromEntries(id.split(',').map((n, i) => ['xyz'[i], Number(n)]));
const found = id => ({ id, ...posOf(id), also: null, name: 'chest' });
const roomDeps = room => ({
    nearestBlocks: () => [...room.chests.keys()].map(id => room.blockAt(posOf(id))),
    blockAt: (b, pos) => room.blockAt(pos),
    goTo: async (b, chest) => room.goTo(chest),
    inView: () => true,
    hands: { pauseMs: 0, settleMs: 0 },
});

test('with no rule installed every chest is the bot\'s to use, as in stock Mindcraft', () => {
    const bot = {};
    assert.equal(chestRefusal(bot, { name: 'chest', position: { x: 0, y: 64, z: 0 } }, 'take'), null);
    answer(bot, CHEST_RULE, { refusal: (block, way) => `no ${way} at ${block.position.x}` });
    assert.equal(chestRefusal(bot, { name: 'chest', position: { x: 3, y: 64, z: 0 } }, 'put'), 'no put at 3');
    answer(bot, CHEST_RULE, null);
    assert.equal(chestRefusal(bot, { name: 'chest', position: { x: 3, y: 64, z: 0 } }, 'put'), null);
});

test('the rule for one chest, from the chest book: refused only on the bot\'s own idea', () => {
    const { bot, room } = fakeChestBot({ chests: { '0,64,0': row(27), '2,64,0': row(27), '4,64,0': row(27), '6,64,0': row(27) } });
    const book = createChestBook({ scope: 'test' });
    book.mark(found('0,64,0'), { owner: 'me' });
    book.mark(found('2,64,0'), { owner: 'Alice' });
    book.mark(found('4,64,0'), { owner: 'loot' });
    const at = x => ({ x, y: 64, z: 0 });
    const alone = { ...roomDeps(room), book, name: 'Keeper', asked: false };
    assert.equal(chestUseRefusal(bot, at(0), 'take', alone), null);
    assert.equal(chestUseRefusal(bot, at(0), 'put', alone), null);
    assert.match(chestUseRefusal(bot, at(2), 'take', alone), /^The chest at 2, 64, 0 is Alice's, and no player asked you to take from it\. Ask Alice/);
    assert.equal(chestUseRefusal(bot, at(4), 'take', alone), null, 'loot is taken from');
    assert.match(chestUseRefusal(bot, at(4), 'put', alone), /^The chest at 4, 64, 0 is loot/);
    assert.match(chestUseRefusal(bot, at(6), 'put', alone), /^Nobody has said whose the chest at 6, 64, 0 is/);
    for (const asked of [true, null]) for (const x of [0, 2, 4, 6]) for (const way of ['take', 'put']) {
        assert.equal(chestUseRefusal(bot, at(x), way, { ...alone, asked }), null, `asked ${asked}, chest ${x}, ${way}`);
    }
    assert.equal(chestUseRefusal(bot, at(9), 'take', alone), null, 'no chest the bot knows of there: nothing to refuse');
});

test('a chest too far off to look up is judged by the book, when the one asking names it', () => {
    const { bot, room } = fakeChestBot({ chests: { '0,64,0': row(27) } });
    const book = createChestBook({ scope: 'test' });
    book.mark(found('200,64,0'), { owner: 'me' });
    book.mark(found('210,64,0'), { owner: 'Alice' });
    const alone = { ...roomDeps(room), book, name: 'Keeper', asked: false };
    const far = (x, name = 'chest') => ({ x, y: 64, z: 0, name });
    assert.equal(chestUseRefusal(bot, far(200), 'take', alone), null);
    assert.match(chestUseRefusal(bot, far(210), 'take', alone), /^The chest at 210, 64, 0 is Alice's/);
    assert.match(chestUseRefusal(bot, far(220), 'take', alone), /^Nobody has said whose the chest at 220, 64, 0 is/);
    assert.equal(chestUseRefusal(bot, far(210), 'take', { ...alone, asked: true }), null, 'a player asked');
    assert.equal(chestUseRefusal(bot, far(220, 'furnace'), 'take', alone), null, 'the book keeps chests alone');
});

// One agent for the installer tests: commands are registered once for the whole file.
function agentIn(room, bot, name) {
    bot.on = () => {};
    const agent = {
        name, bot, clearBotLogs: () => { bot.output = ''; }, requestInterrupt: () => {}, self_prompter: { isActive: () => false },
        handleMessage: turnOf((source, run) => run()),
    };
    agent.actions = new ActionManager(agent);
    return agent;
}

test('chest sorting installs the rule under good_neighbor.protect_chests, and who is behind the bot decides', async () => {
    const { bot, room } = fakeChestBot({ chests: { '0,64,0': row(27, ['iron_ingot x9']), '2,64,0': row(27) } });
    const agent = agentIn(room, bot, 'Keeper');
    installStorage(agent, {
        config: { chest_sorting: true, good_neighbor: { protect_chests: true }, host: 'localhost', port: 25565, world_id: 'chest-rule' },
        bookDir: tempDir('chest-rule-'), deps: roomDeps(room),
    });
    const chest = room.blockAt(posOf('0,64,0'));
    // Nobody can tell who is behind it: never refused on a guess.
    assert.equal(chestRefusal(bot, chest, 'take'), null);
    // The bot prompting itself.
    await agent.handleMessage('system', async () => {
        assert.match(chestRefusal(bot, chest, 'take'), /^Nobody has said whose the chest at 0, 64, 0 is/);
        assert.match(chestRefusal(bot, { name: 'chest', position: { x: 300, y: 64, z: 0 } }, 'take'), /^Nobody has said whose the chest at 300, 64, 0 is/,
            'nor whose one is that it only remembers');
    });
    // A player asking.
    await agent.handleMessage('Alice', async () => {
        assert.equal(chestRefusal(bot, chest, 'take'), null);
        await getCommand('!markChest', agent).perform(agent, 0, 64, 0, 'loot', 'same');
    });
    await agent.handleMessage('system', async () => {
        assert.equal(chestRefusal(bot, chest, 'take'), null, 'a player said it is loot');
        assert.match(chestRefusal(bot, chest, 'put'), /is loot/);
    });
});

test('with protect_chests off, or good-neighbor rules off, no rule is installed', async () => {
    for (const config of [
        { chest_sorting: true, good_neighbor: { protect_chests: false } },
        { chest_sorting: true, fair_play: 'off' },
    ]) {
        const { bot, room } = fakeChestBot({ chests: { '0,64,0': row(27) } });
        const agent = agentIn(room, bot, 'Other');
        installStorage(agent, { config: { ...config, host: 'localhost', port: 25565, world_id: 'chest-rule-off' },
            bookDir: tempDir('chest-rule-'), deps: roomDeps(room) });
        // The bot prompting itself, beside a chest nobody has said anything about: stock behavior.
        await agent.handleMessage('system', async () => {
            assert.equal(chestRefusal(bot, room.blockAt(posOf('0,64,0')), 'take'), null);
        });
    }
});

test('with good-neighbor rules installed too, the bot\'s hands at a chest follow the book, and chest sorting\'s own openings are not asked about again', async () => {
    const { installGoodNeighbor } = await import('../../src/agent/neighbor/install.js');
    // Alice's chest, for the plants of her field.
    const { bot, room } = fakeChestBot({ chests: { '0,64,0': row(27, ['iron_ingot x9']) }, pockets: ['wheat x12'] });
    // The game's ways into a container all go through openBlock, where the rule is put.
    bot.openBlock = bot.openContainer;
    bot.openContainer = block => bot.openBlock(block);
    // In the world: the bot's methods are stood in from its first spawn.
    bot.entity = { position: { x: 0, y: 64, z: 0 } };
    const agent = agentIn(room, bot, 'Sorter');
    const config = { chest_sorting: true, store_and_fetch: true,
        good_neighbor: { protect_builds: false, protect_animals: false, protect_players: false, protect_chests: true },
        host: 'localhost', port: 25565, world_id: 'chest-rule-both' };
    const storage = installStorage(agent, { config, bookDir: tempDir('chest-rule-'), deps: roomDeps(room) });
    const neighbor = installGoodNeighbor(agent, { config });
    try {
        storage.book().mark(found('0,64,0'), { owner: 'Alice', holds: ['plants'] });
        await agent.handleMessage('system', async () => {
            // Code the model wrote, with the bot's own openContainer.
            const window = await bot.openContainer(room.blockAt(posOf('0,64,0')));
            await assert.rejects(() => window.withdraw(bot.registry.itemsByName.iron_ingot.id, null, 9),
                /^Error: Taking from the chest refused: The chest at 0, 64, 0 is Alice's, and no player asked you to take from it\./);
            await assert.rejects(() => window.deposit(bot.registry.itemsByName.wheat.id, null, 12), /Putting into the chest refused/);
            await window.close();
            assert.deepEqual(room.pockets.filter(Boolean).map(stack => `${stack.name} x${stack.count}`), ['wheat x12']);
            // Farming stores the harvest of Alice's field in her chest. No message is being answered, and the
            // module knows a player is behind its request: chest sorting decides, and its opening is its own.
            const stored = await ask(bot, STORER)([{ name: 'wheat', count: 5 }], { whose: 'Alice', asked: true });
            assert.equal(stored.status, 'ok', stored.text);
        });
        assert.equal(room.contents('0,64,0').reduce((n, stack) => n + (stack?.name === 'wheat' ? stack.count : 0), 0), 5);
    } finally { neighbor.stop(); }
});
