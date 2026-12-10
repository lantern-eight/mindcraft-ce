// SPDX-License-Identifier: CC0-1.0
// What the map service (Cartography, src/agent/topography/) is told of the land, under fair play.
//
// Mindcraft-CE's feed sends the map every chunk the server sends the bot, underground and behind walls too, so
// with it the map, and the terrain block and map commands built on it, would know what no player could. Under
// fair play the map is fed from world memory instead: what the bot has seen, and nothing else. A column is sent
// when the bot first remembers something in it and again whenever what it remembers there changes.
//
// The map takes a chunk as its blocks, and the top block of a column that isn't air as its ground. A cell the bot
// never saw goes to it as air, so the map knows a column only as high as the bot saw it, and a column it saw
// nothing of not at all. Block names go in Java Edition's spelling, which the map reads, on either edition.
//
// The map also keeps a list of the chunks the bot has "seen", which it answers for. Here those are the columns
// this feed has sent, for as long as the server has them loaded round the bot.
//
// With fair play off the map gets Mindcraft-CE's own feed, as it would without this fork. That feed reads chunks in
// the shape Java Edition keeps them, so on Bedrock Edition the map is fed from world memory whatever fair play is
// set to. With world memory off nothing is sent then: under fair play there is nothing the bot could fairly tell
// the map, and on Bedrock nothing the map could read.
import settings from '../settings.js';
import { Feed } from '../topography/feed.js';
import { javaNameOf } from '../../utils/mcdata.js';

const TICK_MS = 1000;
const RESYNC_RADIUS = 12;   // chunks round the bot whose memory is sent again on a spawn or a new dimension
const AIR = 'minecraft:air';
const RESEND_AFTER_MS = 5000; // the stock feed's wait before it sends a chunk again

/**
 * The map's feed for an agent: Mindcraft-CE's on Java Edition with fair play off (from the agent's `feedSource`
 * when one is set), and one fed from world memory otherwise. Chosen when the bot is made, before anything loads, so that the stock feed never sends a chunk under
 * fair play.
 * @param {object} agent
 * @param {object} [options] - passed to the feed (tests)
 */
export function feedFor(agent, options = {}) {
    const config = { ...settings, ...(agent?.prompter?.profile ?? {}) };
    const stock = (config.fair_play ?? 'off') === 'off' && config.minecraft_edition !== 'bedrock';
    return stock ? new Feed(agent, { source: agent?.feedSource ?? null, ...options }) : new MemoryFeed(agent, options);
}

/** A chunk name in the map's spelling: Java Edition's, with its namespace. */
function mapName(name) {
    if (name === 'air') return AIR;
    const java = javaNameOf(name) ?? name;
    return java.includes(':') ? java : `minecraft:${java}`;
}

/**
 * The feed from world memory. It keeps Mindcraft-CE's queue, batching, retries and dimension handling, and
 * replaces what a chunk is read from, when it is sent, and what the seen list holds.
 */
export class MemoryFeed extends Feed {
    /**
     * @param {object} agent
     * @param {object} [options]
     * @param {() => object|null} [options.getMemory] - the bot's world memory now (a new one in each dimension)
     */
    constructor(agent, { getMemory = () => agent?.worldMemory?.memory ?? null, ...options } = {}) {
        super(agent, options);
        this.getMemory = getMemory;
        this.watched = null;
        this.unwatch = null;
        this.listed = new Map(); // "cx,cz" -> dimension: the columns sent from memory that are loaded round the bot
    }

    attach(bot, seen = null) {
        this.stop();
        this.bot = bot;
        if (seen) this.seen = seen;
        if (!this.seen) throw new Error('Feed needs a SeenReporter');
        // The seen list is asked for the bot's columns now and then, and given the columns this feed has sent
        // in place of the ones the server sent.
        this.seen.attach(listedOnly(bot, () => this._listedColumns()), { chunkEvents: false });
        if (!this.enabled()) return;
        // Only where the server's chunks are is used here, never what is in them: a column the bot can no
        // longer have in view leaves the seen list.
        bot.on('chunkColumnUnload', point => {
            if (this.bot !== bot) return;
            try {
                const cx = Math.floor(point.x / 16), cz = Math.floor(point.z / 16);
                const dimension = this.listed.get(`${cx},${cz}`);
                if (!dimension) return;
                this.listed.delete(`${cx},${cz}`);
                this.seen.removeChunk(cx, cz, dimension);
            } catch { /* never throw from an event */ }
        });
        bot.on('respawn', () => {
            if (this.bot !== bot) return;
            try { this._dropStale(); } catch { /* never throw from an event */ }
            this.listed.clear();
            this.resync = true;
            this._resyncSoon();
        });
        bot.on('end', () => {
            if (this.bot !== bot) return;
            this.stop();
        });
        this.timer = setInterval(() => {
            try { this._watch(); this._tick(); } catch { /* never throw */ }
        }, TICK_MS);
        this.timer.unref?.();
        this.resync = true;
        this._resyncSoon();
    }

