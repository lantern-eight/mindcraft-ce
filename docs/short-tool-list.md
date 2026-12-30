# The Short Tool List

On native tools every request to a model carries the list of tools it may call, with a description of each and of its
arguments. With this fork's modules on that is some 100 tools, and it is most of what a request costs. With
`short_tool_list` on, a job is offered about 35 of them and two more: one that finds the others, and one that runs a tool
it found.

## Turning It On or Off

It is **off by default**. In `settings.js`, or in a bot's profile for that bot alone:

```javascript
"short_tool_list": true,
```

It is for native tools (`use_function_calling`), with Brain mode on or off, on both editions.

## What a Job Is Offered

| Tool | What it does |
|---|---|
| The core | About 35 tools: looking, remembering, walking, gathering, placing, crafting, smelting, chests, food, a fight |
| `findTools(query)` | Finds tools by a few words, matched against each one's name, description and arguments, and answers with how to call the best eight. Its own description names every tool there is to find |
| `useTool(name, args)` | Runs a tool by its name, with its arguments as an object |

The core is a list of names in one place, `src/agent/short_tools/core.js`. It was picked from what models really call:
over about 950 recorded runs, nearly all of them [gym](gym.md) scenarios, the tools on it were 94% of all calls. A few
are there that were called little, because what they are for can't wait (eating, fighting, coming to a player).

- **The list is the same for a whole job,** so a provider's [prompt cache](prompt-caching.md) holds from one step to the
  next.
- **A tool run through `useTool` is run like any other:** the same argument checks and name hints, and a blocked action
  or a command a module withholds is neither found nor run. A model that calls a tool it found by its own name gets it
  run too.
- **Tools the Brain names win.** A `directTask` with `tools` offers its job those, as it does without this setting. The
  Brain's own tools are not touched.
- In a [training trace](training-traces.md) the reply keeps the call the model made, `useTool`, and the `tool_end` says
  which tool ran.

## What It Saves

Measured on the list a bot with this fork's default settings sent its Task, at four characters to a token:

| | Tools | Characters | Tokens, about |
|---|---|---|---|
| All of them | 101 | 49,700 | 12,400 |
| The short list | 37 | 16,200 | 4,000 |

A model that needs a tool off the list makes one more request to find it, and what it finds stays in the conversation.

## Limits

- **Weak models may fumble the indirect call.** Running a tool through another is a step more than calling it, and a
  small model may leave out `args`, guess at a name, or never look for a tool it was not given. It has not been measured
  how much. Try it on your model before you leave it on ([the gym](gym.md)), and see `docs/model-notes.md` for how
  models have played.
- The search goes by words, not by meaning: "enchant" finds nothing when no tool says so, and the answer then names every
  tool there is to find.
