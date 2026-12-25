import { spawn } from 'child_process';
import { randomUUID } from 'crypto';
import { promises as fs } from 'fs';
import os from 'os';
import path from 'path';

// The providers' speech settings, loaded with their libraries only when a bot speaks through one.
const ttsConfigs = {
    openai: async () => (await import('../models/gpt.js')).TTSConfig,
    google: async () => (await import('../models/gemini.js')).TTSConfig,
};

// Speech/audio players do not need MindServer credentials or provider API keys: strip them from the
// inherited environment. Windows system TTS adds its own MINDCRAFT_TTS_TEXT through `extra`.
export function speechEnvironment(extra = {}, source = process.env) {
    const env = {};
    for (const [key, value] of Object.entries(source)) {
        if (value === undefined) continue;
        if (/^MINDCRAFT_/i.test(key) || /^ANDY_/i.test(key) || /(?:_API_KEY|_API_TOKEN|_AUTH_TOKEN)$/i.test(key)) continue;
        env[key] = value;
    }
    return { ...env, ...extra };
}

async function fetchRemoteAudio(txt, model) {
    async function getModelUrl(prov) {
        if (ttsConfigs[prov]) return (await ttsConfigs[prov]()).baseUrl;
        return 'https://api.openai.com/v1';
    }

    let prov, mdl, voice, url;
    if (typeof model === 'string') {
        [prov, mdl, voice] = model.split('/');
        url = await getModelUrl(prov);
    } else {
        prov = model.api;
        mdl = model.model;
        voice = model.voice;
        url = model.url || await getModelUrl(prov);
    }

    if (!ttsConfigs[prov]) throw new Error(`TTS Provider ${prov} is not supported.`);
    return (await ttsConfigs[prov]()).sendAudioRequest(txt, mdl, voice, url);
}