    stop() {
        super.stop();
        this.unwatch?.();
        this.unwatch = null;
        this.watched = null;
        this.listed?.clear();
    }

    /**
     * The stock feed lets a chunk go again only some seconds after it was last sent, as the column it sends then
     * is the live one. Memory changes in between would be lost, so such a change waits and goes after.
     */
    _enqueue(cx, cz, dimension) {
        if (this.now() - (this.lastSent.get(`${dimension}|${cx},${cz}`) ?? -Infinity) < RESEND_AFTER_MS) {
            this._markDirty(cx, cz, dimension);
            return;
        }
        super._enqueue(cx, cz, dimension);
    }

    /** Follows the memory that is open now: a new dimension opens another, which is sent round the bot afresh. */
    _watch() {
        const memory = this.getMemory();
        if (memory === this.watched) return;
        this.unwatch?.();
        this.watched = memory;
        this.unwatch = memory?.cells?.onChange?.((cx, cz) => this._markDirty(cx, cz, this.currentDimension())) ?? null;
        if (memory) this._resync();
    }

    /** Queues every column round the bot that memory knows anything of, nearest first. */
    _resync() {
        if (!this.enabled()) return;
        this.resync = true;
        this._dropStale();
        const memory = this.getMemory();
        const dimension = this.currentDimension();
        const here = this.bot?.entity?.position;
        if (memory && memory !== this.watched) { this._watch(); return; } // _watch comes back here
        if (!memory || !dimension || !here) return;
        const cx0 = Math.floor(here.x / 16), cz0 = Math.floor(here.z / 16);
        const known = [];
        for (let dx = -RESYNC_RADIUS; dx <= RESYNC_RADIUS; dx++) {
            for (let dz = -RESYNC_RADIUS; dz <= RESYNC_RADIUS; dz++) {
                if (this._knows(memory, cx0 + dx, cz0 + dz)) known.push([dx * dx + dz * dz, cx0 + dx, cz0 + dz]);
            }
        }
        known.sort((a, b) => a[0] - b[0]);
        for (const [, cx, cz] of known) this._enqueue(cx, cz, dimension);
        this.seen?._heartbeat?.().catch?.(() => {});
        this._pump();
    }

    /** The bot's sections, lowest first, as chunk-section numbers. */
    _sections() {
        const minY = this.bot?.game?.minY ?? -64;
        const height = this.bot?.game?.height ?? 384;
        return { first: minY >> 4, last: (minY + height - 1) >> 4, minY, height };
    }

    _knows(memory, cx, cz) {
        const { first, last } = this._sections();
        for (let cy = first; cy <= last; cy++) if (memory.cells.hasCells(cx, cy, cz)) return true;
        return false;
    }

    _listedColumns() {
        const dimension = this.currentDimension();
        return [...this.listed].filter(([, dim]) => dim === dimension).map(([key]) => {
            const [chunkX, chunkZ] = key.split(',').map(Number);
            return { chunkX, chunkZ };
        });
    }

    /** One column as the map takes it (`POST /chunk_raw`), from what memory holds; null when it holds nothing there. */
    serialize(cx, cz) {
        const memory = this.getMemory();
        if (!memory) return null;
        const { first, last, minY, height } = this._sections();
        const sections = [];
        for (let cy = first; cy <= last; cy++) {
            if (!memory.cells.hasCells(cx, cy, cz)) continue;
            const palette = [AIR];
            const index = new Map([[AIR, 0]]);
            const data = Buffer.alloc(4096 * 2);
            let any = false;
            memory.cells.eachCell(cx, cy, cz, (x, y, z, name) => {
                const block = mapName(name);
                let i = index.get(block);
                if (i === undefined) { i = palette.length; palette.push(block); index.set(block, i); }
                if (i) any = true;
                data.writeUInt16LE(i, 2 * ((y & 15) * 256 + (z & 15) * 16 + (x & 15)));
            });
            if (any) sections.push({ y: cy, palette, enc: 'u16', data: data.toString('base64') });
        }
        if (!sections.length) return null;
        const dimension = this.currentDimension();
        if (dimension && !this.listed.has(`${cx},${cz}`)) {
            this.listed.set(`${cx},${cz}`, dimension);
            this.seen?.addChunk(cx, cz, dimension);
        }
        return { cx, cz, min_y: minY, height, sections };
    }
}

/**
 * The bot as the seen list sees it: itself, except that its world's columns are `columns()`. The list only asks
 * which columns there are; it reads nothing in them.
 */
function listedOnly(bot, columns) {
    const world = { getColumns: () => columns() };
    return new Proxy(bot, {
        get(target, key) {
            if (key === 'world') return world;
            const value = target[key];
            return typeof value === 'function' ? value.bind(target) : value;
        },
    });
}
