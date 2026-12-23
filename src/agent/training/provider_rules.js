// SPDX-License-Identifier: CC0-1.0
// Whether what a model endpoint wrote may be used to train another model.
//
// A model's replies can only teach another model when two things allow it: the terms of whoever served the
// request, and the license of the model that answered. Neither can be read from the request, so the answer
// comes from rules: a short list here, and the user's own in `settings.training.rules`, which are asked first.
//
// An endpoint that no rule names is `unknown`, and a run with an `unknown` endpoint is not usable for
// training. That is deliberate: a recording made today is only as good as the permission it carries, and the
// permission has to come from someone who read the terms. The list here names the few endpoints whose terms
// are widely known to restrict it; it allows nothing on its own.

/**
 * A rule names endpoints by any of `provider` (the profile's api name, such as `ollama`), `host` (the address
 * the request goes to, as hostOf labels it) and `model` (the model's name; `*` stands for any run of
 * characters). Every field a rule gives must match. `except` names models it does not cover all the same.
 * `rule` is the name a manifest records.
 * @typedef {{rule: string, provider?: string, host?: string, model?: string, except?: string,
 *     trainingUse: 'allowed'|'not_allowed', note?: string}} ProviderRule
 */

/** @type {ProviderRule[]} */
export const BUILT_IN_RULES = [
    // This rule names the provider and its own address, so it covers that api at that address only: the same
    // api pointed at another server (a local one that speaks the same protocol) is another endpoint.
    { rule: 'openai-terms', provider: 'openai', host: 'api.openai.com', trainingUse: 'not_allowed',
        note: "The provider's terms restrict using its output to develop other models. Read the current terms before changing this." },
    { rule: 'anthropic-terms', provider: 'anthropic', trainingUse: 'not_allowed',
        note: "The provider's terms restrict using its output to develop other models. Read the current terms before changing this." },
    { rule: 'google-terms', provider: 'google', trainingUse: 'not_allowed',
        note: "The provider's terms restrict using its output to develop other models. Read the current terms before changing this." },
    // The same three companies' models reached through a router, which names them `<company>/<model>`. The models
    // whose weights they publish come under a license of their own and are anyone's to serve, so these rules say
    // nothing of them: they are unknown, like any other open model, until a rule of the user's names them.
    { rule: 'openai-terms', model: 'openai/*', except: 'openai/gpt-oss*', trainingUse: 'not_allowed' },
    { rule: 'anthropic-terms', model: 'anthropic/*', trainingUse: 'not_allowed' },
    { rule: 'google-terms', model: 'google/*', except: 'google/*gemma*', trainingUse: 'not_allowed' },
];

// Where each provider's requests go when the profile gives no address.
const DEFAULT_ADDRESS = {
    openai: 'https://api.openai.com', anthropic: 'https://api.anthropic.com',
    google: 'https://generativelanguage.googleapis.com', openrouter: 'https://openrouter.ai',
    groq: 'https://api.groq.com', cerebras: 'https://api.cerebras.ai', mistral: 'https://api.mistral.ai',
    deepseek: 'https://api.deepseek.com', xai: 'https://api.x.ai', qwen: 'https://dashscope.aliyuncs.com',
    novita: 'https://api.novita.ai', hyperbolic: 'https://api.hyperbolic.xyz', replicate: 'https://api.replicate.com',
    deepinfra: 'https://api.deepinfra.com',
    huggingface: 'https://router.huggingface.co', mercury: 'https://api.inceptionlabs.ai',
    ollama_cloud: 'https://ollama.com', andy: 'https://andy.mindcraft-ce.com',
    ollama: 'http://127.0.0.1:11434', lmstudio: 'http://localhost:1234', vllm: 'http://0.0.0.0:8000',
    replay: 'http://localhost',
};

// Where each typed-decision provider's requests go.
export const DECISION_ADDRESS = {
    typesafe: 'https://api.typesafe.ai', openrouter: 'https://openrouter.ai', openai: 'https://api.openai.com',
};

// Providers whose model objects keep the address a profile gives without ever sending a request to it. Their
// requests go to the provider, whatever the profile says.
const IGNORES_ADDRESS = new Set(['groq', 'cerebras', 'huggingface', 'replicate']);

// Public addresses a trace may name. Any other public address is written as `custom`, so a trace never gives
// away where someone's own server is.
const KNOWN_HOSTS = new Set(Object.values(DEFAULT_ADDRESS).map(address => new URL(address).hostname)
    .concat(['dashscope-intl.aliyuncs.com', 'api-inference.huggingface.co', 'api.typesafe.ai']));

