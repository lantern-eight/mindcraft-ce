// SPDX-License-Identifier: CC0-1.0
// What a look round tells: who is about, how the land lies on each side, what stands there.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { Vec3 } from 'vec3';
import { lookAroundCommand, watchLooks } from '../../src/agent/perception/look_around.js';
import { createRound, landInWords } from '../../src/agent/fairplay/round.js';
import { screenOf } from '../../src/agent/perception/sight.js';
import { byKind } from '../../src/agent/library/where.js';
import { landmarksText } from '../../src/agent/memory/commands.js';

const here = { x: 8, y: 66, z: 8 };
/** Every piece of land within ten, as a function of where it is makes it. */
function country(pieceAt) {
    const pieces = [];
    for (let tx = -9; tx <= 9; tx++) for (let tz = -9; tz <= 9; tz++) {
        const piece = (tx || tz) && pieceAt(tx, tz);
        if (piece) pieces.push({ tx, tz, y: 66, wet: 0, wooded: 0, ...piece });
    }
    return pieces;
}

test('the land is told side by side: woods, water, and how high it lies', () => {
    const land = country((tx, tz) => {
        if (Math.abs(tx) > Math.abs(tz)) return tx > 0 ? { wet: 1, y: 62 } : { y: tx < -3 ? 40 : 60 };
        return tz < 0 ? { wooded: 1, y: 90 } : { wet: tz > 6 ? 1 : 0 };
    });
    assert.equal(landInWords(land, here), 'Land: north woods, 24 higher; east water; south open land, water 112 blocks off; west open land, 26 lower.');
});

test('a side with next to no land in view is hidden, and with none at all nothing is said', () => {
    assert.match(landInWords(country((tx, tz) => (tz <= -Math.abs(tx) ? null : {})), here), /^Land: north hidden by what stands close; east open land;/);
    assert.equal(landInWords([], here), null);
    assert.equal(landInWords([{ tx: 2, tz: 0, y: 66, wet: 0 }], here), null, 'a glimpse out of a cave');
});

test('things are counted by kind, the nearest first', () => {
    const at = (name, x, z, username) => ({ name, username, position: { x, y: 66, z } });
    const things = [at('sheep', 8, -32), at('zombie', -22, 8), at('sheep', 20, 8), at('player', 13, 8, 'Sam'), at('sheep', 8, 60)];
    assert.equal(byKind(things, here, 6), 'Sam 5 blocks east, 3 sheep (the nearest 12 blocks east), 1 zombie 30 blocks west');
    assert.equal(byKind(things, here, 1), 'Sam 5 blocks east');
});

test('a look round tells of what came on screen at any of its looks, and then what the modules add', async () => {
    const bot = Object.assign(new EventEmitter(), {
        entity: { id: 1, position: new Vec3(8, 66, 8), yaw: 0, pitch: 0 },
        look: (yaw, pitch) => { Object.assign(bot.entity, { yaw, pitch }); return Promise.resolve(); },
    });
    const ahead = ({ x, z }) => { const yaw = bot.entity.yaw, dx = x - 8, dz = z - 8; return (-Math.sin(yaw) * dx - Math.cos(yaw) * dz) / Math.hypot(dx, dz) > 0.8; };
    const all = [{ id: 2, type: 'animal', name: 'cow', position: new Vec3(8, 66, 20) }, { id: 3, type: 'object', name: 'item', position: new Vec3(8, 66, 2) },
        { id: 4, type: 'hostile', name: 'zombie', position: new Vec3(8, 66, -12) }];
    // Only what is ahead is among the bot's entities, as the world queries of a bot with a player's screen have it.
    Object.defineProperty(bot, 'entities', { get: () => Object.fromEntries([bot.entity, ...all.filter(entity => ahead(entity.position))].map(entity => [entity.id, entity])) });
    watchLooks(bot, { getScreen: () => screenOf(bot.entity.yaw, bot.entity.pitch, 70) });
    const land = country(() => ({}));
    const round = createRound(bot, () => land.filter(({ tx, tz }) => ahead({ x: tx * 16 + 8, z: tz * 16 + 8 })));
    let since = null;
    const said = await lookAroundCommand(bot, { round, more: at => { since = at; return ['A cave opens 20 blocks south.']; } });
    assert.equal(said, 'Looked around.\nAbout: 1 cow 12 blocks south, 1 zombie 20 blocks north.\n'
        + 'Land: north open land; east open land; south open land; west open land.\nA cave opens 20 blocks south.');
    assert.ok(Date.now() - since < 60_000);
    bot.entity.position = new Vec3(8, 66, 8);
    all.length = 0;
    assert.match(await lookAroundCommand(bot, { round: createRound(bot, () => []) }), /^Looked around\.\nNo animals, mobs or players in view\.$/);
});

test('what stands there is what was seen since the look began', () => {
    const things = [{ name: 'chest', x: 8, y: 66, z: 0, lastSeen: 1000 }, { name: 'bed', x: 20, y: 66, z: 8, lastSeen: 900 }];
    const memory = { things: { list: ({ kinds }) => (kinds.includes('container') ? things : []) } };
    assert.equal(landmarksText(memory, here, 950), 'Standing there: 1 chest 8 blocks north.');
    assert.equal(landmarksText(memory, here, 2000), null);
});
