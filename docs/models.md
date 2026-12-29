# Models and providers

Set a model in a [profile](profiles.md) with a provider and model name, such as `"model": "ollama/your-installed-model"`, or a model object for full control.

## Supported APIs

| API | Key in `keys.json` | Model string |
| :--- | :--- | :--- |
| `andy` | `ANDY_API_KEY` (optional) | `andy/auto/mindcraft` |
| `openai` | `OPENAI_API_KEY` | `openai/<model>` |
| `google` | `GEMINI_API_KEY` | `google/<model>` |
| `anthropic` | `ANTHROPIC_API_KEY` | `anthropic/<model>` |
| `claude-code` | none (signed-in `claude` CLI) | `claude-code/sonnet`, `opus`, `haiku` |
| `azure` | `AZURE_OPENAI_API_KEY` (or `OPENAI_API_KEY`) | `azure/<deployment>` |
| `xai` | `XAI_API_KEY` | `xai/<model>` |
| `deepseek` | `DEEPSEEK_API_KEY` | `deepseek/<model>` |
| `ollama` (local) | none | `ollama/your-installed-model` |
| `ollama_cloud` | `OLLAMA_API_KEY` | `ollama_cloud/<model>` |
| `qwen` | `QWEN_API_KEY` | `qwen/<model>` |
| `mistral` | `MISTRAL_API_KEY` | `mistral/<model>` |
| `replicate` | `REPLICATE_API_KEY` | `replicate/<model>` |
| `groq` | `GROQCLOUD_API_KEY` | `groq/<model>` |
| `huggingface` | `HUGGINGFACE_API_KEY` | `huggingface/<model>` |
| `novita` | `NOVITA_API_KEY` | `novita/<model>` |
| `deepinfra` | `DEEPINFRA_API_KEY` | `deepinfra/<owner>/<model>` |
| `openrouter` | `OPENROUTER_API_KEY` | `openrouter/<vendor>/<model>` |
| `hyperbolic` | `HYPERBOLIC_API_KEY` | `hyperbolic/<model>` |
| `vllm` | none | `vllm/<model>` |
| `cerebras` | `CEREBRAS_API_KEY` | `cerebras/<model>` |
| `mercury` | `MERCURY_API_KEY` | `mercury/<model>` |
| `lmstudio` | none | `lmstudio/<model>` |

Use the exact model name your provider or local server lists, for example `openrouter/google/gemini-2.5-pro`. The `azure` provider needs a model object with your deployment name, endpoint `url` and `params.apiVersion`; see `profiles/azure.json`.

`claude-code`, `mistral`, `replicate` and `hyperbolic` work with text commands only: set `"use_function_calling": false` in the profile, or the bot stops as it starts. They can't be used in [Brain mode](agent-system.md).

## The Andy API

The default profile can use the [Andy API](https://docs.mindcraft-ce.com/andy/) with no key at all: `andy/auto/mindcraft` prefers models tagged for Mindcraft and falls back to the rest of the pool. Add `ANDY_API_KEY` to `keys.json` for your account's limits. See [Use it from Mindcraft CE](https://docs.mindcraft-ce.com/andy/mindcraft/) and [Limits and usage](https://docs.mindcraft-ce.com/andy/limits/).

## Ollama, locally or in the cloud

- `ollama/modelname` uses a local Ollama server (default `http://127.0.0.1:11434`), no key needed.
- `ollama_cloud/modelname` uses Ollama Cloud directly; set `OLLAMA_API_KEY`.
- Cloud models reached through a signed-in local Ollama server still use `ollama/`.

For the open Andy models to run locally, see [Andy models](andy.md).

## OpenAI

`"params": { "reasoning_effort": "low" }` sets how much a model reasons before it answers. OpenAI's other way to write it,
`"reasoning": { "effort": "low" }`, does the same.

Requests go to OpenAI's responses endpoint, where every model reasons with native tools as it does without. What a model
thought before it used a tool goes back to it with the tool's result, encrypted, so it goes on from there. GPT-5.4 doesn't
reason unless you set how much, and GPT-6 does. `max_tokens` and `verbosity` in `params` are sent under the names that
endpoint has for them. Others from chat completions, such as `presence_penalty` and `seed`, it refuses.

With a `url` of your own, and on Azure, the bot uses chat completions. There, OpenAI's models from GPT-5.4 on take tools
only with their reasoning off: the bot asks such a model without, and says so once in its log. Some, such as GPT-6 Astra,
can't stop reasoning and take no tools there at all. Text commands (`"use_function_calling": false` in the profile) work
with all of them.

## DeepSeek

DeepSeek's own API. With no model named the bot asks for `deepseek-flash`; `deepseek-v4-pro` is its larger one. Both
think before they answer unless told otherwise, which costs output tokens and time on every request:
`"params": { "thinking": { "type": "disabled" } }` turns it off, and `"params": { "reasoning_effort": "low" }` shortens it.

## DeepInfra

[DeepInfra](https://deepinfra.com) hosts open-weight models from many makers. Name one as its catalog writes it,
owner and all: `deepinfra/<owner>/<model>`. There is no default model, for chat or for embeddings.

A model that reasons before it answers does so unless told otherwise, which costs output tokens and time on every
request. `params` sets how much: `"params": { "reasoning_effort": "none" }` turns it off, and `low`, `medium` and
`high` are the steps.

## vLLM

`vllm/<model>` asks a model you serve yourself, on vLLM, SGLang or another server that speaks OpenAI's API (default
`http://0.0.0.0:8000/v1`; set `url` for another). `params` go with every request, so they also set how much the model
thinks: `"params": { "reasoning_effort": "low" }`, or for a model whose template switches thinking on and off,
`"params": { "chat_template_kwargs": { "enable_thinking": false } }`.

## Model objects

A `model` can be an object with an `api`, and optionally `model`, `url` and `params`. Each role can use a different model:

```json title="andy.json"
"model": {
  "api": "openai",
  "model": "gpt-5.4",
  "url": "https://api.openai.com/v1/",
  "params": { "max_tokens": 1000, "temperature": 1 }
},
"code_model": { "api": "openai", "model": "gpt-5.4-mini" },
"vision_model": { "api": "openai", "model": "gpt-5.4" },
"embedding": { "api": "openai", "model": "text-embedding-3-small" },
"speak_model": "openai/tts-1/echo"
```

| Field | Used for |
| :--- | :--- |
| `model` | Chat, and the default for every other role |
| `brain_model`, `task_model`, `rp_model` | The roles of [Brain mode](agent-system.md#role-models-and-task-selection). `rp_model` also writes a companion's [diary](companions.md#its-diary), with or without Brain mode |
| `model_selection` | A roster the Brain picks a Task model from, with a model to ask when another fails (`fallback_model`) and one for routine check-ins (`check_in_model`) |
| `code_model` | Writing code for `newAction` |
| `vision_model` | Interpreting images |
| `embedding` | Picking relevant examples (`andy`, `openai`, `azure`, `google`, `replicate`, `ollama`, `lmstudio`, `qwen`, `mistral`, `deepinfra`); `false` turns it off |
| `speak_model` | Voice, written `"{api}/{model}/{voice}"` or an object with `api`, `model`, `voice` and optional `url` (`openai` and `google`, or `"system"`) |

Name a model for `azure`, `deepinfra`, `huggingface` and `openrouter`; the other APIs have a default one. Every API but `azure` has a default URL, so `url` is optional. Unsupported embedding models fall back to simple word overlap, which works less well.
