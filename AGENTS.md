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
  keeps its files in; no setting of its own), `src/agent/storage/` (chest sorting, behind the `chest_sorting` setting), `src/agent/stash/` (storing valuables, behind the `stash_valuables` setting), `src/agent/smelting/` (smelting,
  behind the `smelting` setting), `src/agent/reflexes/` (the threat reflexes, behind the `threat_reflexes` setting), `src/agent/neighbor/`
  (good-neighbor rules, behind the `good_neighbor` setting), `src/agent/explore/` (exploring, behind the `explore` setting), `src/agent/farming/`
  (tending fields, behind the `farming` setting), `src/agent/build_plans/` (building from a plan, behind the `build_plans` setting), `src/agent/past_talk/` (looking up old talk, behind the `past_talk` setting), `src/agent/recovery/` (stuck recovery, behind the `stuck_recovery` setting), `src/agent/toolcare/` (the tools a walk digs with, behind the `tool_care` setting), `src/agent/trips/` (trips that say how they may get there, behind the `trips` setting), `src/agent/owner_notes/` (what the owner wrote for the bot to go by, behind the `owner_notes` setting), `src/agent/goal_keeping/` (a goal's plan, notes and waiting, behind the `goal_keeping` setting), `src/agent/brain_lookups/` (what the Brain can look up before it hands out a job, behind the `brain_lookups` setting), `src/agent/situation/` (what is worth acting on, told with each request, behind the `situation` setting), `src/agent/player_looks/` (where a player who speaks looks, behind the `player_looks` setting), `src/agent/hand_overs/` (a bot waits for what another brings it, behind the `hand_overs` setting), `src/agent/teamwork/` (what a helper and its lead say to each other, for bots whose profile names a `lead`; `src/mindcraft/teams.js` hands it on), `src/agent/bag_changes/` (what an action changed in the bag, told with its result, behind the `bag_changes` setting), `src/agent/failure_log/` (what the bot fails at, counted for its owner, behind the `failure_log` setting), `src/agent/run_log/` (how a run goes, written into its trace, alarms and the scorecard, behind the `run_log` setting), `src/agent/short_tools/` (a short list of tools for a job, behind the `short_tool_list` setting), `src/agent/budget/` (what the bot says of its usage limits, on when `usage_budget` sets one), `src/agent/death_recovery/` (what a death took and whether to go back for it, behind the `death_recovery` setting), `src/agent/locator/` (players out of view, by the locator bar and name tags, behind the `find_players` setting), `src/agent/nights/` (a bed or a shelter for the night, behind the `nights` setting), `src/agent/safety_back/` (safety the model switched off comes back on, behind the `safety_back` setting), `src/agent/defend_friends/` (standing up for the people around, behind the `defend_friends` setting), `src/agent/browser_view/` (the page that shows a person what the bot sees, behind the `render_bot_view` setting), `src/agent/told_once/` (what a server says once, kept for modules set up later; always on), `src/agent/self_prompting/` (Mindcraft-CE's own self-prompting, `!goal`, as a module that is always on), `src/agent/vision/` (Mindcraft-CE's camera as a module, behind `allow_vision`, off while fair play limits sight), `src/agent/tick_reflexes/` (Mindcraft-CE's reflexes on the physics tick, always on), `src/agent/character/` (who the bot is, behind the `agent_mode` setting), `src/agent/addressing/` (whom a line of open chat is for, behind the `addressing` setting), `src/agent/people/` (the people a companion knows, behind the `people` setting), `src/agent/diary/` (a companion's diary, behind the `diary` setting), `src/agent/wishes/` (what a companion does with free time, behind the `wishes` setting), `src/agent/projects/` (the bot's end of the project list several bots share, behind the `shared_projects` setting; the list itself is the MindServer's, in `src/mindcraft/projects/`), `src/agent/quick_actions/` (short orders the Brain carries out itself, behind the `quick_actions` setting), `src/agent/live_log/` (what the bot does, for the MindServer page, behind the `live_log` setting), `src/agent/page/` (what the page may ask of a bot, and what a person does to it from there; always set up, and doing nothing until switched on), `src/agent/training/` (training traces, behind the `training` setting) and
  `src/agent/corridor/` (long walks planned on a tile map, behind the `corridors` setting, and routed over Cartography's map first when it is on). `src/agent/edition/`, the edition seam, answers what depends on the edition of the game (how
  block states are numbered, how a chunk section lists its blocks, sounds, operator rights, what a block
  entity holds, how a stack is moved); those modules ask it instead of reading game data shapes or packets
  themselves. `docs/edition-seam.md` lists its questions, and says when new code must ask it and how to
  add a question. Read it before writing code that reads state numbers, chunk sections, packets, entity
  metadata or block entities.
- The Bedrock Edition code lives in `src/agent/bedrock/`, behind the `minecraft_edition` setting. It runs
  on the same library forks as the Java bot (see "Two Editions, One Branch").
- Edits to files that came from Mindcraft-CE are small hooks, each listed in `docs/core-hooks.md`.
- `docs/fair-play.md` explains what fair play does, its switches, its limits and the code layout. Read it
  before changing anything under `src/agent/fairplay/`. `docs/perception.md` does the same for
  `src/agent/perception/`, `docs/route-planning.md` for `src/agent/legs/`, `docs/world-memory.md` for
  `src/agent/memory/`, `docs/chest-sorting.md` for `src/agent/storage/`, `docs/smelting.md` for `src/agent/smelting/`, `docs/threat-reflexes.md` for
  `src/agent/reflexes/`, `docs/good-neighbor.md` for `src/agent/neighbor/`, `docs/explore.md` for `src/agent/explore/`, `docs/finding-players.md` for `src/agent/locator/` and `src/agent/player_looks/`, `docs/storing-valuables.md` for `src/agent/stash/`, `docs/farming.md` for
  `src/agent/farming/`, `docs/building-plans.md` for `src/agent/build_plans/`, `docs/past-talk.md` for `src/agent/past_talk/`, `docs/stuck-recovery.md` for `src/agent/recovery/`, `docs/tool-care.md` for `src/agent/toolcare/`, `docs/trips.md` for `src/agent/trips/`, `docs/brain.md` for `src/agent/owner_notes/`, `src/agent/goal_keeping/`, `src/agent/brain_lookups/` and `src/agent/situation/`, `docs/tool-results.md` for `src/agent/bag_changes/`, `docs/failure-log.md` for `src/agent/failure_log/`, `docs/run-reports.md` for `src/agent/run_log/`, `docs/short-tool-list.md` for `src/agent/short_tools/`, `docs/nights-and-deaths.md` for `src/agent/death_recovery/` and `src/agent/nights/`, `docs/threat-reflexes.md` for `src/agent/safety_back/`, `docs/companions.md` for `src/agent/defend_friends/`, `docs/companions.md` for `src/agent/character/`, `src/agent/addressing/`, `src/agent/people/`, `src/agent/diary/`, `src/agent/wishes/`, `src/agent/quick_actions/` and `src/agent/teamwork/`, `docs/shared-projects.md` for `src/agent/projects/`, `src/mindcraft/projects/` and `src/agent/hand_overs/`, `docs/browser-view.md` for `src/agent/browser_view/`, `docs/training-traces.md` for `src/agent/training/`, `docs/mindserver-page.md` for `src/agent/live_log/` and the page, and `docs/corridors.md` for `src/agent/corridor/`.
- `docs/framework.md` is how a module attaches to an agent: the manifest in its `index.js`, the kernel in
  `src/agent/framework/`, lifetimes, the list in `src/agent/modules.js` whose order is the order, and the
  **points** a module stands at: slots, pipelines and registries, with a map of the agent's loops and a table of
  every point there is. Read it before adding a module, changing when one attaches, or giving a feature a say
  in something the agent does. The points themselves are in `src/agent/turn/` (a message coming in, the agent's
  turn at it, what the bot says, a result), `src/agent/action/` (every action, and what runs the code the model
  writes), `src/agent/body/` (the bot's own methods), `src/agent/tick/` (the modes, and what Mindcraft-CE's combat
  and tick reflexes leave to a module), `src/agent/commands/points.js` (the commands), `src/agent/points.js`
  (the agent's saved places), `src/agent/library/points.js` (what the inherited skills ask),
  `src/agent/library/route_search.js` (what the pathfinder asks as it plans a route), `src/agent/topography/points.js`
  (what the map is fed), `src/agent/agents/points.js` (the Brain's tools), `src/models/points.js` (what the agent asks of models)
  and each module's own `points.js`.
- `README.md` says what the fork is and how it differs from its sources. `CHANGELOG.md` records what
  changed in each version, for both editions. Two others are closed records, and nothing is added to them:
  `CHANGELOG-bedrock.md`, from before 2.0.0, when a `bedrock` branch pinned Bedrock Edition's libraries apart, and
  `CHANGELOG-framework.md`, from before 3.0.0, when a `framework` branch had releases of its own.
- Setup and configuration are Mindcraft-CE's guides in `docs/`, indexed in `docs/README.md`, with a
  `docs/site-meta.json` entry each for CE's docs site. A page in `docs/` keeps their format: one leading `#`
  title, relative `.md` links, GitHub callouts only, no front matter. A new page about the bot gets an
  entry in `docs/site-meta.json` and a line in `docs/README.md`; `docs/core-hooks.md`, `docs/library-forks.md`
  and `docs/upstream.md`, about this fork's own upkeep, get neither.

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

That covers code, comments, docs, test fixtures, commit messages, branch names and committed logs. It covers
everything written on GitHub just as much, here and in other people's repositories: pull requests, issues, comments,
reviews and release notes. An edit there keeps the old text in its history for anyone to open, so read it through
before posting. When a result depends on the computer, say what matters to the reader ("a slow computer", "a CPU core
shared with two busy programs", "Linux without a compiler"), never which computer it was, how many there are, or
what is in them. Credit to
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
- **A setting says when a change of it is taken up:** `applies` in `settings_spec.json`, `live` wherever it can be. Read it
  when it is needed, or name it in the module's `settings` (`docs/framework.md`, "Settings That Change"); one that is
  copied at the start is taken up again in `src/agent/live_settings.js`.
- **A setting has a place on the MindServer page:** one section in `src/mindcraft/public/settings_sections.js`, and a line in
  `SETTING_NEEDS` there when it does nothing without another setting.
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
- **Branches:** `main` holds everything, for both editions: the code, the library pins, the tests and the
  docs (see "Two Editions, One Branch").
- **`main` changes only by a pull request** that says what it brings and bumps the version (see
  "Changelog and Versions"). Nothing is committed or merged straight onto it.
- **Work happens on a working branch,** named for what it adds and cut from `main`. A task stays on its
  branch until all of it is done and tested, then goes in as one pull request.
- **Fixes found along the way are made on the working branch,** and reach `main` with its pull
  request. A fix that could go upstream is also broken off onto a small branch of its own, to offer it
  there (see "Fixes to Inherited Code").
- **Pull requests are merged with a merge commit,** never squashed or rebased, so each commit stays as it
  was made. With `gh`, name this repository (--repo ...), the checkout also has Mindcraft-CE as a remote, and `gh` may
  pick it.

## Two Editions, One Branch

Minecraft's two editions speak different protocols. Both run on the same libraries: this fork's own forks of
them, which carry the unreleased Java and Bedrock work (`docs/library-forks.md`). So there is one branch,
with one copy of the code and one set of libraries, and a setting picks the edition.

- **`main` holds all of the code and all of the libraries, for both editions:** the Java and the Bedrock
  modules, the edition seam's answers for both, the hooks, the tests and the docs, and the library pins.
- **`minecraft_edition` is the one setting that picks the edition.** It is `"java"` by default; set to
  `"bedrock"`, the bot plays Bedrock. The server's version and port follow it while `settings.js` leaves them
  `null` (`docs/core-hooks.md`, hooks B1 and B3). `README.md` says which game versions each edition works
  with. Keep that line true when a version moves.
- **A feature is built for both editions where both can have it.** Its Bedrock side is answered
  at the edition seam where it needs one, and it is tested live on Java and on Bedrock. A feature that comes
  to Java first gets its Bedrock side in a task of its own; a question it adds to the seam
  is answered for Bedrock at once (`docs/edition-seam.md`).
- **Everything Bedrock stays behind the setting,** so it can't break the Java bot. The libraries' Bedrock code
  is behind the edition too: a Java bot runs on it, and the Java live suite is what shows it stays out of the
  way.
- **To run long Java and Bedrock live scripts at the same time,** run the Bedrock scripts from a worktree of the
  working branch (`git worktree add --detach <a folder outside the repo> HEAD`, then `SKIP_BUILD=1 npm ci`
  there) while the Java ones run in the main checkout. They share the CPU, so compare timings only with runs
  made the same way. Remove the worktree when done (`git worktree remove`).
- **Until 2.0.0 there was a `bedrock` branch beside `main`,** for the libraries Bedrock Edition needed and its
  defaults. Old releases, tags and changelog entries name it; nothing is done with it now.
- **Until 3.0.0 there was a second line of releases,** on a `framework` branch (tags `framework-vX`): the same bot,
  rebuilt around the kernel that `main` is on now. Its history is part of `main`'s, and nothing is done with it now.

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
   Mindcraft-CE's. Run its tests with `npm test` there.
   The fix branch is never merged anywhere in this repository; the working branch already has the fix.
3. **Offer it before the working branch's pull request merges:** ask the maintainer once the fix branch
   is ready, and when they say so, push the fix branch to `origin` and open a pull request from it to
   Mindcraft-CE's `develop`. Offering first means its line in `docs/upstream.md` (below) goes into the
   working branch's own pull request, instead of waiting for another release. **One fix per pull
   request**. More fixes go together only when they are the same mistake in the same place. Search
   Mindcraft-CE's pull requests first: one it already closed for the same change means it was declined.
4. When Mindcraft-CE merges it, the next merge of its code brings a change this fork already has, and goes
   in cleanly.

**Every fix offered to Mindcraft-CE gets a line in `docs/upstream.md`** when it is offered, on the working
branch the fix came from, so the line ships in that branch's pull request. Its line comes out once it is
merged there; a declined one stays, marked declined. A fix offered to a
library is tracked in that library fork's `FORK.md` instead (below).

**Libraries** (mineflayer, minecraft-protocol, minecraft-data, prismarine-*, the pathfinder,
bedrock-protocol): every one this fork can't take from an npm release comes from a fork under `lantern-eight`,
all kept the same way. [docs/library-forks.md](docs/library-forks.md) says how; read it before touching a pin.

- **Pin only a tag of a fork's `integration` branch** (`v<version>-int.<n>`), with `overrides` so every
  package in the tree uses the same copy. The one set of pins serves both editions.
- **A change to a library runs that library's whole test suite before it is tagged or offered upstream.** The work
  starts here, in Mindcraft, but others build on these libraries, and a scene passing here says nothing of the rest
  of them. Write the test first and see it fail, then run all of the library's tests and its lint before and after
  the change; the same few may fail, no new one. `docs/library-forks.md` ("Testing a Fork") says how, and each fork's
  `FORK.md` what its own suite takes and what already fails in it.
- **A fix to a library is made in its fork, never in `patches/`:** a `fix/<name>` branch from upstream's
  `master`, merged into `integration` with its row in that fork's `FORK.md`, then a new tag, then the pin moved
  here on a working branch. It is offered upstream once this fork's release has it, and its pull request goes
  in that row.
- **Someone else's unreleased work** (a newer game version, a fix in an open pull request) is merged into the
  fork's `integration` the same way, never pinned straight from their branch.
- **If Mindcraft-CE pins a patch for that library,** the patch stays in `patches/` as Mindcraft-CE's, made
  again for the new pin's line numbers.
- **List every pin** under "Dependencies Pinned to a Branch" in `docs/core-hooks.md`: the fork, the tag, why
  in a line, and which release will replace it. What each fork carries is in its `FORK.md`, not here. **Go back
  to the npm release** as soon as one has all of it.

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
- Versions follow [Semantic Versioning](https://semver.org/), one version for both editions. **Every pull
  request into `main` is a release:** it moves the Unreleased lines under a new version heading with its date,
  and sets the same version in `package.json`.
- **Releases before 2.0.0 had a version in two parts,** one for each edition (`1.54.2-bedrock.1.57.2`), from
  the time `bedrock` was a branch of its own. Their tags, changelog headings and record files keep those
  names, and the tools that order releases take both forms (`tests/helpers/release_records.js`).

**Making a release:**

1. On the working branch, every commit passes `npm test` and every live script passes on its tip (Java,
   and Bedrock when the change reaches Bedrock), with the narrow view and seeing
   all around: `node tests/live/fleet.js --suite=java,bedrock` runs both editions' scripts both ways, spread
   over the machines in `fleet.json` (or the machine running it, without one), with this checkout's libraries taken to
   them for both editions. Fair play's view can be either, and people use both. Java's suite also plays a few
   scripts on the game version before the current one, which people may still name (`OLDER_JAVA` in
   `tests/live/live_suites.js`; the table shows them apart): what fails there is fixed too, or `README.md` stops
   saying that version is played.
   To find a bug that comes and goes, repeat its one step (`--scene=bedrock:<script>:12:--only=<step> --repeat=10`),
   and with `--slow` when it shows only on a busy machine. That is a way to find it, not a round a release has to pass.
   The routes are run once in full on that tip too, on both editions: `node tests/live/fleet.js
   --routes=java,bedrock`, with its default of two trips of each route on each edition and nothing else in the
   round, so every release's record counts the same trips and compares with the last. They don't gate the
   release: a trip over natural land can miss. Read how many trips arrive on each route, and look into a route
   that does worse than it has been doing:
   `node tests/live/round_check.js <round> --against=release` compares it with the last release's routes, kept
   in `tests/live/route_results/`, and also counts the trips that stood trapped, died in a loop, dug or swam
   more than before. A route that release didn't have is shown by itself, in no total.
   The `fix/` branches it broke off are offered upstream, when the maintainer says so: Mindcraft-CE's with their
   lines in `docs/upstream.md`, a library's with its row in that fork's `FORK.md`.
2. A last commit, "Release X": the Unreleased lines move under a heading with the version and the date,
   under a short paragraph that says what the release is about (that section becomes the GitHub release's
   notes, step 3), with its compare link at the bottom of `CHANGELOG.md`; the version goes in `package.json` and in both
   places at the top of `package-lock.json`. With the version set, run `node
   tests/live/fairplay_perception_bench.js --record`: it must pass against the last release's timings, and
   its result, the file `tests/live/perception_bench_results/X.json`, goes in this commit. So does the full route round's
   record, from that round on the final commit alone (never reruns or extra trips added to it): `node
   tests/live/round_check.js <round> --record` keeps it in `tests/live/route_results/X.json`.
   Each release's records are a file of their own, named after it, so this commit adds two files. Only for a release, not for each commit on a working branch.
3. When approved, push the branch and open its pull request into `main`. Once it is merged,
   put a signed, annotated tag `vX` on the merge commit and push the tag. **Every release is a GitHub
   release, not only a tag:** pushing the tag runs `.github/workflows/release.yml`, which publishes the
   release `vX` with the version's changelog section as its notes (`.github/release_notes.js`). Check it is there (`gh release view vX`). If the
   workflow failed, run it by hand for the tag (`gh workflow run release.yml -f tag=vX`), which also puts
   the notes right on a release that has them wrong.
4. After it merges: `git fetch --prune`, fast-forward the local `main`, and delete the local working
   branch. The `fix/` branches were already offered, in step 1.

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
  good-neighbor tests are `tests/neighbor/*.test.js`, farming tests are `tests/farming/*.test.js`, building-plan tests are `tests/build_plans/*.test.js`, past-talk tests are `tests/past_talk/*.test.js`, stuck-recovery tests are `tests/recovery/*.test.js`, tool-care tests are `tests/toolcare/*.test.js`, trip tests are `tests/trips/*.test.js`, explore tests are `tests/explore/*.test.js`, player-finding tests are `tests/locator/*.test.js` and `tests/player_looks/*.test.js`, valuables tests are `tests/stash/*.test.js`, the Brain's are `tests/owner_notes/`, `tests/goal_keeping/`, `tests/brain_lookups/` and `tests/situation/`, camera tests are `tests/vision/*.test.js`, edition-seam tests are `tests/edition/*.test.js`, Bedrock tests are `tests/bedrock/*.test.js`, bag-change tests are `tests/bag_changes/*.test.js`, failure-log tests are `tests/failure_log/*.test.js`, run-log tests are `tests/run_log/*.test.js`, short-tool-list tests are `tests/short_tools/*.test.js`, usage-limit tests are `tests/budget/*.test.js`, live-log tests are `tests/live_log/*.test.js`, tests of what a server says once are `tests/told_once/*.test.js`, tests of the agent system's own parts are `tests/agents/*.test.js`, MindServer page tests are `tests/page/*.test.js`, death-recovery tests are `tests/death_recovery/*.test.js`, night tests are `tests/nights/*.test.js`, tests of safety that comes back are `tests/safety_back/*.test.js`, of standing up for people `tests/defend_friends/*.test.js`, companion tests are in `tests/character/`, `tests/addressing/`, `tests/people/`, `tests/diary/`, `tests/wishes/` and `tests/quick_actions/`, shared-project tests are `tests/projects/*.test.js`, hand-over tests are `tests/hand_overs/*.test.js`, tests of a helper and its lead are `tests/teamwork/*.test.js`, browser-view tests are `tests/browser_view/*.test.js`, self-prompting tests are `tests/self_prompting/*.test.js`, training-trace tests are `tests/training/*.test.js`, corridor tests are `tests/corridor/*.test.js`, and the framework's own are `tests/framework/`, `tests/body/`, `tests/action/` and `tests/turn/` (the runner globs `tests/**/*.test.js`); helpers go in `tests/helpers/`.
- **A fork module's unit tests go in a folder named for it** (`tests/fairplay/` for `src/agent/fairplay/`). Tests of
  code inherited from Mindcraft-CE, and of the live harness, stay flat in `tests/`, where Mindcraft-CE keeps its own:
  a fix offered upstream brings its test at that path, so a later merge of it lands on the same file.
- Live scenarios in `tests/live/` start their own throwaway server and make no model calls, so they are free
  to run. They need Java 25 and a 26.4 server jar: set `MC_TEST_JAVA` and `MC_TEST_SERVER_JAR`.
- `tests/live/fairplay_perception_bench.js` times perception and is run only when making a release (see
  "Changelog and Versions"). Its results are kept per seed and game version; a new game version starts a
  new line of them, with nothing to compare against until the next release.
- **A live scene is written once, for both editions.** A script asks `tests/live/stage.js` for its server, its
  bot's settings and whatever the two consoles write differently, and runs on a Java server by default and on a
  Bedrock one with `--edition=bedrock`. What an edition can't do goes behind a stage method, not into a second
  script. Both suites in `tests/live/live_suites.js` list the same scripts; a script for one edition alone is only
  for something the other edition doesn't have.
- On Bedrock each live script starts its own throwaway Bedrock server in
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
