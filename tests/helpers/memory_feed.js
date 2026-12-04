// SPDX-License-Identifier: CC0-1.0
// A first, rough fair feed for the map program: it sends the map what world memory holds, the blocks the bot
// has seen, instead of every chunk the server sent. For the routing head-to-head only, to see how the map's
// routing does on a fair bot's knowledge before a real feed is designed.
//
// A chunk is sent in the map program's own `POST /chunk_raw` form, one 16-block cube a section, with every
// cell the bot hasn't seen sent as air. So a column the bot saw nothing of has no surface, which the map
// treats as unknown, and a column it saw the top of has the surface it saw. (A cave seen from inside would
// give its ceiling as a surface: one of the things a real feed has to settle.) What changed is noticed by
// watching memory's writes, and sent a couple of seconds later, so a look round sends each chunk once.
import { javaNameOf } from '../../src/utils/mcdata.js';

const SEND_EVERY_MS = 2000;
const PER_REQUEST = 16;      // the map program's limit
const MIN_SECTION = -4, MAX_SECTION = 19; // the overworld: y -64 to 319

/**
 * Starts sending memory's chunks to the map.
 * @param {object} options
 * @param {() => object|null} options.getMemory - the bot's world memory now (it changes with the dimension)
 * @param {string} options.url - the map program
 * @param {string} options.agent - the name the bot asks the map under
 * @param {boolean} [options.translate] - put block names into Java Edition's names first (Bedrock)
 * @returns {{ stop: () => void, stats: object }}
 */
export function startMemoryFeed({ getMemory, url, agent, translate = false }) {
    const dirty = new Set();
    const stats = { sent: 0, requests: 0, failed: 0 };
    let watched = null;
    const watch = memory => {
        if (!memory || memory === watched) return;
        watched = memory;
        const cells = memory.cells;
        for (const method of ['write', 'sawEmpty']) {
            const original = cells[method].bind(cells);
            cells[method] = (x, y, z, ...rest) => { dirty.add(`${x >> 4},${z >> 4}`); return original(x, y, z, ...rest); };
        }
    };
    const javaName = name => {
        if (name === 'air') return 'minecraft:air';
        const java = translate ? (javaNameOf(name) ?? name) : name;
        return java.includes(':') ? java : `minecraft:${java}`;
    };
    const chunkOf = (cells, cx, cz) => {
        const sections = [];
        for (let cy = MIN_SECTION; cy <= MAX_SECTION; cy++) {
            if (!cells.hasCells(cx, cy, cz)) continue;
            const palette = ['minecraft:air'], index = new Map([['minecraft:air', 0]]);
            const data = Buffer.alloc(4096 * 2);
            let any = false;
            cells.eachCell(cx, cy, cz, (x, y, z, name) => {
                const java = javaName(name);
                let i = index.get(java);
                if (i === undefined) { i = palette.length; palette.push(java); index.set(java, i); }
                if (i) any = true;
                data.writeUInt16LE(i, 2 * ((y & 15) * 256 + (z & 15) * 16 + (x & 15)));
            });
            if (any) sections.push({ y: cy, palette, enc: 'u16', data: data.toString('base64') });
        }
        return sections.length ? { cx, cz, min_y: MIN_SECTION * 16, height: (MAX_SECTION - MIN_SECTION + 1) * 16, sections } : null;
    };
    let busy = false;
    const send = async () => {
        const memory = getMemory();
        watch(memory);
        if (busy || !memory || !dirty.size) return;
        busy = true;
        try {
            const keys = [...dirty];
            dirty.clear();
            const chunks = keys.map(key => chunkOf(memory.cells, ...key.split(',').map(Number))).filter(Boolean);
            for (let i = 0; i < chunks.length; i += PER_REQUEST) {
                const body = JSON.stringify({ agent, dimension: 'minecraft:overworld', format: 1, chunks: chunks.slice(i, i + PER_REQUEST) });
                try {
                    const response = await fetch(`${url}/chunk_raw`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, signal: AbortSignal.timeout(10000) });
                    if (!response.ok) throw new Error(`HTTP ${response.status}`);
                    stats.requests++; stats.sent += Math.min(PER_REQUEST, chunks.length - i);
                } catch {
                    stats.failed++;
                    for (const chunk of chunks.slice(i, i + PER_REQUEST)) dirty.add(`${chunk.cx},${chunk.cz}`);
                }
            }
        } finally { busy = false; }
    };
    watch(getMemory());
    const timer = setInterval(() => { send().catch(() => {}); }, SEND_EVERY_MS);
    timer.unref?.();
    return { stats, stop: () => clearInterval(timer), flush: send };
}
