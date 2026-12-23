# Changelog for the framework Branch

A closed record. From 1.0.0-bedrock.1.0.0 to 2.1.0 this project had a framework line beside `main`: the same bot, rebuilt
around a kernel that every feature plugs into as a module ([docs/framework.md](docs/framework.md)), on a `framework`
branch with versions of its own (tags `framework-vX`). It started from `main`'s 1.50.1-bedrock.1.52.1, and `main`'s
releases were made again on it by hand. In 3.0.0 `main` took the framework's shape and the branch ended. Nothing is added
here: everything since is in [CHANGELOG.md](CHANGELOG.md).

A version here is the framework line's own, and is not the release of the same number in `CHANGELOG.md`.

## [2.1.0] - 2026-12-23

A release of fixes on both editions: the main line's 2.4.0, made again on this line, and what the rounds here found.
Conversations end when they should: one between two bots ends for both, a bot told to stop doesn't start again by itself,
and a model's own stop no longer drops what a player asked for. A bot gets itself out of flooded hollows, snowy woods and
caves where it used to stay stuck, and holds on at edges and ladders. On Bedrock Edition it sees every mob of its version,
no longer freezes while it looks for a block, and no longer goes down when a crafting table is slow to open. The gate that
2.0.0 could leave open behind the bot stays shut. In the full live round all 152 trips arrived and nobody died. It is built
on Mindcraft-CE's commit `8aa43f5b`.

### Changed

- **The MindServer page shows a version or port nobody set as empty,** with what the edition gives it in grey, and
  keeps it so. Each was filled in when the agent was made and then looked like a choice of yours. An agent's
  `"auto"` version and its port of `-1` stay as set too, so each start looks for the server afresh.
- **`fleet.js --slow` finds the bugs that show only on a busy computer.** It holds each run, bot and server, to one core
  with busy programs beside it. A bug that came up once in a full round, and never in twelve tries, comes up every time.
  It is a tool for finding them, not a part of a release. Many runs of one scene also go side by side on a machine now,
  where they waited for each other.

### Fixed

- **Sneaking and climbing are as in the game in more places.** A sneaking bot is held at an edge over an open
  trapdoor or a carpet, where it walked off. On Bedrock it climbs cave vines, with glow berries or without, and the
  nether's vines. An open trapdoor over a ladder is climbed on every version that has it, 26.4's poplar one too, and
  a closed one no more on 1.9 to 1.12. The fixes are in the physics fork (`v1.11.1-int.3`).
- **On Bedrock Edition the bot no longer stands still for seconds each time it looks for a block.** With fair play off, a
  search for something to collect made a million blocks one by one: 7 seconds on a fast computer, 24 on a busy one, with
  the bot frozen meanwhile and its next dig ignored by the server. It takes hundredths of a second now. Making a
  block to read there, with fair play on or off, costs a seventh of what it did. The fixes are in the mineflayer fork (`v4.39.0-int.7`) and
  the prismarine-block fork (`v1.23.0-int.2`).
- **A bot no longer misses what a server sends in the moment it connects.** Its plugins were set up a millisecond or
  more after the connection began, and a packet read before that, the login among them, was lost. The fix is u9g's, in
  the mineflayer fork (`v4.39.0-int.8`).
- **The bot wades into water a step down to fetch what fell in.** Where the bank hides the bottom, as beside a strip
  of water one block wide, no way led in, and a piece of the sugar cane it had cut was left lying there.
- **The bot finishes off what it was sent to kill.** Asked for a cow it had its back to, it could fight its memory of
  where the cow stood, swinging at the spot while the cow was a few blocks off. And a bot that had come up to a mob it
  followed could stand up to four blocks from it, out of reach, when the mob was knocked back a little and stayed
  there. Either way it went on until its time was up. The second fix is in the pathfinder fork (`v2.4.5-int.4`).
- **On a busy computer the bot no longer takes a mob in front of it to be out of reach.** Its search for a way there
  ended after a tenth of a second by the clock, before it had looked anywhere, so it hid from a fight it had the gear
  to win. The search now also goes by how far it has looked.
- **A bot shot at by an archer it can't get to no longer stands there for five seconds with its shield down.** With
  gear good enough to take the archer on, it backed out of its aim behind the shield, and then left the archer to the
  fight, while the fight left it to the reflex that had just had it. Now the fight looks at once whether there is a
  way to it, and if there is none the shield goes back up.
- **The bot knows a parched for the archer it is.** The desert's skeleton shoots a bow, and was in none of the lists
  that say so: the bot walked up to it bare-handed, raised no shield at its shots, and "fight skeletons" left it
  out. It is now treated as a bogged is, which shoots at the same pace. Both editions.
- **A model that uses the stop command goes on with what it was asked, with Brain mode off too.** Told "cancel
  the mining, then craft a chest", a bot without a Brain would call `stop` first, and that ended its own turn
  without a word: no chest, no answer, and another player's message waiting behind it was dropped as well. Its
  `stop` now halts what the bot is doing and the turn goes on, as a Task's has since 2.0.0. A model on text
  commands that writes `!stop` goes on in the same way. A player's stop, and one from the MindServer page, end
  everything as before.
- **A message sent just before a model stops the bot is answered.** A player's "make it a barrel instead" within a
  second (`listen_cooldown`) of the bot's model calling `stop`, or writing `!stop`, was thrown away, and the bot
  crafted the chest. Only a player's own stop, or the MindServer page's, drops an answer that is still waiting.
- **A bot told to stop doesn't start again by itself.** Told a plain "stop" while following someone, the bot said
  "Stopped." and followed on the next time it had been idle, after picking up an item for one; a bot working on
  a `!goal` went back to it seconds later. A plain stop now ends both, and a follow the Brain stops or replaces
  is not taken up again either. `!stop` leaves a `!goal` on, as it says when it does.
- **A Brain hears everything a player says in a row.** Of the messages sent within a second of each other
  (`listen_cooldown`), which are answered together, a Brain was given only the last: "craft a chest", "and put it by
  the well" was answered as if only the well had been mentioned. A plain "stop" followed by the next request was
  lost in the same way. It now acts at once, without waiting out that second.
