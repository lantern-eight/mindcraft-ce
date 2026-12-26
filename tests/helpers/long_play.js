// SPDX-License-Identifier: CC0-1.0
// What tests/live/long_play.js keeps count of, and the folder it leaves.
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { hostname } from 'node:os';
import path from 'node:path';
import { beganAt } from '../../src/agent/run_log/play.js';
import { listRuns } from '../../src/agent/training/read.js';
import { alive } from './test_servers.js';

// What a request that came back with no price is taken to have cost.
const UNPRICED_USD = 0.01;

/** What a bot has spent over all its starts. Its own count begins again each time its process does. */
export class Spending {
    constructor() { this.before = 0; this.last = 0; }
    /** Takes the bot's usage as its state gives it, and answers with what it has spent in all, in dollars. */
    count(usage) {
        if (usage) {
            const now = (usage.session_cost_usd ?? 0) + UNPRICED_USD * (usage.unpriced_calls ?? 0);
            if (now < this.last) this.before += this.last;
            this.last = now;
        }
        return this.before + this.last;
    }
}

/** Says when a bot has had nothing to do for long enough to be told to go on, or has been away for long enough to be given up. */
export class Idle {
    constructor(waitMs) { this.waitMs = waitMs; this.since = null; }
    /** @param {boolean} busy - whether it has a job, or is there, or can't be told yet. @returns {boolean} whether to tell it now */
    look(busy, now) {
        if (busy || !this.waitMs) { this.since = null; return false; }
        this.since ??= now;
        if (now - this.since < this.waitMs) return false;
        this.since = null;
        return true;
    }
}

const readJson = file => { try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return null; } };

/**
 * A saved world to go on from: a play's folder, for how it ended, or one of the folders in its `saves/`.
 * @returns {{play: object, world: string, bot: string|null, profile: string|null}} the play it is of, and where the world,
 *   the bot's folder and its profile are
 */
export function savedPlay(from) {
    const root = [from, path.join(from, '..', '..')].find(dir => existsSync(path.join(dir, 'play.json')));
    const world = path.join(from, 'world');
    if (!root || !existsSync(world)) throw new Error(`${from} is neither a long play's folder with its world nor one of its saves`);
    const play = readJson(path.join(root, 'play.json')), bot = path.join(from, 'bot'), profile = path.join(root, `profile-${play.name}.json`);
    return { play, world, bot: existsSync(bot) ? bot : null, profile: existsSync(profile) ? profile : null };
}

/** The folder of one play: what it writes there, and the bot's own folder while it plays. */
export class PlayFolder {
    /**
     * @param {string} dir - made if it isn't there
     * @param {object} play - what `play.json` starts with; `name` is the bot's
     */
    constructor(dir, play) {
        this.dir = dir;
        this.bot = path.join('bots', play.name);
        this.traces = path.join('training', play.name);
        this.before = path.join(dir, 'bot-before');
        this.play = { ...play, startedAt: new Date().toISOString(), endedAt: null, ended: null, process: { host: hostname(), pid: process.pid }, runs: [], nudges: [], saves: [] };
        for (const each of existsSync(path.dirname(dir)) ? readdirSync(path.dirname(dir)) : []) {
            const other = readJson(path.join(path.dirname(dir), each, 'play.json'));
            if (other && !other.endedAt && other.name === play.name && other.process?.host === hostname() && alive(other.process.pid)) throw new Error(`${play.name} is playing already, in ${each}. Give this one another name with --name=`);
        }
        mkdirSync(path.join(dir, 'saves'), { recursive: true });
        this.write();
    }

    /** Gives the bot the folder it starts with, and puts away one that is there: a play begins with nothing from outside it. */
    lend(saved = null) {
        if (existsSync(this.bot)) this.move(this.bot, this.before);
        this.lent = true;
        if (saved) cpSync(saved, this.bot, { recursive: true });
    }

    /** Takes the bot's folder into the play, and puts back the one that was there before. A play that never lent one leaves what is there alone. */
    takeBack() {
        if (!this.lent) return;
        if (existsSync(this.bot)) this.move(this.bot, path.join(this.dir, 'bot'));
        if (existsSync(this.before)) this.move(this.before, this.bot);
    }

    // Copied, not renamed: any of these can be a link to another disk.
    move(from, to) {
        cpSync(from, to, { recursive: true });
        rmSync(from, { recursive: true, force: true });
    }

    /**
     * Keeps the world and what the bot knows as they are now.
     * @param {number} minute
     * @param {(dir: string) => Promise<void>} saveWorld
     */
    async save(minute, saveWorld) {
        const name = String(minute).padStart(4, '0'), dir = path.join(this.dir, 'saves', name), part = `${dir}.part`;
        rmSync(part, { recursive: true, force: true });
        mkdirSync(part, { recursive: true });
        try {
            await saveWorld(path.join(part, 'world'));
            // What its process printed is no part of what it knows, and is the most of the folder.
            if (existsSync(this.bot)) cpSync(this.bot, path.join(part, 'bot'), { recursive: true, filter: file => path.basename(file) !== 'output.log' });
            renameSync(part, dir);
        } catch (error) {
            rmSync(part, { recursive: true, force: true }); // half a world is worse than none
            throw error;
        }
        this.play.saves.push({ minute, at: Date.now(), dir: path.join('saves', name) });
        this.write();
        return dir;
    }

    /** Writes `play.json`, with the runs the bot has begun so far. */
    write() {
        const from = Date.parse(this.play.startedAt) - 1000; // a run's folder is named to the second
        this.play.runs = listRuns(this.traces).filter(dir => beganAt(dir) >= from);
        writeFileSync(path.join(this.dir, 'play.json'), `${JSON.stringify(this.play, null, 2)}\n`);
    }

    end(why, spentUsd) {
        Object.assign(this.play, { endedAt: new Date().toISOString(), ended: why, spentUsd });
        this.write();
    }
}
