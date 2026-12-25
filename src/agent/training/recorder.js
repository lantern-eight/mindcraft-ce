// SPDX-License-Identifier: CC0-1.0
// Writes one run's training trace: the folder that one run of one agent process records into.
//
// The folder holds a small manifest, three logs that only ever grow (model calls, events, typed decisions),
// and a blob store for anything large or repeated. docs/training-traces.md gives every field. What this file
// guarantees, whatever the callers do:
//
// - A written line is never changed. A log gains whole lines, one JSON object each, written in one call, so
//   a process that dies loses at most the line it was writing.
// - Recording can never break the game. No method here throws: the first failed write warns once and
//   recording stops for the rest of the run.
// - No API key is written. Every string on its way to disk has each known secret replaced by `[secret]`.
//   Nothing else is changed: names and chat stay as they were, for an export to scrub.
// - A run stops growing at its size cap, and its manifest says so (`truncated`).
import { appendFileSync, existsSync, mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { createHash, randomBytes } from 'node:crypto';
import path from 'node:path';

/**
 * The trace format's version. A reader ignores fields it doesn't know, so adding a field keeps this number. 2: the
 * manifest's `fork.line` says which release line made the run: `main`, or `framework` for the line that ended with
 * 3.0.0, since each recorded in its own way and a version number alone does not say which it is from.
 */
export const SCHEMA = 2;

/** What a secret is written as. */
export const SECRET = '[secret]';

// The manifest is rewritten whole. Its running counts change with every line, so a rewrite for the counts
// alone waits until this long after the previous one. Anything else (a new endpoint, the end of the run)
// is written at once.
const MANIFEST_INTERVAL_MS = 5000;

/**
 * A run's ID, which is its folder's name: the UTC time it started and four random hex digits, as
 * `YYYYMMDD-HHMMSS-xxxx`. Folders sort by start time, and two bots started in the same second differ.
 * @param {number} [now] - milliseconds since the epoch
 * @param {string} [random] - the four hex digits
 */
export function runId(now = Date.now(), random = randomBytes(2).toString('hex')) {
    const iso = new Date(now).toISOString();
    return `${iso.slice(0, 10).replaceAll('-', '')}-${iso.slice(11, 19).replaceAll(':', '')}-${random}`;
}

/**
 * Makes the function that takes secrets out of text. Each secret is looked for as it is and as JSON writes
 * it, since most text is checked after it has been made into a JSON line. Values shorter than 8 characters
 * are left alone: a short value is no key, and replacing it would eat ordinary words.
 * @param {string[]} secrets
 * @returns {(text: string) => string}
 */
export function scrubber(secrets = []) {
    const values = new Set();
    for (const secret of secrets) {
        if (typeof secret !== 'string' || secret.length < 8) continue;
        values.add(secret);
        values.add(JSON.stringify(secret).slice(1, -1));
    }
    // Longest first, so a secret that contains another is replaced whole.
    const ordered = [...values].sort((a, b) => b.length - a.length);
    if (!ordered.length) return text => text;
    return text => {
        for (const value of ordered) if (text.includes(value)) text = text.replaceAll(value, SECRET);
        return text;
    };
}

// Field names that hold a credential, in a settings or profile snapshot.
const SECRET_FIELD = /key|token|secret|password|authorization/i;
// The login in an address: what stands between `://` and `@`.
const ADDRESS_LOGIN = /\b([a-z][a-z0-9+.-]*:\/\/)[^\/\s@"']+@/gi;

/**
 * A copy of a settings or profile object with every credential field's value replaced, at any depth. A
 * snapshot is for knowing how a run was set up; what its keys were is nobody's business.
 * @param {*} value
 */
export function withoutSecretFields(value) {
    if (Array.isArray(value)) return value.map(withoutSecretFields);
    // An address can carry a login (`https://name:password@host`), under any field name.
    if (typeof value === 'string') return value.replace(ADDRESS_LOGIN, `$1${SECRET}@`);
    if (!value || typeof value !== 'object') return value;
    const copy = {};
    for (const [name, inner] of Object.entries(value)) {
        // Under a credential's name, a text or anything that could hold one (a list of keys, say) goes whole.
        // A number or a switch under such a name (`max_tokens`) is a setting and stays.
        const holdsSecret = (typeof inner === 'string' && inner) || (inner && typeof inner === 'object');
        copy[name] = SECRET_FIELD.test(name) && holdsSecret ? SECRET : withoutSecretFields(inner);
    }
    return copy;
}

export class TraceRecorder {
    /**
     * @param {object} options
     * @param {string} options.root - the folder that holds run folders (`training/<bot>`)
     * @param {string} options.botName
     * @param {string} [options.id] - the run's ID; made from the clock when not given
     * @param {() => number} [options.now]
     * @param {string[]} [options.secrets] - values never to write
     * @param {number} [options.maxRunMb] - the size at which recording stops
     * @param {(message: string) => void} [options.warn]
     */
    constructor({ root, botName, id = null, now = Date.now, secrets = [], maxRunMb = 500, warn = console.warn }) {
        this.now = now;
        this.id = id || runId(now());
        this.dir = path.join(root, this.id);
        this.blobDir = path.join(this.dir, 'blobs');
        this.secrets = new Set();
        this.hide(secrets);
        this.maxBytes = (Number.isFinite(maxRunMb) && maxRunMb > 0 ? maxRunMb : 500) * 1024 * 1024;
        this.warn = warn;
        // True once nothing more is recorded: the run ended, hit its size cap, or a write failed.
        this.stopped = true;
        this.failed = false;
        this.seq = 0;
        this.callCount = 0;
        this.decisionCount = 0;
        this.bytes = 0;
        this.blobs = new Set();
        this.endpoints = new Map();
        this.manifestWrittenAt = -Infinity;
        this.manifestDirty = false;
        this.manifest = {
            schema: SCHEMA, runId: this.id, botName, startedAt: new Date(now()).toISOString(),
            endpoints: [], trainingUse: 'not_allowed', players: [],
            calls: 0, decisions: 0, events: 0, bytes: 0, truncated: false,
        };
    }

    /** Has these values left out of everything written from now on, with those left out already. */
    hide(secrets) {
        for (const secret of secrets) this.secrets.add(secret);
        this.scrub = scrubber([...this.secrets]);
    }

    /**
     * Makes the run's folder and writes its first manifest. Nothing is recorded before this.
     * @param {object} [fields] - what else the manifest starts with (the fork's version, the mode, …)
     * @returns {boolean} whether the run is recording
     */
    open(fields = {}) {
        return this.guard(() => {
            mkdirSync(this.blobDir, { recursive: true });
            this.stopped = false;
            Object.assign(this.manifest, fields);
            this.writeManifest();
            return true;
        }) === true;
    }

    /** Whether a record given now would be written. */
    get recording() { return !this.stopped; }

    /**
     * Stores something once and returns the name to refer to it by: its file's name in `blobs/`, which is the
     * SHA-256 of its bytes and an extension. The same content given twice is stored once.
     * @param {string|Buffer|object} content - text, bytes, or a value stored as JSON
     * @param {string} [ext] - the extension, without the dot; `txt` for text and `json` for a value when not given
     * @returns {string|null} the blob's name, or null when it was not stored
     */
    blob(content, ext = null) {
        if (this.stopped || content == null) return null;
        return this.guard(() => {
            let bytes;
            if (Buffer.isBuffer(content)) bytes = content;
            else if (typeof content === 'string') bytes = Buffer.from(this.scrub(content), 'utf8');
            else { bytes = Buffer.from(this.scrub(JSON.stringify(content)), 'utf8'); ext ??= 'json'; }
            const name = `${createHash('sha256').update(bytes).digest('hex')}.${ext || 'txt'}`;
            if (this.blobs.has(name)) return name;
            const file = path.join(this.blobDir, name);
            if (!existsSync(file)) {
                if (!this.room(bytes.length)) return null;
                writeFileSync(file, bytes);
                this.bytes += bytes.length;
            }
            this.blobs.add(name);
            return name;
        }) ?? null;
    }

    /**
     * Writes one event and returns its number. Events are numbered from 1 in the order they are written; a
     * model call says which numbers happened while it was out.
     * @param {string} type
     * @param {object} [fields]
     * @returns {number} the event's `seq`, or the last one written when this one was not
     */
    event(type, fields = {}) {
        if (this.stopped) return this.seq;
        this.guard(() => {
            const record = { seq: this.seq + 1, ts: this.now(), type, ...fields };
            if (!this.append('events.jsonl', record)) return;
            this.seq = record.seq;
            this.manifest.events = this.seq;
            this.touch();
        });
        return this.seq;
    }

    /** The ID for the next model call: `c1`, `c2`, … in the order calls are sent. */
    nextCallId() { return `c${++this.callCount}`; }

    /** The ID for the next typed decision: `d1`, `d2`, … */
    nextDecisionId() { return `d${++this.decisionCount}`; }

    /**
     * Writes one model call. A call is written when it ends, so the lines of two calls that overlapped are in
     * the order they ended; their IDs give the order they were sent.
     * @param {object} record
     */
    call(record) {
        if (this.stopped) return;
        this.guard(() => {
            if (!this.append('calls.jsonl', record)) return;
            this.manifest.calls++;
            this.touch();
        });
    }

    /** Writes one typed decision. */
    decision(record) {
        if (this.stopped) return;
        this.guard(() => {
            if (!this.append('decisions.jsonl', record)) return;
            this.manifest.decisions++;
            this.touch();
        });
    }

    /**
     * Notes that a model endpoint made a call in this run. The first time one is seen it goes in the
     * manifest, and the run's own `trainingUse` is worked out again: `allowed` only while every endpoint
     * that made a call is `allowed`.
     * @param {{role: string, provider: string, model: string, host: string, trainingUse: string, rule: string|null}} endpoint
     */
    endpoint(endpoint) {
        if (this.stopped) return;
        const key = [endpoint.role, endpoint.provider, endpoint.model, endpoint.host].join('|');
        if (this.endpoints.has(key)) return;
        this.endpoints.set(key, endpoint);
        this.guard(() => {
            this.manifest.endpoints.push(endpoint);
            this.manifest.trainingUse = this.manifest.endpoints.every(e => e.trainingUse === 'allowed') ? 'allowed' : 'not_allowed';
            this.writeManifest();
        });
    }

    /** Notes a player's name, which an export needs in order to take names out. */
    player(name) {
        if (this.stopped || typeof name !== 'string' || !name || this.manifest.players.includes(name)) return;
        this.guard(() => { this.manifest.players.push(name); this.writeManifest(); });
    }

    /** Sets manifest fields that were not known when the run opened (the game's version, say). */
    update(fields) {
        if (this.stopped) return;
        this.guard(() => { Object.assign(this.manifest, fields); this.writeManifest(); });
    }

    /**
     * Ends the run: a last event, and the manifest's `endedAt`. A manifest without `endedAt` is a run
     * whose process died. A run that already stopped (its cap, or a failed write) still gets its
     * `endedAt` when the disk allows.
     * @param {string} [reason]
     */
    end(reason = '') {
        if (this.ended) return;
        this.ended = true;
        if (!this.stopped) this.event('run_end', { reason });
        if (this.failed) return;
        this.stopped = true;
        try {
            this.manifest.endedAt = new Date(this.now()).toISOString();
            this.writeManifest();
        } catch { /* The disk is gone or full; the run is over either way. */ }
    }

    // Appends one record to a log as one line. False when the size cap stopped it.
    append(file, record) {
        const line = this.scrub(JSON.stringify(record)) + '\n';
        const size = Buffer.byteLength(line);
        if (!this.room(size)) return false;
        appendFileSync(path.join(this.dir, file), line);
        this.bytes += size;
        return true;
    }

    // Whether `size` more bytes fit under the cap. When they don't, recording stops and the manifest says so.
    room(size) {
        if (this.bytes + size <= this.maxBytes) return true;
        this.manifest.truncated = true;
        this.stopped = true;
        this.writeManifest();
        this.warn(`[training] ${this.manifest.botName}: this run's trace reached its size cap; recording stopped.`);
        return false;
    }

    // Writes the manifest if its counts have waited long enough.
    touch() {
        this.manifestDirty = true;
        if (this.now() - this.manifestWrittenAt >= MANIFEST_INTERVAL_MS) this.writeManifest();
    }

    // Rewrites the manifest whole, through a temporary file, so a reader never sees half of one.
    writeManifest() {
        this.manifest.bytes = this.bytes;
        const file = path.join(this.dir, 'manifest.json');
        const temporary = `${file}.${process.pid}.tmp`;
        writeFileSync(temporary, this.scrub(JSON.stringify(this.manifest, null, 2)) + '\n');
        renameSync(temporary, file);
        this.manifestWrittenAt = this.now();
        this.manifestDirty = false;
    }

    // Runs a write. A failure warns once and stops recording; it never reaches the caller.
    guard(write) {
        try { return write(); }
        catch (error) {
            if (!this.failed) this.warn(`[training] ${this.manifest.botName}: recording stopped: ${error?.message || error}`);
            this.failed = true;
            this.stopped = true;
            return undefined;
        }
    }
}