- **A bot that ends a conversation with another bot tells it so.** With native tools, the default,
  `endConversation` closed the conversation on the bot's own side only. The other one waited for an answer, and was
  told after 30 seconds, then 60, 120 and so on, that none had come: a model call each time, for as long as
  it ran. The same happened with text commands when `show_command_syntax` was `"shortened"` or `"none"`, and
  after `!stfu`. Now the other bot is told in every case, and takes the end at once, busy or not. It finds it in
  its history and answers nothing: until now a goodbye was a model call of its own
  ([how](docs/agent-system.md#bots-talking-to-each-other)).
- **A bot turned away by one that is busy talking hears so every time.** The first time it was told "I'm talking to
  someone else, try again later"; from then on it got no answer, and its model was asked again and again about one
  that hadn't come. Turning it away also muddled whether the busy bot was itself waiting for an answer.
- **A bot that restarts in the middle of a conversation takes part in it fully.** It answered, but did not count the
  conversation as the one it was in: its own goal stayed paused after the end, and a partner that left the game was
  waited for without end, with every other bot turned away meanwhile.
- **A bot that restarts can take its conversation up again.** The other bot gives a partner up ten seconds after it
  left the game, and then heard nothing it said once it was back: the restarted bot talked to no one and was asked
  again and again about an answer that never came.
- **A bot asked to speak up again speaks to the bot it waits for.** When that one had not said anything yet, the
  words went to open chat, where no bot listens, so the wait went on and the model was asked again.
- **Two bots whose models fail no longer tell each other so without end.** With a provider down or a quota used up,
  each bot told the other that it was having trouble, and each such message was a request that failed again,
  several times a second. The trouble is now said in open chat, for people to see.
- **A bot cut short while it waits for another bot's first answer is told so.** When something interrupted what it
  was doing (getting unstuck, a fight, a creeper, lava), the word to its model was lost, and the bot stood there.
- **A note given after the Brain stopped a task no longer starts an older task again.** The agent system still
  took the task finished before that one for the latest, and gave the note to it as new work.
- **A Java server on a version the bot can't speak is refused with the reason, however the version was chosen.** A
  26.4.1 server was refused only with `minecraft_version` on `"auto"`. With the version left to the edition, or
  set to `"26.4"`, it was taken for a proxy, and the bot went on to a server that turned it away. The agent is
  now not made or started for it, and the MindServer page says why: in the new-agent form, or on the agent's card
  when Connect is pressed. A proxy or plugin that translates for the bot's version is joined as before.
- **Changing an agent's edition on the MindServer page switches it.** The old edition's version and port stayed in
  its settings, so an agent changed to Bedrock Edition was refused over its Java version, after the page had said
  the change was made. They are now left to the new edition, for agents of earlier sessions too, and settings no
  bot could start with are turned down in the dialog, with the reason.
- **Emptying the port in an agent's settings gives it the edition's port again.** It was left with none.
- **A new agent on the MindServer page plays the edition of your setup:** the first agent's, or the one in
  `settings.js` when there is none. The form always began on Java Edition, so a Bedrock setup got a bot that
  spoke Java's protocol to a Bedrock server.
- **Loading a session with agents of both editions** puts the version and port of the Load dialog, which are the
  first agent's, only on the agents of its edition.
- **An agent that is connected takes a port of `-1` or a version of `"auto"` set on the page.** It restarted before the
  server was looked for.
- **The notes of an old release can be made again with the Bedrock library pins it came with.** They are in
  `CHANGELOG-bedrock.md`, which is read again for a version in two parts (`1.5.0-bedrock.1.5.0`).
- **A walk's limits end with the walk.** A skill that walks its own way (stepping back from the spot a block goes
  in, following someone, taking cover, swimming to air, any walk along a way that breaks nothing) left those limits
  on the pathfinder, and what walked next was held to them: after setting a block down where it stood, a bot sent
  for logs could no longer build up to them. Fleeing, fighting and exploring left theirs too: after `!explore`,
  collecting could dig through nothing but leaves. The movements are now put back as they were, also after a stop.
- **Stepping back from the spot a block goes in breaks nothing.** Told to put a chest where it stood in a small
  shelter, the bot could dig its way through a wall to make room. The step back is on foot only, and where there is
  no room to go two blocks off the bot steps just beside the spot. With no way to do even that, it says so.
- **Collecting water or lava fills a bucket at a pond.** Collecting passes over a block with water beside it, and
  took the water of a pond for one too, so it found nothing to take. Now it goes to the source with its bucket, or
  says that it needs one.
- **Collecting that leaves a protected log or stone alone still says to look further.** With only the logs of
  someone's cabin in view, the bot was told whose word it needed and no longer that there may be trees out of view.
  Of a kind found in the wild both are said now. Of a crafting table or a chest it is still only the reason.
- **A bot stopping at an edge stays on its block, whatever is under it and whoever stopped it.** It held sneak only
  over a deep fall, and only from the next game tick on: it slid into shallow lava, onto a magma block, a spike or
  a campfire a few blocks down, through an open trapdoor, and off the block when a stopped action let go of the
  keys. On Bedrock Edition it could slide off after the walk's own stops too. All of it is held now, by one part
  of the code that lets go by itself ([`docs/fair-play.md`](docs/fair-play.md)).
- **A bot hanging on a ladder holds on through a whole turn,** even when its walk is dropped in the middle of it,
  and on Bedrock Edition's cave vines with berries too.
- **A chest clicked, or built against, right after a stop at an edge does what was asked.** The bot was still holding
  sneak there: with a block in hand the click placed the block instead of opening the chest, or the other way round.
- **After a stop at an edge the next jump goes its whole way.** A second guard took the sneak the bot had just let go
  of for one dropped by mistake and pressed it again, so the jump went out sneaking and fell into the gap. On
  Bedrock Edition a jump right after the stop fell short too: the server starts no sprint on the tick a player
  stops sneaking, so the bot now makes one move standing first.
- **The bot no longer digs its own plug out of a hole that lets water in.** Digging out of a cave under a lake, it shut
  the hole, and where its own tunnel or a frozen pond's surface was over the block, it dug the block out again, up to
  two hundred times on one trip.
- **The bot no longer gets stuck in snowy woods, in the snow under low branches.** On three layers of snow or more
  its head needs a third free block, and the route asked for two: it walked up to the leaves and pushed against them,
  for minutes on some trips. It now clears the snow where there is too little room over it, as a player does.
- **On Bedrock Edition a jump that waited for the bot to turn is a real one on the server too.** The bot took it a
  moment before the walk asked for it again, with the jump key up by the time the server heard of the keys: about
  two jumps in five on a climb out of a cave rose on the bot's side only, and were put back. The bot stood stuck at
  the step for seconds, above all on a slow or busy machine.
- **On a slow machine a walk no longer jumps before the bot faces the way it jumps.** The bot steers by the way its
  walk is headed, and forgot it when the pathfinder thought for more than an eighth of a second within a tick. A
  sprinting jump then went the way it still faced, past the ledge it was for.
- **On Bedrock a bot drifting toward lava is kept out of it.** The guard that turns a bot from lava beside it changes
  the bot's own speed, and a Bedrock server doesn't go by that: it walks the player by the keys held, so the bot
  went in all the same. There the guard now turns the bot by its keys.
- **On Bedrock a magma block is no longer taken for ground.** A staircase dug down stepped onto one in a cave, a
  bot climbing out of lava could make for one, and a bucket could be filled from a stand on one: Mindcraft-CE's
  lists of what is no ground name it as Java does, and Bedrock calls it something else. The skills now ask one
  shared list, which holds on both editions, and a spike or brittle ice counts wherever magma does.
- The bot no longer stands for minutes on a low block it can't jump from. On an ice crystal in shallow water, or a
  slab, it planned a running jump over a gap to higher ground, worked out that it would fall short, waited, and
  planned the same jump again. Such a jump is not planned any more, and any step it can't make from a low block is
  given up after three tries, as from any other ground.
- **A frostbite throwing ice balls from a ledge is seen throwing.** How near one has to be before it fights by hand
  was measured across the ground alone, so one overhead or below, within three blocks across, was taken for a
  zombie about to bite: no cover and no shield. It is measured up and down as well, as the game does.
- **The shield goes up again when a frostbite goes back to throwing.** After a spell of blows the nearest it had
  come still counted, so as it walked up throwing again it seemed to come no nearer, and the shield stayed down
  for three seconds. Two frostbites that throw are now counted together, so the bot neither stands behind its
  shield for as long as both throw nor drops it before one that comes.
- **Armor a piece of leather took the place of goes back on even when the first try fails.** A swap back that failed
  or was cut short was forgotten, and the bot went on in leather. It is tried again until the piece is on.
- **A bare-handed bot doesn't go for a frostbite that throws with another mob right beside the bot.** Cover and the
  fight now agree on when one is alone.
- **Bedrock: frostbites, bogged, breezes, creakings, parched and wardens are seen as the hostile mobs they are.** The
  installed game data didn't list them, so to the bot they were things of no kind and no size: no reflex backed
  away from one, and no fight took one on. It has every mob of its version now, the frog, the allay, the camel and the
  rest since 1.19 among them, and the effects by Bedrock's own numbers, Freezing too.
- **Bedrock: a piece of armor goes on over the one worn.** The server refused it and the bot took it for done, so a
  freezing bot in iron boots never got its leather ones on, and `!equip` said it had. The inventory screen the
  bot opens to put something on or in hand is closed again after; left open, it kept the bot from eating.
- **Bedrock: icicles are read by what holds them to the roof,** as the game reads them, not only by what hangs over a
  piece.
- **A bot that ends up down in a hollow on a long walk climbs out of it.** Down in a flooded hole twenty blocks
  deep, on the way over high ground, it walked its rounds for the rest of the trip: it tried to climb back for 30
  seconds, then set out for the goal again from the bottom, and from there took the bottom for where it began. Now
  nothing else is tried until it is out. It goes up to where it came down from or to any open ground about as high,
  swims up a waterfall that pours in (which no other walk does), looks up for a way from several spots, and only with
  none digs a stair, for as long as it gets higher or digs. Once out, it keeps clear of the places it went through down there. From the
  bottom of that hole, with empty hands, it is out in about a minute; before, it was still there after seven.
- **A part of a long walk that was stopped stays stopped.** Stopped while the bot swam, because it had stopped
  getting on or had run underground, the walk went for the shore and then set out for the same spot again, with
  nothing left to stop it: up to two minutes of a trip down in a cave.
- **A bot with no pickaxe digs its way up out of a hole, not only along.** Digging rock by hand, the last resort
  of a walk with no way out, cost a route so much a block that a step up through solid rock, which digs three,
  came to more than the pathfinder allows a step. So a bot at the bottom of a hole in rock dug level tunnels, or
  found no way at all. A block dug by hand now costs a route no more than 31, and three of them make a stair. That
  holds as well for a walk that puts ten times the price on digging, as one does that saw a way round when it set
  out: such a walk could dig no rock by hand at all.
- **On Bedrock Edition a crafting table that is slow to open no longer ends the bot.** When a table, a furnace or a chest
  hadn't opened in time, as on a busy computer, the failure reached nobody and took the whole agent down with it, in the
  middle of its work. The craft or the smelt now fails with the reason, and the bot goes on. The fix is in the mineflayer
  fork (`v4.39.0-int.9`).
- **A gate the bot shut behind it stays shut.** Once through, the bot turns round to shut the gate, about a second for
  a head that turns as a player's does. A helper that opens doors for a bot standing stuck took a slow turn for that,
  and opened the gate again right after. A bot that stands to click, dig or place on its way is not stuck now. It was
  the one bug 2.0.0 was released with, and came up about once in forty tries.
- **A gate is also shut when the bot plans its way again right in front of it.** The click that shuts a gate is part of
  the route, and a route planned with the gate already open and the bot not yet through it had none.

## [2.0.0] - 2026-12-23

One branch now plays both editions, on Minecraft Java Edition 26.4 and Bedrock Edition 1.26.70. `framework` plays Java
by default, one setting, `"minecraft_edition": "bedrock"`, makes it play Bedrock, and the `framework-bedrock` branch
goes away. Version numbers become plain. It is the main line's releases from 1.54.2-bedrock.1.57.2 to 2.3.0, made again
on this line: the library forks both editions share, the falls that are gone, what 26.4's ice caves can do to a bot,
DeepInfra's hosted models and a wider gym. In the full live round all 144 trips arrived and nobody died; 123 of 126
scenes passed. The three that failed did not come back in 36 reruns, but one of them, a gate the bot opened on Java and
left open behind it, did in a later round, and its cause is not known yet. It is built on Mindcraft-CE's commit `8aa43f5b`.

### Added

- **Minecraft Java Edition 26.4.** A `minecraft_version` left to the edition (`null`, as `settings.js` comes)
  now means 26.4 on Java Edition, and the live tests run a 26.4 server, still on Java 25. A 26.3 server is
  still played when the settings name it: `"minecraft_version": "26.3"`, or `"auto"`. 26.4.1 is not played
  yet: it speaks another protocol than 26.4.
- **The bot knows 26.4's new blocks, items and mobs by name.** A frostbite is one of the `zombies` in standing
  orders, and hostile like the rest. An icicle is a spike, like pointed dripstone: never ground a step lands
  on, nor one to dig down onto. Brittle ice lets the daylight through, as pond ice does, so a bot under it
  doesn't take itself for underground. Icicles and brittle ice change by themselves, so a difference there is
  no sign that someone was by; they, and ice crystals, are natural ground under the good-neighbor rules, and
  are named when exploring comes across them. In chests, icicles, ice crystals and brittle ice sort with the
  earth, and ice balls with what mobs drop. The sound of a thrown ice ball is not taken for a mob.
- **Brittle ice is walked round, crossed in one go where there is no other way, and never stood on.** It is
  the roof of an ice cave's crevasse: it cracks a stage each time a player comes to stand on a block of it,
  a stage more for every 1.2 seconds they stay, and gives way after three, into a few blocks of air and then
  water. The bot took it for a floor like any other. Now a step onto brittle ice it has seen costs about
  eight blocks of walking, and as much again for each stage the ice has cracked, so a route goes round a
  crevasse, its corners too; walled in with one, the bot crosses without stopping, which costs each block a
  single stage. No step is planned onto ice cracked through, which breaks at the touch. What the bot has not
  seen under brittle ice it takes for water, as under a frozen lake, not for a floor. No place to stand is
  chosen on it: not where a retreat ends, nor where a bucket is filled from, nor the foot of a staircase dug
  down. And a bot left with nothing to do on brittle ice steps off to the nearest floor that holds. Bedrock
  Edition 1.26.70 has the block too, and the same rules read it there
  ([`docs/route-planning.md`](docs/route-planning.md)).
- **The bot fights a frostbite.** One with empty hands is fought as a zombie is. One holding ice balls throws
  them from up to 16 blocks with nothing to see before a throw: while it throws the bot counts it as an archer
  (one beside a sword's three melee mobs, two with a shield or full iron), rushes it instead of hiding, and a
  lone one is taken on bare-handed too, since it walks up to the bot anyway. It runs right up to one that
  throws before its first swing: within 3 blocks a frostbite fights by hand, and from farther off it goes on
  throwing. A bot in no shape to fight takes cover from it. Measured in the fight arena, which has two
  frostbite rounds of its own ([how](docs/threat-reflexes.md#the-fight)).
- **A shield goes up against ice balls,** which it stops whole: all the while a frostbite that throws comes
  nearer, and down for a few seconds when one can't come, so the bot isn't left standing behind it
  ([how](docs/threat-reflexes.md#the-shield)). Mindcraft-CE's own projectile watch, used with the threat
  reflexes off, counts an ice ball and a frostbite too.
- **A freezing reflex, `freezing_safety`.** Freezing in powder snow or under 26.4's Freezing effect, the bot
  puts on a piece of leather armor it carries, which stops it, and puts back what the leather replaced once it
  has thawed. With no leather, the model is told once, before any health is lost: what is freezing it, what it
  will cost, and what stops it ([how](docs/threat-reflexes.md#freezing)). On by default with the threat
  reflexes; `!setMode("freezing_safety", false)` turns it off.
- **The bot's torches no longer bring an ice cave's icicles down on it.** A hanging icicle breaks off once the
  light of a torch, a lantern or lava reaches 5 in its own cell: every piece but the one against the roof, some
  time in the next few minutes, and from five blocks up a falling one kills a player with no armor. The torch
  mode lit every dark spot the bot stood idle in. It now places no torch whose light would reach a hanging
  icicle the bot has seen with 5 or more: light is reckoned from where the torch would stand, one less a
  block, round walls and not through them. Icicles one block long never fall, and don't count. A torch or
  another light the bot is told to place is still placed, and the answer says which icicles it lit and what
  they will do. And a bot with nothing to do that finds itself standing under a lit one says so and moves
  three blocks off.
- **A walk goes round the ground under a lit icicle.** A step under a hanging icicle the bot has seen, lit to 5
  or more by a torch, a lantern or lava it has seen, costs about ten blocks of walking on top, as a step onto
  magma does: the bot passes under one only where there is no other way.
- **DeepInfra as a model provider.** A profile names one of its hosted open models as
  `deepinfra/<owner>/<model>`, with `DEEPINFRA_API_KEY` in `keys.json`. It works for chat, tool calling (so Brain
  mode), pictures and embeddings, and a training trace names its host. See [docs/models.md](docs/models.md).
- **The gym keeps no trace of a model that may never be trained on.** A run whose model a training rule
  forbids (the built-in rules name OpenAI's, Anthropic's and Google's) leaves its numbers in the round's results
  and its trace is deleted; a model no rule names keeps its traces as before. A run's numbers now include its
  cached and cache-write tokens and the time nine answers in ten came within. See [docs/gym.md](docs/gym.md).
- **The gym takes training rules for a round**, `--rules=<file.json>`, so a round played by a model whose terms
  you have read leaves traces marked usable without `settings.js` saying so for every agent. See
  [docs/gym.md](docs/gym.md).
- **Ten more gym scenarios,** 22 in all: smelting, taking from a chest and finding a thing among two, three
  where what the player says does not match what the bot has (one item short, no tool for the job, a thing
  that cannot be made), two things asked at once, and two longer chains, the longest from bare hands to an iron
  pickaxe. See [docs/gym.md](docs/gym.md).
- **Gym scenarios can check the world and have the player speak twice.** A check may ask where the bot stands,
  what a block is and what a chest holds, and a scenario may have the player say something more once the work
  is under way. Seven scenarios use them, 29 in all: putting things in a chest, placing a block and building
  a small wall where asked, going to a spot and coming back, a change of mind mid-task and an added request.
  The ones that ask the world about a block or a chest are played on Java only so far.

### Changed

- **One branch plays both editions.** `framework` plays Java Edition as before, and one setting,
  `"minecraft_edition": "bedrock"`, makes it play Bedrock Edition. `minecraft_version` and `port` in
  `settings.js` now come as `null`, which follows the edition: `"26.4"` and port 55916 on Java Edition, and the
  server's own version (`"auto"`) and port 19132 on Bedrock Edition. A version or a port you set is used as it is,
  so a `settings.js` from an earlier release works unchanged. MindServer follows the edition too: its new-agent
  form leaves the port empty, where it showed 55916, and an agent made without a port gets its edition's.
- **Version numbers are plain,** one number for both editions (`2.0.0`), where a release was named with a part
  for each (`1.5.0-bedrock.1.5.0`). Earlier releases keep their names and tags.
- **A release's notes come from `CHANGELOG.md` alone,** with no "Bedrock library pins" section after them.
  `CHANGELOG-bedrock.md`, the `framework-bedrock` branch's record of those pins, is kept here as a closed record.
- **Asking for Bedrock Edition without its libraries installed** says to run `SKIP_BUILD=1 npm install`, where
  it said to check out the Bedrock branch.
- **Install with `SKIP_BUILD=1 npm install`:** the Bedrock transport is installed too, and its native part needs
  CMake to build otherwise.
- **Both editions install the same libraries, and they speak Java Edition 26.4.** Each Minecraft library this fork
  changes is installed from a release tag of its own fork (`v<version>-int.<n>`), which carries the Java and the
  Bedrock work together ([how](docs/library-forks.md), [list](docs/core-hooks.md#dependencies-pinned-to-a-branch)).
  This fork's own library fixes moved out of `patches/` into the forks: the climbable trapdoor, Bedrock's dig, and
  the Bedrock placement clicked again after a pickup. The new versions change a few things on 26.3 servers too:
  - A hit knocks the bot back, as it does a player. Since Java Edition 1.21.9 the libraries read every speed
    the server sent as next to nothing, so a bot stood where it was when hit, and saw every mob and arrow as
    standing still.
  - The bot moves again at once after a respawn or a teleport, where it waited a second and a half.
  - Placing a block or using one no longer swings the arm a second time, which reset the strength of the
    bot's next hit.
  - The light the bot reads off a block is the block's own. Sky light and block light were read in the wrong
    byte order on every Java version.
- **The pathfinder fork is built on PrismarineJS's `master`** (`v2.4.5-int.3`), where it was built on the
  2.4.5 release. The bot walks the same: Mindcraft-CE's patch had already carried `master`'s changes, so the
  patch here drops the parts `master` has. A fix cut from `master` can now be merged into the fork like in
  every other library fork.
- **The live tests start the server jar of the game version they play.** `MC_TEST_SERVER_JAR` is set once on a
  machine, so it went on naming one version's jar when the tests moved to the next, or when a run asked for
  another with `MC_TEST_VERSION`, and the bot was turned away at login. A jar whose file name gives another
  version now gives way to the jar for the version played, when one lies beside it under the same name
  (`launcher-26.3.jar`, `launcher-26.4.jar`) or in the jar cache as `launcher-<version>.jar`. And a server that
  turns out to be another version is stopped with that as the reason.
- **The routing head-to-head walks its routes on 26.4's land as on 26.3's.** 26.4 makes the same ground from a
  seed: read on both, every route end stands at the same height, and so does the ground along every route.
  What grows and lies on it is in other places (trees, leaf litter, ore, patches of sand and gravel, a sulfur
  cave's spikes, and one village is gone), so a trip is compared with trips on the same version.
- An ice ball in flight no longer holds up a dig or a placement in the cell it flies through: the pathfinder
  passes it like a snowball.
- **On 26.4 a world is known by its spawn point, not its seed.** What the bot remembers is kept per world, and
  up to 26.3 the server's hash of the seed named the world. 26.4 sends no seed. The name is now made of the
  world's spawn point and the server's host, so a world opened to LAN still keeps its memory on a new port; a
  world whose spawn is 0, 0, as every flat one's is, goes by its port as well. A world moved from 26.3 to 26.4
  starts with an empty memory unless `world_id` names the old one
  ([how](docs/world-memory.md)).
- **A start no longer prints a leak warning for the bot's own modules.** Node warns at the eleventh listener of an
  event, and the bot's physics tick has more than that, every one of them taken off again by the kernel. Those no
  longer count toward it, so a warning that does come means something.

### Removed

- **The `framework-bedrock` branch.** It was `framework` with Bedrock's libraries and defaults. If you were on it:
  switch the checkout to `framework` (`git switch framework`, then `git pull`), run `SKIP_BUILD=1 npm install`, and
  set `"minecraft_edition": "bedrock"` in `settings.js`. Its last commit stays reachable under the tag
  `framework-bedrock-last`.

### Fixed

- **A server on a patch release the bot doesn't know is refused with the reason,** where it was taken for the
  version it follows. With `minecraft_version` on `"auto"`, a 26.4.1 server passed for 26.4, whose protocol it
  doesn't speak, and the bot failed further on. The message now names the version and the one that works: "a
  26.4 server works". Patch releases the game data lists (26.1.2 and the like) are joined as before.
- **A block asked for from just inside 4.5 blocks is placed.** `placeBlock` walked nearer only when the bot's
  feet were more than 4.5 from the spot, while a hand reaches 4.5 from the eye to the block it clicks: from
  about 4.3 to 4.5 off, the floor under the spot was 4.6 away and the placement was refused with "Move closer
  first". It now walks nearer until the block to click is within reach. Both editions, any game version.
- **A fight no longer ends because its mob stepped back.** The bot turned to a mob in reach and swung, and when
  the mob had moved out of reach during the turn, the refused swing ended the whole fight. It now goes after the
  mob. Both editions, any game version.
- **On Bedrock, sneaking holds the bot at an edge.** A Bedrock server gives a player's position from the feet
  up to 1.62, sneaking or not, and the bot read it by its eyes, which are lower while it sneaks. So each time
  the server put the bot's position right, about every 16 ticks of sneaking, the bot rose a third of a block
  into the air, where sneaking holds nobody, and drifted over the edge: walked against an edge 51 times, it
  fell 51 times, and now none. Reaching out over a drop to place a block is the usual case. The fix is in the
  mineflayer fork (`v4.39.0-int.4`).
- **The bot no longer jumps with no key held when a walk is dropped while its jump waits.** A jump on a walk
  waits until the bot faces the way it jumps. When the pathfinder dropped its path in those few ticks, letting
  go of the keys pressed the waiting jump for an instant, and a press queues a jump. Stopped at the lip of a
  block with a little speed left, the bot jumped, kept that speed in the air, and went over a 45-block cliff. A
  waiting jump is now put back only while the walk still holds forward. Both editions.
- **The bot no longer slides off a block when its keys are let go.** A bot that has just landed from a sprint
  slides a third of a block more with no key held, and its keys are let go while it waits to face a jump and
  whenever the walk plans its route again. Landing on the lip of the last block before a cliff, it slid off
  and fell 45, three times in a day's rounds. Sliding with no key held toward a fall that hurts, it now holds
  sneak, which keeps a body on its block, as a player stopping at an edge does, and lets go once it stands or
  a key is pressed. On open ground, and by a step down that does no harm, nothing changes. Both editions.
- **Digging a staircase down no longer steps onto a sulfur spike.** `!digDown` steps into a cell only with
  ground under it, and its list of what is no ground named pointed dripstone but not the sulfur caves' spike. A
  spike hanging under a cave's roof hangs from the very block the step digs last, and falls when it is gone: the
  bot dug through the roof of a sulfur cave, stepped in, and fell 39 blocks. Both editions.
- **The sulfur caves' own blocks are natural ground.** Sulfur, potent sulfur, cinnabar and the sulfur spike were
  missing from the list of what a world makes by itself, so under good-neighbor rules the bot would not dig
  them without asking. World memory also takes a sulfur spike that grew or fell for what it is, as it does
  pointed dripstone, not for something a player put there.
- **Placing a block where the bot stands no longer costs it a cobblestone or a dirt.** The bot steps back from
  the spot first, and the pathfinder was free to build that step with a block from the bag, set down beside the
  spot. A bot told to place its crafting table with three cobblestone in the bag was left with two about half
  the time, one short of a stone pickaxe. The step back is now on foot only.
- **A bot told to drop one job for another no longer stands there after dropping it.** In Brain mode, a Brain
  that answered a change of mind by stopping the task, meaning to give the new one once the stop was
  confirmed, was never asked again, and the new job was not given. It is now asked what comes next.
- **A Task that uses the stop command keeps its job.** In Brain mode, a Task given a job such as "cancel the
  mining, then craft a chest" would call `stop` first, and that cancelled the job it had just been given
  without telling the Brain: the bot stood there. `stop` from a Task at work now halts what the bot is doing
  and the job goes on. A player's stop, and the Brain's, cancel the job as before.
- **Collecting says when the block is there and may not be broken.** `!collectBlocks` of a block the bot is not
  to break (one it built for a player, someone's build, a chest, a block beside water) answered "No reachable
  crafting_table found nearby", of a table it had just set down. A model told that went looking for another,
  and one ended up setting down the chest it was asked to keep. It now names the block and the reason, in the
  words a refused dig uses.
- **A gym run the model's host never answered is no longer a failed run.** When the host was busy or the request
  hung, the agent said so and waited to be asked again, the scenario's time ran out, and the run was scored as
  the model's failure. It is now an `error`, which counts for nothing. See [docs/gym.md](docs/gym.md).
- **Traces of gpt-oss and Gemma are no longer marked as OpenAI's and Google's closed models are.** Played on
  someone else's host, as `openai/gpt-oss…` or `google/gemma…`, they are `unknown` until a training rule of yours
  names them, like any open-weight model. See [docs/training-traces.md](docs/training-traces.md).
- **A bot that says it will do something and then only waits no longer stands there for good.** In Brain mode, a
  Brain that answered a request with "I'll look around first" and a `wait` had started nothing, its words reached
  nobody, and nothing would wake it until the player spoke again. It is now told so once, and gives the job.
- **The answer to a finished job is no longer lost.** In Brain mode, a Brain that wrote its answer beside a `wait`,
  where it should have used `say`, had sent it to nobody: asked what a chest holds, the bot looked and said
  nothing. It is now told once that its words were not sent, also when the same reply stops the job or an
  earlier step of the turn did something else.

## [1.5.0-bedrock.1.5.0] - 2026-12-21

The main line's releases from 1.52.2-bedrock.1.55.0 to 1.54.1-bedrock.1.57.1, made again on this line: Bedrock
1.26.70, training traces and the gym, and Mindcraft-CE through its commit `8aa43f5b`, which took in the original
Mindcraft's newer skills (#236) with their review fixes (#242): the bow, the combat decision in the modes,
reflexes on the physics tick, a new MindServer page with sessions, a firehose and each bot's history, and a code
sandbox. Each came in as a module or through the kernel's points; nothing was kept in main's shape for its own
sake. Also fixed while porting: a ladder up through a shut trapdoor, a long walk that went back and forth between
its corridor and an old trail, and on Bedrock, a block placed while the bot picks up more of it. It is built on
Mindcraft-CE's commit `8aa43f5b`.

### Added

- **Mindcraft-CE's skills from its integration of the original Mindcraft (#236, with its review fixes #242 and
  #241).** The bow (archers, flyers and a duel at range), towering up out of a fight, getting away from enemies,
  escaping lava, swimming up for air or to the shore, eating to heal, filling a box (`!fillBlocks`), breaking one
  block (`!breakBlockAt`), reading a block's state (`!blockAt`) and a box of blocks (`!scanBlocks`), a follow for
  a number of seconds, `!stay` that still defends itself unless told `strict`, `!attack` for several in a row,
  and `!entities` with each entity's id and place. All of them read the world through the bot's world queries,
  so fair play holds them to what the bot sees.
- **A ladder up through a shut trapdoor is climbed.** The walk clicks the hatch open from the rung under it and
  climbs on through, where it used to dig the trapdoor out of its way. On a server of 1.21 or newer the bot used
  to fall back from the top rung under an open hatch, every time: the physics' rule that an open trapdoor over a
  ladder is climbed like the ladder stopped at 1.20, and its list of trapdoors at cherry. It works on Bedrock too,
  whose oak trapdoor is plain `trapdoor` and keeps its state as `open_bit` and `direction`. See
  [patches/README.md](patches/README.md#prismarine-physics-1111).
- **Mindcraft-CE's combat decision in the modes.** What to do about the enemies around the bot is worked out once
  a round of the modes and handed to the mode it falls to: `self_preservation` gets the bot away when it is too
  hurt or has nothing to fight with, `self_defense` fights what has come near and shoots what is in sight, and the
  new `aggression` mode (off unless a profile turns it on) goes out to an archer it can walk to, or builds up out
  of a pack's reach. A busy bot hits what is in reach in passing, with its weapon only while nothing else has its
  hand. With the threat reflexes on, their fight, mob reflex and creeper reflex keep those parts, and the plans
  are made for `aggression` alone. Each bot keeps its own plans: bots that share a process no longer reset each
  other's.
- **Mindcraft-CE's reflexes on the physics tick, on both editions.** Whatever else is moving it, the bot bats a
  ghast's fireball back at the ghast, hits a phantom that swoops into reach, is not carried into lava, keeps the
  sneak held at a bridge's edge until there is ground under it, and climbs out of a composter, cauldron or hopper
  it fell into. With a shield in the off hand and the threat reflexes off, it raises the shield and turns to
  what is shot at it; the threat reflexes' own shield has the job when they are on, and the two never fight over
  it. A meal, a drawn bow and a raised shield are one use of the hand at a time, so a meal doesn't drop the
  shield mid-block, a hit in passing doesn't swap the item out of a meal, and a bow drawn with the shield up
  lowers it first.
- **Good-neighbor rules cover the bow.** As a bow is let go, the arrow's flight is worked out from the bot's aim
  and draw; with a player or a mob left alone first in its way, the draw is put down and no arrow flies, on both
  editions. The bow skills and Mindcraft-CE's combat decision pick only mobs the bot may attack. The guard stands
  in the band of the let-go's pipeline, so it holds for every shot, a skill's, a mode's or model-written code's.
  See [docs/good-neighbor.md](docs/good-neighbor.md).
- **The fight shoots back with a bow.** With a bow and arrows, the threat reflexes' fight takes Mindcraft-CE's
  shots: an archer up out of reach or more than the bot's gear takes on, and a ghast, a blaze or a phantom, shot
  from where the bot stands instead of hidden from. It also swipes at a slime or a magma cube in reach, and puts
  a sword in hand with phantoms about and no bow, swapping only while nothing else has the bot's hand. See
  [docs/threat-reflexes.md](docs/threat-reflexes.md#the-fight).
- **Doors and trapdoors a skill opened are shut behind the bot too.** Good neighbor's gate closer, which shut
  only the gates and doors a walk opened, now also shuts trapdoors, and doors a skill or model-written code
  opened: once the bot is through and out of the doorway, from within reach and never on someone in it, or after a
  while when it never went through. It takes Mindcraft-CE's `door_closing` mode for this, under that name, so a
  profile's `door_closing` turns the bot's shutting on and off; CE's going round shutting what others left open
  is left out, as a gate may stand open on purpose. What the bot opened is learned by watching its clicks, not by
  replacing `bot.activateBlock`. See [docs/good-neighbor.md](docs/good-neighbor.md#gates-and-doors).
- **A `restrict_to_inventory` setting.** In cheat or creative mode the bot places only blocks it carries, as in
  survival; a profile can set it for one bot.
- **A `claude-code` model api** (Mindcraft-CE #236): requests go through the signed-in Claude Code CLI, billed
  to its plan instead of an API key, with the CLI's tools, settings and MCP servers off and no credentials
  passed to it. `profiles/claude_code.json` uses it, and `settings.js` lists it.
- **Mindcraft-CE's new MindServer page** (#236, #242). Sessions: the running agents and everything they keep on
  disk, saved under a name (`sessions/`, ignored by git) and loaded again later, with autosave; a folder a load
  replaces is moved aside, never deleted. A firehose of all the agents said, searchable (`firehose.html`), and
  each bot's whole history across its runs, with the time of each turn (`history.html`). On each agent's card,
  a form for every command the agent has, built from its own list, so a module's commands are there too, and
  its result; its modes, switched without a word in chat; what the model is shown now, with the last system
  prompt; and whether the browser view started, with why it didn't. Agents can be made stopped and connected
  later. A refused action is said on the card, and the settings form checks each field's type before it sends.
- **Training traces**, on by default (`training` in `settings.js`). Each run of a bot records every model request
  as the model was given it, every reply as it came back, and what happened in the game around them (tool
  results, the Brain's directives and how they ended, goals, deaths, chat) under `training/<name>/`, in files
  made for a program to read. A run notes whether its model endpoints' replies may be used to train another
  model, by rules you set; nothing is allowed until a rule says so. API keys are never written, nothing is sent
  anywhere, and a recording that fails never stops the bot. The recorder is the module `training`, and a run
  names the release line that made it (`fork.line`, trace schema 2). See
  [docs/training-traces.md](docs/training-traces.md).
- **The gym** (`node tests/live/gym.js`, [docs/gym.md](docs/gym.md)): a model plays a set of small scenarios as the
  whole agent on a throwaway server, a program checks each one, and the round is a table of how many passed, how
  long they took and what they cost. Each run is recorded as a training trace with its verdict beside it.
  Without a profile it plays recorded replies and costs nothing.
- **For module authors: points for what the agent asks of its models, what it says, and its hand.** A module
  can stand round each request a model is sent (`MODEL_CALL`) and each typed decision (`DECISION`), see what the
  usage meter counts of each answer (`MODEL_USAGE`), and see or keep back what the bot says, to whom and where it
  went (`REPLY`). Letting go of the item in use (`DEACTIVATE_ITEM`, band `protect`) and eating the food in hand
  (`CONSUME`) are pipelines, and the record of what the hand is busy with stands in a `hand` band of
  `ACTIVATE_ITEM`, `CONSUME` and `EAT`. Mindcraft-CE's combat decision asks `COMBAT_TAKEN` which of its answers
  a module gives instead, and its arrow watch asks `SHIELD_BEARER` whether a module raises the shield. A
  module's `end` handler is told why the agent is ending (`{ reason, code }`): the words it was stopped with, or
  the exit code. See [docs/framework.md](docs/framework.md#every-point).

### Changed

- **Setup and configuration are Mindcraft-CE's new guides.** `docs/setup.md`, the fork's copy of Mindcraft-CE's
  old setup guide, is gone: [docs/README.md](docs/README.md) lists the guides that replace it (getting started,
  models, profiles, running, configuration), with this fork's game versions and a pointer to Bedrock.
- **An agent's output is kept in `bots/<name>/output.log`** as well as shown in the console, with a line at each
  start and end, and the last lines a crashing process printed come before the line that says it exited
  (Mindcraft-CE #236, #242). A start can carry a note (`-q`) that goes into the bot's behavior log without
  prompting it; a restart says what was set for it once, or that it was restarted. A start-up message is no
  longer lost when the bot last talked to another bot that is not in the game yet. The program works from the
  project's folder wherever it was started from, and an agent process that exits with a code above 1 no longer
  ends the whole MindServer (that was the task runner's).
- **What players say comes in one way, in order, and chat said in a row is answered once** (Mindcraft-CE #242).
  In-game chat, whispers and chat from the MindServer page each pass the agent's intake once, in the order they
  were said, and go into history at once; the model answers `listen_cooldown` milliseconds (1000 by default; 0
  answers each at once) after the first message, once, for all of them. A typed `!command` runs at once, and it
  or a `!stop` from anywhere drops an answer still waiting, so an older message is never answered after a newer
  stop. A command someone else runs on the bot is in the behavior log the model reads next. Another player's
  command feedback (`[Steve: Set the time to 1000]`) is no longer taken for chat.
- **For module authors: `MESSAGE` is offered what comes in, and the agent's turn is `TURN`.** `MESSAGE` now runs
  once where a message comes in, as a run pipeline with the one band `answer`: in `receiveMessage` for a
  player's chat, translated, before history and the cooldown, and in `handleMessage` for the rest. A module that
  takes a message (good neighbor's grants and leaves to hunt, world memory's shared waypoints) keeps it out of
  history as well as from the model, and a grant typed without its `!` is taken too. Its `turn` band is the new
  pipeline `TURN`, round `answerMessage` and `runUserCommand`, where who asked is kept: an answer that waited on
  the cooldown, and a command run from the MindServer page, know whose they are. Neither wraps an agent method
  any more.
- **The bot's memory is summarized in the background, and kept longer** (Mindcraft-CE #236, #242). The oldest
  three quarters of the conversation are summarized once `max_messages` is reached, one summary at a time, and
  stay in what the model reads until their summary is stored, so a failed or empty summary loses nothing. The
  summary may be `max_memory_chars` long (4000 by default, where it was 500), and the prompt says so. Each turn
  keeps the time it was said in the saved history, and full-history files have ISO names. Places saved with
  `!rememberHere` are saved with the history and come back with it, and a place can't be named `__proto__` or
  the like.
- **A mode the bot turns on or off itself is told to the MindServer** (`!setMode`, Mindcraft-CE #236), so the
  page can keep it for the next start; a place saved with `!rememberHere` is written at once; and a Brain agent
  told `!goal` is told that goals are not used in Brain mode, where nothing would have read it (#241).
- **A meal waits for a fight to be over** (Mindcraft-CE #236). While the bot is fighting or attacking, or a
  hostile is within six blocks, the tick reflexes hold auto-eat back unless the bot is starving (food 6 or less).
  It is a new band of `EAT`, `moment`, outside `share` and `hand`, so a module can hold meals back for reasons of
  its own the same way.
- **What the bot says in the game is cut at `max_ingame_chat_chars`** (1000 by default; 0 keeps it whole), and the
  MindServer page still shows all of it, with `only_chat_with` too (Mindcraft-CE #236). `getStatus()` says whether
  the agent is acting, thinking (waiting on the model) or working on its goal.
- **A command waits for the bot to save itself, or for a fight, before it takes over** (Mindcraft-CE #236, #242).
  Given while `self_preservation` gets the bot to air, out of lava or away, it starts when that is done (twelve
  seconds at most); given during a fight, when the fight ends (eight seconds at most). An attack command takes a
  fight over at once, unless the shield is up to a creeper (two and a half seconds at most then). The modes
  ranked above the one waited for still look after the bot meanwhile and may cut in ahead of the command; the
  others wait with it. The bot is not idle while a command waits to start, so no idle mode or resumed action
  slips into the gap, and the model is not told its last action was interrupted when its next command is already
  on the way. The modes an action paused come back however it ended, and a long action's output folds repeated
  lines before its middle is cut.
- **`!goToSurface` is Mindcraft-CE's, with this fork's looking and pit check.** It finds the ground level in the
  columns around the bot, so the top of water and the Nether's floor under its roof count, and it still looks up
  the column before it judges, waits to land, and climbs out of a pit its climb dug instead of calling it the
  surface. This line's own column climb is gone. In a sealed cave under fair play, where all it knows of the rock
  is the roof, it climbs instead of taking the roofs' level for the ground, nor the floor of a cave two high whose
  roof it hasn't seen yet; and from the top step of its stairs, a block down in the hilltop, it steps up onto the
  top.
- **Under fair play, `!digDown` digs Mindcraft-CE's staircase.** It is the one `goToPosition` digs toward a goal
  far below, aimed the way the bot faces: water or lava it uncovers it steps aside from, closing lava off with a
  block when it has one, where this line's own staircase stopped. This line's staircase is gone, and fair play
  answers a yes or no slot (`DIG_DOWN_STAIRS`) where it handed over a way of digging (`DIG_DOWN_WAY`).
- **Each release's route-round and perception-bench records are a file of their own**
  (`tests/live/route_results/`, `tests/live/perception_bench_results/`), where they were one file each that every
  release rewrote. This line's files are named by its tag (`framework-v1.4.1-bedrock.1.4.1.json`) and are read
  after the main line's records this line grew from, so a release is compared with this line's last one, and a
  route's counts are still judged against every release before.
- **Doors, gates and trapdoors of every kind are opened on the way.** The pathfinder knew only the ones on an
  old list, so it dug through a cherry, crimson, copper or bamboo door, gate or hatch, and every oak one on
  Bedrock, where it would have clicked it open. On Bedrock it also read an open door as shut, since Bedrock keeps
  that as `open_bit`. See [patches/README.md](patches/README.md#pathfinder-245).
- **Mindcraft-CE's pathfinder fixes are on this fork's pathfinder too.** This fork pins a pathfinder of its own,
  so Mindcraft-CE's fixes to its copy are ported onto it:
  - A stop that can't reach the next node is forced after a second, and ends the dig or placement under way. A
    bot pinned by a mob never stopped, and a fight that stopped the walk kept a block in hand.
  - Only the straight step into a shut door or gate goes through it. A diagonal under a shut gate, or a step
    down into one, walked the bot into it until it was stuck.
  - A break exclusion's weight under 100 is a price on the dig, as the step and place weights are. The walk of
    last resort dug blocks its tools can't harvest as cheaply as any other.
  - Hoppers, composters and cauldrons are a floor the bot sinks into, priced so a path goes round one. They
    were planned as empty space, so a bot crossing one dug it out of the floor.
  - Pillars and bridges are built with dirt and cobblestone, never with blocks the bot is collecting.
  - A landing on farmland is priced in the pathfinder itself. With this fork's legs on, the price of a landing
    is the pathfinder's (about sixty blocks of walking, from thirty), and a jump up onto farmland, which can't
    trample it, is no longer priced.
  - No dig or placement starts while a dropped path's placement is still unanswered, so two requests to the
    server don't overlap.
  - A dig that leaves water (ice over water, a waterlogged block) is finished, not aborted after five seconds,
    and a block on the path that is water by the time the bot gets there is passed by. The bot used to stop a
    block short of the goal there.
- The camera's viewer meshes the world with one worker: each keeps its own copy of the world and block data,
  about 350 MB.
- Git ignores `training`, where training traces are written, by name, whether it is a folder or a link, as it
  already did `server_data`: a tracked file or link of that name would have git remove the traces on the next
  checkout. A test fails if anything is tracked at either path, if any tracked file is a link, or if either name
  stops being ignored.
- `installFairPlay`, for a test, a live scene or a host of its own, sets fair play up alone, as each module's
  installer does; `runTogether` sets it up with world memory and routing, as a start does
  (`tests/helpers/fair_play_at_start.js` for the tests and scenes). Fair play set up on a bot whose world memory
  was opened before it, under no rules of sight, now says so and doesn't start, where before it ran unwired and
  the bot's searches read the whole world.
- Bedrock Edition 1.26.70, the version of Mojang's current Bedrock servers, and its 1.26.71 hotfix. The bot
  speaks 1.26.70 on the `framework-bedrock` branch, whose pins say what that takes; `minecraft-data` moves to
  3.120.0 for its game data, still with the 26.3 work and this fork's data fixes merged in. A 1.26.70 server
  refuses a client that speaks 1.26.60, so the bot could not join one before. The Bedrock unit tests read
  1.26.70's data, and the Bedrock live tests run on a 1.26.71 server.
- Under ice, Bedrock's daylight dims by 1, not 3: 1.26.70 changed how much light ice and frosted ice take, and
  the daylight the bot works out from the blocks follows the game data.
- **Generated code runs through one runner, in Mindcraft-CE's new sandbox when fair play is off** (Mindcraft-CE
  #236, #242). `!newAction`, the `executeCode` tool and generated augments all compile through `compile(src)`,
  which hands back the function to run: under fair play fair play's runner, which gives the code the fair bot
  and plain values only, and otherwise Mindcraft-CE's sandbox, where everything the code is handed goes through
  a membrane and it may `require` a short list of packages. Augments are no longer written into `src/` as
  modules. A code request the bot was stopped during is waited out, a code block cut off mid-answer is said to
  be, and what the code threw reaches the model without the host calling into it. Under fair play the code
  still stops at the next statement once its action is stopped, as in the sandbox. The coding prompts name what
  the runner in force gives (`$CODE_ENV`): the sandbox's `mcData`, `goals` and `require` with fair play off, and
  not under fair play, whose runner has none of them.
- **For module authors: `CODE_RUNNER` answers a runner with Mindcraft-CE's `compile()` contract,** and its
  `gives`, the list of what the code has in scope. With no answer the code runs in Mindcraft-CE's sandbox, one
  per agent. See [docs/framework.md](docs/framework.md#slots).
- **A goal is kept through a turn that got nowhere** (Mindcraft-CE #241). Self-prompting no longer stops after
  three replies without a command: a reply that took no action, a turn whose tools made no progress, a turn the
  tool loop stopped for going round in circles, and a turn that failed each tell the next prompt what went wrong
  and wait longer before it (2, 10, 30, then 60 seconds), until a turn makes progress again. The prompt asks for
  what the bot can use: a `!command`, a native tool and `endGoal`, or with the Brain, its supervision tools.
- **The native tool loop stops going round in circles** (Mindcraft-CE #241). The same call with the same result,
  a short cycle of calls, or many calls with nothing gained (no change in the pack, no new place stood on, no
  block broken) is warned about once, then ends the turn with a word to the player asking for a smaller step.
  A repeat is known by the tool's own words, so a note a module added under one result does not make it look
  new. A building inspection is handed to the model as it is, with nothing added under it: its grid is parsed
  again at each later request, and what the modules have to tell waits for the next result. `breakBlockAt` has
  its own words in the narration, and `useOn` with a pickaxe says to mine with `collectBlocks` or `breakBlockAt`.

### Fixed

- **On Bedrock, a block placed while the bot picks up more of the same is placed.** The server takes a click
  only when the held item sent with it matches its own count, and the pickup reaches the server first: digging a
  dirt pillar down and building it up again, the first block came back refused (on the `framework-bedrock` branch;
  [patches/README.md](patches/README.md#mineflayer-4390)). The click now goes again once the held stack has
  settled, as a player clicks again.
- **A long walk no longer goes back and forth between its corridor and a trail it walked before.** Where a trail
  the bot laid ends short of something the corridor goes round, the travel guide walked the bot back to that end
  between legs, as the crow flies nearer the goal, and the next leg set out round again from there: a highland trip
  spent six minutes so and ran out of time. Once the guide has walked the bot back to where a leg of the trip set
  out a second time, the rest of the trip keeps to the corridor.
- **What the MindServer page's user asks for is no player's.** The page sends chat and commands as `ADMIN` when
  its user gives no name, and a module asking who is behind what the bot does took `ADMIN` for a player: a chest
  the bot placed, or a build world memory kept, on such a request was put down as `ADMIN`'s, a player no one in the
  game is. The page's user under that name is now no one: neither a player nor the bot's own idea, so what is
  made for them has no owner. A player of that name in the game is still a player.
- **Speech never hands on the MindServer's credentials or API keys** (Mindcraft-CE #236): the text-to-speech
  and audio players are started without them.
- **The camera no longer runs the bot out of memory** (Mindcraft-CE #236). The viewer starts a tween for every
  move of every entity and frees them only when it draws, which it never did with nobody looking: a bot with
  vision on grew by about 30 MB a minute standing in the open. On a game version the viewer has no block models
  for, the older look commands draw with the closest set it has, the blocks still read as the server's version.
- **A camera that cannot start no longer stops the agent,** and one taken off is freed. The older look commands'
  camera was made without a guard, so an error in it ended the vision module's start, and with it the agent; it
  is now kept as the reason the look commands give. When the vision module is taken off the agent, its cameras'
  viewer workers and graphics context are freed with it.
- **A memory summary that failed is not kept as the summary** (Mindcraft-CE #236). A provider answers a failed
  request with a reply such as "My brain disconnected, try again.", which the summary took for what to remember;
  it now counts as a failed request, and the turns stay for the next try.
- **A picture is sent to the vision model with its prompt once**, as the system prompt, where most providers sent
  it twice, and a vision request that calls the provider's own text request is counted once against the usage
  limits (Mindcraft-CE #236).
- **The code docs find the `!newAction` they are for** when its prompt has parentheses or escaped quotes, or comes
  as a command block (Mindcraft-CE #236): the docs picked for the code request were picked for a cut-off prompt.
- **The self-prompting module's clock survives an error, and stops at the agent's end.** One error in the
  self-prompter's update was thrown out of the clock and reached the process as an uncaught one; it is logged
  and the clock goes on. As the agent exits the clock stops, so the loop is not started again while the modules
  save.
- One error in a mode or a module's tick no longer ends the agent's update loop, and every mode with it; it is
  logged and the next round runs (Mindcraft-CE #236). A death saves the history at once, so the place of death
  is kept even if the process ends before the next save, and the reply to a conversation is saved after it is
  added to the history, where it waited for the next message.
- **A mode that throws no longer stops the modes after it** for that round, and a mode is found by its own name
  only: a name like `constructor` is no mode, and a profile's modes can't reach past them.
- **Filling a bucket picks a place it can fill from wherever it stops.** Mindcraft-CE's bucket judged a place to
  stand from its middle, but the walk there stops up to 0.3 off it, and from there the aim ran past the bucket's
  reach: about one fill in three by a pool failed under fair play. A place now counts by what holds from anywhere
  the walk may stop, and after a place that gives no aim the bot plans again from what it saw on its way.
- **A box filled by hand under fair play is filled whole.** Mindcraft-CE's `fillBlocks` set blocks down the
  same order whichever side the bot stood on, and one placed near the bot hid the face the next behind it went
  against: half a box was filled. Each layer now starts with the cells farthest from the bot.
- **A walk digs where it must again.** Mindcraft-CE's walks first look for a way that breaks no blocks, and
  keep to that once found: a bot buried in gravel climbed out on top of the rock and could not get down, and one
  walked round a whole field of deep snow. With this line's legs, the walk plans as before, with farmland priced
  and the good-neighbor rule keeping builds standing. The same goes for a goal far below: the legs' walk goes
  first, and Mindcraft-CE's staircase is dug only when that walk fails.
- **A bot sunk in powder snow climbs out by digging.** A walk that may not dig planned a step up out of the
  snow, which a body in it can't take, and stopped there with no path. The legs now plan no such step, so the
  walk that may dig is the one taken.
- **Under fair play, a dig down toward a goal far below looks where it digs.** Mindcraft-CE's staircase read
  the block under its next step without turning to it, which only a bot that sees all round can do. It looks
  down at each cell before it digs it or steps onto it now.
- **A bot under a lid of ice waits to stand on the bottom before it breaks through.** The drowning reflex
  sinks to the bottom and digs the ice over its head, and dug anyway once it had waited 2.5 s to land. A dig's
  time is fixed as it starts, five times as long off the ground: on Bedrock, where a bot resting on the bottom
  can be counted on the ground a second late, a dig of the ice took 19 s and the bot ran out of air. It now
  waits a little longer when the dig would be that slow, and digs only one that is quick as it will be timed.
- **Stuck recovery gets its tries again.** Mindcraft-CE's own count of stuck walks would end the walk right after
  stuck recovery's first try, before it backed out or tried another way. With stuck recovery on (it answers the
  walk's last resorts), the count is left to it.
- **World memory is saved when the bot's process dies of an error nothing caught.** The modules are told of
  the end as the process goes, so a save done at once, as world memory's last one is, is written.
- An exit that a module's own end reaches again (through `cleanKill`, say) waits for the first one, whose exit
  code stands; before, the second call's code could get in first.
- A module whose setup failed is forgotten, so it can be set up again, and modules set up together are all set
  up or none is: before, the ones set up ahead of the failure stayed on, never told of the world.
- A kernel is one agent's. A module set up on an agent whose bot already had a kernel made for another object
  (a test helper handed the bare bot) was handed that object as its agent, and read no profile; it is now
  refused, with the reason.
- The world queries a bot reads with nothing answering for it take a plain `{x, y, z}` as well as a `Vec3`, and
  answer nothing for a bot not in the world yet; an answer with only one of the two block readers (`blockAt`,
  `believedAt`) answers the other with it too, so neither reads the bot past it.
- The `vllm` provider starts again. It gave its client an empty API key, which the client takes for none and
  refuses, so a profile naming a `vllm` model stopped the agent as it loaded.
- On Bedrock, the bot crafts what takes any stone of a kind: stone tools, a furnace and a brewing stand, from
  cobblestone, cobbled deepslate or blackstone. A Bedrock server writes such an ingredient as a tag, and the bot
  took a tag's items to be those with the tag's word in their name, which fits planks and no stone. It said it
  lacked the resources while holding them. The same held for what takes any wooden slab (a composter, a barrel,
  a lectern), soul sand or soul soil (a soul torch, a soul campfire), either mushroom (a stew) and a metal nugget
  (a name tag). And a bot holding leggings and no egg is no longer taken to have an egg.
- **On Bedrock, putting away and sorting know every food.** What to keep on the bot and which chest group food
  goes in were read from the game data's food table, which Bedrock's doesn't have, so only a short built-in
  list counted as food there. They ask the edition seam now, as everything else that needs the table does.
- **On Java, a baby piglin is known for one.** Its age was read from the entry an animal keeps it in, one
  before a piglin's; it is found by name in the game data now. The good-neighbor rule that leaves the young
  alone, the idle look at a mob's eyes and the hunting mode all ask the same way.

### Removed

- **MineCollab tasks and NPC goals, as Mindcraft-CE removed them (#236).** `--task_path` and `--task_id` now
  stop the start with a message, where they would have been ignored and the run never ended; a profile's `npc`
  block is said to do nothing, once, and is passed over. The `npc_goals` module goes with them, and its slot
  `NPC`; so do the blueprint commands, which were blocked by default, and the `EXPLORE_WAY` slot that gave the
  NPC's item goals a way of exploring (exploring's commands are as they were).

## [1.4.1-bedrock.1.4.1] - 2026-12-17

The main line's 1.52.2-bedrock.1.54.2, made again on this line: Mindcraft-CE's changes through its commit `0192aebd`,
which took world memory and every fix the fork offered. World memory's review fixes come with it, as does crafting
that finds the best mix of recipes sharing an ingredient, with Mindcraft-CE's own fixes for Gemini, Claude and fair
play's searches. It is built on Mindcraft-CE's commit `0192aebd`.

### Changed

- A profile's own `world_memory` now turns memory on or off for that bot, as its `fair_play` already did. Fair
  play's sentence on an empty-handed search follows the line that searched, so whatever comes after it stays on
  lines of its own.
- When an item's recipes share ingredients in different ratios, such as magenta dye's, the bot crafts the
  combination that makes the most, where taking the recipe that could make the most first could fall short. From
  Mindcraft-CE's review of the shared-recipe crafting this fork offered (its #230).
- A model or api the bot doesn't know is reported as unknown straight away, without loading every provider's
  library to look for it (Mindcraft-CE's #228).

### Fixed

- Gemini: the safety settings, the profile's `params`, and an image request's system message reach the API, where
  the library ignored them; the profile's `url` is used as the API's address; and an image request with no model
  named uses `gemini-3.5-flash`, as text requests do, where it named no model at all (Mindcraft-CE's #223).
- Claude: a bot's first turn, with no conversation before it, is sent as the one message it is, without a stray
  `_` message before it that was marked for caching (Mindcraft-CE's #222).
- Fair play's searches answer nothing, instead of throwing or reading the world raw, while the bot has no
  position (before it spawns, or while it respawns), and pass over mobs whose position hasn't come yet
  (Mindcraft-CE's #224).
- World memory writes its list of which saved regions hold which blocks whenever it changes, not only once every
  region is written. A timed save that left a region for later kept the old list on disk, so after a restart a
  search by name never opened that region: blocks it remembered, such as sand, that `!recall` and fair play's
  searches couldn't find.
- A double chest with one half broken is remembered as the single chest left standing. The broken cell stayed
  part of the chest, so once the other half was seen again, memory and fair play's searches showed a chest where
  there was air. Another block in one half no longer forgets the half still standing and what it held. On
  Bedrock Edition, a chest whose block entity hasn't come is taken as not known, not as standing alone, so a
  double chest isn't split by a read that can't tell.
- A spot asked of `!recall` as "x z", which goes on to the map's `!mapRecall` with the map on, gets the checks
  `!mapRecall` itself gets: outside the overworld the map's own message is given instead of the overworld's
  ground at those coordinates, and a `!mapRecall` in `blocked_actions` is not reached this way.
- A name moved from a bare named spot to another place takes the spot with it. It stayed behind as a nameless
  place that nothing could reach or forget, listed by `!places` as an unnamed site with nothing there.
- `!namePlace` no longer renames a place that already has a name. Naming a mine entrance a few blocks from "home"
  turned home into "mine"; now the new name is a spot of its own beside it, and the reply says the old name is
  kept.
- `!recall`, `!places`, `!namePlace` and `!rememberToldPlace` answer "You are not in the world right now" while the
  bot has no position (before it spawns, or while it respawns), instead of throwing.
- A world memory file that is valid JSON but not the shape memory saves (a list where a list belongs, things with
  a position, the trail's crumbs and links whole) is set aside as damaged, as a file that isn't JSON is, instead of
  stopping the bot from starting.

## [1.4.0-bedrock.1.4.0] - 2026-12-17

The fixes from a review of 1.3.1. A swing refused for reach no longer uses up a player's leave to hunt, and a click
refused no longer loses the click that shuts a gate. A module that fails at a spawn no longer ends the agent unsaved,
and the bot stops acting once it exits. The prompt keeps to the commands the agent has. Modules now leave nothing
behind on the agent when they are taken off. It is built on Mindcraft-CE's commit `4b19b552`, as 1.3.1 was.

### Added

- For a module of one's own (docs/framework.md): the `PROTECTOR` slot, good-neighbor rules' say over whose blocks
  the bot may break, and two innermost bands, `tally` on `ATTACK` (what a hit that goes out uses up) and `route` on
  `ACTIVATE_BLOCK` (the clicks a walk makes on gates), each past every band that can refuse.

### Fixed

- An NPC goal that gathers a block no longer fails before it starts. It asked for the bot's builds in a way the
  framework had removed.
- With good neighbor's `protect_animals` on, a swing that fair play refuses for reach, or that the combat plugin
  just doesn't make, no longer uses up a player's `!allowHunt` leave. Only a hit that goes out does.
- With good neighbor's `close_gates` on, a click that fair play or the rule for lava, fire and TNT refuses no
  longer uses up the click a walk planned to shut a gate, which left the gate open.
- A module that fails at a spawn or a change of world ends the agent through its exit, so the history and world
  memory are saved first. Before, the process died without saving them.
- While an agent exits and its modules save, the bot does nothing more: its modes stop and the action it was on
  is stopped, so nothing it does lands after the history was saved.
- A player's message that a good-neighbor word (`!allowBreak`, `!allowHunt`, a protected area) fails to read now
  reaches the model. Before, it was dropped, and the bot never answered it.
- A profile that blocks `!entities` or `!nearbyBlocks` no longer fails every prompt that has `$STATS`. A command
  the agent hasn't got is left out of `$STATS` and `$INVENTORY`.
- The prompt's examples leave out any that use a command the agent hasn't got: one it blocks, one a module
  withholds, or `!lookAtPlayer` and `!lookAtPosition` with vision off. The default profile's example taught the
  model to call `!lookAtPlayer` when the bot had no camera.
- `!lookAtPlayer` and `!lookAtPosition` called before the bot is in the world say the camera isn't ready, instead
  of failing. Native vision reads `allow_vision` as the vision module does, so the two agree on whether there is
  a camera.
- Two modules that both withhold a command no longer stop the agent from starting, and while one withholds a
  command, a command another module adds over it doesn't bring it back.

## [1.3.1-bedrock.1.3.1] - 2026-12-15

The main line's 1.52.1-bedrock.1.54.1, made again on this line: the fixes from the review of 1.52.0, to the loop
check in generated code, the camera's load error and the gates good neighbor shuts. With one fix of this line's
own: a plug in a hole dug up under a frozen pond is no longer dug out again for the air over the ice. It is built
on Mindcraft-CE's commit `4b19b552`, as 1.3.0 was.

### Fixed

- A bot that digs up into the edge of a frozen pond and plugs the hole no longer digs its plug out again. The
  air it had seen over the pond's ice was taken for open ground over the plug, so the next route dug it, the pond
  ran in again, and a trip out of a cave could spend its whole time plugging and digging the same hole.
- A camera or browser view that fails to load is said to be missing its optional packages only when one of them
  is what's missing. A native build made for another Node, or an error in the camera's code, is reported as the
  load failure it is, with its cause, instead of advice to reinstall.
- The stop check at the top of every loop in model-written code returns from the function the loop is in, as the
  check after each statement does, instead of throwing. A loop in a listener or a timer that the code left behind
  runs after the action, while the stop flag still reads true, and the error it threw there reached no one and
  stopped the agent. Stopped code that returns is reported as stopped, not as finished.
- Good neighbor's gate closing (`close_gates`): a walk stopped between opening a gate and shutting it no longer
  leaves its shutting click waiting, which passed over a later click on that gate, such as a skill asked to open
  it, and still reported it done. An item, an orb or an arrow lying in a gate no longer holds it open, and a mob
  standing in one no longer stops the walk at every route the pathfinder hands over. A gate opened earlier is
  shut only from within reach of the bot's eyes, measured up and down too: from a cellar below it the click went
  out of reach, and the gate was let go as if shut.

## [1.3.0-bedrock.1.3.0] - 2026-12-15

The main line's 1.52.0-bedrock.1.54.0, made again on this line. A smaller footprint and steadier actions: a bot
loads only the model providers and the camera it uses, model-written code has a time limit it can't run past, and
an agent stopped by a signal saves its history. Good neighbor shuts the gates it opens, `craftRecipe` makes up a
count from an item's other recipes, and walks keep digging while their route is searched and no longer bridge from
a ladder or a vine. Here the gate closer stands in the good-neighbor module's band of the `ACTIVATE_BLOCK`
pipeline, and the stop signals have one handler. It is built on Mindcraft-CE's commit `4b19b552`, as 1.2.0 was.

### Added

- Good neighbor shuts a fence gate or wooden door the bot opened to walk through, from a block past it, so
  animals stay in their pen (`close_gates`, on by default). A gate it found open is left open, and one with
  something standing in it is shut on the next walk once it is clear.

### Changed

- A bot loads only the model providers its profile uses, not every provider's library: about 95 MB less
  memory and a second less to start for each bot. Speaking through OpenAI or Gemini loads that provider when
  the bot first speaks.
- The camera and the browser view (`allow_vision`, `render_bot_view`) are an optional install: prismarine-viewer,
  three, canvas and node-canvas-webgl are optional dependencies, loaded only when vision or the view is on.
  `npm install --omit=optional` leaves them out (about 450 MB and two native builds), a native build that fails
  no longer stops the install, and a bot without them runs with vision off and says why. A bot that doesn't use
  vision starts with about 30 MB less memory.
- When no one recipe can make as many as asked, `craftRecipe` makes the rest with the item's other recipes:
  sticks from oak and birch planks together, torches from coal and charcoal, furnaces from cobblestone and
  cobbled deepslate. It made what the closest recipe could and stopped there.
- Model-written code has ten minutes to run by default (`code_timeout_mins`), where before it had no limit.

### Fixed

- An agent stopped from the MindServer, or by SIGTERM, saves its conversation history before it exits, as it
  does when its connection ends, and is not taken for crashed.
- An action's time limit holds for code that holds the thread without waiting. Its timer can't fire while the
  code runs, so the action now also keeps its deadline: past it, the stop check that skills and generated code
  read (`bot.interrupt_code`) is true, and the action is reported as timed out.
- Model-written code (`allow_insecure_coding`) checks for a stop at the top of every loop. A loop that never
  awaits ends at the action's time limit, and one that awaits ends when its action is stopped, where before it
  went on running unseen after the bot had moved on.
- A Java live test server that doesn't start is stopped at once and its folder removed, and the error shows the
  end of its log. Old test worlds that hold a script's results lose the world and keep the results, where before
  they were kept whole and piled up.
- A walk that digs its way through stone while its route is still being searched keeps digging. A block it dug
  set off the search again, which stopped the dig under way and began it over, dozens of times on one walk; now
  a new search starts from the world as it is without stopping the dig.
- A walk no longer bridges a gap from a cell with a ladder or a vine in it. Backing up to the edge to place the
  block, the bot climbed instead, out of reach of the face to click, and fell into the gap.

## [1.2.0-bedrock.1.2.0] - 2026-12-15

The main line's 1.51.0-bedrock.1.53.0, made again on this line. Good-neighbor rules grow from other players'
builds to players themselves, animals, chests and hazards. The bot never attacks another player, leaves alone a mob
that is plainly someone's, keeps lava, fire and TNT away from what is someone's, and on its own idea uses only the
chests that are its to use. A player can mark a protected area and a loot chest from the chat. Routes dug up under a
pond, a lake or ground full of flooded caves get past the water that breaks in. Here the rules are the
good-neighbor module's: the hits, placements, clicks and chest windows they guard are pipelines of the bot's body,
the rules the skills ask are slots, and a player's own words are read in the message pipeline before any model sees
them. It is built on Mindcraft-CE's commit `4b19b552`, as 1.1.1 was.

### Added

- Good-neighbor rules cover players and animals. The bot never attacks another player (`good_neighbor.protect_players`,
  on by default; the model has no `!attackPlayer` command then). And it leaves alone a mob that is plainly
  someone's: one with a name tag, a tamed one, one on a lead, an animal that is fenced in, and a young animal
  (`good_neighbor.protect_animals`, which was reserved). A hit on one is refused with the reason, whatever tries
  it. A player lets the bot take animals from a pen by typing `!allowHunt cow 2` in chat
  ([docs/good-neighbor.md](docs/good-neighbor.md#players-and-animals)).
- Good-neighbor rules keep lava, fire and TNT away from what is someone's: a lava bucket is not emptied within
  6 blocks of a block the bot may not break, of another player or of an animal it leaves alone, flint and steel
  or a fire charge not used within 4 blocks (of blocks, only those that burn), and TNT not placed within 8
  ([docs/good-neighbor.md](docs/good-neighbor.md#lava-fire-and-tnt)).
- A chest can be marked `loot`: a chest found out in the world that a player says is nobody's
  (`!markChest(x, y, z, "loot", "same")`). The bot fetches from loot chests freely, on its own idea too, and
  never puts things away into one. Only a player can say so: the bot on its own idea is refused
  ([docs/chest-sorting.md](docs/chest-sorting.md#whose-chests-it-sorts)).
- Good-neighbor rules cover chests (`good_neighbor.protect_chests`, which was reserved; it needs `chest_sorting`).
  On its own idea the bot takes from and puts into only the chests that are its to use: its own, shared ones,
  and loot to take from. A player's chest and one nobody has spoken for stay shut, with what to ask. This holds
  for `!takeFromChest`, `!putInChest` and for code the model writes, at the chest skills and at the window of
  any chest the bot opens, clicks on its slots included. A player who asks is not refused
  ([docs/good-neighbor.md](docs/good-neighbor.md#chests)).
- A fetch that comes up short asks about chests nobody has spoken for. One that held the item comes with the
  question for a player and how a yes is recorded, and with world memory on that covers every chest the bot ever
  opened, however far: "you remember 12 iron_ingot in an unclaimed chest at 120, 40, -300". A remembered chest
  the bot may take from that is too far for a fetch is named as one to go to. `!recall` says whose each
  remembered chest is, `unclaimed` when nobody has said
  ([docs/chest-sorting.md](docs/chest-sorting.md#putting-away-and-fetching)).
- `!markRememberedChests(place, beyond, owner)` says whose many chests are at once, from what the bot remembers:
  the chests inside a place it knows by name, the ones more than so many blocks away, or both. "Anything past
  100 blocks from here is loot" is one command. Only chests nobody has spoken for are marked, only a player can
  say they are loot, and it needs world memory
  ([docs/chest-sorting.md](docs/chest-sorting.md#whose-chests-it-sorts)).
- A player marks a protected area in the game by typing `!protectArea <name> <radius>` in chat (a circle round
  where the bot stands; a middle or two corners can be given too), takes it away with `!unprotectArea <name>`
  and hears them with `!protectedAreas`. The bot breaks nothing inside one, natural ground included. The areas
  are kept per world, and only the player who marked one can change it; the model has no such command.
  Routes go round a protected area, from the settings or marked in the game, when the way round is short
  ([docs/good-neighbor.md](docs/good-neighbor.md#protected-areas)).
- `!attack`, hunting, self-defense and the threat reflexes pass over the mobs good-neighbor rules protect:
  the bot takes the nearest mob it may attack, says why when every one in sight is someone's, and backs away
  from a hostile mob it may not fight (a named zombie) when it comes.

### Changed

- `!takeFromChestAt` and `!putInChestAt` follow whose the chest is. A chest a player names is used, with a word
  about it when it is another player's or nobody has said whose it is. On its own idea the bot takes from and
  puts into only its own and shared chests, takes from loot, and is refused at a player's chest or one nobody
  has spoken for, with what to ask ([docs/chest-sorting.md](docs/chest-sorting.md#what-the-model-can-ask)).
  They refused nothing before.
- On its own idea the bot no longer says whose a chest is, whether it may be sorted unasked, or what it is for,
  unless the chest is its own or shared. It could mark a chest nobody had spoken for as its own and then take
  from it, or mark a player's chest as one it may always sort. A player who asks is not refused
  ([docs/chest-sorting.md](docs/chest-sorting.md#whose-chests-it-sorts)).

### Fixed

- A bot that digs up into the bed of a pond or lake comes up clear of it. After plugging the hole it kept
  only three blocks away for a minute, so under a wide pond it opened the bed again every few blocks along,
  flooding its tunnel each time, until it drowned or its time ran out. It now keeps eight blocks clear of the
  hole for ten minutes (though never the ground right by its goal), leaves the two blocks under the bed
  alone too, since a bed of sand falls into what is dug under it, and tunnels on underneath until it is past
  ([docs/route-planning.md](docs/route-planning.md)).
- A bot whose stair has just flooded from a hole it plugged waits a few seconds for the water to run off, then
  goes on. It used to find no way down its wet stair, say it was shut in, and dig a new tunnel right beside the
  hole, into the same lake again.
- A hole the water comes in by gets plugged more reliably: the bot tries again when the server refuses the
  block, plugs a hole it was standing in once it has stepped back, and plugs by hand when it can find no way on.
  From its own tunnel by the hole it now digs steps down to get under the water, where it used to walk all the
  way back down the stair it had come up by.
- Under the ice of a pond, the bot no longer tunnels out through the pond's wall. A stair dug up from the pond's
  floor counted as dry after its first step, so it looked cheaper than breaking the ice overhead, and the bot
  ran out of breath digging it. The tunnel is now priced as the flooded one it is, a block up as well as level
  and down ([docs/route-planning.md](docs/route-planning.md)).
- Water that runs into a block the bot dug while swimming under water is no longer plugged as a lake breaking
  in. It is the water the bot swims in, and stopping to plug it cost a bot under a pond's ice its breath.
- Underground, the bot no longer digs its own way up beside an open staircase. Sent to a goal high above it, it
  looks up toward it before it plans, and as it walks it glances at a block it has only guessed at before it
  digs it, and plans again when the way is open ([docs/route-planning.md](docs/route-planning.md)).
- A step or a bridge block the pathfinder placed beside the bot is the bot's to take down again, as its pillars
  are. The block's own update reaches the pathfinder before the placement settles, and it has stopped placing by
  then, so only a block under the bot's feet was known for the pathfinder's: one placed beside it was taken for
  one to keep, which the bot would then not break ([docs/good-neighbor.md](docs/good-neighbor.md#the-bots-own-blocks)).
- A way the bot walked before is no longer joined inside a place its routes pay to enter, when that place is
  priced the same all through, as a protected area is. A remembered way that started inside one and led out
  went up in price nowhere along itself, so the bot walked in to get onto it. The walk onto the way now counts
  ([docs/world-memory.md](docs/world-memory.md)).

## [1.1.1-bedrock.1.1.1] - 2026-12-15

The main line's fixes from 1.50.2-bedrock.1.52.2, made again on this line. The building tools speak Java's block
states on Bedrock, beds and stairs included, and say when a block they report is one the bot only remembers. A
route digging a staircase down to a deep goal goes on down it, a block clicked to place goes out only with that
block in hand, and a remembered way is not given up at its last step. On `framework-bedrock` this release also
brings the Bedrock bot's walking and sprinting into step with the server's (`CHANGELOG-bedrock.md`). It is built on
Mindcraft-CE's commit `4b19b552`, as 1.1.0 was.

### Fixed

- A route that digs a staircase down to a goal deep in the ground goes on digging it once the goal is less than
  24 blocks below: the rule that allows such a stair went by how far below the goal still was, so partway down
  no step down was offered, and the bot stood in its own stair until the walk gave up
  ([docs/route-planning.md](docs/route-planning.md)).
- On Bedrock Edition the building tools (`building_tools`) speak Java's block states, as on Java: `placeBlockAt`
  takes a stair's `facing` and `half`, which it refused as invalid states, and sees a stair already placed that
  way as in place, and `inspectBlock`, `inspectBlocks` and `inspectBuilding` give `facing`, `half`, `type`, `axis`
  and `open` where they gave Bedrock's `weirdo_direction` and `upside_down_bit`
  ([docs/edition-seam.md](docs/edition-seam.md)).
- On Bedrock Edition `placeBlockAt` takes a bed's `facing`, and checks its other half where it lies. A Bedrock bed
  is one block, `bed`, with its way kept as a number: the way could not be asked for, and the other half was never
  checked.
- Under fair play the building tools no longer report a block the bot only remembers in its default state. World
  memory keeps a plain block's name, not its state, so a stair out of view read as facing north (east on Bedrock)
  whichever way it faced; it is now given with `"stateSeen": false` and no properties, and `placeBlockAt` asks the
  model to look at it instead of answering "Already matches". `inspectBuilding` marks it the same way in its
  palette, and a remembered crop, which memory keeps without its age, is marked too
  ([docs/fair-play.md](docs/fair-play.md)).
- Travel along a remembered way no longer gives the way up with an error ("Could not follow the trail") when the
  last hop brings the bot to the end and then fails: the way counts as walked.
- A block the pathfinder set out to place is no longer clicked with whatever the bot holds by the time its head has
  turned: when a path reset put a pickaxe in its hand during the look, the click went out with the pickaxe and the
  server refused it. The placing now ends without a click.
- Gathering while seeing all around (`fov_degrees` off) no longer leaves a block's drop behind when the drop shows
  up just after the pickup has looked: when a break gave nothing, the bot waits a moment and picks up again if an
  item has come into view where the block was. Through a player's screen it already looked there
  ([docs/fair-play.md](docs/fair-play.md)).

## [1.1.0-bedrock.1.1.0] - 2026-12-14

Mindcraft-CE's own parts stand where the fork's do. Self-prompting, the camera and NPC goals are modules now,
each on when its setting or profile asks for it, and a module's commands and modes belong to the agent it was
set up on rather than to every agent of the process. The bot plays as it did. It is built on Mindcraft-CE's
commit `4b19b552`, as 1.0.0 was.

### Changed

- **Self-prompting is a module.** Mindcraft-CE's `!goal` is set up with the other modules (`self_prompting`, always
  on) rather than by the agent itself, and everything that asks about the agent's goal asks it at a slot. A module
  of your own can answer that slot with another way of working toward a goal.
- **NPC goals are a module.** Mindcraft-CE's NPC goals and blueprints (a profile's `npc`) are set up by the
  `npc_goals` module, which is on only for a profile that has them; an agent without them no longer reads the
  blueprints or listens for the bot going idle.
- **A module's commands are its agent's own.** What a module adds to the commands is there for the agent it was set
  up on, not for every agent of the process, and `blocked_actions` is read from that agent when its commands are.
  Code of your own reads them with `getCommand(name, agent)` and `getCommands(agent)`.
- **So are its modes.** Each agent has its own copy of the stock modes, so switching or pausing one agent's leaves
  another's in the same process as they were, and a module's mode goes into its agent's list alone.
- **Vision is a module.** Mindcraft-CE's camera is set up with the other modules (`vision`, on with `allow_vision`),
  and `!lookAtPlayer` and `!lookAtPosition` are its own: with vision off, or under fair play, the model no longer
  has the two commands in its list, where they used to stand only to answer that vision was off.

## [1.0.0-bedrock.1.0.0] - 2026-12-14

The framework line's first release: the fork rebuilt around a kernel that every feature plugs into as a module.
A module says in its manifest what it is and when it is on, and stands in the agent's loops (a message, a
result, every action, the modes, the bot's own methods) at points made for it, instead of wrapping the agent's
code; a module of your own can stand there too ([docs/framework.md](docs/framework.md)). The bot plays as it did,
with the fixes below that the rework brought to light. It is built on the main line's 1.50.1-bedrock.1.52.1 and
Mindcraft-CE's commit `4b19b552`.

### Added

- **Modules of your own.** The new `extra_modules` setting names modules in an `extra_modules/` folder, which are
  set up with the built-in ones when an agent starts. `docs/framework.md` says how to write one.

### Changed

- **An agent's modules are set up through one list** (`src/agent/modules.js`), in the order they always were. A
  module whose setting is on and that fails to set up now stops the agent with its name in the error.
- **A stopped agent gives its modules a moment to save.** Every exit, a stop asked by the MindServer or Ctrl-C
  included, first waits up to 3 seconds for the modules to finish.
- **`corridors` in a profile counts with fair play on too.** It did with fair play off; with it on, only the
  setting in `settings.js` was read.

### Fixed

- **A dig of a protected block is refused, as the good-neighbor rules say.** Routes and block collecting already
  left other players' builds alone, but the refusal of the dig itself was put on before the bot had its `dig`,
  and so never was: code the model wrote, or a walk digging on a plan made before the bot saw whose block it was,
  could break one.
- **`blocked_actions` blocks a module's commands too.** The block was applied once, before the modules added
  their commands, so `!recall`, `!explore` and the like stayed in reach when listed. A blocked command is now left
  out whenever the commands are read.
- **The bot no longer looks an enderman in the eye.** The guard on its looks was put on before the bot had its
  `look`, and so never was.
- **A note for the model is no longer lost to a mode.** A furnace that is done and a change world memory noticed
  are told once, with the next result. They went on the next action's result, whoever's: when a mode or a reflex
  acted first, or the action was cut short, the note was used up on a result the model never read. They now go
  on the next result the model reads.
- **A reflex that ran out of time still tells the model.** When a threat reflex cut an action short and its own
  action then timed out (no way out of the lava, no air found), the model was not told its action had stopped,
  and the bot stood still. It is told now, as it already was for the stock modes.

## Bedrock Library Pins

Until 2.0.0 a `framework-bedrock` branch beside `framework` installed the libraries that play Bedrock Edition, at pins of
its own. What changed in those pins, by the release that brought it:

### 1.5.0-bedrock.1.5.0 - 2026-12-21

Released with `framework`'s 1.5.0-bedrock.1.5.0, which it brings to `framework-bedrock`: these are the pins and
patches that came with it, the ones the main line's `bedrock` took with 1.52.2-bedrock.1.55.0 and
1.54.0-bedrock.1.57.0, and one fix of this line's own.

#### Fixed

- A block placed while the bot picks up more of the same is placed (`patches/mineflayer+4.39.0.patch`, on
  `lib/plugins/place_block.js`). A Bedrock server takes a click only when the held item sent with it matches its
  own record of the stack, and a bot that dug a dirt pillar down and built it up again clicked while the dug dirt
  was still coming in: the click went with the old count and placed nothing, in 17 of 24 runs of the scene that
  does it. A refusal while the held stack changes is now clicked again, once the stack has settled and the bot's
  body is clear of the cell, twice at most: 24 of 24.
- Bedrock's dig keeps the pace of the moment (`patches/mineflayer+4.39.0.patch`, on the adapter's
  `lib/bedrock_plugins/digging.js`). It took its speed from the instant it began, so a bot at the bottom of a
  pool that bobbed off it then broke a lid of ice five times slower and drowned under it; the break now builds
  up a tick at a time, at the bot's speed in each.

#### Changed

- The pinned protocol library (`lantern-eight/bedrock-protocol` `bedrock-combined`, now at `190b867`) is release
  3.62.0 with the HTTP hand-off still merged on top. It speaks Bedrock 1.26.70, so the bot joins a current
  server, 1.26.70 or its 1.26.71 hotfix; with 3.61.0 it spoke 1.26.60, which such a server refuses.
- The pathfinder and physics patches carry this release's changes at the Bedrock pins' line numbers:
  Mindcraft-CE's pathfinder fixes, every door, gate and trapdoor in Bedrock's names (`trapdoor`, `fence_gate`,
  `wooden_door`, and `open_bit` for whether one stands open), and the climb up a ladder through an open trapdoor
  over it, read from Bedrock's `direction` and `facing_direction`.

### 1.3.0-bedrock.1.3.0 - 2026-12-15

Released with `framework`'s 1.3.0-bedrock.1.3.0, which it brings to `framework-bedrock`: these are the pins that
came with it, the ones the main line's `bedrock` took with 1.52.0-bedrock.1.54.0.

#### Fixed

- The pinned Bedrock adapter (`lantern-eight/mineflayer` `bedrock-combined`, now at `27682eb`) drops the chunks
  outside the area the server keeps up to date for the player (`network_chunk_publisher_update`), as the game's
  client does. It kept every chunk it was sent, so a place the bot came back to read as it was left until its
  chunk came again, so what compares what the bot sees over time took a change made while it was away for one it
  saw happen; and a long session held every chunk it had visited (Pix3lPirat3/mineflayer#31).
- The pinned Bedrock pathfinder (`lantern-eight/mineflayer-pathfinder` `bedrock-combined`, now at `3f72b8a`) has
  `main`'s two new pathfinder fixes, made again for Bedrock: a walk digging through stone while its route is
  still being searched keeps digging, and no bridge is placed from a cell with a ladder or a vine
  (PrismarineJS/mineflayer-pathfinder#421, #448).

### 1.1.1-bedrock.1.1.1 - 2026-12-15

Released with `framework`'s 1.1.1-bedrock.1.1.1, which it brings to `framework-bedrock`: these are the pins that
came with it, the movement pins the main line's `bedrock` took with 1.50.2-bedrock.1.52.2.

#### Fixed

- The pinned physics (`lantern-eight/prismarine-physics` `bedrock-combined`, now at `dc75f1d`): a Bedrock bot
  walks and sprints on the ground at the speeds the server steps a player at, about 4.3 and 5.6 blocks a second,
  as on Java. It walked at 2.75, so the server had the player ahead of the bot and put the bot forward half a
  block or more about once a second, on an edge or a one-block bridge too (Pix3lPirat3/prismarine-physics#2).
- The pinned Bedrock adapter (`lantern-eight/mineflayer` `bedrock-combined`, now at `8a76e05`) ends a sprint on the
  server when the bot lets go of sprint and walks on, by letting go of forward for that one tick as a player does.
  The server went on sprinting the player while forward was held, and put the walking bot forward half a block
  every seven ticks or so, which could carry it over an edge (Pix3lPirat3/mineflayer#30).

### 1.0.0-bedrock.1.0.0 - 2026-12-14

The framework line's first release. Its pins are the ones the main line's `bedrock` branch had at
1.50.1-bedrock.1.52.1, the release `framework` starts from, unchanged; what came before them is in that branch's
`CHANGELOG-bedrock.md`.

[2.1.0]: https://github.com/lantern-eight/mindcraft-ce/compare/framework-v2.0.0...framework-v2.1.0
[2.0.0]: https://github.com/lantern-eight/mindcraft-ce/compare/framework-v1.5.0-bedrock.1.5.0...framework-v2.0.0
[1.5.0-bedrock.1.5.0]: https://github.com/lantern-eight/mindcraft-ce/compare/framework-v1.4.1-bedrock.1.4.1...framework-v1.5.0-bedrock.1.5.0
[1.4.1-bedrock.1.4.1]: https://github.com/lantern-eight/mindcraft-ce/compare/framework-v1.4.0-bedrock.1.4.0...framework-v1.4.1-bedrock.1.4.1
[1.4.0-bedrock.1.4.0]: https://github.com/lantern-eight/mindcraft-ce/compare/framework-v1.3.1-bedrock.1.3.1...framework-v1.4.0-bedrock.1.4.0
[1.3.1-bedrock.1.3.1]: https://github.com/lantern-eight/mindcraft-ce/compare/framework-v1.3.0-bedrock.1.3.0...framework-v1.3.1-bedrock.1.3.1
[1.3.0-bedrock.1.3.0]: https://github.com/lantern-eight/mindcraft-ce/compare/framework-v1.2.0-bedrock.1.2.0...framework-v1.3.0-bedrock.1.3.0
[1.2.0-bedrock.1.2.0]: https://github.com/lantern-eight/mindcraft-ce/compare/framework-v1.1.1-bedrock.1.1.1...framework-v1.2.0-bedrock.1.2.0
[1.1.1-bedrock.1.1.1]: https://github.com/lantern-eight/mindcraft-ce/compare/framework-v1.1.0-bedrock.1.1.0...framework-v1.1.1-bedrock.1.1.1
[1.1.0-bedrock.1.1.0]: https://github.com/lantern-eight/mindcraft-ce/compare/framework-v1.0.0-bedrock.1.0.0...framework-v1.1.0-bedrock.1.1.0
[1.0.0-bedrock.1.0.0]: https://github.com/lantern-eight/mindcraft-ce/compare/v1.50.1-bedrock.1.52.1...framework-v1.0.0-bedrock.1.0.0
