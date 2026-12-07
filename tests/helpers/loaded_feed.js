// SPDX-License-Identifier: CC0-1.0
// A stand-in for Mindcraft-CE's chunk feed on Bedrock, for the routing head-to-head only: it sends the map
// program every chunk the server sent the bot, as Mindcraft-CE's feed (src/agent/topography/feed.js) does
// on Java. That feed reads a chunk's sections in the shape Java's chunks keep them in, and a Bedrock chunk
// keeps them in another, so on Bedrock it sends nothing the map can use. This one reads each cell through the
// edition seam instead (`sectionSummary`, `readStateId`), and gives the map Java's block names, which are the
// names it knows.
//
// Like the feed it stands in for, it sends the map program's `POST /chunk_raw` form, one 16-block cube a section. It is
// the unfair feed on purpose: the "theirs" contender plays with fair play off and a map of all it loaded.
import { Vec3 } from 'vec3';
import { editionOf } from '../../src/agent/edition/index.js';
import { javaNameOf } from '../../src/utils/mcdata.js';

const SEND_EVERY_MS = 1000;
const PER_REQUEST = 16;  // the map program's limit
const PER_TURN = 32;     // chunks read a turn, so reading never holds the bot up for long

/**
 * Starts sending the bot's loaded chunks to the map.
 * @param {object} options
 * @param {object} options.bot
 * @param {string} options.url - the map program
 * @param {string} options.agent - the name the bot asks the map under
 * @returns {{ stop: () => void, stats: object, pending: () => number }}
 */
export function startLoadedFeed({ bot, url, agent }) {
    const edition = editionOf(bot.registry);
    const dirty = new Set();
    const stats = { sent: 0, requests: 0, failed: 0 };
    const names = new Map();
    const nameOf = stateId => {
        let name = names.get(stateId);
        if (name === undefined) {
            const own = bot.registry.blocksByStateId?.[stateId]?.name ?? 'air';
            const java = javaNameOf(own) ?? own;
            name = java.includes(':') ? java : `minecraft:${java}`;
            names.set(stateId, name);
        }
        return name;
    };
    const isAir = name => name === 'minecraft:air' || name === 'minecraft:cave_air' || name === 'minecraft:void_air';
    const onLoad = point => dirty.add(`${point.x >> 4},${point.z >> 4}`);
    const onUnload = point => dirty.delete(`${point.x >> 4},${point.z >> 4}`);
    const onUpdate = (old, block) => { if (block?.position) dirty.add(`${block.position.x >> 4},${block.position.z >> 4}`); };
    bot.on('chunkColumnLoad', onLoad);
    bot.on('chunkColumnUnload', onUnload);
    bot.on('blockUpdate', onUpdate);
    for (const column of bot.world?.getColumns?.() ?? []) dirty.add(`${Number(column.chunkX)},${Number(column.chunkZ)}`);

    const chunkOf = (cx, cz) => {
        const column = bot.world?.getColumn?.(cx, cz);
        if (!column) return null;
        const minY = column.minY ?? -64, maxY = column.maxY ?? (minY + (column.worldHeight ?? 384));
        const sections = [];
        const pos = new Vec3(0, 0, 0);
        for (let sy = minY >> 4; sy < maxY >> 4; sy++) {
            const summary = edition.sectionSummary(column, sy, minY);
            if (summary?.empty) continue;
            const palette = [], index = new Map();
            const data = Buffer.alloc(4096 * 2);
            let any = false;
            for (let y = 0; y < 16; y++) for (let z = 0; z < 16; z++) for (let x = 0; x < 16; x++) {
                pos.x = x; pos.y = sy * 16 + y; pos.z = z;
                const name = nameOf(edition.readStateId(column, pos));
                let i = index.get(name);
                if (i === undefined) { i = palette.length; palette.push(name); index.set(name, i); }
                if (!isAir(name)) any = true;
                data.writeUInt16LE(i, 2 * (y * 256 + z * 16 + x));
            }
            if (any) sections.push({ y: sy, palette, enc: 'u16', data: data.toString('base64') });
        }
        return { cx, cz, min_y: minY, height: maxY - minY, sections };
    };

    let busy = false;
    const send = async () => {
        if (busy || !dirty.size) return;
        busy = true;
        try {
            const keys = [...dirty].slice(0, PER_TURN);
            for (const key of keys) dirty.delete(key);
            const chunks = keys.map(key => chunkOf(...key.split(',').map(Number))).filter(Boolean);
            for (let i = 0; i < chunks.length; i += PER_REQUEST) {
                const batch = chunks.slice(i, i + PER_REQUEST);
                const body = JSON.stringify({ agent, dimension: 'minecraft:overworld', format: 1, chunks: batch });
                try {
                    const response = await fetch(`${url}/chunk_raw`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, signal: AbortSignal.timeout(10000) });
                    if (!response.ok) throw new Error(`HTTP ${response.status}`);
                    stats.requests++; stats.sent += batch.length;
                } catch {
                    stats.failed++;
                    for (const chunk of batch) dirty.add(`${chunk.cx},${chunk.cz}`);
                }
            }
        } finally { busy = false; }
    };
    const timer = setInterval(() => { send().catch(() => {}); }, SEND_EVERY_MS);
    timer.unref?.();
    return {
        stats,
        // The chunks loaded and not sent yet: a trip waits for none, so the map's routing isn't measured
        // waiting on this stand-in, which reads more slowly than Mindcraft-CE's feed.
        pending: () => dirty.size + (busy ? 1 : 0),
        stop: () => { clearInterval(timer); bot.off('chunkColumnLoad', onLoad); bot.off('chunkColumnUnload', onUnload); bot.off('blockUpdate', onUpdate); },
    };
}
