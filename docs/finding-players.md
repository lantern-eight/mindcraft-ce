# Finding Players

Someone who plays with friends finds them without seeing them: a dot on the locator bar shows the way, and a name tag
shows through a hill. With `find_players` on (the default) the bot has the same two, and no more. It is told of a player
out of its view as a person would make them out, and it can walk to them.

```js
"find_players": true,   // in settings.js or a profile
```

It works with fair play on or off, and takes effect without a restart. With `false`, a player out of view is unknown to
the bot, and it says so when asked to come.

## What the Bot Is Told

Players out of view are listed with each request to its models and in `!entities`:

```
Alex is out of view. The locator bar shows them north-east, above you, within 180 blocks.
Sam is out of view. Their name tag shows through what is between you: south, below, near.
```

| Source | What it tells |
|---|---|
| **The locator bar** | The way to the player, how far by the size of the dot (within 180 blocks, about 200, about 250, over 280), and the arrow for someone well above or below. At most five players, the nearest first |
| **A name tag** | The way, a rough distance, and whether above or below, for a player within 64 blocks whose tag is on the bot's screen ([fair play](fair-play.md#what-the-bot-can-know)) |

- **Never a position.** The server often sends the block a player stands in. The bot walks by it, since that comes to what
  a person does by watching the dot, but no model is told it.
- **On neither, they aren't mentioned.** A player who leaves the bar is gone from the list at once. Where they were last is
  not kept.
- **The bar leaves out** whoever sneaks, is invisible, or wears a mob head or a carved pumpkin, whoever is in another
  dimension, and everyone when the server's game rule is off (`locator_bar` on Java, `playerwaypoints` on Bedrock,
  `locatorbar` there before 26.30). It came with Java 1.21.6 and Bedrock 1.21.90. A sneaking player's name tag doesn't show through blocks either.

Two things are a little easier for the bot than for a person. The bar shows only what is ahead, and the bot counts a dot
whichever way it faces, since a person only has to turn round. And a dot has no name on it, only a color, while
the bot is told whose it is.

## Going to Them

`!goToPlayer`, `!followPlayer` and `!givePlayer` go by it:

1. The bot looks round. A player it then sees, or whose tag shows, is walked to as always.
2. Otherwise it walks the way the dot shows, and reads the bar again on the way. A player who has moved a good way gets a new
   route.
3. As soon as the player is in view, the walk goes on as to anyone in view.
4. Within 16 blocks on the map but not at their height, it looks round, up or down as the arrow points, and makes for
   their height.
5. Over or under them with no way there known, it walks about to look for one, as a person on top of a friend's cave
   does: into a stair or a hole it has seen first, up to the edge of one it can't see the bottom of, or else to spots 8
   and then 16 blocks round them, with a look at each. That takes three minutes at the most. It digs only as any walk
   does.

It stops, and says why, when the player leaves the bar, when three walks in a row bring it no nearer, or after ten minutes.
A player on neither the bar nor a tag isn't looked for: the answer is to ask them where they are. `!givePlayer` doesn't
set out with nothing to give, and `!followPlayer` goes after a player it lost.

**Following someone up a ledge or down a hole** looks for a way in the same manner:

- It begins when the bot has got no nearer for four seconds and there is no route to them from where it is. A route up a stair
  the bot has not seen, and only takes to be there, is none.
- It ends the moment there is one, as when they come down again, and the bot goes on following.
- When it finds none it says so once and stands by. It looks again only after they move 8 blocks, or the bot 16. Should
  they come to where there is a way, it follows at once.

The walk is part of the action that asked for it, so `!stop` and whatever else ends an action end it too.

## Where They Look

"Dig here", "take that one" and "it's over there" need more than words: a person who hears them looks at whoever said them,
and then where they look. With `player_looks` on (the default) the bot is told the same, for a minute after a player
speaks to it:

```
When Alex last spoke to you, 3 seconds ago, they stood at (104, 64, -31), looking north and down, at oak_log (104, 63, -34).
```

| | What it goes by |
|---|---|
| **When** | The moment their words come in, since they turn away soon after. A bot that has its back to them then is told what it sees when it turns to them, within ten seconds ("Just after Alex last spoke") |
| **Who** | Players, in plain view. Not another bot, and not somebody known by their name tag alone |
| **Which way** | How their head is turned: eight ways, up or down |
| **At what** | The first block on that line within 32 blocks, or the mob or player before it. A block only when the bot sees it or remembers it: past a spot it has never seen, the way is all it is told |

`!entities` says where each player in view looks at the moment. The lines after a message go to models on native tools; one on
text commands has `!entities`. It works with fair play on or off, and takes effect without a restart.

## By Edition

Java says who is on the bar in `tracked_waypoint`, Bedrock in `player_location` and `locator_bar`, and both take a player
who sneaks off it. That is checked on a server of each. Both send how a player's head is turned, Java in steps of 1.4 degrees. The range of a Bedrock name tag is taken to be Java's 64 blocks.

## Testing

`tests/locator/*.test.js` and `tests/player_looks/*.test.js` need no server. `tests/live/locator_scenarios.js` puts a second
player far off, in a room under the ground, up on a ledge it is to follow them to, and off the bar in the middle of a walk, and
has one speak while they look at a block. Its first result says which
packets came:

```bash
node tests/live/locator_scenarios.js                     # needs MC_TEST_JAVA and MC_TEST_SERVER_JAR
node tests/live/locator_scenarios.js --edition=bedrock   # needs Docker, for its server (docs/bedrock.md)
```

## Where It Lives

`src/agent/locator/`: `bar.js` (what the bar says of a dot), `seek.js` (the walk), `ways_round.js` and `openings.js` (looking
for a way up or down), `install.js` (the module) and `points.js`. When following needs a way is `src/agent/library/follow_way.js`.
Where a player looks is `src/agent/player_looks/`.
The packets are read in the [edition seam](edition-seam.md) (`locatorWatch`) and kept by `src/agent/told_once/`, since a server says
once that a player is on the bar.
