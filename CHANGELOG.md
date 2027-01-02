# Changelog

All notable changes to this fork are recorded in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

Version numbers are this fork's own. Each release names the Mindcraft-CE commit it is built on.

## [Unreleased]

## [3.20.0] - 2027-01-02

Bots that play more like people do. They notice what they come across and remember where it was, go to bed by themselves, look after their
tools, and work together: one can lead, and they share chests. Most of it comes from reading through long plays, for where bots stood about
or went in circles. Built on Mindcraft-CE's commit `257f13a9`, as 3.19.0 is.

### Added

- **The Brain hears what the bot noticed while it was working.** A furnace that is done, a tool that broke, a place that has changed and a
  safety mode that is on again were told under the next tool result, which during a job only the Task reads. Each of them now has it once, under
  what it reads next and as it stands by then. The new setting `notes_per_call` (5) limits how many lines of what it noticed go to each at a time
  ([docs/brain.md](docs/brain.md#in-passing)).
- **The bot says what it came across.** A vein of ore, a village, a chest or a bed that isn't its own, a portal, a monster spawner, lava
  and the like are told in one short line when they first come into view: "You came across 12 iron_ore at 31, 52, -7: 14 blocks
  north, below." What lies together is one note, told once for as long as world memory lasts. What is worth a word is one list,
  a line for each kind ([docs/world-memory.md](docs/world-memory.md#what-comes-into-view)).
- **The bot knows a way into a cave when it sees one.** It is told like the rest, `!explore` names those it came across,
  and `!recall("cave")` lists them. `!recall("village")` and `!places` know a village from a lone house.
- **The bot sees what color a sheep is.** `!entities`, `!recall` and the answers of a search say it ("sheep x4 (3 white, 1 gray)"), and
  which are shorn. `!attack`, `!searchForEntity`, `!exploreFor` and `!recall` take a color with it: `!attack("white sheep", 3)`. A bed takes
  three wool of one color, and the bot hunted for it without knowing.
- **The bot turns to the sheep it hears.** `!attack` and `!searchForEntity` that find none turn to where one was last seen or
  heard before they give up, and say where that was: "The last sheep heard was 4 seconds ago: east, close." They looked round
  only when the bot hadn't for a while, so it was often told of no sheep with one calling behind it.
- **An answer that finds nothing says where the bot remembers some, however far off.** `!searchForEntity`, `!attack`, `!searchForBlock`,
  `!collectBlocks` and `!useOn` name up to three places, each with its distance and how long ago that was, and a flock seen just
  now before a nearer one from hours ago. Only `!searchForEntity` did, within twice its range. World memory now gives the same
  sentence for blocks, beds, chests, workplaces, ripe crops and items in the chests the bot may take from, to any skill or module
  that asks ([docs/world-memory.md](docs/world-memory.md#what-a-search-adds)).
- **A bot with no food is told where it remembers some:** "You carry no food. You remember 5 bread in the chest at 40, 64, 0: 40
  blocks east, looked into 10 minutes ago." Ripe crops count too. Only chests it may take from and fields it may pick are named
  ([docs/brain.md](docs/brain.md#how-things-stand)).
- **Crafting that lacks something says which chest holds some:** "You are missing: 3 iron_ingot. You remember 12 iron_ingot in the chest
  at 40, 64, 0: 40 blocks east, looked into an hour ago."
- **A trade with no villager near says where the bot saw some.** `!showVillagerTrades` and `!tradeWithVillager` look 16 blocks off.
- **With no crafting table, furnace, composter, chest, door or field near, the bot is told of the ones it remembers,** and of a chest or
  a field, whose it is. Each command looks its own 16 to 64 blocks off and then said there was none. Asked to take something, it
  hears which chests hold it.
- **A bot that lacks an item is told which chest holds some,** as a recipe is: what it was to place, wear, eat, hand over or use, a
  tool for the block or for the way down or through, something to smelt or to burn, seeds or a hoe, what `!getTool`,
  `!getCraftingPlan` and a building plan come up short of, and another tool of the kind when one breaks. `!putAway` and `!stash` with
  no chest near name the nearest ones farther off.
- **A place the bot doesn't know by name is answered with the nearest ones it does know,** named or not, and what is at each:
  "You don't know a place called "base". The nearest places you know: an unnamed site near 22, 64, 4: chest 2, furnace 1, red_bed 1
  (22 blocks east)." In plays bots asked `!goToPlace` for "base" and the like, and no bot had ever named one.
  `!forgetPlace` answers the same way.
- **The bot is told when a tool breaks,** and what is left: "Your iron_pickaxe wore out and broke. You have: stone_pickaxe."
  Of the last one it is told where: "Your iron_pickaxe wore out and broke at -549, -40, -799. You have no other pickaxe."
- **An idle bot swims ashore.** A bot whose job ended in the middle of a lake trod water there until it was told something else. Now it
  makes for the nearest shore in view after five seconds, and says when there is none. Where it was told to swim, or went
  after a fish or a player in the water, it stays for two minutes. `"out_of_water": false` in a profile's `modes` turns it off
  ([docs/threat-reflexes.md](docs/threat-reflexes.md#lava-and-water)).
- **A new stone pickaxe is made where the old one wears out.** Before a dig goes on through rock, a bot whose stone pickaxe is nearly
  worn out makes the next one from what it carries: three stones and two sticks, or the planks or logs for them, at a table nearby
  or the one in its bag. Asked to collect stone with a good iron pickaxe, it takes the wood for a cheap one only where plenty is left
  over. Shut in, or deep in rock, with no pickaxe to spare it makes one too, before it digs by hand
  ([docs/tool-care.md](docs/tool-care.md#the-next-stone-pickaxe)).
- **The bot says who keeps the night from being skipped.** That takes everybody in the world lying in a bed. Where it only said that
  somebody wasn't, it now says "Not in bed: Tess.", as far as a player can know it. A helper reads that it has no bed
  ([docs/nights-and-deaths.md](docs/nights-and-deaths.md#taking-it-along)).
- **The bot knows where its home is without being told.** With no place saved as "home" or "base" it is where its own chest, furnace and
  bed stand together, two of them at least, and of several such spots the one it used last. An old camp is none. `!goToPlace("home")` and
  `!goToRememberedPlace("base")` walk there, `!recall("home")` says what is at it, and what the bot reads at each request, at
  nightfall and when it puts its valuables away goes by it too. In plays no bot ever saved one, so all of that read "none"
  ([docs/world-memory.md](docs/world-memory.md#home)).
- **The bot is told of the bed it has as the night comes near:** "You carry a bed.", or "You have a bed 70 blocks north, at 12, 64, -70." A
  bed it set up and never slept in counts, and by day too it no longer reads that it has none. `!shelter` in the evening names the bed
  before it shuts the bot in, once: in plays bots dug in for the whole night with a bed in the bag
  ([docs/nights-and-deaths.md](docs/nights-and-deaths.md#the-bed-for-tonight)).
- **`!goToBed` walks to the bot's own bed up to 100 blocks away,** says whose bed it goes to when that is a villager's or a player's,
  and with none in reach where it remembers some. It looked 32 blocks and said there was none. A bed that is somebody's comes
  after the one the bot carries ([docs/nights-and-deaths.md](docs/nights-and-deaths.md#which-bed)).
- **The bot goes to bed by itself as the night falls** (`sleep_by_itself`, on by default), with the bed in its bag or one it knows within
  48 blocks, and goes on in the morning. No model is asked: slept through, a night is over in seconds, and in plays bots with a bed
  spent it in a pit. It leaves what a player asked for alone, and lets a fight or a mob near by come to an end first. When it can't
  sleep, the model reads why, and the night goes on as before. With others in the world it goes too: bots that play together all do, and
  skip the night. After one that wasn't skipped it lets somebody else go first for three nights, and where one sleeper turns out to be
  enough it always goes ([docs/nights-and-deaths.md](docs/nights-and-deaths.md#to-bed-by-itself)).
- **When somebody else goes to bed, the bot comes out of its shelter to lie down as well.** It waited in there until morning, and they
  with it, since a night is skipped only with everybody in bed.
- **Bots that play together can use each other's chests** (`share_chests`, off by default, on in long plays). Each tells the others of the
  chests it put down itself, and they read "Cora's, shared with you" and take from them and fill them like shared ones. Only the bot that
  put a chest down can share it, and never one of a player's. In plays no bot ever took anything from another's chest: nobody had said
  whose it was ([docs/chest-sorting.md](docs/chest-sorting.md#chests-of-bots-that-play-together)).
- **One bot can lead another** (`lead` in a helper's profile). The lead's Brain has a tool, `tell`, and what it tells its helper wakes the
  helper, as does a line in open chat that calls it by name. What the helper answers is a note to its lead and wakes nobody, so the two
  don't talk all night. In plays the lead's orders never arrived, and its helper stood about for hours
  ([docs/companions.md](docs/companions.md#a-helper-and-its-lead)).
- **A helper keeps an order until it is done,** and tells its lead when it is, or that it gave it up and why. Each order is a goal of
  its own, so a newer one doesn't make it forget the older, and with nothing under way it is asked about it. In plays an order was lost
  with the job it was given for, and nobody heard of that.
- **A helper goes to rest when its lead does.** At work for its lead it saw to no night of its own, and stood beside the bed the lead lay
  in, so the night was not skipped either. Now it goes to bed or digs in as soon as its lead has
  ([docs/companions.md](docs/companions.md#a-helper-and-its-lead)).
- **A helper takes up a follow it has lost.** When its lead is in view again, or tells that it is within 128 blocks, the helper goes on
  following it. In plays a follow ended twenty seconds after the lead was out of sight, and with that the helper's work for the day
  ([docs/companions.md](docs/companions.md#a-helper-and-its-lead)).
- **A helper with nothing to do says so to its lead,** after three minutes and then ever more rarely, up to once an hour. It is a note
  that wakes nobody and asks no model ([docs/companions.md](docs/companions.md#a-helper-and-its-lead)).
- **A lead reads how its helper is,** in one line with each request: "Tess, your helper: nothing to do for 58 min, 92 blocks north, no bed,
  no weapon. Last order: "get 3 wool", not done after 12 min." The helper tells it of itself, and reads the like of its lead. In plays
  the lead stood beside a helper that had been idle for an hour and didn't know
  ([docs/companions.md](docs/companions.md#a-helper-and-its-lead)).
- **A part of a shared project that came open again more than once says so:** "#1 gather wool, 0 of 9 white wool (came open again 2
  times)". In plays two parts that could not be finished were taken and given up a dozen times, and each bot that took one thought it
  was the first ([docs/shared-projects.md](docs/shared-projects.md#when-a-part-comes-open-again)).
- **A bot that is brought something by another waits for it** (`hand_overs`, on by default). It stands still for 15 seconds at the most,
  unless it is in danger, picks up what is thrown, and goes on with its job from where it was. In plays 21 of 58 hand-overs between bots
  worked, and in most of the others the one it was for was at work and had walked on. Nothing changes for people
  ([docs/shared-projects.md](docs/shared-projects.md#handing-things-over)).
- **A long play can have one sleeper skip the night** for all its bots (`--one-sleeper` of `tests/live/long_play.js`,
  [docs/run-reports.md](docs/run-reports.md#a-long-play)).
- **A bot knows when it has no pickaxe or no weapon.** Each request says so, as it does of food, and what the wood and stone in
  the bag are enough for: "You have no pickaxe and no weapon. Your bag is enough for a wooden pickaxe". In plays, bots that had lost
  their tools went without for hours, with the wood for new ones in the bag
  ([docs/brain.md](docs/brain.md#how-things-stand)).
- **A bot with nothing left to do knows it, and hears of the morning.** In plays, bots finished the first part of what they were
  asked for, decided to wait, and stood about for hours: with no goal left nothing ever asked them again. Now the Brain is told
  so as its last job or goal ends, together with what a player last asked for and didn't call off, in the player's own words. Once a night is over
  it is told that too, when it has nothing under way. That is one request a day of the game at most, and none for a bot that was only
  ever told "hi" ([docs/agent-system.md](docs/agent-system.md#what-wakes-the-brain-unasked)).
- **The bot keeps away from an edge it fell off.** The edge a fall of seven blocks or more began at is remembered for each world, also
  over a restart, and every route planned later goes round it where that costs less than going along it
  ([docs/threat-reflexes.md](docs/threat-reflexes.md#danger-zones)).

### Changed

- **`!recall` tells of ore, trees and other plain blocks by the place.** A vein is one line with how many of its blocks the bot has
  seen, where one vein could take all five lines. Iron ore in deepslate is told with the rest of the iron ore.
- **Digging down leaves the iron pickaxe for the ore that needs it.** With every other pickaxe nearly worn out, a dig took the iron one
  for plain stone until it broke, and then the last uses of the others. Now it stops before that, and says why, what a new stone
  pickaxe takes, and what of it the bot carries. Asked for again, the dig goes on with the iron one. Iron ore, gold, redstone
  and diamonds still get it at once, and so does stone the bot was asked to collect. Its last uses are kept either way.
- **What a bot with no bed reads is no order any more.** "Get one before you mine, build or explore any further" is now what a night is like
  without one and with one. What is missing for a bed, and where sheep are, it reads as before
  ([docs/nights-and-deaths.md](docs/nights-and-deaths.md#at-nightfall)).
- **The training traces say how each reflex came out.** A `mode` event has what the threat reflexes said, which it left out before,
  and a new field, `ended`: "Took cover from the pillager (covered)."
  ([docs/training-traces.md](docs/training-traces.md)). The page's log of a bot shows the threat reflexes' words too.
- **Exploring doesn't go back to what killed the bot.** `!explore("on")` after a death carried on the walk the bot had died on, and
  in plays one bot was shot by the same pillagers four times in half an hour. A death now ends the walk, and a bot left to
  choose its way takes another one. What `!explore` and `!exploreFor` answer names the recent deaths ahead, as a fact: "You died
  twice that way in the last 26 minutes, to a pillager, about 60 blocks on" ([docs/explore.md](docs/explore.md)).
- **A bot that waits looks about.** By its bed for the evening, in `!stay`, beside the player it follows or at its furnace it used to
  stare one way, and in plays it was hit from behind while it waited for the night. It now turns its head every two to three
  seconds, and has looked every way within about ten, but never away from a hostile mob in view
  ([docs/threat-reflexes.md](docs/threat-reflexes.md#the-glance)).
- **A bot no longer takes its own caution for somebody's order.** In plays, bots gave themselves jobs with a limit ("stay within 60
  blocks", "nothing below y 90"), took it for a rule someone had set, and waited for a permission nobody was there to give: one
  starved with sheep just past its line, one never dug for diamonds. Now the model that does a job is told that the limits are the
  bot's own, or which player asked for the job and in what words, and the memory keeps only the rules a player set, with that
  player's name. A goal no player has to do with can no longer wait until it is asked for
  ([docs/agent-system.md](docs/agent-system.md#brain-task-and-rp)).
- **The list of goals says only what still holds.** A finished goal drops off it after a day of the game, and when the bot dies: one
  bot read "Wood tools (completed)" for ten hours after it had lost them. An open goal says how old it is and for how long
  nothing came of it, and so does each of its notes. A goal of the bot's own that nothing came of for an hour is asked about,
  once: keep it, change it or drop it. What a player asked for stays until it is done
  ([docs/brain.md](docs/brain.md#goals)).
- **After a death the bot knows whether it has time to fetch its things.** It is told how long the walk takes, by the pace bots
  really make over rough ground: "It is 114 blocks away, about 1 min 10 s on foot, and lies there for 4 min 50 s more, so there is
  time." What speaks against going is said as a fact too, and no longer as an order to go or to let it be: "It is night, you
  died there to a mob (zombie), and you carry nothing to fight with." On the way each request to the model keeps the time left
  in view, and that its bed lies there too. The reminder that it has no bed waits until the trip is over, so that it no longer
  turns round for wool with its bed in sight. And of a pile of dirt and leaves it reads that nothing in it is hard to get again
  ([docs/nights-and-deaths.md](docs/nights-and-deaths.md#after-a-death)).
- **`!lookAround` says what the bot saw.** It answered only that it had looked, so a second call mostly followed. Now it says who is about
  and where, how the land lies on each side ("north woods, 24 higher; east water"), which chests, beds and workplaces stand there
  or that it is a village, and where a way leads into a cave. What the answer names, the model is not told again in passing
  ([docs/fair-play.md](docs/fair-play.md#what-changes-for-the-model)).
- **A bot may take down one block of its own build when it names it.** A wall it had put in the wrong place, or its own bed,
  stayed for good: "refused: I built it to keep". Now `!breakBlockAt` breaks it, one block at a time. What it built for a player is
  still that player's, protected areas stay closed, and no walk digs through the bot's own house
  ([docs/good-neighbor.md](docs/good-neighbor.md#the-bots-own-blocks)). A bed and a door now count as the bot's own by either half.

### Fixed

- **A bot whose last pickaxe breaks deep in the rock digs on by hand.** It stood in its stair instead, trying one way after another, for as
  long as the walk lasted: the stair behind it led out, so it never counted as shut in, which is when it used to dig by hand. Deep in the rock it
  now makes a stone pickaxe where the last one broke, if it carries what that takes, and otherwise goes on by hand where that is shorter than
  walking round, past ore it comes upon and for as long as it gets nearer or higher. Ore that its tools would waste is left whole by every walk,
  one of `!goToXZ` or to a player too. A walk that comes upon such a block, or upon a cobweb, goes round it: it ended there, and the trip went
  on level through the rock to right under its goal. And a walk that is stopped because the bot is hurt is over.
  No way goes through a block that takes longer to dig under water than a breath lasts: two bots by hand swam into a closed pocket of water to dig
  on from there, and drowned ([docs/stuck-recovery.md](docs/stuck-recovery.md#digging-rock-by-hand)).
- **Digging a stair by hand is no dead end.** A walk that gets no nearer for a minute leaves that spot for another way. Three blocks of stone
  by hand, one step up, take over twenty seconds, so a bot with no pickaxe left its own half-dug stair every other minute and began another
  beside it. The seconds such a block takes don't count toward the minute any more, nor toward the time a part of a long walk has ([docs/route-planning.md](docs/route-planning.md)).
- **A bot near the top of its stair doesn't go back down it to look for a way through the hill.** Where the first daylight fell in, through a
  hole or the water of a pond, all the land it hadn't seen counted as open ground again, the inside of the hill under it too. A bot digging by
  hand walked down the whole stair for that, found rock, and climbed back, over and over. What lies well under where it was last deep in the rock
  stays rock until it is out under the open sky. And a bot that dug up into a pond and shut the hole again is in the rock still, whatever
  daylight it saw through the water. It took the ground round the pond for open land, came up into the same pond a few blocks along, six times
  and more in one climb, and one climb in seven out of a deep cave on Bedrock ran out of time that way
  ([docs/route-planning.md](docs/route-planning.md)).
- **An animal that walks on is remembered once.** World memory counts animals by 16-block cubes. One that had crossed into the next was
  counted in both, unless the bot could see the ground it had left.
- **"Nearby Bot Players" are the bots that are near.** It named every bot in the game, also one 500 blocks away. Those are named on a line
  of their own now.
- **A follow that ends by itself is told as the follow.** After a meal on the way the model read "Task blocked: consume(bread): Lost sight
  of player Sam", and took up the meal again.
- **`!goToPlace` says it failed when it did not get there.** An unknown name, or a place it couldn't reach, counted as done.
  So did `!goToXZ` and `!goToXYZ` with a way of going there isn't.
- **On Bedrock the bot remembers a furnace that burns as a furnace,** with what it saw in it. Bedrock gives a burning one a name of its
  own, so it was forgotten when it lit or went out, and `!recall furnace` didn't know one last seen burning.
- **`!searchForBlock` looks round again before it says there is none,** as the other searches do. A merge had lost that, so under fair play
  it went by what was in front of the bot and what it remembered.
- **`!searchForBlock` says how far it looked.** Asked for more than 128 blocks it looked 128 and then said "Could not find any sand in
  400 blocks".
- **A part of a shared project can be finished with things that are used up.** Wool made into beds and beef that was eaten were counted no
  more, so a starter kit of both stayed open for a whole play. What the bots brought in and then used stays counted now. A bed
  put down for the night and taken along in the morning counts once. What a death took, what was thrown away and what went into a
  chest no bot may use are not counted
  ([docs/shared-projects.md](docs/shared-projects.md#what-is-counted-and-what-it-knows)).
- **A bot without a bed is told where it last saw sheep.** The note on its first needs said "You know of no sheep" with a flock in its
  memory, unless one stood within 48 blocks.
- **Digging stairs down takes each step at the first try.** The bot crept up to the edge of the step it had dug and stood there,
  as sneaking keeps a player from walking off one. It took that step for impossible, tried the other ways round, and dug
  about 110 blocks for ten levels. Now it lets go at the edge: about 30 blocks, in half a minute. Where a step opens into a cave,
  it goes slowly and stays on the step.
- **A bot that looks out of its shelter in the morning stays in it.** Through the first hole it saw a zombie, and its own reflexes
  sent it out to run or fight, hurt as it was. Now no fight and no run of its own starts while it looks, and it shuts the hole again;
  only being hit ends that. It waits half a minute into the day before it looks out, since at sunrise the night's mobs are all still there, and it
  hears a mob that stands on its lid ([docs/nights-and-deaths.md](docs/nights-and-deaths.md#shelter)).
- **A bed goes where there is room for it, head and foot.** A bed put down facing a wall failed with a word about the foot's
  cell, which was free. Now the bot turns the bed the way there is room for its head, says where both halves are, and when there
  is no room on any side it says what stands in the way. Grass, leaf litter, vines, shallow water and whatever else a block can
  take the place of are no hindrance.
- **A block that is to face some way is not turned down for ground out of view.** With the spot in view and the ground under it just
  below what it saw, the bot said that there was nothing to build off. It looks down first now.
- **Going to bed doesn't wait for nothing.** With a bed in its bag and no room for it beside the bot, `!goToBed` stood there until
  dark and then said it couldn't. It looks first now, finds a spot within eight blocks and walks there. When the game doesn't let
  it sleep, it says the game's own reason, such as monsters nearby, and it walks round a wall to a bed it can't see
  ([docs/nights-and-deaths.md](docs/nights-and-deaths.md#beds)).
- **A bed that says nothing is clicked again.** A Bedrock server lets the click on a bed go by now and then, and the bot took that for a
  night it could not sleep.
- **A hurt bot heals overnight.** It sat in its shelter with meat in its bag, too hungry for its health to come back and not hungry
  enough to eat by itself, and came out as hurt as it went in. Now it eats in there when that brings its health back, and before it
  goes to bed, and keeps the last piece ([docs/nights-and-deaths.md](docs/nights-and-deaths.md#shelter)).
- **A bot that hands something over gets near enough to throw it.** A walk is planned in whole blocks and could end half a block too far
  off. The bot then walked to where it stood already, twice, and said "Could not get into tossing range". It takes the last step now.
- **What a bot hands over is counted whole.** Part of a stack is thrown one by one, and the pieces run together on the ground. The bot
  counted one of them: "Ben received 1 of 3 bread; 2 still on the ground near you." with all three picked up.
- **A bot that picks up again what it threw for somebody is told so,** and no longer that it still lies on the ground.
- **What is handed to someone down in a hole gets to them.** Thrown from three blocks off it came down short of the hole and stayed out of
  their reach. The bot walks up to the rim and drops it in.
- **Beside another bot, a bot sees to its own night.** One without a bed stood out in the open all night next to one that had dug itself
  in, as it stays beside a player, who would tell it what to do.
- **A shelter the bot was stopped at doesn't keep it from its bed.** It took itself for shut in from then on, and didn't go to bed by
  itself any more.
- **On Bedrock the bot hears a mob that only stands there.** A Bedrock server leaves a mob's moos and groans to the player's own
  game, so the bot never heard the witch over its shelter or the cow behind the hill. It makes them up now as the game does
  ([docs/bedrock.md](docs/bedrock.md)).
- **A helmet the bot can't put on no longer ends its process.** The armor plugin puts on what the bot picks up and handles no error, so
  in plays a server that refused the move took the bot out of the game in front of a skeleton. The piece is now tried again a
  little later, and then left in the bag.
- **An archer behind leaves or a fence no longer freezes the bot.** The bot decided to take cover because it saw the archer aim,
  and then found itself covered already, by leaves that stop an arrow or a fence post counted as a whole block. So it started and
  stopped on the spot, up to three times a second, and nothing else got its turn; beside a fence it was shot all the while. Now one
  check with the blocks' real shapes answers both: an archer that can't hit the bot is left alone, and only what stops an arrow
  is cover. Cover that does nothing twice is not tried a third time
  ([docs/threat-reflexes.md](docs/threat-reflexes.md#what-the-mob-reflex-does)).
- **A bot floating with its head out of the water no longer swims up again and again.** The drowning reflex went off every 0.3
  seconds until the air had visibly come back. It now waits for the air.
- **The bot runs from a mob over hills and past trees without stopping to plan.** Its sprint away ended for good at the first
  step up, step down or tree within two blocks, or turned off along it and never straight on again; the rest went by the
  pathfinder, which stopped for a new plan each time the mob had moved two blocks. In plays the bot got away at 2.5 blocks a
  second, no faster than the zombie behind it. It now sprints up and down steps and round what is in the way, and leaves the
  pathfinder only what it gets stuck at. A mob still at its heels when its time is up is the fight's to have at once; the bot used to stand
  there for up to five seconds. With no way out at first it looks for one again every second, and a glance at
  something else on the way doesn't turn its run ([docs/threat-reflexes.md](docs/threat-reflexes.md#what-the-creeper-reflex-does)).
- **The bot turns to a shot again where its last look showed who fired it.** A glance at a sound that showed nothing is not made again
  for a while. It counted so even with the mob there to be seen, unless that mob made another sound in view, so a second
  ghast or skeleton shooting from the same side went unheeded until it hit
  ([docs/threat-reflexes.md](docs/threat-reflexes.md#the-glance)).
- **The bot sees a fight through.** A mob knocked back or round a corner for a single moment was out of view, which ended the fight:
  the bot called the zombie fought off and stood there as it walked back. In plays about a third of the fights were followed by
  another with the same kind of mob within six seconds. The bot now keeps after it where it last saw it for a second and a half,
  and says it lost sight of it unless it saw it fall ([docs/threat-reflexes.md](docs/threat-reflexes.md#the-fight)).
- **No meal in the middle of a fight.** A hurt bot started to eat with a zombie four blocks off, or out of the fight it was in, and
  stood there with bread in its hand while it was hit. It now waits until no mob it sees or hears is within 8 blocks, no
  archer has it in line, and no reflex is at work; a mob that never comes, as behind a wall, counts for eight seconds. The eating
  plugin goes by the same rule ([docs/threat-reflexes.md](docs/threat-reflexes.md#when-it-eats)). On Bedrock, food put down half
  eaten now frees the hand at once.
- **A meal put down half eaten is not told as eaten.** Where the hand was needed for something else in the middle of a meal, `!consume`
  said "Consumed bread." with the bread still in the bag. It now goes by the bag and by how hungry the bot is.
- **A hurt bot puts its food down when a mob comes up to it.** It ate up to four meals in a row without looking again, 1.6 seconds
  each with the food in its hand, and in plays bots were killed at the second or third. Now it looks before each meal and all
  through it, and has its weapon in hand again at once.
- **A kill is told, and its loot picked up, before the meal.** A hurt bot that killed a cow ate the moment it had the first beef,
  which stopped the attack: the model heard "Action cancelled" and the rest stayed on the ground. The attack now has three
  seconds to end first, unless the bot has under 6 health.
- **Every reflex talks at the modes' pace.** The drowning, lava and freezing reflexes and the field tending mode said each line in
  chat with no limit, and a server kicked a bot for spam over it: six times "Running out of air!" in two seconds.
- **A chest a bot puts down where only bots play is its own.** Told what to do from the MindServer page or by another bot, it didn't know
  whom the chest was for, and wrote down no owner. Then it was not allowed to use it on its own idea. With a person in the
  game, or one who asked, nothing changes ([docs/chest-sorting.md](docs/chest-sorting.md#whose-chests-it-sorts)).
- **A bot that is nearly dead no longer takes itself for dead.** With less than half a heart left it read "Health: 0 / 20", said
  it was dead and did nothing about it, one for more than two and a half hours. Health is now rounded up, as the game draws
  its hearts, and only a dead bot has 0. The MindServer page shows the same, and so does what a bot is told after a night in a
  shelter, after a death and on a long walk.
- **One bad summary no longer wipes what a bot knows.** When the model answered a request for the memory summary with something
  else, that became the memory: in a play, a bot forgot its base, its chest and its goal that way after ten hours. A summary
  far shorter than the long memory it would replace is now asked for again, and the last ten memories are kept in
  `bots/<name>/earlier_memories.json` ([docs/agent-system.md](docs/agent-system.md#brain-task-and-rp)).
- **Claude no longer wonders in a bot's memory what "_" means.** The request for a memory summary had no message of its own, so the
  API's placeholder went with it, and now and then the model answered that.
- **Claude is asked in words whether to answer another bot while busy.** That request too had the placeholder as its only message.
- **A new job is no longer swallowed by the one under way.** When the Brain gave a different job without saying "replace", the bot
  went on with the old one, and was only passed the new one's notes, without the job itself. In plays, bots kept on hunting when they
  were told to dig in for the night, or sat in a shelter when they were told to eat. A clearly different job now takes the old
  one's place, and the Brain is told which it replaced. One given while the bot eats, equips something or hands something over
  begins after that, and of two the later one, which the Brain is told too. The same job in other words still goes to the work under way, now whole
  ([docs/agent-system.md](docs/agent-system.md)).
- **A job whose parts the model ran together is taken apart.** Claude sometimes ends the objective with a tag and writes the
  briefing, the constraints and "replace the old job" after it, all in the one text. The job then ran with a garbled objective,
  or didn't replace the old one. And since the model saw its own call again, it wrote most of the next ones the same way: a
  few plays had long runs of them. Now every call is put right as it comes in, for all tools and providers
  ([docs/agent-system.md](docs/agent-system.md)).
- **An action that is cut short says why, and what it had done.** The model read only "Action cancelled". Now it reads "Stopped by
  self_preservation: Hurt. Eating to heal." and, under it, "Before that: Successfully killed cow." So does one that runs out of time.
  And what a stopped action still says is kept out of the next one's result.
- **`!consume` says why something isn't eaten, and what a meal gave.** An egg was thrown and called "Consumed egg.". Now it is said to
  be no food, and a bot that is full hears so before it tries. A meal ends with "Your hunger is at 14 of 20, up from 11", and raw meat
  with what it gives cooked.
- **A bucket with a fish in it is no meal.** The game's data lists those as food since 1.21.11. A hungry Java bot with nothing else to
  eat used one and let the fish out, it was told that it carries food, and its buckets of fish went in with the food in its chests.
- **A goal the bot has under no such name is answered with the goals it has.** "Unknown goal: Get a bed" left the Brain guessing. Now it
  reads that this is a step of the goal "settle in", or which goals are open.
- **A Brain that calls a tool it hasn't got is told how to have it done.** "Unknown Brain tool 'goToBed'" now goes on with what does it: a
  tool of its own, a short order, or a job.
- **A hunting job can attack.** The Brain sometimes listed the tools for a hunt and left `attack` out, and the job ended on "I have no tool
  that attacks animals". A job that may look for a mob now has it. And a job that asks for a tool by its skill's name, such as
  `attackNearest`, gets the tool that does it.
- **Raw chicken is food.** A bot with nothing else to eat was told that it carries no food. Now it reads "Your only food is 3 raw
  chicken, which can make you ill.", and decides for itself. Its own meals still leave raw chicken for when it starves.
- **The bot sees the land of a flat world from far off.** That ground lies a few blocks over the bottom of the world, where the look from
  the top down stopped short of it, so long walks and `!lookAround` knew of no land there ([docs/perception.md](docs/perception.md)).
- **A look round is held until the bot has taken in what it sees.** It faced each way for a quarter of a second, and on a slow
  computer its memory took longer, so a search or `!lookAround` could miss a chest or a log six blocks behind it. And
  exploring a cave it waits less before each leg ([docs/fair-play.md](docs/fair-play.md)).
- **After a death on Java the bot has in hand what it thinks it has.** The server gives a player who comes back the first hotbar slot, and
  the bot went on with the one from before, so the first block it placed could be wool where it meant its crafting table.
- **On Bedrock a bot that asks for a `white_bed` gets a bed.** Bedrock has one bed for every color, so crafting, placing or
  collecting one by Java's name was refused: "Invalid item type: white_bed". Blocks and items in a tool call now go by either
  game's name. And a bot that puts its things away on Bedrock keeps its bed on it, as it does on Java.
- **Each bot gets its own bed back in the morning.** Two that slept side by side took their beds down at the same moment, and one of them
  picked up both. The other had none for the next night, and no night was skipped. A bed the bot carries now goes four blocks from any
  other where there is room, and the bot picks up only its own ([docs/nights-and-deaths.md](docs/nights-and-deaths.md)).
- **A job that ends as the night falls is no decision to stay out.** The bot took it for one, and then didn't dig in by itself all night
  ([docs/nights-and-deaths.md](docs/nights-and-deaths.md)).
- **A bot looking for the way up to a player it follows goes to them once it is up there.** It asked for a route only at the end of each
  walk of its search. One of those can lead up the very stair it was looking for, and the bot went down again or stood at the top for over a
  minute ([docs/finding-players.md](docs/finding-players.md)).
- **A bot below a player on a ledge doesn't walk in circles after a stair that isn't there.** Ground it hasn't seen counts as ground it can
  walk on, so its route went up a stair in the open air out of its sight, and when it came there it was taken to be farther round. On a fast
  computer, which plans such a route in time, the bot went round and round fifty blocks off, until it lost the player. It now takes that for
  no way, and looks for one ([docs/finding-players.md](docs/finding-players.md)).
- **`!goToSurface` ends on the shore.** The top of the water counts as the surface, so a bot afloat in a lake that asked for the way
  out was told it was there already. It goes on to the nearest shore in view now, and says so when there is none or it can't
  get there.
- **On a path, a farm's soil or a slab `!goToSurface` knows that it is on the surface.** It took the block it stood on, lower than a
  full one, for a step still to climb. So it walked to where it was up to 64 times over and then said that it couldn't get there.
- **A swimming bot no longer pushes against a wall.** With no route out of the water it swims straight at the nearest dry ground,
  also where a wall stood before it: under the lid of a pool it pushed on there until its air ran out. And it gives up where it
  drifts in under the edge it means to climb.
- **A swimming bot no longer sinks while it digs.** A walk that had to dig its way out of the water let go of every key for it. In
  deep water the bot sank out of reach of the block, and the dig was never done, with its air running out. It treads water
  now, with its head out where it can. Under a roof it still digs from the bottom where that is near enough, which is faster. In
  shallow water it stands. And as a dig afloat takes five times as long, a swimmer near a way out swims there sooner than dig into the bank.
  The dig itself comes from this fork's library `mineflayer-pathfinder`, `v2.4.5-int.14`.
- **On Bedrock a dig from the water with the head out of it is done when the block is gone.** The bot reckoned it as slow as one
  under water, and went on for seven seconds after the server had broken a block of dirt. It comes from this fork's library
  `mineflayer`, `v4.39.0-int.19`.
- **On Bedrock the bot is where it takes itself to be.** The server moves a Bedrock player itself, from the keys the bot says it holds,
  and says nothing until the two are half a block apart. The bot reckoned some of its steps otherwise: two keys at once, the end
  of a slide, standing up from a sneak, a sprint from a standstill or along a wall. So at the rim of a cliff it could take itself
  to stand while it was over the edge, and it fell, or its jump over a gap came down short. It comes from this fork's libraries:
  `prismarine-physics`, `v1.11.1-int.7`, with `mineflayer` and `mineflayer-pathfinder` at the tags above.
- **The bot no longer digs away the block that holds it up at an edge.** With its feet over the edge of a block and a drop beside it,
  a route down through that block had it dig there, and it fell beside it. It gets to the middle of the block first. It comes from
  this fork's library `mineflayer-pathfinder`, `v2.4.5-int.14`.
- **The bot holds on at every deadly edge it walks along.** It sneaks where its next step would take it off one. Across the corner of a
  hole, or with its side against a block past the hole, it took that for ground under it and walked in. And on Bedrock it
  reckons with the move that ends a sprint, which goes the way the keys besides forward point. A jump it doesn't make there,
  as it would land nowhere, no longer has it slide off with every key up, and no such jump is made between two ticks either.
- **A sprint past a cactus no longer brushes it.** Round a corner into a way one block wide the bot drifted to the side while its head
  still came round, now and then far enough to touch the cactus there. It holds another key for a moment now, as it does past berry
  bushes and fire ([docs/fair-play.md](docs/fair-play.md)).
- **A jump stopped short over a deadly drop is steered back to the ledge.** Where a block got in its way and the bot hung in the air
  beside the ledge it came from, it let go of every key and fell, though a few more ticks of pushing would have put it back on. Now it
  pushes for anything it can still come down on.
- **A long walk keeps out of the caves under a hill it has to climb.** A search for the way that ran out of time sent the bot to the
  spot nearest the goal it had found so far. That could be the back of a cave twenty blocks under the slope the bot stood on, with no way
  on and a wall to climb behind it. A hollow beside the way now counts for more than the few blocks it is nearer
  ([docs/corridors.md](docs/corridors.md#down-in-a-hollow)).
- **A bot down in a hollow doesn't go farther down to look for a way up.** With none in sight it walks to other spots and looks up from
  there, and the nearest was often down the next drop: bots went from a cave's mouth to fifty blocks under it that way, and stayed.
- **A climb out of a hollow goes on until the bot is in the open.** As high as it had come down from, but still inside the hill, it
  counted as out, and then walked back to the daylight by the way it knew: down through the whole cave. And in a large cave, where a look
  for a way up on foot takes all the time it is given, the bot still digs its way out after that.
- **A bot that had trouble on its way up goes home down the same stair.** Where it had got no nearer its goal for a minute, its routes
  keep off for three minutes. That held for the way it had walked there itself too, so right after a hard climb out of a cave it took its own
  stair for blocked and dug a new shaft beside it, 300 blocks. Following a way it knows now pays nothing for such a place
  ([docs/route-planning.md](docs/route-planning.md)).
- **Water the bot has shut out is gone from its stair.** It let a pond in at the top of a stair, plugged the hole and walked off before the
  water had run off, and on its way home it still took those steps to be under water and looked for another way down.
- **A hole into a pond right over the bot's head is shut.** The bot put its block against the top of the block under the hole, which was
  over its eyes and out of its sight, and fair play refused that each time until it gave up. The pond then ran down the whole stair: bots
  spent the rest of their trip in the water there. It now clicks a side it can see, and another when one doesn't take the block
  ([docs/route-planning.md](docs/route-planning.md)).
- **A bot below a ledge it has to jump on from climbs it first.** A search that took more than an instant handed over its route with
  the step up left out, as the bot was a little nearer to the one after it. It then kept jumping at the far side of a gap from a block
  too low, for up to a minute. It comes from this fork's library `mineflayer-pathfinder`, `v2.4.5-int.14`.
- **A few blocks in the way home are dug in good time.** What the bot had put down against the water at the top of its stair, or sand that fell
  in, closed the way down. Digging there is dear, and the search for a way past looked over all the open land round about first and ran
  out of time, though it takes no long way round. It now looks no farther than it would go
  ([docs/world-memory.md](docs/world-memory.md)).
- **A block asked for facing a way gets placed when the bot slides out of its spot.** A barrel that is to face up on Bedrock Edition is
  placed from on top of the block beside it, and now and then the bot slid off there as it stopped and gave up. It now walks back, three
  times at most.
- **A computer that drops off in the middle of a fleet round fails nothing.** Shut down, asleep or off the network, it left every run it
  had counted as failed. They go back in the queue for the others now, as does a run that somebody ends there, and the unit tests begin
  anew on another one. A run that is lost three times does count as failed.

## [3.19.0] - 2026-12-31

Built on Mindcraft-CE's commit `257f13a9`, which has this fork's MindServer page, live settings and browser view in it.

### Added

- **A search for a mob thinks of the ones the bot has seen.** `!searchForEntity` looks first. When there is none about, it says
  where the bot last saw some, up to twice as far off as it was asked to look: "you remember seeing sheep: 4 at 80, 64, 3 (80
  blocks east), 10 minutes ago". The bot doesn't walk there by itself, since the flock may have moved: the model decides
  ([docs/world-memory.md](docs/world-memory.md)).
- **Each bot of a long play can be given a goal of its own** (`--goals=` of `tests/live/long_play.js`), and `--minutes=none` lets
  a play go on until it is stopped.

### Changed

- **The page's Save dialog shows the world as it is saved,** with the server's address and what the edition fills in.
- **Saving a setting leaves alone what it has nothing to do with.** A change that isn't about the models no longer asks the models'
  prices again, and a profile that was refused is not written to `last_profile.json`.

### Fixed

- **The bot gets down from a tree.** After felling a trunk from up in it, it could be left on the last log, four blocks over the
  grass, and stay there: no walk drops more than three blocks, and it took the log for part of someone's build. One bot
  stood on such a log for an hour. Now a bot with no other way out, by digging either, hops down: first
  where that costs a heart and a half at most, then as far as its health stands
  ([docs/stuck-recovery.md](docs/stuck-recovery.md#a-longer-drop)). And what is left of a tree it was felling still counts as
  that tree.
- **On Bedrock, a bed the bot can't click no longer ends its process.** It was a bed behind a wall or out of reach: the bot
  dropped out of the world three seconds later and had to join again. It comes from this fork's library `mineflayer`,
  `v4.39.0-int.18`.
- **A mob half a block out of reach is given up too, with fair play off.** The bot took any mob within five blocks for one it could
  hit, where its fight hits within three and a half, and stood in front of the ones between until its time ran out.
- **Keys and logins stay out of the page's logs.** What a bot printed could hold an API key or a sign-in code, and everyone with
  the page open saw it.
- **A bot goes on with its conversation when its model becomes another provider's.** What one provider's model thought is sent
  back to that provider alone. The others refused the whole conversation over it.
- **The activity log and the recorded traces say how a tool call of the Brain really went.** They guessed from the words of its
  result.
- **A page that lost its connection asks again for the logs that are open,** where they stood still until it was loaded anew.

## [3.18.0] - 2026-12-31

Bots that save your buildings. Point one at your house and it writes it down, builds the same again somewhere else, or mends it
after a creeper. Bots also remember why a job failed, and get in at a raised door and down a ladder. Built on Mindcraft-CE's
commit `7b436da9`, as 3.17.0 is.

### Added

- **The bot saves a building that stands in the world.** Look at your house and say "save this as lake house". The bot walks round
  it and through it, looks at all of it, and writes it down as a schematic. Then ask for the same house somewhere else, or for
  this one to be mended after a creeper: it puts back what is gone and leaves alone what you changed. It takes nothing apart
  and says what it couldn't see. The file is an ordinary `.schem`
  ([docs/building-plans.md](docs/building-plans.md#saving-a-building)).

### Fixed

- **A walk goes up a step and through a shut door.** A house with its floor a block above the grass was closed to the bot: it opened
  a door only on level ground, so it walked round the house and gave up. Now it opens the door from below and jumps in.
- **The bot gets down a ladder from the floor above.** A ladder's top holds a player, and the gap between it and the floor is hardly
  wider than the bot. It stopped on the ladder's top or stepped over the gap, and after a few tries took itself to be shut in
  upstairs, also in your house. Now it steers for the gap and slides down. It comes from this fork's library
  `mineflayer-pathfinder`, `v2.4.5-int.13`.
- **The bot remembers why a job failed.** When what stopped a job was too technical to say in the chat, its diary kept only
  "I'm having trouble finishing this", so later in the day it no longer knew that there was no iron within 60 blocks, or which
  way it had already looked. The diary, the live log and the recorded traces now keep the reason itself.
- **The bot can look for a mob close by.** `!searchForEntity` turned down any range under 32 blocks, so a bot that asked for
  the sheep within 16 got an error in place of the sheep. In four-hour plays that was three searches in ten.
- **A number that is refused comes with the range it may have.** The bot was told only that it was "outside its allowed range"
  and had to guess again. `!explore` also says up front that a walk is 16 to 512 blocks.
- **A ghast's fireball from behind is sent back too.** The bot turned to it only when it was near, and swung while still turning,
  so the ball went off to the side: with the view all around on Bedrock, about one in four. Now the bot starts to turn sooner,
  the further it has to.

## [3.17.0] - 2026-12-30

Level with Mindcraft-CE again. Most of what this fork has offered there since 3.4.0 is merged, with two of its modules: smelting
and the reflexes on the physics tick. Both projects use the one version of each now, and where they differed the better of the
two is kept. Built on Mindcraft-CE's commit `7b436da9`.

### Changed

- **On text commands, a model is warned before its answer is ended.** After two commands in a row that can't be read it is told
  how to write one, and the third ends the answer. Before, the answer ended with no warning
  ([docs/commands.md](docs/commands.md)).
- **When an answer to another bot gets nowhere, the bot says so in open chat,** where people see it. It said nothing before,
  since another bot would have answered.
- **After a walk that failed, the bot still does what is the same anywhere.** Told to go to a chest, put on armor and fetch
  bread, it left out all of it when it couldn't get there. Now it puts the armor on and fetches the bread, and leaves out only
  what was to be done at the chest ([docs/agent-system.md](docs/agent-system.md)).
- **Code that names a furnace gets that furnace.** `skills.smeltItem` and `skills.clearNearestFurnace` in model-written code
  went to a furnace of the smelting module's choice, whichever one they were given ([docs/smelting.md](docs/smelting.md)).
- **The MindServer pages carry Mindcraft CE's name and logo.**

### Fixed

- **What the Brain told a job is not lost when the job fails.** A note the job hadn't read came back to the Brain when the job
  ended, but not when it broke off with an error or at a usage limit.
- **A bot stopped as it was about to use an item doesn't take its hand for busy.** The use never went out, but the bot had noted
  it, and could wait for it to end before it raised its shield or ate.
- **OpenAI models that don't reason answer requests that offer no tools.** With native tools on, `gpt-4o-mini` and others like it
  refused them.

## [3.16.0] - 2026-12-30

Bots that build. Give one a house in a few lines or a file you saved, and it builds it block by block, on a slope too. It also
knows where you look when you talk to it, and can look up what was said before. Built on Mindcraft-CE's commit `3870f98f`, as
3.15.1 is.

### Added

- **The bot knows where you look when you speak to it.** "Dig here" and "it's over there" meant nothing to it: all it knew of a
  player in view was the name. Now it is told where you stand, which way you look, and the block, mob or player you look at.
  It names a block only when it has seen it itself. `player_looks: false` turns this off
  ([docs/finding-players.md](docs/finding-players.md#where-they-look)).
- **The MindServer page shows how much of the input came from the cache.** Beside each role's requests and cost it now says
  "87% of its input from the cache", so you can see at a glance whether prompt caching works
  ([docs/prompt-caching.md](docs/prompt-caching.md#checking-that-it-works)).
- **Tokens are counted on `claude-code`.** The Claude Code CLI reports what each request read, wrote and took from its
  cache, and the bot threw that away: the page showed no tokens, and a `tokens_per_hour` limit stopped the bot because it
  couldn't be measured. Both work now. The requests still show no price, since your Claude plan pays for them.
- **The bot builds from a plan.** The model writes a house, a wall or a bridge down once, as a few boxes of blocks, and is told
  what it takes and what is missing. The bot then builds it a layer at a time, and goes on from what stands there after a
  fight, a restart or a trip for more planks. It needs no level ground: on a slope it digs out what is in the way and fills up
  what is open below. `build_plans: false` turns this off ([docs/building-plans.md](docs/building-plans.md)).
- **The bot builds your own schematics.** Save a building with a structure block, WorldEdit or Litematica, put the file in the
  `schematics` folder, and ask for it: "build the medium house over there, with the door to the east, in spruce". The bot says
  what it takes and builds it like any plan, by hand and from its own bag. A house to try it with is there already
  ([docs/building-plans.md](docs/building-plans.md#building-from-a-schematic)).
- **The bot can look up what was said before.** Its conversation is summed up as it grows, and what the summary left out was
  gone, though every word is on disk. Now it can search its own saved conversations: ask what you wanted built last week and it
  finds your words, and what it answered. It makes no model call. `past_talk: false` turns this off
  ([docs/past-talk.md](docs/past-talk.md)).
- **By hand, the bot turns every block the way it is asked to.** It could turn stairs and nothing else, so doors, chests, slabs
  and logs came out as they happened to. Now it stands, looks and clicks where a player would to have a door face
  north, a slab sit at the top or a log lie along the wall, checks how the block came out, and says so when a block can't be
  had that way. On Bedrock Edition it reads a door's, a piston's or a trapdoor's facing right too, and takes Java's names for
  blocks ([docs/block-state-tools.md](docs/block-state-tools.md)).

### Fixed

- **A shield stops a pillager's bolts on Java Edition.** The bot held its shield up while the pillager loaded its crossbow and
  had it down for every bolt, so with a shield it did worse than without: told to fight two pillagers with a stone sword, it
  won one round of twelve. Now it goes at them while they load and is behind its shield when the bolt comes, and it won
  every round ([docs/threat-reflexes.md](docs/threat-reflexes.md#the-shield)).
- **`!fillBlocks` keeps the way a block faces when it builds by hand.** Asked for `oak_stairs[facing=north]` outside cheat
  mode, it placed stairs turned any way, counted stairs turned any way as already there, and said it was done.
- **On Java Edition 26.3 and 26.4 the bot sees which way others look.** The game changed the order of what it sends when a player
  or a mob turns without moving, and the bot read one number for another: a player looking at a tree seemed to look at the
  sky. Asked to look where you look, it looked the wrong way until you took a step. It comes from this fork's library
  `minecraft-data`, `v3.120.0-int.6`, and is offered to PrismarineJS.
- **What the server took back is not somebody's.** When the server undid a dig, the block that came back looked to the bot like one
  another player had put there, and so did the ground round it: the bot then refused to dig there at all. It knows its own
  dig now.
- **A way blocked by the bot's own wall is told of as its own.** It said "It is someone's, ask whoever built it", and the
  model went and asked a player to open what the bot had built itself.
- **On Java Edition, a block comes out as the bot's look has it.** A look up or down takes a few ticks to send, and the bot went on
  after the first, so the server still had it looking ahead: a barrel or a piston placed looking down at the ground faced
  sideways. It waits now until the server knows. It comes from this fork's library `mineflayer`, `v4.39.0-int.17`,
  which also closes a crafting table only once: the second time made the bot forget a window it had opened since.
- **A job can always empty a full bag.** The Brain names the tools a job gets, and one sent to gather or build without
  `!putInChest` had nowhere to put things when its bag was full. Every job has it now.
- **Code the bot writes sees all that it prints.** `console.log('logs left:', count)` told the model "logs left:" and no
  more, and an object came out as `[object Object]`, so code that checked its own work learned nothing from it. Every value
  is there now, and an object with what is in it.
- **The bot no longer makes up which way a block faces.** Of a block it had seen before it remembers the kind and not how it was turned,
  and `!blockAt` and `!scanBlocks` told the model "facing north" all the same. A ladder it had put up right looked wrong to it,
  and it set out to mend it. Now they say that it isn't known, and to go and look.
- **The bot gets onto a ladder from the side, and off its top across a gap.** A ladder on an east or west wall it could only climb
  from straight in front: from beside it, it ran into the ladder's edge and stood there. At the top, where the way went on over a
  gap, it let go and slid back down, again and again. Now it walks round the edge, and jumps from the ladder's top. Both come
  from this fork's library `mineflayer-pathfinder`, `v2.4.5-int.12`.
- **The bot no longer freezes on the edge of a bed.** It counted as arrived with its middle still over the next block, found that it
  wasn't where it was going, and planned the same step again without taking it, for up to a minute and a half. It comes from
  the same version of `mineflayer-pathfinder`.
- **The bot gets back from the edge of an eave.** Leaning out over a slab or the low side of stairs, high up, it found no way anywhere,
  not even back onto the roof behind it. It comes from the same version of `mineflayer-pathfinder`.
- **`!fillBlocks` clears a space by hand to the end.** Told to dig out a room, the bot walked up to every single block, and one
  it couldn't or may not dig ended the whole job. Now it digs all it can reach from where it stands, goes round what has to
  stay, and says what that was.
## [3.15.1] - 2026-12-30

A bot that says what it will do gets on with it. Built on Mindcraft-CE's commit `3870f98f`, as 3.15.0 is.

### Fixed

- **A bot that says what it will do gets on with it.** One that told the others its plan and looked something up in the same answer
  ("I'm off to find sheep", and what it remembers of sheep) had its turn ended by its own words. With no job and no goal yet,
  it stood still until somebody spoke to it, minutes later. It now goes on from what it found
  ([docs/agent-system.md](docs/agent-system.md)).

## [3.15.0] - 2026-12-30

Better nights, and a crew that plans together. A bot sees to a bed before anything big, doesn't lie in one out in the open while
others are up, and bots after the same big thing split it between them without being asked. Built on Mindcraft-CE's commit
`3870f98f`, as 3.14.1 is.

### Added

- **A bot sees to a bed before anything big.** One without a bed is told so whenever it chooses what comes next, with how much
  wool is missing and where it last saw sheep, until it has one, and more urgently as the evening comes. Before, it read once a
  day that it had none ([docs/nights-and-deaths.md](docs/nights-and-deaths.md#at-nightfall)).
- **Bots after the same big thing put it on the shared list by themselves.** When nothing is on it and several have goals of their
  own, one is asked whether those are one thing for all of them, and the others hear when it is there. Before, only a request
  that several of them heard got there ([docs/shared-projects.md](docs/shared-projects.md)).
- **`break_out`, a good-neighbor rule of its own:** a bot shut in on every side with no other way out may break its way
  through anyone's blocks, a player's too, as few as it takes. On by default. `false` keeps it to its own and other bots'
  ([docs/good-neighbor.md](docs/good-neighbor.md#settings)).

### Fixed

- **A bot no longer lies in a bed in the open all night while others are up.** The night is skipped only when everybody sleeps, so
  it lay there until a mob came. After 45 seconds it now gets up and shuts itself in, unless its bed is in a closed room
  ([docs/nights-and-deaths.md](docs/nights-and-deaths.md#beds)).

## [3.14.1] - 2026-12-29

A bot that leaves others' blocks alone could be shut in by them for good. Now it gets itself out. Built on Mindcraft-CE's
commit `3870f98f`, as 3.14.0 is.

### Fixed

- **A bot shut in by a teammate's blocks gets itself out.** One whose hole another bot had capped, or whose hut another had
  closed, stayed there for hours, since it leaves what others placed alone. Held in on every side with nothing else left to
  try, it now opens as little as lets it out and says what it broke. What was built for a player still stays
  ([docs/stuck-recovery.md](docs/stuck-recovery.md#held-in-by-others-blocks)).

## [3.14.0] - 2026-12-29

Bots that share the work. Ask several bots for something big and they split it between them over one shared list, instead of
each doing all of it, and you can take a part yourself. What a bot likes doing now shows in what it picks, and a companion
with a long goal takes a break for it now and then. Built on Mindcraft-CE's commit `3870f98f`, as 3.13.0 is.

### Added

- **Several bots split a job instead of each doing all of it.** What a player asks of them goes on one shared list, in
  parts, and each part has one bot on it. Every bot in the world sees the list, so they needn't talk about who does what.
  Amounts are counted for them, over their bags and chests, and the part of a bot that dies, leaves or gets nowhere goes
  to another. You can take a part too: say "I'll get the wood", and later "I'm done". The MindServer page shows the
  list and changes it. A bot on its own notices nothing. `shared_projects: false` turns it off
  ([docs/shared-projects.md](docs/shared-projects.md)).
- **A bot can have things it likes doing.** `likes` in its profile (`["mining", "scouting"]`) decides which part of a shared
  project it takes when it can choose, and what it thinks of in its free time
  ([docs/companions.md](docs/companions.md#what-it-likes)).
- **A companion with a long goal takes a break now and then.** After 40 minutes of work, by day, well fed and with nobody
  waiting for it, it gets one turn at something it likes and then goes back. `own_time_minutes` sets how often, and `0`
  turns it off ([docs/companions.md](docs/companions.md#time-of-its-own)).

## [3.13.0] - 2026-12-29

Safer to run, and surer in the small things. Other websites open in your browser can no longer reach the bots. A bot waits an hour
for a server that is away, listens to people while it works, puts away all it is asked to, and says what it is really short of.
A companion stands up for you, a sword spares whoever stands beside the mob, and OpenAI's newest models play with native tools.
Many of these ideas come from other Mindcraft forks, each named in [ATTRIBUTION.md](ATTRIBUTION.md). Built on Mindcraft-CE's
commit `3870f98f`, as 3.12.0 is.

### Security

- **A web page open in your browser can no longer control the bots.** Any site could connect to the MindServer on your
  computer behind your back, and without a control token give your bots orders, read and change their settings, or shut
  everything down. It answers only its own page now. Open it as `localhost`, by the computer's address, or through a
  proxy that passes the `Host` header on
  ([docs/running.md](docs/running.md#addresses-it-answers-to)).
- **The browser view is no longer open to your whole network.** Anyone who could reach your computer could watch what the bot
  sees on port 3000. The view now opens where the MindServer does, by default on your computer alone, and wants the control
  token when you have set one. To watch from another computer, set `MINDCRAFT_BIND_HOST` and a token
  ([docs/browser-view.md](docs/browser-view.md#turning-it-on)).
- **No other site can show the MindServer page in a frame,** where a click meant for that site could land on one of its buttons.

### Added

- **A hungry bot walks.** The game lets no player sprint at 6 food or less (three drumsticks), but it leaves that to the
  player's own game, and the bot ran on. Under fair play it now walks until it has eaten, on both editions, and plans no
  jump it would need a sprint for. It still gets clear of a creeper, and raises its shield sooner at one it won't outwalk.
  `sprint_when_hungry: true` in `fair_play_custom` turns this off
  ([docs/fair-play.md](docs/fair-play.md#what-the-bot-can-do)).
- **A companion or a helper stands up for you.** It fought only what came for itself, and watched a zombie kill the player
  beside it. Now it takes on a mob it sees go for a player, up to 14 blocks off, when its gear and its health are up to it.
  `defend_friends: false` turns this off ([docs/companions.md](docs/companions.md#standing-up-for-people)).

### Changed

- **`!goToBed` goes to the bot's own bed first.** It lay down in the nearest one, which could be yours with its own three
  steps further. Now it takes the bed it comes back at after a death, then one it set up itself, then the nearest other. Beds
  near a villager or a village bell come last. When it can't get to a bed, or somebody is in it by then, it tries the
  next ([docs/nights-and-deaths.md](docs/nights-and-deaths.md#which-bed)).

### Fixed

- **`!putInChest` puts away as many as it is asked for.** It put in one stack and said it was done. Now it moves them all,
  and when the chest fills up it says how many went in and how many the bot still has. `!takeFromChest` likewise says when
  the bot's own bag is full. When the bot can't get to the chest, both and `!viewChest` say so rather than try to open it
  from where they stand.
- **A bot that can't craft something hears what it is short of.** The message listed what the oak recipe takes, whatever
  wood was in the bag, and bots went looking for oaks. It goes by the recipe the bot is closest to now, and says what is
  missing for it: "You are missing: 2 birch_planks."
- **A crafting plan goes by what is in the bag.** `!getCraftingPlan` planned a chest from oak with eight birch planks in the
  bag, a torch from coal with charcoal in it, and a furnace from cobblestone with deepslate in it. On Bedrock, where a chest
  takes any planks, a bot with nothing yet was sent for poplar: it hears oak now, as on Java.
- **On Bedrock the bot remembers where villagers live.** It noted farm animals and pets there, but no villager, which that
  edition gives another name.
- **A note meant for one job no longer reaches the next.** One that the Brain sent as a job was ending stayed in the queue, and
  the next job took it for its own. Now it goes back to the Brain with the job's result, and with no job under way the Brain is
  told that nobody read it.
- **A command a model only speaks of no longer beats the one it gives.** On text commands, "I will use !collectBlocks to get logs.
  !collectBlocks("oak_log", 5)" was read as a call without arguments, and the real one was cut off
  ([docs/commands.md](docs/commands.md#calling-a-command)).
- **A model on text commands that keeps getting a command wrong comes to an end.** With no limit on commands, the default, it
  went on asking its model for as long as it failed. Now three commands in a row that can't be read, or one that fails
  three times in the same words, end the answer, and the bot says that it is stuck.
- **A bot that did not get where it was going no longer does there what it was going for.** A model may give the walk and what
  follows in one reply, and after a walk that failed the rest was done wherever the bot stood. Now it is told that it isn't there
  ([docs/agent-system.md](docs/agent-system.md#native-tools-and-prompts)).
- **A bot without a Brain hears what it is told while it works.** On native tools, anything but a plain "stop" waited until the
  job was over, and a bot that followed someone heard nothing more at all. Now it reads it at its next step, and answers and goes
  on, or does what it is asked instead ([docs/agent-system.md](docs/agent-system.md#native-tools-and-prompts)).
- **A bot told to forget the stone doesn't mine the rest of it first.** Without a Brain it heard a change of plan only after all sixty
  blocks. Now `!collectBlocks`, and `!attack` with a number, end after the block or the kill under way when a person speaks, and
  the bot answers and goes on with what is left, or does something else. Other bots don't stop it
  ([docs/agent-system.md](docs/agent-system.md#native-tools-and-prompts)).
- **A bot comes back when its server does.** It gave up after five tries, some 25 seconds, so a server that took longer to
  restart left it off until someone noticed. It now goes on trying for an hour, less and less often down to every 5
  minutes, and says so once. After that it gives up, and you start it again. A server started after Mindcraft is found the
  same way, and the bot then still gets its first message. A bot that crashes, is banned or has the wrong version is given
  up on as before ([docs/running.md](docs/running.md#when-the-server-is-away)).
- **A bot that is slow to fail is given up on too.** One that ended a minute or more after its start counted as one that had run
  well, so with a long `spawn_timeout` a bot that never got into the game was started again without end.
- **A restart works on a bot that isn't running.** The MindServer said the restart was done, and nothing happened. The bot
  is started now, and the answer says so if it couldn't be.
- **A bot finds a server that comes back changed.** With `port` at -1, a world opened to LAN again has another port, and
  with `minecraft_version` at `"auto"` a server may come back updated. The bot went on asking for the old one. It now looks
  again before each try while the server is away, and with no LAN world open yet it waits for one instead of crashing.
- **The page says when a bot waits for its server**, and its buttons end the wait or try at once
  ([docs/mindserver-page.md](docs/mindserver-page.md#a-bot-whose-server-is-away)).
- **Bridges and pillars out of what the Nether and the deep give.** A bot with a bag full of netherrack and no dirt or
  cobblestone found no way over a gap. It now builds with netherrack, cobbled deepslate, blackstone, basalt and tuff too,
  after the dirt and cobblestone, and still never with planks, glass or what it is collecting.
- **A tunnel dug west or north goes as fast as one dug east or south.** Collecting stone that way, the bot took a step back
  before each block at head height: standing right beside it, it judged the block to be out of its view.
- **A door someone opens for the bot is no longer shut in its face.** The bot clicks a door on its way because it was shut
  when it planned the walk, and that click shut one opened since. It leaves such a door as it is now, walks through, and
  leaves it open behind it, as it does any door it didn't open.
- **`params` of a model on vLLM or Hyperbolic are sent.** They were ignored there, so a model you serve yourself could not
  be told to think less. `"params": { "reasoning_effort": "low" }` does it ([docs/models.md](docs/models.md#vllm)).
- **GPT-6 answers text requests.** On Azure or a `url` of your own it was sent a stop sequence, which it refuses, so
  the bot only said that its brain was disconnected. On OpenRouter it is no longer sent one either, nor is GPT-5.
- **OpenAI's newest models play with native tools, and think as they do.** GPT-5.4 and later refused every request that had
  both tools and reasoning, the `gpt` profile's among them, and GPT-6 Astra took no tools at all. The bot now asks at
  OpenAI's responses endpoint, which takes both, and hands a model's thinking back to it with each tool's result. How much to
  reason can be written either way. On Azure or a `url` of your own, which may not have that endpoint, such a model is asked
  without reasoning, and the log says so once ([docs/models.md](docs/models.md#openai)).
- **A bot on `claude-code` can't say your account's e-mail address in chat.** Claude Code tells the model the address, and
  only a note asked it to keep that to itself. An address that nobody in the conversation gave is now taken out of its answers.
- **A sword no longer hurts whoever stands beside the mob.** On Java a full blow from the ground also hurts everyone next to
  its target. With a pet, a villager, a golem or a player there, the bot now strikes from
  a small hop, which hurts the mob alone ([docs/good-neighbor.md](docs/good-neighbor.md#beside-what-it-fights)).
- **A cow or a villager outside is nothing to hide from.** By day `!shelter` took anything the bot had just heard close by for a
  hostile mob, a door and footsteps too: it dug itself in with nothing about, and stayed in for as long as it heard them.
- **A ghast's fireball is swung at once it is in reach.** The bot swung from 8.5 blocks off, on every tick, long before a player could hit it.
- **Under fair play the bot bats fireballs back.** The rule of reach went by where the server had last put the ball, up to half
  a second behind, and dropped most swings without a word.
- **The bot hears a ghast, a blaze, a wither and a dragon shoot on Java,** and hears a ghast from as far off as a player does, so
  it turns to one that takes aim behind it. It missed every ball that came from where it wasn't looking. It also no longer
  runs from the blast of a ghast's ball as from a creeper's, with its back to the next one.

## [3.12.0] - 2026-12-28

Bots that find you, keep what they mine, and stay alive where they used to die. A bot finds and follows a player who is out of
view, puts its valuables in a chest near home or at a camp, shuts out lava it digs into, and holds back from a deadly edge.
Most of this comes from watching bots play for hours, alone and with people. Built on Mindcraft-CE's commit `3870f98f`, as
3.11.0 is.

### Added

- **A bot finds a player who is out of view, as a person does.** It goes by the locator bar and by name tags that show
  through walls. It is told which way they are, roughly how far, and whether above or below, never where. Asked to come,
  follow or hand something over, it walks that way until it sees them, and says so when they drop off the bar. With them right
  above or below and no way there, it walks about to look for one, also while it follows them. `find_players: false`
  turns it off ([docs/finding-players.md](docs/finding-players.md)).
- **A bot puts its valuables away.** Diamonds go into a chest as soon as they are mined, six iron or gold and ten lapis or
  redstone between two jobs. Near home it uses the chest there. Far from it, it puts down one camp chest and comes back
  to it. It leaves home for a trip with only what it needs. With a player it says what it carries and asks, and `!stash`
  does it. `stash_valuables: false` turns it off, and `stash_limits` has the amounts and distances
  ([docs/storing-valuables.md](docs/storing-valuables.md)).

### Changed

- **What a bot keeps on it when it puts things away** is 32 torches instead of 64, 32 blocks to build with (dirt first,
  then cobblestone), and one chest for on the way. Spare armor goes into the chest too, unless it is better than what
  the bot wears ([docs/chest-sorting.md](docs/chest-sorting.md#putting-away-and-fetching)).
- **The bot doesn't walk into a drop that would kill it.** On a ledge beside a ravine a corner cut by a hand's breadth, or a
  pig chased past the rim, was a fall of 25 blocks. It holds sneak at such an edge now, walking or fighting, as a player does,
  and doesn't make a jump that would land nowhere. Among narrow ledges a fall can still happen now and then
  ([docs/fair-play.md](docs/fair-play.md)). And hurt, it takes no way down that costs its last health, however short the drop.
- **The bot comes out of a shelter only when it knows of nothing hostile close by.** It opened up as soon as it was
  morning, with zombies still in the shade beside it. Now it goes by what it hears and has seen, and looks out through one
  block first. By day `!shelter` also takes a bot in with health 10 or less, until it is better. Refused, it says how long
  it is until the evening, where "about 2 minutes" could mean three
  ([docs/nights-and-deaths.md](docs/nights-and-deaths.md#shelter)).
- **The iron pickaxe is kept for what needs it.** Every dig took the fastest tool in the bag, so plain stone wore out the
  iron pickaxe that the gold and diamonds below wanted. A stone one digs stone now, in a mine as on a walk
  ([docs/tool-care.md](docs/tool-care.md)).
- **Before a usage limit is reached the bot gets somewhere safe.** It stood in the open without a model, and died there again
  and again. Now, some minutes before, jobs end and it goes home if that is near, and to bed or into a shelter, by day too. It
  says so once, and what is left of the limit goes to answering people
  ([docs/agent-system.md](docs/agent-system.md#optional-decisions-and-usage)).
- **Bots stop talking when there is nothing to say.** Two of them, shut in for the night, told each other so until morning. A
  line that asks for nothing is answered twice in a row and then only noted, and none is sent that says the same as one
  before. People are answered as before ([docs/agent-system.md](docs/agent-system.md#bots-talking-to-each-other)).
- **A job that gets nowhere asks for another way to do it,** where it asked for a smaller next step. The Brain is told
  what last failed, however the job ended.

### Fixed

- **On Bedrock the bot gets off the top of a ladder.** Looking away from the ladder, it took the step out for too high and
  hung there, about one time in five.
- **A gift reaches a player the bot had its back to.** It turned to them, took the player it then saw for somebody else, and
  said that they had moved out of tossing range: nearly every gift between two bots ended so.
- **What the bot throws away stays there.** It picked the same cobblestone up again a moment after making room, and took
  back gifts that nobody had come for yet.
- **The words a job fails with stay out of the chat.** "I couldn't finish that step" and the like went to other bots, which
  answered, and to players who had asked for nothing. The Brain gets them, and says what a player should hear. Without a
  Brain a person who asked is still told ([docs/agent-system.md](docs/agent-system.md#when-a-job-gets-nowhere)).
- **A job that speaks to another bot no longer waits for the answer.** The answer goes to the Brain, so the job stood by for
  half a minute and then reported that nobody had replied
  ([docs/agent-system.md](docs/agent-system.md#bots-talking-to-each-other)).
- **A line that opens with somebody else's name is not for the bot,** also when that name has letters after its numbers:
  "robin, hi" is for `robin22xy`.
- **What a bot is told came of it is what came of it.** Food its reflexes had just eaten counted as not eaten, a drop that
  went straight into the bag as not picked up, and every `searchSkills` as failed.
- **A bot that digs into lava shuts the hole and digs round.** It dug on into a pocket behind the rock, and was dead two
  seconds later. Now it puts a block back before the lava reaches it, for every way it digs, and looks up into what it
  opens overhead down where lava is common ([docs/threat-reflexes.md](docs/threat-reflexes.md#lava-and-water)).
- **A bot shuts a hole a lake runs in by from its own side.** With its head already up in the hole it waited to be clear of it,
  floated up through it, put the block in below its feet, and drowned out in the lake. It sinks back under the hole first now,
  and tries again when a click came to nothing. Once the water has carried it through the hole it puts no block in behind it.
- **A walk remembers how deep snow lies.** Under low branches a walk that may not dig refused the way in while the bot looked
  at the snow, and took it for open again when it looked away, back and forth on the spot for as long as the walk lasted.
- **`!fillBlocks` with air clears a tunnel from the bot's own end.** It began at the far end, at blocks it could not see,
  and gave up on each.
- **A shelter with one side open is no longer taken for a safe one.** The bot looked only for a roof. So one that went back at
  night into the pocket it had opened that morning, and stayed there with ten dirt in its bag, was killed from behind. An
  open side now counts at nightfall, `!shelter` fills such a pocket rather than dig a new one, and `!stay` at night closes it
  first, or says which way it is open ([docs/nights-and-deaths.md](docs/nights-and-deaths.md#shelter)).

## [3.11.0] - 2026-12-26

Staying alive when nobody is looking. A bot that turns its own safety off for a job gets it back, keeps a bed with it, and
can take shelter before it is dark. Several bots can be left together in one world for hours, to see how far they get. Most
of this comes from watching such plays. Built on Mindcraft-CE's commit `3870f98f`, as 3.10.0 is.

### Added

- **Leave several bots together in one world.** `long_play.js` takes a profile for each, tells them of one another, and sets
  them side by side on one scorecard. `--page=` puts the play's page on a port you know, so you can watch it
  ([docs/run-reports.md](docs/run-reports.md#several-bots-in-one-world)).
- **Safety the model switches off comes back on.** A bot turned off its mob and creeper reflexes for one job, never turned
  them on again, and died over and over. Now they are on again when the job is done, when the bot dies, or after 5 minutes.
  What you switch yourself stays. `safety_back: false` turns this off
  ([docs/threat-reflexes.md](docs/threat-reflexes.md#when-the-model-turns-one-off)).
- **A bot keeps its bed with it.** In the morning it picks up the bed it slept in, if it is its own and it carries no other.
  A bot that decides for itself is told once a day when it has no bed, early enough to get one
  ([docs/nights-and-deaths.md](docs/nights-and-deaths.md#a-bed-it-carries)).
- **`!shelter` works before dark, and by day from a mob.** It was refused until dusk, when mobs are a moment away, and in rain
  with zombies about. It can be asked for from two minutes before dusk, and earlier with a hostile mob near, for a minute.

### Fixed

- **A bot finds the bed it remembers.** Coming from the bed's foot, it said there was none to sleep in: it looked at the
  nearest half only, which is no place to lie down. The same held for anything looked for by the state it is in.
- **`!goToBed` just before nightfall waits for the night.** It walked to the bed and gave up.
- **The full view fills the window.** On a bot's own page it left the picture in its narrow column.
- **The browser view is switched on at once.** It waited for the bot to finish what it was doing, for up to a minute, though
  it only watches.
- **Discard changes calls off a change that still waits for the bot.** It put the form back, and the change was made all the same.
- **A Bedrock bot no longer goes down when it is interrupted while it changes what it holds.** Closing the inventory it had
  opened for that was refused, which ended its process, and it was out of the world until it had been let back in. The
  inventory is now closed, so it doesn't stay open and keep the bot from eating either.

## [3.10.1] - 2026-12-26

Bug fixes. Most are in what came with 3.5.0 to 3.9.0: orders and goals, the scorecard, settings changed while a bot
plays, and the page. Smelting loses nothing any more when something goes wrong at a furnace. Built on Mindcraft-CE's commit
`3870f98f`, as 3.10.0 is.

### Fixed

- **A bot in its shelter at night keeps its walls up while it fights what got in.** The fight itself used to take a wall
  down, and the bot then stood in the open hole until morning. One that has to open its shelter before morning now looks
  for safety again at once and no longer takes the night for got through, takes down one whole side to get out by, and is
  told that it is shut in and safe only while it is.
- **Fair play still knows that the server made the bot an operator after its settings change.** Switched on or changed while
  the bot played, it took the bot for no operator and let it act. Good-neighbor rules likewise still know which animals
  are on a lead.
- **What you let a bot do holds when its settings change.** A block or an animal you allowed it (`!allowBreak`, `!allowHunt`)
  was forgotten when fair play, world memory or the good-neighbor rules were changed while it played, and with world
  memory off so were the blocks it had placed itself.
- **The map goes on filling in after a change of settings that was turned down.** It was left reading a memory that was no
  longer in use.
- **A bot that finds no way on no longer opens a block over its head that keeps water, lava or sand out,** or the roof of a
  hut it can walk about in. It opens only a lid over a hole it is shut in.
- **After a death the bot is no longer told of what killed someone else.** With `Andy2` on the server, what killed them could
  count as what killed `Andy`.
- **A bot that carries its bed no longer walks back at night to where that bed stood.** It puts it down where it is.
- **A long play that can't start leaves your bot's memory alone.** With no server to play on, it moved the folder of the bot
  of that name into the play, and the bot began again knowing nothing.
- **A long play ends when its bot is gone for good.** After a bot's process had failed its five restarts, the play went on in
  an empty world until its time was up, and counted nudges to nobody.
- **The page says which key keeps a bot from starting.** A `code_model`, `vision_model` or Brain model that is switched off, and
  the roster's `fallback_model` and `check_in_model`, need their keys too, but were left out of "still to set up". **Test**
  tries them now as well.
- **`node main.js start Andy` leaves a bot that is playing alone.** It started such a bot over again, and the bot dropped what it
  was at.
- **`node main.js start` no longer says that nothing answered while the bot starts.** With `port: -1` and a host that is slow to
  refuse, the search for its server takes longer than the command waited.
- **`node main.js logs` says which lines are alarms,** and which say that one is over.
- **`node main.js logs --output -f` prints everything, line by line.** It skipped what a bot printed beyond 16,000 bytes in a
  second, and could break a line or a letter in two.
- **A problem you just fixed leaves the page's list at once.** When settings were changed while the page was still checking, the
  list showed what that check had found, until you pressed **Check again**.
- **A bot's own page keeps its sections open** when the bot goes and comes back, as when a session is loaded. Inventory and
  History came back folded.
- **The scorecard names the right cause of death** for a bot, a killer or a weapon with a word like "fire" or "fall" in its name.
  Each death of a bot named Firefly was counted as fire.
- **A `|` in what a tool said no longer breaks the scorecard's table** of what failed most.
- **`npm run scorecard -- --since=5h` finds a bot that has been playing for longer than that.** It looked only at runs begun since,
  and said there were none.
- **Fewer seconds count as `stuck` that are not.** A walk begun after the bot had stood at a craft or a furnace for ten seconds
  was taken for stuck until it had gone a block and a half.
- **A death right before a run ends is no longer said to have taken nothing.** The scorecard says "not recorded" when the bot was
  not back in time to see what it had left.
- **A goal set again after it was done once can be worked on and finished.** Its steps, notes and waits went to the finished
  goal of the same name, and so did completing it, so the new one stayed open and the bot was asked about it without end.
- **The note a goal gets when its wait is over says what it waited for,** and not `Waited for "undefined"`.
- **A goal set aside until someone asks for it can be taken up again.** The Brain had no way to, and setting it once more left
  it waiting, so what a player asked for was never worked on.
- **A helper told to come, or to stop, no longer does one more thing of its old job first.** The call it was about to make
  waited while the Brain thought, and was then carried out though its job had been replaced or stopped.
- **"Follow me and give me some bread" is one order, and the bot knows that it still follows you.** The step after the follow
  made it forget, so the next job was cut into by the walk back to you, again and again. A follow with something after it
  that takes the bot elsewhere, such as going to bed, ends there.
- **Asking a bot that follows you for a second thing, before it has handed over the first, no longer ends the follow.** It
  stopped without a word, and the job it had put aside was never brought up again.
- **A follow you type yourself is not mistaken for one the bot began before.** The next short order then brought up a job that
  had long been over.
- **A restart no longer loses the job that waited behind a short order.** A bot told to follow you while it built something
  knew nothing of the building when its process started again.
- **What the bot answers you when a job is done is not lost because night falls in the same moment.** Events that come together
  are told together, and took the last one's sender, so an answer that reached nobody was not noticed.
- **With a `language` set, the bot no longer joins in on what players say to each other.** Every line of open chat came in
  translated, was taken for a whisper to it, and so was never doubted.
- **Of two bots that go by the same short name, one answers.** "Andy come here" had both `Andy_1` and `Andy_2` come. Now it is
  the one you spoke with last, or else the nearest.
- **A companion alone gets round to its own ideas.** Every fight and every item it picked up started its wait for free time
  over, half an hour of it with nobody on the server.
- **A bot started with its usage limit used up picks examples and skill docs by meaning again once the limit lifts.** The
  refused request counted as a broken embedding model, and the bot went by shared words until its next start.
- **A code request that takes too long is tried again,** and says so when it fails for good. It counted as stopped by someone,
  so the bot gave no reason, or said that it was interrupted.
- **A job that got nowhere is no longer blamed on a failure it had got over.** The Brain was told of the last tool that failed
  at any time in the job, also one that had worked since.
- **`npm run failures` counts each failure against what failed.** With `short_tool_list` on, everything run through
  `useTool` counted as that tool. A job paused by a usage limit, a call you skipped or answered on the page, and work
  that stalled with no failure behind it no longer count against a tool that had failed earlier.
- **What killed the bot before is not told as what killed it now.** When the server's words came late, after the bot had been told of
  the death, they were kept for its next one.
- **The bot no longer gets in the way of its own crafting table or furnace.** It could pick the hole it had just dug as the spot while
  it was dropping into it, or stand at the far side of the spot, and then gave up on what it was making.
- **The bot knows the rest of what a furnace makes:** resin bricks, glazed terracotta, leaf litter, and a nugget from a piece of
  iron, gold or copper gear. It said that none of those smelt.
- **Logs on their way to charcoal are no longer burned as fuel** when there are more of them than go into the furnace at once.
- **A full bag no longer throws what a furnace made on the ground.** The bot takes what fits, leaves the rest in the furnace, says
  so, and comes back for it.
- **A furnace out of view is no longer taken for gone, along with what is in it.** The bot walks over and looks. One too far to
  walk to is said to be there, with how far, where the bot denied having anything smelting.
- **Fuel already in a free furnace is used** when the bot carries none, and counts towards how much it can smelt.
- **A bot stopped just as a furnace opens plays on.** The stop could end its process, or leave the furnace's window open.
- **A furnace the bot placed that won't open, or that it was stopped at, is picked back up,** or the bot says where it stands.
- **What the bot says it smelted is what came out of the furnace.** Food it ate meanwhile was missing from the count, and what
  a hopper took was put down to having no more to smelt.
- **On Bedrock the bot can smelt quartz ore and nether bricks,** which go by other names there: it said that they don't smelt.

## [3.10.0] - 2026-12-26

A bot's settings are easier to find and quicker to change. They are in sections on the MindServer page, with a search, and
one switch turns a whole set of features off and on. Built on Mindcraft-CE's commit `3870f98f`, as 3.9.0 is.

### Added

- **A bot's settings are in sections on the MindServer page.** What was one list of over a hundred is sorted by what it is
  about, with a search and a filter for what isn't at its default. One switch turns getting around, chests and work,
  staying alive, or what the model is told off and on as a whole, and brings back the ones you had picked. The Brain's, a
  companion's and the map's settings are put away while those are off, and a setting that does nothing without another
  one says so ([how](docs/mindserver-page.md#a-bots-settings)).

### Fixed

- **A bot with `agent_mode: false` stays that way.** Its settings on the MindServer page showed it as a companion, and pressing
  Apply for anything else made it one.

## [3.9.0] - 2026-12-26

You can leave a bot playing for hours and see afterwards what happened. It writes down how the run goes, what the time went
on and the half minute before each death, says when it is in trouble, and a scorecard puts it all on one page. Long
plays save the world as they go, so you can start again from just before something broke. Built on Mindcraft-CE's commit
`3870f98f`, as 3.8.0 is.

### Added

- **You can see what happened in a run you didn't watch.** Its trace now says every ten seconds how the bot stands and what
  the time went on: working, walking, thinking, hiding, in danger, stuck or idle. Each death has a black box: the half
  minute before it, second by second, with what was near and whether the bot knew of it, and what it lost. And an alarm in
  the console and on the page says when a bot is trapped, keeps dying, can't reach its models or has stopped doing
  anything ([docs/run-reports.md](docs/run-reports.md)). `run_log: false` turns it off.
- **A run on one page.** `npm run scorecard` says how far a bot got and when (stone tools, a bed, iron, diamonds), what it
  died of, how its jobs ended, what failed most, what it cost and where its time went. It works on runs you already
  have, sets several bots side by side, and `--death=2` tells a death second by second
  ([docs/run-reports.md](docs/run-reports.md#the-scorecard)).
- **Leave a bot alone for hours, and go back to any half hour of it.** `node tests/live/long_play.js` plays a bot in a
  survival world of its own, on either edition, up to a time and a sum of money. It saves the world and what the bot knows
  every half hour, and any save can be played on from, with the bot where it was and what it carried: so what broke can be
  tried again with a fix ([docs/run-reports.md](docs/run-reports.md#a-long-play)).

### Fixed

- **A Bedrock bot keeps its things when it joins again.** To a server in offline mode each connection was a new player, so a
  bot that restarted or lost its connection came back with an empty bag at the world's spawn. It is now the same player
  each time.

## [3.8.0] - 2026-12-26

A bot can be somebody. By default it is now a companion: it talks in its own voice, knows when it is spoken to, remembers
the people it plays with and its days, and finds something to do when it is left alone. Or it is a helper, which does
what it is asked and starts nothing by itself. Built on Mindcraft-CE's commit `3870f98f`, as 3.7.0 is.

### Added

- **Companions and helpers.** `agent_mode` says what kind of bot you have: a `companion` (the default) has a life of its
  own, a `helper` does what it is asked in few words and starts nothing by itself. A profile can say it for one bot. A
  profile's new `personality`, `speech_examples` and `chattiness` say who the bot is and how it talks
  ([docs/companions.md](docs/companions.md)).
- **A bot knows when it is spoken to.** Talk between other players is overheard and left alone, and with several bots open
  chat works: the bot that is called, was just talked with or stands nearest to you answers. Before, a bot answered every
  line, and with a second bot about only whispers. `addressing: false` brings that back.
- **A companion knows people.** It remembers who gave it things, who hit it, how long it has known someone and what it noted
  about them, and it shows in how it talks to them. It goes by what it saw happen, old blows fade, and nobody gets leave
  to anything by it. `people: false` turns it off.
- **A companion keeps a diary.** Jobs done, goals reached, deaths and talk are noted by code, and once a day of the game a
  model writes the day up in the bot's own voice: at most one request in twenty minutes, and none for a dull day. An entry
  keeps who and where, so it comes to mind there and with them, and the bot can look it up. You can read it too, in
  `bots/<name>/diary/`. `diary: false` turns it off.
- **A companion has ideas of its own.** With nothing asked of it and no goal open, its Brain is given a few things it might
  like to do, from the people near it, its diary, places it was told of and what it could not finish, and picks one or
  lets it pass. Less and less often while nothing comes of it, rarely with nobody on the server, and never after a
  player's stop. A profile's `initiative` sets the pace; `wishes: false` has it wait to be asked, as before.
- **Short orders are done at once.** "Come here", "give me some bread" or "follow me" is carried out by the Brain itself,
  as up to four of the bot's commands in a row, with one model request where it took three or four. A job it cuts
  short is brought up again after. A helper halts what it is doing the moment it hears an order, and goes on with it if
  nothing comes of it. `quick_actions: false` has the Task do everything, as before.

### Changed

- **The Brain's replies are no longer reworded by a second model.** It knows who the bot is and speaks in its voice, so a
  reply takes one request instead of two. `use_rp_agent: true` brings the rewording back.

### Fixed

- **A bot turns round for someone behind it.** Told to come, to follow or to hand something over, a bot that sees only what is
  in front of it said it could not find a person standing at its back. It now looks round first.
- **A bot at its usage limit no longer crashes when another bot speaks to it.** A busy bot asks its model whether to answer,
  and when that request was refused the whole bot went down. It now leaves the message for later.
- **An agent created from a profile with no embedding model has none.** The page's create dialog sent `"embedding": false` as
  text, which had the bot ask its chat provider for embeddings. 3.7.0 put this right in the settings dialog alone.
- **`profiles/mistral.json` starts.** Mistral's models are sent no native tools here, and with those on by default the bot stopped
  as it started. The profile now uses text commands.
- **`xai` with no model named plays on native tools.** Its default model was listed under another name, so every request failed.

## [3.7.0] - 2026-12-26

A bot's settings change while it plays. Apply on the MindServer page used to restart it for anything; now it stays in
the world and goes on with its work, and the page says which few settings still need a restart. Built on Mindcraft-CE's
commit `3870f98f`, as 3.6.0 is.

### Added

- **Settings change while a bot plays.** Apply, in a bot's settings on the MindServer's page, no longer restarts it: models,
  prompts, limits, chat, fair play and every feature are taken up as it plays, and it stays in the world and at its work.
  A feature is switched between two of its actions. Only the server it joins and how, native tools, the Brain and
  modules of your own still need a restart. They are marked, the button says so, and the restart can be put off
  ([how](docs/running.md#changing-settings-while-a-bot-plays)).

### Changed

- **A mistake in the settings no longer stops a running bot.** A rule, a budget or a model that is wrong is turned down with
  the reason, and the bot plays on with what it had.
- **The page's settings leave out the three that did nothing for a bot:** `profiles`, `mindserver_port` and `auto_open_ui`,
  which Mindcraft reads from `settings.js` as it starts.
- **A training trace says when settings changed during the run,** and to what.

### Fixed

- **A profile with no embedding model keeps none when its settings are applied.** The page sent `false` back as text, which
  had the bot ask its chat provider for embeddings.
- **"Follow me" goes on after an interruption.** A model on native tools that gave no number of seconds got a follow that
  ended for good when anything cut in on it, such as picking up an item. Whatever such a call leaves out is now the
  parameter's default, as in a typed command.
- **A usage limit set while the bot plays is warned of too.** A bot started without a limit said nothing when it came near
  one set later on the page, or reached it.

## [3.6.0] - 2026-12-25

A bot left alone keeps going. It is asked what to do next after a death, gets through the night, plans its goals and
waits for things, and no single failed request stops it or its budget any more. Models are told more of what they need
to know, and each bot has a page of its own to watch and steer it on. Built on Mindcraft-CE's commit `3870f98f`, as
3.5.0 is.

### Added

- **The way a bot means to go, on its map.** The Map section shows the route the bot has planned and where it ends, and
  says how far that is and what it will dig and place on the way.
- **A page for each bot.** Click a bot's name on the MindServer page to see it alone over the whole window, with its
  map, inventory, goals, usage, activity and history open side by side. It has a link of its own to keep or open in a second window.
- **Notes for your bots.** What you write in `.md` files under `bots/notes/` is part of what the bot goes by: a server's
  rules and commands, or what belongs to whom. A folder can be for one server or one bot. `owner_notes: false` leaves them out.
- **Goals with steps, notes and patience.** In Brain mode a goal can be planned in steps, keep notes on what was learned,
  and wait for something without costing model calls: a player, an item, day or night, some minutes. One whose items
  are in the bag is closed by itself. `goal_keeping: false` turns it off.
- **The Brain can look things up before it hands out a job:** what the bot remembers, its places, chests, furnaces and
  recipes. `brain_lookups: false` turns it off.
- **A model is told what is worth acting on:** a bag nearly full, little food, night about to fall, a tool about to break,
  how far home is. `situation: false` leaves it out.
- **The model reads what each action changed in the bag.** Under an action's result it finds a line such as
  `[Bag: +3 raw_iron, -1 coal]`, or that nothing changed when the action failed or was meant to bring something.
  `bag_changes: false` leaves it out ([docs](docs/tool-results.md)).
- **See what your bots fail at.** Failures are counted by tool, reason and item in a file on your own disk, and
  `npm run failures` ranks them over all your bots, what ended the most jobs first. No model is told of it or asked.
  `failure_log: false` keeps no count ([docs](docs/failure-log.md)).
- **The bot can look up what an item is good for.** `!getItemUses("coal")` answers what it is crafted into, what a
  furnace makes of it and how much it smelts as fuel, from the recipes of the game in play.
- **Goals on the MindServer page.** Each bot's card lists its goals with how they stand and how much of a target it has.
  The new [MindServer page guide](docs/mindserver-page.md) says what a card shows.
- **A live log of what each bot does.** The Activity section of its card shows every tool its models call, with what
  came of it, what the Brain decided and what woke it, as it happens, with what came before when the page is opened.
  `live_log: false` turns it off.
- **Thumbs up or down on a tool call.** In the Activity section, while the run is recorded, a call can be marked good or
  bad. The mark goes into the run's training trace.
- **A pause before each tool call.** With "Ask me before each tool call" on in a bot's Activity section, each call its
  models make waits for you to run it, skip it, change what it is given, or tell the bot something instead. Its reflexes
  go on. Off unless you switch it on, or set `pause_before_tools`.
- **What the models cost today, and the limits on it, on the page.** A bot's Usage section shows the cost of the day and
  of the run and the tokens of the last hour beside their limits, which can be changed there without restarting the bot.
- **A map of what the bot remembers, on the page.** Its Map section shows the ground round the bot from above, with the
  ways it walked and the places it knows, drawn from world memory: only what it has seen.
- **What still has to be set up, with what to do.** The MindServer page and the start of the log name a missing key, a
  model server or game server that doesn't answer, and vision, a USD limit or decisions that can't work as they are set.
- **A Test button for models.** Beside the Model field, for settings saved or not: one small request to each model says
  whether it answers and calls tools, how long it took and what it cost.
- **The bots from a terminal.** `node main.js status`, `logs <bot>` (`-f` to follow), `start <bot>` and `stop <bot>` ask
  the Mindcraft that is running. `node main.js` with its other arguments works as before.
- **Another model when one fails, and a cheaper one for check-ins.** In `model_selection`, `fallback_model` names the
  roster entry that is asked once when a model fails or doesn't answer in time, and `check_in_model` the one that
  answers the Brain's routine checks on a running job. Neither is on until set. With scores in the roster, the Brain is
  also told which models are scored higher once a job has failed twice on one
  ([how](docs/agent-system.md#role-models-and-task-selection)).
- **A short tool list, off by default** (`short_tool_list`). On native tools a job is offered about 35 tools, and two more
  that find and run the others, in place of all 90. That takes the tool list from about 10,800 tokens to 4,000 on every
  request. Small models may stumble over running a tool they found ([how it works](docs/short-tool-list.md)).
- **The bot gets through the night by itself** (`nights`, on by default). `!shelter` shuts it in until morning: a pocket in
  a hillside, a pit three deep with a block over it, or walls from its bag, whichever is quickest, and with nothing at
  all where the ground is soft. It is opened in the morning, or before the bot walks anywhere. At nightfall in the open
  the Brain is told once, with what the bot has and knows, and when it decides nothing in half a minute the bot sleeps
  or shelters. Back from a death at night with nothing, it shelters at once.
- **`!goToBed` puts down a bed the bot carries** when none is near, and picks it up again in the morning.
- **After a death the bot knows what it lost, and whether to go back for it** (`death_recovery`, on by default). The
  model is told what was in the bag, where it lies and for how long, and to go back or not: not when it would be gone
  first, not at night to the mob that killed it or with empty hands, not into another dimension, and not where it has
  died twice. It is also told when it didn't come back at its bed.

### Changed

- **A crafting plan goes on through the furnace.** For something of iron, `!getCraftingPlan` said that iron ingots were
  missing. It now says what to smelt for them, and what the bot has of it.
- **`!searchWiki` finds the page, and reads out only what was asked.** It needed a page's exact name and handed the model
  the whole page, however long. It now finds the page named in the question ("creeper drops"), or searches for one, and
  gives its introduction and the sections on what was asked, at most 2,500 characters. A wiki that does not answer within
  eight seconds is said to be out of reach.
- **The voice (`speak`) keeps up with the bot.** A long answer is heard from its first sentence on, while the next is
  made. Lines that waited 10 seconds are dropped, no more than three wait, and it stops talking when you speak to it.
- **A totem and a golden apple are used when they are needed.** Badly hurt, the bot puts a totem of undying it carries in its
  off-hand, in place of the shield, and takes the shield back when it is whole. A golden apple is kept for when it is
  badly hurt with mobs about, where it was eaten like bread before.
- **A bot that starves eats what it has.** Raw chicken and rotten flesh were never eaten by itself, so a bot with nothing
  else sat at no food. It now eats them when it is down to 6 food with nothing better.
- **Claude through OpenRouter reads its prompt from the cache.** It was asked for with no cache markers, so every request
  paid the full input price. It now gets those a direct request to Claude gets (`prompt_caching`).
- **A usage limit is spoken of once.** The bot warns at 80% of a limit, says once that it is paused and for how long, and
  says when it can go on, where it said that it had reached its limit at every request.

### Fixed

- **A job stops trying what can't work.** A call that failed in the same words was tried again and again when the bot
  had moved a step in between. The model is now warned at the second such failure, and at the third the job ends as
  blocked, with the tool's own words told to the Brain. A walk or a dig that gets further each time goes on.
- **A tool the model writes gets a real second try.** When the code for `generateAugment` failed, the model was asked
  again without being told what was wrong. It is told now, and so is the model that asked for the tool.
- **`generateAugment` no longer says that the tool it makes is saved.** The tool is there until the bot restarts.
- **A job a usage limit cut short is taken up again when the limit lifts,** by the Brain or the single agent. Without a
  goal it was lost.
- **One bad reply no longer ends the job.** On native tools, a reply that was empty, cut off at the output limit or had
  a tool call that could not be read ended the job at once. The model is now told what was wrong and asked again, twice
  at most.
- **A single agent on native tools may say nothing.** Its prompt tells it to answer with a tab when it has nothing to
  say, and that was taken for a failed reply: it said it was having trouble.
- **A bot in Brain mode goes on after it dies.** A death ended its job and nothing asked it what to do next, so it
  stood where it came back until someone spoke to it. It is now told what happened once it is back, with the job that
  was cut short, and decides. Deaths one after another make one such moment, and work a player stopped stays stopped.
- **A bot sealed in by its own blocks gets out.** Good-neighbor rules keep what the bot built standing, so one that dug in
  for the night and closed the hole over its head could never leave: every dig was refused, and every walk found it shut
  in. Shut in, a walk now takes down as much of what the bot built on its own idea as it must, a lid over its head first.
  What it built for a player still stays.
- **On Bedrock Edition the bot eats one meal, not the whole stack.** It never let go of the use button after a meal, so the
  server went on feeding it whatever was in its hand, a meal every two seconds, until it was full.
- **A goal is not forgotten when its job ends without another.** After half a minute with nothing under way, the Brain
  is asked for the next job toward its goal, less and less often while nothing comes of it. `brain_check_in_seconds: 0`
  turns it off.
- **A cancelled or failed request no longer locks a budget.** With `usd_per_day` or `usd_per_session` set, one request
  that was cancelled, timed out or failed had no price, and every later one was refused, for a daily limit until
  midnight. `tokens_per_hour` did the same when a reply came without counts. Such a request is now charged like the
  dearest finished one of its model, and one the provider turned away, or that never reached it with the network down,
  costs nothing. A model that never gives a price still stops a USD limit.
- **What Gemini spends on thinking is counted.** Its thinking tokens were left out, so its cost read low. So is what a
  provider charges when OpenRouter uses your own key for it, and what OpenRouter's models write to a prompt cache.
- **One answer without a price no longer stops a USD limit for good** when it was no answer: a router's error in place of
  a reply is a failed request, and says what the host said. OpenAI's and Mistral's text requests, embeddings, and typed
  decisions that failed or could not be read are counted, which they were not.
- **A full disk no longer stops the bot's model.** When the usage file could not be written, every reply was lost.
- **A conversation too long for the model no longer silences a Brain.** On native tools each request after that failed the
  same way. It is asked with the older half left out, as text requests already were.
- **One failed request no longer leaves a bot in Brain mode idle.** When the model could not be asked what comes after a
  job, nothing asked it again. It is now told again, a few times over some minutes.
- **A Brain whose reply came back to stopped work is not refused from then on.** The reply's tool calls stayed
  unanswered in its conversation, which providers refuse, at every request.
- **A routine check that failed is no longer told to the player,** who heard "I'm having trouble" every minute while the
  model's host was down.
- **A picture the vision model could not be asked about is told as a failed look.** The provider's "My brain
  disconnected, try again." was handed to the model as what is in the picture.
- **On Java Edition, a craft that fits is no longer refused with a full bag.** With an ingredient in two stacks, what is left
  of one goes into the other and leaves a slot free, which the bot did not count as room.
- **`params` of a model on OpenRouter are sent.** A profile's `max_tokens`, `temperature` or `reasoning` was ignored there.
- **With `speak` on, a bot that talks to named players alone is heard too.** One with `only_chat_with` set never spoke
  aloud.
- **Whoever runs the bot can let it break a block from the MindServer page.** The bot's refusal says a player can type
  `!allowBreak`, and typed on the page it was no command. `!allowBreak`, `!allowHunt` and `!protectedAreas` work there
  now. What belongs to one player (a big box, a block built for someone, marking an area) asks for your name in the
  username box.

## [3.5.0] - 2026-12-25

The page that shows what the bot sees works on the versions this fork plays, on Java and Bedrock Edition. A Bedrock bot
that goes to the Nether or comes back stands on the ground, a failed craft no longer spoils the ones after it, and a
Brain on Claude goes on after the bot dies in the middle of what it asked for.

### Fixed

- **The page that shows what the bot sees works on the versions this fork plays,** with `render_bot_view` on: Java 26.4
  and 26.3, where its frame stayed empty, and Bedrock Edition. It draws every block of the version played, stairs, what
  lies under y=0, chests and shulker boxes included, and shows the bot at once, not when it first moves. The first time
  on a version it fetches that version's client from Mojang, about 40 MB, for the blocks' models and textures
  ([how](docs/browser-view.md)).
- **A view that can't start no longer ends the agent.** Its port being taken did. The page's eye button says why.
- **A Brain on Claude is no longer locked out when the bot dies as it carries out the Brain's calls.** The note of the
  death was written between a call and its result, and Anthropic's API refused every request after that. It goes before
  the call now.
- **On Bedrock Edition, one failed craft no longer breaks all crafting.** A craft with a full bag, one stopped partway or
  one cut short by a death left its ingredients in the crafting grid, and every craft after it failed with "could not
  place an ingredient into the grid (status 50)" until the bot joined again. The ingredients now come back to the bag, or
  go on the ground when it is full, and a craft first takes back what an earlier one left. What a craft makes also
  joins a stack of the same item with space, where each craft took a slot of its own.
- **On Java Edition, a craft at a table stops at once.** Stopping one held the bot for 20 seconds, and then it said that
  an event did not fire.
- **On Java Edition, dying while crafting at a table no longer brings the bot down.** Now and then the craft went on
  clicking for a table that had closed, without end, until the bot ran out of memory.
- **A craft with a full bag says there is no room for it.** On Java Edition the bot crafted all the same, threw what it
  made on the ground and called it a success. It now uses nothing up and says what to do. The slot the ingredients leave
  empty and a stack of the same item with space count as room.
- **On Bedrock Edition, a bot that goes to the Nether or comes back stands on the ground.** It fell through the world
  there, for good, since the server was never told that the bot had arrived.

## [3.4.0] - 2026-12-25

In step with Mindcraft-CE through its commit `3870f98f`, which this release is built on. Most of what came in was this
fork's own, taken there since 3.2.0, and its vision module is the one both use now. A goal that was ended stays ended
after a crash, a look that failed is told to the model as failed, and a bot told to hit a mob that has left says so.

### Changed

- **The camera is made once the bot is out of water it spawned in,** since loading what it draws with holds everything
  else up for a moment.
- **A look that failed is told to a model on native tools as failed,** with why, where it read as a look that worked.
  A camera that stops working a moment after it started is let go too, and the look commands say so.
- **A text model's example chats show no `!newAction` while code writing is off.** The bot's log says once which examples
  were left out, and for which command.

### Fixed

- **A goal that was ended stays ended after a crash.** What "stop", `!endGoal`, `!stfu`, `!goal` or `!clearChat` changed
  was not saved until the bot next said or did something, so a bot that crashed before then went back to how it was.
- **Told to hit a mob that has left, the bot says that it lost sight of it.** For a mob behind the bot, which it knows
  only by where it saw it, it said it couldn't get close enough, standing right there. It now turns to the spot, and
  hits the mob if it is there.
- **The default examples call commands that exist.** One showed `!collectBlock` and `!craftItem`, which no bot has.

## [3.3.0] - 2026-12-24

A release of fixes. The bot falls and gets stuck less: it keeps to its way while it plans a new one, looks at the ground
before it digs down onto it, and doesn't run over the rim of a cliff. On Bedrock Edition it stands on scaffolding, climbs
at the game's speeds, gets out through trapdoors and bakes a cake; on Java Edition what changes a player's speed changes
the bot's. Fights and harvests no longer stall. Two things work differently: a door is taken before a wall is dug, and
on Bedrock Edition the shield works with fair play off. It is built on Mindcraft-CE's commit `d47d7429`, as 3.2.0 is.

### Changed

- **The bot goes round to a door rather than through a wall.** With `protect_builds` off, a bot with an axe dug through
  the wall of a house whose door was a few steps round the corner. Digging through what someone built now costs a
  route about forty blocks of walking. With `protect_builds` on, as it is unless changed, the bot breaks no build.

### Fixed

- **On Bedrock Edition the shield goes up against a skeleton with fair play off too.** A skeleton shows no bow drawn there,
  so the bot goes by the beat of its shots, which it heard only through fair play's hearing.
- **A new building that comes into view a piece at a time is noticed whole.** When a wall's upper rows were seen a moment
  before its lowest one, world memory told only part of it and didn't mark the rest as someone's, which is what keeps
  the bot from breaking a wall of dirt or stone.
- **"Stop" ends the wait for a chest, a furnace or a table that doesn't open.** The bot waited up to 20 seconds on Java
  Edition and 5 on Bedrock, whatever it was told meanwhile. It now lets go at once, and on Java gives up by itself after
  4 seconds. Part of Mindcraft-CE's mineflayer patch was missing here, and with it the bot can now take from a chest
  with no empty slot, as much as fits on a stack it holds.
- **On Bedrock Edition the bot can bake a cake.** The server refused it, and a block of honey too: both give something back
  (the three buckets, the four bottles), which the bot didn't ask for. It also took a pair of leggings for the egg, which
  has its name in theirs. The fixes are in the mineflayer fork.
- **On Bedrock Edition the bot stands on scaffolding.** It sank into it and was put back on top by the server, three times
  a second. Sneaking, it now climbs down through it. The fix is in the physics library's fork.
- **On Bedrock Edition the bot can take a shield, or whatever else it holds there, out of its off-hand.** The server
  refused every try.
- **A stopped bot leaves a Bedrock Edition server at once.** The process ended without a word to the server, which went on
  showing the player for some 15 seconds and turned the bot away when it was started again in that time.
- **On Java Edition the bot makes a stew of any two mushrooms.** Since 26.3 the game takes brown, red and shelf mushrooms
  mixed, and the game data had two brown ones alone, for mushroom stew and every suspicious stew.
- **On Bedrock Edition the bot crafts from mixed kinds where a recipe takes any of a kind.** With a brown and a red
  mushroom it said it hadn't enough for a stew, and with three oak planks and three birch ones it made one wooden
  pickaxe of the two asked for: such a recipe was counted against one kind alone.
- **On Java Edition the bot sees by a torch it has just set down.** The server sends a chunk's light once and leaves
  what changes near a player to the player's own game, so a cave the bot had lit was as dark as before to the routes
  it planned, and they kept going round it. A lamp the bot has seen that the light sent doesn't show now counts. On
  both editions a campfire that is out no longer passes for a lamp.
- **An agent whose server turns it away is on the MindServer page.** One started from `profiles` for a server on a
  version the bot can't speak was named in the console alone, and the page stayed empty. It is there now, stopped, and
  **Connect** on its card tries again or says why it can't.
- **DeepSeek's own API works with native tools again, and has a default model that exists.** Its models think before
  they answer by default now, and with tools in the request it refuses a conversation whose earlier turns come back
  without what the model thought there. The bot keeps that and sends it back. The default model and the `deepseek`
  profile named `deepseek-chat`, which DeepSeek was to end in July 2026; they name `deepseek-flash`. Checked against
  DeepSeek's documentation, not against the API itself.
- **What a model thinks no longer passes for its answer.** Some models write their thinking into the reply, between
  `<think>` and `</think>`. It was taken out in some places and not in others: generated code, the description of a
  picture and the choice whether to answer another bot were read with the thinking still in them, and a reply cut off
  in the middle of its thinking could be said in chat, or run as a command. It is now taken out of every reply in one
  place, whichever provider wrote it. Training traces keep the reply as the model wrote it, for every provider.
- **Tending a field, the bot fetches what it cut without standing about.** A drop still hopping up from its plant, or
  lying on the farmland, was walked to as if at a spot where nobody can stand: the bot stood still for up to 15 seconds,
  left the next drop lying, or stopped the round because "the crops you broke gave you nothing".
- **`!goToSurface` stops once it is out.** Out on top, the bot could take the rock it had seen only from inside its own
  stairs for the ground, and go back down into it, up and down for minutes until its time ran out. It also no longer
  stops a block short in a notch of a hilltop, or gives up after a walk that ended short of its place but higher.
- **`!bringItem` throws from where the player can reach it.** It threw from two blocks off, and on Java now and then the
  item landed past a player who stood still. It is handed over as `!givePlayer` does it now, from about three blocks.
- **A bot shutting out water that breaks in tries another side of the hole when it can't see the first.** With no
  route left to walk, the bot puts the block in by hand, against the first solid side of the hole. Under fair play a
  side out of its view can't be clicked, and every new try aimed at that same side while the water ran in. It now
  goes on to the next side until one is in view. Both editions.
- **The bot no longer puts its crafting table or furnace where a mob is standing.** It looked for a free spot by the
  blocks alone, and a server places no block into a body: with an animal beside the bot the craft failed now and then
  with "Server refused to place crafting_table". Both editions.
- **The bot gets out of a shaft by a ladder that ends a block under the floor above.** It took itself to be on the
  ladder's top while it still hung on the ladder, could not reach the floor from there, let go and slid down, again
  and again. It now steps onto the ladder's top first and jumps from it. Both editions.
- **On Bedrock the bot gets out through a trapdoor over a ladder.** A Bedrock server doesn't let a player climb an
  open trapdoor, as Java does, and the bot thought it did: it opened the hatch, rose into it and was put back, for
  ten seconds, and gave up in the shaft. It now jumps out from the ladder's top.
- **On Bedrock the bot goes up and down ladders, vines and scaffolding at the game's own speeds.** It had Java's, which
  are slower on a ladder, and the server put it right about twice a second.
- **On Bedrock the first block of a pillar goes in.** The bot jumped and then looked down, which took longer than the
  jump: it clicked standing in the block's own cell, and the server refused, every time. The click now waits until
  the bot is over the cell.
- **A bot that can't get to where it places a block from gives that step up,** as it does any other after three and a
  half seconds. Knocked out of the column it was building in, or kept from the edge it was to build from, it pressed
  its keys for as long as it was left to. Both editions.
- **Sneaking holds a bot that has just come off an edge,** over ground less than a step lower, as it does in the game:
  a bot that ran down onto a low block no longer drifts off the far side of it. Java Edition.
- **What changes a player's speed changes the bot's.** On Java Edition the bot walked at one speed whatever the server
  said: Speed, Slowness, Soul Speed and freezing did nothing to how it reckoned its own steps. Measured on a real server,
  Speed II now takes it 1.40 times as far, Slowness I 0.85 times and Soul Speed III on soul sand 1.6 times. Plain walking
  and sprinting are as they were.
- **Soul sand and honey slow the bot on Java Edition as they slow a player,** and it jumps half as high off honey. Soul
  Speed boots take that away on soul sand. From 1.21 on it walked over them at full speed, which no player can.
- **The bot keeps to the way it is on while it works out a new one.** Each block it dug on its way started the search for a
  route over, and it turned round at once for whatever the new search had in its first moments. Climbing under a far
  goal it could dig out the block it stood on, put it back and dig it out again for minutes. On Bedrock Edition's
  hardest route, out of a deep cave under a frozen sea, 44 of 48 trips now arrive where 35 did.
- **The bot no longer runs over the rim at a corner of a cliff.** Coming down a step at a sprint it took the next one while
  still in the air, landed at the far edge, and went on over where the way turned past a drop. On one route it fell
  twenty-seven blocks that way, about once in fifty trips.
- **Digging down, the bot looks at the ground before it steps out over it,** where it took what it remembered for it. Where
  someone had dug since, `!digDown` and a walk to a place far below could step off into the hole and fall.
- **A mob the bot killed is no longer reported as lost.** The bot looked once a second at the mob it fought, so one
  that was off its screen at the last of those looks was told as "Lost sight of cow; it may still be alive", though the
  bot had seen it fall in between. It now counts as killed when the bot saw it lying there at any moment.
- **With a bow, the bot turns to a skeleton at the edge of its screen and shoots it,** instead of hiding. Only the
  skeleton's legs showed there, so the bot hadn't looked at the air up to its head and took the shot for blocked. It
  ran out of range, and stayed there without a shot fired. The same goes for a ghast, a blaze and a phantom.
- **Exploring underground goes on round a bend it stopped just short of.** With its last stop against the corner, the
  bot saw only the first step or two of the passage on, took them for a spot it had already been to, and said that every
  way was blocked. It now takes the step and looks from there.
- **The bot gives up on a mob it can't get to, and says so.** Told to attack a cow behind a fence that its first hit had
  knocked out of reach, it stood there until the action's time ran out. After ten seconds of getting nowhere it stops.
- **A fight no longer stalls with the mob just out of reach.** Knocked back by a hit, a mob that didn't come on again (one
  that is slowed or stuck, say) stood half a block too far to be hit and too near for the bot to walk up to it, and the
  bot stood in front of it for good. It goes after it now. This is Mindcraft-CE's own fight (`defendSelf`), which runs
  with the threat reflexes off and with `aggression` on.
- **A bot looking straight at a mob knows it can walk up to it.** Asked whether there was a way to a zombie across open
  ground, the bot said no when it hadn't looked at the ground right before its feet, as it hasn't with its eyes on the
  zombie. The reflexes that ask (fighting, fleeing, hunting) then left the mob alone. Only a walk it sets out on needs
  that look now, not the question.
- **Sent to a spot a few steps off in the open, the bot walks straight to it.** With world memory on it could first walk
  back the way it had come: a spot on its trail behind it was near enough to where it was going to count as being there.
  Told to place a block just out of reach, it set off away from it. Over open ground it remembers, up to about 20 blocks,
  it now leaves its trail out. Past a wall, a drop or ground it hasn't seen it takes the way it knows, as before.
- **At the end of a way it knows, the bot no longer turns back for a few seconds.** Stopping a little short of the last
  spot of its trail, it could take itself for not there yet: it walked back along the trail and forth again before it
  went on to where it was sent.

## [3.2.0] - 2026-12-24

What this fork's own features still did outside the framework is on it now. World memory, route planning, good neighbor,
stuck recovery and the threat reflexes reach the agent, the bot and the pathfinder only through points, which
[`docs/framework.md`](docs/framework.md) lists. For someone running the bot nothing changes but one thing on Bedrock
Edition: what it wears can be thrown away with a full bag. It is built on Mindcraft-CE's commit `d47d7429`, as 3.1.0 is.

### Changed

- **For code built on this fork: world memory attaches through the framework alone.** Saved places are asked for with
  `savedPlacesOf(agent)` (`src/agent/points.js`). `agent.memory_bank` is now always the agent's own bank, which still
  gets every name. What a trip routed over the map asks of memory is the slot `ROUTE_MEMORY`, where it was
  `agent.memory`. `mapSourceFor` and `feedFor` are gone: `chunkSourceFor(agent)`
  (`src/agent/topography/chunk_source.js`) says which chunks a map feed is made on, and a module answers `MAP_SOURCE` to
  supply them. World memory's handle no longer has `onPerception`: ask the `PERCEPTION` slot.
  ([`docs/framework.md`](docs/framework.md))
- **For code built on this fork: more of what the features reached round the framework for is a point of it.** What the
  pathfinder asks as it plans a route is asked at `src/agent/library/route_search.js`, which replaces `place_costs.js`:
  `addPlaceCosts` takes a module's `ctx`, and no module patches the pathfinder's class. The bot's legs are asked for with
  `fairLegsOf(bot)` from `src/agent/legs/points.js`. A chest window's `withdraw` and `deposit` are pipelines.
  `agent.routing` and `agent.threatReflexes` are gone: `routingOf(agent)` (`src/agent/corridor/install.js`) and the
  module's handle hold what they did. ([`docs/framework.md`](docs/framework.md))

### Fixed

- **On Bedrock Edition a worn thing is thrown away straight from where it is worn,** with `!discard` or handed to a player:
  it no longer needs a free slot in the bag to be taken off into first. The fix is in the mineflayer fork
  (`v4.39.0-int.10`), where moving an item out of the window now throws it as it does on Java, so `throwStack` is gone from
  the edition seam.
- **On Bedrock Edition a throw the server refuses is known to have failed.** It was taken for done, though the item was
  still in the bag.

## [3.1.0] - 2026-12-23

Mindcraft-CE's changes through its commit `d47d7429`, which this release is built on. It has taken this fork's framework (#263), so the kernel, world
memory, fair play and the goal are now the same modules in both, listed in the same order, and this fork is that list
with more modules on it. The rest is fixes: this fork's own that Mindcraft-CE merged, and others' work new here.

### Added

- **A command can be typed without quotes or brackets** when its first argument is text and the others are optional:
  `!recall home`, `!attack zombie 3`. It is read where the command starts a line or a sentence, so one that is only
  being talked about ("what does !goal do?") doesn't run. A module's commands take it too. See
  [docs/commands.md](docs/commands.md).
- **A wrong item or block name is answered with names that match:** `iron` suggests `iron_ingot` first, since most
  recipes use it, to players and to models on native tools alike.
- **`!discard` throws away what the bot wears** or has in its off-hand, once its bag has no more of it. On Bedrock
  Edition a worn thing is taken off into the bag first, which needs a free slot.
- **A bot that joins under water swims up** before it does anything else.

### Changed

- **An agent that crashes is started again up to five times,** a little later each time (1 to 10 seconds), where one that
  ran for less than ten seconds stayed down. A minute of steady running starts the count afresh.
- **`!craftable` is in name order,** headed with how many there are.
- **Picking up counts only what the bot collected,** by the server's word: an item that despawned, or that someone
  else took, is no longer reported as picked up.
- **A single hit needs the mob in reach.** The bot said it had attacked a mob it couldn't walk to. It now asks after the
  walk whether the mob is in reach, hits one that came nearer meanwhile, and says so when it couldn't get close enough.
- **The model is told truly whether the bot got away.** Moving away or fleeing that was stopped or ran out of time says
  how far it got, and a flight that something else stopped no longer has a hurt bot take itself for cornered.
- **A Minecraft server has five seconds to answer,** not one, before it is reported as not found.
- **A search for blocks looks at most 128 blocks out and gives at most 4,000,** so a wild number from a model can't hold
  the bot up.

### Fixed

- **`!stfu` stops a goal that waits for a conversation,** a waiting goal is taken up again after a restart, an empty
  `!goal("")` is refused with the reason instead of bringing an ended goal back, and the commands that
  `blocked_actions` can't block stay in the command docs.
- **An explosion is heard on Java 1.21.2 to 1.21.8,** where the packet gives its middle in another shape.
- **Code the model writes can declare a `bot` of its own.** The stop checks read that one, often before it had a value,
  and the code crashed. They read the bot by a name of their own now, in fair play's code runner too.
- **Ways out of Mindcraft-CE's code sandbox are closed** (#265, #277): through shared constructors, built-in setters,
  prototype and listener methods, and callbacks. Fair play's runner, which never hands out the real bot, is as it was.
- **A failed save or chat message no longer ends the agent.** It is logged where nothing waits for it.
- **The trail has no gaps where the bot sprints and jumps,** so a walk that crosses it joins it.
- **Generation that was stopped is not tried again,** in the executor and in augments, and a stop reaches a request for
  a picture's description.
- **Block placing counts as progress again.** `placeBlockAt` no longer told the stall guard that something was built, so
  a bot that builds block after block could be taken for one that is stuck.
- **Models:** Qwen's reasoning is kept and its last answer read, Novita's thinking is cut out whole, an OpenRouter
  conversation that is too long is shortened and sent again, and a Gemini embedding that isn't numbers is refused.

### For Developers

- **Fewer edits to Mindcraft-CE's files:** six of the hooks in [docs/core-hooks.md](docs/core-hooks.md) are
  Mindcraft-CE's own code now and are marked as retired.
- **World memory offers its commands as one list,** `memoryList` in `src/agent/memory/index.js`, as Mindcraft-CE's does,
  and is set up before fair play. Neither depends on the order.
- **A release no longer runs the `--risky` round.** `fleet.js --risky` stays, for looking into a bug that comes and goes.
- **How a stack is thrown on the ground is asked of the edition seam,** `throwStack` ([docs/edition-seam.md](docs/edition-seam.md)).

## [3.0.0] - 2026-12-23

This fork moves onto a framework: fair play, world memory, the reflexes and every other feature are now modules that plug
into one small kernel, which Mindcraft-CE has taken too. For someone running the bot little changes: settings, commands
and what the bot has saved stay as they were. A module of your own can now join in without editing the agent, and code
that was built on this fork's old setters has to move. Several fixes came with it, among them a gate that opened again
behind the bot and, on Bedrock Edition, a slow crafting table that ended the whole agent. Until now the framework was a
line of releases of its own (`framework-v2.1.0` was the last, [its changelog](CHANGELOG-framework.md)); with this release
there is one line again. It is built on Mindcraft-CE's commit `8aa43f5b`, as 2.4.0 is.

### Added

- **Modules of your own.** The new `extra_modules` setting names modules in an `extra_modules/` folder, which are set up
  with the built-in ones when an agent starts. A module can answer what the agent asks, stand in the way of what it does
  (a dig, a look, a chat message, a request to its model), and add commands and modes, without editing the agent.
  [`docs/framework.md`](docs/framework.md) says how to write one.

### Changed

- **Every feature is a module of one framework.** Fair play, world memory, the reflexes and the rest are on one list
  (`src/agent/modules.js`) and attach through a kernel, at points made for them, where each put its own functions in
  place of the bot's and the agent's before. Settings, commands and what the bot has saved stay as they were. A module
  whose setting is on and that fails to set up now stops the agent with its name in the error.
- **For code built on this fork: the old ways to attach are gone.** `registerCommand`,
  `setWorldQueries`, `setTravelGuide`, `setLongWalk`, the links world memory was handed and the other setters beside the
  skills are replaced by registries, slots and pipelines ([`docs/framework.md`](docs/framework.md)). What a module adds to
  the commands or the modes belongs to the agent it was set up on, not to every agent of the process.
- **A stopped agent gives its modules a moment to save.** Every exit, a stop asked by the MindServer or Ctrl-C included,
  first waits up to 3 seconds for them, and the bot does nothing more meanwhile.
- **The model is offered only what the agent has.** With vision off, or under fair play, `!lookAtPlayer` and
  `!lookAtPosition` are not on its list of commands, where they stood only to answer that vision was off. And the
  examples in the prompt leave out any that use a command the agent hasn't got: the default profile's taught the model to
  call `!lookAtPlayer` with no camera.
- **The gym keeps the traces of a model that may never be trained on, apart from the rest.** It deleted them, and with
  them the best view of a fault in the bot that such a model ran into. They now go to `server_data/debug-traces/`, for
  finding faults with, where nothing that makes a training set looks. See [docs/gym.md](docs/gym.md).
- **A start no longer prints a leak warning for the bot's own modules.** Node warns at the eleventh listener of an event,
  and the bot's physics tick has more than that, every one of them taken off again when its module goes.

### Fixed

- **On Bedrock Edition a crafting table that is slow to open no longer ends the bot.** When a table, a furnace or a chest
  hadn't opened in time, as on a busy computer, the failure reached nobody and took the whole agent down with it, in the
  middle of its work. The craft or the smelt now fails with the reason, and the bot goes on. The fix is in the mineflayer
  fork (`v4.39.0-int.9`).
- **A gate the bot shut behind it stays shut.** Once through, the bot turns round to shut the gate, about a second for
  a head that turns as a player's does. A helper that opens doors for a bot standing stuck took a slow turn for that,
  and opened the gate again right after. A bot that stands to click, dig or place on its way is not stuck now.
- **A gate is also shut when the bot plans its way again right in front of it,** and when a click planned to shut it was
  refused. The click that shuts a gate is part of the route: a route planned with the gate already open and the bot not
  yet through it had none, and a refused one used it up.
- **`blocked_actions` blocks a module's commands too.** The block was applied once, before the modules added their
  commands, so `!recall`, `!explore` and the like could still be run when listed. A profile that blocks `!entities` or
  `!nearbyBlocks` no longer fails every prompt that has `$STATS`.
- **A reflex that ran out of time still tells the model.** When a threat reflex cut an action short and its own action
  then timed out (no way out of the lava, no air found), the model was not told its action had stopped, and the bot stood
  still.
- **A player's leave to hunt is used up only by a hit.** With good neighbor's `protect_animals` on, a swing refused for
  reach used up the player's `!allowHunt` too.
- **A good-neighbor word that can't be read reaches the model.** A player's `!allowBreak`, `!allowHunt` or protected area
  that failed to be read was dropped, and the bot never answered it.
- **What the MindServer page's user asks for is no player's.** The page sends chat and commands as `ADMIN` when its user
  gives no name, and a chest the bot placed or a build it kept on such a request was put down as belonging to a player of
  that name. It now has no owner.
- **`corridors` in a profile counts with fair play on too.** It did with fair play off; with it on, only the setting in
  `settings.js` was read.
- **A camera that can't start no longer stops the agent.** The reason is kept, and the look commands give it.

## [2.4.0] - 2026-12-23

A release of fixes, on both editions, for what three code reviews and long rounds of testing turned up. Conversations
end when they should: one between two bots ends for both, a bot told to stop doesn't start again by itself, and a
model's own stop no longer drops what a player asked for. A bot gets itself out of flooded hollows, snowy woods and
caves where it used to stay stuck, holds on at edges and ladders, and on Bedrock Edition sees every mob of its version and
no longer freezes while it looks for a block. Several of the bugs showed only on a busy computer, so the live tests
can now be run slowly on purpose to find such ones.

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
- **The notes of an old release can be made again when it was one of Bedrock Edition's library pins alone**
  (`v1.9.0-bedrock.1.10.2`). They are in `CHANGELOG-bedrock.md`, which is read again for a version in two parts.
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
- **A long walk no longer goes back and forth between its corridor and a trail it walked before.** Where a trail
  the bot laid ends short of something the corridor goes round, the travel guide walked the bot back to that end
  between legs, since it is nearer the goal as the crow flies, and the next leg set out round again from there: a
  trip over high ground spent six minutes so and ran out of time. Once the guide has walked the bot back to where a
  leg of the trip set out a second time, the rest of the trip keeps to the corridor.
- **A bot with no pickaxe digs its way up out of a hole, not only along.** Digging rock by hand, the last resort
  of a walk with no way out, cost a route so much a block that a step up through solid rock, which digs three,
  came to more than the pathfinder allows a step. So a bot at the bottom of a hole in rock dug level tunnels, or
  found no way at all. A block dug by hand now costs a route no more than 31, and three of them make a stair. That
  holds as well for a walk that puts ten times the price on digging, as one does that saw a way round when it set
  out: such a walk could dig no rock by hand at all.

## [2.3.0] - 2026-12-22

Hosted open models through DeepInfra, a gym that tells models apart, and answers that no longer get lost. A profile
can name any open-weight chat model DeepInfra serves. The gym has 29 scenarios where it had 12, and scores a run by
what the model did and not by what its host or the gym got wrong; a page of notes says how each model has played.
In Brain mode, what the bot had to say at the end of a job reaches the player. This release had no full live round:
nothing in how the bot moves, digs, builds or fights has changed since 2.2.0.

### Added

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

### Fixed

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

## [2.2.0] - 2026-12-22

Minecraft Java Edition 26.4, now what the bot plays by default. It knows what the ice caves can do to it:
brittle ice that gives way, icicles its own torches bring down, the frostbite and its ice balls, and Freezing.
26.3 is still played when the settings name it. A world moved from 26.3 to 26.4 is a new one to the bot's memory
unless `world_id` names the old one. In the full live round all 144 trips arrived and nobody died; 124 of 126
scenes passed. The two that failed: on Bedrock, a cut sugar cane that flew where there was no way to it, and on
Java, one crafting table the server refused, which did not come back in some 370 more placements.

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

### Changed

- **The libraries under the bot are the ones that speak Java Edition 26.4,** still from this fork's library
  forks, pinned by tag: mineflayer, the protocol, the game data, chunks and physics move up, and
  `prismarine-item` and `prismarine-windows` join them, since 26.4 changed how items and windows are sent
  ([list](docs/core-hooks.md#dependencies-pinned-to-a-branch)). They change a few things on 26.3 servers too:
  - A hit knocks the bot back, as it does a player. Since Java Edition 1.21.9 the libraries read every speed
    the server sent as next to nothing, so a bot stood where it was when hit, and saw every mob and arrow as
    standing still.
  - The bot moves again at once after a respawn or a teleport, where it waited a second and a half.
  - Placing a block or using one no longer swings the arm a second time, which reset the strength of the
    bot's next hit.
  - The light the bot reads off a block is the block's own. Sky light and block light were read in the wrong
    byte order on every Java version.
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

## [2.1.0] - 2026-12-22

Falls, mostly on Bedrock Edition. Sneaking at an edge now holds the bot there, a landing on the lip of a cliff
no longer slides off it, a jump nobody asked for is gone, and digging down no longer steps through a sulfur
cave's roof. A block placed right after a pickup goes in. And the pathfinder comes from its upstream's `master`,
which changes no walk. In the full live round every scene passed on both editions and nobody died; two trips of
142 ran out of time, one climbing out of a cave on Bedrock and one in a flooded pit on Java, both spots older
releases get stuck in too.

### Fixed

- **On Bedrock, a block placed right after picking one up is no longer refused.** A Bedrock server takes a
  placement only when the stack the bot says it holds matches its own, and a click made while a pickup was
  still adding to that stack was refused: the first block of a pillar built just after digging one down failed
  with "Server refused to place". The click now goes again once the stack stands still. The fix is in the
  mineflayer fork (since its `v4.39.0-int.2`).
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

### Changed

- **The pathfinder fork is built on PrismarineJS's `master`** (`v2.4.5-int.2`), where it was built on the
  2.4.5 release. The bot walks the same: Mindcraft-CE's patch had already carried `master`'s changes, so the
  patch here drops the parts `master` has. A fix cut from `master` can now be merged into the fork like in
  every other library fork.

## [2.0.0] - 2026-12-21

One branch now plays both editions. `main` plays Java Edition as before, and one setting,
`"minecraft_edition": "bedrock"`, makes it play Bedrock Edition; the `bedrock` branch goes away. Version numbers
become plain: one number for both editions. Five fixes come with it, four of them to Brain mode and to placing
and collecting, found while playing models in the gym. The full live round passed on both editions but for one
Bedrock scene, the first block of a pillar built right after digging one down, whose fix is a library change
in the next release.

### Changed

- **`minecraft_edition` alone switches a setup between editions.** `minecraft_version` and `port` in
  `settings.js` now come as `null`, which follows the edition: `"26.3"` and port 55916 on Java Edition, as
  before, and the server's own version (`"auto"`) and port 19132 on Bedrock Edition. A version or a port you
  set is used as it is, so a `settings.js` from an earlier release works unchanged. MindServer follows the
  edition too: its new-agent form leaves the port empty, where it showed 55916, and an agent made without a
  port gets its edition's.
- **Version numbers are plain,** one number for both editions (`2.0.0`), where a release was named with a part
  for each (`1.54.2-bedrock.1.57.2`). Earlier releases keep their names and tags.
- **A release's notes come from `CHANGELOG.md` alone,** with no "Bedrock library pins" section after them.
  `CHANGELOG-bedrock.md`, the `bedrock` branch's record of those pins, is kept here as a closed record.
- **Asking for Bedrock Edition without its libraries installed** says to run `SKIP_BUILD=1 npm install`, where
  it said to check out the `bedrock` branch.

### Removed

- **The `bedrock` branch.** It was `main` with Bedrock's defaults in `settings.js`, on the same libraries since
  1.54.2. If you were on it: switch the checkout to `main` (`git switch main`, then `git pull`) and set
  `"minecraft_edition": "bedrock"` in `settings.js`. Nothing needs installing again. Its last commit stays
  reachable under the tag `bedrock-last`.

### Fixed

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
- **The bot no longer slides down a ladder while it turns to click something.** With fair play's turning speed,
  the walk's click on a shut trapdoor over a ladder turns the head up to the hatch first, about a second, and
  the walk holds no key while a click waits: the bot slid two blocks down the ladder, out of the climb it had
  planned, and now and then ended with "No path to the goal" (on Bedrock Edition, 2 runs in 26). Hanging on a
  ladder or a vine with no key held, it now holds sneak through a turn, as a player holds on, and lets go when
  the turn ends or it starts to climb.

## [1.54.2-bedrock.1.57.2] - 2026-12-21

The Minecraft libraries move to one set for both editions: each is installed from a release tag of this fork's
own copy of it, which carries the Java and the Bedrock work together, so `main` and `bedrock` pin the same
libraries and differ only in their defaults. The bot plays the same: the full live round on the new libraries
passed on both editions, with two known Bedrock misses (a pillar step, and a `highland` trip stuck in a hollow).

### Changed

- **Both editions install the same libraries.** Each Minecraft library this fork changes is installed from a
  release tag of its `lantern-eight` fork's `integration` branch (`v<version>-int.<n>`), where before `main`
  pinned one commit for Java Edition and `bedrock` another for Bedrock, kept equal by hand. The bot plays the
  same; `main` and `bedrock` now differ only in their defaults. Each fork's `FORK.md` lists what it carries and
  its pull requests upstream, and [docs/library-forks.md](docs/library-forks.md) says how the forks are kept.
- **This fork's own library fixes moved out of `patches/`** into the forks: the climbable trapdoor fix in
  prismarine-physics. Mindcraft-CE's patches stay, made again for the new pins.
- **Install with `SKIP_BUILD=1 npm install`** on both branches, since `main` now installs the Bedrock transport
  too, whose native part needs CMake to build otherwise.

## [1.54.1-bedrock.1.57.1] - 2026-12-19

Updating a checkout to 1.54.0 removed its `server_data` folder, to put a link tracked by mistake in its place.
This release takes the link out and keeps `server_data` and the training traces out of git's way. It changes no
code the bot runs, so it has no perception bench or route round of its own: 1.54.0's are the last.

### Fixed

- **Updating to 1.54.0 removed a checkout's `server_data` folder.** 1.54.0 tracked a link named `server_data` by
  mistake, and git removed the folder, which it ignores and so counts as expendable, to put the link in its place:
  the live tests' rounds, route maps and caches went with it. The link is gone, and git ignores `server_data` and
  `training` by name, whether each is a folder or a link, so nothing can be tracked over the training traces either.
  A test fails if anything is tracked there, or if any tracked file is a link.

## [1.54.0-bedrock.1.57.0] - 2026-12-19

Mindcraft-CE's changes through its commit `8aa43f5b`: its integration of the original Mindcraft's improvements
(#236) with the review fixes offered back for it (#242), Minecraft 26.1 support (#234), fixes to tool loops and
goal retries (#241), and its refreshed guides. They come in as one design with this fork's own: one runner for
generated code, one owner for the shield, Mindcraft-CE's `goToSurface` and staircase with this fork's looking, and
Mindcraft-CE's pathfinder fixes on this fork's pathfinder. Doors, gates and trapdoors of every kind are opened on
the way, and on Bedrock a dig keeps the pace of the moment.

### Added

- **Good-neighbor rules cover the bow.** As a bow is let go, the arrow's flight is worked out from the bot's aim
  and draw; with a player or a mob left alone first in its way, the draw is put down and no arrow flies. The
  bow skills pick only mobs the bot may attack. See [docs/good-neighbor.md](docs/good-neighbor.md).
- **The fight shoots back with a bow.** With a bow and arrows, the threat reflexes' fight takes Mindcraft-CE's
  shots: an archer up out of reach or more than the bot's gear takes on, and a ghast, a blaze or a phantom, shot
  from where the bot stands instead of hidden from. It also swipes at a slime or a magma cube in reach, and puts
  a sword in hand with phantoms about and no bow. See [docs/threat-reflexes.md](docs/threat-reflexes.md#the-fight).
- **A ladder up through a shut trapdoor is climbed.** The walk clicks the hatch open from the rung under it and
  climbs on through, where it used to dig the trapdoor out of its way. On a server of 1.21 or newer the bot used
  to fall back from the top rung under an open hatch, every time: the physics' rule that an open trapdoor over a
  ladder is climbed like the ladder stopped at 1.20, and its list of trapdoors at cherry. It works on Bedrock too,
  whose oak trapdoor is plain `trapdoor` and keeps its state as `open_bit` and `direction`. See
  [patches/README.md](patches/README.md#prismarine-physics-1111).

### Changed

- **Setup and configuration are Mindcraft-CE's new guides.** `docs/setup.md`, the fork's copy of Mindcraft-CE's
  old setup guide, is gone: [docs/README.md](docs/README.md) lists the guides that replace it (getting started,
  models, profiles, running, configuration), with this fork's game versions and a pointer to Bedrock.
- **Each release's route round and perception bench result is a file of its own.** They were kept in one file
  each that grew with every release: the routes' was 745 KB. Now `tests/live/route_results/` and
  `tests/live/perception_bench_results/` hold a file named after each release, so a release adds two files, and
  the records are read in release order.
- **`!goToSurface` is Mindcraft-CE's, with this fork's looking and pit check.** It finds the ground level in the
  columns around the bot, so the top of water and the Nether's floor under its roof count, and it still looks up
  the column before it judges, waits to land, and climbs out of a pit its climb dug instead of calling it the
  surface. This fork's own column climb is gone. In a sealed cave under fair play, where all it knows of the rock
  is the roof, it climbs instead of taking the roofs' level for the ground, nor the floor of a cave two high whose
  roof it hasn't seen yet; and from the top step of its stairs, a block down in the hilltop, it steps up onto the
  top.
- **Under fair play, `!digDown` digs Mindcraft-CE's staircase.** It is the one `goToPosition` digs toward a goal
  far below, aimed the way the bot faces: water or lava it uncovers it steps aside from, closing lava off with a
  block when it has one, where this fork's own staircase stopped. This fork's staircase is gone.
- **Generated code runs through one runner.** Mindcraft-CE's code now compiles through `compile(src)`, which
  hands back the function to run; under fair play that is fair play's runner, which gives the code the fair bot
  and plain values only, and otherwise Mindcraft-CE's sandbox. Augments compile the same way.
- **With the threat reflexes on, Mindcraft-CE's combat plans are made for `aggression` alone.** Its getting
  away from mobs ran in `self_preservation`, ahead of the mob reflex, and took its turn: a skeleton was run
  from instead of hidden from. Its shots went to `self_defense`, which is the reflexes' fight and never took
  them. See [docs/threat-reflexes.md](docs/threat-reflexes.md).

### Fixed

- **On Bedrock, a dig keeps the pace of the moment.** A dig took its speed from the instant it began, so a bot at
  the bottom of a pool that bobbed off it for a tick just then broke a lid of ice five times slower, and drowned
  under it. Now the break builds up tick by tick, each at the bot's speed then, as a player's client counts it.
- **Filling a bucket picks a place it can fill from wherever it stops.** Mindcraft-CE's bucket judged a place to
  stand from its middle, but the walk there stops up to 0.3 off it, and from there the aim ran past the bucket's
  reach: about one fill in three by a pool failed under fair play. A place now counts by what holds from anywhere
  the walk may stop, and after a place that gives no aim the bot plans again from what it saw on its way (see
  [docs/core-hooks.md](docs/core-hooks.md), 77).
- **Doors, gates and trapdoors of every kind are opened on the way.** The pathfinder knew only the ones on an
  old list, so it dug through a cherry, crimson, copper or bamboo door, gate or hatch, and every oak one on
  Bedrock, where it would have clicked it open. On Bedrock it also read an open door as shut, since Bedrock keeps
  that as `open_bit`. See [patches/README.md](patches/README.md#pathfinder-245).
- **A Bedrock bot starts again.** Mindcraft-CE's reflexes on the physics tick need the tick loop, which the
  Bedrock start-up didn't run, so the agent stopped as it logged in.
- **On Bedrock, Mindcraft-CE's new skills read what a mob shows.** A lit creeper, a drawn bow, a shorn sheep, a
  lamb, an angered mob and the bot's own air were read from Java's numbered entries, which Bedrock doesn't have:
  shearing failed, and the bot never ran out of air. They are asked of the edition seam now, and a drowned
  drawing back its trident counts as about to throw on Java.
- **A bot sunk in powder snow climbs out by digging.** A walk that may not dig planned a step up out of the
  snow, which a body in it can't take, and stopped there with no path. It now plans no such step, so the walk
  that may dig is the one taken.
- **A walk digs where it must again.** Mindcraft-CE's walks first look for a way that breaks no blocks, and
  keep to that once found: a bot buried in gravel climbed out on top of the rock and could not get down, and one
  walked round a whole field of deep snow. With this fork's legs, the walk plans as before, with farmland priced
  and the good-neighbor rule keeping builds standing. The same goes for a goal far below: the legs' walk goes
  first, and Mindcraft-CE's staircase is dug only when that walk fails.
- **On Bedrock, the shield stops arrows again.** Mindcraft-CE's own watch for arrows raised and turned the
  shield as well as the threat reflexes, and each undid what the other had done. With the threat reflexes on,
  theirs is the one that raises it.
- **A box filled by hand under fair play is filled whole.** Mindcraft-CE's `fillBlocks` set blocks down the
  same order whichever side the bot stood on, and one placed near the bot hid the face the next behind it went
  against: half a box was filled. Each layer now starts with the cells farthest from the bot.
- **On Bedrock, a hurt bot eats to heal.** Mindcraft-CE's eating when hurt and not full looked for food in the
  game data's food table, which Bedrock's game data doesn't have: the bot sat at half health with bread in its
  pack. The food table is asked of the edition seam.
- **On Bedrock, putting away and sorting know every food.** What to keep on the bot and which chest group food
  goes in were read from the game data's food table, which Bedrock's doesn't have, so only a short built-in
  list counted as food there. They ask the edition seam now, as everything else that needs the table does.
- **Under fair play, a dig down toward a goal far below looks where it digs.** Mindcraft-CE's staircase read
  the block under its next step without turning to it, which only a bot that sees all round can do: through a
  player's view it stopped at once, saying lava, water or a drop was on every side. It looks down at each cell
  before it digs it or steps onto it now.
- **With fair play off, the bot fights hand to hand again.** The fight's sprint at a mob read the cells on the
  way as plain spots, which only fair play's reads took: with it off, each fight failed and began again without
  a swing, and a bot with a sword died to one skeleton. The bot's own reads take a plain spot now too.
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
  - A landing on farmland is priced in the pathfinder itself, so Mindcraft-CE's way round a field works with
    this fork's legs off too. With them on, the price of a landing is the pathfinder's (about sixty blocks of
    walking, from thirty), and a jump up onto farmland, which can't trample it, is no longer priced.
  - No dig or placement starts while a dropped path's placement is still unanswered, so two requests to the
    server don't overlap.
  - A dig that leaves water (ice over water, a waterlogged block) is finished, not aborted after five seconds,
    and a block on the path that is water by the time the bot gets there is passed by. The bot used to stop a
    block short of the goal there.
  - Mindcraft-CE's reflexes can hold the walk still while an arrow or a fireball comes, and its fight can ask
    whether the walk is about to dig or build. On this fork's pathfinder both asked for nothing: the walk
    went on under the reflex, and the fight never stood its ground before a slow way on.
- **A bot under a lid of ice waits to stand on the bottom before it breaks through.** The drowning reflex
  sinks to the bottom and digs the ice over its head, and dug anyway once it had waited 2.5 s to land. A dig's
  time is fixed as it starts, five times as long off the ground: on Bedrock, where a bot resting on the bottom
  can be counted on the ground a second late, a dig of the ice took 19 s and the bot ran out of air. It now
  waits a little longer when the dig would be that slow, and digs only one that is quick as it will be timed.
- **Stuck recovery gets its tries again.** Mindcraft-CE's own count of stuck walks ended the walk right after
  stuck recovery's first try, before it backed out or tried another way. With stuck recovery on, the count is
  left to it.
- **On Bedrock, a fight knows when its mob dies.** Mindcraft-CE counts a kill only when the bot saw the death,
  and the watch for deaths wasn't started on Bedrock: every kill was "Lost sight of pig; it may still be alive".

## [1.53.0-bedrock.1.56.0] - 2026-12-18

The first step toward training a model of your own on how this agent plays. Every run of a bot is recorded in a
form a program can train from, and a gym plays small scenarios with a model as the whole agent and checks each
one. Two fixes came out of building them: the `vllm` provider starts again, and on Bedrock the bot crafts stone
tools and a furnace.

### Added

- **Training traces**, on by default (`training` in `settings.js`). Each run of a bot records every model request as the
  model was given it, every reply as it came back, and what happened in the game around them (tool results,
  the Brain's directives and how they ended, goals, deaths, chat) under `training/<name>/`, in files
  made for a program to read. A run notes whether its model endpoints' replies may be used to train another
  model, by rules you set; nothing is allowed until a rule says so. API keys are never written, nothing is sent
  anywhere, and a recording that fails never stops the bot. See [docs/training-traces.md](docs/training-traces.md).
- **The gym** (`node tests/live/gym.js`, [docs/gym.md](docs/gym.md)): a model plays a set of small scenarios as the
  whole agent on a throwaway server, a program checks each one, and the round is a table of how many passed, how
  long they took and what they cost. Each run is recorded as a training trace with its verdict beside it.
  Without a profile it plays recorded replies and costs nothing.

### Fixed

- The `vllm` provider starts again. It gave its client an empty API key, which the client takes for none and
  refuses, so a profile naming a `vllm` model stopped the agent as it loaded.
- On Bedrock, the bot crafts what takes any stone of a kind: stone tools, a furnace and a brewing stand, from
  cobblestone, cobbled deepslate or blackstone. A Bedrock server writes such an ingredient as a tag, and the bot
  took a tag's items to be those with the tag's word in their name, which fits planks and no stone. It said it
  lacked the resources while holding them. The same held for what takes any wooden slab (a composter, a barrel,
  a lectern), soul sand or soul soil (a soul torch, a soul campfire), either mushroom (a stew) and a metal nugget
  (a name tag). And a bot holding leggings and no egg is no longer taken to have an egg.

## [1.52.2-bedrock.1.55.0] - 2026-12-17

Bedrock Edition 1.26.70, the version of Mojang's current Bedrock servers, and its 1.26.71 hotfix, which a bot
speaking 1.26.60 could not join. Built on the same Mindcraft-CE commit as 1.52.2-bedrock.1.54.2.

### Changed

- Bedrock Edition 1.26.70, the version of Mojang's current Bedrock servers, and its 1.26.71 hotfix. The bot
  speaks 1.26.70 on the `bedrock` branch, whose pins say what that takes; `minecraft-data` moves to 3.120.0
  for its game data, still with the 26.3 work and this fork's data fixes merged in. A 1.26.70 server refuses a
  client that speaks 1.26.60, so the bot could not join one before. The Bedrock unit tests read 1.26.70's data,
  and the Bedrock live tests run on a 1.26.71 server.
- Under ice, Bedrock's daylight dims by 1, not 3: 1.26.70 changed how much light ice and frosted ice take, and
  the daylight the bot works out from the blocks follows the game data.

## [1.52.2-bedrock.1.54.2] - 2026-12-17

Mindcraft-CE's changes through its commit `0192aebd`, which merged world memory and every fix this fork offered.
World memory's review fixes and its reviewed wiring with fair play come back here, as does crafting that finds the
best mix of recipes sharing an ingredient, with Mindcraft-CE's own fixes for Gemini, Claude and fair play's searches.

### Changed

- World memory is installed before fair play, and fair play sees with memory's perception, as Mindcraft-CE took
  world memory (its #225). A profile's own `world_memory` now turns memory on or off for that bot, as its
  `fair_play` already did. Fair play's sentence on an empty-handed search follows the line that searched, so the
  changes the bot noticed on the way keep lines of their own after it.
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

## [1.52.1-bedrock.1.54.1] - 2026-12-15

Fixes from the review of 1.52.0. Good neighbor's gate closing keeps to the walk's own click, the bot's real reach and
living things in the way; the loop check in model-written code can no longer stop the agent from a listener left
behind; one-time notes are not spent on resumed actions; and a camera that fails to load says why.

### Fixed

- Good neighbor's gate closing (`close_gates`): a walk stopped between opening a gate and shutting it no longer
  leaves its shutting click waiting, which passed over a later click on that gate, such as a skill asked to open
  it, and still reported it done. An item, an orb or an arrow lying in a gate no longer holds it open, and a mob
  standing in one no longer stops the walk at every route the pathfinder hands over. A gate opened earlier is
  shut only from within reach of the bot's eyes, measured up and down too: from a cellar below it the click went
  out of reach, and the gate was let go as if shut.
- The stop check at the top of every loop in model-written code returns from the function the loop is in, as the
  check after each statement does, instead of throwing. A loop in a listener or a timer that the code left behind
  runs after the action, while the stop flag still reads true, and the error it threw there reached no one and
  stopped the agent. Stopped code that returns is reported as stopped, not as finished.
- A camera or browser view that fails to load is said to be missing its optional packages only when one of them
  is what's missing. A native build made for another Node, or an error in the camera's code, is reported as the
  load failure it is, with its cause, instead of advice to reinstall.
- A note said once (a furnace that should be done, a change world memory noticed, what "not found" means under
  fair play) is no longer used up on an action run again from idle, such as a resumed `!followPlayer`, whose
  result the model never reads.

## [1.52.0-bedrock.1.54.0] - 2026-12-15

A smaller footprint and steadier actions. A bot loads only the model providers and the camera it uses, model-written
code has a time limit it can't run past, and notes, history and world memory survive a stop. Good neighbor shuts
the gates it opens, `craftRecipe` makes up a count from an item's other recipes, and walks keep digging while
their route is searched and no longer bridge from a ladder or a vine.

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

- A note for the model (a furnace that should be done, a change world memory noticed, what "not found" means
  under fair play) is no longer lost on the result of a mode's action, which the model never reads. It waits for
  the next result of an action the model asked for.
- Threat reflexes keep the bot from looking an enderman in the eye from a real start on. The guard went on only
  when the reflexes were installed after the bot had its look, which a real start never did.
- An agent stopped from the MindServer, or by SIGTERM, saves its conversation history before it exits, as it
  does when its connection ends, and is not taken for crashed.
- World memory saves what the bot remembers when the agent exits. Only the timed saves, a minute apart, ran
  before, so up to a minute of memory was lost at each stop.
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

## [1.51.0-bedrock.1.53.0] - 2026-12-15

Good-neighbor rules grow from other players' builds to players themselves, animals, chests and hazards. The bot
never attacks another player, leaves alone a mob that is plainly someone's, keeps lava, fire and TNT away from
what is someone's, and on its own idea uses only the chests that are its to use. A player can mark a protected
area and a loot chest from the chat. Routes dug up under a pond, a lake or ground full of flooded caves get past
the water that breaks in.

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
- Good-neighbor rules refuse a dig of someone's block on a bot started the usual way. The refusal was put on the
  bot before it had its `dig`, so it never took: routes left builds alone, but a command or model-written code
  that dug one was not refused ([docs/good-neighbor.md](docs/good-neighbor.md)).
- A way the bot walked before is no longer joined inside a place its routes pay to enter, when that place is
  priced the same all through, as a protected area is. A remembered way that started inside one and led out
  went up in price nowhere along itself, so the bot walked in to get onto it. The walk onto the way now counts
  ([docs/world-memory.md](docs/world-memory.md)).

## [1.50.2-bedrock.1.52.2] - 2026-12-14

Fixes to building and to routes on both editions. The building tools speak Java's block states on Bedrock, beds and
stairs included, and say when a block they report is one the bot only remembers. A route digging a staircase down
to a deep goal goes on down it, a block clicked to place goes out only with that block in hand, and a remembered
way is not given up at its last step. On `bedrock` this release also brings the Bedrock bot's walking and
sprinting into step with the server's (`CHANGELOG-bedrock.md`).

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

## [1.50.1-bedrock.1.52.1] - 2026-12-13

A test 1.50.0 brought from Mindcraft-CE, of placing with a bucket, failed on `bedrock`: it asked for a Java version
with that branch's Bedrock settings. It now loads Java's game data on either branch, as the other tests do. The
bot does nothing differently.

## [1.50.0-bedrock.1.52.0] - 2026-12-13

Mindcraft-CE's changes through its commit `4b19b552`, made to fit this fork: its review of this fork's fair play
and prompt layout, which this fork takes back, its fixes to the building tools and native vision, skill docs
picked without embeddings, and a self-prompt loop that stops cleanly.

### Changed

- The message after the conversation that holds what changes from turn to turn is in sections, each under its own
  heading: the examples, the code docs, the memory summary, then the live state last. Only the live state says it
  takes precedence: the summary is older than the conversation before it, and the examples are made up, so the
  model no longer reads either as the newest news, and the message never ends on an example's answer. As
  Mindcraft-CE took this fork's layout (its #221) ([docs/prompt-caching.md](docs/prompt-caching.md)).
- `mobs_through_walls` in a custom fair play makes only living mobs known through walls, not dropped items,
  arrows, boats or armor stands ([docs/fair-play.md](docs/fair-play.md)). As Mindcraft-CE merged fair play (its
  #190).
- A bot whose model can't make embeddings picks the skill docs it is shown by the words they share with the
  request. It was shown none: the word match ran over the list of embedded docs, which stayed empty. Gemini's
  embeddings work too. From Mindcraft-CE (its #220).
- A self-prompt loop that is stopped or paused finishes its turn before another starts, and an interrupt meant
  for a loop that has already ended no longer cuts short the action after it. From Mindcraft-CE (its #219).

### Fixed

From Mindcraft-CE's fixes to the building tools and native vision (its #216):

- `walkToCoordinates` counts a walk onto a block a little lower than full (a dirt path, farmland, soul sand, mud,
  a chest) as reaching the floor above it, instead of reporting the way as blocked.
- `placeBlockAt` takes a wall sign, torch, banner, head or coral fan as the block asked for, takes items that
  place a block of another name (redstone), sets and checks both halves of a door or bed, and reports a bucket of
  water or lava it emptied as placed. Under fair play, a door or bed half in place whose other half's spot the bot
  hasn't seen is answered as unseen, and cheat mode sets that half as it sets the target.
- Turning on `native_vision` on a server version the camera can't draw no longer leaves the bot with no vision:
  the older look commands work as before. A screenshot a model can't take as an image is described in text by the
  same vision model the look commands use, the main model unless the profile names one.
- `inspectBlocks` takes a `minecraft:` name, `inspectBuilding` the 128 block states it documents, and the vision
  limits are checked once, out-of-range numbers clamped.

## [1.49.0-bedrock.1.51.0] - 2026-12-13

World memory tells in the log when a world has grown big enough that saving or opening it can be felt, and
modules round it ask it questions instead of reaching into its parts.

### Added

- World memory says in the log when saving a part of it written whole (the trail, things, places, change notes)
  takes over 20 ms, or opening one takes over 100 ms: a sign that a world has outgrown saving that part in one
  file. Each is said once per world and dimension while the bot runs ([docs/world-memory.md](docs/world-memory.md),
  Known Limits).

## [1.48.0-bedrock.1.50.0] - 2026-12-13

The bot leaves what it built to stay standing, as it does other players' builds, and a build it made for a
player is theirs: only they can let the bot take it down, a whole build at once with one `!allowBreak` box.

### Changed

- With good-neighbor rules on, the bot leaves what it built to stay alone, as it does other players' builds: a
  house, a wall, a chest it placed. It no longer chops logs out of its own cabin or digs through its own wall
  on a walk. The blocks the pathfinder places only to get somewhere (pillars, bridges and steps) stay free for
  it to take down again, so it can still climb back down a pillar. The action that placed a block may still
  rework it while it runs, so a build can fix a misplaced block, crafting takes back its table, and a walk it
  sends the bot on may dig out of a hut it built round itself. With world memory on, a block built by an action
  a player asked for is theirs: a refusal says whose it is, and only that player can let the bot break it with `!allowBreak`. To take
  down a whole build the bot made for them, a player can give `!allowBreak` a box of up to 32 blocks a side; a
  box over 64 blocks lets go only of what the bot built for that player
  ([docs/good-neighbor.md](docs/good-neighbor.md#what-is-protected)).

## [1.47.2-bedrock.1.49.2] - 2026-12-12

Mindcraft-CE's changes through its commit `6cfb4c40`, made to fit this fork: one prompt layout for every model,
with what changes each turn after the conversation, and the building tools and native vision under fair play.
Also fixes for the route trips its test rounds missed: a bot that stayed shut in for the rest of a trip, one
smothered by sand that fell into its head, a climb toward a goal far above taken for a dead end, and climbs out
of a hollow that stopped partway or went back the wrong way.

### Changed

- Every model gets the parts of its prompt that change from turn to turn after the conversation, as one last
  message headed `CURRENT STATE`, instead of in the system prompt: the stats, the inventory, the map's terrain
  block, the memory summary, the examples and the code docs, as far as the prompt names them. The system prompt
  and the conversation then stay the same from one request to the next, and providers that cache a repeated
  start (OpenAI, DeepSeek, Gemini, local servers) can reuse them, even when the memory summary is rewritten.
  Claude, with prompt caching on, was already sent them this way. Where they were, the system prompt has one
  note saying where they went, instead of empty tags. Mindcraft-CE moves the state this way (its #186); this
  fork does it for every part that changes, with one layout for every model
  ([docs/prompt-caching.md](docs/prompt-caching.md)).
- An Ollama thinking model whose answer is still empty after one retry gets the plain "I thought too hard" reply,
  as the other model clients give, instead of having its reasoning taken as the answer: the reasoning can name
  commands the model only weighed, and the bot would run them. Reasoning a model starts with an unfinished or
  prefilled `<think>` block is stripped too. As Mindcraft-CE merged the fix.
- A Gemini model named without its version (`google/`, or a profile that names none) is `gemini-3.5-flash`.
  `gemini-2.5-flash`, the default before, answers new API users with an error that it is no longer available.

### Fixed

- A stair placed with a facing (the `placeBlockAt` tool's `properties`) is clicked looking the way it is to face,
  from where the bot can see the side it clicks, walking round to such a spot first, as a player places one.
  It was clicked looking nowhere near the side, the bot's head turned to the facing, and the click skipped fair
  play's reach and in-view check, so a stair could go against a side behind a wall or out of reach.
- `goToSurface` climbs on out of a pit its climb dug more than a cell across, where it took the pit for the
  surface: open sky overhead, and at head height open on two sides, though only onto more of the pit. It judged
  each side alone, so the bot stood two blocks down in a hilltop and said it was out. It now takes the open
  ground at its height as far as it runs, and a pit is that ground walled in all round.
- Cutting a tall plant (sugar cane, bamboo, cactus) that gave fewer pieces than fell picks up again once a piece
  is in view, in the all-around view too, and when none is yet, walks round the plant's foot looking from each
  side. Seeing all around, it never looked again: a piece still rolling into the water beside the cane when the
  first pickup ran was left lying, in view, once it came to rest.
- A climb back out of a hollow that ends with the bot still at the bottom (stopped by something else, or out
  of time) leaves the way it came down open to its routes. That way, the one way up the bot knew, was shunned
  anyway, and its routes dug through the rock instead. And the unstuck reflex no longer stops the climb, as it
  doesn't stop the stuck ladder's rungs: the bot has stood at the bottom a while by then, and the reflex took
  it for stuck.
- A long walk whose leg went down into a hollow and onto a floor under the ground there climbs back to where the
  leg began, as from any hollow, and counts the leg as failed. It went back out to the daylight along the open
  ground it had come down, which was the hollow's own side, and every leg after began in the hollow
  ([docs/corridors.md](docs/corridors.md)).
- Sand or gravel that falls into the bot's head is dug out before the self-preservation reflex steps away from
  under it. It only stepped away, and a bot in a shaft it had dug, with no way to step, smothered.
- A walk watching for a dead end counts getting nearer on the flat, or nearer the goal's height when it has
  one, each on its own. A shaft dug straight down to the goal went nowhere on the flat, and a climb toward a
  goal far off and high up gained a block in 3D for every ten climbed: after a minute either was taken for a
  dead end and the bot left it for a longer way round.
- A bot with no pickaxe digs its way out of the sulfur caves' rock (sulfur, potent sulfur, cinnabar) by hand,
  as out of stone. Left off the rock it digs, it had no way out of a pocket of them at all.
- A walk that ends shut in or stuck names a pickaxe or blocks to build with as the way out only when the bot
  holds none. It named both to bots with pickaxes and dirt in their packs.
- A place where digging by hand found no way out is tried afresh a minute after it was given up on, from the
  bottom of the stuck ladder, as a player would try again once a block has fallen or water has flowed. Every walk
  that ended there at once restarted its five minutes, so a bot shut in there stayed shut in for the rest of
  its trip, walks ending as fast as they began.
- Native vision's `observeFrom` walks to its viewpoint as `walkToCoordinates` does, through the fork's own
  walking on a careful trip on foot, instead of a pathfinder walk of its own.
- A bot kicked or disconnected while a summary of its oldest turns is being written keeps those turns: the
  saved history has them, where they were lost. A history cleared meanwhile doesn't get the summary written
  back into it.
- The MindServer's watchdog also restarts an agent that hangs before it ever connects. An agent asked to stop
  that doesn't exit within five seconds is killed, restarts asked for close together start it once, and a stop
  asked for after a restart wins.
- A sleep stopped before the server says the bot is in bed gets the bot up when the answer comes, unless a newer
  sleep has lain down since, and only once.
- Claude's tool requests send the bot's stats once. A role prompt that names them (the RP agent's) had them
  twice in the fresh state.
- A vision request merged with the turn before it keeps its image, where the image became
  `[object Object]`, and an OpenAI-compatible server reached through `url` gets the message format it
  takes. From Kizuno18, as Mindcraft-CE merged it.
- A stopped request to Andy stops at once instead of retrying through its backoff, and Andy's reasoning is
  stripped from its answer when the reply only closes it or never does. From Kizuno18, as Mindcraft-CE
  merged it.

## [1.47.1-bedrock.1.49.1] - 2026-12-12

World memory stands by itself, so it can be offered upstream and plugged into other code: it is handed what it
uses of this fork's other features instead of importing them, and other code reaches it through one public file.
The bot remembers and walks as before. Built on Mindcraft-CE commit `2810136d`.

### Changed

- World memory stands by itself: it imports none of this fork's other features, and is handed what it uses of
  them (danger costs, whose a block or field is, who asked, how a trip may go, the travel hook) as links when it
  is installed, each optional ([docs/world-memory.md](docs/world-memory.md), "For Developers"). Other code
  uses it through `src/agent/memory/index.js`. Which world and dimension the bot is in, and the folder each
  module keeps its files in, moved to `src/agent/scope/`, as chest sorting, farming, smelting and explore use
  them too. The bot remembers and walks as before, and memory saved before loads as it was.

## [1.47.0-bedrock.1.49.0] - 2026-12-11

Mindcraft-CE's develop merged in: native vision; building tools that, under fair play, read only what the bot
knows; an opt-in to share Andy requests; and Cartography's map routing, which takes every far walk when the map is
on and hands the walk to corridors where the map ends. Under fair play the camera is off, native vision and the
older look commands alike, as it shows dark places lit. Also a route that ran the bot off a canyon rim after two
drops, and every release is now a GitHub release with these notes. Built on Mindcraft-CE commit `2810136d`.

### Added

- Native vision, off by default (`native_vision`, with `allow_vision`): tools that take a first-person picture
  from where the bot stands (`observePosition`), from a spot it walks to first (`observeFrom`), or looking at a
  player or the way they face (`observePlayer`), for a model that declares it reads images in tool results
  (Mindcraft-CE). Off under fair play: the camera draws dark caves and night as if in daylight.
- Building tools, off by default (`building_tools`): `inspectBlock`, `inspectBlocks` and `inspectBuilding` read
  block names and states, `placeBlockAt` takes a stair's `facing` and `half` and checks the result, and
  `walkToCoordinates` walks without digging, building or teleporting (Mindcraft-CE). Under fair play the
  inspection tools read only what the bot knows, and report a spot it hasn't seen as unseen. `walkToCoordinates`
  walks as every walk does here (fair legs, the trail, corridors, stuck recovery), held to a careful trip on foot.
- An opt-in to share requests to the Andy API for training (`andy_data_sharing`, off by default) (Mindcraft-CE).
- With Cartography's map on (`cartography_enabled`), every far walk is routed over the map first, waypoint by
  waypoint (`topography_routing`, `topography_handback`) (Mindcraft-CE's router). Where the map ends, or has no
  route from where the bot stands, the corridor walk carries on instead of handing the trip back. With the map
  off, far walks are planned by corridors as before.
- A walk routed over the map hands the trip back on coming to a named place the bot hasn't walked in lately, and
  keeps a bridge it crossed as a place, from world memory (Mindcraft-CE's router asked a memory nothing gave it).
- Each release is published as a GitHub release, with its section of this changelog as the notes.

### Changed

- `topography_handback` sets when a corridor walk hands the trip back too: one list of limits for a long walk,
  along a corridor or routed over the map. Its defaults are the corridor walk's, unchanged.
- While stuck recovery looks round or backs out, the `unstuck` mode (and a routed trip's own stuck watch) stands
  aside instead of taking the bot for stuck and moving it three blocks off partway through.
- Under fair play the older camera commands, `!lookAtPlayer` and `!lookAtPosition` (`allow_vision`), are off as
  native vision is: hidden from the model and refused. Their pictures show dark caves and night in daylight.

### Fixed

- A routed trip ends a leg once it has stopped getting on for 45 s, instead of 45 s after the leg began, so a long
  leg that is getting on, or a walk working its way out of a tight spot, isn't cut off.
- A routed trip hands back only for what changes on the way: low health or food, night or a player in range that
  were already so when it set out don't stop it, so the same trip sent on again goes on.
- A routed trip doesn't hand back for coming to the place it was sent to, or for one it set out beside.
- A route that drops the bot down a step or two next to it lands the step after only on ground it has looked at,
  as a step next to it does: in the air from the first drop, the bot can't stop or look again, and running down a
  slope to a canyon one ran on off the rim onto ground it had only taken to be there.

## [1.46.1-bedrock.1.48.1] - 2026-12-11

Fixes from a review of perception and fair play: mob sightings that were never forgotten, a block search that
another could upset, sounds named after the wrong thing, `open_face` sight that looked behind the bot, and a fight
that claimed a kill it never saw. Also a cave passage given up at a bend on a busy machine. Built on Mindcraft-CE
commit `dcb40660`.

### Fixed

- Perception forgets a mob it saw once the sighting is a minute old, or the moment the server stops tracking the
  mob, instead of keeping every mob it ever saw for as long as the bot stays in one dimension.
- A block search started while another was running (from a search's own test of a block) no longer leaves the first
  one reading the wrong cells for the rest of its row.
- The sounds a bot hears name the mob that made them: a pufferfish, a baby animal or a wolf's mood is heard as that
  mob, and is marked seen when the mob is in view. Sounds from no mob (the cry every hostile mob shares, a painting,
  an item frame, an armor stand, a thrown snowball) are no longer reported as if a mob had made them.
- With fair play's `sight` set to `"open_face"` and a narrowed view, a block behind the bot is no longer seen: like
  every other sight rule, it now takes only what is on screen.
- A fight to the kill (`!attack`, `attackEntity`) that loses its mob, out of range or out of view, says the bot lost
  sight of it, and stops chasing it, instead of saying it killed the mob and leaving the chase running. It
  claims a kill only for a death the bot saw.
- Exploring underground no longer gives up a passage that turns at a bend when the machine is busy: before it
  shuts a way where it has seen no room, the bot turns to face that way and waits for world memory to take in
  what it sees. It had stopped at the bend, saying every way was blocked, with the passage open beside it.

## [1.46.0-bedrock.1.48.0] - 2026-12-10

Mindcraft-CE's `develop` again, now with its Perception service (the fork's perception, offered to it), and the
map's chunks fed from a source an agent can name. Fixes for a chest that gives no answer to the first click, drops
left on a field, an enderman's gaze, sowing before the ground is farmland, a follow that lost its player, and a
block search cut short on a busy machine. Built on Mindcraft-CE commit `dcb40660`.

### Added

- Code that starts an agent can give the map its chunks from a source of its own: set `feedSource` on the agent
  before it starts (Mindcraft-CE). With fair play off on Java Edition, the map's feed takes it.

### Changed

- A chat reply the bot sends that starts with `/` goes as chat, with the slash swapped for one that looks the
  same, instead of running as a command (Mindcraft-CE).
- What the modes say in chat: a line said in the last 30 s isn't said again, even with other lines between
  (Mindcraft-CE).
- `placeBlock` builds off one of the sides it was asked for, even one that acts when clicked (with a sneak),
  before it turns to any other side (Mindcraft-CE).

### Fixed

- A block search on a busy machine always looks over the few blocks round the bot in full before its time limit can
  cut it short. On Bedrock Edition one came back empty with the block it was after in plain view, three blocks off.
- `tillAndSow` sows only once the ground has turned to farmland, and says it planted only once the crop shows. On a
  busy server the seed went onto the grass before the hoe's work showed, nothing grew, and it still said it planted.
- With threat reflexes on, the bot no longer looks an enderman in the eye just after it appears or teleports: its
  looks are kept off where each enderman stands at that moment.
- Tending a field no longer stops part way, saying the crops gave nothing, when the drops were only slow to be picked
  up: the bot fetches what lies on the cells it just cut first.
- Chest sorting clicks a chest once more when a busy server doesn't answer the first click, instead of leaving the
  chest out of the sort.
- Under fair play, the note that a search finds only what the bot has seen, and to explore, is no longer added where
  nothing was searched for: an item missing from a chest the bot opened, no free space for a table or furnace.
- Under fair play, `followPlayer` begun while the player was out of view follows the player once they are back in view,
  not the spot where they were last seen.
- A mob's sound named for what it does, like a zombie breaking a door or a villager at work, is heard as that mob's,
  and counted as seen when the mob is in view. It was heard as a made-up mob (`zombie_break`, `villager_work`).
- Using a bucket or another tool on a block seen through a doorway or a gap: on Bedrock Edition the bot could stop
  off the middle of the spot it chose, where the edge of the gap hid the block, and say a block was in the way. It now
  stands where the block is in view from anywhere it may stop.
- A block search whose condition asks where the block is (`b => b.position.y > 60`) finds the blocks in view and
  in memory that pass it. Every block of a kind the condition turned down without a place was skipped.
- `giveToPlayer` throws only once the bot stands where the stack reaches the player, and says so when it can't
  get there or the player moves off while it aims (Mindcraft-CE).
- `goToBed` says when it couldn't reach the bed, and leaves a bed that someone got into while it walked over.
  The feet of taken beds no longer crowd a free bed out of the search (Mindcraft-CE).
- Asking whether the bot can walk to a mob never plans a way that bridges or towers with the blocks it carries
  (Mindcraft-CE).
- A `minecraft_version` set in the settings is kept when the server, behind a proxy, reports another version
  (Mindcraft-CE).
- Commands and tool calls take block and item names written with the `minecraft:` namespace (Mindcraft-CE).

## [1.45.0-bedrock.1.47.0] - 2026-12-10

Mindcraft-CE's `develop` again, which has taken in most of the fixes this fork offered it. The map's recall
command is now `!mapRecall`, and the map gets a block change made just after its chunk was sent. Built on
Mindcraft-CE commit `8d038c2a`.

### Changed

- The map's command that tells what the ground was like at a spot is `!mapRecall`, as Mindcraft-CE names it now,
  so it no longer shares a name with world memory's `!recall`. A spot asked of `!recall` as `"x z"` still goes
  on to it while the map is on.

### Fixed

- A block changed less than 5 s after its chunk was sent to the map reaches the map. It was dropped before
  (Mindcraft-CE).

## [1.44.1-bedrock.1.46.1] - 2026-12-10

Housekeeping, released on its own. Nothing changes for a player. The unit tests of each module are in a folder
of their own, the working rules are in `AGENTS.md`, and a fleet round starts from a new checkout. Built on
Mindcraft-CE commit `d2b84294`, which brings this fork's own fix for an Andy key set in the environment.

### Changed

- The unit tests of each of this fork's modules sit in a folder named for it (`tests/fairplay/` for
  `src/agent/fairplay/`), and `npm test` runs every `tests/**/*.test.js`. Tests that Mindcraft-CE also has, and
  the fork's tests of code it inherited, stay in `tests/` itself.

- The working rules for agents are in `AGENTS.md`. `CLAUDE.md` imports it, for Claude Code.

### Fixed

- A fleet round (`tests/live/fleet.js`) starts from a new checkout or worktree that has no `server_data/` folder
  yet. It stopped at once there, before handing out any run.

## [1.44.0-bedrock.1.46.0] - 2026-12-10

Fixes gathered from other forks of Mindcraft and from a pass over every live scene and route on both editions.
Two new reflexes get the bot out of lava and out from under water. A Bedrock bot finishes a creeper that keeps
following it. Long walks climb back out of a hollow with no way on, stand still while a route is being worked
out instead of walking off an edge, and wait to face the way of a jump. The live scenes are one set for both
editions. Built on the same Mindcraft-CE commit as 1.43.0-bedrock.1.45.0.

### Added

- Two threat reflexes get the bot out of lava and water on its own, as a player would. `lava_safety` climbs out
  of a lava pool on the walking keys, toward the nearest cell beside it the bot can stand in, when there is no
  water bucket to put the lava out. `drowning_safety` swims for the nearest air the bot knows of when its air
  runs low while it is idle (at the first bubble under a roof), or while an action has stood still: straight to
  the surface through open water, round anything in the way, or through a lid of ice it breaks from the bottom.
  Without them a bot dropped in a deep lava pool burned where it stood, and one under a ceiling or a lid of ice
  drowned waiting for the model. Both come with `threat_reflexes`.

- On Bedrock Edition an armed bot finishes a creeper that keeps following it, as it does on Java: a sprint-hit
  and a step back until the creeper is dead, with a weapon that kills it in 4 hits. A standing order to fight
  creepers meets one that way at the first meeting. A Bedrock bot only ever left a creeper behind, sword or
  not, and the order changed nothing there.

- Live scenes for a stone pickaxe that breaks part way through collecting iron ore, where the bot stops with what
  it got and says why, and for a wall of snow blocks across a dead-end corridor, which the bot digs through by
  hand.

### Changed

- The live scenes are one set for both editions. Every script in the suite runs on a Java server by default and
  on a Bedrock one with `--edition=bedrock`, and both suites list the same 28 scripts
  (`tests/live/live_suites.js`). The scripts Bedrock had to itself are gone
  (`bedrock_smoke.js`, `bedrock_skills.js`, `bedrock_perception.js`, `bedrock_memory.js`,
  `bedrock_memory_scenarios.js`, `bedrock_fair_play.js`, `bedrock_storage.js`, `bedrock_stow.js`,
  `bedrock_smelting.js`, `bedrock_farming.js`, `bedrock_neighbor.js`, `bedrock_hazards.js`,
  `bedrock_threats.js`): each one's scenes moved into the script of the same subject, and the scenes only one
  edition ran now run on both. Mining, villagers, the stock skills and the three whole-agent scripts run on
  Bedrock for the first time. The two that measure rather than check (`bedrock_fight_arena.js`,
  `bedrock_routing_head_to_head.js`) stay as they are.

### Fixed

- A long walk that goes down into a hollow beside its way, and finds no way on there, climbs back out the way it
  came and goes round. A leg that has been 5 blocks or more under both where it began and the ground it is
  steered at for 15 seconds, without getting on, is stopped, the bot walks back to where the leg began, and its
  routes go round the spots it went through down there for three minutes. Down in a hollow every wall hides
  ground the bot has not seen, and it walked to one hoped-for way up after another: on a forest route a wide
  hollow held one Bedrock trip in three for two to four minutes, and those missed their time. It now holds a
  trip a minute and a half at most. Low ground the way leads down to, a valley floor, is no hollow. With
  `corridors`.

- A bot that digs up into the bed of a frozen pond, and has the pond run down into its shaft, breaks the ice over
  its head and climbs out. After water breaks in by a block the bot dug, it digs nothing near that block at that
  height for a minute, so as not to let more of the lake in, and that rule covered the ice too: afloat in its
  flooded shaft under a pond one block deep, the bot found no way on, and drowned there with the air one block
  of ice away.
- Two Java live scripts started on one machine in the same millisecond each get a world folder of their own.
  Both named it by the clock and ran their servers in one folder: one failed on the world's lock, and the
  other found no server on its port. It happened now and then with several fleet rounds running at once.
- A bot told to fight skeletons, or armored well enough to rush one, no longer hides from it instead now
  and then. A skeleton that aims leaves a danger zone where it stands, and the check whether the bot can
  walk to it paid that zone's price: the search took 40 times as many steps for a skeleton 10 blocks off,
  could run out of its time on a busy machine, and the skeleton then counted as out of reach. That check
  pays for no zone now, with any mob.
- On Bedrock Edition the bot no longer takes lightning for an explosion. A Bedrock server plays a bolt's
  strike with the sound of a blast, so in a thunderstorm the bot heard explosions, told the model of them,
  backed off from one that struck close and remembered a danger where it fell.
- A bot that knows of a lava cauldron uses it for fuel when the cauldron is not in front of its eyes, on
  Bedrock as on Java. A search that asks about a block's state (a furnace lit, a cauldron full of lava) now
  finds the furnaces, cauldrons and other things the bot remembers in that state when they are out of view.
  It passed over them whenever the block as it comes when placed failed the test, and on Bedrock a lava
  cauldron is the one `cauldron` block with lava in it, so a bot there with a lava farm at its shoulder
  burned its coal.
- A cow, pig, chicken, cat or wolf with a voice of its own, and a young animal, is heard as the mob it is. Minecraft
  26 files those voices as sounds of their own (`entity.cow_moody.ambient`), and fair play's hearing told the
  model of a "cow_moody" or a "baby_pig", and listed it as heard but not seen with the animal in plain view.
- On Bedrock, the bot hears a door, a trapdoor, a fence gate, a chest, a barrel, an ender chest and a shulker box
  open and shut. A Bedrock server names those sounds `door.open`, `chest.closed`, `shulkerbox.open` and the like,
  and fair play's hearing listened for other spellings, so none of them was ever heard there.
- A bot walking up to a block to dig it looks at the ground in front of it first, as it does before any other
  walk. It set off without that look, and one that had not yet seen the ground round its feet (through a player's
  screen, with world memory off) set a block down to step up on rather than take a step on that ground.
- A bot backing away from a mob that finds no way on, because the ground beside it is ground it could see and
  hasn't looked at, looks at that ground and goes on, as it does on any other walk. A walk a reflex sends had no
  such look: through a player's screen with world memory off, a bot that had stepped up onto a block it set down
  stood on its edge in front of the zombie it was fleeing.
- A bot climbing a dark notch or hollow on a mountainside no longer goes in and out of it for the rest of a
  trip. Whether the bot is underground, where ground it hasn't seen is rock, was judged from a few cells
  sampled round its head at each step, so daylight a few blocks back and below was near at one step and gone
  at the next: three blocks up the notch the bot had no route, and three blocks back it planned into the notch
  again. Daylight the bot has seen now stays near until it is more than sixteen blocks away, up a climb too,
  and a bot that has gone in past that stays underground until the light is back within twelve.
- A bot making a field turns to look at water it only remembers before it tills beside it, and plans again
  from what is there. With the water behind it gone since it last looked, it tilled and sowed by where the
  water had been, and said that water kept the field wet.
- A bot collecting a block it stands square in front of digs it, instead of giving it up as out of reach.
  mineflayer's dig could answer "Block not in view" for a block right before the bot's eyes, by a rounding
  error, and after two tries the bot left that block: it came back with fewer than it was asked for, or went
  off for one farther away. Collecting now checks that answer with a ray of its own at the block.
- `!givePlayer` tosses a stack from 2.6 to 3.6 blocks away, where it lands within reach of a player who
  stays still. It tossed from as near as 1.5 blocks, and a walk up to the player ended about 1.7 blocks off:
  from there a throw on a Java server, which lands 2.6 to 4 blocks off, went past the player two times in
  five, and the bot said the stack was still on the ground. The bot now stops farther off, and steps back
  when it is too near.
- `!entities` lists a grown villager with no job as `Unemployed L1` on Java too, where it said only `Adult`.
  A Java server sends a villager's job and level only when they differ from a new villager's, and one with
  nothing sent was taken for a villager whose job isn't known. A villager shaking its head is also no
  longer taken for one with a job for a moment: from 26.1 the count of that shake sits where a job's number
  was once looked for. Java Edition.
- A bot taking a field's harvest to its chests walks off the field round its water, and crosses the
  farmland only for a chest it can reach no other way. Its walk to a chest went across the field's water
  cell and jumped out onto the farmland, trampling a cell back to dirt.
- A farming round whose dig of a ripe crop fails (the server cuts it short) tries that crop again on its
  next pass, as it does a planting that didn't take, instead of leaving it standing ripe; one still standing
  at the end is in the round's report.
- A bot no longer walks on unsteered while its route is still being worked out. A search that takes more than
  a tick has no route to give on some ticks, and on those the walk kept whatever keys it last held: a bot going
  down a canyon's wall ran off a ledge at a sprint and fell 23 blocks to its death, and one that had backed to an
  edge to place a block walked off the edge behind it. With a goal and no route to walk, it now lets go of the
  keys and stands until it has one (the pathfinder pin has a fix of this fork's,
  PrismarineJS/mineflayer-pathfinder#445). Over 166 route trips on both editions with it there was no death,
  where there had been about one in a hundred.
- With fair play's turning speed, a bot no longer jumps the wrong way while its head is still coming round. A
  sprinting jump throws a player the way they face, whatever keys they hold, so a jump asked for just after a
  corner carried the bot off to one side: at the rim of a ravine, into it. A jump on a walk now waits, the bot
  standing, the few ticks it takes to face the way it jumps. On a forest route with a ravine across it, two
  Bedrock trips in twelve had fallen in that way; none in the next twelve.
- A bot building a pillar up out of a shaft no longer ends its walk a block up with no path when the block it
  placed under itself didn't take. The route was planned again at the top of the jump, over air, where
  there is no move; it now waits a moment for the bot to land (the pathfinder pin has a fix of this fork's,
  PrismarineJS/mineflayer-pathfinder#444).
- On Bedrock, crafting reads ingredients such as bamboo, whose item numbers are below 0, instead of taking
  them for empty cells: a bot asked for sticks twice over with bamboo and planks used the bamboo recipe and
  ran out. Recipes that make such an item are found too. Bedrock Edition.
- A bot that dies with an effect on it, such as haste or speed, no longer digs and walks as if it still had
  it after it respawns. Java Edition.
- A decision answered by OpenAI with no list of answers counts as a failed decision, as it should, instead of
  an empty one that looked like it had worked. From Kizuno18's fork.
- A bot shutting down after it lost its connection saves its conversation and exits, instead of stopping
  on the goodbye it could no longer send in chat. From lianghua1's fork.
- A bot that is kicked or loses its connection while playing saves its conversation before it exits, so a
  restarted bot with memory loading on picks up where it left off. It used to exit without saving.
- With `narrate_behavior` on, what the bot's modes say reaches chat at most once every 2 seconds, and the same
  line at most once every 30 seconds, so a reflex that keeps failing ("I'm on fire!" every 300 ms) no longer
  gets the bot kicked for spam. The behavior log still has every line. From hashtagakiaki's fork.
- A dead bot's modes wait until it has respawned. It no longer says "I'm dying!" while dead and runs off as
  soon as it is back, and the hit that killed it no longer counts as a danger in its next life. From
  hashtagakiaki's fork.
- An OpenAI-compatible endpoint (`url` set on an `openai` model) gets the stop sequence for every model but
  OpenAI's o-series and GPT-5, which refuse one. A model with a "5", "o1" or "o3" anywhere in its name
  (`qwen2.5`, `gemini-2.5-flash`) went without it and could run on past the end of its turn, and o4 models
  were sent one. From Kizuno18's and marlucool's forks.
- An Ollama thinking model that leaves its whole answer inside its reasoning no longer makes the bot reply
  with nothing. The answer is asked for once more, and if it is still empty the reasoning stands in for it
  (from the reply's `<think>` block, or from the reasoning newer Ollama versions send apart). From Kizuno18's
  fork.
- Why the bot was disconnected is logged in the server's own words, in their own case. A kick reason a newer
  server sends as NBT printed as `[object Object]`, its pieces were lost, and a connection that failed
  printed as `{}`. A login turned away with "Connection throttled" says to wait before reconnecting. From
  Raven-July's and soupscode's forks.
- An action that was stopped can no longer turn the bot's head or place a block after the next one has
  started, as it already couldn't dig or click. From Raven-July's fork.
- An NPC bot working toward its goals takes one step at a time. Two idle moments close together could start
  two steps at once, which fought over the bot. From Kizuno18's fork.
- self_defense and cowardice no longer take endermen and zombified piglins for enemies, so the bot doesn't
  start a fight with a neutral mob, or a whole group of them. Copper golems, the allay, fish and tadpoles,
  which the game data on some versions files with the hostile mobs, are left alone too. From Kizuno18's fork.
- On Bedrock too, self_defense and cowardice leave zombified piglins alone: Bedrock calls them `zombie_pigman`.
- On the plain-text path (`use_function_calling` off), a reply to a player is no longer thrown away when
  another message comes in while it is being written. Replies to other bots and to the bot's own prompts
  still give way to the newer message. From Kizuno18's fork.
- An agent that hangs (its connection to the MindServer drops but its process lives on) is restarted. If it
  hasn't reconnected within 60 seconds (`MINDCRAFT_AGENT_WATCHDOG_MS` changes this), the MindServer kills
  its process and it restarts as after a crash. An agent being stopped is never restarted, whatever its
  process's exit code. From Kizuno18's fork.
- The threat reflexes (`threat_reflexes`) still answer an enderman or a zombified piglin that has turned on
  someone: one in view with its arms raised counts among the hostile mobs around.
- What the threat reflexes say in chat keeps the same pace as the modes' narration: at most one line every 2
  seconds, and the same line at most once in 30, so a long fight that keeps deciding again can't get the bot
  kicked for spam. The behavior log still has every line.
- `smeltItem` says so when it has no free spot for the furnace it carries, the furnace can't be placed, or the
  furnace it placed can't be found, and smelts nothing. It crashed on the missing spot, and after a failed
  placement said it had no furnace at all.
- A block named with the game's `minecraft:` namespace, such as `minecraft:oak_log`, is found like the bare
  name, and so is an item. A block search where no name is one the game knows fails and names them. Both
  used to find nothing, which read as no such block nearby. A search for several blocks still skips a name
  the game doesn't know and finds the rest.
- `craftRecipe` waits for crafted armor to go on before it reports, so the next action doesn't start while the
  bot is still dressing. Armor that fails to go on is reported, and the craft still counts as done.
- `craftRecipe` picks, among an item's recipes, the one it can make as many times as asked, or else the one
  it can make the most times. With two bamboo and four planks, crafting sticks twice used the bamboo recipe,
  which runs once, and made one stick instead of eight.
- A bot that stands stuck while walking no longer shuts an open door, gate or trapdoor beside it, on either
  edition. The helper that opens doors in its way clicked whichever it found first, open or not, and could shut
  one on the bot.
- A stop gets a sleeping bot out of bed at once. `goToBed` waited for morning whatever happened, which on a
  server where not enough players sleep could be the whole night, and the next action started with the bot
  still lying down.
- A crafting table or a furnace the bot puts down to use goes beside it, not into the spot where it stands.
  The search for a free spot took the bot's own cell, the nearest air with ground under it, so the bot had to
  step out of the way first, and could fail there.
- `placeBlock` says so and places nothing when the bot stands on the spot and finds no way to step back from
  it. The failed walk escaped the skill as a bare "No path to the goal!" error.
- `goToBed` passes over a bed someone is already in and goes to the nearest free one, on either edition. It
  took the nearest bed of all, and the foot of a taken bed looks free, since the game marks only the head.
- `goToPlayer`, `goToNearestBlock` and `goToNearestEntity` report a walk that didn't get there as a failure.
  `goToPlayer` said "You have reached" whatever the walk did, and the other two counted any walk as a success.
  `craftRecipe` and `smeltItem` stop when they can't get to their crafting table or furnace, instead of trying
  to use it from where they stand.
- `!followPlayer` says why it can't follow: the player isn't online, or is too far away to see after the bot
  waits up to 15 seconds for them to come into view. It failed without a word, and the bot started it again
  about every second while idle. A resumable action that fails is no longer resumed.
- A player named in another case than the game's, such as "steve" for "Steve", is found. Names are unique on a
  server whatever their case; the name as written still comes first.
- A block put down against a chest, a crafting table, a furnace, a door, a bed or another block that does
  something when clicked is placed, not used: the bot sneaks for that click, as a player would, and then
  goes back to how it stood. The click opened the chest or the door and placed nothing. With a side of a
  plain block in view too, the bot builds off that instead. Both editions' names are read. A torch is never
  hung under a ceiling, where it can't go.
- A bot in a narrow corridor walks up to a bend it hasn't looked round, and looks round it, instead of stopping
  short of it with no path. A step beside the bot onto ground it can't see from where it stands, behind the
  corner of a wall, is taken on trust until the ground comes into sight; ground it could see and hasn't looked at
  it looks at when there is no other way, and it never steps onto such ground without looking first.
- Filling a bucket, or using any tool on a block, walks to a spot the block can be reached and seen from, with
  the bot's feet and head out of any liquid. The bot walked to within two blocks of the block instead, straight
  into the pool it was filling from, or against a wall between them, and gave up or fell in.
- A bot stopped while it backs off from a creeper, or while it turns to hit one, no longer crashes. The turn it
  was in the middle of failed when the action stopped, and nothing was waiting on it, which ended the bot's
  process.
- A bot on top of a pillar it built no longer builds on up into the sky. Near the bot, a cell it has never seen
  over open air it has seen below is taken for more air, not for ground to stand on: each look beside the
  pillar's top found air, and the route moved to the unseen cells a level higher, so the bot built higher and
  higher until its blocks ran out and it fell.

## [1.43.5-bedrock.1.45.5] - 2026-12-08

A fix to a live test, released on its own. Nothing changes for a player. Built on the same Mindcraft-CE commit
as 1.43.0-bedrock.1.45.0.

### Fixed

- The look-first live scene's tilling step puts water beside the strip it tills. Dry farmland with nothing
  planted turns back to dirt, and on a Bedrock server that can come within a few ticks of the hoe, before the
  seeds land, so the step failed about one run in four on some machines.

## [1.43.4-bedrock.1.45.4] - 2026-12-08

A bot climbing down a column of vines no longer falls past it. On Bedrock, released with this version's pins,
a bot no longer wedges partway up a ladder either (see `CHANGELOG-bedrock.md` on the `bedrock` branch). Built
on the same Mindcraft-CE commit as 1.43.0-bedrock.1.45.0.

### Fixed

- A bot climbing down a column of vines from the top of a trunk or a cliff walks to the edge and creeps off it,
  steering to come to rest near the wall the vines hang on. Sprinting to the edge, or still heading for the
  middle while it drifted past it, it carried on past the column, one block wide, and fell the whole way down.
  The pinned pathfinder (`lantern-eight/mineflayer-pathfinder`, now at `71aa528`) has the fix, added to
  PrismarineJS/mineflayer-pathfinder#442.

## [1.43.3-bedrock.1.45.3] - 2026-12-08

What the bot says in chat can no longer run a slash command partway through a message, with fair play or
without. Built on the same Mindcraft-CE commit as 1.43.0-bedrock.1.45.0.

### Fixed

- A reply longer than one chat message no longer runs a slash command partway through. mineflayer sends long
  chat in pieces, and a piece that happened to start with `/` (or, on Java before 1.19, with spaces and then
  `/`) went to the server as a command. That slash is now swapped for one that looks the same (`∕`).
- Fair play's chat guard checks every piece a message is sent in. A slash command on a later line of a message
  no longer gets through: the whole message is dropped. A `/` where a long message is cut is sent as chat, made
  plain the same way. A command with spaces in front of it is a command too. The guard also takes formatting
  codes (`§`) and control characters out of what the bot says, so the server doesn't kick it for them.

## [1.43.2-bedrock.1.45.2] - 2026-12-07

What the bot has seen and heard, and the planning of routes over it, are modules of their own, so world memory,
corridors and the rest build on them without fair play. The bot sees, hears and walks as before. Built on the
same Mindcraft-CE commit as 1.43.0-bedrock.1.45.0.

### Changed

- What the bot has seen and heard is a module of its own, perception (`src/agent/perception/`,
  [docs/perception.md](docs/perception.md)), which fair play, world memory and corridors build on. The bot
  sees and hears as before. World memory and corridors no longer read fair play's settings to run with fair
  play off, and a search cut short by its time budget is logged under `[perception]`.
- Route planning over what the bot has seen is a module of its own too (`src/agent/legs/`,
  [docs/route-planning.md](docs/route-planning.md)), where its part of the fair-play guide has moved. Routes
  are planned as before.

## [1.43.1-bedrock.1.45.1] - 2026-12-07

A module's command that loses its name to another command is now named in a warning. Built on the same
Mindcraft-CE commit as 1.43.0-bedrock.1.45.0.

### Fixed

- A module's command whose name is already taken by another command now logs a warning naming it, instead of
  going missing without a sign. Adding the same command twice stays quiet.

## [1.43.0-bedrock.1.45.0] - 2026-12-07

Mindcraft-CE's `develop` comes in, with Cartography's map service (`cartography_enabled`, off by default): a terrain
block in the prompt and map commands. Under fair play the map is told only what world memory holds, never the
chunks the server sent. World memory and corridors no longer need fair play: each runs from its own setting, and
memory still records only what was in view. Built on Mindcraft-CE commit `9da32467`.

### Added

- From Mindcraft-CE's `develop`: **Cartography**, an optional map service (`cartography_enabled`, off by
  default). The bot sends it the land it loads, and gets a terrain block in its prompt (`$TOPOGRAPHY`) and map
  commands (`!topography`, `!overview`, `!flatAreas`, `!shoreline`, `!landforms`, `!area_composition`,
  `!bridgeSpan`, `!recall`). It needs the service running beside the bot; see its README. With world memory on,
  memory keeps the name `!recall`, and a spot asked of it as `"x z"` is passed on to the map's.
- **Under fair play the map is fed from world memory:** what the bot has seen, sent when memory changes, never the
  chunks the server sent, which hold what is underground and behind walls. With world memory off nothing is sent.
  With fair play off the map gets Mindcraft-CE's feed on Java Edition. On Bedrock Edition, whose chunks that feed
  can't read, the map is fed from world memory either way. See `docs/world-memory.md`, "The Map".
- From Mindcraft-CE's `develop`: the Andy API's anonymous limits, a warning at startup for an Andy profile with
  no key, and one chat line when the limit is reached; a Claude model's default output limit that fits older
  models (8,192 tokens on Claude 3.5, 4,096 on Claude 3); and a hand-over in `!givePlayer` that stands where a
  thrown stack lands at the player's feet, and counts what the player picked up.
- `tests/live/routing_model.js` walks the routes with a model at the wheel: the bot is told in chat where to go,
  as a player would, and the trip records whether it got there and what the model's tokens cost. `fleet.js`
  runs it with `--driver=model --model=<model>`, and with `--code-java=<ref>` runs another checkout's code, such
  as plain Mindcraft-CE, on the same routes.

### Changed

- **World memory works with fair play off.** `world_memory` turns it on by itself: the bot remembers what it has
  seen, recalls it, and follows the ways it walked, whatever `fair_play` says. It still records only what was in
  view, never through a wall: with fair play off it looks all round the bot, and nothing else of fair play comes
  with it (searches, reach and slash commands stay the stock bot's). With fair play on, nothing changes.
- **Corridors work with fair play off.** With `corridors` on (the default), a far walk is planned on the tile map
  and walked a leg at a time, as under fair play, on legs that plan over every block the server sent. Before,
  a bot with fair play off travelled as stock Mindcraft-CE does; `corridors: false` still gives that. See
  `docs/corridors.md`, "With Fair Play Off".
- With prompt caching on, the map's terrain block goes after the conversation with the stats and inventory,
  since it is read round the bot each turn. In the system prompt it kept the whole conversation out of the
  cache whenever the map was on.

### Fixed

- An Andy API key set in the environment is used when `keys.json` still holds the `"optional"` placeholder
  from `keys.example.json`, instead of the bot going on anonymously.

## [1.42.0-bedrock.1.44.0] - 2026-12-07

Corridors: a walk to somewhere far off picks its way on a map of 16-block tiles first, then walks it a short leg
at a time, learning from the legs that fail (`corridors`). Trips say how they may get there and `!goToXZ` goes
by x and z alone (`trips`); a walk that digs spares good and nearly broken tools (`tool_care`). Routes slide down
vines, keep clear of farmland, and look at the floor of a step down; the pathfinder and physics pins take
fixes for water plants, vines, touching faces and a search started on a block just placed. Built on the same
Mindcraft-CE commit as 1.25.0-bedrock.1.27.0.

### Added

- **Corridors** (`corridors`, on by default, with fair play): a walk to somewhere far off is planned twice, as a
  person crosses country. A map of the land in 16-block tiles picks the corridor, and the bot walks along it a
  short leg at a time, each leg an ordinary walk that ends anywhere as near the goal as the tile it was steered
  at. The map knows where the bot has walked (cheap from then on, so a trip back keeps to the way out), the
  ground it has seen (from world memory: a face costs more than a slope, water more than land), the skyline it
  sees from far off (which side of a mountain is lower), and what it tried that failed. A leg that gets nowhere
  marks the crossing with a cost, so the next plan goes round it, and comes back to it only when no way is
  cheaper. Everything on the map is a price, never a wall. Before, a long walk went a stretch at a time
  straight toward the goal and learned nothing from a stretch that failed; `corridors: false` keeps that.
  `corridors_custom` turns the ground (`heights`) or the skyline (`far_view`) off. See `docs/corridors.md`.
- The routing head-to-head and `fleet.js` take `--planner=stretches`, `tiles`, `heights` or `far`, to walk the
  same routes with each way of making a long walk, and each trip records its legs that failed.
- `tests/live/round_check.js` reads a round of route trips and counts, for each route, the trips that stood
  trapped, died in a loop, dug, built, swam or failed a leg, and with `--against=` flags where the round did
  worse than another.
- Each release keeps a record of its full route round in `tests/live/route_results.json`: for each edition,
  route and leg, the trips, arrivals, times and what went wrong on the way, with the libraries and settings it
  ran on. `round_check.js --record` writes it, and `--against=release` compares a round with the last release.
- **Tool care** (`tool_care`, on by default): a walk that digs its way uses a plain tool before an enchanted one,
  while the plain one is no more than twice as slow, and never a tool's last few uses, so a Silk Touch pickaxe
  isn't spent on the stone in the way and a nearly broken one doesn't break halfway through a tunnel. See
  `docs/tool-care.md`.
- **Trips** (`trips`, on by default): `!goToXZ` goes to a place on the map by x and z alone and ends on the ground
  there, whatever its height; it and `!goToXYZ` say how the trip may get there: on foot only, digging but placing
  nothing, building but digging nothing, or any. Every walk of the trip plans that way, and with stuck recovery a
  trip told not to dig doesn't dig its way out by hand. See `docs/trips.md`.

### Changed

- A long walk along a corridor stops and hands the trip back to the model, saying why, when something changes
  on the way: the bot gets hurt or hungry, night falls with 150 blocks or more to go, the way turns out much
  longer than it looked, or another player comes near. The model decides whether to go on. Only a change since
  the trip set out counts, once a trip. `corridors_custom.hand_back: false` walks on regardless.
- A long walk's corridor follows a path, a road or a bridge someone laid where it goes the right way: the bot
  remembers seeing it, and its map counts it as cheap to cross as ground it has walked before.
- A route goes round a field rather than across it, and never drops or jumps onto farmland: a landing tramples
  farmland back to dirt and uproots its crops. Where a field is the only way, the bot still crosses it on foot.

### Fixed

- A route no longer climbs the vines on a tree trunk as a way on: a climb up vines costs about six blocks of
  walking a block. On Bedrock a bot crossing a dark oak forest climbed the vines into the leaves, found no way
  on and slid back down, again and again, for up to a minute and a half.
- A bot on top of a trunk or a cliff hung with vines it knows of climbs down them, where it found no way down
  at all (the pathfinder pin has a fix of this fork's, PrismarineJS/mineflayer-pathfinder#442).
- Gathering a tree under fair play, the drop of a log broken above the bot's head is looked for on the ground
  under it, a few blocks round, where it falls. It was looked for where the log had been, and one that fell
  and rolled two blocks aside was left behind.
- World memory keeps the blocks the bot's body passed through, by touch, as it passes. Of a quick climb up vines
  or a ladder it kept only what a look-around caught, and on the way back down the bot took the middle of the
  climb for unknown ground and dug down beside it.
- A bot building a pillar up out of a shaft no longer ends its walk partway up with no path. When the block
  placed under it showed up late, while it was still rising, a new route search began inside that block,
  where the only way on is to dig (the pathfinder pin has a fix of this fork's,
  PrismarineJS/mineflayer-pathfinder#443).
- Under fair play's narrow view, the bot looks well down on a step down, at the floor it is stepping onto.
  Its walking look never showed that floor, and underground a cell never seen counts as rock: on Bedrock a
  bot digging a stair down stepped into a hole over a deep cave and fell to its death.
- The mob reflex no longer backs away from hits it has already accounted for. A zombie that hit the bot from
  behind, then came into view and was killed, left its hits counted as something unseen, and a bot fit to
  fight backed away from nothing.
- Java: seagrass, kelp, bubble columns and waterlogged blocks count as water when a route is planned, so a walk
  through a lake bed no longer takes a plant for open air (the pathfinder pin now has
  PrismarineJS/mineflayer-pathfinder#384).
- Java: the bot no longer stalls on tight stairs. When two block faces touch, floating-point rounding could
  leave them a hair apart, and the bot slid into the face and got set back by the server (prismarine-physics
  pinned to a fork with PrismarineJS/prismarine-physics#135). A bot that holds sneak in water now sinks, as a
  player does (PrismarineJS/prismarine-physics#173).

## [1.41.0-bedrock.1.43.1] - 2026-12-06

A correction to the Bedrock docs. Built on the same Mindcraft-CE commit as 1.25.0-bedrock.1.27.0.

### Fixed

- `docs/bedrock.md` no longer lists "the bot sometimes stays dead" as a gap on Bedrock. The pinned adapter has
  answered the server's search for a place to respawn since 1.37.0-bedrock.1.39.0, and a check on a 1.26.60
  server with the death screen on now bears it out: the bot came back from all 80 deaths, by the console, by a
  fall, twice in a row and in a fight.

## [1.41.0-bedrock.1.43.0] - 2026-12-06

Stuck recovery, and caves on both editions. A walk that isn't getting anywhere tries the next thing instead of
the same thing (`stuck_recovery`): it looks round, backs out and goes round, digs, and when nothing is left says
where it is stuck. The routing head-to-head has two cave routes and six routes in a second, hillier land, on
Java and on Bedrock alike, and eight live scripts run the same scenes on both editions. Most of the rest is what
those routes and scenes turned up: water that breaks into a dig, ponds and ice, ladders and vines, snow, and
what a bot takes for rock underground. Every route is now run once at a release: on this one all 48 Java trips
arrived and came back, and 45 of 48 Bedrock trips arrived, all 45 coming back. Built on the same Mindcraft-CE
commit as 1.25.0-bedrock.1.27.0.

### Added

- Stuck recovery (`stuck_recovery`, on by default): a walk that isn't getting anywhere tries the next thing
  instead of the same thing. Stuck at a step it can't take, the bot looks round, then backs out ten blocks the
  way it came and goes round, then digs. Shut in, with no route at all, it digs its way out through plain rock
  by hand, as a player with no pickaxe does: only the rock the land is made of, never ore or anything built,
  and only on that walk. When nothing is left it ends the walk and says where it is stuck, what it tried and
  what would help, instead of failing the same way for as long as it is asked. A bot with empty hands that
  dropped into a hollow in the rock stood there for the rest of its trip. See `docs/stuck-recovery.md`.
- The routing head-to-head's two cave routes run on Bedrock too, with the same ends as on Java. The two editions
  make a seed's big caves alike and its smaller ones each their own way, so the routes' ends are floors both
  have, in one cave system both have: the climb from a deep cave to the surface keeps its ends, and the trip
  through a cave moved to ends that Bedrock's land has as well.
- `tests/live/cave_scout.js` finds cave routes in either edition's land: it saves what a box of the seeded land
  holds, lists its cave systems with the two floors of each farthest apart, says how alike two editions' boxes
  are, and lists route ends both have, joined by open cave in both.
- `tests/live/fleet.js --routes=java,bedrock` runs every route of the routing head-to-head on the editions
  named, two trips of each (`--route-runs=` for another count). A release runs them all once, to read how many
  trips arrive: the routes are a yardstick over natural land, not a check, and a trip that misses doesn't
  change how the round exits.

### Changed

- Eight live scripts run the same scenes on both editions: `narrow_view_scenarios.js`,
  `look_first_scenarios.js`, `navigator_scenarios.js`, `legs_scenarios.js`, `travel_scenarios.js`,
  `explore_scenarios.js`, `turning_scenarios.js` and `danger_scenarios.js` take `--edition=bedrock`, and the
  Bedrock suite runs them. Each scene is written once, over `tests/live/stage.js`, which holds what differs
  between the two consoles. Bedrock had three of them as scripts of its own with fewer scenes
  (`bedrock_legs.js`, `bedrock_explore.js`, `bedrock_turning.js`, now gone) and the other five not at all, so
- The routing head-to-head has six routes in a second land, from another seed and hillier than the first: high
  ground, a lake with woods, a bay, a mountain, a forest and a canyon. Nothing in the pathing was made watching
  them, so they tell whether a change helps in general or only where it was made. A run plays one land: with
  no routes named, the first land's; the second land's are asked for by name. Each land is made the first
  time its seed is played, and kept.
  most of their scenes are new there: the route planning scenes, travel back along a trail, ordinary travel
  and picking up, the player's view, looking first, danger zones, exploring round lakes, and the ladder.
- Route searches underground are quicker: whether water lies beside a block a step would dig is worked out
  once for each block, not again for every step that digs it. On the climb out of a deep cave a search
  weighs about two fifths more steps in the same time.
- With fair play on, a cave seen from outside ends where the bot's sight of it ends. A cell the bot has never
  seen, beside open space it has seen that has no daylight and a roof of natural ground, is taken for rock,
  as it is once the bot is inside. From outside it was open ground, so the unseen inside of a cave under a
  mountain was the short way through; two steps in, the same cells were rock and no way on was left. From
  that start on the peaks, where the pocket is such a cave on Java, about four in five now get across.
- With fair play on, a bot works out the way before the first step of it. The pathfinder walks the best part
  of a route it has so far while its search goes on, and that part leads wherever the search has got nearest
  the goal, whatever it costs. On a mountainside that was straight downhill, into a pocket in the rock: by
  the time the search ended with a route over the top, the bot was down a slope it couldn't climb, and no
  longer on that route. It now stands while a search has thought for less than two and a half seconds, which
  is longer than a search over open country takes; a search that runs on past that is walked as before, and
  so are searches that are started over before they can end, as deep in a cave, once they have thought that
  long between them. It stands only on the ground: on a ladder or a vine, or in water, it walks while the
  search goes on. And it doesn't stand when it is backing away from a mob, where any way away will do.
  From one start on the frozen peaks, bots that got across went from one in eight to about three in five on
  Java, and from none in twenty-four to about half on Bedrock.
- With fair play on, a bot looks up a climb. The walk looks level, so the cells over the top of a ladder or a
  vine were never seen, and a cell never seen is open ground: in a dark forest on Bedrock Edition, routes
  climbed the vines on a trunk into the leaves they hang from, the bot hit its head, slid down and climbed
  again, at one tree after another, for the rest of the trip. It now looks up at the cells a climb comes out
  through, and at the first steps off its top, when the climb is a few steps ahead and from each cell of it
  on the way up, and takes in what the look shows at once. A bot hanging on a ladder or a vine is planned
  for where it hangs, and the cell over the top of a climb counts as a landing.
- With fair play on, a drop into a hole costs a bot with nothing to get back out with much more: a drop of
  two blocks or more that ends under a roof the bot has seen, at the bottom of a pit or anywhere underground
  costs its route about forty blocks of walking on top, since the bot can't jump back up it, cut steps or
  build. Nothing to get out with is no tool that digs rock, and fewer blocks to build with than four or than
  the drop is deep. With a pickaxe or blocks in the bag a drop costs what it always did.
- With fair play on, a bot crossing country that walks into a cave turns round. A stretch of a long walk can
  lead into the mouth of a cave that lies toward the goal, since the inside it hasn't seen is open ground for
  all it knows. Once underground the walk was planned to the far goal itself and ended at the cave wall
  nearest it, where the bot stood for the rest of the trip: on high ground in the second land, both editions
  did. It now walks back to a spot it stood on in the open, sixteen blocks out, goes round the way in for a
  while, and carries on a stretch at a time. World memory follows no remembered way into a place the bot is
  going round like this, nor one that ends in it: the trail it laid going in led it straight back, from the
  mouth of the cave as from outside it. A walk that began in a cave is planned as before.
- With fair play on, a block set down on a route costs the time it takes: about five blocks of walking on top
  of the pathfinder's one. A bot with blocks in its bag built a step or a bridge wherever one saved a few
  steps, and came to the hard part of a trip with none left.

### Fixed

- With fair play on, a bot climbing a ladder steps off onto the top it leads to. Just under the lip that top is
  hidden by its own edge, so the step onto it was refused as ground the bot had not looked at, and the route
  dug its way on instead, through the block the ladder hung on: about one climb in seven. A step now counts as
  next to the bot only once its eyes are over the ground it lands on.
- A bot that digs up into a pond from below goes round it after the first hole or two, whichever way the walk
  prices its digs. A walk that would rather not dig counts every dig ten times over, and what digging near
  known water costs on top was a fixed sum, a tenth as heavy there: the bot plugged the hole, dug up again a
  block over, and opened the pond fourteen to twenty times without getting up. Such walks were the usual ones
  under a pond on Bedrock.
- For a minute after water breaks in by a block the bot dug, it digs nothing within three blocks of that hole
  at its height. That ground was priced, not closed, and a price does not hold a bot climbing out of a cave:
  its search for the far goal seldom ends, and it walks the part of a route found so far, which leads to
  wherever the search has got nearest the goal, whatever that costs. A bot plugged the hole, dug the block
  beside it within a second, and let the pond in again, three times in eight seconds; the water ran down its
  staircase and washed it back toward the cave floor. On Bedrock about one climb in four out of the deep
  cave ended that way. The ground lower down stays open to digging, so there is a way round under it.
- Rock the bot takes for rock only because it is underground is open ground again once it is not. Such rock
  was written down as the lasting rock behind a face it had seen, so it stayed, in patches, after the bot came
  up, or after daylight came in through a hole it had dug: routes threaded the open cells between the patches,
  straight up into a pond the bot had just plugged a hole into.
- A bot standing a little off the middle of its block steps back before it sets a block in the cell beside it.
  A stream running down a tunnel pushes the bot against the next cell, and a block for a step up there was
  refused by the server, the bot's side being in the way: the route asked for it again ten times and more
  before anything else was tried. The placing now walks the bot back toward the middle of its own cell first.
- The bot finds its way back to a place it walked to, by the way it walked, however that walk ended. The trail
  drops a crumb every four blocks, so a walk can end most of that past its last crumb, and a place counted as
  on the trail only within three blocks of a crumb: now and then the bot knew no way back to where it had just
  been, two blocks off through a wall, and dug through the wall. A place now counts within 5.5 blocks of a
  crumb, unless the bot turned back from that place before.
- Rock the bot took to lie behind a face no longer turns into open ground when it walks away. A tunnel seen to
  run on to the edge of sight is taken to go on past it, and that run was also started by open space the bot
  only remembered, however far past the edge: a cell was rock from near and open from far, and a route planned
  through it from far was gone when the bot came near. On the floor of a highland ravine routes came and went
  this way some twenty times in two minutes. The run now starts only from open space within sight.
- A bot at the foot of a waterfall no longer plans its way up the falls each time they are out of its sight.
  It never swims up falling water it can see, but world memory keeps water by its name alone, so falls it
  had turned away from came back as a still pool to swim up through: the route went back to them, saw them
  falling, and was planned again, over and over. On a highland trip a Bedrock bot spent two minutes at the
  bottom of one pit that way. Water seen falling is now remembered as falling until the cell is seen to hold
  something else.
- With fair play on, a step the bot keeps failing is left out of its routes wherever the bot is by then. The
  step was known by where the bot stood when it gave up, and a bot that slid back down the vines it was
  climbing stood at their foot, two blocks under the step that failed: the same route was planned again, and
  the bot went up and slid down for as long as it led that way. The step is now the route's own, from the
  cell the route took it from.
- A drop lying on top of something two blocks high is picked up from its foot. The game hands a player an item
  that lies up to half a block over their head, and the pick-up walk only ended level with a drop or one block
  under it: a cobblestone that hopped onto the boulder it was mined from had no place to be fetched from, and
  was left there. Such a drop now counts as within reach from the ground beside it.
- With fair play on, a bot no longer walks into deep snow and stands pushing against it. Snow lies in layers,
  and a body stands on top of them: eight layers are a block high, too high to step onto from bare ground or
  thin snow, and too high to jump onto up a step. The pathfinder takes every layer of snow for level ground,
  so on a snowy slope a route led straight at snow the bot couldn't get onto, and the walk gave it up as stuck
  again and again. A step that ends on snow the bot sees lying too deep for it now digs the snow off first, as
  a player clears deep snow from their way, at a small price, so a way beside it on snow it can walk onto is
  taken when there is one. A step across a corner goes between the cells on both sides of it, so none is
  taken where the snow lies that deep in both. Snow seen only at the last moment, at the top of a step above
  the bot's eye, has the route planned again before the bot walks into it.
- On Bedrock, a bot on the floor of a tall cave knows it is underground. A Bedrock server sends no light, and
  the bot went by the roofs it had seen within 24 blocks: in a cavern higher than that it took itself for
  standing in daylight and the rock it hadn't seen for open ground, and tunnelled sideways for minutes instead
  of digging its way up. The daylight in a cell is now worked out from the blocks, as the game does on the
  player's own device: straight down from the sky, then spread sideways a block dimmer each step, so the ground
  under a ledge or in a cave's mouth is lit as it is on Java. Lamps are still judged from the ones the bot has
  seen.
- A bot in a dungeon, or anything else built underground, knows it is underground. The rock it takes unseen
  cells for was the ground it touched, and on a dungeon's cobblestone floor it touched none: it took itself
  for being on the surface, walked on across country a stretch at a time, and dug a level tunnel through the
  rock for minutes instead of its way up. Touching none, it now goes by the nearest natural ground it has
  seen.
- Water a route digs into is plugged on a long climb too. The plug went only to a dig made with a route in
  hand, and on a long climb, where the route search is still running, the pathfinder drops the route at every
  block dug. A bot climbing out of a deep cave dug up into a flooded pocket near the surface, let it run down
  its staircase, and spent the rest of its time in the water; it now plugs the hole and digs round.
- Water running on from one hole is no longer taken for more holes. Under a lake's bed the water from one
  hole ran down the bot's staircase, and every cell it ran into counted as a hole of its own: the route was
  planned again for each, blocks went into running water, and the bot stood in its flooding staircase,
  plugging, until it ran out of air. A hole is now only a cell dug with no running water known beside it,
  and not just under a hole opened a moment before.
- A bot that made bone meal at a composter no longer ends up standing inside it. The bone meal pops out over
  the composter, and fetching it could take the bot up onto the composter, which is hollow: it dropped in, and
  no walk led out, so whatever it was asked next (`!boneMealField`, say) failed with every walk stopped
  by the composter's wall. It now jumps back out, as a player does, hops again when a hop comes to nothing,
  and ends the composting on the ground beside the composter, not on its rim, where the next walk could
  drop it back in.
- A bot climbs vines. The physics library keeps a list of game versions for each thing that changed between
  them, and climbing by pressing jump stopped at 26.2: on 26.3 a bot rose on a ladder or a vine only while it
  walked into a block. A ladder's own plate is one, so ladders worked. Vines have none: a route up the vines
  on a tree trunk had the bot rise against the trunk, slide down as it steered for the middle of the cell,
  and give the step up as stuck, for as long as the route led that way. The library's own branch has 26.3 in
  every list now and this fork pins it, which also brings 26.3's rules for when a fluid counts, shallow lava
  and sprinting on past a glancing collision. On Bedrock the fix is in the pinned physics branch, where the
  climb by jumping holds for the edition. A live scene climbs vines up a trunk on both editions.
- A walk down a long tunnel the bot has seen only part of no longer turns back to dig through a wall when
  its route takes more than a moment to work out. Two things closed the unseen part of the tunnel to a search
  that ran on while the bot was already walking. The pathfinder moves the last step of the route so far to
  the middle of its block, and the search goes on from that step: half a block off, the next step west or
  north looked like a jump across a gap, which is never made onto ground the bot hasn't seen. The step is now
  weighed as the cell the search chose.
- And the edge of the bot's sight, past which a tunnel is taken to go on, was measured from where the bot
  was at that moment, while what it knew dated from a few steps back: a cell just past the edge then was
  inside it now, still not seen, and so taken for hidden rock. The edge is now measured from where the bot
  stood when it last took stock.
- A walk no longer stops a few blocks short with "No path to the goal!" at a spot it could walk straight to.
  A route that takes more than a moment to work out is handed to the walk in parts while the search goes on,
  and the pathfinder moved the steps it handed over to the spots to stand on, the search's own steps among
  them. When the last of them was the goal's own cell, the goal no longer took it for the end, and the search
  ran out with no path. The walk now gets copies (a fix to the pathfinder library, offered to it).
- A route search looks at its cheapest step first. The pathfinder's list of steps to look at next skipped
  its last entry when putting itself back in order, so a search often went on from a step that was not the
  cheapest, and a route could come out dearer than the best one. This takes the fix the library has merged
  but not released.
- A bot that slips into a field's water climbs back out. Walking a field it never jumps, so that it never
  lands on the farmland, and in water the same key is the one that swims up: at the bottom of the water it
  stood for the rest of the round, every walk ending short, and the round stopped with "the crops you broke
  gave you nothing" and the crops it had cut lying where they fell. It now climbs out, and with care:
  swimming up against the rim throws the bot high enough to trample the farmland it lands on, so it creeps
  up to the first upward kick the game gives, lets go, and steps on. On Bedrock the game's own lift is higher,
  and now and then the climb costs the one cell of farmland it lands on.
- With fair play on and a view like a player's screen, a bot at a corner looks down a short way across before
  it plans a walk along it. A way two or three steps long that turned off beside the bot (the gap at the end
  of a wall between two passages) had its second step on ground the bot had walked past without looking at,
  and a step that near needs ground it has looked at, so the only route was one that dug through the wall.
- On Bedrock, a walk no longer stops at a thin layer of snow. A walk digs snow whatever is in hand, and its
  list of snow is in Java's names; Bedrock calls the thin layer `snow_layer`. Read by its own name it was no
  snow: a walk with no shovel in hand stopped at the first layer its route dug, and routes went round snow as
  they go round stone the bot has no pickaxe for.
- Picking up a drop no longer takes the bot into water beside it. A drop lying on farmland, a slab or a path
  is, in whole blocks, one below the feet of a bot standing next to it, and the pick-up walk only ended level
  with the drop or lower: beside a field's water, that was the water, and the walk out of it trampled the
  farmland. Such a drop now counts as within reach from beside it, a pick-up walk ends standing in water only
  for a drop that is in water itself, and swimming costs it more than walking round.
- With fair play on, every walk begins with the look at the ground ahead, not only a walk to a place. A walk
  to pick up a drop is sent straight to the pathfinder, and through a player's screen it began with the ground
  at the bot's feet never looked at, so its route search found no plain first step.
- With fair play on, a bot under a pond's ice breaks the ice over its head at once. Looking round under
  water it sees the ice on every side but not the piece right over it, and took that piece for a hole: it swam
  up into the ice, and only planned again, to break it, seconds of air later. A cell it hasn't seen, level with
  ice it sees beside it and over water, now counts as ice.
- A bot swimming up to a hole one block wide, such as the one it has just broken in a pond's ice, no longer
  floats under the hole's edge until its air runs out. It now keeps swimming toward the middle of the hole
  until it fits through (a fix to the pathfinder library, offered to it; Bedrock Edition had it already).
- With fair play on, a bot on the floor of a frozen pond no longer tunnels out through the pond's wall. A dig
  made from water is priced at the time it takes there, but only the first block of such a tunnel counted as
  dug from water: the rest were rock when the route was planned, though the pond runs in behind the bot as it
  digs. Priced as dry, the tunnel cost a little less than breaking the ice overhead, and a bot that took it
  ran out of air in it. The blocks a tunnel digs level with the water or below it, as far as water runs, are
  now priced as dug under water too.
- With fair play on, a bot under water no longer tries to climb out on a block it sets down beside itself. The
  pathfinder offered that step at the same price as swimming up, and when it won the tie the bot stayed on the
  bottom trying to place a block into the water until its air ran out. A swimmer's route now only swims up.
- With fair play on, a bot digging under a lake plugs a second hole it opens beside one it has just plugged.
  Water coming in within a few blocks of a hole a moment old was taken for that hole's water running on, even
  with the hole already shut: the new hole stayed open, the lake ran down the bot's staircase, and it dug on
  with its head under water until its air ran out.
- A bot following a way it walked before no longer goes a long way round, or digs under a wall, to get back
  onto it. Where a remembered way is blocked, the bot tries an ordinary path to the next spots on it, and from
  off the way, to a spot that leads on, and any path there counted, however long: with a wall put up along a
  remembered way, it trekked round the wall's far end or tunnelled under it to reach a spot a few blocks off,
  past a goal that lay straight ahead. Such a path may now be only a little longer than the stretch of the
  way it stands in for, and the path over to a spot that leads on only as long as the trip is worth;
  otherwise the trip is left to ordinary travel.
- With fair play on, a minute of work in one place is no longer taken for a dead end. The watch for a bot
  going round and round, no nearer its goal, didn't begin again when a walk reached its goal, so short walks
  about a field added up to a minute "no nearer". For the next three minutes every step there cost a route
  twenty steps more: searches ran long, and walks timed out or wandered off the way.
- A bot at the top of a ladder with a block to dig before it can step off digs it from the ladder, holding
  on. It let go to stand on the ground first, slid back down to the ladder's foot, and where its route was
  planned again there, went up and down the ladder for the rest of the walk: a bot that looks only where it
  faces takes the top of a tower it hasn't seen for one more block of it, so with fair play on this came up at
  the top of every ladder up a wall (a fix to the pathfinder library, offered to it).
- A bot buried by falling gravel or sand frees its head first: it digs the block its head is in before
  anything else, without turning, and again as more falls in. It dug the blocks beside it first, turning to
  each, while its head stayed in the gravel and it lost health; turning at a player's speed, it could run
  out of health before it was out (a fix to the pathfinder library, offered to it).
- A bot swimming under water no longer floats over a step of its route that it has risen past. It swims up
  the whole time it is in water, and a step counts as reached only within a block of it: over a step by more
  than that, it stayed there until the step was given up as stuck, three and a half seconds later. Under ice
  those were seconds of air it didn't have. Where the route goes on up, the bot now goes on from the first
  step it has yet to rise to, and where the route runs along the bottom, it sinks to it (two fixes to the
  pathfinder library, offered to it).
- With fair play on, a bot digging a staircase down no longer steps onto a spike its last dig uncovered. The
  planning rule kept routes off a spike the bot had seen, but under rock never seen there is nothing to see:
  the step's floor was taken for more rock, the dig showed a spike hanging from the very block dug, and the
  look after the dig took it for a floor. It fell away, and the bot fell 39 blocks into the cave below. The
  look after a dig now takes a spike under the step for no floor, and the route is planned again.
- A bot digging its way down no longer digs the block out from under its own feet. To get lower it steps
  aside and digs the block it stood on from there. When the route search ran on past its first moment, the
  pathfinder took the step aside off the route, the bot being right over the step after it, and the bot dug
  where it stood: on the way down to a deep cave it came through the cave's roof and fell to its death (a
  fix to the pathfinder library, offered to it).
- With fair play on and a narrowed view, a bot cutting sugar cane, bamboo or cactus picks up every piece.
  Cutting a stalk brings down what is above the cut, and those pieces fall from higher and land to any side,
  or in the water the cane grows by: out of view, one was left lying now and then. When fewer pieces reach
  the bag than fell, the bot now looks all round and picks up again.
- The mob reflex gets away from hits it can't see the cause of once, not over and over. Two such hits within
  four seconds send the bot twelve blocks off, and for as long as they were that fresh each round of the
  reflex sent it off again: a bot hit twice by arrows with nothing in view to put them down to ran three
  times in a row, over twenty blocks. The hits a retreat has answered are now spent when it ends, and only
  new ones send the bot away again.

## [1.40.0-bedrock.1.42.0] - 2026-12-04

Whole live suites spread over the fleet: `fleet.js --suite=java,bedrock` runs every live script of both editions,
both views, each in the next free slot of any machine, with the code and libraries of the round taken to each,
and its results and logs brought back. A release check that took hours one script after another takes about as
long as its longest script, and it runs on a single computer too. `java_all.js` and `bedrock_all.js` go. Test
tools only; the bot itself is unchanged. Built on the same Mindcraft-CE commit as 1.25.0-bedrock.1.27.0.

### Added

- `tests/live/fleet.js --suite=java,bedrock` runs whole live suites across the fleet's machines: every script,
  once with each view (`--views=`), is a job of its own for the next free slot, so a suite takes about as long as
  its longest script instead of hours one after another. The longest go out first, by their times in earlier
  rounds. A round with a failed scene exits 1. With no `fleet.json`, it runs on the machine it is started on,
  as many at once as its cores and memory allow (Bedrock one at a time on a server `BEDROCK_TEST_HOST` names), so
  a single computer runs the suites too. It is the release check now.
- A machine in `fleet.json` can cap its runs at once over both editions and every round (`maxRuns`), so it can
  have slots for both and run whatever is waiting without being overloaded; `--scene-cap=` caps the scenes on
  each machine, for timed scenes a crowded machine can fail.
- A live script that fails when other runs crowd the CPU can be given half or all of a machine
  (`tests/live/live_suites.js`, `SIZES`): the fleet keeps that share of the machine free while it runs, over both
  editions, and holds a machine for it until it fits. `danger_scenarios.js`, `navigator_scenarios.js`,
  `legs_scenarios.js`, `bedrock_legs.js` and `bedrock_neighbor.js` take half, and `narration_scenarios.js` all of it.
- A fleet round takes its libraries to the machines as it does the code: each edition's package files and
  patches (this checkout's for its own edition, the other edition's branch for the other, or `--libs-java=` and
  `--libs-bedrock=`), installed on a machine the first time a round asks for that set and kept for a week after
  its last use. Every machine runs the same libraries, a pin is tried by changing the package files and starting
  a round, and rounds on different pins can overlap. The round's file records each set and its pins.
- A fleet round's results and every run's whole log are kept on the machine that started it, in
  `server_data/fleet-rounds/<name>/`, and the logs are removed from the machines that ran them. Rounds and route
  maps older than 30 days are cleared away when a round starts, or with `--prune`; `--keep` keeps a round longer.
  Logs whose connection dropped, and worlds left by killed trips, are cleared from the machines after a while.

### Removed

- `tests/live/java_all.js` and `tests/live/bedrock_all.js`, which ran each suite one script after another:
  `fleet.js --suite=java,bedrock` runs the same scripts, side by side, on one machine or several.

### Fixed

- `fleet.js` reported scenes that end without a count of steps (mining, smelting, villager, agent, narration,
  storage with an agent) as failed when they passed: a scene now passes on its exit code.
  Java scenes get a port of their own for a MindServer, so two agent scenes on one machine no longer collide,
  and a scene runs with the view it was given.
- `fleet.js` never runs a script twice at once on one machine. Both views of an agent scene could run side by
  side there, sharing the bot's folder, and the first to end cleared it away under the other.
- `fleet.js` runs each job from the round's own copy of the code. The scenes that start the whole bot
  (`node main.js`: agent, narration, storage with an agent) ran each machine's own checkout of the bot instead,
  often older than the code being tested, while the scene itself was the round's.

## [1.39.0-bedrock.1.41.0] - 2026-12-04

Throwaway servers for the Bedrock live scripts: each starts a fresh flat world of its own in Docker and removes it
when it ends, as the Java scripts do, so the suites run on any machine with Docker, side by side, with no server
kept for them. Java's test servers now go with their script however it ends. Test tools only; the bot itself is
unchanged. Built on the same Mindcraft-CE commit as 1.25.0-bedrock.1.27.0.

### Changed

- The Bedrock live scripts start a throwaway Bedrock server of their own, as the Java scripts do: a fresh flat
  world in Docker for each script, on ports no other run uses, removed when the script ends. They need Docker
  and nothing else set, and can run side by side on any machine with Docker. The server program is downloaded
  once and kept in a Docker volume. `BEDROCK_TEST_HOST` still points them at a server that is already running.
- The Bedrock routing head-to-head and `routing_replay.js --edition=bedrock` start their own server on the
  seeded land too, and give each trip a new one, so they no longer need a server kept for them or a reset
  command. A Bedrock slot in `fleet.js` needs only a count of slots.
- A Java live script's server goes with it, however the script ends: it is killed when the script exits (also on
  Ctrl-C), and one left by a script killed outright is killed by the next start. Before, it kept running with its
  1 GB heap and held its port, and the next script there waited 90 s and failed with an unrelated line from the
  server's log. A port already in use now says so at once.
- `mining_scenarios.js` uses the shared jar cache like the other Java scripts, instead of unpacking the server jar
  every run.

## [1.38.0-bedrock.1.40.0] - 2026-12-04

Pictures of the routing head-to-head's trips, for both editions: each route's trips drawn over the land they
crossed, with where they stalled, fell or ended short, the height along the way, where the time went, one round
against another, close-ups of the worst moments, and a page to look round a route in, in 3D too. A replay of a
stuck spot can keep the blocks round the bot and draw them. Test tools only, and nothing is drawn unless asked
for; the bot itself is unchanged. Built on the same Mindcraft-CE commit as 1.25.0-bedrock.1.27.0.

### Added

- Pictures of the routing head-to-head's trips, drawn over the land they crossed: `tests/live/route_map.js`
  reads a round's file and draws each route's trips on a shaded map with contours, with where they stalled,
  fell, died or ended short marked; the height along the way; where the time went; one round against another;
  each trip's timeline; close-ups of the worst moments with the route that was planned there; and a page to
  look round a route in, with the trips played back over time and the land in 3D. The land is read from the
  kept world, and land a route runs past is made once and kept beside it. Nothing is drawn unless asked for.
  Machines are shown by their number in the fleet file, the same in every round, never by name unless asked,
  so the pictures and pages can be passed on as they are.
- `tests/live/fleet.js --maps` draws a round's pictures when it ends, or later for a round already run.
- A replay of a stuck spot (`tests/live/routing_replay.js`) can save its trip and draw it like a round's, with
  where the bot was every second and every route it planned. With `--snapshots` it also keeps the blocks round
  the bot wherever it got stuck or gave up, drawn beside its close-ups and turnable in 3D in its page: pictures
  of the game itself can't be taken on this game version.

## [1.37.0-bedrock.1.39.0] - 2026-12-04

Fair play's walking, for both editions: routes weigh what a player weighs (a drop, the dark, powder snow, magma,
water and ice over it), plan a good deal faster, and take a long trip a stretch at a time, measured against
Mindcraft-CE's own travel. Many ways a bot got stuck, fell, drowned or paced underground are fixed. Built on the
same Mindcraft-CE commit as 1.25.0-bedrock.1.27.0.

### Changed

- With fair play on, route searches run about four times as fast on open ground. What the bot believes of each
  cell is kept between searches until something within its sight changes, it walks a few blocks on, or a new
  plan is asked for, instead of being worked out again after every change anywhere in the loaded world and every
  look ahead. Searches that ran out of time and handed the bot half a route now finish.
- With fair play on, a step of the route that turns out wrong far ahead waits a few seconds after the last new
  plan before the route is planned again; one near the bot is planned round at once. Across a mountain's slopes
  a step far ahead went wrong about once a second, and the bot stopped for a new plan as often.
- With fair play on, a route climbs onto ground the bot has never seen only when that is much the shorter way.
  Taken for a stair, the unseen cells up a mountain's face turned out to be air one by one as the bot came near,
  and it paced the foot of the face for minutes; a player climbs where they can see the slope.
- With fair play on, a route digs up through the ground by a staircase, never straight up: what is over the
  block above the bot's head is out of sight until it is dug, and sand, gravel, lava or water there comes
  down on the bot. Building a pillar up an open shaft, and breaking the ice over water, are left as they were.
- With fair play on, the bot turns only as far as the nearest part of a block it is about to dig, as a player
  moves the crosshair just onto it, not to the block's middle. Digging a staircase up through rock, the turns
  took most of a second for each block.
- With fair play on, a route prices two things a player weighs: a drop of two blocks or more, which the bot
  can't climb back up, costs about eight blocks of walking, so a one-block step down near by is taken instead;
  and each step onto ground dark enough for hostile mobs to spawn costs more, so a lit way up to about twice
  as long is taken instead. With no other way, the bot still drops, and still walks in the dark (at night, or
  underground). On Java the light is the server's; on Bedrock, which sends none, the bot judges it from what
  it saw: a roof over the ground, and lamps near it.
- With fair play on, a route goes round powder snow, which holds nobody up, where it can, and digs through it
  where it can't, as a player does: the pathfinder took it for air and walked into it. A bot that has sunk
  into it digs its own way out.
- With fair play on, route planning is quicker where the bot has seen little, as underground: what lies under the
  ground it saw is worked out once for each column of cells instead of once for each cell.
- With fair play on, a pocket the bot goes round in for a minute without getting any nearer its goal, like a
  hollow under a mountain's face, is taken for a dead end for three minutes: steps in it cost more, and the route
  is planned again and goes round. Each search for a far goal ended in the same pocket, and bots went in and out
  of one for whole trips.
- With fair play on, a route planned again for something the bot has just seen keeps to the way it was going:
  steps on the route given up cost a quarter less, so it goes round what changed and carries on. At a mountain's
  foot, bots turned from one guessed way to another and back for minutes, and ran out of time.
- With fair play on, a walk to a goal more than 96 blocks away goes a stretch at a time: each stretch ends
  anywhere 64 blocks nearer the goal, then the next, and then the walk goes to the goal itself once it is near. A
  search for a goal hundreds of blocks off, over a mountain the bot had only seen the foot of, didn't finish in
  time, and bots spent whole trips in a hollow at its foot. A stretch ends at any spot that much nearer, not at
  one on the straight line, as a player heads that way: bots sent to a spot on a mountain's face went round
  under it and up the slope beside it for whole trips. Not underground, where a straight line is a tunnel and a
  player follows the cave.

### Fixed

- A bot with a monster in sight runs from it, or fights it, whenever it can walk to it, not only when the way
  is found within the first 40 ms of the search. Asking whether a mob can be reached read only the first slice
  of the pathfinder's search, and took a way that needed longer to find for none, though the search had 100 ms.
  The reflex that runs passed over the monster, and the bot fought one it should have fled.
- With fair play on, a bot fleeing a mob at night walks away from it again. Dark ground it had seen cost more,
  but the cells near it it hadn't seen cost nothing extra, so in the narrow view the air over its head was the
  cheap way: it built a pillar there, walked along on the unseen air at its top, and stopped a few blocks off.
  At night, unseen cells near the bot are now judged dark or lit as the ones it has seen are.
- With fair play on, a bot that breaks the ice over its head under a pond no longer plugs the hole. On Bedrock
  Edition the broken ice turns to air and then water, which was taken for water breaking in through the bot's own
  dig: it put a block back into its way out and ran out of air.
- With fair play on, a bot going round a magma floor no longer cuts its corner and gets burnt. A slantwise step
  past the corner of one costs more, as one past a berry bush already did: the bot passes over the corner of the
  ground beside its way as well as brushing the blocks there.
- Exploring underground, a side passage seen only a few blocks in round a corner is a way on. Where a stretch
  ends was looked for two blocks at a time, and when the stretch's length came out even, the mouth of the
  passage was skipped and the bot took the way for blocked.
- With fair play on, a bot that had looked over a rim and couldn't see the foot of the drop no longer paces the
  rim. Routes went off it just past the stretch it had seen it couldn't go down, and walked on along under the
  rim over the same unseen ground, to be refused again as the bot came near; on the ice of a frozen pond a bot
  went from one end of its rim to the other for the rest of a trip. Under that stretch of rim, no step lands on
  ground it hasn't seen.
- With fair play on, a bot building out over a drop looks down where its route goes down before it gets there.
  Each block it placed planned the route again, each went down a few blocks past the end of what it had built,
  never near enough to be refused, and nothing had it look: from the rim of a frozen pond's basin a bot built on
  into the open air. When the foot of that drop stays out of sight, that way down is held like a rim looked over.
- With fair play on, a bot under water with no open surface in view looks round before it swims anywhere. Under
  the ice of a pond, eyes on the goal, it took the water behind it for open air, swam back there and planned again
  as each patch of ice came into view, and was out of breath before it broke the ice over its head.
- A walk to a block buried in stone, such as ore being mined, no longer stalls once it has dug its way in. The
  pinned pathfinder kept a route search that was still running going after the path's own dig, from what it had
  worked out before the block went, until it ran out of time; it is now planned again in that case.
- With fair play on, a bot about to set off looks level along its way when the cells there are only taken for
  ground, as a player at a corner looks down the next passage before walking it. Round the corner of a U-shaped
  corridor the second arm was taken for the earth behind the wall the bot had walked beside, and the route went
  back along the first arm and dug through the wall. And in a corridor it no longer looks down at the floor under
  the walls beside it before every walk.
- With fair play and the good-neighbor rules on, ground fair legs only guess at (behind a face the bot saw) no
  longer counts as a block the bot knows is there. A guess of bedrock behind a room's wall outlived the room, and a
  tree that grew there was taken for a player's build and left standing.
- With fair play on, a bot climbing up out of a sealed cave steps out at the top of the staircase it dug. A climb
  digs a staircase now, never straight up, so the pit at the top is open on the stair's side, and the bot took it
  for no pit at all: it stood a block down in the ground, taking it for the surface.
- With fair play on, exploring looks down at the ground ahead before each leg, as travel does. With its eyes on
  the horizon after turning, every first step on open ground was refused, and the bot turned aside from a way that
  was open.
- On Java, open air the server sent no sky light for (high over the land, or round anything built up there) is lit
  by the sky, as the game's client reads it. It read as pitch dark, and fair play took a bot standing in it for
  deep underground, with everything it hadn't seen for rock: walks across an open arena found no way.
- With fair play on, a tunnel or cave the bot sees run on to the edge of its sight underground is taken to go on
  past it, about as far again, as a player takes a tunnel fading into the dark to go on. It was taken for rock
  where the bot's sight gave out: a route to the end of a long tunnel went back the way the bot came and dug
  through the wall beside it, and a walk to the far end of one found no way at all.
- With fair play on, a bot looks down at the ground of its first steps before it sets off whenever it hasn't seen
  that ground, not only when it knows nothing of it. Ground only taken to be there, behind a face seen from
  somewhere it stood before, stays so until seen; standing on such ground, the bot never glanced down, every
  plain step was refused, and walks ended at once with no route, or dug through walls instead of walking the floor.
- With fair play and world memory on, a long walk looks again for a way the bot remembers between its stretches,
  not only when it sets off. A trip back whose trail broke sets off across country, and passes within reach of
  the part of its trail that leads home only later.
- With world memory on, a bot that has lost the way it remembers heads back to it. Off the trail and short of a
  place it has stood at, it walks over to the nearest part of its trail that still leads there, from up to 96
  blocks away, counting the walk over and the way on from it, and follows it from there. Trips back whose way
  broke where the bot fell down a cliff on the way out, or stopped at a stretch it couldn't walk, set off
  straight for the goal across country instead, and spent whole trips in the hollow under a mountain forty
  blocks from the way they had come by.
- With world memory on, a stretch of a remembered way that the bot's quick check can't plan is checked once more
  with time to think, and when nothing the bot remembers stands in the way, it is avoided for ten minutes rather
  than a day. A single 200 ms check that ran out of time cut bots off from their own way back for the rest of
  the trip.
- With world memory on, a way back whose next few spots can't be reached is joined again a little further along,
  by a short path that may dig. A staircase dug up out of a cave that broke into a pond at the top was plugged
  behind the bot to keep the water out, and the plug, with the pond on it, became the only remembered way down:
  bots left that way and dug a new shaft a hundred blocks straight down. Now they dig a few steps beside the plug
  and carry on down the old stair, and say so.
- With fair play on, a route never swims up a waterfall. Down a mountain's stepped face the water runs across a
  ledge every few blocks, so a route always had ground close under its next step up: bots swam up the falls to
  a ledge twenty blocks up with no way on and stood there for minutes, or lost the stream forty blocks up and
  fell to their death.
- With fair play on Java, open ground the server sent no daylight for is taken as lit by the sky, unless the bot
  has seen a roof over it. On a mountain's open slopes at noon the server's light can read dark, and the price
  for dark ground turned steps up the slope dear one by one as they came into view, so the bot turned back.
- A bot buried in gravel or sand digs its way out instead of planning its route again at every block that falls
  back into the cell it is digging. Each new plan stopped the dig under way and could set off another way, and
  a buried bot dug at two columns by turns for twenty seconds. The pathfinder is pinned to a fix that digs again
  what falls in, as a player does until it stops falling.
- With fair play on Bedrock, a bot in the water of a frozen pond took itself for deep underground, and everything
  it hadn't seen past the pond, the open bank above the ice included, for rock: every way out dug, and it dug out
  through the pond's wall. Ice now lets the daylight through, as glass and leaves do.
- With fair play on, a route could dig down through a cave's roof onto a spike hanging under it, seen from the
  cave below. The spike hung from the dug block, so it fell, and the bot with it: fifteen blocks, and the spike
  killed it. A spike (pointed dripstone or sulfur spike) is no longer ground a step lands on.
- With fair play on, when water runs into a block the bot has just dug on its way, it puts a block back into
  the hole, leaves that block be for a minute, plans its way again, and keeps from digging near there at that
  height while it can go another way. A bot that dug up into a frozen lake it had never seen dug on along its
  own flooding tunnel, under the water, and drowned.
- With fair play on, a route no longer digs into water it can see when there is no air over the water, as
  into a pocket of water under ice: the water would run down onto the bot, and the way out is up through the
  ice, dug while swimming. Water it only remembers, such as a frozen lake it walked over, does not tell it which
  block is the last before the water, as it would not tell a player: digging a few blocks under such water
  costs more instead, so routes keep under dry ground where they can.
- The bot stopped hearing about its own digs once a route had stopped one partway, as when its path was planned
  again in the middle of a dig. World memory then took the cells it went on to dig for changes someone else
  made, good neighbor no longer used up a player's leave to break a block, and chest sorting kept a chest the
  bot had broken. The pathfinder removed every listener for the end of a dig, not only its own; it is pinned to
  a fix for that.
- A bot digging its way down could dig out the block it stood on and fall into a cave under it. When a step's
  floor turned out to be air, the pathfinder lowered the step a block further each time the route came in
  again while the search ran, until the bot was taken to be past it and went on to the next step, which began
  under its feet. The pathfinder is pinned to a fix that lowers such a step once.
- A bot that came up into water while digging its way, such as into the bottom of a frozen lake, could float
  against the ice holding jump until it drowned: its next step had a block to dig, and the dig waited for it to
  land. The pathfinder is pinned to a fix that lets go of the keys while it waits, so the bot sinks and digs.
- A bot in water under a roof, as in a pond under ice or a lake it had dug up into from below, had no way up and
  drowned: the pathfinder's ways out of water never broke a block over the head, and a dig waited for the bot to
  stand on the bottom. The pathfinder is pinned to a fix that breaks the roof as part of swimming up, dug while
  swimming from the top of the water, and climbs out over the roof's edge onto the bank beside it.
- Digging ice over water, a bot waited for the block to turn into air, which ice over water never does: it turns
  into water. Each block was taken for a failed dig five seconds after it was gone, and a bot under the ice of a
  frozen lake spent that time from its air. Mineflayer is pinned to a fix that takes a dig as done when its block
  turns into water too.
- A route searched before a block of ice broke still said to dig that cell once it had turned into water, and the
  bot tried, failed and dropped its path. The pinned pathfinder now passes by a block to dig that has turned into
  water, as it does one already gone
  ([PrismarineJS/mineflayer-pathfinder#427](https://github.com/PrismarineJS/mineflayer-pathfinder/pull/427)).
- With fair play on, a bot under a frozen lake dug a channel along under the ice rather than breaking one block
  and coming up for air: the pathfinder prices every dig as if done on dry ground, but one made with the eye in
  water takes five times as long, and twenty-five times while floating. A dig made from water is now priced at
  what it takes there.
- With fair play on, a bot that had plugged a hole water broke in by could stop its whole process: the step that
  places the plug wasn't the kind of step the pathfinder measures a route with, and a block changing near the
  route threw. The step is now one.
- With fair play on, a bot under a frozen pond swam about its floor toward walls it hadn't seen, planning again as
  each came into view, until it ran out of air: only the water just under the ice was priced as under a roof. The
  whole depth under a roof now is.
- With fair play on, a bot that had climbed out of a frozen pond dug back down the pond's wall and let the pond out
  onto itself. A dig made from out of the water, within a couple of blocks of water the bot knows of, now costs
  more, and a route goes down somewhere dry where it can.
- With fair play on, a bot buried in a gravel deposit suffocated there, or stood in the shaft it had dug with no
  way on: the pathfinder digs no block with sand or gravel over it, and in a deposit that is every block. Such a
  block is now dug at a price, so a route goes round where it can, and never one over the bot's head: it digs a
  staircase up through gravel, as a player does, opening the way beside it first so what falls lands on the step
  ahead.
- With fair play on, a bot on top of a mass of rock paced its rim for a minute: each route went down the face onto
  ground it took to lie below, was refused at the rim because the bot hadn't looked, and the next tried the
  column beside it. The bot now looks over the edge, and when it can't see the foot of the drop it keeps off
  blind drops into that stretch of rim for a minute and goes down another way.
- With fair play on, route searches underground ran about four times faster. They were often too slow to
  finish before the next replan, so a bot digging a staircase down walked partial routes and stood while it
  searched again. Fair legs keep what perception said of each cell while their believed list stands, and the
  pathfinder is pinned to a fix that keeps the best tool for each kind of block.
- With fair play on, a bot deep in a sulfur cave planned its way through rock it had never seen as if through
  air: cinnabar and sulfur, new in this game version, weren't on the list of natural ground, and the rock
  round them was taken for open space. They are now, with other natural blocks that were missing (suspicious
  sand and gravel, infested stone, magma, obsidian, amethyst, soul sand and soil, the nyliums, pale moss).
- A bot climbing out of a cave tried to place its pickaxe: while a pillar block waited for the jump to clear
  the cell, a new route took the pickaxe in hand to dig, and the waiting click went out with it. A placing
  whose hand has changed while it waited is now given up.
- With world memory on, route planning took the rock over a tunnel for open air: memory counted every cell
  above floor the bot had seen as looked through, however low its eye was, and routes dug up into gravel that
  fell back in, eighty times on one trip. Memory now keeps the height of the eye that saw a cell empty, and
  counts the air open only up to that eye over a floor seen from above, and down to it under a roof seen from
  below. A cell seen from the side, as along a tunnel, opens nothing above or below it.
- A bot sneaking at the rim of a ledge could be moved out over the drop and fall when its path was reset:
  twenty blocks in a cave. And a placement or dig that failed after its path had been reset reset the next
  path too, stopping the dig that path had begun, for minutes on a staircase out of a cave. The pinned
  pathfinder now moves a stopped bot to the middle of its block only when there is ground under it, and leaves
  alone what an old dig or placement does after its path is reset.
- A bot building a pillar up out of a cave had about one block in six refused. After a step up onto the edge of
  the next block it jumped from there, its head under the ceiling of the cell it came from, and couldn't rise
  clear of the block under it. The pathfinder is pinned to a fix that walks to the middle of the cell first.
- With fair play on, a Java bot building a pillar had blocks refused when its click went out late: the placing
  turned to the very middle of the face below at a player's turning speed, which straight down can take most of
  a second, and by then the bot had come down into the cell again. It now looks straight down while it waits
  and clicks the block under its crosshair, as a player does, once its feet are clear of the cell, including
  when it is dropping onto the cell from a step above.
- A walk could plan straight through stone the bot had no pickaxe for, be stopped at the first block ("cannot
  break stone with current tools"), and plan the same way again on every try: at the foot of a mountain, a hundred
  tries a trip. Route planning now leaves out what the walk would stop digging, and goes round it.
- A bot could walk into a wall for the rest of a trip, or drown at the bottom of a pond, after placing a block:
  the pathfinder walks back to the middle of its cell after placing from the edge, and a bot that had slipped
  off could never get there. No new goal was planned meanwhile, and nothing gave up. The pinned pathfinder now
  drops that walk back when its path is reset, and gives it up as stuck like any other step.
- After placing a block from the edge of its cell, a bot could walk backwards off the edge behind it, falling 13
  and 27 blocks on a hillside: the pathfinder backs up to the edge to place, sneaking, and once the block was
  there it let go of sneak but kept backing up, and a path planned again while it backed up kept it backing up
  under the next walk. The pinned pathfinder now stops backing up in both cases.
- On Bedrock, a bot dug under a layer of snow again and again for minutes: there snow falls into a hole dug under
  it, as sand does. With fair play on, routes no longer dig under a block that would fall in: snow on Bedrock,
  and on both editions red sand, concrete powder, anvils and the dragon egg, which the pathfinder didn't know
  fall.
- With fair play on, the bot walked straight through ripe sweet berry bushes and across magma and lit campfires
  with open ground beside them, losing health on each: the pathfinder takes them for harmless. A route now goes
  round blocks that hurt, without cutting the corner by a bush, and breaks a berry bush or wither rose in its way
  when there is no way round.
- With fair play on, routes built pillars against a thin layer of snow, and, when planned while the bot was in
  mid-jump, against the air under it. The game puts such a block somewhere else or nowhere, and on Bedrock the
  same step was planned again for minutes. A step that places a block now needs something solid to place it
  against.
- On Bedrock, a bot building a pillar to climb out of a hole had most of its blocks refused: the pathfinder
  places the block under the bot as soon as it starts to rise, while its body still fills that cell, and a
  Bedrock server won't put a block inside a player. The placing now waits until the bot's feet are clear of the
  cell, through a landing and the next jump if need be. Climbing four blocks up now gets there every time, with
  about three refusals on the way instead of about eight. The pathfinder takes the block in hand before it
  places, which on Bedrock takes a few ticks, so it often asks once the bot has landed again: such a block now
  waits for the next jump too, instead of being refused over a hundred times a trip.
- With fair play on, a bot stood at a step it couldn't make for the rest of a trip: a running jump the walk
  worked out it would miss, so it let go of the keys and waited, or a block Bedrock wouldn't let it place, nine
  hundred times. Each time the pathfinder gave up and planned again, the same step came first. A step the walk
  gave up on three times from the same spot (one miss can be bad luck) is now left out of routes for two
  minutes. On Bedrock, the head-to-head's lake is now crossed.
- With fair play on, routes up snowy slopes were full of running jumps, which the pathfinder prices at one
  block's walk however long they are, and the bot missed the ones up a block across a gap, sometimes for minutes
  on end. Those jumps are no longer planned, and every running jump costs a little more, so a route jumps only
  where it saves a real way round. On the head-to-head's mountain, every trip there and back now arrives on Java.
- With fair play on, a bot standing with its eyes on the horizon couldn't set off on a walk: it hadn't seen
  the ground at its feet, every first step needs seen ground, and the only way left was to dig straight down.
  Before a walk plans, the bot now looks down at the ground of its first steps when it hasn't seen it.
- With fair play on, a route swam into a waterfall falling down a shaft, and the water carried the bot over
  the edge. A step into falling water is now planned only with ground (or water that isn't falling) seen
  close under it.
- With fair play on, the ground the bot hadn't seen under the ground it had was open ground to its routes, so a
  tunnel cost no more than a walk: routes went down into the ground and on through it, and on Bedrock the bot
  dug itself into sandstone it couldn't dig by hand and stood there for the rest of the trip. Ground never
  seen, under natural ground the bot has seen (stone, dirt, sand and the like, not leaves, wood, ice or
  anything built), is now taken for more of that ground. On Bedrock the bot now crosses the bay and the lake
  on the routes the head-to-head measures, where before it never did.
- With fair play on, a bot walked off a ledge under an overhang and fell thirty blocks: the rock it had seen on
  top was taken to go on down under it, where there was nothing. That guess now plans only the way ahead: a
  step near the bot, a jump and a drop land only on ground it has looked at.
- With world memory on, the way back from a long trip was seldom found on the trail the bot had walked: a
  hop down of two or three blocks was kept as one way only, and almost every way there over hills had one, so
  the trail had no way back at all. Such a hop is now a ledge the way back can climb, at a price and with more
  time to find a step up (set aside quietly where there is none), and where the trail still stops joining it
  is followed as far as it goes, to the foot of the cliff, before ordinary travel takes over.
- With fair play on, the bot walked and jumped onto ground it had never seen and fell to its death: off the rim
  of a deep shaft beside it, out of its view; across a gap for ground on the far side; and down fifty blocks
  for a trickle of water on a shaft's floor, or a stream falling down its wall, which the pathfinder takes for
  water to land in. A step within three blocks of the bot, and any jump across a gap, now lands only on ground
  it has seen, and a drop of more than four blocks only into still water seen to be deep.
- With fair play on, the bot jumped across the corners of a deep shaft, and a jump that fell short fell fifty
  blocks. A jump across a gap is now planned only with a floor seen not far under the gap, as a player jumps
  only a gap they could survive missing. On a route past such a shaft, the falls stopped (none in six trips,
  against three to five before), and five trips in six crossed and came back.
- With fair play on, a route across a lake or a bay planned to walk on its floor where the bot hadn't seen it,
  taking the water it couldn't see the bottom of for ground just under the surface; the bot sank and drowned.
  Water it has never seen under water it has seen is now taken for deep water, so a way across swims at the
  surface, or goes round when that is quicker.
- A walk over snowy ground stopped at the first snow layer in its way, saying it "cannot break snow with current
  tools": without a shovel snow drops nothing, but it breaks by hand in half a second. Snow is now dug whatever
  is in hand; any other block the tool can't harvest still stops the walk, so diamond ore isn't dug away with a
  gold pickaxe. This is a fix to Mindcraft-CE's `goToPosition`, on both editions.
- With fair play on, a bot could step toward ground that had turned out to be air, and fall past where its route
  meant it to land, or walk into rock it had planned through as open ground until the pathfinder gave up on it as
  stuck. The step the bot is taking is now checked against what it sees, like the steps after it, and the route
  planned again when it can't be walked.
- With fair play on, a bot digging a staircase up out of a cave pushed against the same rock again and again: rock
  with no open face can't be seen, and route planning took it for open ground. A cell never seen, walled in by
  ground the bot saw and by no air it saw, is now taken for more of that ground.
- With fair play on, a walk underground toward a far goal was ended every few blocks with "Took to long to decide
  path": the pathfinder gives a search 5 seconds, and over what the bot has seen a search there seldom finishes.
  Under fair play a search now has 30 seconds, while the bot walks on along the best of the route found so far.
- With fair play on, a bot climbing a stair it was digging looked down at the ground ahead, as it does on any walk,
  and never saw the rock over the next step: it jumped into it again and again. On a step up it now looks level,
  as a player looks up a stair.
- A bot digging its way could be sent, once a dig was done, to a spot up inside the rock, and stand there until the
  walk gave up: while the dig went on, the pathfinder moved the step being dug a block higher each time it updated
  a route it was still searching. And it stopped and planned its route again after every block it dug. The pinned
  pathfinder now leaves the step where it is until its block is gone, and doesn't plan again for its own digs.
- With fair play on, a bot at the edge of a ledge, with only drops for a way on, stood planning no route for
  twelve minutes: it had seen the air beside its feet but not the ground two or three blocks under it, which a
  drop needs seen, and it didn't look, as it looked only at the ground level with its feet. Before a walk it now
  looks down the drops beside it, at the ground it hasn't seen.
- With fair play on, a bot swam in under the ice of a frozen lake and drowned against it, and bots wandered for
  minutes in the pockets of water inside icebergs. Each step swimming under a roof now costs about eight blocks
  of walking, so a route keeps where there is air, and the inside of an iceberg the bot hasn't seen is taken for
  more ice, as rock is.
- A bot building a pillar up a cliff had blocks refused again and again: on Java three hundred times in one spot,
  on Bedrock one block in three or four, over a hundred times a trip at the foot of the head-to-head's mountain.
  The pathfinder places as soon as the feet rise past the bottom of the cell, while the body still fills it, and
  a server won't put a block inside a player; refused, it asked again in the same jump. On Bedrock the placing
  already waited until the feet were clear, but the click goes out a few ticks later (the placing looks at the
  point it clicks and pauses first), as the bot was coming down again. On both editions the placing now goes
  ahead when the jump will have carried the feet clear by the time the click goes out, and the bot looks at that
  point while it waits.
- With fair play on, a bot in a cave planned through rock it had never seen as if through open ground: it dug in,
  found rock, and planned the same way again, for minutes. Underground, where it is dark over the bot's head and
  it sees no daylight within twelve blocks, a cell it has never seen is now taken for rock it would have to dig.
  On the surface, and in a dark hollow a few blocks from open air, it is still open ground.
- With fair play on, a bot could walk down a column of cells it had never seen beside the rim of a drop, each
  taken for ground to stand on and then stepped through, and fall: 28 blocks on one trip. Next to the bot, a step
  straight down with nothing to dig now lands only on ground it has seen, as a step down to the side already did.
- With fair play on, bots at the foot of a mountain dug into its face again and again, for whole trips: a block
  or two behind the face, the inside of the mountain, never seen, was open ground, and routes went through it as
  through a cave. A cell never seen with natural ground between it and the bot's eye is now more of that ground,
  up to eight blocks behind the face.
- With fair play on, bots walked in under the ice of a frozen lake and drowned: the water under the ice, never
  seen, was taken for ground to walk on (or, by the bank, for the bank's rock). A cell never seen under lake ice
  is now taken for water, as one under open water is.
- With fair play on, a bot in a hollow at the foot of a mountain could stand for whole trips: when it had walked
  to the end of the part of a route found so far while the search went on, the search was started over, and from
  the hollow it never finished. The search now carries on while the bot waits at the end of the part it has.
- With fair play on, the ground a bot took to be behind a mountain's face changed as it moved: from one spot a
  cell was rock, from the next, with the face no longer between, open ground again, and routes swung between the
  two. A cell taken for ground behind a face now stays so until the bot sees it.
- With fair play on, routes on Bedrock were searched about six times slower than on Java, so searches ran out of
  time where Java's finished: telling whether ground is dark, which Bedrock judges from roofs the bot saw, looked
  up the same columns again for every step. Each column's roof is now looked up once, and searches on Bedrock are
  about three times faster.
- A bot building a pillar up out of a shaft lost nearly every block it placed, about seven seconds a block
  instead of one: while the search for its route was still running, the next part of the route could begin with a
  dig, which put the pickaxe in the hand the placing was about to click with, and the path was reset. The pinned
  pathfinder now finishes a placing before it starts a dig.
- A bot under water planned only level or downward swims, so one that came up under ice or a ledge stayed down
  and could drown, and one at a steep bank had no way out onto it. The pinned pathfinder now carries the upstream
  change that plans swimming up and climbing out onto a shore.
- With fair play on, a route went right along the edge of lava, and a bot carried on a little (sliding on ice, or
  letting go of its keys when the route was planned again) went in: on Bedrock, bots crossing the ice by a lava
  flow burned. A step beside lava the bot has seen now costs about ten blocks of walking, so a route keeps a
  block away where it can.
- A bot building a pillar up out of a cave stopped to plan its route again at nearly every block: a route
  searched from lower down said to dig the cell its head was now in, and digging air failed. The pinned
  pathfinder now passes by a block to dig that is already gone
  ([PrismarineJS/mineflayer-pathfinder#427](https://github.com/PrismarineJS/mineflayer-pathfinder/pull/427)).
- With fair play on, a bot building its way up out of a cave dug into a pocket of water in the rock and stood
  there for the rest of the trip with no route: the pathfinder won't dig a block beside water, and every block
  round it was. While a route is planned, a block beside water may now be dug, as a swimming player digs on; a
  block beside lava the bot knows of still may not.
- A bot digging straight down toward a goal far below stood still between digs for most of each route search, a
  block every ten seconds or so, while the unstuck reflex pulled it back up. The pinned pathfinder now passes by
  every node of a route already reached at the bot's own spot, and the bot digs on down at about a block a second
  ([PrismarineJS/mineflayer-pathfinder#428](https://github.com/PrismarineJS/mineflayer-pathfinder/pull/428)).
- With fair play on, a bot going back down to a deep cave it had climbed out of was led by its long-walk
  stretches across the surface to the ground right over the cave, away from the shaft it knew, and dug straight
  down into the cave's roof: it fell forty blocks to its death. A goal deep in the ground, well under sea level
  and well below the bot, is no longer walked to in stretches, so the walk plans to it from where the bot is, by
  the way it knows.
- With fair play on, a bot dug straight down onto ground it couldn't see: coming back down to a deep cave, bots
  dug down from the ground over it into its roof and fell forty blocks to their death. Digging out the block
  under its own feet is now planned only onto ground the bot has seen, such as back down a pillar it built.
- With fair play on, a bot with no seen way down to a goal below it could not get there: digging straight down
  onto rock it hadn't seen is refused, since a bot did that into a cave's roof and fell. It now digs its way down
  by steps to the side, as a player does, underground or toward a goal deep in the ground, never lower than the
  goal, and looks at the floor of each step it opens before stepping down onto it.

## [1.36.0-bedrock.1.38.0] - 2026-11-28

Tending its own fields on its own idea, for both editions: when idle, the bot goes back to a field it remembers
as mostly ripe, or sooner when its food is low. Built on the same Mindcraft-CE commit as 1.25.0-bedrock.1.27.0.

### Added

- A `field_tending` mode, with world memory on: when the bot is idle and remembers that a field of its own (or a
  shared one, or one it may always tend) within 48 blocks was mostly ripe, it goes and tends it on its own idea;
  when its food is low, any such field with ripe crops will do. A field it went to is left for five minutes,
  twenty after a round there failed. It stays out of the way of a goal the bot is pursuing, and `!setMode`
  turns it off.

### Fixed

- Walking to a field it remembered, the bot went for the field's middle, crossing the farmland and stepping
  into the field's water when that was the middle; climbing out lands on the crops. It now stops at the
  field's edge, from whichever side it comes, and the round walks the field on its own rules.

## [1.35.0-bedrock.1.37.0] - 2026-11-28

Bone meal and the composter, for both editions, used only when a player asks. Built on the same Mindcraft-CE
commit as 1.25.0-bedrock.1.27.0.

### Added

- Bone meal and the composter, only when a player asks. `!compost(item, count)` puts what the player named in
  the composter nearest the bot and takes out the bone meal once it is full; `!boneMealField(count)` uses bone
  meal on the young crops of the field nearest the bot, a plant at a time until it is ripe, and cuts nothing.
  On the bot's own idea it does neither: a crop ripens by itself, and a stack of seeds makes about two bone meal.

## [1.34.0-bedrock.1.36.0] - 2026-11-28

Melons and pumpkins in a round of tending, for both editions, and collecting sugar cane, bamboo or cactus leaves
each plant's bottom block. Built on the same Mindcraft-CE commit as 1.25.0-bedrock.1.27.0.

### Added

- Melons and pumpkins in a round of `!tendField`: the fruit standing beside each of the field's stems is
  picked and the stem is left to bear another. Empty farmland among melon or pumpkin stems is sown with their
  seed, and `!tendField("melon_seeds")` sows it on the field's empty farmland. Stem seed is never sown just
  because the bag holds the most of it, and `!sowField` won't sow a whole new field of stems: each needs a
  free block beside it for its fruit. Melon slices count as food the bot keeps from a harvest.

### Fixed

- Collecting sugar cane, bamboo or cactus leaves the bottom block of each plant, as a player cuts them, so the
  plant grows back. It used to break the bottom block too, and a patch collected once never came back. With
  only bottom blocks near, the bot is told they are left to grow.

## [1.33.0-bedrock.1.35.0] - 2026-11-28

The harvest, for both editions: a round takes it to the field's chest and keeps seed and food, and a walk on a
field never jumps. Built on the same Mindcraft-CE commit as 1.25.0-bedrock.1.27.0.

### Added

- A round of `!tendField` ends by taking the harvest to the field's chest: a chest within 16 blocks that a
  player said is for it (`!chestFor` or a sign: plants takes wheat and seeds, food takes carrots, potatoes and
  beetroot, or the crop by name). The bot keeps seed to sow the field again and food to eat (16 pieces in all,
  counting what else it carries). Its own and shared fields fill its own and shared chests; a player's field
  fills that player's, when a player asked. Needs putting away and fetching on; with no chest for it near,
  the harvest stays in the bag. See `docs/farming.md`.

### Fixed

- A round of `!tendField` (1.31.0) or `!sowField` (1.32.0) now and then trampled a farmland cell beside the
  field's water, on both editions. The pathfinder jumps on its own between the steps it planned, when it
  reckons walking straight on won't get there (the bot at the water's edge, or on the line between two
  cells) and whenever the bot is in water, and the jump came down on farmland. While walking a field the bot
  now never jumps: a cell it can't reach without one is reported out of reach. A drop floating in the field's
  water is picked up from beside it.

## [1.32.0-bedrock.1.34.0] - 2026-11-28

Making fields, for both editions: tilling wet, free ground and sowing it, and saying whose a remembered field
is. Built on the same Mindcraft-CE commit as 1.25.0-bedrock.1.27.0.

### Added

- Making a field, on both editions: `!sowField(seed, size)` tills ground near the bot with its best hoe and
  sows it. Only soil that water keeps wet (within 4 blocks, at its level or one above), never a path, a
  build or what good-neighbor rules protect; wild grass on top is cut first, coarse dirt takes two strokes.
  It makes the field it may tend nearest it bigger from its edge, or starts a new one, kept clear of fields
  it may not tend. It tills only as much as it has seed for, and tramples nothing. The new farmland is the
  field's owner's, the asking player's, or the bot's own. See `docs/farming.md`.
- `!recall` of a crop says whose each remembered field is, when the field book knows ("Alice's field").

### Fixed

- `!tendField` (1.31.0) told the model only what it logged, not its report of the round: what was cut,
  replanted and sown, and why a field was left alone. The model now gets the report.

## [1.31.0-bedrock.1.33.0] - 2026-11-27

Farming, for both editions: tending a field the way a careful player does. Built on the same Mindcraft-CE
commit as 1.25.0-bedrock.1.27.0.

### Added

- Farming: `!tendField` tends the field nearest the bot. It cuts only the crops it sees are ripe (wheat,
  carrots, potatoes, beetroot), picks up the drops, replants each cell, sows empty farmland with the seed asked
  for or with what grows beside it, and says what reached its inventory and what is left. Among the crops it
  never jumps, steps down onto the farmland or into its water, so nothing is trampled. With world memory and no
  field in sight, it walks to the field it remembers. `!markField` says whose a field is and whether the bot
  may tend it unasked; on its own idea it tends only its own, shared, and "always" fields, and a player asking
  is never refused. `farming: false` leaves the commands out. See `docs/farming.md`.
- Farming and good-neighbor rules agree on crops. With both on, the bot cuts the crops of a field it is
  tending, or of one it may always tend (its own, a shared one, or a player's who said so), and those its
  owner asks for; a stranger's crops stay protected, and the refusal points the model to `!tendField`.

### Fixed

- `!collectBlocks` of a crop (`wheat`, `carrots`, `potatoes`, `beetroots`, `nether_wart`) takes only fully grown
  plants. It broke young ones too, flattening a field that was still growing for a seed apiece, and now says the
  crop is not grown yet when that is all there is.
- `!collectBlocks` of a plant (a crop, a flower, grass) walks up to it. The walk aimed for a line of sight to
  the block's collision box, and a plant has none, so every walk timed out and nothing was collected. The
  walk to a plant, and to its drops, neither digs nor places blocks, and the walk to it doesn't leap, so it no
  longer breaks young crops or digs up farmland on its way across a field.
- Under fair play a crop the bot remembers but can't see no longer reads as freshly planted. Memory keeps its
  name, not its growth, and searches took the missing growth for a seedling, so a field out of view looked all
  young.

## [1.30.0-bedrock.1.32.0] - 2026-11-27

A player can let the bot break a protected block, for both editions. Built on the same Mindcraft-CE commit
as 1.25.0-bedrock.1.27.0.

### Added

- A player can let the bot break blocks that good-neighbor rules protect, on both editions, by typing
  `!allowBreak x y z` in chat, or two corners for a box of up to 64 blocks. Each block may be broken once,
  in the next ten minutes, whatever protects it. The grant is read from the player's own message before
  any model sees it, and the model has no command for it, so it can't grant itself; nor can another bot. A
  refusal now tells the model how a player can allow it. See `docs/good-neighbor.md`.

## [1.29.0-bedrock.1.31.0] - 2026-11-27

A blocked way is handled by whose blocker it is, for both editions. Built on the same Mindcraft-CE commit as
1.25.0-bedrock.1.27.0.

### Changed

- A way the bot walked before and finds blocked is handled by whose blocker it is, on both editions (world
  memory on). Before setting off, the route is checked against memory, and a stretch someone has walled up
  since is gone round without walking up to the wall. What blocks a way is named from what the bot saw
  ("oak_planks someone built", "gravel that fell in", "a shut iron_door"). Gravel or a cave-in is dug past
  as before. Someone's build (with good-neighbor rules on) is neither dug past nor round: the bot takes
  another way it knows, the rest of the trip digs nothing, ordinary travel included, and if no walk is left
  it stops and says so. Before, getting past any blockage could tunnel round a wall into someone's base.

### Fixed

- A bot set down beside its trail, on a spot it never stood on, could join the trail at a spot through a
  wall it remembered, in the next tunnel over, and then go the wrong way or find no known way at all. It
  joins on its own side of the wall now.
- Exploring underground now and then stopped at a bend, saying every way was blocked: the passage on had
  come into view but wasn't in memory yet. Underground, a stretch now waits for the look round from where
  the bot stands to be taken in before choosing where to go.

## [1.28.0-bedrock.1.30.0] - 2026-11-27

Exploring's second part, for both editions. Built on the same Mindcraft-CE commit as 1.25.0-bedrock.1.27.0.

### Added

- Exploring steers by what the bot remembers, on both editions: before each stretch it checks what world
  memory holds at the stretch's end, and doesn't set out for water, lava or a drop of more than 8 blocks it
  saw from afar. It tries half the stretch, then the next way round, and says what it turned from ("a drop
  to the west"). When memory says every way is bad, it walks the first anyway.
- Exploring underground: under a roof, a stretch ends at the farthest spot towards the heading where the bot
  has seen room to stand, so it follows the cave it can see instead of walking into rock. Needs world memory.
- An exploring answer says what the walk came across: the kinds of ground worth naming (water, sand, ores,
  each kind of log and the like) in view or remembered on the way that weren't around where it began.
- Exploring keeps its heading after a restart: with world memory on, the last walk is saved with the memory
  of the world and dimension it was made in, and `"on"` carries it on.
- The NPC's item goals explore for what they need (`explore` on): when the block or mob a goal needs isn't
  in sight a second time, the bot explores 64 blocks for it on a kept heading, stopping when it is in view,
  instead of stepping 8 blocks any way at all.

## [1.27.0-bedrock.1.29.0] - 2026-11-27

Exploring that keeps its heading, for both editions. Built on the same Mindcraft-CE commit as
1.25.0-bedrock.1.27.0.

### Added

- Exploring, on both editions (`explore`, on by default): `!explore(direction, distance)` walks into new ground
  the way it is told, or with `"on"` carries on the way it was going, so short calls add up to one walk instead
  of wandering back and forth as `!moveAway` does. It goes round water and steep ground rather than digging
  through or swimming out, and looks round after each stretch. `!exploreFor(what, direction, distance)` stops
  as soon as what it looks for (a block or a mob) is in view, and says where one is when the bot already sees
  or remembers it. Under fair play it sees and plans only what the bot does; with world memory it heads for
  land it hasn't looked over. See `docs/explore.md`.

## [1.26.0-bedrock.1.28.0] - 2026-11-27

Shared waypoints from map mods become told places, for both editions. Built on the same Mindcraft-CE commit
as 1.25.0-bedrock.1.27.0.

### Added

- Shared waypoints: a chat line from Xaero's Minimap (`xaero-waypoint:...`) or JourneyMap (`[name:"...", x:..,
  y:.., z:.., dim:...]`) is saved as a told place at once, with no model call, and the bot answers in chat. A
  waypoint for another dimension is kept with that dimension's places, for when the bot gets there.
- `!forgetPlace(name)` forgets a told place the bot hasn't seen, when a player takes it back.

## [1.25.0-bedrock.1.27.0] - 2026-11-27

Places a player told the bot of, for both editions, and a fix to `!bringItem`. Built on the same Mindcraft-CE
commit as 1.24.0-bedrock.1.26.0.

### Added

- World memory keeps places a player told the bot of. `!rememberToldPlace(name, where)` takes the position
  as the player gave it, with or without a height, and only a player can prompt it. Until the bot sees the
  spot the place is listed as told, with who said it, and nothing it sees is joined to it; once seen, it
  becomes a place like any other (the name of the site found there, if that has none), and the model hears
  of it once. `!goToPlace(name)` walks to any place by name, told ones included.

### Fixed

- `!bringItem` throws toward the player. When the bot already knew where they were (seeing all around), it
  turned to them and threw at once, and the server, which had not yet heard of the turn, threw the item the
  way the bot faced before: from the chest it had just emptied, away from the player. About one hand-over in
  four was left on the ground. The bot now lets the turn reach the server first.

## [1.24.0-bedrock.1.26.0] - 2026-11-27

Claude's prompt cache keeps hitting through a long task, for both editions: the memory summary, rewritten every
few steps, no longer sits in the cached start of the request. Built on the same Mindcraft-CE commit as 1.23.0-bedrock.1.25.0.

### Changed

- Claude's prompt cache keeps hitting while the memory summary is rewritten. The summary is rewritten every two
  or three steps of a task, and it sat in the system prompt, so each rewrite lost the cached conversation after
  it. For Claude it now goes after the conversation with the fresh state, on both the native tool path and the
  legacy `!command` path, as do the live stats in the RP agent's prompt. In a measured session, every call
  after the first read all it could from the cache, where 4 of 11 had read only the tools.

## [1.23.0-bedrock.1.25.0] - 2026-11-27

Prompt caching for the legacy `!command` mode, for both editions: Claude reads each step of a task from its
cache there too, and other providers can reuse the start of the prompt. Built on the same Mindcraft-CE commit
as 1.22.0-bedrock.1.24.0.

### Added

- Prompt caching for Claude in the legacy `!command` mode too (`use_function_calling: false`): the system prompt
  and the conversation so far are marked for the cache, and the stats, inventory and examples of each turn go
  once after the conversation instead of inside the system prompt. Each step of a task then reads about 95% of
  its prompt from the cache, where it read none. Coding requests work the same way. `prompt_caching` `"off"`
  sends the request as before.

### Changed

- With native tools off (`use_function_calling: false`), the conversing prompt puts its fixed instructions and the
  command list first, and the goal, memory summary, stats, inventory and examples after them. Providers that
  cache a repeated start of a request by themselves (OpenAI, DeepSeek, Gemini, local servers) can then reuse
  the command list, the largest part, on every call instead of only the first few lines.

## [1.22.0-bedrock.1.24.0] - 2026-11-26

Prompt caching for Claude, and fixes to how the bot's requests are laid out, for both editions. With native
tools on (the default) every model call is about 7,000 tokens shorter, and on Claude each step of a task reads
almost all of its request from the prompt cache. Built on the same Mindcraft-CE commit as 1.21.1-bedrock.1.23.0.

### Added

- Prompt caching for Claude (`prompt_caching`, on by default): native tool requests mark the tools, the
  system prompt and the conversation so far for Claude's prompt cache, so each step of a task reads all but
  its newest turn at a tenth of the input price or less. `"1h"` keeps the cache an hour, `"off"` sends no
  markers. See docs/prompt-caching.md.
- Model usage counts the input tokens written to a prompt cache per role (`written`, beside `cached`), and
  `model_pricing` takes a `cache_write_per_million` rate for them.

### Fixed

- With native tools on (the default), the system prompt no longer holds a second copy of the whole tool list,
  which already reaches the model as its tools: about 7,000 tokens less on every model call.
- With native tools on, Claude and Gemini read the conversation's system notes (tool results, deaths, mode
  changes) where they happened, as the other providers do, instead of all of them at the end of the system
  prompt, out of order.
- Claude 4.6 and later (Claude 5.x included) on the text path: a request no longer ends on the bot's own turn,
  which these models reject; long turns are no longer cut off by a 4,096-token limit that their thinking
  counts toward (the default is now 16,000, and it no longer leaks into the native tool path); a declined
  request says so instead of "No response from Claude."; and an empty reply is tried once more. From
  r77tchan's fork.
- The same on the native tool path (the default): a request no longer ends on the bot's own turn, long turns
  are no longer reported as "truncated" at 4,096 tokens (the default is now 16,000), and a declined request
  is logged as declined instead of as an empty reply.

## [1.21.1-bedrock.1.23.0] - 2026-11-26

Blast furnaces and smokers for Bedrock Edition, and a fix to gathering for both editions. Built on the same
Mindcraft-CE commit as 1.21.0-bedrock.1.22.0.

### Added

- Blast furnaces and smokers on Bedrock Edition too. As on Java, ores and raw metal go to a free blast furnace
  and food to a smoker before a furnace, and smelt in half the time: the library the bot runs on now fills
  their windows, which it couldn't before.

### Fixed

- Gathering picks up a drop that fell out of sight, under fair play's view through a screen. When a block the
  bot broke gave nothing, it looks at the floor where the block was, and steps over to the hole if no item is
  to be seen. A drop lying in the hole the bot had just dug, a block from its feet but out of view, was left
  on the ground: four stone dug out of the floor came back as three.

## [1.21.0-bedrock.1.22.0] - 2026-11-26

### Added

- Blast furnaces and smokers, on Java Edition. Ores and raw metal go to a free blast furnace and food to a
  smoker before a furnace, and the bot places one it carries before its furnace: they smelt in half the time.
  Its waits, the time it says a load takes, and its results go by the block it used. On Bedrock Edition the
  bot keeps to furnaces, since the library it runs on can't fill the other two yet.
- Several furnaces at once. A big smelt or load is shared between the free furnaces near the first, up to
  four, and those the bot carries when it has a pickaxe to pick them back up: 60 glass in about three and a
  half minutes in three furnaces instead of ten in one. Shares follow each block's speed, and a furnace is
  added only when the fuel covers every share. A stopped smelt is gone on with in all of them.

## [1.20.1-bedrock.1.21.1] - 2026-11-26

Fixes for both editions, found by running the live scenes over and over until each passed every time. No
fixes to inherited code. Built on the same Mindcraft-CE commit as 1.19.0-bedrock.1.20.0.

### Fixed

- A skeleton (or any mob) seen aiming at the bot is remembered as a danger zone whenever the bot takes cover
  from it. The zones were noted once a second, and the walk to cover could take the archer out of view first,
  so the bot then hid from it but later walked back through the spot it shot from.
- `!bringItem` looks round for the player before handing over. Through a player's screen, the bot came back
  from the chest facing it, with its back to the player, and said it didn't know where they were.
- A teleport that turns the bot (a `/tp` with a facing) now sticks. A turn the bot was still making carried on
  from the new facing toward its old target and swung it back round, so it could end up facing away from
  what it was turned to see.

## [1.20.0-bedrock.1.21.0] - 2026-11-25

### Added

- Load and leave: `!loadFurnace` loads a furnace with up to a stack and the fuel for it and leaves it
  working, `!collectFurnace` goes back for what is done and puts in the rest, and `!furnaces` says what is
  smelting where. The next result after a furnace should be done says so, once.
- Lava from a lava farm is smelting's first fuel: with a full lava cauldron near, the bot fills a bucket
  (its own, an empty one it remembers in a furnace's fuel slot, or one it fetches from the chests and shelves
  it may take from, as `!fetchItem` does) and smelts on the lava, keeping its coal. It counts the lava still
  burning, and takes the empty bucket back out.
- Smelting remembers what it leaves in a furnace, per world. A smelt that was stopped (or a bot that
  restarted) is gone on with by the next `!smeltItem` of that item, and a furnace holding only the bot's own
  smelt is no longer taken for someone else's.

### Fixed

- Fuel topped up while a furnace has something in it to smelt catches at once, and smelting counted it as
  not gone in: it then said it burned less than it did, and could put in more than was needed.
- Fetching from a shelf the bot had walked up to with its back to it said what was on the shelf had "not come
  through yet". Through a player's screen the bot knew the shelf only from memory then, which doesn't keep
  what stands on it. It now turns to look at the shelf first, as a player does before clicking it.

## [1.19.0-bedrock.1.20.0] - 2026-11-25

A release for both editions that brings this fork level with Mindcraft-CE's `develop` branch, which has
taken in the `agent-system` branch this fork was built on and is now Mindcraft-CE's one working branch. It
has every fix this fork offered except two still open, and the maintainer combined two of them into a new
creeper retreat. Also vanilla's shears speeds on Java Edition 26.3's new shears tags. Built on Mindcraft-CE's
`develop` branch at commit `0fb1bd1`.

### Changed

- With the threat reflexes off, Mindcraft's `self_defense` reflex backs away from a nearby creeper instead
  of leaving it alone, cowardice on or off. From Mindcraft-CE's maintainer, who combined this fork's two
  creeper and retreat fixes into one.
- While the bot runs from mobs (`avoidEnemies`), fire and lava still make it get out, as before, but low
  health alone no longer cuts the retreat short to run somewhere else. From the same change.

### Fixed

- A resumable action that fails is no longer started again when the bot goes idle, and one that was
  cancelled while waiting its turn to resume doesn't start, or stop the action running then. From
  Mindcraft-CE.
- On Java Edition 1.21.2 and later, a position update held back in the first moments after login is no
  longer sent late, in a later tick beside that tick's own update, which a newer server can kick for.
- On Java Edition 26.3, shears cut wool stairs and slabs as fast as a wool block. The game data the bot
  runs on had them no faster than a hand, so the bot took longer than it should and judged its tools by
  wrong numbers.

## [1.18.0-bedrock.1.19.0] - 2026-11-25

### Added

- Shelves. The bot remembers what stands on a shelf when it sees the shelf's front, and `!chests` lists shelves
  with what was on them. `!markChest` and `!chestFor` say whose a shelf is and what it is for. Fetching
  (`!fetchItem`, `!bringItem`, `!getTool`) takes from shelves by the same rules as from chests: the bot stands
  in front, takes the stack with an empty hand, and puts back what it didn't need. `!putAway` puts things onto
  a shelf only when a player has said what it is for, into an empty slot. A shelf is never sorted, and a
  powered one is never clicked.

## [1.17.0-bedrock.1.18.0] - 2026-11-25

### Added

- Bringing a player something. `!bringItem("Alice", "iron_ingot", 10)` hands over what the bot carries and
  fetches the rest from the chests, then walks up to the player and throws it to them, and says whether they
  took it. It throws from close by and chest high, so the item lands at their feet; Mindcraft's own hand-over
  threw at the feet from three blocks, which on Bedrock fell short enough for the bot to pick it back up.
- Gathering with a full bag. Collecting used to go on breaking blocks with a full bag, leaving the drops on the
  ground. Now it checks for room before each block: with the bot's own or shared chests within 32 blocks it
  puts things away and goes on, saying so in its result; otherwise it stops with "Inventory full".
- Getting a tool. `!getTool("pickaxe", "iron")` uses the one the bot carries, else takes one from the chests,
  else crafts one: it fetches what the recipe is short of (the head, logs or planks for sticks and a table),
  then makes the planks, sticks, table and tool. `"any"` tries the best material first.

### Fixed

- Mindcraft's chest commands (`!viewChest`, `!takeFromChest`, `!putInChest`) use the nearest chest, trapped
  chest or barrel. They looked for chests alone, so a bot standing by a barrel said there was no chest nearby.
- Crafting just after using a chest lost the crafted item on Java. The pinned mineflayer kept one state number
  for every window, so the first crafting clicks after a chest closed went out with the chest's, and the
  server resent the whole inventory in the middle of the craft. It now keeps one for each window, as the
  game's client does (PrismarineJS/mineflayer#4103, pinned until a release has it).
- Crafting on Bedrock took a recipe the bot had nothing for. The server lists a stick from bamboo first, and
  the library let it through for a bot with planks and no bamboo, so crafting sticks failed. Only recipes the
  bot holds every ingredient of are handed out now, as on Java.
- Crafting on Bedrock at a table, right after crafting in the bot's own grid, failed. The library left the
  inventory screen open after a craft, and the craft at the table took it for the table's. A screen a craft
  opens is closed after it now, as on Java.

## [1.16.0-bedrock.1.17.0] - 2026-11-24

### Added

- What a chest is for. `!chestFor(x, y, z, "tools")` says a chest is for a group of items, an item, several
  of those, or the inbox, where players drop things for the bot to file; a sign over a chest saying "Ores"
  or "Iron ingots" counts too, until a player says otherwise. Putting away puts each thing in the chest for
  it and never in a chest for something else; a sort places things in the chest for them first; the inbox
  is left out of both. `!chests` says what each chest is for, and whether that comes from a sign.
- Filing the inbox. `!fileInbox("any", 16)` takes what players left in the inbox and puts it where it belongs,
  by the rules of putting away, a bagful at a time; what fits nowhere goes back into the inbox. Only the
  inbox's things are filed: the bot keeps its own, even of the same kind.

## [1.15.0-bedrock.1.16.0] - 2026-11-24

### Added

- Putting away and fetching (`store_and_fetch`, on by default with chest sorting). `!putAway("all", "any", 16)`
  puts what the bot carries into the chests where those things belong: each kind with its own kind, else with
  related things, else into an empty chest, keeping what it needs out in the world (its best tools and a spare
  pickaxe, armour, food, torches, a few blocks). `!fetchItem("iron_ingot", 10)` takes an item out of the chests
  it remembers holding it, from several if one is not enough. Both use the bot's own and shared chests, and
  players' chests when a player asks; a chest nobody has said is anyone's is left alone and named, so the bot
  asks. Each chest is checked on opening, so a chest someone changed since the bot looked is no surprise.

### Fixed

- Backing away from a skeleton behind a shield, with nowhere to go, the bot no longer lowers the shield just
  as an arrow comes: when the move runs out of time, it ends just after a shot lands, not in the middle of one
  or just before the next.
- Backing away from zombies through a player's screen, the bot no longer stops while they are still close behind:
  it takes a mob that chases to keep coming while out of view, as a player running from zombies does, instead of
  going by where it last saw them.
- Fighting one mob through a player's screen, the bot now turns to look when it is hit from another side, and
  backs away from the second mob it finds there. Before, it kept fighting while the other hit it from behind.

## [1.14.0-bedrock.1.15.0] - 2026-11-24

### Added

- Good-neighbor rules, first part: the bot doesn't break what other players built. Planks, glass,
  cobblestone and everything else that isn't natural ground are left alone, and so is any block it saw
  someone put up, even dirt. Logs are felled only from trees, never from a cabin. Routes go round, block
  collecting skips them, and a dig of one is refused with the reason. Places listed in
  `good_neighbor.protected_areas` are left alone entirely. On by default; `good_neighbor.protect_builds: false`
  turns it off. See docs/good-neighbor.md.
- World memory tags each cell someone else built, beside the bot's own placed and dug cells.

### Fixed

- A block the bot placed no longer stays its own after someone takes it away or puts another block in its
  place: world memory notes the change, and the new block is theirs.

## [1.13.0-bedrock.1.14.0] - 2026-11-24

### Added

- Smelting (`smelting`, on by default): `!smeltItem` uses a furnace that isn't in use, or places the bot's
  own beside it, loads it with the fuel it needs, shuts it and comes back for what is done, a stack at a
  time, as a player does. Fuel is planned: coal and charcoal first, then planks, and logs are made into
  planks before burning (a log goes four times as far that way), two kinds one after the other when one
  doesn't cover it, never what is being smelted or made. The result counts what reached the inventory. See
  [docs/smelting.md](docs/smelting.md).

### Fixed

- Smelting no longer hangs on a furnace that never opens, and never leaves a furnace window open.
- Smelting no longer takes someone else's items out of a furnace's output, uses a furnace with another
  item in it, or digs up the nearest furnace afterwards in place of the one it placed. A furnace it placed
  is picked up only with a pickaxe; without one it is left, instead of being broken for nothing.
- Smelting more than a stack works: it goes in a stack at a time. Fuel is topped up as the smelt goes, so one
  plank left in the slot no longer stops a smelt after one item.
- On Bedrock, a furnace that is burning (`lit_furnace`) is found too.
- World memory finds a block by name again when it was gone at the moment memory was saved and came back
  later: a chest broken and set down again, or on Bedrock a furnace that was burning (another block there)
  when memory was saved.
- On Bedrock, a furnace or a crafting table that did not open could stop the whole bot. It is now an error
  for the skill that asked, as on Java.

## [1.12.0-bedrock.1.13.0] - 2026-11-21

### Changed

- Strict fair play turns the bot's head as a player on a controller does, a half turn in a second
  (`turn_speed` 180), instead of at once. Looking round, turning to a block or a mob, and the reflexes all
  take that time; work that turns a lot is a little slower (gathering from two trees and a boulder, about a
  tenth). `turn_speed: "instant"` turns at once as before.

### Fixed

- With `turn_speed` set, a walk goes the way its route heads while the head is still turning, on the keys a
  player would hold (left, back, a diagonal), instead of the way the bot happens to face. Round a corner it
  swung wide: off a narrow bridge, into a trench beside the path, or stuck in a tight spot.
- With `turn_speed` set, building a pillar under itself the bot looks down before it jumps, as a player does;
  it had jumped first and landed again before its head came round to place the block. And `goToSurface`
  climbs out more surely at any turning speed: it waits to land before judging where it got to, looks up
  again when a newer look cut the first short, climbs again when the pillar's last block didn't go down,
  and steps up out of a hole a block deep at the top instead of calling the hole the surface.
- With `turn_speed` set, the threat reflexes no longer stand still through a turn. Turning to run from a creeper,
  the bot backs away on the keys while its head comes round, and sprints once it faces the way out; a creeper lit
  2 blocks off had gone off while it was still turning. Walled in with no way out, it keeps facing the creeper
  and has its shield up at once, instead of turning its back to look for a way. To hit a creeper it turns to it
  from outside the range that lights it and goes in once it faces it; and after backing off from one it means to
  hit, it turns to face it again.
- Under fair play, `attackEntity` told to land one hit turns the bot to face the mob first, as a player does;
  turning at a player's speed, the walk up could end facing away, and a hit at a mob out of view is refused.
- A creeper's hiss from near where the bot sees one, or saw one lately, is taken for that creeper lighting, not
  a second creeper. Seeing through a player's screen, a creeper the bot had stepped back from was soon behind it,
  and its hiss had the bot back off again from a creeper that wasn't there.
- With world memory on, gathering goes on to blocks it remembers out of sight, such as a tree behind it, after
  breaking the ones in view. A block it had just broken under its own feet turned away every remembered block
  of that kind, so it stopped with "No reachable oak_log found nearby".
- Under fair play, a fresh drop the server reports a little sunk into the block under it is seen, as the item
  drawn bobbing on top of that block is. It had counted as hidden inside the block, and gathering could leave
  such a drop behind.
- Under fair play, a route drops off an edge only onto ground the bot has seen. The cells just under an edge,
  hidden by the ground the bot stands on, counted as ground, so a route could step off a ledge or a cliff:
  leaving a creeper behind, the bot ran off a floor 40 blocks up.

## [1.11.0-bedrock.1.12.0] - 2026-11-21

A release for both editions. Under strict fair play the bot sees through a player's screen instead of all
around: 70° tall on a 16:9 screen, Java's default field of view, and what is behind it it doesn't know until it
turns. Hearing and touch still reach all around, and `fov_degrees: 360` brings the view all around back. The
bot turns to look as a player does: before acting on a block, round about when a search finds nothing in
front, toward a hit or a sound it can't place, and about the whole circle while idle. `turn_speed` makes
every turn take time (off by default for now), and `!lookAround` lets the model have it look. World memory
records only what was on screen. The reflexes were fitted to a bot that can't see behind it: it runs looking
at the ground ahead, backs out of an archer's range facing it behind a shield, goes by distance when it can't
see what it leaves, and settles what it knows of a lit creeper it can no longer see. No fixes to inherited
code. Built on the same Mindcraft-CE commit as 1.7.1-bedrock.1.8.1.

### Added

- `turn_speed`, a fair-play switch for how fast the bot turns its head, in degrees a second. Every turn, the
  fight's and the reflexes' included, is then made a step each game tick, as a player turns, instead of at once.
  `180` is a player on a controller; the default stays `"instant"` for now.
- `!lookAround`, under a narrowed field of view: the bot turns round and looks every way, so the model can
  have it see what is behind it. `!entities` says that only what is in front is listed.
- A skill that searches (collecting blocks, going to the nearest block or mob, attacking the nearest) looks
  round first through a player's screen when it found nothing, or only something far off, unless it has just
  looked every way from there.

### Fixed

- A lit creeper that blew up out of the bot's view stayed in what the creeper reflex knew, still lit, and the
  bot could go on getting away from it, missing a real creeper meanwhile. A blast heard where a lit creeper
  was now settles it, and so does looking at where a creeper stood lit and seeing nothing there, or a hit
  from its side once its fuse has run out: a silent creeper's blast makes no sound.

- A walk whose route ended short of its goal, on ground the bot had not seen and that turned out not to be
  there, left the bot standing at the end of it until its action timed out. The route is now planned again
  from there.

### Changed

- Under strict fair play the bot sees through a player's screen instead of all around: 70° tall on a 16:9
  screen, about 102° across, Java's default field of view, on both editions. What is behind it, it doesn't
  see until it turns. Hearing and touch still reach all around. `fair_play_custom` `fov_degrees: 360` brings
  back the view all around, and `fair_play: "off"` keeps it.
- `fov_degrees` is now the game's own field-of-view number: the height of the screen in degrees, `30` to
  `110` as on the game's slider, on a 16:9 screen, and what the bot sees is shaped like that screen, not a
  cone. `360` means all around; any other number is refused at startup. It used to be the width of a cone.
- A player's name tag shows through walls only when it is on screen, as in the game. A player standing
  behind the bot is no longer known from their name tag.
- World memory records only what is on screen, the way the bot faces at the moment it looks, and looks again
  when the bot turns, even in the middle of a look, so a turn of a second to look at something records it.
- The bot turns to face a block within reach before digging, opening, using or placing against it, then
  checks that it can see it, as a player turns to click something behind them.
- Through a player's screen, what the bot heard says which side of it the sound came from as well as which way:
  `heard: zombie (behind you, south, close)`.
- Through a player's screen, with the threat reflexes on, the bot glances toward a hit from something it can't
  see, a hostile mob heard close by, a shot heard, and back the way it came when it has backed off from a
  threat, holding the look about a second. A glance at a sound that showed nothing is remembered, so a zombie
  groaning behind a wall turns the bot once, not every few seconds.
- Under fair play the idle bot looks about the whole circle in turn, a look every second or two through a
  player's screen, and looks at a mob or player the way a person does: it holds the look, looks away, looks
  back, and after a few looks leaves them alone a while. With several in view it looks between them, so none
  is turned off the screen. It looks only at mobs and players, never an item lying on the ground. While a
  hostile mob is in view it holds still, so it doesn't turn another off the screen that the reflexes need to
  see. Mindcraft's idle look stared at the nearest entity, items included, or looked a random way.
- While it walks through a player's screen, the bot looks a little down at the ground ahead, as a player does,
  instead of level over it, so it sees where it is about to step.
- Getting away from a creeper or a mob, the bot turns to the way out and runs looking at the ground ahead, as a
  player does. Running with its head level, through a player's screen it couldn't see the next steps and left
  the sprint for the slower pathfinder. Cornered by a lit creeper with a shield, it turns to the blast behind the shield
  first, wherever it knows the creeper to be, seen or heard.
- Through a player's screen, the reflexes' moves (a dash, cover, a step back in a fight) count open ground
  the bot has seen and remembers as open. They took everything out of view for unknown, so a bot facing a
  skeleton found no cover behind it, beside a wall it had just looked at. Cover the bot can't find a way to
  ends the move at once, so it backs out of range instead of waiting there while the skeleton shoots.
- Through a player's screen, a lit creeper the bot has just run past, now behind it, still counts for the
  shield: it stands where it was, and the bot turns the shield to it. The shield went up only at one in view,
  and a creeper touched but out of sight was taken to have gone off.
- A creeper the bot sees die is gone from what it knows at once, and a hiss the game still plays where it fell
  is taken for that creeper. The kill went on being a lit creeper out of view, or a new one heard, and the
  bot backed off from it a moment after the hit that killed it.
- A dash away from a threat checks every cell the body sweeps, along both its sides, not only the middle of
  its line each whole block. At 45 degrees from the middle of a block it could aim between two walls that
  meet at a corner, and stall there with a lit creeper behind it instead of raising its shield.
- Through a player's screen, leaving a creeper that follows, the bot takes it to be coming on at a walk while
  it runs facing away. Measured from where it last saw the creeper, it stopped inside the creeper's reach,
  looked back, and left again, for as long as the creeper kept up.
- With a shield and no cover near, the bot backs out of an archer's range walking backwards, facing it, as a
  player does. Running, it faced away from the archer, and a shield covers only the side the bot faces: through
  a player's screen it couldn't see the archer draw or tell its next shot was due, and never raised the shield;
  seeing all around, it turned to raise it too late as often as not. In a walled pen on Bedrock it took every
  arrow.
- Through a player's screen, backing away from mobs, or out of an archer's range with no cover near, goes on
  to its distance. It stopped once the mobs had been out of view for 2 s, as if they had lost the bot, but the
  bot runs facing away from them, so it stopped short.
- Digging down as a staircase, the bot looks at each block before it digs it and at the floor before it steps
  down, as a player does. Through a player's screen it stopped at the first step, which was below its view.
- Going up to the surface, the bot looks up the column above it before deciding where to climb to.
- The enderman gaze guard also counts an enderman behind the bot in a clear line from its eye, so turning
  round can't stare at one.

## [1.10.0-bedrock.1.11.0] - 2026-11-20

A release for both editions. The bot uses a shield the way a player does: it keeps one in its off-hand, holds
it up while an archer it sees draws its bow and until the arrow lands, and faces a creeper's blast behind it
when it can't get clear in time. It stands while the shield is up, and lowers it to move or to swing. In the
fight arena on Java a sword and a shield took half or less of a sword's damage from skeletons, and a bot with
both now takes on two skeletons by its own judgment, on both editions. A Bedrock skeleton shows no bow drawn,
so there the bot goes by the beat of its shots, heard, as it backs out of range; a creeper's blast is stopped
there as on Java. A meal and a raised shield no longer cut each other short, and the fight no longer gives up
on a skeleton it is hitting or that backs away from it. No fixes to inherited code. Built on the same
Mindcraft-CE commit as 1.7.1-bedrock.1.8.1.

### Added

- The fight uses a shield. A shield the bot carries goes in its off-hand when a fight starts, and while an
  archer it sees is drawing its bow, with the mob it fights out of reach, the bot stops, faces the archer and
  holds the shield up until the arrow lands, then lowers it and goes on. It does so only when every archer
  aiming at it is on the side it faces: a shield covers one side. The shield is down to move and to swing, as a
  player's must be. In the fight arena on Java, a stone sword and a shield beat a lone skeleton with no damage
  taken (4 without the shield), two skeletons with 4 (8), and two zombies, a skeleton and a spider with 6 (16);
  fights with archers take longer, since the bot stands while it blocks. On Java Edition only: a Bedrock
  skeleton shows no bow drawn.
- Backing out of an archer's range with no cover near, the bot stops behind its shield the same way while the
  bow is drawn. In a walled pen it couldn't get out of, an unarmed bot took no damage from a skeleton with a
  shield, and 8 without. On Bedrock, where no bow is seen drawn, it goes by the beat of the skeleton's shots
  instead: a shot every 3 s, each heard, so the shield is up as the next is due. There the same pen cost 4
  damage with a shield (the first arrow comes unwarned), and 11 without.
- A bot backing off from a lit creeper it can't get clear of in time (it is cornered, or the fuse is nearly out)
  stops and holds its shield up toward it, which stops the blast. Cornered in a dead end, it took no damage, on
  both editions; on Bedrock it holds the shield up by sneaking, as a Bedrock player does.

### Changed

- Fair play's hearing tells a skeleton's shot from its other noises: "skeleton (shooting)", as it already told a
  creeper's hiss. On Bedrock a shot is heard by Java's name for it.
- With a sword or an axe and a shield, the bot takes on two skeletons by its own judgment, as it did only in a
  full iron set. In the fight arena it won every such round, with 8 damage taken on Java and 5 to 8 on
  Bedrock; backing away from them, as before, lost two rounds of three on Java and every round on Bedrock.
- In a fight the bot neither swings nor puts its weapon back in hand in the middle of a meal, which used to cut
  the meal short.
- Eating when hungry waits while the bot holds its shield up, and the shield waits for a meal to end: a meal
  no longer drops the shield in the middle of a block, nor a raised shield cut a meal short.

### Fixed

- The fight gave up on a mob it kept hitting, as "not getting closer": a mob hit is knocked back, and catching up
  to hit it again brought the bot no nearer than the first time. Having the mob in reach now counts as getting
  somewhere.
- The fight stopped following a skeleton 12 blocks from where the fight began, and stood there being shot until
  it gave up: a skeleton backs away as it shoots. It now follows an archer up to 24 blocks.

## [1.9.0-bedrock.1.10.1] - 2026-11-19

A release for Bedrock Edition's records only: the fix that keeps a stopped action from letting go of the keys of
the one after it, made on the bot in 1.9.0-bedrock.1.10.0, is offered to the Bedrock adapter, and
`docs/upstream.md` lists it. Nothing changes for a player. Built on the same Mindcraft-CE commit as
1.7.1-bedrock.1.8.1.

## [1.9.0-bedrock.1.10.0] - 2026-11-19

A release for both editions. The fight fights the way a player does: it swings when the weapon has recharged
(a copper sword used to swing at a third of its damage), measures reach from the eye, steps back between swings
when mobs crowd it, and goes straight on to the next mob. In a new fight arena, measured on both editions, every
armed kit now wins nearly every round, with half the swings and a fraction of the damage. A well-armed bot also
takes on more by its own judgment: three melee mobs and a skeleton with a sword, two skeletons in full iron. No
fixes to inherited code. Built on the same Mindcraft-CE commit as 1.7.1-bedrock.1.8.1.

### Fixed

- A mob the bot was told to fight, and gave up fighting (it couldn't reach it, or after 30 s), was neither
  fought nor avoided for the minute after: an archer could shoot the bot where it stood. The bot's own judgment
  now takes over for that minute, so it takes cover from the archer or backs away from the crowd.
- On Bedrock Edition, an action that was stopped could let go of the keys of the action that took over from
  it as it ended: a retreat that began as a fight ended stood still among the mobs it was backing away from.

### Changed

- The bot takes on more by its own judgment when well armed, as measured in the fight arena: with a sword or
  an axe, up to three melee mobs at once instead of backing away from two, and a skeleton rushed instead of
  hidden from; with a full iron set or better as well, two skeletons. Bare-handed, or under half health, or hungry,
  it is still one mob. See [docs/threat-reflexes.md](docs/threat-reflexes.md#the-fight).
- The fight (`self_defense` with the threat reflexes on) fights the way a player does instead of through
  Mindcraft's combat plugin: it swings when the weapon has recharged (the plugin's table didn't know copper,
  so a copper sword swung at a third of its damage), measures reach from the eye, turns to whichever mob is
  in reach, steps back between swings when two crowd it, sprints straight at a mob on open ground, and goes
  straight on to the next mob that comes for it. It lets go of a mob it can't get closer to, or whose hits
  don't land. In the new arena (`tests/live/fight_arena.js`) a stone sword landed every swing and beat two
  zombies without a scratch.
- The threat reflexes pick the weapon that kills a mob soonest, not the one that hits hardest: on Java Edition a
  sword over an axe of the same material (it swings almost twice as often), except in gold and wood; on Bedrock
  Edition always a sword, which hits harder there. What each weapon does is an answer of the edition seam.

## [1.8.0-bedrock.1.9.0] - 2026-11-19

A release for both editions. A player can give the bot standing orders about kinds of mobs (fight, flee or
ignore), which its reflexes follow at once from then on, and a bot armed with a sword or an axe stands and
fights zombies and spiders instead of backing away from two at once. No fixes to inherited code. Built on the
same Mindcraft-CE commit as 1.7.1-bedrock.1.8.1.

### Added

- Standing orders: a player can tell the bot how to deal with a kind of mob, and its reflexes do so at once
  from then on, without asking the model each time. `!setThreatRule("zombies", "fight", 0, 0)` fights
  zombies however many come; `flee` backs away from them as soon as they come; `ignore` neither fights nor
  moves away. A mob, a group (`zombies`, `skeletons`, `spiders`, `creepers` and more) or `all` can be named.
  Each order lapses under its own minimum health (half health unless told), and under 6 health the bot
  runs from every mob whatever the orders say. Creepers take `fight` (hit it and step back at the first
  meeting, on Java Edition, armed well enough) and `flee` (leave it for good at once), never `ignore`.
  `!threatRules` lists them. Orders given by command are kept in the bot's folder, so they outlast a
  restart; a profile can give its own under `threat_rules`. See
  [docs/threat-reflexes.md](docs/threat-reflexes.md#standing-orders).
- A bot armed with a sword or an axe stands and fights zombies and spiders (not cave spiders) as they come, two at once
  included, instead of backing away from two of them: the built-in orders when the profile has no
  `threat_rules`. Unarmed, it keeps to one mob at a time.

### Fixed

- Hits dealt by a mob in view no longer count as hits from something the bot can't see once that mob has
  died or slipped out of view. In a fight against two zombies, the first one's last hits sent the bot away
  from the second.

## [1.7.1-bedrock.1.8.2] - 2026-11-19

A release of the tests alone: `npm test` passes on the `bedrock` branch again. The bot's code is the same as
in 1.7.1-bedrock.1.8.1. Built on the same Mindcraft-CE commit as 1.7.1-bedrock.1.8.1.

### Fixed

- `npm test` passes on the `bedrock` branch again. The test for a stop during the route search, which came
  with Mindcraft-CE's change in 1.7.1-bedrock.1.8.1, took the edition from `settings.js`, which is Bedrock
  there, and then asked for a Java Edition version.

## [1.7.1-bedrock.1.8.1] - 2026-11-19

A release for both editions that brings this fork level with Mindcraft-CE, which has now merged most of the
fixes this fork offered it. Mindcraft-CE's maintainer improved several of them while merging: the bot picks up
an item from another side when the first try doesn't reach it, uses its bare hand with `useToolOn` again, and
stops a walk when told to while still searching for the route; cheat mode's `tillAndSow` and `placeBlock` are
tightened. Built on Mindcraft-CE's `agent-system` branch at commit `ae4b06c`.

### Changed

- `pickupNearbyItems` tries an item from another side when the first spot it walked to didn't reach it,
  instead of walking back to the same spot. Mindcraft-CE's maintainer added this to the fix for picking up
  items from beside them, and this fork takes it from Mindcraft-CE's `agent-system` branch.

### Fixed

- `useToolOn` with `hand` uses the bare hand again outside creative mode. The check for a missing tool
  from 0.1.0 looked for an item called "hand" in the inventory and refused. From Mindcraft-CE's
  maintainer, who added it to that fix when merging it.
- A stop that comes while `goToGoal` is searching for a route ends the search and the walk. The search
  stopped looking, but the walk then started anyway along whatever it had found. From Mindcraft-CE's
  maintainer, who added it to this fork's fix for the path search's time limit when merging it.
- With fair play off and cheat mode on, `tillAndSow` says it failed when the farmland or the crop couldn't
  be placed, and plants nothing on farmland that wasn't placed. It said it was done either way. From
  Mindcraft-CE's maintainer, who added it to this fork's fix for tilling without a seed when merging it.
- With fair play off and cheat mode on, `placeBlock` no longer sends a second `/setblock` for a trapdoor or
  bedrock. Telling a door or a bed by a name that contains "door" or "bed" also caught them. From
  Mindcraft-CE's maintainer, who added it to this fork's fix for those second blocks when merging it.

## [1.7.0-bedrock.1.8.0] - 2026-11-19

A release for both editions. The bot remembers for a while where it met danger (illagers, a mob aiming at
it, an explosion, hits from something it couldn't see), and its walks go round those places, never
stopping it from walking out of one. On Java Edition 1.21.2 and later the bot hears explosions again, and on
Bedrock Edition it knows an evoker by Bedrock's name for it. No fixes to inherited code. Built on the same
Mindcraft-CE commit as 0.1.0.

### Added

- Danger zones, on with `threat_reflexes`: the bot remembers for a while where it met danger, and its walks
  go round those places. Illagers seen (a pillager, vindicator, evoker or ravager) mark a wide place for 20
  minutes; a mob seen aiming at the bot, an explosion heard, and hits from something it couldn't see mark a
  smaller one for 5. Every route the bot plans pays to go deeper into one, more toward its middle, so a
  walk bends round it when that is cheap enough; going back out is free, so a bot inside one always walks
  straight out, and a goal inside one is still reached. A way the bot walked before that leads into one is
  left for a route that goes round. Only what the bot saw or heard makes a zone. The
  behavior log says once when illagers were seen; the model gets no message.

### Fixed

- On Java Edition 1.21.2 and later, fair play's hearing never heard an explosion: those servers send an
  explosion's sound inside the explosion itself, not as a sound of its own. So the creeper reflex never
  backed off from an explosion heard very close, and `!entities` never listed one. It hears them now.
- On Bedrock Edition an evoker was neither a mob that always attacks nor one that fights from afar: Bedrock
  calls it `evocation_illager`, and the lists had only Java's name. So the bot waited for one to show a
  target it never shows, and could pick a fight with it. Both lists know it by either name now.

## [1.6.0-bedrock.1.7.0] - 2026-11-19

A release for both editions. The threat reflexes grow past creepers: a second reflex keeps the bot alive
among every other hostile mob, whatever it is doing, and the fight takes on only a lone mob, when the bot is
fit for it. The bot never looks an enderman in the eye, keeps its errands away from a creeper, and its
reflexes stop repeating the same path search every round. No fixes to inherited code. Built on the same
Mindcraft-CE commit as 0.1.0.

### Added

- A second threat reflex, `mob_safety`, for every hostile mob other than creepers, on with
  `threat_reflexes`. Whatever the bot is doing, even told to `!stay`, it runs from the mobs around when its
  health is under 6; gets behind a wall it has seen when a skeleton, a pillager or another ranged mob aims
  at it (a bow raised or drawn, a crossbow held up), and backs out of range where there is none; backs away
  from two or more mobs coming at it at once, away from all of them together; backs away from a single mob
  when it is too hurt (under half health) or too hungry to fight, or the mob is too strong for a fight
  nobody asked for (a cave spider, a warden, an enderman that was provoked); and gets away when hit twice in
  a few seconds by something it can't see, from the side the hits came from. Other reflexes and the model's
  commands wait for it, and the model hears about the same threat once a minute at most. It has its own
  switch in `!setMode`; `cowardice` keeps its own meaning and stays off by default. On Bedrock, whose server
  shows no mob's target or aim, a mob that always attacks players counts as coming for the bot once in view,
  an archer counts as aiming when it faces the bot, and a hit's side is read from the push it gives.
- With `threat_reflexes` on, the bot never looks an enderman in the eye. Any look that would come close
  to an enderman's head (the idle look-around, a dash away from a creeper, a walk) is lowered to its feet.

### Changed

- While a creeper that isn't lit is within 8 blocks, the reflexes that run errands for an idle bot (picking
  up items, hunting, placing torches, making room for a player) start nothing, and one already walking
  stops. One walked the bot up to a creeper to pick up an item beside it.
- With `threat_reflexes` on, the `self_defense` reflex fights only a lone mob coming at the bot (one that
  has picked a target), and only with the bot at half health or more and fed enough to sprint. It used to
  fight anything hostile within 8 blocks whatever the bot's state: two zombies at once, a passing enderman,
  a skeleton it then chased. A crowd, or a mob too strong to fight, is `mob_safety`'s to back away from.
  A mob the bot fought for 30 s without finishing is left alone for a minute. Its switch and the actions
  that pause it are as before.
- With `threat_reflexes` on, whether the bot can walk to a mob or an item is worked out once and kept for 3 s
  (less if either moves 4 blocks), instead of a new path search each reflex round. The reflexes that hunt,
  pick up items, fight and run away each asked every round, which with mobs about took most of the round.

## [1.5.0-bedrock.1.6.0] - 2026-11-18

A release for both editions. A creeper reflex: the bot backs off from a creeper about to explode, whatever it
is doing, and under fair play it does so the moment it hears the hiss; a creeper that keeps following is hit
and stepped back from, or left behind. Three fixes to inherited code, all offered to Mindcraft-CE. Built on
the same Mindcraft-CE commit as 0.1.0.

### Added

- A creeper reflex, `creeper_safety`, behind a new setting, `threat_reflexes` (on by default). When a creeper
  is about to explode within 7 blocks, or comes within 3, the bot sprints straight away from it, past the
  range its fuse burns within, whatever it was doing: walking to a player, fighting, or told to `!stay`. A
  creeper that keeps following is finished: hit once and stepped back from, when the bot has a weapon that
  kills it in 4 hits or fewer and half its health or more, or else left behind for good. The first step never
  goes into lava or fire or off a drop of more than 2 blocks. While it backs off, other reflexes and the
  model's commands wait for it instead of stopping it, and the model is told once per creeper, in one line.
  It has its own switch in `!setMode`; `cowardice` has no say over it. On Bedrock it works the same, except
  that a creeper that keeps following is always left behind: a Bedrock creeper's own rules aren't measured
  yet.
- Under fair play the creeper reflex also hears: a creeper's hiss close by, or an explosion very close,
  starts a back-off the moment the sound arrives, even with the creeper out of sight around a corner. The
  hiss is remembered as a creeper that may still be lit until the bot has been away long enough for its fuse
  to run down, or sees it with its fuse out.

### Changed

- The descriptions of `!digDown` and `!goToSurface` the model reads say what they do now: under fair play
  `!digDown` digs a staircase, so the bot moves the way it faces as it digs, and `!goToSurface` climbs by
  what the bot has seen above it.

### Fixed

- On Bedrock, the idle look-around looks a baby animal in the eye. It read a baby from Java's metadata, so
  it took every calf for a cow and looked over its head.

- The bot no longer fights a creeper hand to hand. `defendSelf` (and so the `self_defense` reflex) handed a
  creeper to the combat plugin, which followed it to melee range and stood there while it exploded. Both
  now leave creepers out.
- Running from mobs (`cowardice`, `avoidEnemies`) no longer stops to hit a creeper that comes within 3
  blocks; it keeps walking away from it.
- Running from mobs no longer switches off `self_preservation` until it is done, so a bot that flees into
  lava, fire or deep water still gets itself out.

## [1.4.0-bedrock.1.5.0] - 2026-11-18

A release for both editions. Under fair play, skills handed a spot by its coordinates look at the block
before deciding anything from it, instead of naming blocks buried in the ground; `placeBlock` places against
a side the bot can see; `!digDown` digs a staircase that sees each step before it stands on it; and
`!goToSurface` climbs by what the bot knows of the column above it. Three fixes to inherited code, all
offered to Mindcraft-CE. Built on the same Mindcraft-CE commit as 0.1.0.

### Changed

- Under fair play, `!digDown` digs a staircase, one block forward for each block down, the way the bot
  faces, and sees each block it will stand on before it steps onto it. It stops at lava or water it
  uncovers, a drop of more than two blocks, or a block it can't dig, and says which and where. It used to
  dig straight down, checking the blocks under the floor for lava, water or a drop, which a player
  standing there can't see.
- `!goToSurface` climbs to the highest ground the bot knows of above it, looks again from there, and stops
  under open sky with a way to step out sideways. Under fair play it used to read the surface's height from
  the world data and name it before the bot could have seen it. With fair play off the first trip still
  goes all the way up; on either, it no longer stops at the bottom of a pit open to the sky.

### Fixed

- Under fair play, skills given a spot by its coordinates (`!placeHere`, the `placeBlockAt` tool, and
  `breakBlockAt`, `placeBlock`, `tillAndSow` and `useDoor` in generated code) look at the block there
  before deciding anything from it. When the bot doesn't know it, it walks within three blocks and looks;
  a block still hidden is reported as one it can't see. They used to read it from the world data and say
  what it was ("Skipping ... because it is lava", "diamond_ore in the way"), even buried in the ground, so
  they could be used to look inside it.
- Under fair play, `placeBlock` places against a side the bot can see. It took the first solid neighbor,
  often by its side facing away from the bot, and the placement was then refused.
- `breakBlockAt` at a spot whose chunk isn't loaded walks there and looks, instead of failing with an error.
- `placeBlock` says why a placement failed ("Failed to place torch at (1, 64, 2): ..."). It said only that it
  failed, so the model couldn't tell a block in the way from a side out of reach, and tried the same again.
- With fair play off and cheat mode on, `placeBlock` sends a second `/setblock` only for a door's top half or
  a bed's head. It sent both of them for every block it placed, each failing with an error on the server.
- With fair play off and cheat mode on, `tillAndSow` with no seed tills the block instead of crashing, and
  waits for its blocks to be placed before it says it is done.

## [1.3.0-bedrock.1.4.0] - 2026-11-18

A release for both editions. Fair play closes gaps in what the bot knows and does: the combat plugin no
longer hits through walls, a mob that slips out of view is known only where it was last seen, sight sees a
mob by the side of its body and gets shulker boxes, pistons and block edges right, and fair play checks its
own wiring at each spawn. The bot hears doors, chests, footsteps and explosions. Fixes to inherited code,
three of them offered to Mindcraft-CE. Built on the same Mindcraft-CE commit as 0.1.0.

### Added

- The bot hears doors, trapdoors and fence gates, chests, barrels and shulker boxes opening and closing, a
  mob's footsteps, and explosions, on both editions, as it already heard mobs: `heard: door (opened) (east,
  near)`. One whose spot is in view is left out, as a mob in view is; an explosion is always listed.
- Fair play checks its own wiring each time the bot spawns: a block buried under the bot must be unknown to
  the searches every command and skill makes. If it isn't, the bot refuses every action and says why. A
  mistake in how fair play is hooked in used to leave the bot seeing through walls without a word.

### Changed

- A block search that runs out of its 200 ms and answers from part of the world now says so in the log, at
  most once a minute, and `tests/live/fairplay_scenarios.js` reports how many searches were cut short.

### Fixed

- Under fair play the combat plugin no longer hits a mob through a wall. It swings from its own timer for as
  long as its target is within its range, and those swings weren't checked: on a test server it hit a
  zombie sealed in stone five times in four seconds. Its swings now land only on a mob within reach that
  the bot saw within the last second.
- Under fair play, `attackEntity` told to land one hit walks within a survival player's reach of the mob
  first. It swung from up to five blocks away, and fair play refused a swing from beyond three.
- `useDoor` with no position goes to the nearest door of any kind, found with one search. It searched once
  for each of the twenty-odd kinds of door and took the first kind it found, not the nearest door.
- `!stop`, or the bot dying, while a new action is taking over from the one running now stops the new one
  too, and any action still waiting to start. The new one used to start anyway, a moment after the stop.
- The bot's surroundings say "unknown" for a spot it has no block for, instead of "air". Under fair play
  that is any spot it hasn't seen; without it, a spot in a chunk that isn't loaded. Either way "air" told
  the model there was open space there.
- A mob half out from behind a corner is seen. Sight looked only along the middle of its body, so a mob
  whose side was in plain view stayed hidden until its middle came out too.
- A mob that slips out of view is known for its 3 seconds where it was last seen, not where it has gone. A
  skill handed it during that time could follow it behind the wall. Reach and sight for hitting it are
  still judged on the mob itself.
- A line of sight that passes exactly along one block's edge is no longer hidden by that block when the
  other side of the edge is open. Which way the line ran used to decide it.
- Fair play's sight takes a shulker box for the solid box it looks like, so the bot no longer sees through
  one, and sees past a piston that has pushed its head out, as past a stair or a slab. The game data rates
  shulker boxes as letting light through, and a piston as a full block whatever its state.
- `fair_play_custom` refuses a number out of range at startup: a field of view of 0 or over 360 degrees, or a
  negative or infinite `entity_distance` or `hearing_radius`. Such a number used to be taken as it was.
- Model-written code no longer stalls the agent when a skill hands back data that refers to itself. The copy
  that keeps live objects away from that code followed every route through such data, up to six levels deep.

## [1.2.2-bedrock.1.3.1] - 2026-11-18

A release for the people making releases: nothing a player sees changes. The perception timing bench now
measures every release on the same land and fails one that made fair play's perception clearly slower. Built
on the same Mindcraft-CE commit as 0.1.0.

### Added

- A timing record for each release: the perception bench, `tests/live/fairplay_perception_bench.js`, now
  starts its own server on a world of normal terrain from a fixed seed, and compares its timings with the
  last release's, kept with the seed and game version in `tests/live/perception_bench_results.json`. It
  fails when fair play's perception got more than half again slower, and `--record` saves a release's
  result. Making a release now runs it.

## [1.2.1-bedrock.1.3.1] - 2026-11-18

A fix release for both editions: the pathfinder patch Mindcraft-CE pins takes the pathfinder's own fix for
slantwise steps past solid corners. Fixes found in mineflayer are offered there. Built on the same
Mindcraft-CE commit as 0.1.0.

### Fixed

- The pathfinder no longer plans a slantwise step past a solid corner, or a slantwise jump onto a raised
  block, for any skill. Its walker can't take such a step, so a bot walking with its own movement settings
  (fighting, collecting blocks) stood still at each turn of a tunnel one block wide. `goToGoal` and
  world-memory travel already went round those corners.

## [1.2.0-bedrock.1.3.0] - 2026-11-18

A release for both editions. World memory no longer takes a change that happened in plain view for news, and
the seen-world map that stood in when world memory is off is gone. Fixes to inherited skills, NPC goals, the
Novita provider and the MindServer, most of them also offered to Mindcraft-CE. Built on the same Mindcraft-CE
commit as 0.1.0.

### Removed

- The seen-world map, the smaller memory that stood in when `world_memory` is off. With world memory off,
  the bot now remembers nothing out of view and has no `!recall`, and an empty-handed search no longer
  points it at memory it doesn't have. The `bots/<name>/seen/` folders it saved are no longer read and can
  be deleted. World memory, on in the shipped settings, is unchanged.

### Fixed

- Item goals for things that can't be crafted, such as raw meat, wool or an ore's drop, no longer crash, and
  hunting for one runs. The goal treated "no recipe" as a list of recipes, and the hunting loop stored each
  attack's result in a variable it never declared.
- `craftRecipe` says so when it has no free spot for its crafting table, or the table can't be placed, and
  crafts nothing. It crashed on the missing spot, and after a failed placement tried the recipe with no table.
- `craftRecipe` asked for something with no crafting recipe, such as raw meat or a misspelled name, says so
  instead of crashing.
- Worn armor is no longer counted as carried. `!inventory` listed a worn helmet twice, once among the items
  and once under WEARING, and recipes counted it as material in the bag. An NPC goal for a piece of armor is
  still met by one the bot wears.
- With a Novita model, a conversation too long for the model is retried without its oldest turn, as meant.
  The retry crashed instead.
- A Bedrock agent set to a version that can't work no longer stays listed on the MindServer with no process
  behind it, its name refused when tried again from the page.
- `!attack` with no mob type says so, instead of pausing the bot's cowardice and looking for a mob with no
  name.
- After `!attackPlayer`, the bot says which player it killed, instead of "Successfully killed player."
- World memory no longer reports a change that happened in plain view as news, on either edition. A bot that
  stood a quiet minute looking at a wall took the wall coming down for something that happened while it was
  away, and a block it had not seen for minutes could count as watched because others near it were in view.

## [1.1.1-bedrock.1.2.1] - 2026-11-17

A documentation release for both editions; the code is unchanged. Built on the same Mindcraft-CE commit as 0.1.0.

### Added

- `docs/upstream.md`: every fix this fork has offered back to Mindcraft-CE and to the libraries it uses, each
  linked to its pull request, and how to work on a fix in one of the library forks.
- The README lists what each Java live test script checks. `docs/bedrock.md` notes quirks of the Bedrock server
  that need no fix, and a few things that can make a Bedrock test run fail for reasons outside the bot.

## [1.1.0-bedrock.1.2.0] - 2026-11-17

A release for both editions. On Bedrock Edition, fair play holds the bot to a Bedrock player's reach, `digDown`
after a walk takes the bot down its hole, Mindcraft's lists of Java block names hold for Bedrock's names, a loom
keeps the dyes it doesn't use, the bot eats as the game's client does, and a hungry bot that isn't eating says
why. The loom and eating fixes are in the Bedrock adapter, which the `bedrock` branch now pins. On Java Edition,
the reach switches now start at `"survival"`, the game's own reach, which is the same 4.5 and 3 as before. The
Bedrock live tests gain a ready-made server to run against. Built on the same Mindcraft-CE commit as 0.1.0.

### Added

- A throwaway Bedrock server for the Bedrock live tests, ready to start: `tests/live/bedrock-server/` holds its
  Docker Compose file and a console script that also works on an Apple silicon Mac, where the server image's
  own console command can't find the server. `tests/live/bedrock_all.js` runs all seven Bedrock live scripts in
  turn, each into its own log, with a line for each. `tests/live/bedrock_spawn_check.js` shows what stands at
  the test world's spawn and, with `--clear`, takes it away: leftovers there lift the spawn, and the scenes with
  it, until several scripts fail at once while building them. `docs/bedrock.md` says how to use all three.

### Fixed

- On Bedrock, a loom keeps the dyes a pattern doesn't use. Given a stack of dye, the Bedrock adapter put the
  whole stack into the loom and used one, and the server kept the rest. The fix is in the Bedrock adapter,
  which the `bedrock` branch now pins. The enchanting table, the grindstone and the smithing table were
  checked on a server too, and work.
- On Bedrock, `digDown` straight after a walk takes the bot down the hole it digs. A walk can leave a Bedrock
  bot up to a third of a block off the middle of its block, standing partly on the next one, so it dug the
  hole and stayed on top. Before it digs the block under its feet, the bot now steps to the middle of its
  block, as a player would.
- On Bedrock, Mindcraft's lists of blocks, written in Java's names, now hold: `placeBlock` builds over a thin
  layer of snow and treats a block of snow as in the way (Bedrock calls them `snow_layer` and `snow`; before,
  it dug out the layer and built over the block), and the checks for water and lava in `digDown`,
  `breakBlockAt` and the reflex that keeps the bot alive take Bedrock's `flowing_water` and `flowing_lava` for
  water and lava too. Each check asks for the Java name of the block in front of the bot.

### Changed

- On Bedrock, fair play's reach guard holds the bot to a Bedrock player's reach: 5 blocks to a block and 3 to a
  mob. It used Java's numbers, 4.5 and 3, so a block a Bedrock player could dig was out of the bot's reach.
  The `reach_blocks` and `reach_entities` switches now start at `"survival"`, the reach of the game being
  played; a number set by hand still wins.
- On Bedrock, the bot eats the way the game's own client does: it marks the moment it starts eating, and lets
  go of the food when a meal doesn't finish, so the server doesn't still have it eating when the next meal
  starts. The change is in the Bedrock adapter, which the `bedrock` branch now pins.
- On Bedrock, a hungry bot that isn't eating now says why in its log: a window is open, it is asleep, a meal
  is still under way, it holds nothing it may eat, its hunger can't be read, or the game's ticks have stopped
  so it never looks. Each reason is repeated at most every 30 seconds.

## [1.0.0-bedrock.1.1.0] - 2026-11-17

A Bedrock Edition release: the bot can trade with villagers and knows which biome it is in, takes and puts
amounts spread over several stacks, and says why a meal failed. The fixes are in the libraries: the Bedrock
adapter and the pathfinder, which the `bedrock` branch now pins, and the game data, which both branches pin.
Java Edition is unchanged. Built on the same Mindcraft-CE commit as 0.1.0.

### Added

- On Bedrock, the bot can make a trade with a villager (`tradeWithVillager`). The Bedrock adapter marked one
  part of its request to the server with the number that part had before 1.26.60, so the server dropped
  every trade; the `bedrock` branch now pins an adapter that reads the number from the game version, and this
  fork no longer refuses trades.

### Changed

- On Bedrock, taking from and putting into a chest, a barrel or a shulker box moves the amount asked for from
  as many stacks as it takes, and tops up a stack of the same item before it uses an empty slot, as on Java.
  Before, taking an amount spread over two stacks stopped part way and said the inventory had no room. The
  fix is in the Bedrock adapter, which the `bedrock` branch now pins.
- On Bedrock, the pathfinder no longer moves the bot to the middle of its block when it stops: the server
  refuses that move and corrects the bot. The bot now stays where it stopped. The fix is in the pathfinder,
  which the `bedrock` branch now pins.
- On Bedrock, a meal that fails or gets stuck is now said in the bot's log: which step (taking the food in
  hand, or eating it) and why. Before, a bot that stayed hungry with food in its pockets gave no reason. The
  same message is repeated at most every 30 seconds.

### Fixed

- On Bedrock, the bot knows which biome it is in. It was always "unknown": the Bedrock adapter never read
  biomes from the chunks a current server sends, and the game data numbered Bedrock's biomes alphabetically
  where a chunk carries Bedrock's own numbers. Both are fixed in the libraries, which `main` (the game data)
  and the `bedrock` branch (the adapter) now pin.

## [1.0.0-bedrock.1.0.2] - 2026-11-17

A Bedrock Edition patch: four mistakes in the Bedrock adapter that this fork had worked around are now fixed
in the adapter itself, which the `bedrock` branch now pins, and the workarounds are gone. Java Edition is
unchanged. Built on the same Mindcraft-CE
commit as 0.1.0.

### Changed

- On Bedrock, taking from and putting into a barrel or a shulker box is done by the Bedrock adapter's own
  calls, as for a chest. The adapter now names those containers' slots as Bedrock does; this fork had made
  the moves itself until it did.
- On Bedrock, a barrel opened again straight after it was closed (as chest sorting does) opens as soon as
  the server has shut it, instead of on a second click a second later. The Bedrock adapter now waits for
  that itself.
- On Bedrock, the bot's `move` event, from which world memory lays its trail, comes from the Bedrock adapter
  on every tick the bot moves or turns, as on Java. This fork had fired it itself until the adapter did.
- On Bedrock, closing a villager's trade screen, and not handing back another villager's trades when one
  opens nothing, are done by the Bedrock adapter. This fork had put both right itself until it did.

## [1.0.0-bedrock.1.0.1] - 2026-11-17

A Bedrock Edition patch: a steadier live test, and how to run the Bedrock test server on an Apple silicon
Mac. Java Edition is unchanged. Built on the same Mindcraft-CE commit as 0.1.0.

### Fixed

- The Bedrock skills live test no longer fails now and then on shearing a sheep. A plain summon on Bedrock
  makes a lamb one time in twenty, which can't be sheared, and wool of another color went uncounted once the
  bot had picked it up. The scene now summons an adult sheep and counts wool of any color.

### Changed

- [docs/bedrock.md](docs/bedrock.md#a-throwaway-server) says how to run the throwaway Bedrock server on an
  Apple silicon Mac: under Docker Desktop's emulation the image's console command can't find the server, and
  the page gives one that can.

## [1.0.0-bedrock.1.0.0] - 2026-11-16

Version 1, of both editions. Bedrock Edition joins the project: its code is on `main` with Java Edition's,
behind the `minecraft_edition` setting, and runs on the libraries the `bedrock` branch pins, which are not
released with Bedrock support yet. A version now has a part for each edition: Java Edition's 1.0.0, Bedrock
Edition's 1.0.0. For Java Edition this release brings fixes only. Built on the same Mindcraft-CE commit as
0.1.0.

### Added

- A setting, `minecraft_edition`: `"java"` (the default on `main`) or `"bedrock"` (the default on the
  `bedrock` branch, with `minecraft_version` `"auto"` and `port` 19132). Set to `"bedrock"`, the bot is
  started for a Bedrock Edition server: `minecraft_version` is then a Bedrock version such as `"1.26.60"`
  (or `"auto"`), a port of `-1` means Bedrock's usual 19132, and `auth: "microsoft"` signs in with an Xbox
  account. A Java version left in `minecraft_version` is refused with a message that says what to set. This
  is the connection; the lines below say what else works on Bedrock.
- On `main`, which doesn't install the Bedrock libraries, a bot set to Bedrock stops at once with a message
  that says to use the `bedrock` branch, or to set `minecraft_edition` to `"java"`. Before the libraries
  were checked, it failed deep inside mineflayer.
- The bot can join a current Bedrock Dedicated Server. Servers from 1.26.60 take a direct connection through
  a short HTTP exchange on their game port, which no released `bedrock-protocol` speaks; the open upstream
  work for it is now part of the pinned set. Checked against a dedicated server on 1.26.60: the bot joins,
  spawns in survival, reads the blocks around it and chats. The server shows a key during that exchange. The
  bot accepts it and prints it; a stock server makes a new key at every start, so there is nothing to
  compare it with.
- [docs/bedrock.md](docs/bedrock.md): what works on Bedrock Edition, what doesn't, how to try it, and how to
  test it. A live test, `tests/live/bedrock_smoke.js`, runs against a throwaway Bedrock server: joining,
  seeing blocks, chat, walking, digging, placing, a chest and crafting. It passes on 1.26.60 and on 1.26.63,
  which speaks the same protocol. The whole agent was also started there and answered a player through a
  model.
- A second live test, `tests/live/bedrock_skills.js`, runs Mindcraft's stock skills on a throwaway Bedrock
  server, each in a scene of its own, and checks the world afterwards. All 39 scenes pass on 1.26.63 with
  fair play off: gathering and mining, building, crafting, smelting, chests, farming, fighting, sleeping,
  doors, buckets, villagers, and walking to, following and handing things to another player.
  [docs/bedrock.md](docs/bedrock.md#skills) lists the skills, and the one that doesn't work yet.
- A Bedrock bot eats when it is hungry, as the Java bot does. The plugin that does it on Java can't be
  loaded on Bedrock, so the Bedrock module has its own, with the same switches and the same numbers: it eats
  the most filling food it holds that isn't on the banned list, then holds again what it held before.
- A chest opened on Bedrock is the same kind of object as on Java, with `deposit`, `withdraw` and `close` on
  it, so code written for Java chests has something to work with.
- On Bedrock the bot can use an item it just crafted, and an item it just took out of a chest. Both were
  refused by the server: the Bedrock adapter lost the number the server gives each stack. Fixed in the
  mineflayer branch the `bedrock` branch pins.
- On Bedrock a click on a block is no longer ignored when the block changed after the bot looked it up. A
  Bedrock click names the block it lands on, and the adapter named the one it was handed, not the one that
  is there. Fixed in the mineflayer branch the `bedrock` branch pins.
- On Bedrock a block put back where the bot dug stays there. The server was never told that the bot had let
  go of a block it broke, and kept breaking whatever turned up in that spot next, leaving an item on the
  ground each time. Fixed in the mineflayer branch the `bedrock` branch pins.
- On Bedrock the bot no longer hangs in the air beside a hole. When the bot stops walking, the pathfinder
  shifts it to the middle of its block; a Bedrock server refuses that, and the adapter took only the height
  from the server's answer. The two then disagreed about where the bot stood, and at the rim of a hole it
  fell and was put back up without end. A bot that is standing still now goes where the server says it is,
  so after a walk it may stand a little off the middle of its block. Fixed in the mineflayer branch the
  `bedrock` branch pins.
- On Bedrock the bot can fill a bucket and empty one. Bedrock wants a bucket used on the water or the block
  in view, and the adapter used it in the air. Fixed in the mineflayer branch the `bedrock` branch pins.
- On Bedrock the bot no longer stops short of where it walks after a pause. When the bot had been busy for a
  moment (looking around for a door, say), the adapter made up every tick it had missed in one step, and the
  bot jumped ahead of where the server had it. The walk counted itself done there, and a second later the
  server pulled the bot back to where it started. So `useDoor` stopped short of the door, and shearing a
  sheep sometimes did nothing. Fixed in the mineflayer branch the `bedrock` branch pins.
- On Bedrock the stock crafting skill works, in the bot's own grid and at a crafting table. A Bedrock server
  sends its recipes when the bot joins, and the adapter keeps them in a layout of its own; the skills now
  get them in the layout they have on Java, a recipe that takes "any planks" included.
- On Bedrock the bot can till soil and plant on it. A click on a block now waits, for a moment at most,
  until the bot has seen what the click did. Code written for Java sends the next click straight away, and a
  Bedrock server ignores a click that still names the block from before.
- On Bedrock the bot finds a bed to sleep in. Bedrock has one bed block for every color, named `bed`; the
  skill looked only for Java's names, which end in `_bed`.
- The bot's status says "Biome: unknown" on Bedrock. Biomes are not read there yet, and the bot stopped with
  an error when it built its status for the model.
- Fair play's sight works on Bedrock. With fair play on, the bot knew blocks it could not have seen, such as
  the ground under its feet and ore inside rock: Bedrock numbers block states by hash, and fair play's list
  of what hides what came out empty. It now knows only what is in view, as on Java. A new live test,
  `tests/live/bedrock_perception.js`, checks it on a server.
- With fair play on, a Bedrock bot hears a mob cry out when it is hurt or dies, as a direction and a rough
  distance, and notices when the server makes it an operator. Both listened for Java's packets only. A mob's
  everyday noises are still not heard: a Bedrock client makes those up itself, and the server never sends
  them.
- World memory keeps a Bedrock world's files apart from other worlds', by a hash of the seed the server
  sends. Before, every Bedrock world was told apart only by the server's address.
- World memory works on Bedrock in part. It remembered a door's state as nonsense, and didn't know a Bedrock
  bed, spawner or beetroot for what they are: it read block states the way Java numbers them, and knew only
  Java's names. It now reads Bedrock's states, and judges Bedrock's names by the Java blocks they stand for,
  while keeping Bedrock's names. A double chest is one thing, paired by what its two blocks say of each
  other, which on Bedrock is not in their states. A new live test, `tests/live/bedrock_memory.js`, checks it
  on a server.
- A live test, `tests/live/bedrock_fair_play.js`, runs fair play as a whole on a Bedrock server, installed
  the way the agent installs it: skills that find and walk to only what the bot has seen, the reach guard,
  the reflex to flee a monster once it is in view, model-written code, refusing to act as an operator or in
  creative mode, and never sending a command. It passes on 1.26.60.
- Chest sorting works on Bedrock. A move in a chest is one item stack request there, not clicks on a cursor,
  and a barrel's slots go by another name than a chest's, which the server holds a request to. A new live
  test, `tests/live/bedrock_storage.js`, sorts a chest of part stacks, a full chest, and a chest, a double
  chest, a barrel and a trapped chest together on a server, and takes from and puts into a chest by name. It
  passes on 1.26.60.
- World memory works on Bedrock as the agent runs it. A new live test,
  `tests/live/bedrock_memory_scenarios.js`, installs it with fair play on a Bedrock server and checks what
  the bot is told: a double chest opened and walked away from, recalled with what was in it and the way
  back; the trail; a saved place; what a sign says; and the hut that went up and the chest that went away
  while the bot could not see, told once. It passes on 1.26.60.

### Changed

- On the `bedrock` branch, the libraries that speak Minecraft Bedrock Edition 1.26.60 are installed:
  mineflayer with the Bedrock edition adapter, the libraries under it with their Bedrock changes, and the
  `bedrock-protocol` transport. None of it is released, so each is pinned by commit to a branch that holds
  the Bedrock work on top of the 26.3 work (listed under [For Bedrock
  Edition](docs/core-hooks.md#hooks-for-bedrock-edition)). The bot uses them only when `minecraft_edition` is
  `"bedrock"`; set to `"java"`, it plays Java Edition exactly as before.
- Installing the `bedrock` branch has two wrinkles. npm warns that three packages want Node 24; they run on
  Node 22. And one of the new packages builds a binary with CMake on most machines (Apple silicon and
  current Linux among them), which fails `npm install` where CMake is missing. Run `SKIP_BUILD=1 npm
  install` to skip that build; the bot does not need the binary.

### Fixed

- `useDoor` walks straight through a door that is already open. It turned to the corner of the door's
  block instead of the doorway, and walked into the edge of the open door. A shut door hid this: opening
  it turns the bot to face it.
- Baby villagers are no longer taken for adults. `!entities` listed them among the adults, with a
  profession, and the trading skills walked up to one and tried to trade. The check compared the game's
  "is a baby" flag with 1, which it never equals. Now a baby is listed as one, and trading with it is
  refused with the reason.
- Villagers' jobs are known again on Minecraft 26.x. Their job and level moved to another metadata entry
  in 26.1, so `!entities` listed every grown villager as "Adult", with no job or level.
- World memory keeps what a sign says. A sign was remembered without its text: memory asked for the
  block in a way the real bot can't answer, and the error was quietly passed over.
- The bot no longer stops answering when it stands in a biome the installed game data has no entry
  for, such as on a server newer than the data. Its status then says "Biome: unknown". Before, building
  the status failed, and every message got the "having trouble" reply.
- On Bedrock `useDoor` finds an oak door by itself, and walks through a door that is already open. It looked
  for the oak door by Java's name, `oak_door` (Bedrock's is `wooden_door`), and read whether a door was open
  from Java's `open`, so it took every Bedrock door for shut and closed an open one in its own way.
- On Bedrock `!entities` names each villager's job and level and lists children apart, and
  `!showVillagerTrades` shows a villager's trades. Bedrock names villagers `villager_v2` and keeps the job
  and level in fields of its own, which Mindcraft read the Java way, and showing a jobless villager's trades
  showed those of the villager opened before it. Making a trade is refused for now, so the bot keeps what it
  would have paid with: on a current server the trade took the goods and never happened.
- On Bedrock the hunting reflex leaves young animals alone, as on Java. It read a mob's age where Java keeps
  it, which a Bedrock mob never fills in, so every calf passed for a cow. Bedrock keeps it among the mob's
  named flags, and the Bedrock module now answers from there.
- On Bedrock world memory lays its trail all along a walk. The Bedrock adapter fired the bot's `move` event
  only when the server corrected the bot or moved it, not on every tick the bot moved as mineflayer does on
  Java, so a walk left a few crumbs far apart, and a quick one read as a teleport. The Bedrock module now
  fires it after every tick in which the bot moved or turned.
- On Bedrock world memory keeps what a sign says. A current Bedrock sign keeps each side's text in a field
  of its own, and the library's reading of a Bedrock sign looks for the single field older signs had, so
  every sign was remembered blank. The Bedrock module now reads both sides.
- On Bedrock the bot can take from a barrel and put into one by name (`!takeFromChestAt`, `!putInChestAt`).
  The server refused both: the adapter's calls name a chest's slots whatever is open. A barrel (and a
  shulker box) now gets the same moves chest sorting makes, under its own name. A chest keeps the adapter's
  calls.
- On Bedrock a barrel opened again just after it was closed opens. The click named the barrel as still open,
  which it no longer was, and the server ignored it; now a click that brings no window is made once more, a
  second later. And an open that was given up on no longer takes the window of the open after it and closes
  it.
- Code the model writes runs on a Bedrock bot. Once the bot had joined a current Bedrock server, the sandbox
  that code runs in could not be set up, so `!newAction` failed every time, with fair play on or off: a
  library the connection loads leaves a property on JavaScript's `Reflect` that the sandbox can't remove.
  The bot now loads that library itself before it connects, with that property left removable.

## [0.7.0] - 2026-11-15

The bot plays Minecraft 26.3, on mineflayer and the libraries under it pinned to their open 26.3 work.
Built on the same Mindcraft-CE commit as 0.1.0.

### Added

- Minecraft Java Edition 26.3, the current release. `minecraft_version` in `settings.js` is now `26.3`;
  set it to match your server, or to `"auto"`. The live tests run a 26.3 server and need Java 25. No
  mineflayer release supports 26.3 yet, so mineflayer and four of the libraries under it come from
  GitHub, pinned by commit to the open 26.3 work (listed in
  [Dependencies Pinned to a Branch](docs/core-hooks.md#dependencies-pinned-to-a-branch)). They go back to
  npm releases once those support 26.3.

### Fixed

These are fixes to code inherited from Mindcraft-CE. Each is its own commit, so it can be offered upstream.

- On 26.3 the bot is no longer kicked with "Invalid move player packet received" soon after it starts
  walking. Mindcraft-CE holds back a position packet sent too soon after the last and sends it later; with a
  client that ends each game tick itself, as the 26.3 libraries do, that moved the packet into the next tick
  beside that tick's own, which 26.3 servers refuse. Such a client is no longer throttled.

## [0.6.0] - 2026-11-15

The bot plays Minecraft 26.1, and builders and `useDoor` know the newer woods and doors. Built on the same
Mindcraft-CE commit as 0.1.0.

### Added

- Minecraft Java Edition 26.1 (26.1, 26.1.1 and 26.1.2). `minecraft_version` in `settings.js` is now
  `26.1.2`; set it to match your server, or to `"auto"`. The live tests run a 26.1.2 server and need Java 25.
  `minecraft-data` moves to 3.119.0, which fixes 26.1's list of entity attributes (the bot misread its own
  movement speed with 3.117.0).

### Fixed

- With `world_memory` off, a game update no longer brings remembered blocks back in the wrong state. The
  seen-world map saved each block's state as the game's number for it, and an update renumbers them, so a
  door could come back open, or a crop grown, though the bot had seen otherwise. The map now saves the game
  version, and under another version it keeps the blocks but not their states.

These are fixes to code inherited from Mindcraft-CE. Each is its own commit, so it can be offered upstream.

- Builders use the wood they carry when a blueprint names none. Dark oak counted as oak, and a dark oak tree
  as a wood called "dark", so the bot went looking for oak. Pale oak and poplar are known woods too.
- `useDoor` finds copper, pale oak and poplar doors. Its list of doors predated them.

## [0.5.0] - 2026-11-15

Under fair play the bot plans its routes over what it has seen, not over every loaded block. Built on the
same Mindcraft-CE commit as 0.1.0.

### Added

- Fair legs: under fair play the bot plans its routes over what it has seen, not over every loaded block.
  The pathfinder used to know of caves the bot had never entered, how thick a hill was before digging into
  it, and where lava lay behind rock. Now a cell the bot has never seen counts as open ground, to walk
  through or stand on. The bot sets out straight for the goal, and plans again when the way ahead comes
  into view and is not as it believed. A wall it has seen before is walked round from the first step. Every
  command, skill and plugin that walks is covered. `"route_planning": "all"` in `fair_play_custom` gives
  the old planning back. See [How the Bot Plans a Route](docs/fair-play.md#how-the-bot-plans-a-route).

### Changed

- A trip to beyond the chunks the server has sent is planned at once. It used to end in "Path not found,
  but attempting to navigate anyway using destructive movements", because the pathfinder could not plan
  into chunks it had not been sent.
- Only mobs the bot knows of make a route cost more. A mob behind a wall used to count.

## [0.4.0] - 2026-11-15

A world keeps its memory and chest owners across LAN sessions, and travel and item pickup stop digging and
stalling where they had no need to. Built on the same Mindcraft-CE commit as 0.1.0.

### Changed

- World memory and the chest book follow the world, not the server's address. A world opened to LAN gets a new
  port every session, and the bot used to start over each time, forgetting even whose chests were whose. A world
  is now known by its seed, or by the `world_id` setting. Memory saved under the old address is carried over the
  first time the bot is back in that world, and the old folder is left as it was.

### Fixed

- After the bot's first death, world memory stopped marking the blocks it dug as its own, so a hole it dug
  itself could later be reported as a place that had changed. It now keeps track however often the bot dies.

These are fixes to code inherited from Mindcraft-CE. Each is its own commit, so it can be offered upstream.

- Travel no longer gives up looking for a walkable route after 40 ms. `goToGoal` meant to search for a
  second, but read only the pathfinder's first slice, so a route that took longer to find counted as none and
  the bot dug and towered its way in a straight line instead.
- Travel no longer stalls at the turns of a tunnel one block wide. The pathfinder planned a diagonal step past
  the corner that the bot is too wide to take, stood still and planned it again; `goToGoal` now goes round
  such corners in two straight steps.
- Fetching dropped items no longer digs or places blocks to stand in the item's own cell. The bot walks to
  where it can reach the item, as a player would, and digs or places only when walking can't get close and
  the caller allows it (as mining does).

## [0.3.0] - 2026-11-14

The bot sorts chests, keeps whose each chest is, and can be told which chest to use. Built on the same
Mindcraft-CE commit as 0.1.0.

### Added

- **Chest sorting.** One instruction and the bot tidies a player's chests, trapped chests and barrels:
  part stacks are merged, each kind of item is put together from the first slot, and related kinds (tools,
  food, minerals, wood and so on) share a chest. It is on by default, works with fair play on or off, and
  `chest_sorting: false` leaves the commands out. See `docs/chest-sorting.md`.
  - **Nothing is sorted by default.** The bot keeps whose each chest is (a player, `shared`, its own, or
    unknown) and how it may be sorted: `asked` (only when a player asks), `always`, or `never`. Players
    tell it, and the latest word wins.
  - `!sortChests(whose, distance)` sorts one owner's chests together, or with `approved` every chest
    marked `always`. `!sortChest(x, y, z)` sorts one chest by itself. `!chests(distance)` lists the chests
    the bot knows of. `!markChest` and `!markChests` record what a player says about one chest or about
    all the ones in view.
  - A sort never moves items between the chests of different owners, and covers only chests the bot can
    see from where it stands: "sort my chests" means the ones in this room.
  - Every sort ends by saying which chests it left alone and why, so the bot can ask whose an unclaimed
    chest is.
  - On its own idea the bot sorts only its own chests and those marked `always`. A player is never
    refused.
  - A chest the bot places is its own when that was its own idea, and the player's when it was doing what
    a player asked. One it digs up is forgotten.
  - A double chest is one chest. A full chest is sorted by swapping, so no free slot is needed.
  - A group of items stays in the chest that already holds most of it. Otherwise it goes to the chest
    that is least full for its size.
  - The bot's own inventory is left as it was: it carries chest items only in slots that were empty.
  - A chest within reach is opened from where the bot stands. It walks only to one it cannot reach, and
    that walk never digs or places a block.
  - If a chest changes while the bot works, it notices, puts down what it is carrying and plans again.
    A chest that will not open is left out and named. Nothing is lost either way.
- **Chest commands that say which chest.** `!viewChestAt(x, y, z)`, `!takeFromChestAt(x, y, z, item_name,
  num)` and `!putInChestAt(x, y, z, item_name, num)` look in, take from and put into the chest, trapped
  chest or barrel at a position, where `!viewChest`, `!takeFromChest` and `!putInChest` use whichever
  chest is nearest. They say whose the chest is, walk to it without digging or placing, and report
  what really moved when not all of it fitted. They come with chest sorting (`chest_sorting`).
- Live scenarios for chest sorting (`tests/live/storage_scenarios.js`), on a real server with no model
  calls: the server console fills the chests and reads them back itself. In a room several players
  share, every chest a sort was not approved for is checked to be slot for slot as it was.
- A scenario that tells the whole agent about chests in plain words (`tests/live/storage_agent_scenarios.js`):
  "that chest is mine", "sort my chests", "keep them tidy". It runs on recorded replies with no model.
  With `--live-model` it uses the model in `andy.json`, which costs money, and reports how often each
  step came out right over several runs.

## [0.2.0] - 2026-11-14

The bot remembers the world it has seen, and walks back the way it came. Built on the same Mindcraft-CE
commit as 0.1.0.

### Added

- **World memory.** The bot remembers the world the way a player who has been there does. It is on by
  default, needs fair play on, and `world_memory: false` turns it off. See `docs/world-memory.md`.
  - **Every block it has seen,** not only notable ones, per server, world and dimension.
  - **Things:** containers, workstations, doors, beds, signs, portals and ores, with their state and when
    they were last seen. A double chest, a bed and a door are each one thing.
  - **Container contents,** taken when the bot opens a container and again when it closes it.
  - **Fields and herds:** crops per area with how many were ripe, and the animals it saw.
  - **A trail** of where it has walked, which `!recall` uses to say how long a known way takes.
  - **Travel follows the trail.** A trip to somewhere the bot has been walks the way it came, in hops
    that neither dig nor place, instead of digging in a straight line. Every command and skill that
    walks does this by itself. A way found blocked is said once, and the bot looks for a way past.
  - **Places:** chests, workstations, beds, doors and signs close together become a site with no one
    having to save it, and it can be named later.
  - **Change notes:** when a place is not as the bot remembers it, one sentence is added to the result of
    the action it was doing, such as "Noticed at the base: Gone: chest 2. New: oak_planks 42."
- `!places` lists the places the bot knows and what is at each. `!namePlace` names the place it stands in.
- Live scenarios for world memory (`tests/live/memory_scenarios.js`, `tests/live/navigator_scenarios.js`),
  on a real server with no model calls.

### Changed

World memory is on by default, so each of these applies unless `world_memory` is set to `false`:

- `!recall` takes any text: a block type, a kind of thing ("chest", "door"), an item in the containers
  the bot opened ("iron"), an animal, a crop, a place name, or "changes". With world memory off it is
  unchanged.
- `!rememberHere` and `!goToRememberedPlace` keep their names as places in world memory. Places saved
  earlier are carried over, and nothing is lost if world memory is turned off again.
- Searches such as `!searchForBlock` remember every kind of block the bot has seen, not only notable
  ones.
- Every command and skill that walks follows the trail when the bot knows a way, as described above.
- The notable blocks remembered by earlier versions (under `bots/<name>/seen/`) are not carried into
  world memory, which starts from what the bot sees from now on. That file is left as it is, and is
  used again if world memory is turned off.

## [0.1.1] - 2026-11-13

Documentation only. Built on the same Mindcraft-CE commit as 0.1.0.

### Changed

- The README and `docs/core-hooks.md` say what to expect when merging an upstream update, including
  upstream changes to code this fork has replaced, which merge cleanly and then do nothing.

## [0.1.0] - 2026-11-13

The first version of this fork. Built on Mindcraft-CE's `agent-system` branch at commit `6a1ce8b`.

### Added

- **Fair play:** the bot may only know and do what a human survival player could. It is on by default
  (`fair_play: "strict"`), and `fair_play: "off"` gives stock behavior. See `docs/fair-play.md`.
  - **Perception.** Searches for blocks and mobs answer only with what the bot touches, sees in a straight
    line, remembers seeing, or hears. Players' name tags follow the vanilla rule: 64 blocks, unless
    sneaking.
  - **Memory of the world.** Notable blocks the bot has seen (ores, logs, sand, containers, workstations,
    beds, doors, crops) are remembered per server, world and dimension, exactly as last seen.
  - **`!recall` command.** The model can ask where it last saw a kind of block: where, how far, which way
    and how long ago.
  - **Hearing.** Sounds from sources the bot can't see are added to the `!entities` report with a direction
    and a rough distance, never coordinates.
  - **Reach guard.** Digging, placing, opening and hitting need the target within a survival player's reach
    (4.5 blocks, 3 for mobs) and in view.
  - **Locks.** Cheat mode stays off, slash commands are dropped before they reach the server, and the bot
    stops acting if it is made an operator or put outside survival mode.
  - **Switches.** `fair_play: "custom"` with `fair_play_custom` turns single rules off, to measure what
    each one is worth.
- A runner for model-written code that hands the code a stand-in for the bot. `!newAction`, the
  `executeCode` tool and generated augments all go through it when fair play is on.
- A lint test that fails when new code searches the bot directly instead of going through `world.js`.
- Live scenarios (`tests/live/fairplay_*.js`) that check fair play on a real server with no model calls.
- `docs/fair-play.md`, `docs/core-hooks.md`, `docs/setup.md` and this changelog.
- `ATTRIBUTION.md`, crediting the projects this fork builds on, and a CC0 1.0 dedication
  (`LICENSE-CC0`) for everything this fork adds. Inherited code stays under the MIT License.

### Changed

- Every block and entity search in `world.js` goes through one swappable provider. With fair play off the
  provider is the bot itself and nothing changes.
- Skills, reflexes and commands that searched the bot directly now go through `world.js`: finding a player
  by name, picking up items, finding a bed or a villager, and what the idle bot looks at.
- A search that finds nothing tells the model that this means "not seen", not "none nearby", when fair play
  is on.
- `!setMode` reports a refusal when a mode can't be changed, instead of claiming success.
- Agents created through the MindServer page or its API keep the fair-play settings, which are now listed
  in `settings_spec.json`.
- The README is rewritten for this fork. Mindcraft-CE's setup and configuration guide moved to
  `docs/setup.md`.

### Fixed

These are fixes to code inherited from Mindcraft-CE. Each is its own commit, so it can be offered upstream.

- `giveToPlayer`, `goToPlayer` and `followPlayer` no longer crash when the named player is not online.
- `goToBed` no longer mistakes bedrock for a bed.
- No `/skin` command is sent at login unless the profile sets a skin.
- `world.getNearestFreeSpace` rejects a spot with a block in it.
- `world.getNearestBlocksWhere` no longer returns an empty entry for a position it couldn't read.
- `useDoor` says so when there is no door nearby, instead of crashing.
- `useToolOn` tells the bot when it doesn't have the tool.
- `!stats` puts the current action on its own line.
- `giveToPlayer` no longer writes a stray number into its result.
- A blacklisted command is removed from the command list as well as from lookup.

### Security

- With fair play on, model-written code no longer receives the real bot, the agent, or host globals. This
  narrows what such code can do; it is not a full sandbox, and `allow_insecure_coding` stays off by default.

[Unreleased]: https://github.com/lantern-eight/mindcraft-ce/compare/v3.20.0...HEAD
[3.20.0]: https://github.com/lantern-eight/mindcraft-ce/compare/v3.19.0...v3.20.0
[3.19.0]: https://github.com/lantern-eight/mindcraft-ce/compare/v3.18.0...v3.19.0
[3.18.0]: https://github.com/lantern-eight/mindcraft-ce/compare/v3.17.0...v3.18.0
[3.17.0]: https://github.com/lantern-eight/mindcraft-ce/compare/v3.16.0...v3.17.0
[3.16.0]: https://github.com/lantern-eight/mindcraft-ce/compare/v3.15.1...v3.16.0
[3.15.1]: https://github.com/lantern-eight/mindcraft-ce/compare/v3.15.0...v3.15.1
[3.15.0]: https://github.com/lantern-eight/mindcraft-ce/compare/v3.14.1...v3.15.0
[3.14.1]: https://github.com/lantern-eight/mindcraft-ce/compare/v3.14.0...v3.14.1
[3.14.0]: https://github.com/lantern-eight/mindcraft-ce/compare/v3.13.0...v3.14.0
[3.13.0]: https://github.com/lantern-eight/mindcraft-ce/compare/v3.12.0...v3.13.0
[3.12.0]: https://github.com/lantern-eight/mindcraft-ce/compare/v3.11.0...v3.12.0
[3.11.0]: https://github.com/lantern-eight/mindcraft-ce/compare/v3.10.1...v3.11.0
[3.10.1]: https://github.com/lantern-eight/mindcraft-ce/compare/v3.10.0...v3.10.1
[3.10.0]: https://github.com/lantern-eight/mindcraft-ce/compare/v3.9.0...v3.10.0
[3.9.0]: https://github.com/lantern-eight/mindcraft-ce/compare/v3.8.0...v3.9.0
[3.8.0]: https://github.com/lantern-eight/mindcraft-ce/compare/v3.7.0...v3.8.0
[3.7.0]: https://github.com/lantern-eight/mindcraft-ce/compare/v3.6.0...v3.7.0
[3.6.0]: https://github.com/lantern-eight/mindcraft-ce/compare/v3.5.0...v3.6.0
[3.5.0]: https://github.com/lantern-eight/mindcraft-ce/compare/v3.4.0...v3.5.0
[3.4.0]: https://github.com/lantern-eight/mindcraft-ce/compare/v3.3.0...v3.4.0
[3.3.0]: https://github.com/lantern-eight/mindcraft-ce/compare/v3.2.0...v3.3.0
[3.2.0]: https://github.com/lantern-eight/mindcraft-ce/compare/v3.1.0...v3.2.0
[3.1.0]: https://github.com/lantern-eight/mindcraft-ce/compare/v3.0.0...v3.1.0
[3.0.0]: https://github.com/lantern-eight/mindcraft-ce/compare/v2.4.0...v3.0.0
[2.4.0]: https://github.com/lantern-eight/mindcraft-ce/compare/v2.3.0...v2.4.0
[2.3.0]: https://github.com/lantern-eight/mindcraft-ce/compare/v2.2.0...v2.3.0
[2.2.0]: https://github.com/lantern-eight/mindcraft-ce/compare/v2.1.0...v2.2.0
[2.1.0]: https://github.com/lantern-eight/mindcraft-ce/compare/v2.0.0...v2.1.0
[2.0.0]: https://github.com/lantern-eight/mindcraft-ce/compare/v1.54.2-bedrock.1.57.2...v2.0.0
[1.54.2-bedrock.1.57.2]: https://github.com/lantern-eight/mindcraft-ce/compare/v1.54.1-bedrock.1.57.1...v1.54.2-bedrock.1.57.2
[1.54.1-bedrock.1.57.1]: https://github.com/lantern-eight/mindcraft-ce/compare/v1.54.0-bedrock.1.57.0...v1.54.1-bedrock.1.57.1
[1.54.0-bedrock.1.57.0]: https://github.com/lantern-eight/mindcraft-ce/compare/v1.53.0-bedrock.1.56.0...v1.54.0-bedrock.1.57.0
[1.53.0-bedrock.1.56.0]: https://github.com/lantern-eight/mindcraft-ce/compare/v1.52.2-bedrock.1.55.0...v1.53.0-bedrock.1.56.0
[1.52.2-bedrock.1.55.0]: https://github.com/lantern-eight/mindcraft-ce/compare/v1.52.2-bedrock.1.54.2...v1.52.2-bedrock.1.55.0
[1.52.2-bedrock.1.54.2]: https://github.com/lantern-eight/mindcraft-ce/compare/v1.52.1-bedrock.1.54.1...v1.52.2-bedrock.1.54.2
[1.52.1-bedrock.1.54.1]: https://github.com/lantern-eight/mindcraft-ce/compare/v1.52.0-bedrock.1.54.0...v1.52.1-bedrock.1.54.1
[1.52.0-bedrock.1.54.0]: https://github.com/lantern-eight/mindcraft-ce/compare/v1.51.0-bedrock.1.53.0...v1.52.0-bedrock.1.54.0
[1.51.0-bedrock.1.53.0]: https://github.com/lantern-eight/mindcraft-ce/compare/v1.50.2-bedrock.1.52.2...v1.51.0-bedrock.1.53.0
[1.50.2-bedrock.1.52.2]: https://github.com/lantern-eight/mindcraft-ce/compare/v1.50.1-bedrock.1.52.1...v1.50.2-bedrock.1.52.2
[1.50.1-bedrock.1.52.1]: https://github.com/lantern-eight/mindcraft-ce/compare/v1.50.0-bedrock.1.52.0...v1.50.1-bedrock.1.52.1
[1.50.0-bedrock.1.52.0]: https://github.com/lantern-eight/mindcraft-ce/compare/v1.49.0-bedrock.1.51.0...v1.50.0-bedrock.1.52.0
[1.49.0-bedrock.1.51.0]: https://github.com/lantern-eight/mindcraft-ce/compare/v1.48.0-bedrock.1.50.0...v1.49.0-bedrock.1.51.0
[1.48.0-bedrock.1.50.0]: https://github.com/lantern-eight/mindcraft-ce/compare/v1.47.2-bedrock.1.49.2...v1.48.0-bedrock.1.50.0
[1.47.2-bedrock.1.49.2]: https://github.com/lantern-eight/mindcraft-ce/compare/v1.47.1-bedrock.1.49.1...v1.47.2-bedrock.1.49.2
[1.47.1-bedrock.1.49.1]: https://github.com/lantern-eight/mindcraft-ce/compare/v1.47.0-bedrock.1.49.0...v1.47.1-bedrock.1.49.1
[1.47.0-bedrock.1.49.0]: https://github.com/lantern-eight/mindcraft-ce/compare/v1.46.1-bedrock.1.48.1...v1.47.0-bedrock.1.49.0
[1.46.1-bedrock.1.48.1]: https://github.com/lantern-eight/mindcraft-ce/compare/v1.46.0-bedrock.1.48.0...v1.46.1-bedrock.1.48.1
[1.46.0-bedrock.1.48.0]: https://github.com/lantern-eight/mindcraft-ce/compare/v1.45.0-bedrock.1.47.0...v1.46.0-bedrock.1.48.0
[1.45.0-bedrock.1.47.0]: https://github.com/lantern-eight/mindcraft-ce/compare/v1.44.1-bedrock.1.46.1...v1.45.0-bedrock.1.47.0
[1.44.1-bedrock.1.46.1]: https://github.com/lantern-eight/mindcraft-ce/compare/v1.44.0-bedrock.1.46.0...v1.44.1-bedrock.1.46.1
[1.44.0-bedrock.1.46.0]: https://github.com/lantern-eight/mindcraft-ce/compare/v1.43.5-bedrock.1.45.5...v1.44.0-bedrock.1.46.0
[1.43.5-bedrock.1.45.5]: https://github.com/lantern-eight/mindcraft-ce/compare/v1.43.4-bedrock.1.45.4...v1.43.5-bedrock.1.45.5
[1.43.4-bedrock.1.45.4]: https://github.com/lantern-eight/mindcraft-ce/compare/v1.43.3-bedrock.1.45.3...v1.43.4-bedrock.1.45.4
[1.43.3-bedrock.1.45.3]: https://github.com/lantern-eight/mindcraft-ce/compare/v1.43.2-bedrock.1.45.2...v1.43.3-bedrock.1.45.3
[1.43.2-bedrock.1.45.2]: https://github.com/lantern-eight/mindcraft-ce/compare/v1.43.1-bedrock.1.45.1...v1.43.2-bedrock.1.45.2
[1.43.1-bedrock.1.45.1]: https://github.com/lantern-eight/mindcraft-ce/compare/v1.43.0-bedrock.1.45.0...v1.43.1-bedrock.1.45.1
[1.43.0-bedrock.1.45.0]: https://github.com/lantern-eight/mindcraft-ce/compare/v1.42.0-bedrock.1.44.0...v1.43.0-bedrock.1.45.0
[1.42.0-bedrock.1.44.0]: https://github.com/lantern-eight/mindcraft-ce/compare/v1.41.0-bedrock.1.43.1...v1.42.0-bedrock.1.44.0
[1.41.0-bedrock.1.43.1]: https://github.com/lantern-eight/mindcraft-ce/compare/v1.41.0-bedrock.1.43.0...v1.41.0-bedrock.1.43.1
[1.41.0-bedrock.1.43.0]: https://github.com/lantern-eight/mindcraft-ce/compare/v1.40.0-bedrock.1.42.0...v1.41.0-bedrock.1.43.0
[1.40.0-bedrock.1.42.0]: https://github.com/lantern-eight/mindcraft-ce/compare/v1.39.0-bedrock.1.41.0...v1.40.0-bedrock.1.42.0
[1.39.0-bedrock.1.41.0]: https://github.com/lantern-eight/mindcraft-ce/compare/v1.38.0-bedrock.1.40.0...v1.39.0-bedrock.1.41.0
[1.38.0-bedrock.1.40.0]: https://github.com/lantern-eight/mindcraft-ce/compare/v1.37.0-bedrock.1.39.0...v1.38.0-bedrock.1.40.0
[1.37.0-bedrock.1.39.0]: https://github.com/lantern-eight/mindcraft-ce/compare/v1.36.0-bedrock.1.38.0...v1.37.0-bedrock.1.39.0
[1.36.0-bedrock.1.38.0]: https://github.com/lantern-eight/mindcraft-ce/compare/v1.35.0-bedrock.1.37.0...v1.36.0-bedrock.1.38.0
[1.35.0-bedrock.1.37.0]: https://github.com/lantern-eight/mindcraft-ce/compare/v1.34.0-bedrock.1.36.0...v1.35.0-bedrock.1.37.0
[1.34.0-bedrock.1.36.0]: https://github.com/lantern-eight/mindcraft-ce/compare/v1.33.0-bedrock.1.35.0...v1.34.0-bedrock.1.36.0
[1.33.0-bedrock.1.35.0]: https://github.com/lantern-eight/mindcraft-ce/compare/v1.32.0-bedrock.1.34.0...v1.33.0-bedrock.1.35.0
[1.32.0-bedrock.1.34.0]: https://github.com/lantern-eight/mindcraft-ce/compare/v1.31.0-bedrock.1.33.0...v1.32.0-bedrock.1.34.0
[1.31.0-bedrock.1.33.0]: https://github.com/lantern-eight/mindcraft-ce/compare/v1.30.0-bedrock.1.32.0...v1.31.0-bedrock.1.33.0
[1.30.0-bedrock.1.32.0]: https://github.com/lantern-eight/mindcraft-ce/compare/v1.29.0-bedrock.1.31.0...v1.30.0-bedrock.1.32.0
[1.29.0-bedrock.1.31.0]: https://github.com/lantern-eight/mindcraft-ce/compare/v1.28.0-bedrock.1.30.0...v1.29.0-bedrock.1.31.0
[1.28.0-bedrock.1.30.0]: https://github.com/lantern-eight/mindcraft-ce/compare/v1.27.0-bedrock.1.29.0...v1.28.0-bedrock.1.30.0
[1.27.0-bedrock.1.29.0]: https://github.com/lantern-eight/mindcraft-ce/compare/v1.26.0-bedrock.1.28.0...v1.27.0-bedrock.1.29.0
[1.26.0-bedrock.1.28.0]: https://github.com/lantern-eight/mindcraft-ce/compare/v1.25.0-bedrock.1.27.0...v1.26.0-bedrock.1.28.0
[1.25.0-bedrock.1.27.0]: https://github.com/lantern-eight/mindcraft-ce/compare/v1.24.0-bedrock.1.26.0...v1.25.0-bedrock.1.27.0
[1.24.0-bedrock.1.26.0]: https://github.com/lantern-eight/mindcraft-ce/compare/v1.23.0-bedrock.1.25.0...v1.24.0-bedrock.1.26.0
[1.23.0-bedrock.1.25.0]: https://github.com/lantern-eight/mindcraft-ce/compare/v1.22.0-bedrock.1.24.0...v1.23.0-bedrock.1.25.0
[1.22.0-bedrock.1.24.0]: https://github.com/lantern-eight/mindcraft-ce/compare/v1.21.1-bedrock.1.23.0...v1.22.0-bedrock.1.24.0
[1.21.1-bedrock.1.23.0]: https://github.com/lantern-eight/mindcraft-ce/compare/v1.21.0-bedrock.1.22.0...v1.21.1-bedrock.1.23.0
[1.21.0-bedrock.1.22.0]: https://github.com/lantern-eight/mindcraft-ce/compare/v1.20.1-bedrock.1.21.1...v1.21.0-bedrock.1.22.0
[1.20.1-bedrock.1.21.1]: https://github.com/lantern-eight/mindcraft-ce/compare/v1.20.0-bedrock.1.21.0...v1.20.1-bedrock.1.21.1
[1.20.0-bedrock.1.21.0]: https://github.com/lantern-eight/mindcraft-ce/compare/v1.19.0-bedrock.1.20.0...v1.20.0-bedrock.1.21.0
[1.19.0-bedrock.1.20.0]: https://github.com/lantern-eight/mindcraft-ce/compare/v1.18.0-bedrock.1.19.0...v1.19.0-bedrock.1.20.0
[1.18.0-bedrock.1.19.0]: https://github.com/lantern-eight/mindcraft-ce/compare/v1.17.0-bedrock.1.18.0...v1.18.0-bedrock.1.19.0
[1.17.0-bedrock.1.18.0]: https://github.com/lantern-eight/mindcraft-ce/compare/v1.16.0-bedrock.1.17.0...v1.17.0-bedrock.1.18.0
[1.16.0-bedrock.1.17.0]: https://github.com/lantern-eight/mindcraft-ce/compare/v1.15.0-bedrock.1.16.0...v1.16.0-bedrock.1.17.0
[1.15.0-bedrock.1.16.0]: https://github.com/lantern-eight/mindcraft-ce/compare/v1.14.0-bedrock.1.15.0...v1.15.0-bedrock.1.16.0
[1.14.0-bedrock.1.15.0]: https://github.com/lantern-eight/mindcraft-ce/compare/v1.13.0-bedrock.1.14.0...v1.14.0-bedrock.1.15.0
[1.13.0-bedrock.1.14.0]: https://github.com/lantern-eight/mindcraft-ce/compare/v1.12.0-bedrock.1.13.0...v1.13.0-bedrock.1.14.0
[1.12.0-bedrock.1.13.0]: https://github.com/lantern-eight/mindcraft-ce/compare/v1.11.0-bedrock.1.12.0...v1.12.0-bedrock.1.13.0
[1.11.0-bedrock.1.12.0]: https://github.com/lantern-eight/mindcraft-ce/compare/v1.10.0-bedrock.1.11.0...v1.11.0-bedrock.1.12.0
[1.10.0-bedrock.1.11.0]: https://github.com/lantern-eight/mindcraft-ce/compare/v1.9.0-bedrock.1.10.1...v1.10.0-bedrock.1.11.0
[1.9.0-bedrock.1.10.1]: https://github.com/lantern-eight/mindcraft-ce/compare/v1.9.0-bedrock.1.10.0...v1.9.0-bedrock.1.10.1
[1.9.0-bedrock.1.10.0]: https://github.com/lantern-eight/mindcraft-ce/compare/v1.8.0-bedrock.1.9.0...v1.9.0-bedrock.1.10.0
[1.8.0-bedrock.1.9.0]: https://github.com/lantern-eight/mindcraft-ce/compare/v1.7.1-bedrock.1.8.2...v1.8.0-bedrock.1.9.0
[1.7.1-bedrock.1.8.2]: https://github.com/lantern-eight/mindcraft-ce/compare/v1.7.1-bedrock.1.8.1...v1.7.1-bedrock.1.8.2
[1.7.1-bedrock.1.8.1]: https://github.com/lantern-eight/mindcraft-ce/compare/v1.7.0-bedrock.1.8.0...v1.7.1-bedrock.1.8.1
[1.7.0-bedrock.1.8.0]: https://github.com/lantern-eight/mindcraft-ce/compare/v1.6.0-bedrock.1.7.0...v1.7.0-bedrock.1.8.0
[1.6.0-bedrock.1.7.0]: https://github.com/lantern-eight/mindcraft-ce/compare/v1.5.0-bedrock.1.6.0...v1.6.0-bedrock.1.7.0
[1.5.0-bedrock.1.6.0]: https://github.com/lantern-eight/mindcraft-ce/compare/v1.4.0-bedrock.1.5.0...v1.5.0-bedrock.1.6.0
[1.4.0-bedrock.1.5.0]: https://github.com/lantern-eight/mindcraft-ce/compare/v1.3.0-bedrock.1.4.0...v1.4.0-bedrock.1.5.0
[1.3.0-bedrock.1.4.0]: https://github.com/lantern-eight/mindcraft-ce/compare/v1.2.2-bedrock.1.3.1...v1.3.0-bedrock.1.4.0
[1.2.2-bedrock.1.3.1]: https://github.com/lantern-eight/mindcraft-ce/compare/v1.2.1-bedrock.1.3.1...v1.2.2-bedrock.1.3.1
[1.2.1-bedrock.1.3.1]: https://github.com/lantern-eight/mindcraft-ce/compare/v1.2.0-bedrock.1.3.0...v1.2.1-bedrock.1.3.1
[1.2.0-bedrock.1.3.0]: https://github.com/lantern-eight/mindcraft-ce/compare/v1.1.1-bedrock.1.2.1...v1.2.0-bedrock.1.3.0
[1.1.1-bedrock.1.2.1]: https://github.com/lantern-eight/mindcraft-ce/compare/v1.1.0-bedrock.1.2.0...v1.1.1-bedrock.1.2.1
[1.1.0-bedrock.1.2.0]: https://github.com/lantern-eight/mindcraft-ce/compare/v1.0.0-bedrock.1.1.0...v1.1.0-bedrock.1.2.0
[1.0.0-bedrock.1.1.0]: https://github.com/lantern-eight/mindcraft-ce/compare/v1.0.0-bedrock.1.0.2...v1.0.0-bedrock.1.1.0
[1.0.0-bedrock.1.0.2]: https://github.com/lantern-eight/mindcraft-ce/compare/v1.0.0-bedrock.1.0.1...v1.0.0-bedrock.1.0.2
[1.0.0-bedrock.1.0.1]: https://github.com/lantern-eight/mindcraft-ce/compare/v1.0.0-bedrock.1.0.0...v1.0.0-bedrock.1.0.1
[1.0.0-bedrock.1.0.0]: https://github.com/lantern-eight/mindcraft-ce/compare/v0.7.0...v1.0.0-bedrock.1.0.0
[0.7.0]: https://github.com/lantern-eight/mindcraft-ce/compare/v0.6.0...v0.7.0
[0.6.0]: https://github.com/lantern-eight/mindcraft-ce/compare/v0.5.0...v0.6.0
[0.5.0]: https://github.com/lantern-eight/mindcraft-ce/compare/v0.4.0...v0.5.0
[0.4.0]: https://github.com/lantern-eight/mindcraft-ce/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/lantern-eight/mindcraft-ce/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/lantern-eight/mindcraft-ce/compare/v0.1.1...v0.2.0
[0.1.1]: https://github.com/lantern-eight/mindcraft-ce/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/lantern-eight/mindcraft-ce/releases/tag/v0.1.0
