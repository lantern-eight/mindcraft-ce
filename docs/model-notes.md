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
  a yardstick, and the gym keeps no trace of its play.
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
| **Nemotron 3.5 Lightning** (30B-A3B) | OpenMDW 1.1. $0.06 in, $0.16 out | Maybe: about 22 GB | Brain and Task | Handles easy; little of harder | 1.4¢ | About 0.5 s; one in ten over 1 s |
| **Nemotron 3 Super** (120B-A12B) | NVIDIA Nemotron Open Model License. $0.075 in, $0.40 out | No: about 80 GB | Brain and Task | Handles easy; most of harder | 1.6¢ | About 3 s; one in ten over 9 s |
| **Claude Haiku 5.5** | Closed. $0.10 in, $0.50 out | No: closed | Brain and Task | Handles easy and harder | 0.2¢ | About 1 s; one in ten over 2 s |
| **Gemini 4 Helium** | Closed. $1.50 in, $7.50 out | No: closed | Brain and Task | Handles easy and harder | 5.5¢ | About 2 s; one in ten over 3 s |

## What We Noticed

- **DeepSeek V4.1 Flash.** Quick, cheap, and good in both roles. As a Brain it works in small steps: told to
  drop one job for another, it stops the job in one reply and gives the new one in the next. As a Task it
  sometimes wanders after the job is done. Its host lists three builds under the name (14 December, 17
  October, and an undated one); every trace records which one answered.
- **MiMo-V2.6-Pro.** Plays about as well as DeepSeek as a Brain, and thinks more: it handles a change of plan
  in one reply, and uses fewer requests for the same work. It costs more, and now and then goes silent for a
  long while (up to 49 s), which is felt when you are talking to the bot.
- **MiMo-V2.6-Flash.** Cheaper per token than DeepSeek but needs more steps for the same work, so a play costs
  more and takes longer. Nothing it does better so far.
- **Qwen4-35B-A3B.** In both roles it gets through nearly everything, cheaply and quickly, and does so again
  when the same scenarios are played over. Small for a hosted model, and just over the line for a home machine.
- **Qwen3.5-9B.** The only one here that runs at home. Already a usable Task model under a smarter Brain: it
  gets there, slowly (60 to 90 requests for a pickaxe from scratch). As its own Brain it gets lost on the
  harder asks. Its hosted endpoint stalls now and then. It is the newest *small* Qwen: the small sizes (0.8B
  to 9B) have not had a version 4 yet.
- **Nemotron 3.5 Lightning.** Answers in half a second and then takes a great many requests to get anywhere. On
  the harder asks its jobs come back blocked again and again until the time runs out, so a play costs far more
  than its price suggests.
- **Nemotron 3 Super.** Steady on the easy asks. Where it misses a harder one, its Brain says what it will do,
  or sets itself a goal, and never hands out the job. Its host turns a request away as busy now and then.
- **Claude Haiku 5.5.** A yardstick. It does the work in the fewest requests, quickly, and most of what it is
  sent is read from the cache, so a play is cheap. Where it missed, it was a change of plan mid-job.
- **Gemini 4 Helium.** A yardstick. It got through everything in few requests. Each request is costly, and
  under half of what it is sent is read from the cache.

## How Far to Trust This

A few plays a scenario at most. A difference of one or two plays between models is noise. What holds up is
the pattern: cost, speed, steps taken, and the way each one fails.
