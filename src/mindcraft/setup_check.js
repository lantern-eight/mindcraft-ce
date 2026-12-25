// SPDX-License-Identifier: CC0-1.0
// What still keeps a bot from playing as its settings say, each with what to do about it: a key that is missing, a
// model server or a game server that doesn't answer, vision or a limit that can't work as it is set. It is written to
// the log as Mindcraft starts, and shown at the top of the MindServer page (docs/mindserver-page.md).
//
// Looking costs nothing: no model is asked anything. Trying a model for real is model_test.js.
import { createSocket } from 'node:dgram';
import { readFileSync } from 'node:fs';
import { selectAPI } from '../models/_model_map.js';
import { hasCamera } from '../agent/vision/vision_settings.js';
import { serverInfo } from './mcserver.js';

/** The key each provider asks for (src/models/), by the name in keys.json. One that needs none is not here. */
export const PROVIDER_KEYS = {
    openai: 'OPENAI_API_KEY', azure: 'OPENAI_API_KEY', anthropic: 'ANTHROPIC_API_KEY', google: 'GEMINI_API_KEY', xai: 'XAI_API_KEY',
    mistral: 'MISTRAL_API_KEY', deepseek: 'DEEPSEEK_API_KEY', qwen: 'QWEN_API_KEY', groq: 'GROQCLOUD_API_KEY', cerebras: 'CEREBRAS_API_KEY',
    deepinfra: 'DEEPINFRA_API_KEY', openrouter: 'OPENROUTER_API_KEY', novita: 'NOVITA_API_KEY', hyperbolic: 'HYPERBOLIC_API_KEY',
    mercury: 'MERCURY_API_KEY', huggingface: 'HUGGINGFACE_API_KEY', replicate: 'REPLICATE_API_KEY', ollama_cloud: 'OLLAMA_API_KEY',
};
/** Another key that does in place of a provider's. */
const OR_KEY = { azure: 'AZURE_OPENAI_API_KEY' };
/** Model servers people run themselves, and where each listens unless a profile says otherwise. */
const OWN_SERVERS = { ollama: 'http://127.0.0.1:11434', lmstudio: 'http://localhost:1234/v1', vllm: 'http://localhost:8000/v1' };
/** Providers whose replies say what they cost, so a limit in USD works without a price in the settings. */
const TELL_THEIR_PRICE = new Set(['openrouter', 'deepinfra']);
/** Providers whose models here take no pictures at all. */
const NO_PICTURES = new Set(['deepseek', 'hyperbolic', 'huggingface', 'novita', 'qwen', 'replicate', 'vllm']);
const DECISION_KEYS = { typesafe: 'TYPESAFE_API_KEY', openrouter: 'OPENROUTER_API_KEY', openai: 'OPENAI_API_KEY' };

/** Whether a key is in keys.json, as it is on disk now, or in the environment. */
export function haveKey(name) {
    let keys = {};
    try { keys = JSON.parse(readFileSync('./keys.json', 'utf8')); } catch { /* no keys.json: the environment has them */ }
    return Boolean(keys[name] || process.env[name]);
}

/** Whether something answers at an address over HTTP. Any answer will do, an error page too. */
export async function answersHttp(url, ms = 2500) {
    try { await fetch(url, { signal: AbortSignal.timeout(ms), redirect: 'manual' }); return true; } catch { return false; }
}

const RAKNET_MAGIC = Buffer.from('00ffff00fefefefefdfdfdfd12345678', 'hex');
/**
 * Whether a Bedrock server answers. It is asked as the game's own server list asks, with a RakNet ping over UDP: a
 * Bedrock server listens on no TCP port.
 */
export function answersBedrock(host, port, ms = 2500) {
    return new Promise(resolve => {
        const socket = createSocket(String(host).includes(':') ? 'udp6' : 'udp4');
        const done = answer => { clearTimeout(timer); try { socket.close(); } catch { /* closed already */ } resolve(answer); };
        const timer = setTimeout(() => done(false), ms);
        const ping = Buffer.concat([Buffer.from([0x01]), Buffer.alloc(8), RAKNET_MAGIC, Buffer.alloc(8)]);
        socket.on('error', () => done(false));
        socket.on('message', message => { if (message[0] === 0x1c) done(true); });
        socket.send(ping, port, host, error => { if (error) done(false); });
    });
}

/** Whether a Java server answers a ping. */
const answersJava = async (host, port, ms = 5000) => Boolean(await serverInfo(host, port, ms));

/**
 * The models a bot's settings have it ask, each once for every role: `{ role, setting, api, model, url }`. One that
 * can't be told apart has `error` in place of the rest.
 * @param {object} settings - the bot's, with its profile
 * @param {object} [defaults] - what the profile gets for the keys it leaves out
 */
