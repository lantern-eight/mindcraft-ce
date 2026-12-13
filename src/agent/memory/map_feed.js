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
// memory knows something of, for as long as the server has them loaded round the bot.
//
// Mindcraft-CE's feed (topography/feed.js) takes its chunks from a source: what a column holds, which columns
// there are, and a signal when one is added, changed or dropped. Its queue, batching, retries and dimension
// handling stay as they are; `MemoryColumns` is that source, answered from world memory.
//
// With fair play off the map gets Mindcraft-CE's own feed, as it would without this fork. That feed reads chunks in
// the shape Java Edition keeps them, so on Bedrock Edition the map is fed from world memory whatever fair play is
// set to. With world memory off nothing is sent then: under fair play there is nothing the bot could fairly tell
// the map, and on Bedrock nothing the map could read.
import settings from '../settings.js';
import { Feed } from '../topography/feed.js';
import { javaNameOf } from '../../utils/mcdata.js';
import { storeOf } from './handle.js';

const TICK_MS = 1000;
const RESYNC_RADIUS = 12;   // chunks round the bot whose memory is sent again on a spawn or a new dimension
const AIR = 'minecraft:air';

/**
 * Where the map's feed takes its chunks from, for an agent: on Java Edition with fair play off, the agent's own
 * `feedSource` (null for the columns the server sent, Mindcraft-CE's default); otherwise world memory, whatever
 * source the agent was given. Chosen when the bot is made, before anything loads, so that the server's chunks are
 * never sent under fair play.
 * @param {object} agent
 * @param {object} [options]
 * @param {() => object|null} [options.getMemory] - the bot's world memory now (a new one in each dimension)
 * @returns {object|null} a chunk source as `Feed` takes it
 */
export function mapSourceFor(agent, { getMemory = () => storeOf(agent) } = {}) {
    const config = { ...settings, ...(agent?.prompter?.profile ?? {}) };
    const stock = (config.fair_play ?? 'off') === 'off' && config.minecraft_edition !== 'bedrock';
    return stock ? agent?.feedSource ?? null : new MemoryColumns({ getMemory });
}

/**
 * The map's feed for an agent, on the source `mapSourceFor` picks: the feed an agent makes, for scripts that make
 * one themselves.
 * @param {object} agent
 * @param {object} [options] - passed to the feed, and `getMemory` to `mapSourceFor`
 */
export function feedFor(agent, { getMemory, ...options } = {}) {
    return new Feed(agent, { ...options, source: mapSourceFor(agent, { getMemory }) });
}

/** A chunk name in the map's spelling: Java Edition's, with its namespace. */
function mapName(name) {
    if (name === 'air') return AIR;
    const java = javaNameOf(name) ?? name;
    return java.includes(':') ? java : `minecraft:${java}`;
}

/**
 * The map feed's chunk source under fair play: world memory. It holds the columns memory knows something of round
 * the bot, and a column as the map gets it is what memory holds there, every cell never seen sent as air. Only
 * where the server's chunks are is used here, never what is in them: a column that unloads round the bot is
 * dropped.
 */
export class MemoryColumns {
    /**
     * @param {object} options
     * @param {() => object|null} options.getMemory - the bot's world memory now (a new one in each dimension)
     */
    constructor({ getMemory }) {
        this.getMemory = getMemory;
        this.bot = null;
        this.signal = null;
        this.held = new Set();   // "cx,cz": the columns the feed has been told of
        this.fresh = new Set();  // "cx,cz": columns memory first learned of since the last tick
        this.watched = null;     // the memory whose changes are followed
        this.unwatchMemory = null;
        this.rescanDue = false;
        this.unwatch = null;
    }

