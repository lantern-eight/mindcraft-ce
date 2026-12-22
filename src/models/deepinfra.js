// SPDX-License-Identifier: CC0-1.0
// DeepInfra: a host of open-weight models behind OpenAI's chat completions protocol.
//
// It serves hundreds of models and none of them is its own, so a profile names the one it wants:
// `deepinfra/<owner>/<model>`, with the name as DeepInfra's catalog writes it.
import OpenAIApi from 'openai';
import { getKey } from '../utils/keys.js';
import { strictFormat } from '../utils/text.js';
import { BRAIN_DISCONNECTED, THOUGHT_TOO_HARD } from './failure_replies.js';

// A request longer than the model takes is refused with no code, only words.
const isTooLong = err => err.code === 'context_length_exceeded' || (err.status === 400 && /maximum context length/i.test(err.message));

const NO_MODEL = 'DeepInfra needs a model name, written as its catalog has it: deepinfra/<owner>/<model>';

export class DeepInfra {
    static prefix = 'deepinfra';

    constructor(model_name, url, params) {
        // May be missing: a profile that names no embedding model gets one made from its chat model's api alone.
        // A request without a model is what fails.
        this.model_name = model_name || null;
        this.params = params;
        // Named `openai` because that is where the tool-calling path and the usage meter look for a client that
        // speaks OpenAI's protocol.
        this.openai = new OpenAIApi({
            baseURL: url || 'https://api.deepinfra.com/v1/openai',
            apiKey: getKey('DEEPINFRA_API_KEY'),
        });
        // DeepInfra prices each reply itself, as `usage.estimated_cost`, which follows its discounts and what was
        // read from its prompt cache. The usage meter takes a reply's own price from `usage.cost`.
        const completions = this.openai.chat.completions, create = completions.create.bind(completions);
        completions.create = async (...args) => {
            const response = await create(...args);
            if (response?.usage && response.usage.cost == null && Number.isFinite(response.usage.estimated_cost))
                response.usage.cost = response.usage.estimated_cost;
            return response;
        };
    }

    async sendRequest(turns, systemMessage, stop_seq = '***') {
        if (!this.model_name) throw new Error(NO_MODEL);
        // The system prompt stays a system message. strictFormat is for the turns: it writes a system note among
        // them as a user turn, and keeps the roles taking turns.
        const messages = [{ role: 'system', content: systemMessage }, ...strictFormat(turns)];
        const pack = { model: this.model_name, messages, stop: [stop_seq], ...(this.params || {}) };
        try {
            console.log('Awaiting DeepInfra api response...');
            const completion = await this.openai.chat.completions.create(pack);
            console.log('Received.');
            const [{ finish_reason, message }] = completion.choices;
            // A reasoning model's thinking comes apart from its answer, in `reasoning_content`. Only the answer
            // is the reply.
            const answer = message.content ?? '';
            // Cut off at the output limit. A shorter conversation would not lengthen the answer, so what there is
            // of it is the reply. A model that used it all up on thinking has none.
            if (finish_reason === 'length') {
                console.warn('The answer was cut off at the output token limit.');
                return answer.trim() ? answer : THOUGHT_TOO_HARD;
            }
            return answer;
        } catch (err) {
            if (isTooLong(err) && turns.length > 1) {
                console.log('Context length exceeded, trying again with shorter context.');
                return await this.sendRequest(turns.slice(1), systemMessage, stop_seq);
            }
            console.log(err);
            return BRAIN_DISCONNECTED;
        }
    }

    async sendVisionRequest(messages, systemMessage, imageBuffer) {
        // The prompt goes in once, as the system prompt sendRequest adds; the turn with the image carries only
        // the image.
        return this.sendRequest([...messages, {
            role: 'user',
            content: [{ type: 'image_url', image_url: { url: `data:image/jpeg;base64,${imageBuffer.toString('base64')}` } }],
        }], systemMessage);
    }

    // For a profile whose `embedding` names one of DeepInfra's embedding models.
    async embed(text) {
        if (!this.model_name) throw new Error(NO_MODEL);
        const embedding = await this.openai.embeddings.create({ model: this.model_name, input: text, encoding_format: 'float' });
        return embedding.data[0].embedding;
    }
}