export function modelsOf(settings, defaults = {}) {
    const profile = settings.profile ?? {};
    const own = key => profile[key] ?? defaults[key];
    const roles = [['chat', 'model', own('model')]];
    if (own('use_brain_agent') ?? settings.use_brain_agent)
        for (const role of ['brain', 'task', 'rp']) roles.push([role, `${role}_model`, own(`${role}_model`) || settings[`${role}_model`]]);
    if (settings.allow_insecure_coding) roles.push(['code', 'code_model', own('code_model')]);
    if (settings.allow_vision) roles.push(['vision', 'vision_model', own('vision_model')]);
    if (own('embedding')) roles.push(['embedding', 'embedding', own('embedding')]);
    return roles.filter(([, , given]) => given).map(([role, setting, given]) => {
        try {
            const { api, model, url } = selectAPI(typeof given === 'object' ? structuredClone(given) : String(given));
            return { role, setting, given, api, model, url };
        } catch (error) { return { role, setting, given, error: error.message }; }
    });
}

/**
 * What keeps one bot from playing as its settings say.
 * @param {object} settings - the bot's as it uses them, its version and port worked out
 * @param {object} [options]
 * @param {object} [options.defaults] - what its profile gets for the keys it leaves out
 * @param {boolean} [options.inGame] - it is in the game, so its server answers and its models could be made
 * @param {object} [options.probes] - stand-ins for `haveKey`, `answersHttp`, `answersJava` and `answersBedrock`
 * @returns {Promise<{id: string, what: string, fix: string}[]>} each problem with what to do, the gravest first
 */
export async function checkSetup(settings, { defaults = {}, inGame = false, probes = {} } = {}) {
    const ask = { haveKey, answersHttp, answersJava, answersBedrock, ...probes };
    const problems = [];
    const add = (id, what, fix) => { if (!problems.some(problem => problem.id === id)) problems.push({ id, what, fix }); };
    const models = modelsOf(settings, defaults);

    for (const { setting, error, api, url } of models) {
        if (error) { add(`model:${setting}`, `${setting}: ${error}.`, 'Write it as provider/model, like "openai/gpt-4o", or as an object with an "api".'); continue; }
        const key = PROVIDER_KEYS[api];
        if (key && !ask.haveKey(key) && !(OR_KEY[api] && ask.haveKey(OR_KEY[api])))
            add(`key:${key}`, `${setting} uses ${api}, and there is no ${key}.`, `Put ${key} in keys.json (copy keys.example.json), or in the environment, or pick a model of another provider.`);
        const server = OWN_SERVERS[api] && (url || OWN_SERVERS[api]);
        if (server && !await ask.answersHttp(server))
            add(`server:${server}`, `${setting} uses ${api} at ${server}, and nothing answers there.`, `Start ${api}, or give the model an object with the right "url".`);
    }

    if (!inGame && settings.port !== -1) {
        const bedrock = settings.minecraft_edition === 'bedrock';
        const { host, port } = settings;
        if (!await (bedrock ? ask.answersBedrock : ask.answersJava)(host, port))
            add('game', `No ${bedrock ? 'Bedrock' : 'Java'} server answers at ${host}:${port}.`, bedrock
                ? 'Start the server or open the world to the network, check host and port in the settings, and that UDP reaches it.'
                : 'Start the server, or open your world to LAN and set port to the number the game shows. If it is a Bedrock server, set minecraft_edition to "bedrock".');
    }

    if (settings.allow_vision) {
        const chat = models.find(model => model.role === 'chat');
        if (!hasCamera(settings.profile ?? {}, settings))
            add('vision', 'allow_vision is on, but fair play limits what the bot sees, which turns the camera off.', 'Set fair_play to "off" to use the camera, or allow_vision to false.');
        else if (!models.some(model => model.role === 'vision') && NO_PICTURES.has(chat?.api) && !(settings.profile?.native_vision ?? settings.native_vision))
            add('vision', `allow_vision is on with no vision_model, and models of ${chat.api} are sent no pictures here.`, 'Set vision_model in the profile to one that sees pictures.');
    }

    const budget = settings.profile?.usage_budget ?? settings.usage_budget ?? {};
    if (budget.usd_per_session != null || budget.usd_per_day != null) {
        const unpriced = (settings.profile?.model_pricing ?? settings.model_pricing) ? [] : models.filter(model => model.api && model.role !== 'embedding' && !TELL_THEIR_PRICE.has(model.api));
        if (unpriced.length)
            add('price', `There is a limit in USD, and ${unpriced[0].api} does not say what a request costs: the bot stops after its first.`, 'Set model_pricing to the model\'s rates, or limit tokens_per_hour instead.');
    }

    const decisions = settings.profile?.decisions ?? settings.decisions;
    if (decisions?.enabled) {
        const own = decisions.api_key;
        const key = typeof own === 'string' && own.startsWith('env:') ? own.slice(4) : own ? null : DECISION_KEYS[decisions.provider ?? 'openrouter'];
        if (key && !ask.haveKey(key))
            add('decisions', `Decisions are on, and there is no ${key} for them: each falls back to playing without.`, `Put ${key} in keys.json, or set decisions.enabled to false.`);
    }
    return problems;
}
