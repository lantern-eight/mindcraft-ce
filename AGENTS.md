# Working Rules for Agents

These rules apply to every agent working in this repository. This file is public and holds no private
details.

## What This Is

An integration fork of [Mindcraft-CE](https://github.com/mindcraft-ce/mindcraft-ce), built on its
`develop` branch (which took in its earlier `agent-system` branch). `main` is that branch plus this fork's
own work. The first addition is **fair
play**: the bot may only know and do what a human survival player could.

- New code lives in its own folders: `src/agent/fairplay/`, `src/agent/perception/` (what the bot has seen
  and heard, which fair play, world memory and corridors build on; no setting of its own), `src/agent/legs/`
  (route planning over what the bot has seen, put on by fair play, or by corridors with fair play off), `src/agent/memory/` (world memory, behind
  the `world_memory` setting; it imports none of this fork's other features and asks for what it uses of them at
  slots, `docs/world-memory.md`), `src/agent/scope/` (which world and dimension the bot is in, and the folder each
  keeps its files in; no setting of its own), `src/agent/storage/` (chest sorting, behind the `chest_sorting` setting), `src/agent/smelting/` (smelting,
  behind the `smelting` setting), `src/agent/reflexes/` (the threat reflexes, behind the `threat_reflexes` setting), `src/agent/neighbor/`
  (good-neighbor rules, behind the `good_neighbor` setting), `src/agent/explore/` (exploring, behind the `explore` setting), `src/agent/farming/`
  (tending fields, behind the `farming` setting), `src/agent/recovery/` (stuck recovery, behind the `stuck_recovery` setting), `src/agent/toolcare/` (the tools a walk digs with, behind the `tool_care` setting), `src/agent/trips/` (trips that say how they may get there, behind the `trips` setting), `src/agent/self_prompting/` (Mindcraft-CE's own self-prompting, `!goal`, as a module that is always on), `src/agent/vision/` (Mindcraft-CE's camera as a module, behind `allow_vision`, off while fair play limits sight), `src/agent/tick_reflexes/` (Mindcraft-CE's reflexes on the physics tick, always on), `src/agent/training/` (training traces, behind the `training` setting) and
  `src/agent/corridor/` (long walks planned on a tile map, behind the `corridors` setting, and routed over Cartography's map first when it is on). `src/agent/edition/`, the edition seam, answers what depends on the edition of the game (how
  block states are numbered, how a chunk section lists its blocks, sounds, operator rights, what a block
  entity holds, how a stack is moved); those modules ask it instead of reading game data shapes or packets
  themselves. `docs/edition-seam.md` lists its questions, and says when new code must ask it and how to
  add a question. Read it before writing code that reads state numbers, chunk sections, packets, entity
  metadata or block entities.
- The Bedrock Edition code lives in `src/agent/bedrock/`, behind the `minecraft_edition` setting. It runs
  only on the libraries the `bedrock` branch pins (see "Two Editions, Two Branches").
- Edits to files that came from Mindcraft-CE are small hooks, each listed in `docs/core-hooks.md`.
- `docs/fair-play.md` explains what fair play does, its switches, its limits and the code layout. Read it
  before changing anything under `src/agent/fairplay/`. `docs/perception.md` does the same for
  `src/agent/perception/`, `docs/route-planning.md` for `src/agent/legs/`, `docs/world-memory.md` for
  `src/agent/memory/`, `docs/chest-sorting.md` for `src/agent/storage/`, `docs/smelting.md` for `src/agent/smelting/`, `docs/threat-reflexes.md` for
  `src/agent/reflexes/`, `docs/good-neighbor.md` for `src/agent/neighbor/`, `docs/explore.md` for `src/agent/explore/`, `docs/farming.md` for
  `src/agent/farming/`, `docs/stuck-recovery.md` for `src/agent/recovery/`, `docs/tool-care.md` for `src/agent/toolcare/`, `docs/trips.md` for `src/agent/trips/`, `docs/training-traces.md` for `src/agent/training/`, and `docs/corridors.md` for `src/agent/corridor/`.
- `docs/framework.md` is how a module attaches to an agent: the manifest in its `index.js`, the kernel in
  `src/agent/framework/`, lifetimes, the list in `src/agent/modules.js` whose order is the order, and the
  **points** a module stands at: slots, pipelines and registries, with a map of the agent's loops and a table of
  every point there is. Read it before adding a module, changing when one attaches, or giving a feature a say
  in something the agent does. The points themselves are in `src/agent/turn/` (a message coming in, the agent's
  turn at it, what the bot says, a result), `src/agent/action/` (every action, and what runs the code the model
  writes), `src/agent/body/` (the bot's own methods), `src/agent/tick/` (the modes, and what Mindcraft-CE's combat
  and tick reflexes leave to a module), `src/agent/commands/points.js` (the commands), `src/agent/library/points.js`
  (what the inherited skills ask) and `src/models/points.js` (what the agent asks of models).
- `README.md` says what the fork is and how it differs from its sources. `CHANGELOG.md` records what
  changed in each version, for both editions. On `bedrock`, `CHANGELOG-bedrock.md` records what its
  library pins changed.
- Setup and configuration are Mindcraft-CE's guides in `docs/`, indexed in `docs/README.md`, with a
  `docs/site-meta.json` entry each for CE's docs site. A page in `docs/` keeps their format: one leading `#`
  title, relative `.md` links, GitHub callouts only, no front matter. A new page about the bot gets an
  entry in `docs/site-meta.json` and a line in `docs/README.md`; `docs/core-hooks.md` and `docs/upstream.md`,
  about this fork's own upkeep, get neither.

## Private Notes Stay Out of Git

Working notes (plans, research, task lists, logs) live in `plans/`, which is gitignored.

- **Never commit anything from `plans/`**, and never copy its text into a committed file. Write clean docs
  here instead.
- **Commit messages, code comments and docs never point at those notes.** No task numbers, phases, plan
  names or "as planned". A commit explains its own change and the intent of the branch or pull request it
  belongs to, and nothing else.

## Public and Clean

Everything committed here is public. None of it may contain:

- names, usernames, emails or account IDs of people, beyond the public Git identity on a commit
- local paths (use paths relative to the repo)
- network details: IP addresses, hostnames, machine names, server addresses
- API keys, tokens, passwords, or the contents of `keys.json` / `.env`
- anything else about who runs this project or how their machines are set up

That covers code, comments, docs, test fixtures, commit messages, branch names and committed logs. Credit to
upstream authors and fork owners is fine and needed where their licenses ask for it.

## Git

- **Commit locally, in small chunks, as you go.**
- **Push only when the maintainer has asked for that push.** Never push, open a pull request, or add a
  remote on your own initiative. The `upstream` remote is Mindcraft-CE and its push URL is disabled on
  purpose.
- **One feature or one fix per commit**, so Mindcraft-CE's maintainers can take pieces one at a time. A fix
  to Mindcraft-CE's own code gets its own commit, with nothing from this fork mixed in.
- **New features are modules behind a setting**, working without the rest of this fork's code. A module is a
  folder with a manifest, on the list in `src/agent/modules.js` (`docs/framework.md`).
- **A module stands at points, and adds no hook of its own.** What it does to the agent it does through its
  `ctx`: it answers a slot, stands in a pipeline's band, adds a command or a mode to a registry, attaches at a
  lifetime. It never replaces a method of the bot or the agent, and never edits an inherited file to call
  itself. Where a feature needs a say and there is no point, the code that owns the step gets one, for every
  module: define it in a `points.js`, add it to the table in `docs/framework.md`, and list the edit that runs
  it in `docs/core-hooks.md`.
- **A module's folder is its own.** Code outside it imports its `index.js`, its `points.js`, and the files its
  manifest names in `shares`. What one module wants of another it asks at a slot.
- **No module writes a teardown.** What is attached through `ctx` is undone by the kernel, so timers,
  listeners and wrappers are made with `ctx.every`, `ctx.listen` and `ctx.intercept`, not by hand.
- **Never edit the protocol layer here** (mineflayer, minecraft-protocol, minecraft-data, prismarine-*,
  the pathfinder): no changed files and no patch files beyond the ones Mindcraft-CE already pins. Fixes
  and newer game versions come from those projects, from a branch if they aren't released yet (see
  "Fixes to Inherited Code"). Keeping clear of it is what keeps a Minecraft update cheap.
- **Core edits are hooks only**, each listed in `docs/core-hooks.md`.
- **Replace by module, not in place.** When this fork's version of something takes over from inherited
  code, put it in its own module and leave a small hook in the inherited file. Never rewrite the
  inherited logic where it stands: an upstream change to it would then merge cleanly and do nothing. Add
  the piece to "Replaced Pieces" in `docs/core-hooks.md`.
- **Branches:** `main` holds all of the code, for both editions. `bedrock` is `main` plus the library pins
  that make Bedrock Edition run, and its defaults (see "Two Editions, Two Branches").
- **`main` and `bedrock` change only by a pull request** that says what it brings and bumps the version (see
  "Changelog and Versions"). Nothing is committed or merged straight onto either of them.
- **Work happens on a working branch,** named for what it adds and cut from the branch it will go into:
  `main` for code, `bedrock` for its pins. A task stays on its branch until all of it is done and tested,
  then goes in as one pull request.
- **Fixes found along the way are made on the working branch,** and reach `main` or `bedrock` with its pull
  request. A fix that could go upstream is also broken off onto a small branch of its own, to offer it
  there (see "Fixes to Inherited Code").
- **Pull requests are merged with a merge commit,** never squashed or rebased, so each commit stays as it
  was made. With `gh`, name this repository (--repo ...), the checkout also has Mindcraft-CE as a remote, and `gh` may
  pick it.

## The Framework Line

This checkout is on the framework line: a line of releases of its own, beside the fork's main line on `main`
and `bedrock`. The two never merge into each other. A change from the main line, or from upstream, is made
again here by hand, on a working branch cut from `framework`.

- **Its two branches are `framework` and `framework-bedrock`.** Everywhere this file names `main` and
  `bedrock`, the framework line reads `framework` and `framework-bedrock`, and the rules are the same:
  `framework` changes only by a pull request from a working branch cut from it (`gh pr create --base
  framework`), every pull request into it is a release, and `framework-bedrock` is `framework` plus the
  library pins, brought up to date by merging `framework` into it after each release.
- **A change from the main line is remade in this line's shape.** What is brought is its behaviour: a hook,
  a setter or a wrap of the main line's becomes a point, a module, or a plain edit of inherited code, and nothing
  is kept as the main line has it for that reason alone. `docs/core-hooks.md` numbers this line's hooks on its
  own and maps the main line's to them.
- **Its versions are its own,** from `1.0.0-bedrock.1.0.0`, with a part for each edition as on the main line.
  **Its tags are `framework-vX`,** since the main line already has tags such as `v1.0.0-bedrock.1.0.0`.
  `package.json` names the line under `releaseLine`, and the tools that tag, compare with a release or fetch
  the other edition's libraries read it there (`tests/helpers/release_line.js`). Where "Making a release"
  says `vX`, this line's tag is `framework-vX`.
- **Its GitHub releases are never marked the repository's latest;** that stays the main line's. The release
  workflow publishes them that way. To run it by hand, run it from this line's branch: `gh workflow run
  release.yml --ref framework -f tag=framework-vX`.

## Two Editions, Two Branches

Minecraft's two editions speak different protocols. The released libraries play Java Edition; Bedrock
Edition needs their unreleased work, pinned to branches. So there is one copy of the code, for both
editions, and the pins live on a branch of their own.

- **`main` holds all of the code, for both editions:** the Java and the Bedrock modules, the edition seam's
  answers for both, the hooks, the tests and the docs. It installs the libraries Java Edition needs. A bot
  set to Bedrock on `main` stops with a message that says to use the `bedrock` branch, and the tests that
  need the Bedrock libraries skip themselves there. Each branch's `README.md` says which game versions it
  works with. Keep that line true when a version moves.
- **`bedrock` is `main` plus what makes Bedrock run, and nothing else:** its library pins and its
  defaults, file by file under "What Differs Between the Branches" below. When the libraries release their
  Bedrock work, the branch is no longer needed.
- **Code goes into `main`, whichever edition it is for,** on a working branch cut from `main`. Java and
  Bedrock changes alike reach `bedrock` when `main` is merged into it: with a merge commit, into a working
  branch cut from `bedrock`, which goes into `bedrock` by its pull request. Do that after every release of
  `main`.
- **Never merge `bedrock`, or a branch cut from it, into `main`.** It would bring the pins. A change to the
  pins alone (a newer library commit, a library fix) is made on a working branch cut from `bedrock`.
- **To run Bedrock on a branch cut from `main`,** install `bedrock`'s libraries: `git checkout origin/bedrock
  -- package.json package-lock.json patches`, `SKIP_BUILD=1 npm ci`, then `git checkout HEAD --
  package.json package-lock.json patches`. `node_modules` isn't tracked, so it stays as installed while the
  branch changes, and the Java tests pass on those libraries too.
- **To run long Java and Bedrock live scripts at the same time,** do those three steps in a worktree of the
  working branch instead (`git worktree add --detach <a folder outside the repo> HEAD`), and run the Bedrock
  scripts from there while the Java ones run in the main checkout. Each has its own `node_modules`, so neither
  run disturbs the other's libraries. They share the CPU, so compare timings only with runs made the same
  way. Remove the worktree when done (`git worktree remove`).
- **A feature is built on `main`, for both editions where both can have it.** Its Bedrock side is answered
  at the edition seam where it needs one, and it is tested live on Java and on Bedrock. A feature that comes
  to Java first gets its Bedrock side in a task of its own, also on `main`; a question it adds to the seam
  is answered for Bedrock at once (`docs/edition-seam.md`). Everything Bedrock stays behind
  the setting, so it can't break the Java bot.
- **Keep the difference between the two branches to the pins and the defaults.**
- Every rule in this file holds on both branches.

### What Differs Between the Branches

These files, and only these, differ between `main` and `bedrock`. Every other file is the same on both.

| File | What `bedrock` has |
|---|---|
| `package.json`, `package-lock.json` | The Bedrock library pins, and `overrides` that make the whole tree use them |
| The patches in `patches/` whose line numbers the pins move (today mineflayer-pathfinder's, prismarine-block's and prismarine-physics'), and mineflayer's, which also patches a file only the Bedrock pin has (`lib/bedrock_plugins/digging.js`) | The same changes, at the pinned branches' line numbers, and that file's fix |
| `settings.js`, `src/mindcraft/public/settings_spec.json` | The Bedrock defaults: `minecraft_edition` `"bedrock"`, `minecraft_version` `"auto"`, `port` 19132. Only those values differ; the keys and comments are the same |
| `docs/core-hooks.md` | The pins, under "For Bedrock Edition", and the two rows of "Housekeeping Edits" about the files above |
| `CHANGELOG-bedrock.md` | Only on `bedrock`: the releases of its pins alone |

- **Check it** with `git diff --stat origin/main origin/bedrock`. It lists these files, ten of them (four
  patches), and no others. Any other file in it is a change that belongs on `main`, or a merge that kept the
  wrong side.
- **When `main` is merged into `bedrock`,** a conflict in any other file is settled by taking `main`'s
  version (`git checkout origin/main -- <file>`). In these files, keep `bedrock`'s pins and defaults and take
  the rest from `main`.
- **A new difference is a decision, not a side effect.** Add it to this table in the same pull request, and
  keep it to dependencies and defaults. Code only Bedrock needs still goes on `main`, behind the setting.

## Fixes to Inherited Code

A fix to code this fork inherited is made on the working branch, so this fork has it with the work it was
found in, and is kept in a shape that can be offered back exactly as it stands. No second fork is needed:
this repository is a GitHub fork of Mindcraft-CE and holds the fix branches too.

**Mindcraft-CE's own code:**

1. **Make the fix on the working branch, with its test, as a commit of its own,** its changelog and
   `ATTRIBUTION.md` lines in the same commit like any other change. Nothing else from this fork goes in
   it: no fork modules or helpers, no fork docs. Then the fix itself can be taken as it is.
2. **If it can go upstream, break it off:** a branch named `fix/<what-it-fixes>`, cut from
   `upstream/develop` (fetched first), with the fix's commit cherry-picked onto it, less this fork's
   changelog and `ATTRIBUTION.md` lines (`git cherry-pick -n`, undo those files, commit with the same
   message). A file the fix adds goes without this fork's `// SPDX-License-Identifier: CC0-1.0` line:
   Mindcraft-CE marks none of its files that way, and the file comes under its license like the rest. The
   same holds for a file offered to a library. Mindcraft-CE takes pull requests on `develop`, the branch this
   fork is built on, so the branch holds the fix and nothing else. If the code being fixed has changed on `develop` since this fork last
   merged it, make the fix again there by hand rather than carry this fork's version over. The test must pass on
   Mindcraft-CE's code: a test that leans on this fork's code is rewritten there to use only
   Mindcraft-CE's. `develop` has no `npm test` script, so run its tests with `node --test tests/*.test.js`.
   The fix branch is never merged anywhere in this repository; the working branch already has the fix.
3. **Offer it before the working branch's pull request merges:** ask the maintainer once the fix branch
   is ready, and when they say so, push the fix branch to `origin` and open a pull request from it to
   Mindcraft-CE's `develop`. Offering first means its line in `docs/upstream.md` (below) goes into the
   working branch's own pull request, instead of waiting for another release. **One fix per pull
   request**. More fixes go together only when they are the same mistake in the same place. Search
   Mindcraft-CE's pull requests first: one it already closed for the same change means it was declined.
4. When Mindcraft-CE merges it, the next merge of its code brings a change this fork already has, and goes
   in cleanly.

**Every fix offered upstream, to Mindcraft-CE or a library, gets a line in `docs/upstream.md`** when it is
offered, on the working branch the fix came from, so the line ships in that branch's pull request. Its line
comes out once it is merged and this fork is on a release that has it; a declined one stays, marked
declined.

**Libraries** (mineflayer, minecraft-protocol, minecraft-data, prismarine-*, the pathfinder):

- **When a fix or a newer game version exists upstream but isn't released,** point `package.json` at it: a
  `github:` dependency pinned to a commit, plus `overrides` so every package in the tree uses the same
  copy. This is how this fork gets work other people have done without patching anything itself.
- **Point at the library's own branch** when one branch has everything. When the pieces are in several
  places (open pull requests, or a fix of this fork's own), fork that library, combine them on a branch
  there, and point at that. Offer this fork's own fix to the library as its own pull request, the same way
  as above.
- **If Mindcraft-CE pins a patch for that library,** redo the patch for the new commit, or carry it on the
  fork branch.
- **List every pin** under "Dependencies Pinned to a Branch" in `docs/core-hooks.md`: what, which commit,
  why, and which release will replace it. **Go back to the npm release** as soon as one has the change.

## Licenses and Credit

- Inherited code is MIT. What this fork adds is CC0 1.0. `ATTRIBUTION.md` says which files are which.
- **A new source file written for this fork starts with `// SPDX-License-Identifier: CC0-1.0`** and is added
  to the list in `ATTRIBUTION.md`. Its copy on a branch offered upstream leaves that line off (see "Fixes to
  Inherited Code").
- **Before copying code from another project, check its license allows it.** Keep that project's notice with
  the code and add a row to `ATTRIBUTION.md`. An idea taken without code gets a line there too.
- **No strong copyleft.** The repository stays MIT and CC0, and a strong copyleft license would pull the work
  that uses it under its own terms. Never copy or closely port code under GPL-2.0, GPL-3.0 or AGPL-3.0 (or
  "or later" versions of them). Copy only from permissive licenses: MIT, BSD, ISC, Apache-2.0, CC0,
  Unlicense. For weak copyleft (LGPL, MPL), or a project with no license at all, ask the maintainer first.
- **Check a new dependency's license before adding it.** A new direct dependency must not be under a strong
  copyleft license, and gets a row under "Libraries" in `ATTRIBUTION.md`. A library pinned to a fork keeps
  the library's license; check that the fork does too.

## Changelog and Versions

- `CHANGELOG.md` follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Every change a person
  running the bot would notice adds a line under **Unreleased**, in the same commit or branch.
- Versions follow [Semantic Versioning](https://semver.org/). **Every pull request into `main` or `bedrock`
  is a release:** it moves the Unreleased lines under a new version heading with its date, and sets the
  same version in `package.json`.
- **A version has a part for each edition:** `1.0.0-bedrock.1.0.0` is Java Edition's `1.0.0` and Bedrock
  Edition's `1.0.0`, and each part follows Semantic Versioning by itself. A change only a Java player would
  notice bumps the first part. One only a Bedrock player would notice (a Bedrock answer at the edition seam,
  the Bedrock module, a pin) bumps the last. A change to code both editions run bumps both.
- **`main` and `bedrock` carry the same version,** except after a release of `bedrock`'s pins alone: that
  bumps the Bedrock part on `bedrock`, and the next release of `main` takes a Bedrock part above it, so no
  number is used twice. The lines for such a release go in `CHANGELOG-bedrock.md`, which only `bedrock`
  has; every other line goes in `CHANGELOG.md`, on `main`.

**Making a release:**

1. On the working branch, every commit passes `npm test` and every live script passes on its tip (Java,
   and Bedrock on `bedrock`'s libraries when the change reaches Bedrock), with the narrow view and seeing
   all around: `node tests/live/fleet.js --suite=java,bedrock` runs both editions' scripts both ways, spread
   over the machines in `fleet.json` (or the machine running it, without one), with each edition's libraries taken to
   them (Bedrock's from `origin/bedrock`: fetch first). Fair play's view can be either, and people use both.
   The routes are run once in full on that tip too, on both editions: `node tests/live/fleet.js
   --routes=java,bedrock`, with its default of two trips of each route on each edition and nothing else in the
   round, so every release's record counts the same trips and compares with the last. They don't gate the
   release: a trip over natural land can miss. Read how many trips arrive on each route, and look into a route
   that does worse than it has been doing:
   `node tests/live/round_check.js <round> --against=release` compares it with the last release's routes, kept
   in `tests/live/route_results/`, and also counts the trips that stood trapped, died in a loop, dug or swam
   more than before.
   The `fix/` branches it broke off are offered upstream, when the maintainer says so, and their lines are in
   `docs/upstream.md`.
2. A last commit, "Release X": the Unreleased lines move under a heading with the version and the date,
   under a short paragraph that says what the release is about (that section becomes the GitHub release's
   notes, step 3), with its compare link at the bottom of `CHANGELOG.md`; the version goes in `package.json` and in both
   places at the top of `package-lock.json`. With the version set, run `node
   tests/live/fairplay_perception_bench.js --record`: it must pass against the last release's timings, and
   its result, a file in `tests/live/perception_bench_results/`, goes in this commit. So does the full route round's
   record, from that round on the final commit alone (never reruns or extra trips added to it): `node
   tests/live/round_check.js <round> --record` keeps it in `tests/live/route_results/`.
   Each release's records are a file of their own, named after its tag on another line than the main one
   (`framework-vX.json`, `tests/helpers/release_records.js`), so this commit adds two files. Only for a release,
   not for each commit on a working branch.
3. When approved, push the branch and open its pull request into `main`. Once it is merged,
   put a signed, annotated tag `vX` on the merge commit and push the tag. **Every release is a GitHub
   release, not only a tag:** pushing the tag runs `.github/workflows/release.yml`, which publishes the
   release `vX` with the version's changelog section as its notes (`.github/release_notes.js`; on `bedrock`
   the pins' section of `CHANGELOG-bedrock.md` follows). Check it is there (`gh release view vX`). If the
   workflow failed, run it by hand for the tag (`gh workflow run release.yml -f tag=vX`), which also puts
   the notes right on a release that has them wrong. A release of `bedrock`'s pins alone is tagged and
   released the same way, on its merge commit into `bedrock`.
4. Then bring it to `bedrock`: merge `main` into a working branch cut from `bedrock` (with any pin changes),
   check `git diff --stat origin/main origin/bedrock` lists only the files in "What Differs Between the
   Branches", and open its pull request into `bedrock`.
5. After both merge: `git fetch --prune`, fast-forward the local `main` and `bedrock`, and delete the local
   working branches. The `fix/` branches were already offered, in step 1.

## Code Style

- Comment generously, and keep each comment to **the code as it is now**: what it does, what it is for, and
  why it is built this way. Keep comments simple and high-level.
- **A comment never tells what led to the code:** how it used to fail, how the fix was found, or other ways it
  could go wrong. That story goes in the commit message, and a failure worth guarding against goes in a test.
  Reread each new comment as someone who never knew the bug existed.
- A comment doesn't point at other code by where it sits ("above", "below"): that goes stale when code moves.
- The same holds for comments in a fix offered upstream.
- Commit messages explain the overall intent in plain language, and what led to the change. The diff shows the
  details.
- Match the surrounding style: 4-space indentation in JavaScript, ES modules.

## Testing

- **Tests first.** Use Node (see `.nvmrc`), then `npm test`.
- Fair-play tests are `tests/fairplay/*.test.js`, perception tests are `tests/perception/*.test.js`, route-planning tests are `tests/legs/*.test.js`, world-memory tests are `tests/memory/*.test.js`, scope tests are `tests/scope/*.test.js`,
  chest-sorting tests are `tests/storage/*.test.js`, smelting tests are `tests/smelting/*.test.js`, threat-reflex tests are `tests/reflexes/*.test.js`,
  good-neighbor tests are `tests/neighbor/*.test.js`, farming tests are `tests/farming/*.test.js`, stuck-recovery tests are `tests/recovery/*.test.js`, tool-care tests are `tests/toolcare/*.test.js`, trip tests are `tests/trips/*.test.js`, self-prompting tests are `tests/self_prompting/*.test.js`, training-trace tests are `tests/training/*.test.js`, corridor tests are `tests/corridor/*.test.js`, and the framework's own are `tests/framework/`, `tests/body/`, `tests/action/` and `tests/turn/` (the runner globs `tests/**/*.test.js`); helpers go in `tests/helpers/`.
- **A fork module's unit tests go in a folder named for it** (`tests/fairplay/` for `src/agent/fairplay/`). Tests of
  code inherited from Mindcraft-CE, and of the live harness, stay flat in `tests/`, where Mindcraft-CE keeps its own:
  a fix offered upstream brings its test at that path, so a later merge of it lands on the same file.
- Live scenarios in `tests/live/` start their own throwaway server and make no model calls, so they are free
  to run. They need Java 25 and a 26.3 server jar: set `MC_TEST_JAVA` and `MC_TEST_SERVER_JAR`.
- `tests/live/fairplay_perception_bench.js` times perception and is run only when making a release (see
  "Changelog and Versions"). Its results are kept per seed and game version; a new game version starts a
  new line of them, with nothing to compare against until the next release.
- **A live scene is written once, for both editions.** A script asks `tests/live/stage.js` for its server, its
  bot's settings and whatever the two consoles write differently, and runs on a Java server by default and on a
  Bedrock one with `--edition=bedrock`. What an edition can't do goes behind a stage method, not into a second
  script. Both suites in `tests/live/live_suites.js` list the same scripts; a script for one edition alone is only
  for something the other edition doesn't have.
- On Bedrock the live scripts run on `bedrock`'s libraries. Each starts its own throwaway Bedrock server in
  Docker, as it starts a Java one from a jar, so they need Docker
  (`tests/helpers/bedrock_server.js`; `docs/bedrock.md`, "A Throwaway Server"). `BEDROCK_TEST_HOST` points them
  at a server that is already running instead (`tests/live/bedrock-server/` has one ready to start). Never
  point them at a world worth keeping. `node tests/live/fleet.js --suite=bedrock` runs them all. They make no model calls either.
- **Ask first** before anything that calls a paid model API. Model behavior is random, so tests that involve
  a model report a success rate over several runs, not a single pass or fail.

## Fair Play

- Everything that *decides* (the model's prompt, command results, skill target choice, reflexes, generated
  code, and the route a walk takes) gets world information only through perception (`src/agent/perception/`),
  under fair play's rules. Perception is the one place that reads the raw world to find something, and it
  imports nothing from fair play, world memory or any other module of this fork.
- Route planning is covered by `src/agent/legs/fair_legs.js`, which answers the pathfinder's questions about blocks and
  mobs from perception and takes a cell never seen for open ground. The corridor map (`src/agent/corridor/`)
  holds only where the bot walked, what failed, ground read from world memory, and the skyline from
  `perception/skyline.js`; it never reads the world itself, and what it holds is a price, never a wall. Only the walking itself (the
  step-by-step physics, and where exactly to stand) reads raw world data. Text about routes must not name
  unseen things.
- New or ported skills must not call `bot.findBlocks`, `bot.findBlock`, `bot.nearestEntity`, `bot.entities`
  or `bot.players[…].entity` directly; use `world.*`. A lint test enforces this. They plan walks with the
  pathfinder, never with a search of their own over `bot.blockAt`, so that fair legs cover them.
- World memory records only what was in view. The memory store (`cells.js`, `things.js`, `trail.js`,
  `places.js`, `changes.js`) never touches the game and keeps names, never the game's numbers for blocks
  or states; only `recorder.js` reads the world, only `navigator.js` drives the pathfinder, and only
  `kinds.js` knows what a chest or a door is. What a seen cell means once the recorder has read it
  (`noticing.js`) is plain code too, handed names and positions.
- Good-neighbor rules are enforced in code: don't break player builds, loot protected chests, or attack
  players and their animals.
- Keep code writing (`allow_insecure_coding`) off unless it runs inside the fair-play code runner.