    /**
     * Follows the bot's memory once a second, and the server's unloads, and signals the feed. A new memory (a new
     * dimension) or a respawn sends memory round the bot afresh.
     */
    watch(bot, signal) {
        this.unwatch?.();
        this.bot = bot;
        this.signal = signal;
        this.held.clear();
        this.fresh.clear();
        this.watched = null;
        this.rescanDue = true;
        const onUnload = point => {
            try {
                const cx = Math.floor(point.x / 16), cz = Math.floor(point.z / 16);
                this.fresh.delete(`${cx},${cz}`);
                if (this.held.delete(`${cx},${cz}`)) signal('dropped', cx, cz);
            } catch { /* never throw from an event */ }
        };
        const onRespawn = () => {
            this.held.clear();
            this.fresh.clear();
            this.rescanDue = true;
        };
        bot.on('chunkColumnUnload', onUnload);
        bot.on('respawn', onRespawn);
        const timer = setInterval(() => {
            try { this.follow(); } catch { /* never throw */ }
        }, TICK_MS);
        timer.unref?.();
        const unwatch = () => {
            clearInterval(timer);
            bot.removeListener('chunkColumnUnload', onUnload);
            bot.removeListener('respawn', onRespawn);
            this.unwatchMemory?.();
            this.unwatchMemory = null;
            this.watched = null;
            this.held.clear();
            this.fresh.clear();
            if (this.unwatch === unwatch) {
                this.unwatch = null;
                this.bot = null;
                this.signal = null;
            }
        };
        this.unwatch = unwatch;
        return unwatch;
    }

    /**
     * One tick: follows the memory that is open now, sends memory round the bot when that is due, and tells the
     * feed of the columns memory first learned of since the last tick. Those wait a tick so a column the bot is
     * still looking over goes to the map as one, not cell by cell.
     */
    follow() {
        if (!this.bot || !this.signal) return;
        const memory = this.getMemory();
        if (memory !== this.watched) {
            this.unwatchMemory?.();
            this.watched = memory;
            this.unwatchMemory = memory?.cells?.onChange?.((cx, cz) => this._changed(cx, cz)) ?? null;
            this.held.clear();
            this.fresh.clear();
            this.rescanDue = true;
        }
        if (!memory) return;
        if (this.rescanDue) {
            this.rescanDue = false;
            this._rescan(memory);
        }
        const fresh = [...this.fresh];
        this.fresh.clear();
        for (const key of fresh) this._hold(key);
    }

    /** Every column round the bot that memory knows anything of, nearest first. */
    _rescan(memory) {
        const here = this.bot?.entity?.position;
        if (!here) { this.rescanDue = true; return; }
        const cx0 = Math.floor(here.x / 16), cz0 = Math.floor(here.z / 16);
        const known = [];
        for (let dx = -RESYNC_RADIUS; dx <= RESYNC_RADIUS; dx++) {
            for (let dz = -RESYNC_RADIUS; dz <= RESYNC_RADIUS; dz++) {
                if (this._knows(memory, cx0 + dx, cz0 + dz)) known.push([dx * dx + dz * dz, `${cx0 + dx},${cz0 + dz}`]);
            }
        }
        known.sort((a, b) => a[0] - b[0]);
        for (const [, key] of known) this._hold(key);
    }

    _hold(key) {
        if (this.held.has(key)) return;
        this.held.add(key);
        const [cx, cz] = key.split(',').map(Number);
        this.signal?.('added', cx, cz);
    }

    /** What memory holds of a column changed: the feed sends it again, or hears of it for the first time. */
    _changed(cx, cz) {
        const key = `${cx},${cz}`;
        if (this.held.has(key)) this.signal?.('changed', cx, cz);
        else this.fresh.add(key);
    }

    /** The bot's sections, lowest first, as chunk-section numbers. */
    _sections(bot) {
        const minY = bot?.game?.minY ?? -64;
        const height = bot?.game?.height ?? 384;
        return { first: minY >> 4, last: (minY + height - 1) >> 4, minY, height };
    }

    _knows(memory, cx, cz) {
        const { first, last } = this._sections(this.bot);
        for (let cy = first; cy <= last; cy++) if (memory.cells.hasCells(cx, cy, cz)) return true;
        return false;
    }

    /** The columns the feed has been told of, as [cx, cz] pairs. */
    columns() {
        return [...this.held].map(key => key.split(',').map(Number));
    }

    /** One column as the map takes it (`POST /chunk_raw`), from what memory holds; null when it holds nothing there. */
    serialize(bot, cx, cz) {
        const memory = this.getMemory();
        if (!memory) return null;
        const { first, last, minY, height } = this._sections(bot);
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
        return { cx, cz, min_y: minY, height, sections };
    }
}