function isLocal(hostname) {
    // An IPv6 address: this computer, its link, or a private network's range. Any other is public.
    if (hostname.includes(':')) return hostname === '::1' || /^(fe[89ab]|f[cd])[0-9a-f]*:/i.test(hostname);
    if (!hostname.includes('.') || hostname.endsWith('.local') || hostname.endsWith('.lan')) return true;
    if (hostname === '0.0.0.0' || hostname.startsWith('127.') || hostname.startsWith('10.') ||
        hostname.startsWith('192.168.') || hostname.startsWith('169.254.')) return true;
    const second = /^172\.(\d+)\./.exec(hostname);
    return Boolean(second && Number(second[1]) >= 16 && Number(second[1]) <= 31);
}

/**
 * Labels an address: a known provider's hostname, `local` for this computer or its own network, or `custom`
 * for any other address.
 * @param {string} address - a URL
 * @returns {string}
 */
export function labelAddress(address) {
    let hostname;
    try { hostname = new URL(address).hostname.replace(/^\[|\]$/g, ''); }
    catch { return 'custom'; }
    if (isLocal(hostname)) return 'local';
    return KNOWN_HOSTS.has(hostname) ? hostname : 'custom';
}

/**
 * Labels the address a model's requests go to, as labelAddress does.
 * @param {object} model - a model object as `createModel` makes it
 * @returns {string}
 */
export function hostOf(model) {
    // Where each kind of model object keeps the address its requests really go to: its client's own first,
    // then the address it was made with. A model made without one uses its provider's own.
    const provider = model?.constructor?.prefix;
    const given = IGNORES_ADDRESS.has(provider) ? [] : [model?.apiUrl, model?.base_url, model?.url];
    const address = [model?.openai?.baseURL, model?.groq?.baseURL, model?.client?.baseURL, model?.vllm?.baseURL,
        model?.anthropic?.baseURL, ...given, DEFAULT_ADDRESS[provider]]
        .find(value => typeof value === 'string' && value);
    return address ? labelAddress(address) : 'custom';
}

// Whether `text` matches `pattern`, where `*` in the pattern stands for any run of characters.
function matches(pattern, text) {
    if (typeof pattern !== 'string') return true;
    if (typeof text !== 'string') return false;
    const expression = pattern.split('*').map(part => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*');
    return new RegExp(`^${expression}$`, 'i').test(text);
}

const PATTERNS = ['provider', 'host', 'model', 'except'];

/**
 * What is wrong with a rule, or null when it can be used. A rule that can't be is passed over by trainingUseOf,
 * so whoever takes rules from a person should say so instead of leaving them to find out from the traces.
 * @param {unknown} rule
 * @returns {string|null}
 */
export function ruleProblem(rule) {
    if (!rule || typeof rule !== 'object' || Array.isArray(rule)) return 'it is not an object';
    if (!['allowed', 'not_allowed'].includes(rule.trainingUse))
        return `trainingUse is ${JSON.stringify(rule.trainingUse)}, and must be "allowed" or "not_allowed"`;
    const wrong = PATTERNS.find(field => rule[field] !== undefined && typeof rule[field] !== 'string');
    if (wrong) return `${wrong} is not text`;
    if (!['provider', 'host', 'model'].some(field => rule[field])) return 'it names no provider, host or model';
    return null;
}

/**
 * The rule that decides an endpoint's training use: the first that matches, the user's rules before the
 * built-in ones.
 * @param {{provider: string, model: string, host: string}} endpoint
 * @param {ProviderRule[]} [userRules] - `settings.training.rules`
 * @returns {{trainingUse: 'allowed'|'not_allowed'|'unknown', rule: string|null}}
 */
export function trainingUseOf(endpoint, userRules = []) {
    for (const rule of [...(Array.isArray(userRules) ? userRules : []), ...BUILT_IN_RULES]) {
        if (ruleProblem(rule)) continue;
        if (matches(rule.provider, endpoint.provider) && matches(rule.host, endpoint.host) && matches(rule.model, endpoint.model) &&
            !(rule.except && matches(rule.except, endpoint.model)))
            return { trainingUse: rule.trainingUse, rule: typeof rule.rule === 'string' ? rule.rule : 'unnamed' };
    }
    return { trainingUse: 'unknown', rule: null };
}