function cleanSystemTtsText(txt) {
    return txt
        .replace(/\*\*/g, '')
        .replace(/\*/g, '')
        .replace(/`/g, '')
        .replace(/#{1,6}\s*/g, '')
        .replace(/[\r\n]+/g, ' ')
        .trim();
}

function spawnSystemTts(txt) {
    const isWin = process.platform === 'win32';
    const isMac = process.platform === 'darwin';
    const cleanText = cleanSystemTtsText(txt);

    if (isWin) {
        const script = [
            'Add-Type -AssemblyName System.Speech',
            '$s = New-Object System.Speech.Synthesis.SpeechSynthesizer',
            '$s.Rate = 2',
            '$s.Speak($env:MINDCRAFT_TTS_TEXT)',
            '$s.Dispose()'
        ].join('; ');
        return spawn('powershell', ['-NoProfile', '-Command', script], {
            stdio: 'ignore',
            windowsHide: true,
            env: speechEnvironment({ MINDCRAFT_TTS_TEXT: cleanText })
        });
    }

    if (isMac) {
        return spawn('say', ['--', cleanText], { stdio: 'ignore', env: speechEnvironment() });
    }

    return spawn('espeak', ['--', cleanText], { stdio: 'ignore', env: speechEnvironment() });
}

/** A sentence's sound, made by the provider; null for the system's own voice, which makes it as it speaks. */
async function prepareSpeech(text, model) {
    return model === 'system' ? null : await fetchRemoteAudio(text, model);
}

/**
 * Starts the program that says a sentence: the system's own voice, or one that plays the sound the provider made.
 * @returns {Promise<{kill: () => void, ended: Promise<void>}>} `ended` settles when it has stopped, and rejects
 *   when it could not be run
 */
async function playSpeech(text, model, audio) {
    let player, input = null, file = null;
    if (model === 'system') player = spawnSystemTts(text); // model-controlled text never goes into shell source or a command line
    else {
        if (!audio) throw new Error('No audio data ready');
        const data = Buffer.from(audio, 'base64');
        if (process.platform === 'win32') {
            file = path.join(os.tmpdir(), `tts_${randomUUID()}.mp3`);
            await fs.writeFile(file, data);
            player = spawn('ffplay', ['-nodisp', '-autoexit', '-loglevel', 'quiet', file], {
                stdio: 'ignore', windowsHide: true, env: speechEnvironment()
            });
        } else {
            player = spawn('ffplay', ['-nodisp', '-autoexit', 'pipe:0'], {
                stdio: ['pipe', 'ignore', 'ignore'], env: speechEnvironment()
            });
            input = data;
        }
    }
    const ended = new Promise((resolve, reject) => {
        player.on('error', reject);
        player.on('exit', resolve);
        if (input) {
            // a player that is stopped closes its input under us
            player.stdin.on('error', () => player.kill());
            player.stdin.end(input);
        }
    }).finally(async () => {
        if (file) await fs.unlink(file).catch(() => {}); // best-effort cleanup after playback
    });
    return { kill: () => player.kill(), ended };
}

// A line that is still waiting after this long is about something that has passed.
const STALE_MS = 10000;
// How many lines may wait behind the one being said.
const MAX_WAITING = 3;

const sentenceBreaks = new Intl.Segmenter(undefined, { granularity: 'sentence' });
const SHORT = 12;

/** A text's sentences, each to be said as one piece. A short one ("Okay!") is said with the next. */
export function sentencesOf(text) {
    const sentences = [];
    let open = '';
    for (const { segment } of sentenceBreaks.segment(text)) {
        open += segment;
        if (open.trim().length < SHORT) continue;
        sentences.push(open.trim());
        open = '';
    }
    if (open.trim()) sentences.push(open.trim());
    return sentences;
}

/**
 * Says lines one after another. A provider's voice says a line sentence by sentence, with the next one made ready
 * while one is being said: the first is heard as soon as it is made, and not once the whole line is. Speech keeps
 * up with the bot: a line that waited too long is dropped, and so are the oldest of too many waiting.
 * `prepare(text, model)` makes a sentence's sound, and `play(text, model, sound)` says it.
 */
export class Speaker {
    constructor({ prepare = prepareSpeech, play = playSpeech, now = Date.now } = {}) {
        this.prepare = prepare;
        this.play = play;
        this.now = now;
        this.lines = [];      // waiting: { sentences, model, at }, oldest first
        this.speaking = null; // the run that is speaking, or null
        this.player = null;   // what is saying a sentence now
    }

    /** Has a line said after those before it. */
    say(text, model = 'system') {
        text = String(text ?? '').trim();
        if (!text) return;
        const sentences = model === 'system' ? [text] : sentencesOf(text); // the system's voice needs no making ready
        this.lines.push({ sentences, model, at: this.now() });
        while (this.lines.length > MAX_WAITING) this.lines.shift();
        if (!this.speaking) void this.run();
    }

    /** Stops what is being said, and drops what waits. */
    hush() {
        this.lines.length = 0;
        this.speaking = null;
        const player = this.player;
        this.player = null;
        try { player?.kill(); } catch (error) { console.error('[TTS] could not stop', error); }
    }

    /** The next sentence to say with its sound on the way, or null. The line it is of leaves the waiting ones. */
    next(run) {
        while (!run.sentences.length) {
            const line = this.lines.shift();
            if (!line) return null;
            if (this.now() - line.at > STALE_MS) continue;
            run.sentences = [...line.sentences];
            run.model = line.model;
        }
        const text = run.sentences.shift(), model = run.model;
        const sound = Promise.resolve().then(() => this.prepare(text, model));
        sound.catch(() => {}); // told where it is waited for
        return { text, model, sound };
    }

    async run() {
        // a hush ends this run by taking its place, wherever it is waiting
        const run = this.speaking = { sentences: [], model: null };
        const mine = () => this.speaking === run;
        let ready = this.next(run);
        while (ready && mine()) {
            const sentence = ready;
            ready = this.next(run);
            try {
                const sound = await sentence.sound;
                if (!mine()) return;
                const player = await this.play(sentence.text, sentence.model, sound);
                if (!mine()) player.kill();
                else this.player = player;
                await player.ended;
            } catch (error) {
                console.error('[TTS]', error?.message ?? error);
            }
            if (!mine()) return;
            this.player = null;
            ready ??= this.next(run);
        }
        if (mine()) this.speaking = null;
    }
}

const speaker = new Speaker();

/** Says a line aloud, with a profile's `speak_model` or the system's own voice. */
export const speak = (text, speak_model) => speaker.say(text, speak_model || 'system');

/** Stops what the bot is saying aloud, and drops what it had yet to say. */
export const hush = () => speaker.hush();
