# Model Notes: Who Has Played, and How It Went

Last updated 2026-12-21.

One row per model that has played in [the gym](gym.md), with what was seen. No winner is picked. **Keep this
short**, and keep out anything that goes stale within a week (test counts, before-and-after results). When a
model is no longer worth a look, delete its row.

The gym has two sets of scenarios:

- **Easy:** 12 that take one command (craft or collect one thing).
- **Harder:** 17 that take several steps: long chains (bare hands to an iron pickaxe), chests, a missing
  ingredient or tool, an ask that cannot be done, building where told, going to a spot, a change of plan
  mid-job.

How to read the columns:

- **What it is** gives the license and the hosted price for a million tokens. "Closed" means the weights are
  not published and the maker's terms forbid training another model on what it writes: such a model is here as
  a yardstick, and the gym keeps its traces apart, for finding faults with.
- **At home?** goes by the memory a 4-bit build of the model needs, on a consumer graphics card or a Mac's
  shared memory: under 10 GB is a yes, 10 to 25 GB a maybe, over 25 GB a no.
- **Cost a play** is what one gym play came to on average, in cents, at the hosted price given.
- **Speed** is how long the model takes to answer one request.

## At a Glance

| Model | What it is | At home? | Tried as | How it played | Cost a play | Speed |
|---|---|---|---|---|---|---|
| **DeepSeek V4.1 Flash**, the 14 December build (`-1214`) | MIT. $0.20 in, $0.60 out a million tokens, cached | No: about 500 GB | Brain and Task | Handles easy and harder | 0.2¢ | About 2 s |
| **MiMo-V2.6-Pro** | MIT. $0.43 in, $0.87 out | No: a trillion parameters | Brain, over DeepSeek V4.1 Flash as Task | Handles harder (easy not played) | 0.3¢ | Usually 5 s; one answer in ten over 23 s |
| **MiMo-V2.6-Flash** | MIT. $0.14 in, $0.28 out | No: 309 billion parameters | Brain and Task | Handles harder, in many steps (easy not played) | 0.5¢ | About 2 s; one in ten over 6 s |
| **Qwen4-35B-A3B** | Apache 2.0. $0.06 in, $0.36 out | No: about 33 GB | Brain and Task | Handles easy and harder | 0.2¢ | About 1 s; one in ten over 3 s |
| **Qwen3.5-9B** | Apache 2.0. $0.10 in, $0.15 out, no cache | Yes: about 6 GB | Task under DeepSeek V4.1 Flash's Brain; also Brain and Task | As Task: handles easy and harder, in many steps. As Brain: easy only | 0.4¢ hosted | About 5 s; one in ten over 12 s |
| **Muse Glimmer 1.5 30B** | Apache 2.0. $0.30 in, $1.20 out | Maybe: about 18 GB | Brain and Task | Handles easy and harder | 1.7¢ | About 3 s; one in ten over 9 s |
| **Qwen3.8-27B** | Apache 2.0. $0.15 in, $1.88 out | Maybe: about 17 GB | Brain and Task | Handles easy and harder | 1.7¢ | About 5 s; one in ten over 27 s |
| **Inkling 2 Mini** (26B) | Apache 2.0. $0.075 in, $0.30 out | Maybe: about 17 GB | Brain and Task | Handles easy and harder. As Brain, told to find a spot and go there, it sometimes says it will and starts nothing | 0.5¢ | About 0.6 s; one in ten over 2 s |
| **Nemotron 3.5 Lightning** (30B-A3B) | OpenMDW 1.1. $0.06 in, $0.16 out | Maybe: about 22 GB | Brain and Task | Handles easy; little of harder | 1.4¢ | About 0.5 s; one in ten over 1 s |
| **Nemotron 3 Super** (120B-A12B) | NVIDIA Nemotron Open Model License. $0.075 in, $0.40 out | No: about 80 GB | Brain and Task | Handles easy; most of harder | 1.6¢ | About 3 s; one in ten over 9 s |
| **Claude Haiku 5.5** | Closed. $0.10 in, $0.50 out | No: closed | Brain and Task | Handles easy and harder | 0.2¢ | About 1 s; one in ten over 2 s |
| **Gemini 4 Helium** | Closed. $1.50 in, $7.50 out | No: closed | Brain and Task | Handles easy and harder | 5.5¢ | About 2 s; one in ten over 3 s |

## How Far to Trust This

A few plays a scenario at most. A difference of one or two plays between models is noise. What holds up is
the pattern: cost, speed, and how far each one gets.
