// SPDX-License-Identifier: CC0-1.0
// Fair legs: the pathfinder plans a route over what the bot has seen, not over every loaded block.
//
// The pathfinder searches for a route by asking, cell by cell, "what block is here?", and the stock answer
// comes from the chunk data: every block the server sent, seen or not. So its choice of route used caves
// the bot had never entered, knew how thick a hill was before digging into it, and stepped round lava
// that was still behind rock. Targets already came from the bot's eyes; this makes the route between
// them come from the eyes too.
//
// What the search is told instead, for each cell:
//   - in view right now, or touched: the block that is there;
//   - seen before: the block as it was last seen (from world memory, when that is on);
//   - seen to be empty, now or earlier: air;
//   - never seen: OPEN GROUND, a cell the bot may walk through and may stand on;
//   - never seen, near the bot, straight over open air it has seen: OPEN AIR, walked through, never stood on.
//     Ground doesn't hang in the air (hangsOverOpenAir);
//   - never seen, but under water the bot has seen: WATER. A lake's surface hides its depth, and a person
//     looking at one takes it for deep water, not for a floor just under the surface. Taken for open
//     ground, it had routes walk across a bay on a floor that wasn't there, and the bot sank and drowned.
//     Taken for water, a route across swims at the surface, or goes round when that is quicker;
//   - never seen, but right over falling water the bot has seen, on a walk out of a hollow: WATER, which is what falls there;
//   - never seen, but under natural ground the bot has seen: THAT GROUND. A person knows there is more earth
//     under the earth they walk on. Taken for open ground, it made a tunnel as cheap as a walk: routes went
//     down into the ground and on through it, and the bot dug itself into sandstone it couldn't dig by hand.
//
// That last rule is the whole policy for the unknown, and it is the optimistic one a person uses: "I
// have not been over that ridge, so I will assume I can walk there, and look when I get to it." A search
// through unseen country therefore heads straight for the goal. The price of optimism is that a wall is
// believed to be only as thick as what the bot has seen of it, so digging in can look cheaper than it
// turns out to be.
//
// Two prices a player pays in their head are added to the steps:
//   - A DROP OF TWO BLOCKS OR MORE is a way the bot can't come back up. A player looks along the edge for a
//     one-block step down, so they can return the way they came, and drops only when there is none near.
//   - A DARK STEP is one onto ground where a hostile mob could spawn: no lamp lights it and the sky's light
//     is too dim (underground, or anywhere at night). A player can see where it is dark and keeps to the
//     light when there is a lit way. It is a price on every dark step, not a wall: with no lit way, or at
//     night when it is dark everywhere, the bot still goes, and one already in the dark can always walk on.
//     How dark a cell is comes from the light the server sends, where it sends any (Java), and otherwise
//     from what the bot saw: a roof over the cell, and lamps near it. Ground never seen is not priced.
//
// Optimism needs a second half: looking. As the bot walks, the way ahead comes into view, and a step
// the route counted on may turn out to be a drop or a rock face. A few times a second the next steps of
// the route are put to the pathfinder again, under what the bot now believes. A step that is no longer
// there, or has become dearer, makes the pathfinder plan again from where the bot stands.
//
// How it hooks in: no file of Mindcraft-CE's or of the pathfinder's is edited. What a route search, by any
// skill or plugin, asks of the world and of its steps it asks at points (library/route_search.js), and the
// legs stand at them (`walkOnLegs`), answering from the believed world for the bot that has them. Any other bot
// gets the library's own answer, so stock behavior is untouched. The walking
// itself, the step-by-step physics, still feels the real ground under the bot, as a player's legs do.
import pf from 'mineflayer-pathfinder';
import Move from 'mineflayer-pathfinder/lib/move.js';
import Vec3 from 'vec3';
import { ROUTE_CELLS, ROUTE_DIG, ROUTE_MOBS, ROUTE_STEPS, librarySteps, onlyAsks, placeCostAt } from '../library/route_search.js';
import { SPIKES } from '../library/no_ground.js';
import { isCanopy, isNaturalTerrain, isTrunk } from '../library/natural_blocks.js';
import { editionOf } from '../edition/index.js';
import { GOTO } from '../body/points.js';
import { LEGS, fairLegsOf } from './points.js';
import { createSlowDigs } from './slow_digs.js';
import { broughtDown, cellsUnder } from '../library/icicle_falls.js';

const VIEW = Symbol('believedView'); // on a Movements object: a copy of it that reads the believed world
const DIAGONALS = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
const AIR_NAMES = ['air', 'cave_air', 'void_air'];
// A step the route planned may cost this much more under what the bot now believes before it counts as
// changed. Walking is 1 a step, digging or placing adds 1 at the very least, so half is a safe line.
const COST_SLACK = 0.5;
// A drop of two blocks or more costs as much as this many blocks of walking: a one-block step down within
// a few blocks of it is taken instead.
const DROP_PRICE = 8;
// A drop of two blocks or more into a hole costs this much on top for a bot that holds nothing to dig rock with
// and nothing to build with: a drop that ends under a roof, in a cave or a hollow in the rock, or at the bottom
// of a pit, with walls the bot has seen on three sides of it or all four. It can't jump back up, cut steps or
// build a way out, so a hole that leads nowhere holds it. A player with empty hands goes down into one only when
// there is no other way.
const HOLE_PRICE = 40;
// The fewest blocks to build with that count as a way back out of a hole.
const HANDY_BLOCKS = 4;
const PIT_REACH = 4;   // how far to each side of a landing a wall makes that side shut
// Each dark step costs this much on top of the step: a lit way up to about twice as long is taken instead.
const DARK_PRICE = 1.5;
const UNSEEN_DARK_NEAR = 8;
// A step on the way the bot was going, when the route is planned again for something it has just seen, costs
// this much of what it would: the new route goes round what changed and on the same way, unless another is
// clearly better.
const WAY_KEPT = 0.75;
// Powder snow holds nobody up: a player who walks onto it sinks in, wades through it slowly and starts to freeze.
// Neither the pathfinder nor the bot's physics knows it, and both take it for air. So a step into it digs it
// out of the way, as a player does, and each block of it dug costs this much on top: a way round on snow that
// holds, or on bare ground, up to a few times as long is taken instead.
const POWDER_PRICE = 3;
// Brittle ice cracks under whoever comes to stand on it, and then gives way: the roof over an ice cave's crevasse,
// and what water turns to beside blue ice. Each time a player or a mob steps onto a block of it, it cracks a
// stage further, and a stage more for every 1.2 seconds they stay; three stages show, and ice cracked through
// breaks at the next touch, cracking the ice beside it a stage as it goes. Sneaking makes no difference, and
// the cracks never mend. Under a crevasse's ice are a few blocks of air and then water, between walls with no
// way up. Neither the pathfinder nor the bot's physics knows any of this, and both take it for a floor. A player
// goes round brittle ice, crosses fresh ice without stopping where there is no other way, keeps off ice that
// has cracked, and never sets foot on ice cracked through. So a step onto brittle ice the bot has seen costs
// this much on top, and as much again for each stage it has cracked; a step onto ice cracked through is no step
// (onBrittleIce). A block dug or set down from where the bot stands on brittle ice costs this much on top
// too: the work is done standing still.
const BRITTLE_PRICE = 8;
// How much higher than the block it jumps from the ground across a gap may be, in blocks. Off farmland or a path, a
// sixteenth lower than a full block, the bot makes the jumps it makes off a full one; off a block three quarters
// high or less it can miss the ones of three and four blocks.
const LEAP_RISE = 0.2;
const CRACKED_THROUGH = 3;
// Snow lying too deep to step up onto is dug off the step (digDeepSnow), and costs this much on top: about the
// time the dig takes by hand, so a way beside it on snow the bot can walk onto is taken when there is one.
const DEEP_SNOW_PRICE = 2;
// A step that would hurt: into a ripe berry bush or a wither rose, or onto magma or a lit campfire (the edition
// seam's `hurtsAt`). The pathfinder takes them all for harmless, and walked the bot through a berry patch and
// across a magma floor beside open ground. A player goes round, and crosses only where there is no other way:
// a hurtful step costs as much as this many blocks of walking. A bush or a rose in the way is broken instead
// where the walk may dig (they break at a touch), for this much on top.
const HURT_PRICE = 10;
const CLEAR_PRICE = 3;
// A step under a hanging icicle that a lamp the bot has seen lights to 5 or more costs the same on top: such an
// icicle breaks off within a few minutes and falls, and what it lands on is hurt by 6 a block it fell past the
// first (library/icicle_falls.js). The moment is chance, so a walk under one is seldom hit, and a player who
// knows goes round all the same, and passes under only where there is no other way.
// A step beside lava the bot has seen, level with the feet or with the ground under them, costs this much on top.
// The pathfinder keeps out of lava but walks right along its edge, and a bot is carried on: it slides on ice, it
// is knocked aside, the walk lets go of its keys when a route is planned again. On Bedrock bots crossing the ice
// by a lava flow were carried a block over into it and burned. A player keeps a block away from lava, and goes
// along its edge only where there is no other way.
const LAVA_NEAR_PRICE = 10;
// Each step swimming under a roof (water over the head, and something solid over that) costs this much on top:
// with no air to come up for, a player swims under a block or two of ice, not across a frozen lake.
const ROOFED_WATER_PRICE = 8;
// A step that digs a block with water the bot knows of up to this many blocks over it costs this much on top. The
// band is wide on purpose: the bot knows a lake is up there, not exactly how deep its bed lies (waterOverhead).
const WATER_OVERHEAD_PRICE = 8;
const WATER_OVERHEAD_BAND = 4;
// A step out of the water that digs a block with water the bot knows of close beside it, or over it, costs this
// much on top: the water may come out into the hole, onto the bot (waterBeside).
const WATER_BESIDE_PRICE = 20;
// A goal under this height (sea level is 63), and this far or more below the bot, is deep in the ground: a route
// toward it may dig a staircase down onto ground not yet seen, as it may underground (withoutBlindDrops).
const DEEP_GOAL_Y = 40;
const DEEP_BELOW = 24;
// Each block a step digs with sand or gravel the bot has seen over it costs this much on top: what falls fills
// the hole again, or buries the bot, and is dug again. A way round up to this many blocks longer is taken instead.
const FALLING_PRICE = 8;
// A step up onto a floor the bot has never seen costs this much on top. Cells never seen are open ground, floor
// as well as air, so a route can climb them like a stair into the sky, and up a mountain's face it did: as the bot
// came near, each step of that stair turned out to be air, the route was planned again, and the bot paced the
// foot of the face for minutes. A player climbs where they can see the slope. Up through land not yet seen a
// route still goes, when that is the only way or much the shortest.
const UNSEEN_CLIMB_PRICE = 2;
// A step of the route that goes wrong farther ahead than this, in blocks, is planned round at once only when the
// last plan asked for is FAR_REPLAN_GAP_MS old; nearer, at once. A new plan stops the bot while it is searched, and
// across a mountain's slopes, where the cells under the route far ahead are mostly guessed, one of them turned out
// to be air about once a second: the bot stopped as often, and stood more than it walked. A wrong step far ahead
// comes nearer as the bot walks on and is planned round then, from where more of the way is in view.
const NEAR_REPLAN = 6;
// How long a route search keeps what it has worked out the bot believes, and how far the bot may walk from where
// that list was started, when there is no news (see newView in installFairLegs).
const PLAN_CACHE_MS = 1500;
const PLAN_CACHE_REACH = 8;
const FAR_REPLAN_GAP_MS = 3000;
// Each block climbed up a vine costs this much on top. Vines hang off tree trunks and cliffs into canopies and
// overhangs, and the top of one is seldom a way on; on Bedrock a bot climbs them only while it jumps, and slips
// back down when it lets go. A player climbs a ladder to get somewhere, not the vines on a tree. Where the vines
// are the only way up, a route still takes them.
const VINE_CLIMB_PRICE = 6;
// Each block swum up a waterfall costs this much on top, on the walks that may do it (upFalls): it is slow, and
// a swimmer who loses the stream falls.
const FALLS_CLIMB_PRICE = 5;
// The tallest waterfall a route swims up, in blocks: a fall from the top of it is one an unhurt bot lives through.
const FALLS_MOST = 16;
// Farmland is a field someone sowed. A player walks round a field rather than across it, and never jumps or
// drops onto one. So a step onto farmland costs FIELD_PRICE on top; one that lands on it, down a drop or at the
// end of a running jump, and tramples it back to dirt is priced by the pathfinder itself (trampleCost, read
// through these legs' getBlock, so from what the bot believes). Where a field is the only way, a route still
// crosses it, on foot. A bot tending its own field walks it as before: what it works on is a step or two away,
// and a short way costs little more.
const FIELD_PRICE = 3;
// A running jump across a gap costs this much on top of the pathfinder's price, which is one block's walk
// whatever the jump's length: a jump is taken only where it saves a real way round, as a player takes one.
const LEAP_PRICE = 2;
// A block set down costs this much on top of the pathfinder's price, which is one block's walk. Setting one
// down takes a second or two: the bot stops, sneaks back to the edge or jumps, turns to the face and places.
// The pathfinder prices a dig at three for each second it takes, and this is a placement at the same rate, so a
// route builds only where building saves that much walking, and a bot keeps its blocks for where it needs them.
const PLACE_PRICE = 5;
// A step dug through something built (planks, bricks, cobblestone: what no world makes by itself) costs this much
// on top, however fast it is dug: a player walks round to the door of a house, and a bot with an axe found its wall
// the shorter way. About as many blocks as a player goes round; where the way round is much longer, or there is
// none, the wall is dug. (Whether it may be dug at all is the good-neighbor rules' to say, and is asked first.)
const BUILT_PRICE = 40;
// Hostile mobs spawn where no lamp lights the block and the sky's light, after night has dimmed it, is below 8.
const SPAWN_SKY_LIGHT = 8;
// How high a roof can be and still keep the sky's light off a cell, in the judging from what was seen.
const ROOF_REACH = 24;
// How near the bot a step must be for the ground it lands on to need seeing (blocks, flat): the next few
// steps, about half a second at a sprint, so a check (a few a second) is sure to catch one before it is taken.
const STEP_LOOK = 3;
// And how far over that ground the bot's eyes must be for the bot to count as next to the step (blocks): a block
// below it, standing, they are (0.62 over); hanging lower, on a ladder, the ground's top is over them or edge on.
const EYES_OVER = 0.5;
// How far down the bot glances at the ground ahead before it sets off (radians below level, about 35 degrees):
// enough to bring the ground from a block in front of its feet to several blocks on into view.
const GLANCE_PITCH = -0.6;
// How long a route search may run before the pathfinder gives the walk up (its own default is 5 seconds).
const THINK_MS = 30_000;
// How long a search thinks before the bot starts walking the best part-route it has so far.
const THINK_STILL_MS = 2500;
// How long a step the bot got stuck on is left out of its routes (ms): long enough for a route another way.
const STUCK_STEP_MS = 120000;
// How many times a step may fail before it is set aside: a miss can be bad luck (a jump timed a tick late), and
// a step that fails this often from the same spot will fail again.
const STUCK_TRIES = 3;
// How long a drop whose foot the bot couldn't see from its rim is kept from routes (peekOver).
const BLIND_HOLD_MS = 60000;

// Believed blocks are kept per cell while the bot stays in one cell. Cells are numbered from where the
// bot stood when the list was started, so the number fits the whole numbers JavaScript keeps exactly.
const SPAN = 65536, HALF = SPAN / 2;
// Air seen this session, as one bit a cell in 16-block cubes: 512 bytes a cube, and at most this many cubes.
const MAX_OPEN_CUBES = 4096;
// Ground taken to be behind a face (see shadowOf), one entry a cell in 16-block cubes: 8 KB a cube, at most this many.
const MAX_SHADOW_CUBES = 512;
// Falling water the bot saw (see noteFall), in 16-block cubes: at most this many.
const MAX_FALL_CUBES = 256;
const cubeNumber = (x, y, z) => (((x >> 4) + 2097152) * 4194304 + ((z >> 4) + 2097152)) * 64 + ((y >> 4) + 32);
const bitInCube = (x, y, z) => ((y & 15) << 8) | ((z & 15) << 4) | (x & 15);

// The cell a search goes on from. A search that takes more than one tick hands over the best part of a route
// it has so far, and goes on from the last step of that part at its next tick. The released pathfinder
// rewrites each step it hands over into the exact spot to stand on (the middle of the block, sometimes a
// block lower); the one this fork pins hands over copies and leaves the search's steps alone. The rules here
// go by cells, and a step's `hash` keeps the cell the search chose: that cell is what is weighed.
function searchCell(node) {
    // A rewritten step is never left on whole numbers: the spot to stand on is the middle of a block.
    if (Number.isInteger(node.x) && Number.isInteger(node.z)) return node;
    if (typeof node.hash !== 'string') return node;
    const [x, y, z] = node.hash.split(',').map(Number);
    if (![x, y, z].every(Number.isInteger)) return node;
    return Object.assign(Object.create(Object.getPrototypeOf(node)), node, { x, y, z });
}

// What a spot in a place the bot's legs turned back from costs a remembered way: enough that no way is followed
// into one.
const SHUNNED_PRICE = 20;

/**
 * Whether the bot's legs turned back from this spot and go round it for now.
 * @param {object} bot
 * @param {{x: number, y: number, z: number}} point
 */
export const givenUpAt = (bot, point) => !!fairLegsOf(bot)?.shunnedAt?.(point.x, point.y, point.z);

/**
 * What a spot costs a way the bot remembers: what its routes pay to enter the place (a danger zone), and more
 * in a place its legs turned back from and go round for now. The trail the bot laid going into such a place is
 * the way it just gave up.
 * @param {object} bot
 * @param {{x: number, y: number, z: number}} point
 */
export function wayPriceAt(bot, point) {
    return placeCostAt(bot, point.x, point.y, point.z) + (givenUpAt(bot, point) ? SHUNNED_PRICE : 0);
}

/**
 * Has a bot walk on the legs `legsNow()` gives, whenever it gives some, for as long as the module is on: every route
 * search plans by them (`ROUTE_CELLS` and the `legs` bands of library/route_search.js), every walk by the pathfinder's goto looks as
 * they do (the `look` band of `GOTO`, src/agent/body/points.js), and whoever asks for the bot's legs is given them
 * (`LEGS`, points.js). Whoever makes legs for a bot (installFairLegs) calls this once, in its setup.
 * @param {object} ctx - the module's context
 * @param {() => object|null} legsNow - the bot's legs, or null while it walks as stock
 */
export function walkOnLegs(ctx, legsNow) {
    ctx.provide(LEGS, legsNow);
    ctx.provide(ROUTE_CELLS, (read, movements, pos, dx, dy, dz) => {
        const legs = pos ? legsNow() : null;
        return legs ? legs.getBlock(read, movements, pos, dx, dy, dz) : read(movements, pos, dx, dy, dz);
    });
    ctx.intercept(ROUTE_STEPS, 'legs', (list, movements, asGiven) => {
        const legs = legsNow();
        if (!legs) return list(movements, asGiven);
        const node = searchCell(asGiven);
        let neighbors;
        legs.planning = true;
        try { neighbors = list(movements, node); } finally { legs.planning = false; }
        legs.addUnseenDiagonals(movements, node, neighbors);
        return legs.priceSteps(movements, node, legs.withoutBlindDrops(movements, node, neighbors));
    });
    ctx.intercept(ROUTE_DIG, 'legs', (mayDig, movements, block) => {
        const legs = legsNow();
        return legs?.planning ? legs.safeToBreak(mayDig, movements, block) : mayDig(movements, block);
    });
    ctx.intercept(ROUTE_MOBS, 'legs', (note, movements) => {
        const legs = legsNow();
        return legs ? legs.updateCollisionIndex(note, movements) : note(movements);
    });
    ctx.intercept(GOTO, 'look', (walk, goal, ...rest) => {
        const legs = legsNow();
        return legs ? legs.goto(walk, goal, ...rest) : walk(goal, ...rest);
    });
}

/**
 * Puts one bot's route planning under fair play.
 *
 * @param {object} bot - the mineflayer bot, with the pathfinder plugin loaded
 * @param {object} options
 * @param {() => object|null} options.getPerception - the bot's perception service right now (it is
 *   replaced when the bot changes dimension), or null before the first spawn
 * @param {() => object[]} [options.getEntities] - the mobs and players the bot knows of right now. The
 *   default is what perception sees; the installer passes the fair query provider's answer, so that a
 *   policy that lets mobs be known through walls means the same here as everywhere else
 * @param {number} [options.sightRange] - how far a cell is checked for being in view right now. Farther
 *   cells are answered from memory alone. The default is as far as a look-around reaches
 * @param {number} [options.horizon] - how far ahead along the route, in blocks, steps are checked again
 * @param {number} [options.maxSteps] - and at most this many steps
 * @param {number} [options.minGapMs] - the shortest time between two forced plans
 * @param {number} [options.checkEveryMs] - how often the way ahead is checked; 0 for never (tests call check())
 * @param {number} [options.cacheMs] - how long a believed block is kept before it is asked for again
 * @param {() => number} [options.clock] - a clock in ms
 * @param {(pitch: number, ms: number) => void} [options.glance] - asks the walking look to take a pitch for a
 *   while (the `WALK_GLANCE` slot of body/points.js); the legs import no framework, so the installer hands it on
 * @param {object} [options.edition] - the edition seam's answers; the ones for the bot's game unless given
 * @returns {{believed: function, check: function, stop: function, replans: number}}
 */
export function installFairLegs(bot, { getPerception, getEntities = () => getPerception()?.entities() ?? [], sightRange = 24,
    horizon = 16, maxSteps = 24, minGapMs = 400, checkEveryMs = 150, cacheMs = 250, clock = () => performance.now(),
    glance = () => {}, wait = ms => new Promise(resolve => setTimeout(resolve, ms)),
    edition = (() => { try { return editionOf(bot.registry); } catch { return null; } })() } = {}) {
    if (typeof getPerception !== 'function') throw new Error('installFairLegs needs getPerception()');

    const air = bot.registry.blocksByName.air;
    const water = bot.registry.blocksByName.water;
    const airTypes = new Set(AIR_NAMES.map(name => bot.registry.blocksByName[name]?.id).filter(id => id != null));

    // ---- What the bot believes is in a cell ----

    // What the bot believes is kept in a list, with what it was worked out from (what perception said of each cell,
    // the cover over it, the roofs, the dark, lava round it), and started afresh when there is news. There are two
    // lists, one for each kind of asking. A route search asks of tens of thousands of cells, a slice of the search
    // each tick, and most of what it works out it asks again a moment later: its list is started afresh only for
    // news (a change in sight, the bot looking somewhere new) or every PLAN_CACHE_MS, or once the bot has walked well
    // away from where it was started. The look at the way ahead (check) asks of a few dozen cells, and wants the
    // freshest answers: its list is started afresh each time it looks, at every cell the bot steps into, and every
    // cacheMs. With one list for both, every look threw away all a search had worked out, several times a second,
    // and searches went three times slower: the bot stood for seconds between steps on a mountain, and underground
    // searches ran out of time.
    const newView = () => ({
        cache: new Map(),           // cell number -> believed block
        seen: new Map(),            // cell number -> what perception said of it (seen)
        covers: new Map(),          // cell number -> { block, at }: the cover over it and its height (coverOver)
        roofs: new Map(),           // cell number -> the height of the nearest roof seen over it (nearestRoof)
        dark: new Map(),            // cell number -> dark (isDark)
        lava: new Map(),            // cell number -> lava seen round it (lavaNear)
        wet: new Map(),             // cell number -> water known beside it (waterNear)
        rockAround: undefined,      // what the bot takes unseen cells for while it is underground (see deepRock)
        rockUnder: undefined,       // what it takes those well under it for once it is not any more (see rockUnder)
        kit: undefined,             // what the bot holds to get out of a hole with: { tool, blocks } (handy)
        pits: new Map(),            // cell number -> whether the cell is at the bottom of a pit (inPit)
        cellX: NaN, cellY: NaN, cellZ: NaN, freshUntil: -Infinity, news: -1, stale: true,
        eye: null,                  // where the bot's eye was when the list was begun (openBeyond)
    });
    const planView = newView(), lookView = newView();
    let view = planView;
    // Runs fn with the look's own list, started afresh: the freshest view of the way ahead.
    function looking(fn) {
        const before = view;
        view = lookView;
        lookView.stale = true;
        try { return fn(); } finally { view = before; }
    }
    const openCubes = new Map();    // cube number -> one bit a cell: air the bot saw this session
    const shadowCubes = new Map();  // cube number -> one entry a cell: ground taken to be behind a face (noteShadow)
    const fallCubes = new Map();    // cube number -> cell in the cube -> the falling water the bot saw there (noteFall)
    const shadowKinds = [], shadowKindOf = new Map();
    let news = 0;                   // counts what the bot has come to see: a change in sight, a new look somewhere
    const noteNews = () => { news++; };
    let dimension = bot.game?.dimension;
    // A change within sight starts the believed list afresh at once: a block there, or a chunk loaded or unloaded
    // there. A cell farther off is answered from memory, which a change the bot didn't see leaves as it was (and
    // where the bot sees all around, the list is started afresh every cacheMs anyway, so a change far off is
    // seen a moment later). Changes far off are many: grass spreading, water running, snow falling, chunks coming
    // and going at the edge of the loaded land. Each one threw the whole list away, several times a second, and a
    // route search, run a slice each tick, worked out most of the same cells again from nothing each time: on a
    // mountain it went slow enough that the bot stood for seconds between steps.
    const withinSight = (x, z, size = 1) => {
        const p = bot.entity?.position;
        if (!p || !Number.isFinite(x) || !Number.isFinite(z)) return true;
        const dx = Math.max(x - p.x, 0, p.x - (x + size)), dz = Math.max(z - p.z, 0, p.z - (z + size));
        return Math.hypot(dx, dz) <= sightRange + 1;
    };
    const onSeenBlockChange = (oldBlock, newBlock) => {
        const at = newBlock?.position ?? oldBlock?.position;
        if (!at || withinSight(at.x, at.z)) noteNews();
    };
    const onColumnChange = corner => { if (!corner || withinSight(corner.x, corner.z, 16)) noteNews(); };
    const worldListeners = [['blockUpdate', onSeenBlockChange], ['chunkColumnLoad', onColumnChange], ['chunkColumnUnload', onColumnChange]];
    for (const [event, listener] of worldListeners) bot.on(event, listener);

    // Starts the list of believed blocks in use afresh when there is news, when the bot has moved away (the look's,
    // at every cell; a search's, once it is PLAN_CACHE_REACH off), or when a moment has passed (memory fills in as
    // the bot looks around, without saying so).
    function freshen() {
        const p = bot.entity?.position;
        const x = p ? Math.floor(p.x) : 0, y = p ? Math.floor(p.y) : 0, z = p ? Math.floor(p.z) : 0;
        const t = clock(), v = view, planning = v === planView;
        const moved = planning ? Math.max(Math.abs(x - v.cellX), Math.abs(y - v.cellY), Math.abs(z - v.cellZ)) > PLAN_CACHE_REACH
            : x !== v.cellX || y !== v.cellY || z !== v.cellZ;
        if (!v.stale && v.news === news && t < v.freshUntil && !moved) return;
        v.cache.clear();
        v.seen.clear();
        v.covers.clear();
        v.roofs.clear();
        v.dark.clear();
        v.lava.clear();
        v.wet.clear();
        v.rockAround = undefined;
        v.rockUnder = undefined;
        v.kit = undefined;
        v.pits.clear();
        v.stale = false;
        v.news = news;
        v.freshUntil = t + (planning ? PLAN_CACHE_MS : cacheMs);
        v.cellX = x; v.cellY = y; v.cellZ = z;
        v.eye = p ? { x: p.x, y: p.y + 1.62, z: p.z } : null;
        // Another dimension is another world with the same coordinates: what was open there says nothing here.
        if (bot.game?.dimension !== dimension) {
            dimension = bot.game?.dimension;
            openCubes.clear();
            shadowCubes.clear();
            fallCubes.clear();
            ranOff.clear();
            noteNews();
        }
    }

    // Seen air has to be kept somewhere. World memory does not record the air the bot looks through,
    // and without this a pit seen from its edge would be ground again as soon as the bot stepped back
    // far enough to lose sight of it: it would walk up, see the pit, turn away, and walk up again.
    function noteOpen(x, y, z, open) {
        const number = cubeNumber(x, y, z);
        let bits = openCubes.get(number);
        if (!bits) {
            if (!open) return;
            if (openCubes.size >= MAX_OPEN_CUBES) openCubes.delete(openCubes.keys().next().value); // the oldest goes
            openCubes.set(number, bits = new Uint8Array(512));
        }
        const bit = bitInCube(x, y, z);
        if (open) bits[bit >> 3] |= 1 << (bit & 7);
        else bits[bit >> 3] &= ~(1 << (bit & 7));
    }
    function wasOpen(x, y, z) {
        const bits = openCubes.get(cubeNumber(x, y, z));
        if (!bits) return false;
        const bit = bitInCube(x, y, z);
        return ((bits[bit >> 3] >> (bit & 7)) & 1) === 1;
    }

    // Falling water the bot has seen is kept too, as it was seen. World memory keeps a block's name and not its
    // state, so a waterfall out of sight comes back from it as plain water, which reads as still: a pool to
    // swim up through, where the same falls in view are no way up. So water seen falling is noted by its cell,
    // and forgotten when the cell is seen to hold anything else; while the cell is out of sight, the water the
    // bot remembers there is the falling water it saw, and a route is the same with the falls in view or not.
    function noteFall(x, y, z, block) {
        const number = cubeNumber(x, y, z);
        let cube = fallCubes.get(number);
        if (isWater(block) && edition?.fallingWater?.(block) === true) {
            if (!cube) {
                if (fallCubes.size >= MAX_FALL_CUBES) fallCubes.delete(fallCubes.keys().next().value); // the oldest goes
                fallCubes.set(number, cube = new Map());
            }
            cube.set(bitInCube(x, y, z), block);
        } else if (cube) {
            cube.delete(bitInCube(x, y, z));
            if (!cube.size) fallCubes.delete(number);
        }
    }
    /** The falling water the bot saw in a cell it now remembers as water, as a remembered block; else the block given. */
    function fallSeen(x, y, z, block) {
        const fell = isWater(block) ? fallCubes.get(cubeNumber(x, y, z))?.get(bitInCube(x, y, z)) : null;
        if (!fell) return block;
        const fall = Object.create(fell);
        fall.rememberedAt = block.rememberedAt;
        return fall;
    }

    // A block of air made up for a cell perception has no block for. `unseen` marks the ones the bot
    // knows nothing about; getBlock turns those into open ground.
    const emptyCell = (x, y, z, unseen) => ({ name: air.name, type: air.id, stateId: air.defaultState ?? air.minStateId,
        boundingBox: 'empty', shapes: [], position: new Vec3(x, y, z), unseen });
    // Still water made up for an unseen cell under water the bot saw: `inferred`, so nothing takes it for seen.
    const waterCell = (x, y, z) => ({ name: water.name, type: water.id, stateId: water.defaultState ?? water.minStateId,
        boundingBox: 'empty', shapes: [], position: new Vec3(x, y, z), inferred: true });
    // The first block the bot has seen above this cell, with only cells it never saw in between, or null when
    // it saw that the way up is open (or saw nothing). Looked for up to 32 blocks above: deep enough for any
    // lake or bay a bot swims across, and for the ground it walks over, and a bound on the looking.
    const COVER_DEPTH = 32;
    const isWater = block => block.type === water.id || block.name === 'water' || block.name === 'flowing_water';
    //
    // A route search asks this of thousands of cells, most of them in the same few columns, and each asking
    // looked at up to 32 cells above: in a cave, where little is seen, the search spent its time there and ran
    // past the pathfinder's time limit, ending the walk. So the answer is kept for every cell looked up
    // through, while the believed list stands (it is cleared with it): the cells over one cell are, but for
    // one, the cells over the cell above it.
    const NO_COVER = { block: null, at: Infinity };
    function coverOver(x, y, z) {
        const climbed = [];                 // cell numbers looked up through, from this cell up
        let cover;
        for (let cell = y; ; cell++) {
            const number = cellNumber(x, cell, z);
            const known = number >= 0 ? view.covers.get(number) : undefined;
            if (known) { cover = known; break; }
            climbed.push(number);
            if (cell + 1 - y > COVER_DEPTH) break;
            if (wasOpen(x, cell + 1, z)) { cover = NO_COVER; break; }
            const above = seen(x, cell + 1, z);
            if (above) { cover = { block: above, at: cell + 1 }; break; }
        }
        if (!cover) {
            // Nothing seen as deep as it looks: no cover for this cell. The cells above it look further up.
            if (climbed[0] >= 0) view.covers.set(climbed[0], NO_COVER);
            return null;
        }
        // Every cell looked up through has the same cover, if it is near enough to it; else none.
        for (let i = 0; i < climbed.length; i++) {
            if (climbed[i] >= 0) view.covers.set(climbed[i], cover.at - (y + i) <= COVER_DEPTH ? cover : NO_COVER);
        }
        return cover.at - y <= COVER_DEPTH ? cover.block : null;
    }
    // Natural ground, by its Java name (the edition seam's `javaNameOf`): what a person takes to go on down
    // under the ground they see. Not leaves, wood, snow or anything built, which stand over open space. The
    // packed and blue ice of an iceberg is a mass of ice, like rock: taken for open space, the inside of an
    // iceberg the bot hadn't seen was a way through, and bots wandered for minutes in the pockets of water
    // between its blocks. A game version can bring new rock (the sulfur and cinnabar of the sulfur caves): a
    // natural block left off this list is taken for something built, and the rock round it for open space, so
    // a bot deep in a sulfur cave planned its way through rock it had never seen as if through air.
    const EARTH = /^(stone|granite|diorite|andesite|deepslate|tuff|calcite|dripstone_block|dirt|coarse_dirt|rooted_dirt|grass_block|podzol|mycelium|mud|clay|gravel|sand|red_sand|sandstone|red_sandstone|terracotta|[a-z_]+_terracotta|moss_block|pale_moss_block|netherrack|end_stone|blackstone|basalt|smooth_basalt|bedrock|[a-z_]*_ore|packed_ice|blue_ice|suspicious_sand|suspicious_gravel|infested_[a-z_]+|magma_block|obsidian|amethyst_block|budding_amethyst|soul_sand|soul_soil|crimson_nylium|warped_nylium|sulfur|potent_sulfur|cinnabar)$/;
    const javaName = block => edition?.javaNameOf?.(bot.registry, block.name) ?? block.name;
    // Asked of thousands of cells a search, and a block's name says it: kept by name.
    const earthNames = new Map();
    const isEarth = block => {
        if (block.boundingBox !== 'block') return false;
        let earth = earthNames.get(block.name);
        if (earth === undefined) earthNames.set(block.name, earth = EARTH.test(javaName(block)));
        return earth;
    };
    // Ground made up for an unseen cell under ground the bot saw: a block like the one it saw, `inferred`. It is
    // made on top of the block it is like rather than a copy of it: a search makes thousands of these, and
    // copying every field of a block for each took a tenth of a route search's time underground. The library
    // writes what it works out about a cell (safe, physical, height...) onto the cell's own object, so nothing
    // it says about one cell carries over to another. Made on top of the seen block, never of another made-up
    // one, so the chain stays one long.
    const earthCell = (x, y, z, like) => {
        const base = like.inferred ? Object.getPrototypeOf(like) : like;
        const cell = Object.create(base);
        cell.position = new Vec3(x, y, z);
        cell.inferred = true;
        return cell;
    };
    // Ice that lies over water: the ice a pond or lake freezes over with, and brittle ice, which roofs the water
    // of an ice cave's crevasse and is what water turns to beside blue ice.
    const OVER_WATER_ICE = /^(ice|brittle_ice)$/;
    // The ice of a frozen pond or lake is a sheet: a cell never seen, level with ice the bot sees beside it and
    // with water under it (seen, or not seen either), is taken for more of that ice. A swimmer under the ice
    // sees the sheet round them and not the piece right over their head. Brittle ice lies in a sheet the same
    // way. The ice seen beside it, or null.
    const LEVEL_SIDES = [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1]];
    function iceSheet(x, y, z) {
        let like = null;
        for (const [dx, , dz] of LEVEL_SIDES) {
            const beside = seen(x + dx, y, z + dz);
            if (beside && OVER_WATER_ICE.test(javaName(beside))) { like = beside; break; }
        }
        if (!like || wasOpen(x, y - 1, z)) return null;
        const under = seen(x, y - 1, z);
        return !under || isWater(under) ? like : null;
    }
    // A cell walled in by ground: never seen, with natural ground seen against it and no air seen against it.
    // Air the bot looks through is noted as seen, so a cell with open space beside it, that the bot looked
    // across, isn't walled in. One with none has nothing to see it through: it is in the rock behind a face
    // the bot saw. A person digging a staircase up out of a cave knows the rock goes on past the faces they
    // can see. Taken for open ground, the next step of the stair went through rock that no ray could reach
    // until the bot had dug to it, so the route never learned of it: the bot pushed against the rock it was
    // sent into until the pathfinder gave up as stuck, and was sent into it again. The block like the first
    // ground seen beside it, or null.
    const SIDES = [[0, -1, 0], [1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0, 1, 0]];
    function walledIn(x, y, z) {
        let like = null;
        for (const [dx, dy, dz] of SIDES) {
            if (wasOpen(x + dx, y + dy, z + dz)) return null;
            const beside = seen(x + dx, y + dy, z + dz);
            if (!beside) continue;
            if (!isEarth(beside)) return null; // air, water, leaves, a build: something a cell can be seen past
            like ??= beside;
        }
        return like;
    }

    // Past the part of a cave the bot can see is rock, wherever the bot stands. Once it is underground, every
    // cell it hasn't seen is rock to it (deepRock); seen from outside, the same cells would be open ground like
    // any others, and a cave mouth on a mountainside a way through the mountain, until the bot stood in it and
    // found no way on. A player takes a dark hole for a hole, not for a pass. So a cell never seen is taken for
    // rock when it lies beside open space the bot has seen that is under a roof of natural ground and has no
    // daylight: the rock is like that roof. The roof is one seen over that open cell or a cell next to it: a
    // look across a cave takes in its ceiling here and there, not over every cell. Under leaves, glass or ice,
    // or a roof someone built, nothing is taken: past the seen part of a wood or a house is more of it.
    function caveRock(x, y, z) {
        for (const [dx, dy, dz] of SIDES) {
            const nx = x + dx, ny = y + dy, nz = z + dz;
            const beside = seen(nx, ny, nz);
            if (!beside || beside.boundingBox === 'block' || isWater(beside)) continue;
            const light = edition?.lightAt(bot, new Vec3(nx, ny, nz)) ?? null;
            if (light && light.sky > 0) continue;
            const roof = caveRoof(nx, ny, nz);
            if (roof) return roof;
        }
        return null;
    }
    // The roof of natural ground seen over an open cell, or over an open cell seen next to it; null with none,
    // or under a roof of anything else.
    function caveRoof(x, y, z) {
        let found = null;
        for (let dx = -1; dx <= 1; dx++)
            for (let dz = -1; dz <= 1; dz++) {
                if (dx || dz) {
                    const level = seen(x + dx, y, z + dz);
                    if (!level || level.boundingBox === 'block') continue;
                }
                const roofAt = nearestRoof(x + dx, y + 1, z + dz);
                if (roofAt === Infinity) continue;
                const roof = seen(x + dx, roofAt, z + dz);
                if (!roof) continue;
                if (!isEarth(roof)) return null;
                found ??= roof;
            }
        return found;
    }

    // Behind a face of natural ground the bot sees is more of that ground. A player looking at a stone cliff takes
    // the mountain to be solid behind it; taken for open ground, the inside of a mountain was air a layer behind
    // its face (walledIn only reaches that one layer), and routes from a hollow at a mountain's foot dug one or two
    // blocks into the face and went on through the mountain as if through a cave. The bot dug in, met rock, and
    // planned the same tunnel again, for whole trips. So a cell never seen is taken for ground when the next cell
    // from it toward the bot's eye is natural ground, seen or taken for ground this way: the chain runs back to
    // a face the bot sees. Only so far: up to SHADOW_DEPTH blocks behind the face, past which land beyond a
    // ridge is still the open ground a person walking expects, and within SHADOW_REACH of the eye, which bounds
    // the chain. Cells above the line of sight are left open: no face stands between them and the eye.
    const SHADOW_DEPTH = 8, SHADOW_REACH = 40;
    function shadowOf(x, y, z) {
        const p = bot.entity?.position;
        if (!p) return null;
        const ex = Math.floor(p.x), ey = Math.floor(p.y + 1.62), ez = Math.floor(p.z);
        const dx = ex - x, dy = ey - y, dz = ez - z, ax = Math.abs(dx), ay = Math.abs(dy), az = Math.abs(dz);
        if (ax + ay + az <= 1 || ax + ay + az > SHADOW_REACH) return null;
        // One step toward the eye, along the way it is farthest off: the chain closes in on the eye every step.
        const [nx, ny, nz] = ax >= ay && ax >= az ? [x + Math.sign(dx), y, z] : ay >= az ? [x, y + Math.sign(dy), z] : [x, y, z + Math.sign(dz)];
        const next = believed(nx, ny, nz);
        // Not from rock that is rock only while the bot is underground (deepRock, caveRock): no face says so, and
        // what is noted here outlasts the bot's coming up.
        if (next.unseen || next.deep || !isEarth(next)) return null;
        const depth = (next.shadow ?? 0) + 1;
        if (depth > SHADOW_DEPTH) return null;
        noteShadow(x, y, z, next, depth);
        return Object.assign(earthCell(x, y, z, next), { shadow: depth });
    }

    // A cell taken for ground behind a face stays ground until it is seen. Which cells the chain above reaches
    // depends on where the eye is, and a person's idea of the rock inside a mountain doesn't change as they walk
    // along its foot. Worked out afresh from each spot, a cell on a route came and went: open ground from one
    // step, rock from the next. A route planned up through it was found gone a step later and planned again
    // through another cell, which went the next step, and so on: a search was thrown away every few seconds and
    // never finished, and bots stood in a hollow under a mountain's face for minutes. Kept as the open air is,
    // in 16-block cubes, with the ground it was taken for (one of a few kinds) and how deep behind the face.
    function noteShadow(x, y, z, like, depth) {
        const number = cubeNumber(x, y, z);
        let cells = shadowCubes.get(number);
        if (!cells) {
            if (shadowCubes.size >= MAX_SHADOW_CUBES) shadowCubes.delete(shadowCubes.keys().next().value); // the oldest goes
            shadowCubes.set(number, cells = new Uint16Array(4096));
        }
        let kind = shadowKindOf.get(like.name);
        if (kind === undefined) {
            if (shadowKinds.length >= 255) return;
            shadowKindOf.set(like.name, kind = shadowKinds.length);
            shadowKinds.push(like);
        }
        const cell = bitInCube(x, y, z), was = cells[cell];
        // The shallowest depth it was found at: a chain through it then reaches as far as it can.
        if (!was || (was & 15) > depth) cells[cell] = ((kind + 1) << 4) | depth;
    }
    function shadowNoted(x, y, z) {
        const entry = shadowCubes.get(cubeNumber(x, y, z))?.[bitInCube(x, y, z)];
        if (!entry) return null;
        return Object.assign(earthCell(x, y, z, shadowKinds[(entry >> 4) - 1]), { shadow: entry & 15 });
    }

    // Open space the bot sees run on to the edge of its sight goes on past it. A player looking down a tunnel or
    // across a cave that fades into the dark takes it to go on, not to end in a wall just where their sight gives
    // out. Taken for rock there (the rock behind a face it saw from elsewhere, or the rock of being underground),
    // the far half of a long tunnel the bot stood at the mouth of was solid: a route to its end went back the way
    // the bot came and dug through the wall beside it, when walking down the tunnel was the way. So a cell past
    // the edge of sight is taken for open ground, never seen, when the next cell from it toward the bot's eye is
    // open space it sees, or open ground taken this way: the chain runs back to open space in view. Only past the
    // edge: a cell nearer that the bot doesn't see is hidden behind something, not too far off to make out. Only
    // so far: about as far again as the bot can see, past the last open cell seen. Past that a cave is as likely to
    // close as to go on, and a route there digs, as before. At sixteen, the end of a tunnel forty blocks long, a
    // little past that, was still rock from its other end, and walks to it found no way at all.
    // The ground under such a tunnel and the rock round it stay what they were: their chain runs back to rock.
    //
    // The edge is measured from where the bot stood when the list of what it believes was begun, not from
    // where it is now: a route search keeps its list while the bot walks on, up to PLAN_CACHE_REACH blocks, and
    // what the list has as not seen was not seen from there.
    const BEYOND_DEPTH = sightRange;
    function openBeyond(x, y, z) {
        const eye = view.eye;
        if (!eye) return null;
        // From the eye to the middle of the cell, as perception measures what is in view; a block short of the
        // edge too, where the look thins out and the last cells of a tunnel in view can go unseen.
        if (Math.hypot(x + 0.5 - eye.x, y + 0.5 - eye.y, z + 0.5 - eye.z) <= sightRange - 1) return null;
        const ex = Math.floor(eye.x), ey = Math.floor(eye.y), ez = Math.floor(eye.z);
        const dx = ex - x, dy = ey - y, dz = ez - z, ax = Math.abs(dx), ay = Math.abs(dy), az = Math.abs(dz);
        // One step toward the eye, as for the shadow behind a face.
        const [nx, ny, nz] = ax >= ay && ax >= az ? [x + Math.sign(dx), y, z] : ay >= az ? [x, y + Math.sign(dy), z] : [x, y, z + Math.sign(dz)];
        const next = believed(nx, ny, nz);
        // Open air seen (or seen before), or open ground taken this way: not water, not a cell merely never seen.
        if (!airTypes.has(next.type) || (next.unseen && !next.beyond) || next.inferred) return null;
        // The chain begins at the edge of sight. Open space the bot remembers from farther off than it sees is not
        // space it sees run on, and what lies behind that stays what it was taken for. Sight is from where the bot
        // is now, a step on from where the list was begun perhaps: a cell in reach of either spot is one it sees.
        const now = bot.entity?.position;
        const outOfSight = from => Math.hypot(nx + 0.5 - from.x, ny + 0.5 - from.y, nz + 0.5 - from.z) > sightRange;
        if (!next.beyond && outOfSight(eye) && (!now || outOfSight({ x: now.x, y: now.y + 1.62, z: now.z }))) return null;
        const depth = (next.beyond ?? 0) + 1;
        if (depth > BEYOND_DEPTH) return null;
        return Object.assign(emptyCell(x, y, z, true), { beyond: depth });
    }

    // Underground, what hasn't been seen is rock. On the surface a cell never seen is taken for open ground, as a
    // person crossing land takes the land beyond the next rise to be walkable: most of it is, and what isn't is
    // seen before the bot gets there. Down in a cave it is the other way round: the open space is the cave the
    // bot can see, and the rest is rock. Taken for open ground there, the rock it hadn't seen made tunnels
    // that weren't there: a bot climbing out of a cave planned down and sideways through them, dug in, found
    // rock, and planned again, for minutes. So while the bot is underground, a cell it knows nothing of is taken
    // for rock it would have to dig, like the ground under its feet, and a route keeps to the caves it has seen
    // or digs its own way. Null on the surface. Worked out once for each believed list, as the bot moves.
    //
    // Underground is where a player sees no daylight anywhere near: not in the bot's own cell alone, but in none
    // of the open cells around it (daylightNear). A dark hollow under an overhang, a few blocks from a lit lake,
    // is not underground: the player in it sees the daylight outside, and knows the land beyond is open. Judged
    // by the bot's own cell alone, the bot's belief about every unseen cell flipped with each step in and out of
    // such a hollow: rock while in it, open ground a block outside. Each flip made a different route, into the
    // hollow and back out, and bots spent whole trips at the foot of a mountain doing that.
    function deepRock() {
        if (view.rockAround !== undefined) return view.rockAround;
        const rock = rockRoundBot();
        if (rock) {
            const { x, y, z } = bot.entity.position;
            lastDeep = { x, y, z, rock, dimension: bot.game?.dimension };
        }
        return rock;
    }
    function rockRoundBot() {
        view.rockAround = null;              // while it is worked out: the cells looked at here are judged without it
        const p = bot.entity?.position;
        if (!p) return null;
        const x = Math.floor(p.x), y = Math.floor(p.y), z = Math.floor(p.z);
        // Under something first: no sky light where its head is, or, where there is none to go by, a
        // roof seen over its head. With nothing seen round it, as in a narrow view, there is nothing to go on but
        // that.
        const sky = skyLightAt(x, y + 1, z);
        const under = sky === null ? roofOver(x, y + 1, z) : sky === 0;
        if (!under) {
            if (daylit(x, y + 1, z)) daylightSeen = { x, y: y + 1, z };
            if (underOpenSky(x, y + 1, z)) outSince = clock();
            return null;
        }
        if (!underLake(x, y + 1, z) && daylightNear(x, y + 1, z)) return null;
        // The rock it is in: what it stands on, or else the first natural ground it touches.
        for (const [dx, dy, dz] of [...SIDES, [0, 2, 0]]) { // SIDES starts with the cell underfoot
            const block = seen(x + dx, y + dy, z + dz);
            if (block && isEarth(block)) return (view.rockAround = block);
        }
        // In something built down there (a dungeon's cobblestone room, a mineshaft's planks) it touches none: the
        // rock is then the nearest natural ground it has seen, out through a gap in the wall. With no natural
        // ground seen near at all, it can't say what is round the room.
        for (let reach = 2; reach <= ROCK_REACH; reach++) {
            for (let dy = -reach; dy <= reach; dy++)
                for (let dx = -reach; dx <= reach; dx++)
                    for (let dz = -reach; dz <= reach; dz++) {
                        if (Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz)) !== reach) continue;
                        const block = seen(x + dx, y + dy, z + dz);
                        if (block && isEarth(block)) return (view.rockAround = block);
                    }
        }
        return null;
    }
    // Has the bot let water in near here by a hole it dug up into, and not been out under the open sky since? Then it is
    // in the ground under a lake, and the daylight it saw through the hole is over the water, not over land at its own
    // height. With that for daylight near by, every cell it had not seen was open ground to it: each route came up
    // again a few blocks along, through rock and lake bed it took for open land, and let the lake in once more. One
    // climb in seven out of a deep cave on Bedrock ran out of time that way.
    let outSince = -Infinity;            // when the bot was last seen under the open sky
    function underLake(x, y, z) {
        const reach = DAYLIGHT_KEPT + DAYLIGHT_REACH; // as far off as daylight seen by the hole can still count as near
        for (const hole of breaches.values()) {
            if (hole.at > outSince && Math.max(Math.abs(hole.x - x), Math.abs(hole.y - y), Math.abs(hole.z - z)) <= reach) return true;
        }
        return false;
    }
    // Where the bot was underground last: what lay round it there, and under that, is rock still. A bot that digs its way up
    // from a cave comes to where daylight falls in, through a hole or through the water of a pond it digs under, and from
    // there on the land beyond it may be open. Not the land it came up through: with that open ground too, the way on led back
    // down its stair and through the foot of the hill, and each time it was down there it was underground again and came
    // back up. So as long as it is near that spot and not under the open sky, a cell STILL_DEEP blocks under it or more is
    // what it was. A bot that has walked out of the hill sees the land fall away before it, and takes it for what it looks.
    const STILL_DEEP = 4, STILL_DEEP_NEAR = 16;
    let lastDeep = null;
    function rockUnder(y) {
        if (view.rockUnder === undefined) {
            view.rockUnder = null;
            const p = bot.entity?.position;
            if (lastDeep && p && lastDeep.dimension === bot.game?.dimension
                && Math.max(Math.abs(p.x - lastDeep.x), Math.abs(p.y - lastDeep.y), Math.abs(p.z - lastDeep.z)) <= STILL_DEEP_NEAR
                && !underOpenSky(Math.floor(p.x), Math.floor(p.y) + 1, Math.floor(p.z))) view.rockUnder = { top: Math.floor(lastDeep.y) - STILL_DEEP, rock: lastDeep.rock };
        }
        return view.rockUnder && y <= view.rockUnder.top ? view.rockUnder.rock : null;
    }
    // Full daylight, as straight down from the sky: what falls through water or in from the side is less.
    function underOpenSky(x, y, z) {
        const sky = skyLightAt(x, y, z);
        return sky === null ? !roofOver(x, y, z) : sky === 15;
    }
    // The sky's light in a cell, or null where there is none to go by: the edition has no light to give, or the dimension has
    // no sky. In the Nether and the End an edition may answer the same for every cell, a high hall and a hollow deep in the
    // rock alike; whether a cell is in the open there is for the roof over it to say.
    function skyLightAt(x, y, z) {
        return NO_SKY.test(bot.game?.dimension ?? '') ? null : edition?.lightAt(bot, new Vec3(x, y, z))?.sky ?? null;
    }
    const NO_SKY = /^(minecraft:)?(the_)?(nether|end)$/;
    // How far from the bot natural ground is looked for when it touches none: across the largest dungeon room
    // from its middle, and a little way out of a gap in its wall.
    const ROCK_REACH = 8;

    // Does daylight reach any open cell the bot has seen near its head? The cells looked at are a coarse grid
    // DAYLIGHT_REACH blocks each way, at head height and a few blocks up, seen and open (air, water: something light
    // passes). The edition knows the sky light of each cell (Java's server sends it, Bedrock's is worked out from
    // the blocks, as the game does), so it is any of them with sky light at all, as a player sees the light fall in.
    // Only where there is no such light to go by (skyLightAt) is it any of them with no roof seen over it; leaves, glass and
    // ice aren't a roof (LETS_DAYLIGHT). The bot's own cell
    // is one of them, so with nothing else seen it comes to what is over its head. A wide overhang has a roof over
    // every open cell a few blocks round, so the look reaches twelve blocks: a player under one sees the daylight
    // at its rim. Java's light reads no daylight for ground dug open since it was sent, but among all the cells
    // looked at here some read it; in a cave, where none does, a roof out of sight is no daylight.
    // Only what was seen counts, asked of perception
    // itself: the believed list would keep, for each cell asked about here, what it made of it before this
    // answer was known, and unseen rock round a cave would stay open ground in it.
    //
    // The grid is a sample: which cells it falls on shifts with each step the bot takes, and it looks at two
    // heights only. So the lit cell last found is kept (daylightSeen), and asked about first: while it is within
    // DAYLIGHT_KEPT of the bot's head each way, up and down too, and still open and lit, the daylight is near
    // whether or not the sample falls on it again. A player who saw the light fall in from one step knows it is
    // there from the next, and from a few blocks up a climb. It is kept a little farther than the grid looks, and
    // dropped once the bot is past that: a bot that has gone in far enough to be underground stays underground
    // until it is back within sight of the light, not from the first step back toward it: one step across the
    // line doesn't turn every cell it hasn't seen from rock to open ground and back.
    const seenAt = seen;
    const DAYLIGHT_REACH = 12, DAYLIGHT_STEP = 3, DAYLIGHT_KEPT = 16;
    let daylightSeen = null;
    const daylit = (cx, cy, cz) => {
        const cell = seenAt(cx, cy, cz);
        if (!cell || cell.boundingBox === 'block') return false;
        const sky = skyLightAt(cx, cy, cz);
        return sky === null ? !roofOver(cx, cy, cz) : sky > 0;
    };
    function daylightNear(x, y, z) {
        const kept = daylightSeen;
        if (kept) {
            const away = Math.max(Math.abs(kept.x - x), Math.abs(kept.y - y), Math.abs(kept.z - z));
            if (away <= DAYLIGHT_KEPT && daylit(kept.x, kept.y, kept.z)) return true;
            daylightSeen = null;
        }
        for (let dy = 0; dy <= DAYLIGHT_STEP; dy += DAYLIGHT_STEP)
            for (let dx = -DAYLIGHT_REACH; dx <= DAYLIGHT_REACH; dx += DAYLIGHT_STEP)
                for (let dz = -DAYLIGHT_REACH; dz <= DAYLIGHT_REACH; dz += DAYLIGHT_STEP) {
                    const cx = x + dx, cy = y + dy, cz = z + dz;
                    if (!daylit(cx, cy, cz)) continue;
                    daylightSeen = { x: cx, y: cy, z: cz };
                    return true;
                }
        return false;
    }
    // Blocks the daylight comes through, which are no roof to the light: leaves, glass, the clear ice a pond
    // freezes over with, and the brittle ice over a crevasse's water. A player in a frozen pond sees the daylight through the ice.
    const LETS_DAYLIGHT = /leaves|glass|^ice$|^frosted_ice$|^brittle_ice$/;
    function roofOver(x, y, z) {
        freshen(); // the roofs kept are numbered as the believed list is
        return nearestRoof(x, y + 1, z) < Infinity;
    }
    // The height of the nearest roof the bot has seen at or above a cell, within ROOF_REACH of it, or Infinity.
    // Asked of every step a route search weighs on Bedrock (isDark), each time looking up to 24 cells: kept for
    // every cell looked up through, while the believed list stands, as the cover over a cell is (coverOver).
    function nearestRoof(x, c, z) {
        const climbed = [];
        let found = Infinity, known = false;
        for (let h = c; h < c + ROOF_REACH; h++) {
            const number = cellNumber(x, h, z);
            const kept = number >= 0 ? view.roofs.get(number) : undefined;
            if (kept !== undefined) { found = kept; known = true; break; }
            climbed.push(number);
            const above = seenAt(x, h, z);
            if (above?.boundingBox === 'block' && !LETS_DAYLIGHT.test(above.name)) { found = h; break; }
        }
        // A cell looked up through has the roof found, if that is near enough to it. None found means none near
        // the first cell, or near any of them when the look ended at a cell already known to have none.
        for (let i = 0; i < climbed.length; i++) {
            if (climbed[i] < 0) continue;
            if (found < Infinity) view.roofs.set(climbed[i], found < c + i + ROOF_REACH ? found : Infinity);
            else if (known || i === 0) view.roofs.set(climbed[i], Infinity);
        }
        return found < c + ROOF_REACH ? found : Infinity;
    }

    /** The block the bot believes is at a cell. Never null: a cell it knows nothing of comes back marked `unseen`. */
    // A cell's number in the believed list, or -1 for one too far from where the list was started.
    function cellNumber(x, y, z) {
        const dx = x - view.cellX + HALF, dz = z - view.cellZ + HALF;
        return dx >= 0 && dx < SPAN && dz >= 0 && dz < SPAN && y >= -512 && y < 512 ? (dx * SPAN + dz) * 1024 + (y + 512) : -1;
    }

    // What perception says is in a cell: the live block, a remembered one, or null. A search asks this of the
    // same cells over and over, for the cells themselves and for the cells round and over the ones it weighs
    // (coverOver, walledIn, the daylight and roofs), and each asking checks the cell is in view and looks it
    // up in memory: a fifth of a route search's time underground went to asking again. So the answer is kept
    // while the believed list stands, and cleared with it. Only ever asked while that list is fresh (from
    // believed or after freshen), so the cell numbers match it.
    function seen(x, y, z) {
        const number = cellNumber(x, y, z);
        if (number >= 0) {
            const kept = view.seen.get(number);
            if (kept !== undefined) return kept;
        }
        const block = getPerception()?.believedAt(x, y, z, sightRange) ?? null;
        if (number >= 0) view.seen.set(number, block);
        return block;
    }

    function believed(x, y, z) {
        x = Math.floor(x); y = Math.floor(y); z = Math.floor(z);
        freshen();
        const number = cellNumber(x, y, z);
        const listed = number >= 0;
        if (listed) {
            const known = view.cache.get(number);
            if (known !== undefined) return known;
        }
        let block = seen(x, y, z);
        if (block) {
            // A block perception read from the world just now (one from memory carries `rememberedAt`).
            if (block.rememberedAt === undefined) {
                noteOpen(x, y, z, airTypes.has(block.type));
                if (fallCubes.size || isWater(block)) noteFall(x, y, z, block);
                if (ranOff.size) seenAfterRunOff(x, y, z, block);
            } else if (ranOff.size && hasRunOff(x, y, z, block)) {
                block = emptyCell(x, y, z, false);
            } else if (fallCubes.size) {
                block = fallSeen(x, y, z, block);
            }
        } else if (wasOpen(x, y, z)) {
            block = emptyCell(x, y, z, false);
        } else {
            const cover = coverOver(x, y, z);
            let walls;
            // Under lake ice is water, as under water: a person knows a frozen lake goes on under its ice. Taken
            // for open ground there (or, beside the bank, for the bank's rock behind its face), the cells under
            // the ice were a floor to walk on, and bots walked in under the ice and drowned. Under brittle ice
            // it is the same: the water it froze out of, or a crevasse, which is a few blocks of air and then
            // water, and no floor either way.
            block = water && overFalls(x, y, z) ? waterCell(x, y, z)
                : cover && water && (isWater(cover) || OVER_WATER_ICE.test(javaName(cover))) ? waterCell(x, y, z)
                : cover && isEarth(cover) ? earthCell(x, y, z, cover)
                : (walls = iceSheet(x, y, z)) ? earthCell(x, y, z, walls)
                : openBeyond(x, y, z)
                ?? ((walls = walledIn(x, y, z)) ? earthCell(x, y, z, walls)
                : shadowNoted(x, y, z) ?? shadowOf(x, y, z)
                ?? ((walls = deepRock() ?? caveRock(x, y, z) ?? rockUnder(y)) ? Object.assign(earthCell(x, y, z, walls), { deep: true })
                : emptyCell(x, y, z, true)));
        }
        if (listed) view.cache.set(number, block);
        return block;
    }

    // Is a cell right over falling water the bot has seen? Then it is water too: water falls from water. Only a walk
    // that may swim up falls asks (upFalls). To a bot digging up through wet rock, the water running down its own
    // stair behind it would be a lake overhead.
    const climbsOut = () => bot.pathfinder?.goal?.climbsOut === true;
    function overFalls(x, y, z) {
        if (!climbsOut()) return false;
        const under = seen(x, y - 1, z);
        return Boolean(under) && isWater(under) && edition?.fallingWater?.(fallSeen(x, y - 1, z, under)) === true;
    }

    // Which rule a cell the bot hasn't seen is filled in by, in the order believed tries them, for the record
    // of a stalled trip: a route that comes and goes as the bot walks shows here which rule changed its mind.
    function ruleAt(x, y, z) {
        x = Math.floor(x); y = Math.floor(y); z = Math.floor(z);
        freshen();
        if (seen(x, y, z)) return 'seen';
        if (wasOpen(x, y, z)) return 'wasOpen';
        if (water && overFalls(x, y, z)) return 'overFalls';
        const cover = coverOver(x, y, z);
        if (cover && water && (isWater(cover) || OVER_WATER_ICE.test(javaName(cover)))) return 'underWater';
        if (cover && isEarth(cover)) return 'cover';
        if (iceSheet(x, y, z)) return 'iceSheet';
        if (openBeyond(x, y, z)) return 'beyond';
        if (walledIn(x, y, z)) return 'walledIn';
        if (shadowNoted(x, y, z)) return 'shadowNoted';
        if (shadowOf(x, y, z)) return 'shadow';
        if (deepRock()) return 'deepRock';
        if (caveRock(x, y, z)) return 'caveRock';
        if (rockUnder(y)) return 'rockUnder';
        return 'open';
    }

    // The library's getBlock reads `this.bot.blockAt` and then works out, from its own lists, whether
    // the block can be walked through, stood on, climbed, and so on. It is run on a copy of the
    // Movements object whose `bot` answers from the believed world, so those rules stay the library's
    // and are not written out a second time here.
    const believer = { blockAt: pos => believed(pos.x, pos.y, pos.z) };
    // Asked of every cell a search looks at, and the seam answers by name: kept by name.
    const fallingNames = new Map();
    const fallsUnheld = block => {
        let falls = fallingNames.get(block.name);
        if (falls === undefined) fallingNames.set(block.name, falls = edition?.fallsUnheld?.(block) === true);
        return falls;
    };
    function getBlock(read, movements, pos, dx, dy, dz) {
        let view = movements[VIEW];
        if (view?.bot !== believer) { // none yet, or one left by legs the bot had before these
            view = Object.create(movements, { bot: { value: believer } });
            Object.defineProperty(movements, VIEW, { value: view, writable: true, configurable: true });
        }
        const block = read(view, pos, dx, dy, dz);
        // The library knows only sand and gravel fall, and won't dig under them. A Bedrock snow layer falls too,
        // into each cell dug under it: a bot dug, the snow dropped, it dug again, for minutes. Red sand and
        // concrete powder fall on both editions. The edition seam says which blocks fall.
        if (!block.canFall && fallsUnheld(block)) block.canFall = true;
        // A ladder's plate is as high as its cell whichever way it faces, and a bot steps off its top. One remembered by name
        // alone comes back in its default state, which on Bedrock has no plate, and a step up from it is then too high.
        if (block.name === 'ladder') block.height = Math.floor(pos.y + dy) + 1;
        if (block.unseen && !hangsOverOpenAir(pos.x + dx, pos.y + dy, pos.z + dz)) {
            // Open ground: the library has just judged it as air (walk through it), and this adds
            // that it will bear the bot's weight, with its top where a full block's would be.
            block.physical = true;
            block.height = Math.floor(pos.y + dy) + 1;
        }
        return block;
    }

    // Ground doesn't hang in the air. Near the bot, a cell never seen whose first cell seen below it, straight down
    // and not far, is open air (seen empty, now or before) is taken for more of that air: it bears no weight. A
    // player on top of a pillar they built sees the drop round it and doesn't take the sky beside them for a floor,
    // a level above the air they have just looked at. Farther off, and over ground never seen at all, open ground
    // stays the rule: the way over a ridge is taken to go on until it is seen.
    const HANG_REACH = 16, HANG_DEPTH = 8;
    function hangsOverOpenAir(x, y, z) {
        const p = bot.entity?.position;
        if (!p || Math.max(Math.abs(x + 0.5 - p.x), Math.abs(z + 0.5 - p.z)) > HANG_REACH) return false;
        for (let below = y - 1; below >= y - HANG_DEPTH; below--) {
            if (wasOpen(x, below, z)) return true;
            const cell = seen(x, below, z);
            if (cell) return cell.boundingBox === 'empty' && !cell.liquid && !isWater(cell);
        }
        return false;
    }

    // The library plans a slantwise step onto a cell it can stand on as a step UP onto that cell, and
    // goToGoal's corner rule reads "can be stood on" as "is in the way". Both are right for real blocks
    // and wrong for open ground, which is both at once. Left alone, a search through unseen country
    // would have no level slantwise steps, and would be searched as a staircase of right angles that
    // its own distance estimate does not expect: thousands of cells looked at for a short trip. So
    // wherever an unseen cell is part of a slantwise step, the plain level step is added here.
    function addUnseenDiagonals(movements, node, neighbors) {
        for (const [dx, dz] of DIAGONALS) {
            const feet = movements.getBlock(node, dx, 0, dz);
            const sideA = [movements.getBlock(node, dx, 0, 0), movements.getBlock(node, dx, 1, 0)];
            const sideB = [movements.getBlock(node, 0, 0, dz), movements.getBlock(node, 0, 1, dz)];
            // All of it seen: the library's own answer stands.
            if (!feet.unseen && !sideA.some(b => b.unseen) && !sideB.some(b => b.unseen)) continue;
            const head = movements.getBlock(node, dx, 1, dz);
            const ground = movements.getBlock(node, dx, -1, dz);
            // Room for the body on the cell and past both corners, and something to stand on.
            if (!feet.safe || !head.safe || !ground.physical || [...sideA, ...sideB].some(b => !b.safe)) continue;
            // Nothing is dug: every cell here is passable. safeOrBreak then only adds what the library
            // adds for a passable cell, the cost of entities and of areas a caller has ruled out.
            const none = [];
            let cost = Math.SQRT2 + movements.safeOrBreak(feet, none) + movements.safeOrBreak(head, none)
                + Math.min(movements.safeOrBreak(sideA[0], none) + movements.safeOrBreak(sideA[1], none),
                    movements.safeOrBreak(sideB[0], none) + movements.safeOrBreak(sideB[1], none));
            if (movements.getBlock(node, 0, 0, 0).liquid) cost += movements.liquidCost;
            if (cost > 100) continue;
            neighbors.push(new Move(feet.position.x, feet.position.y, feet.position.z, node.remainingBlocks, cost));
        }
    }

    // Open ground is fine to walk on at the bot's own level: a step there is looked at before it is taken. A
    // drop is another matter. Off an edge the landing is below the edge, and the cells just under a lip are
    // hidden by the ground the bot stands on, so they are never seen until the bot stands at the edge and
    // looks down. Taken for open ground, they had routes drop off ledges and cliffs onto ground that wasn't
    // there: a bot leaving a creeper behind ran off a floor 40 blocks up. A player looks before they drop.
    // So a step down to the side, whichever move the library made it with, is kept only when the ground it
    // lands on has been seen. Straight down is digging down where the bot stands, and has a rule of its own (below).
    //
    // Open ground is taken on trust only while it is still ahead, too. Next to the bot, a step must land on
    // ground it has seen: a player looks where they put their feet. Through a player's screen the ground
    // beside and behind the bot is out of view, and a route that turned that way had the bot step off the
    // rim of a shaft at its own level, onto air it had never looked at, and fall sixty blocks. Once a step is
    // this near, check() (below) finds it gone and has the route planned again, by ground the bot has seen;
    // the walking gaze has usually seen the ground straight ahead by then. A step that digs its way or places
    // its own ground is left alone: the bot looks at what it digs, and it stands on what it places. So, for now,
    // is a level step onto ground the bot can't see from where it stands, whichever way it turns (outOfSight):
    // it is weighed again once the bot can see it.
    //
    // And a long drop is kept only into still water seen to be deep. The library lets a route drop any height
    // into water, and from the rim of a shaft the bot could see a trickle on its floor and a stream falling down
    // its wall fifty blocks below: it jumped for them and was killed. A player jumps from high up only into a
    // pool they can see is deep, so the landing must be still water (a source, not water running or falling:
    // the edition seam's `stillWater`), with water seen under it too, not water the water rule took on trust.

    // Ground the bot has looked at, as these rules need it: not a cell never seen, and not one only taken for
    // ground because of ground seen above it (the ground rule). That guess is good for planning far ahead, but
    // the top of an overhang hides the drop under it: a bot walked off a ledge onto rock it had only guessed
    // at and fell thirty blocks.
    const lookedAt = block => !block.unseen && !block.inferred;

    // Can the bot's eye not see the top of a cell from where it is, whichever way it turns? So the cell of the
    // ground a step lands on, round the bend of a corridor, behind the corner of the wall. A player there walks up
    // to the corner and looks round it; a cell they could see by turning their head, they look at first. Only what
    // the bot knows stands in the way: a block it has looked at that it can't see through. A cell it hasn't looked
    // at may be open, so a line through one is a line it might see along, and the top counts as in sight. The top
    // is aimed at where perception aims at a face, its middle and near each corner, and is out of sight only when
    // every one of those lines is cut.
    const TOP_AIMS = [[0.5, 0.5], [0.1, 0.1], [0.9, 0.1], [0.1, 0.9], [0.9, 0.9]];
    const SIGHT_STRIDE = 0.05; // how far apart along a line of sight the cells it passes are taken (blocks)
    const hidesWhatIsBehind = block => lookedAt(block) && block.boundingBox === 'block' && bot.registry.blocks[block.type]?.transparent !== true;
    function outOfSight(eye, x, y, z) {
        return TOP_AIMS.every(([u, v]) => !lineOfSight(eye, x + u, y + 1.001, z + v));
    }
    // Is there nothing the bot knows of to hide the point from the eye? The cells along the line are taken at short
    // strides; a stride that clips the corner of a cell can pass it by, which only counts more as in sight.
    function lineOfSight(eye, px, py, pz) {
        const dx = px - eye.x, dy = py - eye.y, dz = pz - eye.z;
        const strides = Math.ceil(Math.hypot(dx, dy, dz) / SIGHT_STRIDE);
        let cx = Math.floor(eye.x), cy = Math.floor(eye.y), cz = Math.floor(eye.z);
        for (let i = 1; i <= strides; i++) {
            const x = Math.floor(eye.x + dx * i / strides), y = Math.floor(eye.y + dy * i / strides), z = Math.floor(eye.z + dz * i / strides);
            if (x === cx && y === cy && z === cz) continue;
            cx = x; cy = y; cz = z;
            if (hidesWhatIsBehind(believed(x, y, z))) return false;
        }
        return true;
    }
    const eyeOf = p => ({ x: p.x, y: p.y + (bot.entity?.eyeHeight ?? 1.62), z: p.z });

    // The ground of near steps refused for not being looked at while the bot could see it from where it stands: a
    // walk that finds no way at all looks at that ground and plans again (gotoLooking).
    let refusedGround = { at: '', cells: new Map() };
    const spotOf = p => `${Math.floor(p.x)},${Math.floor(p.y)},${Math.floor(p.z)}`;
    function noteRefused(here, x, y, z) {
        const at = spotOf(here);
        if (refusedGround.at !== at) refusedGround = { at, cells: new Map() };
        if (refusedGround.cells.size < 64) refusedGround.cells.set(`${x},${y},${z}`, { x, y, z });
    }

    // Is there seen ground (or water that isn't falling) close under a cell: within the pathfinder's own drop
    // height, below the cell at `y`? Falling water is looked through, as it lands somewhere further down.
    function floorBelow(movements, x, y, z) {
        for (let down = 1; down <= movements.maxDropDown + 1; down++) {
            const block = movements.getBlock({ x, y, z }, 0, -down, 0);
            if (!lookedAt(block)) return false;
            if (block.physical) return true;
            if (block.liquid && edition?.fallingWater?.(block) !== true) return true;
        }
        return false;
    }

    // May a route swim up the waterfall a cell is in? Only a walk out of a hollow or a hole (its goal says so,
    // `climbsOut`): water pouring in is a way up for a player who is down there with no other. And only one no
    // taller than FALLS_MOST, as far as the bot has seen it, with room at its top to come up into.
    function upFalls(movements, x, y, z) {
        if (!climbsOut()) return false;
        const falls = at => edition?.fallingWater?.(movements.getBlock({ x, y: at, z }, 0, 0, 0)) === true;
        let top = y, foot = y;
        while (top - foot < FALLS_MOST && falls(top + 1)) top++;
        while (top - foot < FALLS_MOST && falls(foot - 1)) foot--;
        const over = movements.getBlock({ x, y: top + 1, z }, 0, 0, 0);
        return top - foot < FALLS_MOST && !over.physical;
    }

    // Is there seen ground close under every cell of a gap a jump crosses?
    function floorUnder(movements, node, move) {
        const steps = Math.max(Math.abs(move.x - node.x), Math.abs(move.z - node.z));
        for (let k = 1; k < steps; k++) {
            const x = node.x + Math.round((move.x - node.x) * k / steps), z = node.z + Math.round((move.z - node.z) * k / steps);
            if (!floorBelow(movements, x, node.y, z)) return false;
        }
        return true;
    }

    // A block is placed against another, and the game puts it on the face clicked, unless the block clicked is
    // one a placed block replaces (a thin snow layer, grass): then it goes into that block's own cell. Nor can a
    // block go against air or water. The pathfinder checks neither: it planned pillars against the snow under
    // the bot, and, planning from where the bot was in mid-jump, against the air under it. The server put the
    // block somewhere else or nowhere, and the same step was planned again and again. So a step that places
    // needs something solid to place against. Further along a route an empty cell is let be: an earlier step
    // of the same route puts a block there (a pillar's next block goes on the one below it). From where the
    // bot stands now, nothing has been placed yet, so there it must be solid.
    function placeable(movements, ownCell, move) {
        for (const place of move.toPlace) {
            if (place.useOne) continue;
            const against = movements.getBlock(place, 0, 0, 0);
            if (against.physical) continue;
            if (ownCell || !/^(air|cave_air|void_air)$/.test(against.name)) return false;
        }
        return true;
    }

    // Is the walk's goal deep in the ground below the bot: under DEEP_GOAL_Y, and DEEP_BELOW or more under its feet?
    // A player heading down to a deep cave from the ground over it digs a staircase down, and so may a route.
    // And goes on down it: the stair is open to the sky behind the bot, so the bot in it is not underground, and
    // with the goal nearer than DEEP_BELOW it would be a goal near by. So a goal that was deep below the bot stays
    // deep to it while the bot is still above it and on its way down: each time the goal is found deep, where the
    // bot stands is kept, and the next time counts only within DEEP_BELOW blocks, across, of that spot. A stair can
    // turn aside on the way down as far as it needs; a bot that has gone off somewhere else is no longer on it.
    let deepFrom = null;    // { x, y, z } of that goal, and { fromX, fromZ }, where the bot stood when it was last deep
    function deepGoal() {
        const goal = bot.pathfinder?.goal, p = bot.entity?.position;
        if (typeof goal?.y !== 'number' || !p || goal.y >= DEEP_GOAL_Y) return false;
        const deep = p.y - goal.y >= DEEP_BELOW
            || (deepFrom !== null && deepFrom.x === goal.x && deepFrom.y === goal.y && deepFrom.z === goal.z
                && p.y > goal.y && Math.hypot(p.x - deepFrom.fromX, p.z - deepFrom.fromZ) <= DEEP_BELOW);
        if (deep) deepFrom = { x: goal.x, y: goal.y, z: goal.z, fromX: p.x, fromZ: p.z };
        return deep;
    }
    // Is a step no lower than the walk's goal? Yes for a goal with no height (a place on the map, say).
    function notBelowGoal(move) {
        const goalY = bot.pathfinder?.goal?.y;
        return typeof goalY !== 'number' || move.y >= goalY;
    }

    // A spike (pointed dripstone, a sulfur cave's sulfur spike, or an ice cave's icicle) is never ground a step lands on. Its top is a
    // point, not a floor. One hanging from a roof can only be stood on once the block it hangs from is dug, and
    // then it falls, with the bot on it: digging down through a cave's roof onto a spike seen from the cave
    // below, bots fell fifteen blocks, and the spike that fell with them killed them. A remembered spike comes
    // back in its default state, which says nothing of which way it pointed, so this goes by its name alone
    // (SPIKES, the shared list of what is no ground). Both editions use the same names.

    // Where the fall of a step down ends up counting from. A vine slows a fall and the fall starts again below it,
    // so down a column of vines the bot knows of, it is the lowest vine over the landing; otherwise the step's
    // start. A vine never seen is open ground to a search, not a vine, and takes no fall.
    function slideFrom(movements, node, move) {
        for (let y = move.y; y < node.y; y++) {
            const block = movements.getBlock({ x: move.x, y, z: move.z }, 0, 0, 0);
            if (block.climbable && !block.physical) return y;
        }
        return node.y;
    }

    function withoutBlindDrops(movements, node, neighbors) {
        const here = bot.entity?.position;
        const seenWater = block => !block.unseen && !block.inferred && isWater(block);
        const pool = (top, under) => seenWater(top) && seenWater(under) && (edition ? edition.stillWater(top) === true : true);
        const ownCell = here && node.x === Math.floor(here.x) && node.y === Math.floor(here.y) && node.z === Math.floor(here.z);
        // A search that only asks whether there is a way (to a mob, for the reflexes) is not about to be walked: a step
        // next to the bot is as far off to it as any other. A player facing a zombie across a field knows they can walk
        // up to it without a look at their own feet.
        const asked = onlyAsks(movements);
        // A drop costs a health for each block past the third, and one more for a hair's breadth on top: no step is worth the
        // last of it. A leap comes down from the top of its jump, a block and a quarter up.
        const lives = Math.ceil(bot.health ?? 20) + 2;
        const kills = (move, leap) => slideFrom(movements, node, move) - move.y + (leap ? 1.25 : 0) >= lives
            && !isWater(movements.getBlock(move, 0, 0, 0));
        return neighbors.filter(move => {
            if (stuckSteps.size && wasStuckOn(node, move)) return false;
            if (move.toPlace?.length && !placeable(movements, ownCell, move)) return false;
            // No step up onto a block set down in the water a swimmer is under. With water over its head the bot
            // has no footing to jump from: it rises through the water, and a block placed beside it there is no
            // stair. The pathfinder prices that jump like a step on dry ground, the same as a stroke upward.
            if (move.y > node.y && move.toPlace?.length && isWater(movements.getBlock(node, 0, 0, 0))
                && isWater(movements.getBlock(node, 0, 1, 0))) return false;
            if (SPIKES.has(movements.getBlock(move, 0, -1, 0).name)) return false;
            if (node.y - move.y >= 2 && kills(move, Math.abs(move.x - node.x) > 1 || Math.abs(move.z - node.z) > 1)) return false;
            if (node.y - move.y > movements.maxDropDown && slideFrom(movements, node, move) - move.y > movements.maxDropDown
                && !pool(movements.getBlock(move, 0, 0, 0), movements.getBlock(move, 0, -1, 0))) return false;
            // Nothing over the bot's head is dug with sand or gravel over it: what is over it falls on the bot, and
            // the next block of the column after it. That is digging straight up, or the room over its head that a
            // step up needs. A player digs a staircase up through gravel, as down through anything, opening the way
            // beside them first, so what falls lands on the step ahead and is dug again there (FALLING_PRICE). Dug
            // from under it, a deposit of gravel buried the bot over and over.
            if (move.toBreak?.some(block => block.x === node.x && block.z === node.z && block.y > node.y + 1
                && movements.getBlock(block, 0, 1, 0).canFall)) return false;
            // A step into a drop whose foot the bot couldn't see from its rim, under the rim, lands only on ground it
            // has seen: a step down off the rim, and a level step along under it too. A route that went off the rim just
            // past the stretch held, onto unseen ground there, walked on under the rim along the same unseen ground,
            // and was refused when the bot came near it, as the step down had been: a bot on the ice of a frozen pond
            // paced from one end of its rim to the other for the rest of a trip. A step that digs its way, or places
            // its own ground, doesn't stand on the unseen ground.
            if (blindColumns.size && !move.toBreak?.length && !move.toPlace?.length && blindColumn(move.x, move.z, move.y)
                && !lookedAt(movements.getBlock(move, 0, -1, 0))) return false;
            // No step up a waterfall. Down a mountain's stepped face the water runs across each ledge and falls again,
            // so ground was always close under the next step up, and routes swam up the falls: bots came out on a
            // ledge twenty blocks up with no way on, or lost the stream forty blocks up and fell. A player goes
            // up beside a waterfall, not in it. Out of a hollow is another matter (upFalls).
            if (move.y > node.y && edition?.fallingWater?.(movements.getBlock(move, 0, 0, 0)) === true
                && !upFalls(movements, move.x, move.y, move.z)) return false;
            // Digging out the block under its own feet drops it onto whatever is under that, which nobody can see
            // until the block above it is gone, so it is planned only onto ground the bot has seen (back down a
            // pillar it built, say). A player doesn't dig straight down. Coming back down to a deep cave, bots dug
            // straight down from the ground over it, into its roof, and fell forty blocks to their death.
            // Straight down with nothing to dig, through cells never seen, is how a route gets downhill across
            // land the bot hasn't seen, and far ahead it stays: open ground is both air to walk through and
            // ground to stand on. Next to the bot it is a fall. Down a column of them beside the rim of a drop
            // whose top alone it had seen, the library made a stair with a free step at each cell, and the bot
            // went down it and fell 28 blocks. So next to the bot, however far down, such a step lands only on
            // ground it has seen, as a drop to the side does. Swimming down through water is left alone.
            // Nor straight up through a block over its head: what is over that block is out of sight until it
            // is gone, and sand or gravel there falls on the bot, as lava or water pours in. A player digs a
            // staircase up, as down, so what falls lands on the step ahead. Building a pillar up an open shaft
            // digs nothing and is left alone, as is breaking the ice over water the bot is swimming in: a
            // swimmer has no stair to dig, and the water breaks the fall of whatever comes down.
            if (move.x === node.x && move.z === node.z) {
                if (move.y > node.y && move.toBreak?.length) return movements.getBlock(node, 0, 0, 0).liquid === true;
                if (move.y >= node.y) return true;
                if (move.toBreak?.length) return lookedAt(movements.getBlock(move, 0, -1, 0));
                const into = movements.getBlock(move, 0, 0, 0);
                if (into.liquid) return true;
                const beside = here && Math.hypot(move.x + 0.5 - here.x, move.z + 0.5 - here.z) <= STEP_LOOK && move.y < here.y;
                return !beside || (!into.unseen && lookedAt(movements.getBlock(move, 0, -1, 0)));
            }
            // Next to the bot means with its eyes over the ground the step lands on, too. From lower down, up a
            // ladder under the lip of the ledge it leads to, the top of that ground is hidden by its own edge: the
            // step is still ahead, and the bot sees its ground as it comes up over it.
            // And a step on from a cell next to the bot that it has to drop down to is next to it too, however far
            // the step itself is: from the moment the bot steps off, it is in the air until it lands there, and it
            // can't stop or look again in mid-air. Sprinting down a slope to a canyon, a bot dropped two steps in a
            // row and ran on from the second onto ground taken to lie behind the rim's face: three blocks off when
            // the route was planned, so a step further on, and there was no ground there at all. It touched the rim
            // for one tick and fell sixty-eight blocks.
            const dropsTo = here && node.y < Math.floor(here.y) && Math.hypot(node.x + 0.5 - here.x, node.z + 0.5 - here.z) <= STEP_LOOK;
            const near = here && !asked && (Math.hypot(move.x + 0.5 - here.x, move.z + 0.5 - here.z) <= STEP_LOOK || dropsTo)
                && Math.abs(move.y - here.y) <= 2 && here.y + (bot.entity.eyeHeight ?? 1.62) >= move.y + EYES_OVER
                && !move.toBreak?.length && !move.toPlace?.length;
            // A jump across a gap (the library's parkour, up to four blocks) lands only on ground the bot has
            // seen, however far ahead: a player never jumps for ground they haven't looked at. Routes jumped
            // a shaft for open ground on its far side and fell in.
            const leap = Math.abs(move.x - node.x) > 1 || Math.abs(move.z - node.z) > 1;
            // Nor across a gap that would kill on a miss: a jump the pathfinder plans can still fall short,
            // and a player jumps only a gap with a floor they can see not far below it. Routes jumped the
            // corners of a shaft fifty blocks deep, and missed.
            if (leap && !floorUnder(movements, node, move)) return false;
            // Nor up a block across a gap. The pathfinder allows it, but the bot misses it often (routes up snowy
            // slopes zigzagged by such jumps and the bot stood jumping at one for minutes), and a player climbs
            // there by the slope instead.
            if (leap && move.y > node.y) return false;
            // Nor from a block lower than a full one up to a higher top: an ice crystal, a slab, the snow on the ground.
            // The search has both a cell apart from their neighbors and calls the jump level, but the bot rises
            // over the difference as well, and falls short.
            if (leap && movements.getBlock(move, 0, -1, 0).height - movements.getBlock(node, 0, -1, 0).height > LEAP_RISE) return false;
            // Nor into a waterfall with no ground seen close under it: falling water carries a swimmer down
            // with it, off whatever ledge it falls from. Routes swam down the falls in a shaft and went over.
            // From one stream of falls the bot is swimming up into the next is no such step.
            if (edition?.fallingWater?.(movements.getBlock(move, 0, 0, 0)) === true && !floorBelow(movements, move.x, move.y, move.z)
                && !(move.y >= node.y && edition.fallingWater(movements.getBlock(node, 0, 0, 0)) === true && upFalls(movements, move.x, move.y, move.z))) return false;
            if (move.y >= node.y && !near && !leap) return true;
            // A step down a block to the side that digs out the cell it goes into may land on ground never seen,
            // underground or on the way down to a goal deep in the ground. Once that block is gone the floor under
            // it is in view before the bot steps down, and the walk looks at the step again the moment the dig
            // ends (afterDig, below): one whose floor turns out to be air is planned again. That is how a player
            // digs their way down, a staircase, and the safe way: digging straight down drops the bot onto ground
            // nobody can see (above). Not on the surface otherwise: there the cells under a hillside the bot has seen
            // are only guessed at, and with every one of them a way down, routes at the foot of a mountain dug and
            // wandered for minutes where they had walked through. And only down to the goal's height: a player digs
            // down by steps to get lower, never on the way to somewhere higher up. Below the goal, a route through
            // the unseen rock may dig down as freely as along, and a search that runs out of time hands the bot the
            // part of a route nearest the goal so far, which ran down and on through the rock: coming back up out
            // of a cave, from a side passage the way out wasn't in, bots dug down by steps away from the way they
            // had come in, and spent their trips in the rock under it.
            // And by a hole water has come in by, whatever the goal's height: the ground round the hole is not dug
            // at its height or just under (nearBreach), so the way on is under that, and the way under is down
            // from where the bot is, not back down the whole stair it came up by.
            if (!leap && move.y === node.y - 1 && move.toBreak?.some(b => b.x === move.x && b.y === move.y && b.z === move.z)
                && ((notBelowGoal(move) && (deepRock() || deepGoal())) || ducksUnderBreach(move))) return true;
            // Off a bank into water a block down that the bot has seen: water breaks the fall whatever its depth, and the
            // way out is the way in. (Falling water is another matter, and was dealt with above.) The bank hides the bed of a narrow strip, and a piece of sugar cane that had
            // sunk there was left lying, with no way to it. Further down it is a well, and its bed is looked at first.
            const into = movements.getBlock(move, 0, 0, 0);
            if (!leap && move.y === node.y - 1 && !move.toBreak?.length && seenWater(into)) return true;
            const ground = movements.getBlock(move, 0, -1, 0);
            if (lookedAt(ground) || (near && !leap && move.y >= node.y && movements.getBlock(move, 0, 0, 0).liquid)) return true;
            // A level step (or one up) next to the bot, onto ground it can't see from where it stands, is taken as a
            // step further on is: round the bend of a corridor, the floor is behind the corner of the wall until the
            // bot is at the bend. The route walks up to where the ground comes into sight, and from there the step is
            // weighed again, by the look at the way ahead and before it is taken (checkStepUnderWay), and needs the
            // ground looked at. Ground the bot could see from here and hasn't looked at is refused, and noted for a
            // look should no other way be left. A step down is a drop, and its landing is always looked at first.
            if (near && !leap && move.y >= node.y) {
                if (outOfSight(eyeOf(here), move.x, move.y - 1, move.z)) return true;
                noteRefused(here, move.x, move.y - 1, move.z);
            }
            return false;
        });
    }

    // ---- What a step costs a player in their head: drops they can't climb back, and the dark ----

    // Blocks that give light, and how much: from the game data's `emitLight`. Only strong ones keep mobs off.
    const lampLight = new Map();
    for (const block of Object.values(bot.registry.blocks ?? {})) if ((block.emitLight ?? 0) >= 8) lampLight.set(block.id, block.emitLight);
    let lamps = [], lampsAt = -Infinity;
    // The lamps the bot has seen near it, burning. `sent`: whether the light the server sent has this one in it.
    function lampsNear() {
        const t = clock();
        if (t - lampsAt < 2000) return lamps;
        lampsAt = t;
        try {
            lamps = (getPerception()?.findBlocks({ matching: [...lampLight.keys()], maxDistance: 48, count: 256 }) ?? [])
                .map(pos => ({ pos, block: believed(pos.x, pos.y, pos.z) }))
                .filter(({ block }) => !edition?.isOut?.(block))
                .map(({ pos, block }) => {
                    const light = lampLight.get(block.type) ?? 15;
                    return { pos, light, sent: edition?.lightAt(bot, pos)?.block >= light };
                });
        } catch { lamps = []; }
        return lamps;
    }

    // How much night has taken off the sky's light: none by day, 11 at midnight, in between at dusk and dawn.
    function nightDimming() {
        const t = ((bot.time?.timeOfDay ?? 6000) % 24000 + 24000) % 24000;
        if (t < 12000) return 0;
        if (t < 13800) return Math.round(11 * (t - 12000) / 1800);
        if (t < 22200) return 11;
        return Math.round(11 * (24000 - t) / 1800);
    }

    /**
     * Could a hostile mob spawn on this cell, as far as the bot can tell? At night a cell it
     * hasn't seen near it is judged from what it knows (the time of day, a roof or lamps it saw), as a seen cell
     * with no light from the server is: priced as nothing, the unseen air over a bot's head at night was the cheap
     * way, and a bot fleeing a zombie built a pillar into it instead of walking away. Null for an unseen cell
     * farther off than UNSEEN_DARK_NEAR: its light is a guess until it comes into view, and judging it dark all the
     * way out made a search across land at night go through a thousand times the cells. By day an unseen cell is
     * left unpriced: judged dark for a roof the bot had seen over it (the top of a mass of stone,
     * or the blocks of its own bridge), the ground beside a bot dug out of gravel cost more than the stone it stood
     * on, and it built a bridge out from the stone, five blocks over the goal, instead of going down to it.
     */
    function isDark(x, y, z) {
        const feet = believed(x, y, z), ground = believed(x, y - 1, z);
        const unseen = feet.unseen || ground.unseen;
        if (unseen) {
            if (nightDimming() === 0) return null;
            const p = bot.entity?.position;
            if (!p || Math.hypot(x + 0.5 - p.x, z + 0.5 - p.z) > UNSEEN_DARK_NEAR || Math.abs(y - p.y) > UNSEEN_DARK_NEAR) return null;
        }
        let light = unseen ? null : edition?.lightAt(bot, new Vec3(x, y, z)) ?? null;
        // The sky's light is as the server sent it with the chunk (the edition's lightAt), so ground dug open to the
        // sky since reads none. A player sees the open sky over a cell, so the sky lights a cell unless the bot has
        // seen a roof over it, or is deep in the rock; what the server sends still says how a cell under a roof
        // is lit.
        if (light && light.sky < 15 && !roofOver(x, y + 1, z) && deepRock() === null) light = { block: light.block, sky: 15 };
        // With no light to read, the sky's is judged from what was seen: a roof the bot saw over the cell keeps
        // the sky out, as the rock round it does underground. The roof is looked for in what the bot saw, not in
        // all it believes: a belief for each of the cells over every step a search weighs costs too much to
        // work out.
        if (!light) light = { block: null, sky: roofOver(x, y + 1, z) || deepRock() !== null ? 0 : 15 };
        // And with no lamp light to read (Bedrock's server sends none), a lamp the bot has seen near enough
        // lights the cell: a lamp's light falls by one a block. A lamp set down since Java's server sent the
        // light is reckoned the same way.
        if (!light.block) {
            let lit = 0;
            for (const lamp of lampsNear()) {
                if (light.block === 0 && lamp.sent) continue;
                lit = Math.max(lit, lamp.light - (Math.abs(lamp.pos.x - x) + Math.abs(lamp.pos.y - y) + Math.abs(lamp.pos.z - z)));
            }
            light = { block: Math.max(0, lit), sky: light.sky };
        }
        return light.block === 0 && light.sky - nightDimming() < SPAWN_SKY_LIGHT;
    }

    const isPowder = block => !block.unseen && (edition?.javaNameOf?.(bot.registry, block.name) ?? block.name) === 'powder_snow';

    /**
     * Powder snow the bot has seen where a step puts its body: where its feet and head go, and over its head
     * when it jumps up. Each block is dug on the way (when the walk may dig) and priced, so a route goes round
     * powder snow when it can, and a bot that has sunk into it digs its own way out. A player sunk in powder
     * snow can't jump out of it (on Bedrock the server holds them in it), so the first step from where the bot
     * stands also digs the snow it stands in: only there, since the snow on later steps is dug by the steps
     * into them, and digging a cell already open would fail. A walk that may not dig wades through powder snow
     * on level ground, priced, and never steps up out of it (climbsOutOfPowder): a body in it can't jump.
     */
    function digPowder(movements, node, move) {
        const cells = [[move.x, move.y + 1, move.z], [move.x, move.y, move.z]];
        if (move.y > node.y) cells.unshift([node.x, node.y + 2, node.z]);
        const p = bot.entity?.position;
        if (p && node.x === Math.floor(p.x) && node.y === Math.floor(p.y) && node.z === Math.floor(p.z)) {
            cells.unshift([node.x, node.y + 1, node.z], [node.x, node.y, node.z]);
        }
        for (const [x, y, z] of cells) {
            if (!isPowder(believed(x, y, z))) continue;
            move.cost += POWDER_PRICE;
            if (movements.canDig && !move.toBreak.some(b => b.x === x && b.y === y && b.z === z)) move.toBreak.push(new Vec3(x, y, z));
        }
    }

    // A step up, by a walk that may not dig, from where the body stands in powder snow or jumps into it.
    function climbsOutOfPowder(movements, node, move) {
        if (movements.canDig || move.y <= node.y) return false;
        return [0, 1, 2].some(dy => isPowder(believed(node.x, node.y + dy, node.z)));
    }

    /**
     * How far brittle ice the bot has seen has cracked: 0 for whole ice to 3 for ice cracked through, and null
     * for any other block. The cracks show on the ice, so a block in view tells its own. Ice the bot only
     * remembers, or takes for more of a sheet it sees, is taken for whole: memory keeps a block's name, not
     * its cracks. Brittle ice has the same name and the same `age` on both editions.
     */
    function cracks(block) {
        if (!block || block.unseen || javaName(block) !== 'brittle_ice') return null;
        if (block.inferred || block.rememberedAt !== undefined) return 0;
        let age = 0;
        try { age = Number(block.getProperties?.().age ?? 0); } catch { /* a block without states: whole, for all the bot can tell */ }
        return Number.isFinite(age) ? age : 0;
    }

    /**
     * Brittle ice a step touches, priced by how far it has cracked, and the work a step does standing on
     * it (BRITTLE_PRICE). Returns false for a step onto ice cracked through, which is a fall and not a step.
     * A slantwise step goes over the corner where its cell meets the two beside it, and a body never keeps to that
     * line to the inch: it stands on one of the two for a tick, which cracks brittle ice there as a step onto it
     * does. So they count as where it lands, and a crevasse is walked round with its corner left alone.
     */
    function onBrittleIce(node, move) {
        const touched = [cracks(believed(move.x, move.y - 1, move.z))];
        if (move.x !== node.x && move.z !== node.z)
            touched.push(cracks(believed(move.x, node.y - 1, node.z)), cracks(believed(node.x, node.y - 1, move.z)));
        const worst = Math.max(...touched.map(age => age ?? -1));
        if (worst >= CRACKED_THROUGH) return false;
        if (worst >= 0) move.cost += BRITTLE_PRICE * (1 + worst);
        const work = (move.toBreak?.length ?? 0) + (move.toPlace?.length ?? 0);
        if (work && cracks(believed(node.x, node.y - 1, node.z)) !== null) move.cost += BRITTLE_PRICE * work;
        return true;
    }

    // How high a body stands above the floor of a cell it walks into: the top of a low block lying in it, such
    // as layers of snow or a carpet. The pathfinder takes such a cell for empty. Only what lies on the floor
    // across the middle of the cell is stood on: a ladder's plate, which Bedrock's data gives as a shape in a
    // cell a body passes through, stands at the cell's side and is climbed. Only a block in view is measured:
    // memory keeps a block's name and not how deep it lies. What was measured is kept here for when the bot looks
    // away: a step refused for its snow would otherwise be back in the next plan the moment the bot turned from it, and
    // be refused again as it turned round, for as long as the walk lasted.
    const LOW_TOPS = 4096;
    const lowTops = new Map(); // "x,y,z" -> { name, top }: how high the low blocks seen stood
    function lowTop(block) {
        if (block.unseen || block.boundingBox !== 'empty') return 0;
        const key = block.position ? cellKey(block.position) : null;
        if (block.rememberedAt !== undefined) {
            const seen = lowTops.get(key);
            return seen?.name === block.name ? seen.top : 0;
        }
        let top = 0;
        for (const [x0, y0, z0, x1, y1, z1] of block.shapes ?? []) {
            if (y0 === 0 && x0 <= 0.5 && x1 >= 0.5 && z0 <= 0.5 && z1 >= 0.5) top = Math.max(top, y1);
        }
        if (key && top) {
            if (lowTops.size >= LOW_TOPS && !lowTops.has(key)) lowTops.delete(lowTops.keys().next().value);
            lowTops.set(key, { name: block.name, top });
        }
        return top;
    }

    /**
     * Snow lying deep where a step ends. A body walks up onto a rise of STEP_UP and jumps a rise of JUMP_UP, and
     * the walk takes a cell with layers of snow in it for level ground: onto snow that stands higher than that
     * above where the bot stands, it would push against the snow and get nowhere. So the snow is dug off such a
     * step, as a player clears deep snow from their way, and priced. Returns false for a step the walk can't
     * take at all: one it may not dig, or one across a corner with snow that deep in the cells on both sides of
     * it. A body crossing a corner squeezes by one of those cells when the other is open, and not between two.
     */
    const STEP_UP = 0.6, JUMP_UP = 1.2;
    function digDeepSnow(movements, node, move) {
        const up = move.y - node.y;
        if (up < 0 || up > 1 || Math.abs(move.x - node.x) > 1 || Math.abs(move.z - node.z) > 1) return true;
        if (move.x === node.x && move.z === node.z) return true;
        const sameCell = (b, cell) => b.x === cell.x && b.y === cell.y && b.z === cell.z;
        // Where the bot stands before the step: on the snow of its own cell, unless the step into it dug that.
        const from = node.toBreak?.some(b => sameCell(b, node)) ? 0 : lowTop(believed(node.x, node.y, node.z));
        if (!up && move.x !== node.x && move.z !== node.z) {
            const deep = (x, z) => !move.toBreak.some(b => b.x === x && b.y === node.y && b.z === z)
                && lowTop(believed(x, node.y, z)) - from > STEP_UP;
            if (deep(move.x, node.z) && deep(node.x, move.z)) return false;
        }
        if (move.toBreak.some(b => sameCell(b, move))) return true;
        const snow = believed(move.x, move.y, move.z);
        const top = lowTop(snow);
        if (!top) return true;
        if (up + top - from <= (up ? JUMP_UP : STEP_UP)) return true;
        if (!movements.canDig || snow.diggable === false) return false;
        move.toBreak.push(new Vec3(move.x, move.y, move.z));
        move.cost += DEEP_SNOW_PRICE;
        return true;
    }

    /**
     * Snow under a low ceiling. A body on three layers of snow or more stands a quarter of a block up, with its head
     * in the third block over the ground, and the pathfinder asks for two free: a walk went in under the branches
     * of a snowy wood with two blocks of room, pushed against the leaves and stood there. So where the snow a step
     * leaves or lands on leaves too little room under what hangs over it, that snow is dug, as a player would.
     * Returns false for a step whose snow may not be dug.
     */
    const BODY = 1.8;
    function digSnowUnderCeiling(movements, node, move) {
        if (Math.abs(move.x - node.x) > 1 || Math.abs(move.z - node.z) > 1 || (move.x === node.x && move.z === node.z)) return true;
        const digs = (list, x, y, z) => list?.some(b => b.x === x && b.y === y && b.z === z) ?? false;
        /** How far over the floor of a cell what hangs over a body there begins; no end to it where nothing is known to. */
        const room = (x, y, z) => {
            if (digs(move.toBreak, x, y + 2, z)) return Infinity;
            const over = believed(x, y + 2, z);
            if (!lookedAt(over) || over.boundingBox !== 'block' || !over.shapes?.length) return Infinity;
            return 2 + Math.min(...over.shapes.map(shape => shape[1]));
        };
        const dig = (x, y, z) => {
            if (!movements.canDig || believed(x, y, z).diggable === false) return false;
            move.toBreak.push(new Vec3(x, y, z));
            move.cost += DEEP_SNOW_PRICE;
            return true;
        };
        const fits = (height, ceiling) => height + BODY <= ceiling + 0.001;
        const up = move.y - node.y;
        // The snow the bot steps onto: under what hangs over it, and, as the body is over both cells on its way
        // up, over the cell it comes from.
        const top = digs(move.toBreak, move.x, move.y, move.z) ? 0 : lowTop(believed(move.x, move.y, move.z));
        if (top && !(fits(top, room(move.x, move.y, move.z)) && fits(top + up, room(node.x, node.y, node.z))) && !dig(move.x, move.y, move.z)) return false;
        // The snow it steps off: its body goes in over the next cell at that height.
        const from = digs(node.toBreak, node.x, node.y, node.z) || digs(move.toBreak, node.x, node.y, node.z) ? 0 : lowTop(believed(node.x, node.y, node.z));
        if (from && up <= 0 && !fits(from, room(move.x, node.y, move.z)) && !dig(node.x, node.y, node.z)) return false;
        return true;
    }

    // The cells under hanging icicles that a lamp the bot has seen will bring down: where one lands. Worked out
    // every two seconds at most, and from nothing at all until the bot has seen an icicle: the lamps and the
    // icicles are both from what it saw, and the light is reckoned from each lamp (lampsNear), as isDark's is.
    const icicleType = bot.registry.blocksByName?.icicle?.id ?? null;
    let icicleFalls = new Set(), icicleFallsAt = -Infinity;
    function underLitIcicles() {
        const t = clock();
        if (t - icicleFallsAt < 2000) return icicleFalls;
        icicleFallsAt = t;
        icicleFalls = new Set();
        if (icicleType === null || !edition?.hangs) return icicleFalls;
        let icicles = [];
        try { icicles = getPerception()?.findBlocks({ matching: [icicleType], maxDistance: 48, count: 256 }) ?? []; } catch { /* none known */ }
        if (!icicles.length) return icicleFalls;
        const cells = new Map();
        const at = (x, y, z) => {
            const k = `${x},${y},${z}`;
            if (!cells.has(k)) cells.set(k, getPerception()?.believedAt(x, y, z, sightRange) ?? null);
            return cells.get(k);
        };
        const world = {
            // one the bot only remembers is known by name, not which way it points: taken to hang, as nearly all do
            hangsAt: (x, y, z) => { const block = at(x, y, z); return block?.type === icicleType && (block.rememberedAt !== undefined || edition.hangs(block)); },
            holdsAt: (x, y, z) => { const block = at(x, y, z); return block && block.rememberedAt === undefined ? edition.holdsToRoof(block) : null; },
            opacityAt: (x, y, z) => { const block = at(x, y, z); return block ? bot.registry.blocks[block.type]?.filterLight ?? 0 : 0; },
            openAt: (x, y, z) => { const block = at(x, y, z); return !block || block.boundingBox === 'empty'; },
        };
        for (const lamp of lampsNear()) {
            for (const piece of broughtDown(lamp.pos, lamp.light, icicles, world)) {
                for (const cell of cellsUnder(piece, world)) icicleFalls.add(`${cell.x},${cell.y},${cell.z}`);
            }
        }
        return icicleFalls;
    }

    /**
     * A step that puts the bot's body under a lit hanging icicle, priced like any step that would hurt.
     */
    function priceIcicles(node, move) {
        const falls = underLitIcicles();
        if (!falls.size) return;
        if (falls.has(`${move.x},${move.y},${move.z}`) || falls.has(`${move.x},${move.y + 1},${move.z}`)) move.cost += HURT_PRICE;
    }

    /**
     * Blocks the bot has seen that would hurt it on a step: in the cells its body goes through (a berry bush, a
     * wither rose), broken out of the way where the walk may dig and priced either way, and the ground it
     * lands on (magma, a lit campfire), priced.
     */
    function priceHurt(movements, node, move) {
        if (!edition?.hurtsAt) return;
        for (const [x, y, z] of [[move.x, move.y, move.z], [move.x, move.y + 1, move.z]]) {
            const block = believed(x, y, z);
            if (block.unseen || edition.hurtsAt(block) !== 'touch') continue;
            if (movements.canDig && block.diggable !== false) {
                move.cost += CLEAR_PRICE;
                if (!move.toBreak.some(b => b.x === x && b.y === y && b.z === z)) move.toBreak.push(new Vec3(x, y, z));
            } else {
                move.cost += HURT_PRICE;
            }
        }
        const ground = believed(move.x, move.y - 1, move.z);
        if (!ground.unseen && edition.hurtsAt(ground) === 'stand') move.cost += HURT_PRICE;
        // A slantwise step cuts the corner between two cells, and the bot's body, which is wider than half a
        // block, brushes both: a bush in either pricks it, as a player cutting a corner past one is pricked. And
        // it passes over the corner of the ground under each, so magma there burns it: going round a magma floor,
        // a bot cut its corner and was burnt.
        if (move.x !== node.x && move.z !== node.z && Math.abs(move.x - node.x) === 1 && Math.abs(move.z - node.z) === 1) {
            for (const [x, z] of [[move.x, node.z], [node.x, move.z]]) {
                const under = believed(x, Math.min(node.y, move.y) - 1, z);
                const hurts = [move.y, move.y + 1].some(y => {
                    const block = believed(x, y, z);
                    return !block.unseen && edition.hurtsAt(block) === 'touch';
                }) || (!under.unseen && edition.hurtsAt(under) === 'stand');
                if (hurts) move.cost += HURT_PRICE;
            }
        }
    }

    /**
     * Adds the prices to the steps from a cell: a drop of two blocks or more (straight down is digging, and
     * left alone), a step onto dark ground, a step through powder snow, onto brittle ice or into something that
     * hurts, a step beside lava, and a running jump across a gap.
     */
    // Is a cell under water and under a roof: water at the feet and the head, and over the head water that ends,
    // within a breath's swim, in something solid? A bot that swam in under the ice of a frozen lake rose against
    // it, found no way on from there, and drowned. The whole depth under the ice is under its roof: a pond floor
    // two blocks under the ice is no nearer air than the water just beneath it. Priced only in the top layer,
    // routes went along the floor, and a bot under a frozen pond swam about the bottom toward walls it hadn't
    // seen, planning again as each came into view, until it ran out of air. Water deeper than a breath's swim
    // has its top out of reach anyway, roofed or not.
    function roofedWater(movements, cell) {
        if (!movements.getBlock(cell, 0, 0, 0).liquid || !movements.getBlock(cell, 0, 1, 0).liquid) return false;
        for (let up = 2; up <= BREATH_SWIM; up++) {
            const above = movements.getBlock(cell, 0, up, 0);
            if (!above.liquid) return above.physical === true;
        }
        return false;
    }

    const isLava = block => !block.unseen && (edition?.javaNameOf?.(bot.registry, block.name) ?? block.name) === 'lava';

    // Whether a block on the way may be dug. The pathfinder won't dig a block beside any liquid (its
    // dontCreateFlow), so that nothing runs onto the bot. For lava that is right, but water running does a player
    // no harm: they swim, and dig on. A bot building up out of a cave dug into a pocket of water in the rock, every
    // block round it beside the water, and stood there with no step it could take for the rest of the trip. So
    // while a route is planned, only lava beside a block keeps it from being dug; every other rule is the
    // library's. (Other callers, such as collecting blocks, keep the library's rule whole.)
    //
    // The library also won't dig a block with sand or gravel over it, so that nothing falls into the hole. A bot
    // in a gravel deposit, gravel over every block round it, had no step at all: buried, it suffocated there, and
    // once it had dug the gravel over its head away it stood in the shaft with no way on. A player digs, and digs
    // again what falls in, until it stops falling. So while a route is planned that rule is lifted too, and a
    // block with a falling block over it costs more to dig instead (FALLING_PRICE, in priceSteps): a route goes
    // round where it can. The library's other half of that rule stays: a block with a mob standing on it.
    function safeToBreak(mayDig, movements, block) {
        if (isPlug(block.position)) return false;
        if (nearBreach(block.position) && !LAKE_ICE.test(javaName(block)) && !underOpenGround(movements, block)) return false;
        if (movements.getNumEntitiesAt(block.position, 0, 1, 0) > 0) return false;
        const lifted = ['dontCreateFlow', 'dontMineUnderFallingBlock'].filter(rule => movements[rule]);
        for (const rule of lifted) movements[rule] = false;
        let safe;
        try { safe = mayDig(movements, block); } finally { for (const rule of lifted) movements[rule] = true; }
        if (!safe) return false;
        for (const [dx, dy, dz] of [[0, 1, 0], [-1, 0, 0], [1, 0, 0], [0, 0, -1], [0, 0, 1]]) {
            if (isLava(movements.getBlock(block.position, dx, dy, dz))) return false;
        }
        return !waterWithNoAirOver(movements, block);
    }
    // Is a block under a place the bot knows to be open: in the few blocks straight over it, air it has seen, with
    // no water between? Then no lake lies on it, whatever water came in near by, and digging it leads down, away
    // from that water. In the ground kept round a hole this is the bot's way under: down by steps along the floor
    // of its own tunnel (ducksUnderBreach), as deep as that ground goes. A lake's ice between is the lake's lid,
    // not ground: the air over it is over the water. A bot that dug up into the edge of a frozen pond plugged the
    // hole, then dug its plug out again for the air over the ice, and the pond ran in, 136 times in one trip.
    function underOpenGround(movements, block) {
        for (let up = 1; up <= BREACH_BELOW + 2; up++) {
            const over = movements.getBlock(block.position, 0, up, 0);
            if (over.liquid || LAKE_ICE.test(javaName(over))) return false;
            if (!over.physical) return !over.unseen && !over.inferred;
        }
        return false;
    }
    // Is there water over a block, in view now, with no air over the water: something solid, such as a frozen
    // lake's ice, or more water than a player swims up through on one breath? Digging the block lets that water
    // down onto the bot, and the only way out is up through it, dug while swimming, many times slower than on dry
    // ground. Only water the bot sees right now marks the block: a pocket of water in a cave's wall, in plain
    // sight. Water it only remembers, or takes to be under ice it walked over, tells it a lake is up there
    // somewhere, not which block is the last between it and the water. A player under a lake they crossed
    // knows the lake is overhead, and digs up warily; they can't count the blocks to its bed. That is
    // waterOverhead below, a price, not a line drawn at the exact block.
    const BREATH_SWIM = 8;
    const inView = block => !block.unseen && !block.inferred && block.rememberedAt === undefined;
    function waterWithNoAirOver(movements, block) {
        const over = movements.getBlock(block.position, 0, 1, 0);
        if (!over.liquid || !inView(over)) return false;
        for (let up = 2; up <= BREATH_SWIM; up++) {
            const above = movements.getBlock(block.position, 0, up, 0);
            if (above.liquid) continue;
            return above.physical && !above.unseen;
        }
        return true;
    }
    // Does a step dig through something built? Not straight down: that is how the bot takes down a pillar it stands
    // on, and there is no way round one. A log and leaves count as a tree's, by their names alone: judging whether a
    // log is part of a tree (as the good-neighbor rules do) reads the whole tree, and a wood is no wall. Nor does
    // ground the bot only guesses at.
    const builtNames = new Map(); // asked of every dig of a search: kept by name, as isEarth's are
    function digsBuilt(movements, node, move) {
        if (move.y < node.y && move.x === node.x && move.z === node.z) return false;
        return move.toBreak.some(cell => {
            const block = movements.getBlock(cell, 0, 0, 0);
            if (block.boundingBox !== 'block' || block.unseen || block.inferred) return false;
            let built = builtNames.get(block.name);
            if (built === undefined) {
                const name = javaName(block);
                built = !isNaturalTerrain(name) && !isTrunk(name) && !isCanopy(name);
                builtNames.set(block.name, built);
            }
            return built;
        });
    }
    // What digging a step's blocks costs on top when the bot digs them from water. The pathfinder prices a dig by
    // how long it takes on dry ground. With the eye under water a dig takes five times as long, and floating, with
    // nothing to stand on, five times that again: ice a pickaxe breaks in a fifth of a second on land took a bot
    // floating under it nearly five. Priced as dry, a channel dug along under the ice of a frozen lake looked as
    // cheap as breaking one block and coming up, and the bot ran out of air digging it. A player breaks the one
    // block over their head and comes up for air. The bot digs from the cell the step starts in: under water when
    // its feet are in water and its head isn't in air, and floating when no solid block is under its feet. Afloat with
    // its head out, as it keeps it while it digs, it is five times as slow for want of a floor alone.
    //
    // A tunnel dug out of that water fills with it as it is dug: the pond runs in after the bot, level and down,
    // as far as water runs, and into a cell a block up too while the pond's own water stands beside that cell
    // (floodsInto). So the digs of the next steps are under water too, though their cells are rock while the route
    // is planned: `flood` on a step is how much further the water it left still runs (floodAt). A flooded cell of
    // the tunnel is water with rock over it, and costs what a step swimming under a roof does.
    function wetDigPrice(movements, node, move, flood) {
        if (!move.toBreak.length) return 0;
        const slower = slowerInWater(movements, node, flood);
        if (slower === 1) return 0;
        // The pathfinder's price for a dig is 1 + 3 per second it takes (times digCost): the rest of the time.
        return move.toBreak.reduce((price, position) => price + 3 * dryDigSeconds(movements, position) * (slower - 1) * (movements.digCost ?? 1), 0);
    }
    function slowerInWater(movements, node, flood) {
        const afloat = isWater(movements.getBlock(node, 0, 0, 0)) && movements.getBlock(node, 0, -1, 0).boundingBox !== 'block';
        return (flood ? 5 : 1) * (afloat ? 5 : 1);
    }
    function dryDigSeconds(movements, position) {
        const block = movements.getBlock(position, 0, 0, 0);
        if (typeof block.digTime !== 'function') return 0;
        const tool = bot.pathfinder?.bestHarvestTool?.(block);
        return block.digTime(tool ? tool.type : null, false, false, false, [], bot.entity?.effects ?? {}) / 1000;
    }
    // Would the bot drown over one of the blocks a step digs: its head under water, and the block longer to dig than a
    // breath lasts? Then there is no way through it, at any price. A bot with no pickaxe swam up out of its tunnel into a
    // pocket of water closed in by rock, to dig on from there by hand, three minutes a block. The ice over a pond is another
    // matter: it is the one way out of the water there is.
    const BREATH_SECONDS = 15;
    function outlastsBreath(movements, node, move, flood) {
        if (!flood || !move.toBreak?.length) return false;
        const slower = slowerInWater(movements, node, flood);
        return move.toBreak.some(position => dryDigSeconds(movements, position) * slower > BREATH_SECONDS
            && !LAKE_ICE.test(javaName(movements.getBlock(position, 0, 0, 0))));
    }
    // How far water runs on from a step's cell: FLOW_REACH from a cell of water with water (or a roof) at the
    // bot's head too, and one block less with each step level or down from there through anything else, which
    // priceSteps keeps on the step. Nothing from water the bot stands in with its head in the air.
    const FLOW_REACH = 7;
    function floodAt(movements, node) {
        if (!isWater(movements.getBlock(node, 0, 0, 0))) return node.flood ?? 0;
        const head = movements.getBlock(node, 0, 1, 0);
        return head.boundingBox === 'empty' && !isWater(head) ? 0 : FLOW_REACH + 1;
    }
    // Does the water a step leaves run into the cell it goes to? Level and down it does. Water doesn't run up, but
    // a step up out of a cell of water with water at the head too opens a cell beside that upper water, which runs
    // in level.
    function floodsInto(movements, node, move) {
        if (move.y <= node.y) return true;
        return move.y === node.y + 1 && isWater(movements.getBlock(node, 0, 0, 0)) && isWater(movements.getBlock(node, 0, 1, 0));
    }
    // Is there water the bot knows of near a block a step digs, with the bot out of the water: up to
    // WATER_BESIDE_BAND blocks to either side of it in a straight line, a block higher, level or a block lower?
    // Then the dig may let the water out, into the hole and onto the bot, and the step costs more
    // (WATER_BESIDE_PRICE). Fair legs lets a route dig beside water (safeToBreak, above), since a bot in a pocket
    // of water in a cave's rock has no other way on, but a price says what a player knows: a bot that had climbed
    // out of a frozen pond dug back down the pond's wall, let the pond out and had to plug it, where building out
    // over the drop kept it dry. A band, not the block: water the bot remembers, or takes to be under ice, tells it
    // a pond is right there, not which block is the last before it (waterOverhead's band is the same for water
    // overhead), and a flat price over the band is the same for water in view. A bot already in the water lets in
    // no more than it swims in.
    const WATER_BESIDE_BAND = 2;
    function waterBeside(movements, node, move) {
        if (isWater(movements.getBlock(node, 0, 0, 0))) return 0;
        for (const block of move.toBreak) if (waterNear(movements, block)) return WATER_BESIDE_PRICE;
        return 0;
    }
    // Kept for each block while the believed list stands: underground every step digs, and a block is on the
    // list of many steps, each of which would ask the 25 cells round it again.
    function waterNear(movements, block) {
        const number = cellNumber(block.x, block.y, block.z);
        const kept = number < 0 ? undefined : view.wet.get(number);
        if (kept !== undefined) return kept;
        let near = isWater(movements.getBlock(block, 0, 1, 0));
        for (const [dx, dz] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
            for (let out = 1; out <= WATER_BESIDE_BAND && !near; out++) {
                for (let dy = -1; dy <= 1 && !near; dy++) near = isWater(movements.getBlock(block, dx * out, dy, dz * out));
            }
        }
        if (number >= 0) view.wet.set(number, near);
        return near;
    }
    // Is there water the bot knows of, not in view, a few blocks over a block a step digs? Then the lake (or sea)
    // is overhead, near, and the step costs more (WATER_OVERHEAD_PRICE): a route goes round under dry ground
    // where it can, as a player keeps clear of the lake they know is up there. Where there is no other way, the
    // bot digs on, and if the water breaks in, it plugs the hole (see the breach, below).
    // Water the bot saw break in by a cell it dug (the breach, below) says more of the ground round that cell: the
    // lake is right there, at that height. The ground at that height and just under it is not dug at all
    // (nearBreach), so what is dug lower down has ground left over it, and costs nothing more.
    // Returns what the dig costs on top: 0 where no water is known overhead.
    function waterOverhead(movements, block) {
        for (let up = 1; up <= WATER_OVERHEAD_BAND; up++) {
            const above = movements.getBlock(block, 0, up, 0);
            if (above.liquid && !isLava(above)) return WATER_OVERHEAD_PRICE;
        }
        return 0;
    }
    // Lava the bot has seen in the eight cells round a cell, at the feet or the ground's height. Kept per cell
    // while the believed list stands, as the darkness is: a search weighs the same cells from several sides.
    // Asked of what perception has seen there, not of the believed cell: only a cell seen can be lava (what the
    // bot takes an unseen cell for is ground, water or open space), and working out what it takes the sixteen
    // cells round every step for, cells the search would not look at otherwise, was most of a search's time.
    const seenLava = (x, y, z) => { const block = seen(x, y, z); return block !== null && isLava(block); };
    function lavaNear(x, y, z) {
        const number = cellNumber(x, y, z);
        const kept = number < 0 ? undefined : view.lava.get(number);
        if (kept !== undefined) return kept;
        let near = false;
        for (let dx = -1; dx <= 1 && !near; dx++) {
            for (let dz = -1; dz <= 1 && !near; dz++) {
                if (dx === 0 && dz === 0) continue;
                near = seenLava(x + dx, y, z + dz) || seenLava(x + dx, y - 1, z + dz);
            }
        }
        if (number >= 0) view.lava.set(number, near);
        return near;
    }

    // Does the bot hold what gets a player back out of a hole this deep: a tool that digs rock, or blocks to
    // build with, as many as the hole is deep and HANDY_BLOCKS at the least? A block or two picked up on the way
    // is not a way out. What it holds is kept while the believed list stands, as a search asks at every drop it
    // weighs.
    const rock = bot.registry.blocksByName?.stone;
    function handy(movements, deep = 0) {
        if (view.kit === undefined) {
            let tool = false, blocks = 0;
            try {
                const tools = rock?.harvestTools;
                tool = !tools || (bot.inventory?.items?.() ?? []).some(item => tools[item.type]);
                blocks = movements.countScaffoldingItems?.() ?? 0;
            } catch { tool = false; blocks = 0; }
            view.kit = { tool, blocks };
        }
        return view.kit.tool || view.kit.blocks >= Math.max(HANDY_BLOCKS, deep);
    }
    // Is a cell at the bottom of a pit: on three of its four sides or more, a block the bot has seen at head
    // height within PIT_REACH of it? Only walls it has seen count. A side it knows nothing of is left open, so
    // that what a landing is taken for doesn't change with every turn of the head.
    function inPit(x, y, z) {
        const number = cellNumber(x, y, z);
        const kept = number < 0 ? undefined : view.pits.get(number);
        if (kept !== undefined) return kept;
        let shut = 0;
        for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            for (let d = 1; d <= PIT_REACH; d++) {
                if (seenAt(x + dx * d, y + 1, z + dz * d)?.boundingBox === 'block') { shut++; break; }
            }
        }
        if (number >= 0) view.pits.set(number, shut >= 3);
        return shut >= 3;
    }
    // A drop the bot can't jump back up that ends in a hole: under a roof it has seen, at the bottom of a pit, or
    // anywhere while it is underground.
    function intoHole(node, move) {
        return node.y - move.y >= 2 && (roofOver(move.x, move.y + 1, move.z) || deepRock() !== null || inPit(move.x, move.y, move.z));
    }

    function priceSteps(movements, node, neighbors) {
        freshen(); // the dark and the lava kept are numbered as the believed list is
        neighbors = neighbors.filter(move => digDeepSnow(movements, node, move) && digSnowUnderCeiling(movements, node, move) && !climbsOutOfPowder(movements, node, move) && onBrittleIce(node, move));
        const flood = floodAt(movements, node);
        if (flood) neighbors = neighbors.filter(move => !outlastsBreath(movements, node, move, flood));
        for (const move of neighbors) {
            if (flood > 1 && !isWater(movements.getBlock(move, 0, 0, 0)) && floodsInto(movements, node, move)) move.flood = flood - 1;
            digPowder(movements, node, move);
            priceHurt(movements, node, move);
            priceIcicles(node, move);
            if (Math.abs(move.x - node.x) > 1 || Math.abs(move.z - node.z) > 1) move.cost += LEAP_PRICE;
            if (move.toPlace?.length) move.cost += PLACE_PRICE * move.toPlace.length;
            if (node.y - move.y >= 2) {
                if (move.x !== node.x || move.z !== node.z) move.cost += DROP_PRICE;
                // A hole is a hole whichever way the bot goes down into it: off an edge, or straight down
                // through the floor it stands on.
                if (!handy(movements, node.y - move.y) && intoHole(node, move)) move.cost += HOLE_PRICE;
            }
            if (move.y > node.y && believed(move.x, move.y - 1, move.z)?.unseen) move.cost += UNSEEN_CLIMB_PRICE;
            if (move.y > node.y && move.x === node.x && move.z === node.z && movements.getBlock(node, 0, 0, 0)?.name === 'vine') {
                move.cost += VINE_CLIMB_PRICE;
            }
            if (move.y > node.y && edition?.fallingWater?.(movements.getBlock(move, 0, 0, 0)) === true) move.cost += FALLS_CLIMB_PRICE;
            if (move.flood || roofedWater(movements, move)) move.cost += ROOFED_WATER_PRICE;
            const ground = movements.getBlock(move, 0, -1, 0);
            if (ground && !ground.unseen && javaName(ground) === 'farmland') move.cost += FIELD_PRICE;
            if (move.toBreak?.length) {
                // What water near a dig costs is weighed against digging somewhere else instead, so it grows with
                // the price these movements put on a dig, as the dig itself does.
                const digs = movements.digCost ?? 1;
                move.cost += digs * Math.max(...move.toBreak.map(block => waterOverhead(movements, block)));
                move.cost += wetDigPrice(movements, node, move, flood);
                move.cost += digs * waterBeside(movements, node, move);
                for (const block of move.toBreak) if (movements.getBlock(block, 0, 1, 0).canFall) move.cost += FALLING_PRICE;
                if (digsBuilt(movements, node, move)) move.cost += BUILT_PRICE;
            }
            if (lavaNear(move.x, move.y, move.z)) move.cost += LAVA_NEAR_PRICE;
            const number = cellNumber(move.x, move.y, move.z);
            let dark = number < 0 ? undefined : view.dark.get(number);
            if (dark === undefined) {
                dark = isDark(move.x, move.y, move.z);
                if (number >= 0) view.dark.set(number, dark);
            }
            if (dark) move.cost += DARK_PRICE;
            if (deadEnds.length && !movements.knownWay && inDeadEnd(move.x, move.y, move.z)) move.cost += DEAD_END_PRICE;
            if (keptWay?.has(`${move.x},${move.y},${move.z}`)) move.cost *= WAY_KEPT;
        }
        return neighbors;
    }

    // ---- Dead ends ----

    // A place the bot has gone round and round in without getting any nearer the goal. The search ends each time
    // in the cell it got nearest the goal, and when the goal is far and the way to it long, that can be a pocket
    // that leads nowhere: a hollow under a mountain's face, a few blocks nearer the goal than the slope that goes
    // over it. Bots went in and out of one for whole trips, each new search ending there again. A player who has
    // gone a minute without getting any nearer takes the pocket for a dead end and tries another way. So when
    // DEAD_END_MS go by without the bot getting NEARER blocks nearer the goal than it has been, however it moves
    // meanwhile, the spot where it got nearest (where the searches end) is a dead end for DEAD_END_FOR: a step
    // within DEAD_END_RADIUS of it costs more, and the route is planned again, and goes round. A moment with a goal
    // that has no place (the unstuck reflex walking it away from where it stands) doesn't start the minute over.
    // A goal reached does: short walks about one place, each to its goal, are work there. Nearer is nearer on the
    // flat, or nearer the goal's height when it has one, each counted on its own: a shaft dug straight down to a
    // goal below went nowhere on the flat, and a climb toward a goal far off and high up gained a block in 3D for
    // every ten climbed, and both were taken for dead ends and left for a longer way round. A hop along a way the bot
    // remembers walking (`movements.knownWay`, memory/navigator.js) pays nothing for one: it leads through, and whether
    // the way is one to follow was settled before (`shunnedAt`). The seconds a block takes by hand don't count, once it is
    // dug: three of them make a step up, so a bot that digs its stair so gets four blocks nearer in some two minutes.
    const DEAD_END_MS = 60_000, DEAD_END_RADIUS = 6, DEAD_END_FOR = 180_000, DEAD_END_PRICE = 20, NEARER = 4;
    let deadWatch = null;           // the goal watched, since when, how far off it was then, and the nearest since
    const deadEnds = [];            // { x, y, z, until }
    const slowDigs = createSlowDigs(bot, clock);
    const onDug = () => {
        const took = slowDigs.dug();
        if (deadWatch) deadWatch.at += took;
    };
    bot.on('diggingCompleted', onDug);
    // Watches the bot's going: true when it has just found a dead end.
    function watchForDeadEnd() {
        const here = bot.entity?.position, goal = bot.pathfinder?.goal;
        slowDigs.look();
        if (!here || !goal || goal.entity || typeof goal.x !== 'number' || typeof goal.z !== 'number') return false;
        const gy = typeof goal.y === 'number' ? goal.y : null;
        const flat = Math.hypot(goal.x - here.x, goal.z - here.z), rise = gy === null ? 0 : Math.abs(gy - here.y);
        const left = Math.hypot(flat, rise), t = clock();
        const sameGoal = deadWatch && (deadWatch.gy === null) === (gy === null)
            && Math.hypot(goal.x - deadWatch.gx, gy === null ? 0 : gy - deadWatch.gy, goal.z - deadWatch.gz) <= 8;
        if (!sameGoal || flat < deadWatch.flat - NEARER || rise < deadWatch.rise - NEARER) {
            deadWatch = { gx: goal.x, gy, gz: goal.z, at: t, flat, rise, best: left, x: here.x, y: here.y, z: here.z };
            return false;
        }
        if (left < deadWatch.best) Object.assign(deadWatch, { best: left, x: here.x, y: here.y, z: here.z });
        if (t - deadWatch.at - slowDigs.soFar() < DEAD_END_MS) return false;
        if (deadEnds.length >= 32) deadEnds.shift();
        deadEnds.push({ x: Math.floor(deadWatch.x), y: Math.floor(deadWatch.y), z: Math.floor(deadWatch.z), until: t + DEAD_END_FOR });
        deadWatch = null;
        return true;
    }
    function inDeadEnd(x, y, z) {
        const t = clock();
        for (let i = deadEnds.length - 1; i >= 0; i--) {
            const end = deadEnds[i];
            if (end.until < t) { deadEnds.splice(i, 1); continue; }
            if (Math.abs(x - end.x) <= DEAD_END_RADIUS && Math.abs(y - end.y) <= DEAD_END_RADIUS && Math.abs(z - end.z) <= DEAD_END_RADIUS) return true;
        }
        return false;
    }

    // A route costs more through a cell a mob stands in. The library notes where every mob the server
    // has told the client about stands, behind walls or not. Here it is shown only the ones the bot knows of.
    function updateCollisionIndex(note, movements) {
        note(Object.create(movements, { bot: { value: { entities: getEntities(), entity: bot.entity } } }));
    }

    // ---- Watching the way ahead ----

    let route = null;               // the list of steps the pathfinder is walking; it drops each one as it is passed
    // The cells of the route given up at the last plan asked for, as "x,y,z". Over ground not yet seen every route
    // is a guess, and a look at a few more cells can make another guess the cheapest: at the foot of a mountain,
    // bots set off up a passage under an overhang, turned for the face, then for a slope behind them, then back,
    // each plan a little cheaper than the last, and went to and fro for minutes, once long enough to take the
    // passage's mouth for a dead end. A player who finds the way ahead not quite as they thought goes round
    // what is in the way and keeps on, and turns back only for a way that is clearly better. So steps on the way
    // given up cost less (WAY_KEPT). Kept until the next plan asked for, and dropped with a new goal, or when the
    // way led into a dead end. Never expired on time: a step planned on it would then look dearer, and be
    // planned again.
    let keptWay = null;
    let lastForced = -Infinity;
    let replans = 0;
    const replanWhy = {};           // how many plans were asked for, by reason: for a stalled trip's record
    let lastReplan = null;          // the last step found gone or dearer, for the same record
    let looked = null;              // what the last look at the way ahead was of, so that nothing is looked at twice
    // Kept as the pathfinder's own list, which it empties step by step, so an empty one means the route is walked.
    // And whether the search that gave it is still going: a search that hasn't finished in one tick hands over the
    // best part of a route it has found so far ('partial'), and goes on searching, a little each tick.
    //
    // The bot doesn't set off on that part-route at once: it stands while the search has thought for less than
    // THINK_STILL_MS. The part-route is the way to wherever the search has got nearest the goal so far,
    // whatever it costs, and the finished route starts where the search did. A bot that has walked on
    // meanwhile, down a slope it can't climb again, say, is no longer on it. A player works out the way before
    // taking the first step of it. A search that takes longer than that is one with no easy answer, and the
    // bot walks while it goes on, as the pathfinder has it. A search that ends, found or not, is walked as it is.
    //
    // The time is counted over every search for a goal since the last one that ended: a search started over
    // before it could end (the ground changed, a step was found gone) carries on the count of the one it
    // replaced. Deep in a cave a search for a far goal seldom ends and is started over every second or two, and
    // a bot that stood for each of them would stand for the whole trip. The pathfinder says nothing when it
    // starts a search over for a bot that is standing, so a new search is known by its result naming another
    // search (`context`) than the last result did.
    //
    // And it stands only where it can: on the ground. A bot on a ladder or a vine that presses nothing slides
    // down it, and one in water sinks, so there it walks the part-route while the search goes on.
    const canStand = () => bot.entity?.onGround !== false && !bot.entity?.isInWater;
    // Nor does it stand when the goal is to get away from something, not to reach somewhere: then the best part
    // so far leads away, which is the whole errand, and a player backs off at once. The skill that backs away
    // from a mob starts its search over twice a second, and a bot that stood for each search would hardly move.
    const gettingAway = () => bot.pathfinder.goal instanceof pf.goals.GoalInvert;
    let searching = false;
    let search = null;      // the search under way, as its results name it
    let thinking = 0;       // how long it has thought (ms)
    let thoughtBefore = 0;  // how long the searches it replaced thought, since the last search that ended
    const startThinking = () => { search = null; thinking = 0; thoughtBefore = 0; };
    // While a search goes on, does the route in hand still lead nearer the goal than the best part of one the search
    // has so far? The pathfinder starts a search over each time the bot digs a block out of its way, and hands on what
    // it finds from the first moment: the way to the spot nearest the goal within a step or two, which may be back
    // where the bot came from. A player who has just cleared the next step of their way takes it. So the bot walks on
    // along the route it has until the new search leads as far, or has ended.
    const leadsNearer = path => {
        const goal = bot.pathfinder.goal;
        if (!goal || !route?.length || !path?.length) return Boolean(route?.length);
        return goal.heuristic(cellOf(route[route.length - 1])) < goal.heuristic(cellOf(path[path.length - 1]));
    };
    const onPathUpdate = result => {
        searching = result?.status === 'partial';
        if (searching) {
            if (result.context !== search) { thoughtBefore += thinking; search = result.context; }
            thinking = result.time ?? 0;
            if (thoughtBefore + thinking < THINK_STILL_MS && canStand() && !gettingAway()) result.path = [];
            // The list in hand has had its plug put in already, if it wanted one.
            else if (leadsNearer(result.path)) { result.path = route; return; }
        } else {
            startThinking();
        }
        withPlug(result?.path);
        route = Array.isArray(result?.path) && result.path.length ? result.path : null;
        // The cell each step of the route is taken from, as the search chose it: the pathfinder drops the steps
        // behind the bot as it walks, and a step that fails is known by where the route took it from.
        cameFrom.clear();
        for (let i = 1; route && i < route.length; i++) if (route[i].hash && route[i - 1].hash) cameFrom.set(route[i].hash, route[i - 1].hash);
    };
    const cameFrom = new Map(); // a step's cell -> the cell before it on the route, both as "x,y,z"
    const dropRoute = () => { route = null; searching = false; };

    // Steps the bot got stuck on: from its cell to the next step of its route, as "x,y,z>x,y,z", with when.
    // The pathfinder gives a step 3.5 seconds and then plans again; a step its walking can't make (a running
    // jump it works out it would miss, so it lets go of the keys and waits) is planned again first every time,
    // and the bot stood at one for the rest of a trip. A player who can't make a move tries another way, so a
    // step the bot got stuck on a few times over is left out of its routes for a while (withoutBlindDrops,
    // above). So is one whose block wouldn't place or dig: on Bedrock a step up onto a placed block was refused
    // nine hundred times a trip. Each step's failures are counted from the first, for as long as it would be set
    // aside; once it has failed STUCK_TRIES times, it is set aside from the last.
    //
    // The step is the route's own: from the cell the route took it from, wherever the bot is by then. A bot that
    // slid back down the vines it was climbing is at their foot, two cells under the step that failed. The first
    // step of a route has no cell before it, and is taken from where the search began (startCell).
    const GAVE_UP = new Set(['stuck', 'place_error', 'dig_error']);
    const stuckSteps = new Map(); // key -> { tries, at }
    // The cell a route search from here begins in, as the pathfinder picks it: the one the bot's feet are in, or the
    // one over it where the bot stands partway up the block in that cell, on a slab or an ice crystal.
    const startCell = p => {
        const cell = p.floored(), partway = bot.entity.onGround && p.y - cell.y > 0.001 && bot.blockAt(cell)?.shapes?.length > 0;
        return `${cell.x},${cell.y + (partway ? 1 : 0)},${cell.z}`;
    };
    const onReset = reason => {
        // A new search starts from what the bot sees now. After a look at the way ahead found a step gone (with its
        // own fresh list), a search from what it believed a moment before would plan the same way again.
        planView.stale = true;
        const p = bot.entity?.position, next = route?.[0];
        if (GAVE_UP.has(reason) && p && next?.hash) {
            const { x, y, z } = cellOf(next);
            const key = `${cameFrom.get(next.hash) ?? startCell(p)}>${x},${y},${z}`;
            const seen = stuckSteps.get(key);
            const fresh = !seen || clock() - seen.at >= STUCK_STEP_MS;
            if (fresh && stuckSteps.size >= 64) stuckSteps.delete(stuckSteps.keys().next().value);
            stuckSteps.set(key, { tries: fresh ? 1 : seen.tries + 1, at: fresh ? clock() : seen.tries + 1 >= STUCK_TRIES ? clock() : seen.at });
        }
        if (reason === 'place_error' && plug) plug.missed++;
        route = null;
    };
    function wasStuckOn(node, move) {
        const key = `${node.x},${node.y},${node.z}>${move.x},${move.y},${move.z}`;
        const seen = stuckSteps.get(key);
        if (!seen) return false;
        if (clock() - seen.at < STUCK_STEP_MS) return seen.tries >= STUCK_TRIES;
        stuckSteps.delete(key);
        return false;
    }

    // The goal the bot last looked ahead for, until a walk begins: the walk to that goal begins without a second look.
    let lookedFor = null;

    // A player about to set off looks at the ground in front of them first. A bot standing still with its
    // eyes on the horizon has not seen the ground at its feet, and every first step needs seen ground (the
    // step-look rule above), so with no look no route could start: it was refused before it was begun, and a
    // walk that may dig found its only way out was straight down. So before a walk plans (travel calls this,
    // see travel_guide.js), if the ground of the first step toward the goal is not seen, the bot looks down
    // that way, at a player's turning speed, and the walk plans once it has looked.
    //
    // A step off a ledge needs its landing seen too, a few blocks down (the drop rules above), and the glance
    // over level ground doesn't look there: the cell beside the feet is seen to be air, so nothing ahead seemed
    // unseen, while the ground two or three blocks under it was never in view. Standing by a lake's bank with
    // only drops for a way on, a bot had every one of them refused and planned no route, over and over, for
    // twelve minutes. So a cell next to the bot with air underfoot has its column looked down too, as far as a
    // drop goes, and the bot looks at the first cell of it it hasn't seen: the ways nearest the goal first, and
    // each column once from where it stands, so a landing the lip of the ledge keeps out of view doesn't hold
    // its eyes while there are others to look at.
    //
    // Most goals keep where they lead as x and z. One that walks within reach of a block (the pathfinder's
    // GoalLookAtBlock, which a dig walks to, and GoalPlaceBlock) keeps that block as `pos`, and is looked toward
    // the same.
    async function lookAhead(goal) {
        lookedFor = goal;
        const p = bot.entity?.position;
        const spot = Number.isFinite(goal?.x) && Number.isFinite(goal?.z) ? goal : goal?.pos;
        if (!spot || !p || typeof bot.look !== 'function' || !Number.isFinite(spot.x) || !Number.isFinite(spot.z)) return false;
        const toward = { x: spot.x + 0.5 - p.x, z: spot.z + 0.5 - p.z };
        if (Math.hypot(toward.x, toward.z) < 1) return false;
        // The ground of the first step that way, and of the steps either side of it, not looked at: never seen,
        // or only taken for ground. The step rule takes neither for ground to step on, so both need the glance.
        // Ground taken to be behind a face, from somewhere the bot stood before, is kept until it is seen: on
        // ground the bot had been carried to, every cell round its feet was such ground, and with only `unseen`
        // looked for here the bot never glanced down. Every plain step was refused, a walk that might not dig
        // ended at once with no route, and one that might dig went through walls rather than along the floor.
        const x = Math.floor(p.x), y = Math.floor(p.y), z = Math.floor(p.z);
        const ahead = Math.atan2(toward.z, toward.x);
        // Under water with no open surface in sight, first a look round (lookRoundUnderWater).
        const roundUnder = await lookRoundUnderWater(x, y, z);
        // A way with a wall the bot sees standing in it is no first step, and the ground under that wall is never in
        // view: in a corridor it had the bot look down before every walk.
        const unseen = [-Math.PI / 4, 0, Math.PI / 4].some(turn => {
            const cx = x + Math.round(Math.cos(ahead + turn)), cz = z + Math.round(Math.sin(ahead + turn));
            const body = believed(cx, y, cz);
            if (lookedAt(body) && body.boundingBox === 'block') return false;
            return !lookedAt(believed(cx, y - 1, cz));
        }) || unseenFurther(x, y, z, ahead);
        let looked = roundUnder;
        if (unseen) {
            await bot.look(Math.atan2(-toward.x, -toward.z), GLANCE_PITCH);
            noteNews(); // what it sees now is news
            looked = true;
        } else {
            const landing = unseenLanding(x, y, z, ahead);
            if (landing) {
                const eye = p.y + (bot.entity.eyeHeight ?? 1.62);
                const dx = landing.x + 0.5 - p.x, dz = landing.z + 0.5 - p.z;
                await bot.look(Math.atan2(-dx, -dz), Math.atan2(landing.y + 1 - eye, Math.hypot(dx, dz)));
                noteNews();
                looked = true;
            }
        }
        // Then along the way, level. A cell at the body's height toward the goal that is only taken for ground
        // (behind a face seen from somewhere else, kept until seen) makes a route go round it, or dig through it.
        // Round the corner of a U-shaped corridor, the second arm was taken for the earth behind the wall the
        // bot had walked beside, and with its eyes still on the first arm, the route went back along that arm and
        // dug through the wall. A player at the corner looks down the way they are going first. So when such a
        // cell is in the first few toward the goal, before anything seen stands in the way, the bot looks level
        // that way once from where it stands, and the walk plans with what it sees.
        if (await lookAlongTheWay(x, y, z, ahead, toward)) looked = true;
        // And up toward a goal that stands over the top of the screen (lookUpToGoal).
        if (await lookUpToGoal(x, y, z, spot, toward)) looked = true;
        return looked;
    }

    // A goal high above the bot is over the top of its screen while it looks level, and so is most of a way up to
    // it: the room over the steps of a staircase, a shaft, the slope of a cave. What is out of view there under
    // rock the bot has seen is taken for more of that rock, and a route digs up through it beside the open way. A
    // player sent somewhere above them looks up at it before they set off. So when the goal stands steeper up
    // from the eye than GOAL_LOOK_UP, the bot looks toward it, once from where it stands, and the walk plans with
    // what that shows. Only through a screen: seeing all around, the look shows nothing new.
    const GOAL_LOOK_UP = 30 * Math.PI / 180, GOAL_LOOK_STEEPEST = 60 * Math.PI / 180;
    let glancedUp = '';
    async function lookUpToGoal(x, y, z, spot, toward) {
        if (!Number.isFinite(spot.y) || !getPerception()?.screenNow?.()) return false;
        const eye = bot.entity.position.y + (bot.entity.eyeHeight ?? 1.62);
        const pitch = Math.atan2(spot.y + 0.5 - eye, Math.hypot(toward.x, toward.z));
        if (pitch <= GOAL_LOOK_UP) return false;
        const at = `${x},${y},${z}|${Math.floor(spot.x)},${Math.floor(spot.y)},${Math.floor(spot.z)}`;
        if (glancedUp === at) return false;
        glancedUp = at;
        await bot.look(Math.atan2(-toward.x, -toward.z), Math.min(pitch, GOAL_LOOK_STEEPEST));
        noteNews();
        return true;
    }

    // The ground of the steps after the first, straight toward the goal: as far as a step needs its ground
    // looked at (STEP_LOOK), up to a wall the bot sees standing in the way. A way that turns off beside the bot, two
    // steps across to another passage, has its second step on ground the bot walked past without looking at.
    // Asked once for each heading from where the bot stands, so ground that stays out of sight doesn't have
    // it look down before every walk from there.
    let glancedDown = { at: '', headings: new Set() };
    function unseenFurther(x, y, z, ahead) {
        const at = `${x},${y},${z}`;
        if (glancedDown.at !== at) glancedDown = { at, headings: new Set() };
        const heading = Math.round(ahead / (Math.PI / 4));
        if (glancedDown.headings.has(heading)) return false;
        for (let d = 2; d <= STEP_LOOK; d++) {
            const cx = x + Math.round(Math.cos(ahead) * d), cz = z + Math.round(Math.sin(ahead) * d);
            const body = believed(cx, y, cz);
            if (lookedAt(body) && body.boundingBox === 'block') return false;
            if (!lookedAt(believed(cx, y - 1, cz))) {
                glancedDown.headings.add(heading);
                return true;
            }
        }
        return false;
    }

    // How far along the way toward a goal the bot looks for cells only taken for ground (blocks), and the
    // headings already looked along level from where it stands, so a cell that stays out of sight (round a bend,
    // say) doesn't have the bot look that way before every walk from there.
    const LEVEL_LOOK = 6;
    let glancedLevel = { at: '', headings: new Set() };
    async function lookAlongTheWay(x, y, z, ahead, toward) {
        const at = `${x},${y},${z}`;
        if (glancedLevel.at !== at) glancedLevel = { at, headings: new Set() };
        const heading = Math.round(ahead / (Math.PI / 4));
        if (glancedLevel.headings.has(heading)) return false;
        for (let d = 1; d <= LEVEL_LOOK; d++) {
            const cx = x + Math.round(Math.cos(ahead) * d), cz = z + Math.round(Math.sin(ahead) * d);
            const body = [believed(cx, y, cz), believed(cx, y + 1, cz)];
            if (body.some(cell => cell.inferred)) {
                glancedLevel.headings.add(heading);
                await bot.look(Math.atan2(-toward.x, -toward.z), 0);
                noteNews();
                return true;
            }
            // A wall the bot has seen: what is behind it is out of sight from here whichever way it looks.
            if (body.some(cell => lookedAt(cell) && cell.boundingBox === 'block')) return false;
        }
        return false;
    }

    // A player who finds themself under water with no surface in sight looks round for the way up before they
    // swim anywhere. A bot in a pond under ice, its eyes on the goal, saw ice over the water ahead, and nothing of
    // the water behind it: that was open ground to the planner, with air over it, and the route swam back there.
    // Each patch of the roof it turned to see made the route dearer and had it planned again, and ten plans later
    // it had spent most of its breath before it settled on breaking the ice over its head. So, before a walk plans
    // with the bot's head in water and no open surface in view near it (air seen over water, within a breath's
    // swim up), the bot looks round, level and a little up, once from where it is, and plans with what it saw.
    // In open water it sees the surface ahead, and doesn't stop to look. Nor does a bot that sees all around:
    // turning shows it nothing new, and under the ice the turns cost it breath.
    const ROUND_PITCH = 0.3;
    let glancedRound = '';
    async function lookRoundUnderWater(x, y, z) {
        if (!isWater(believed(x, y + 1, z))) return false;
        if (!getPerception()?.screenNow?.()) return false;
        const at = `${x},${y},${z}`;
        if (glancedRound === at) return false;
        for (let dx = -3; dx <= 3; dx++) {
            for (let dz = -3; dz <= 3; dz++) {
                for (let up = 1; up <= BREATH_SWIM; up++) {
                    const cell = believed(x + dx, y + up, z + dz);
                    if (!lookedAt(cell) || cell.boundingBox !== 'empty' || isWater(cell)) continue;
                    if (isWater(believed(x + dx, y + up - 1, z + dz))) return false;
                }
            }
        }
        glancedRound = at;
        const yaw = bot.entity.yaw ?? 0;
        for (const turn of [1, 2, 3]) {
            await bot.look(yaw + turn * Math.PI / 2, ROUND_PITCH);
            noteNews();
        }
        return true;
    }

    // The columns looked down from where the bot stands, so each is looked at once from there.
    let glanced = { at: '', columns: new Set() };
    // The first cell not looked at under a drop beside the bot, standing in the cell (x, y, z), turning from
    // the heading `ahead` (radians, as atan2(z, x)) the least first; null when there is none to look for.
    function unseenLanding(x, y, z, ahead) {
        const at = `${x},${y},${z}`;
        if (glanced.at !== at) glanced = { at, columns: new Set() };
        const fall = (bot.pathfinder?.movements?.maxDropDown ?? 4) + 1;
        const solid = block => block.boundingBox === 'block' || isWater(block);
        const turns = [0, 1, -1, 2, -2, 3, -3, 4].map(k => ahead + k * Math.PI / 4);
        for (const heading of turns) {
            const cx = x + Math.round(Math.cos(heading)), cz = z + Math.round(Math.sin(heading));
            const column = `${cx},${cz}`;
            if (glanced.columns.has(column)) continue;
            // Room to step into, and air underfoot there: a drop, not a step on level ground or a wall.
            if (solid(believed(cx, y, cz)) || solid(believed(cx, y + 1, cz))) continue;
            const under = believed(cx, y - 1, cz);
            if (!lookedAt(under) || solid(under)) continue;
            for (let down = 2; down <= fall; down++) {
                const block = believed(cx, y - down, cz);
                if (!lookedAt(block)) {
                    glanced.columns.add(column);
                    return { x: cx, y: y - down, z: cz };
                }
                if (solid(block)) break;
            }
        }
        return null;
    }
    const onGoal = () => { planView.stale = true; keptWay = null; startThinking(); };
    // A walk that reached its goal got where it was going: the watch for a dead end begins again with the next.
    const onReached = () => { dropRoute(); deadWatch = null; };
    const pathEvents = [['path_update', onPathUpdate], ['path_reset', onReset], ['path_stop', dropRoute], ['goal_reached', onReached], ['goal_updated', onGoal]];
    for (const [event, listener] of pathEvents) bot.on(event, listener);

    // A step that digs its way is looked at again the moment a block near the bot is dug out. The regular look at
    // the way ahead (check, a few times a second) waits while the bot digs, and the walk steps into the dug cell on
    // the next tick after the dig ends: a staircase step down whose floor turned out to be the roof of a cave was
    // taken before anything looked, and the bot fell thirty blocks. A player digging down looks at the floor of
    // the step they have just opened before they step down. So right after the dig (once the pathfinder has seen
    // it end, before its next tick), the step under way is looked at with what is in view now, and planned again
    // when its landing is gone.
    let afterDigQueued = false;
    const onBlockChange = (before, now) => {
        if (before && now && before.type !== now.type) watchBreach(before, now);
        if (afterDigQueued || !route?.length || !before || !now || before.type === now.type || !airTypes.has(now.type)) return;
        const p = bot.entity?.position, at = now.position;
        if (!p || !at || Math.abs(at.x + 0.5 - p.x) > 3 || Math.abs(at.z + 0.5 - p.z) > 3 || Math.abs(at.y - p.y) > 3) return;
        afterDigQueued = true;
        setImmediate(() => {
            afterDigQueued = false;
            try { afterDig(); } catch (error) { console.warn('[fair legs] Could not look at a dug step:', error.message); }
        });
    };
    bot.on('blockUpdate', onBlockChange);
    // A step's digs can also end with no block update to look again on: the pathfinder passes by a block on its
    // list that is already gone. Digging down by steps into the roof of a cave, the last block of a step was the
    // cave itself, the floor under it was air, and nothing looked before the bot stepped in. So the step under
    // way is looked at, too, on the first tick its digs are over. The pathfinder's own tick has run by then (it
    // was installed first), so this comes before the walk's next tick takes the bot into the dug cell.
    let digStep = null;             // the step under way while it still had blocks to dig
    let stepWeighed = null;         // the step under way last weighed by checkStepUnderWay
    const onTick = () => {
        const step = route?.[0];
        if (!step) { digStep = null; return; }
        if (step !== stepWeighed && bot.entity?.onGround !== false) {
            stepWeighed = step;
            try { if (checkStepUnderWay(step)) return; } catch (error) { console.warn('[fair legs] Could not weigh the step under way:', error.message); }
        }
        if (step.toBreak?.length) { digStep = step; return; }
        if (step !== digStep || bot.pathfinder?.isMining?.()) return;
        digStep = null;
        try { afterDig(); } catch (error) { console.warn('[fair legs] Could not look at a dug step:', error.message); }
    };
    bot.on('physicsTick', onTick);
    function afterDig() {
        const step = route?.[0], here = bot.entity?.position, movements = bot.pathfinder?.movements;
        if (!step || !here || !movements || !bot.pathfinder.goal || step.toBreak?.length || bot.pathfinder.isMining?.()) return false;
        if (!looking(() => { lookView.stale = true; return landingGone(movements, step, here); })) return false;
        lastReplan = { step: 0, from: 'dug', to: step.hash };
        return replan(clock(), 'dugOpen');
    }

    // ---- Water breaking in ----
    //
    // A route digs through ground it has never seen, and a block it digs can be all that held back a lake: water
    // runs into the cell a moment after it is opened. A player who opens a hole into water puts a block back into
    // it at once, and goes another way. A bot that dug up into a frozen lake from below dug on, along its own
    // tunnel under the water that ran down it, and drowned. So when water runs into a cell the bot's route dug a
    // moment ago, the route is planned again, and the new one begins with a step that stands where the bot is and
    // puts a block into that cell (the pathfinder's own block placing, so nothing else drives the bot meanwhile).
    // The pathfinder drops its route at any block change near it, the water's too, so the plug can't be put on the
    // step that was under way: it goes at the head of every route planned until the plug is in, or for a few
    // seconds, placed from wherever the bot then is (plugFor, asked afresh each time: it may have stood in the
    // cell as the water came). A walk that ends with no way found has no route for the plug to go on, and puts
    // it in by hand (plugByHand). Once it is in, the route is planned again with the hole shut. That cell is not
    // dug again for a while: the bot has seen water come in there. With no block to plug it with, or nothing it
    // knows of within reach to put one against, the new route simply goes another way.
    // Water running into a hole the bot opened within arm's reach a moment ago is in plain sight and hearing.
    // Ice the bot breaks over water turns to water, and a server can report that as air and then water: that is
    // the water the bot is in, not water breaking in. Plugging it, a bot under a pond's ice shut the hole it had
    // just broken to climb out, and ran out of air. So with any cell a bot digs while its head is under water: the
    // water that runs in is the water it swims in, and a block put there keeps nothing off it (headUnderWater).
    const LAKE_ICE = /^(frosted_)?ice$/;   // the ice a lake freezes over with, which is water again once broken
    const BREACH_SPOT_MS = 4000;    // water in a cell dug this recently came in through the bot's own dig
    const BREACH_HOLD_MS = 600000;  // the cell water came in by, and the ground round it at that height, are not dug for this long
    const PLUG_WAIT_MS = 6000;      // how long routes keep beginning with the plug before it is given up
    const PLUG_REACH = 4.5;
    const PLUG_TRIES = 5, PLUG_AGAIN_MS = 200; // how often it is tried by hand, and the wait between two
    const BREACH_NEAR = 8;          // the ground this many blocks round a breach is taken to have the water over it too
    const BREACH_NEAR_LEAST = 3;    // and this many at least, round a hole close by the goal
    const GOAL_CLEAR = 3;           // the ground this near the goal's column is kept for no hole further off than that
    const BREACH_BELOW = 2;         // the ground this far under a breach is not dug either: a bed of sand comes down with what is dug from under it
    const BREACH_RUN_OFF_MS = 6000; // how long the water a hole let in takes to run off the bot's way back, once the hole is shut
    // Water from one hole runs on: down into what the bot dug a moment before, and into what it digs beside the
    // water after. That is the same water, and one hole to plug. So water is no news in a cell dug with
    // running water the bot knew of beside it, or within BREACH_RUN blocks of a hole it has just seen open, level
    // with that hole or lower (lower only, once the bot has plugged it). Still water beside the cell is the lake itself: dug into from the side, it is a
    // hole like any other.
    const BREACH_RUN = 3;
    const recentDigs = new Map();   // "x,y,z" -> { at, ice, wet, swum, over }: when a route dug it, whether it was ice, whether running water was known beside it, whether the bot's head was under water, and whether it dug down into it
    const breaches = new Map();     // "x,y,z" -> { at, x, y, z, shut, shutAt, openTo }: when water came in by it, where, whether and when a block shut it, and up to what height that ground is open to digging again
    const ranOff = new Map();       // "x,y,z" -> the hole that let water run into the cell (noteRunning)
    let plug = null;                // { key, at, until, over, missed }: the hole still to plug, whether the bot dug down into it, and how many plugs of a route came to nothing
    const cellKey = at => `${at.x},${at.y},${at.z}`;
    function watchBreach(before, now) {
        const at = now.position, p = bot.entity?.position;
        if (!at || !p) return;
        const key = cellKey(at);
        if (airTypes.has(now.type)) {
            // A block gone within reach while the bot is walking somewhere is its own dig. Not judged by a route
            // in hand: while its search is still running, the pathfinder drops the route for every block dug.
            if (!bot.pathfinder?.goal || Math.hypot(at.x + 0.5 - p.x, at.y + 0.5 - p.y, at.z + 0.5 - p.z) > PLUG_REACH + 1) return;
            if (recentDigs.size >= 32) recentDigs.delete(recentDigs.keys().next().value);
            recentDigs.set(key, { at: clock(), ice: LAKE_ICE.test(javaName(before)), wet: runningWaterKnownBeside(at), swum: headUnderWater(), over: p.y > at.y + 0.5 });
            return;
        }
        if (isWater(now) && breaches.size) noteRunning(key, at);
        if (!isWater(now)) {
            // A block in the hole shuts it, the bot's plug or anything else (sand falling in from the bed).
            const hole = breaches.get(key);
            if (hole && !hole.shut) { hole.shut = true; hole.shutAt = clock(); }
            if (key !== plug?.key) return;
            // The plug is in: plan again, with the hole shut.
            plug = null;
            lastReplan = { step: 0, from: 'plugged', to: key };
            replan(clock(), 'plugged');
            return;
        }
        const dug = recentDigs.get(key);
        if (dug === undefined || clock() - dug.at > BREACH_SPOT_MS) return;
        recentDigs.delete(key);
        if (dug.ice || dug.wet || dug.swum || runsOnFromHole(at)) return;
        if (breaches.size >= 32) breaches.delete(breaches.keys().next().value);
        breaches.set(key, { at: clock(), x: at.x, y: at.y, z: at.z });
        // One hole at a time: a new one takes the place of one there is no putting a block into from here.
        if (bot.pathfinder?.movements?.getScaffoldingItem?.() && !(plug && plugFor(plug.at))) {
            plug = { key, at: { x: at.x, y: at.y, z: at.z }, until: clock() + PLUG_WAIT_MS, over: dug.over, missed: 0 };
        }
        lastReplan = { step: 0, from: 'breach', to: key };
        replan(clock(), 'breach');
    }
    // Water a hole lets in runs down the bot's own stair, and the bot is often round the corner before it has run off:
    // the last it saw of those cells is water, which a route goes down no stair through. A player who has shut a
    // hole takes what came in by it to be gone a little later. So the cells water ran into while a hole was open,
    // or had only just been shut, are kept with that hole: no higher than it, and no further off to the side than water
    // spreads on its way down a stair. What the bot remembers as water there counts as open once the hole has been shut
    // for a while (hasRunOff); water it sees there after that is like any other (seenAfterRunOff).
    const RUN_SPREAD = 7;           // how far water spreads from where it falls
    const RAN_OFF_MOST = 2000;      // how many of those cells are kept
    function noteRunning(key, at) {
        const t = clock();
        let from = null;
        for (const hole of breaches.values()) {
            const down = hole.y - at.y, off = Math.max(Math.abs(hole.x - at.x), Math.abs(hole.z - at.z));
            if (down < 0 || off > RUN_SPREAD + down || (hole.shut && t - hole.shutAt > BREACH_RUN_OFF_MS)) continue;
            from = hole;
            if (!hole.shut) break; // one still open lets it in, rather than one that was shut a moment ago
        }
        if (!from) return;
        ranOff.delete(key);
        if (ranOff.size >= RAN_OFF_MOST) ranOff.delete(ranOff.keys().next().value);
        ranOff.set(key, from);
    }
    const dryAgain = hole => hole?.shut === true && clock() - hole.shutAt >= BREACH_RUN_OFF_MS;
    function hasRunOff(x, y, z, block) {
        return isWater(block) && dryAgain(ranOff.get(`${x},${y},${z}`));
    }
    function seenAfterRunOff(x, y, z, block) {
        if (!isWater(block)) return; // most cells by far, and a search asks for thousands
        const key = `${x},${y},${z}`;
        if (dryAgain(ranOff.get(key))) ranOff.delete(key);
    }
    // Is the cell the bot's eyes are in water? Asked as a block it digs goes, before any water has run in by it.
    function headUnderWater() {
        const p = bot.entity?.position;
        return Boolean(p) && isWater(believed(p.x, p.y + (bot.entity.eyeHeight ?? 1.62), p.z));
    }
    // Does the bot know of running water in a cell beside this one: water on its way from somewhere, not a
    // lake's or a pool's own (the edition seam's stillWater)? Asked of what it has seen, as it stands.
    function runningWaterKnownBeside(at) {
        const perception = getPerception();
        if (!perception) return false;
        for (const [dx, dy, dz] of [[0, 1, 0], [1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0, -1, 0]]) {
            const block = perception.believedAt(at.x + dx, at.y + dy, at.z + dz, sightRange);
            if (block && isWater(block) && edition?.stillWater?.(block) === false) return true;
        }
        return false;
    }
    // Did water break in a moment ago by a cell near this one, level with it or higher? Then it has run on to here.
    // A hole the bot has plugged lets no more in: what it let in runs on down, to cells lower than the hole only.
    function runsOnFromHole(at) {
        for (const hole of breaches.values()) {
            if (clock() - hole.at > BREACH_SPOT_MS) continue;
            if (hole.shut ? hole.y <= at.y : hole.y < at.y) continue;
            if (Math.abs(hole.x - at.x) <= BREACH_RUN && Math.abs(hole.z - at.z) <= BREACH_RUN) return true;
        }
        return false;
    }
    // Puts the plug still to put in at the head of a route the pathfinder has just taken up: a step that stands
    // in the bot's own cell and places it. The pathfinder walks the very list it hands out, so this changes it.
    function withPlug(path) {
        if (!plug) return;
        const p = bot.entity?.position;
        if (!p || clock() > plug.until) { plug = null; return; }
        if (!Array.isArray(path) || !path.length) return;
        // Where the block goes is worked out from where the bot is now: it may have been in the cell when the
        // water came, and what it would have put the block against may have fallen since. A side the block didn't go in
        // against is not the one to try again first.
        const sides = plugSides(plug.at);
        if (!sides.length) return;
        const place = sides[plug.missed % sides.length];
        const x = Math.floor(p.x), y = Math.floor(p.y), z = Math.floor(p.z);
        // A vector, as the pathfinder's own steps are: it measures along the route with them (min, max, distances)
        // when a block changes near it, and a plain object there threw and stopped the bot's whole process.
        path.unshift(Object.assign(new Vec3(x + 0.5, y, z + 0.5), { hash: `${x},${y},${z}`, cost: 0,
            remainingBlocks: path[0].remainingBlocks, toBreak: [], toPlace: [place] }));
    }
    // Puts the plug still to put in with the bot's own hands, for a walk that has ended with no way found: there
    // is no route for the plug to go at the head of, and until the hole is shut there may be none. A click can come
    // to nothing: what the walk took in hand last can arrive after the block, and a bot afloat drifts off the spot. So it
    // is tried a few times: the walk ends when this does, and a bot that then swims for air goes up through the hole. True when
    // the block went in.
    async function plugByHand() {
        if (!plug || typeof bot.placeBlock !== 'function') return false;
        const { key, at } = plug, shut = () => breaches.get(key)?.shut === true;
        // Down under the hole meanwhile. With no walk under way, a bot with its head in water has jump held for it to come
        // up for air (self_preservation), which here is up through the hole.
        let sank = false;
        const stayUnder = () => {
            if (!bot.entity?.isInWater || bot.entity.position.y >= at.y || throughHole(at)) return;
            sank = true;
            bot.setControlState('jump', false);
            bot.setControlState('sneak', true);
        };
        bot.on('physicsTick', stayUnder);
        try {
            for (let tries = 0; tries < PLUG_TRIES; tries++) {
                if (tries) await wait(PLUG_AGAIN_MS);
                if (plug?.key !== key || clock() > plug.until || throughHole(at) || !bot.pathfinder?.movements?.getScaffoldingItem?.()) break;
                const tried = await plugOnce(at);
                // The server's word that the block is there can come a moment after the click.
                for (let waited = 0; tried && !shut() && waited < 300; waited += 50) await wait(50);
                if (shut() || bot.interrupt_code) break;
            }
        } finally {
            bot.removeListener('physicsTick', stayUnder);
            if (sank) bot.setControlState('sneak', false);
        }
        return shut();
    }
    // One go at it, on the first of the hole's sides fair play lets the bot click. Whether a click went out.
    async function plugOnce(at) {
        for (const place of plugSides(at)) {
            const against = bot.blockAt?.(new Vec3(place.x, place.y, place.z), false);
            if (!against) continue;
            try {
                await bot.equip(bot.pathfinder.movements.getScaffoldingItem(), 'hand');
                await bot.placeBlock(against, new Vec3(place.dx, place.dy, place.dz));
                return true;
            } catch (error) {
                // A side fair play won't have clicked, out of the bot's view from where it is: another may be in view
                if (error?.code === 'fair_play_reach' && !bot.interrupt_code) continue;
                return false;
            }
        }
        return false;
    }
    // Has the water carried the bot through the hole still to plug, to the side the water is on: under a hole it dug down
    // into, or up over one it dug from below or beside? A block put in from there shuts it in with the water.
    function throughHole(at) {
        const p = bot.entity?.position;
        if (!plug || plug.key !== cellKey(at) || !p || !bot.entity.isInWater) return false;
        return plug.over ? p.y < at.y : p.y >= at.y + 1;
    }
    // Where to put a block into the cell `at`: the first of its sides that will hold one, or null (plugSides).
    const plugFor = at => plugSides(at)[0] ?? null;
    // The sides a block can go into the cell `at` against: each a solid block the bot has seen beside it, as the
    // pathfinder lists a placement ({ x, y, z } of the block placed against, { dx, dy, dz } the face). Those turned to
    // the bot's eye come first: nobody clicks the top of a block that is over their eyes, as the one under a hole
    // in the roof is. None when
    // the bot has no block to place, stands in the cell, is through the hole (throughHole), or has nothing to put one against within reach.
    function plugSides(at) {
        const p = bot.entity.position, eye = p.y + (bot.entity.eyeHeight ?? 1.62);
        if (!bot.pathfinder?.movements?.getScaffoldingItem?.() || throughHole(at)) return [];
        const half = (bot.entity.width ?? 0.6) / 2;
        const inCell = p.x + half > at.x && p.x - half < at.x + 1 && p.z + half > at.z && p.z - half < at.z + 1
            && p.y + (bot.entity.height ?? 1.8) > at.y && p.y < at.y + 1;
        if (inCell || Math.hypot(at.x + 0.5 - p.x, at.y + 0.5 - eye, at.z + 0.5 - p.z) > PLUG_REACH) return [];
        const sides = [];
        for (const [dx, dy, dz] of [[0, -1, 0], [1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0, 1, 0]]) {
            // The walls of a hole the bot has just dug are rock it dug into: known, if not yet looked at side on
            // (seen, remembered, or taken for the ground behind a face it saw). Never a cell it knows nothing of.
            const against = believed(at.x + dx, at.y + dy, at.z + dz);
            if (against.unseen || against.boundingBox !== 'block') continue;
            sides.push({ x: at.x + dx, y: at.y + dy, z: at.z + dz, dx: -dx, dy: -dy, dz: -dz });
        }
        const inFront = (d, cell, from) => d === 0 || (d > 0 ? from > cell : from < cell + 1);
        const facesEye = side => inFront(side.dx, at.x, p.x) && inFront(side.dy, at.y, eye) && inFront(side.dz, at.z, p.z);
        return [...sides.filter(facesEye), ...sides.filter(side => !facesEye(side))];
    }
    // Was water seen coming in a short while ago by this cell, or by one near it (BREACH_NEAR blocks to any side)
    // at this height, a block up or down? Then the lake is right there, and the cell is not dug: a player who
    // has just plugged a hole into a lake doesn't dig again a block over. A rule, where other water near a dig
    // is a price: underground a search for a far goal seldom ends, and the bot walks the part of a route found
    // so far, which leads to wherever the search has got nearest the goal, whatever it costs. The ground under
    // that height stays open to digging, so there is a way round. A lake's ice is not that ground (safeToBreak
    // lets it be broken): it is the lid on the water, and for a bot the water has reached, the one block
    // between it and the air.
    //
    // How near is as far as a pond goes, since a hole says a lake is there and not where it ends: BREACH_NEAR
    // blocks, and for as long as a trip lasts, so the bot comes up well clear of the first hole and does not try
    // the bed again a few blocks along, or on its way back past. No wider for a second hole near the first:
    // where the ground is full of flooded caves there are many small waters, each hole into another one, and
    // ground kept ever wider for them left a bot no place to come up within thirty blocks. And never as far as
    // the goal (reachOf): wherever the water is, the bot has to come up by the place it is going to, so the
    // ground kept stops GOAL_CLEAR blocks short of the goal's column, down to BREACH_NEAR_LEAST round the hole.
    // The ground just under that height is kept too (BREACH_BELOW): a bed of sand or gravel falls into what is
    // dug from under it, and the water follows it down.
    //
    // A rule can shut a bot in where a price could not: in a pocket at that height with its own way back filled
    // (by the sand that came down, or by its plug), every block round it is one it may not dig. So when a search
    // from inside that ground finds no way at all, the ground round those holes is open to digging again as high
    // as the bot's head (lakeShutsIn): a player with the lake over them and no way back digs out level or down,
    // and still not up into the bed. Not in the first moments after the water came in, though: it is running
    // down the bot's own stair then, a search steps down no stair that is under water, and so every search made
    // beside a fresh hole finds no way. Shut, the hole lets no more in, and what it let in runs off in a few
    // seconds (BREACH_RUN_OFF_MS); a search that still finds no way after that is shut in.
    function nearBreach(at) {
        if (!breaches.size) return false; // asked of every block a search thinks of digging
        const t = clock();
        for (const [key, hole] of breaches) {
            if (t - hole.at >= BREACH_HOLD_MS) { breaches.delete(key); continue; }
            if (!(at.y <= hole.openTo) && inBreachGround(hole, at, 0, reachOf(hole))) return true;
        }
        return false;
    }
    // Is a cell a hole the bot has shut, with its plug in it? That one block stays, whatever is open round it: the
    // ground over it may be the bot's own tunnel (underOpenGround), and the ground round it open again to a bot shut
    // in (openTo), and the water is right behind the plug all the same.
    function isPlug(at) {
        const hole = breaches.size ? breaches.get(cellKey(at)) : null;
        return hole?.shut === true && clock() - hole.at < BREACH_HOLD_MS;
    }
    // Is a step down still on its way under the ground kept round a hole: within the hole's reach, with its head
    // not yet clear of that ground?
    function ducksUnderBreach(move) {
        const t = clock();
        for (const hole of breaches.values()) {
            if (t - hole.at >= BREACH_HOLD_MS) continue;
            if (move.y <= hole.y + 1 && hole.y - move.y <= BREACH_BELOW + 2
                && Math.abs(hole.x - move.x) <= BREACH_NEAR && Math.abs(hole.z - move.z) <= BREACH_NEAR) return true;
        }
        return false;
    }
    // Is a cell in the ground round a hole that is not dug: at the hole's height, a block over it or up to
    // BREACH_BELOW under it, and within `near` blocks of it to every side (and `margin` blocks more)?
    function inBreachGround(hole, at, margin, near = BREACH_NEAR) {
        return at.y - hole.y <= 1 + margin && hole.y - at.y <= BREACH_BELOW + margin
            && Math.abs(hole.x - at.x) <= near + margin && Math.abs(hole.z - at.z) <= near + margin;
    }
    // How far round a hole the ground is kept, on the way to the goal the bot has now: BREACH_NEAR, less where
    // that would reach within GOAL_CLEAR blocks of the goal's column, and never under BREACH_NEAR_LEAST.
    function reachOf(hole) {
        const goal = bot.pathfinder?.goal;
        if (typeof goal?.x !== 'number' || typeof goal?.z !== 'number') return BREACH_NEAR;
        const off = Math.max(Math.abs(hole.x - Math.floor(goal.x)), Math.abs(hole.z - Math.floor(goal.z)));
        return Math.min(BREACH_NEAR, Math.max(BREACH_NEAR_LEAST, off - GOAL_CLEAR));
    }
    // Waits out the water a hole near the bot has let in: until BREACH_RUN_OFF_MS after the hole was shut. No
    // water runs off while a hole is open, and a bot standing under one is in the water it lets in. True when it
    // waited, so the walk is worth planning again.
    async function letWaterRunOff() {
        const p = bot.entity?.position;
        if (!p || !breaches.size) return false;
        const at = { x: Math.floor(p.x), y: Math.floor(p.y), z: Math.floor(p.z) }, t = clock();
        let left = 0;
        for (const hole of breaches.values()) {
            if (hole.shut && inBreachGround(hole, at, 2)) left = Math.max(left, BREACH_RUN_OFF_MS - (t - hole.shutAt));
        }
        if (left <= 0) return false;
        await wait(left);
        return true;
    }
    // A search that found no way at all, with the bot in or right beside ground it may not dig for a hole, once
    // the water that hole let in has had time to run off: that ground is open again, up to the height of the
    // bot's head.
    const lakeShutsIn = result => {
        if (result?.status !== 'noPath' || !breaches.size) return;
        const p = bot.entity?.position;
        if (!p) return;
        const at = { x: Math.floor(p.x), y: Math.floor(p.y), z: Math.floor(p.z) }, t = clock();
        for (const hole of breaches.values()) {
            if (t - (hole.shutAt ?? hole.at) < BREACH_RUN_OFF_MS || !inBreachGround(hole, at, 2)) continue;
            hole.openTo = Math.max(hole.openTo ?? -Infinity, at.y + 1);
        }
    };
    bot.on('path_update', lakeShutsIn);

    // The cell a step of the route stands for. The pathfinder rewrites a step's x, y and z into the
    // exact spot to stand on, sometimes a block lower, but `hash` keeps the cell the search chose.
    const cellOf = step => {
        const [x, y, z] = step.hash.split(',').map(Number);
        return { x, y, z };
    };

    /**
     * Puts the next steps of the route to the pathfinder again, under what the bot believes now, and has
     * the route planned afresh when one of them is gone or has become dearer.
     * @returns {boolean} whether a new plan was asked for
     */
    // The look at the way ahead asks with its own list of what the bot believes (see newView).
    function check() { return looking(checkWay); }
    function checkWay() {
        const path = route, here = bot.entity?.position, movements = bot.pathfinder?.movements;
        if (movements && bot.pathfinder.goal && watchForDeadEnd()) return replan(clock(), 'deadEnd');
        if (!path || !here || !movements) return false;
        // The pathfinder is not going anywhere: whatever route was kept is over.
        if (!bot.pathfinder.goal) { route = null; return false; }
        const t = clock();
        // Up a climb the bot looks whenever one is a few steps ahead or under way, straight after a plan and in
        // the middle of the climb as well: a look is no plan, and a climb begun the moment its route was planned
        // is looked up from on it.
        lookUpClimb(path, here);
        if (t - lastForced < minGapMs) return false;
        // The route has run out, and the goal isn't reached. The search ended it on a cell the bot had never
        // seen, taken for open ground, from which the goal was in reach; walking there, the bot found it was
        // not (floor it had not seen, say, under the edge of its view). The pathfinder plans only once for a
        // route and then waits at its end for good, so it is asked to plan again, once for each route.
        //
        // Not while the search is still going, though: the list is empty then because the bot is standing while
        // the search is young, or has walked the part-route to its end, and asking for a plan would start the
        // search over from nothing.
        if (path.length === 0) {
            route = null;
            if (searching) return false;
            if (bot.pathfinder.goal.isEnd?.(here.floored?.() ?? { x: Math.floor(here.x), y: Math.floor(here.y), z: Math.floor(here.z) })) return false;
            lastForced = t;
            replans++;
            replanWhy.ranOut = (replanWhy.ranOut ?? 0) + 1;
            planView.stale = true;
            bot.pathfinder.setMovements(movements);
            return true;
        }
        if (path.length < 2) return false;
        // A new plan stops the bot for a moment. Not in mid-air, where that could drop it short of the
        // far side of a jump, and not in the middle of a block it is digging or placing. On a ladder or a vine
        // it hangs, and a plan there is as good as one on the ground.
        const inAir = bot.entity.onGround === false && !bot.entity.isInWater && !movements.climbables?.has(believed(here.x, here.y, here.z)?.type);
        if (inAir || bot.pathfinder.isMining?.() || bot.pathfinder.isBuilding?.()) return false;
        // A block a step ahead digs on a guess is glanced at first, and the route planned again when it is open.
        if (glanceAtGuessedDig(path, t)) return replan(t, 'guessOpen');
        // Nothing new to see since the last look: the same route, from the same spot, in an unchanged
        // world. Memory can still fill in for a moment after the bot stops, so it is looked at again
        // once a second all the same.
        if (looked && looked.path === path && looked.length === path.length && looked.news === news && t - looked.at < 1000
            && Math.hypot(here.x - looked.x, here.y - looked.y, here.z - looked.z) < 0.5) return false;
        looked = { path, length: path.length, at: t, x: here.x, y: here.y, z: here.z, news };
        lookView.stale = true; // look with fresh eyes: this is the moment news is wanted
        // The step under way, from where the bot stands to the first cell of the route, is looked at too: the
        // loop below starts from that cell. Its landing must still be something to stand on (or water to swim
        // in). Ground the step was planned onto that has turned out to be air, the lip of a ledge or a guess
        // under an overhang, would drop the bot on past where the route meant it to land: bots stepped off
        // three blocks to ground that wasn't there and fell twelve.
        if (landingGone(movements, path[0], here)) return replan(t, 'landingGone');
        if (snowedUnder(movements, path[0], here)) return replan(t, 'deepSnow');
        let glancedDown = false;
        for (let i = 0; i < Math.min(path.length - 1, maxSteps); i++) {
            const from = cellOf(path[i]), to = path[i + 1];
            if (Math.hypot(from.x + 0.5 - here.x, from.y - here.y, from.z + 0.5 - here.z) > horizon) break;
            let cost = Infinity;
            // With what the step into `from` digs: a bot that digs the snow it steps into stands lower there.
            // And with how far water runs on into it, when it is a tunnel dug out of water (floodAt).
            for (const move of movements.getNeighbors({ ...from, remainingBlocks: path[i].remainingBlocks, toBreak: path[i].toBreak, flood: path[i].flood }))
                if (move.hash === to.hash && move.cost < cost) cost = move.cost;
            if (cost <= to.cost + COST_SLACK) {
                // A way down a few steps ahead onto ground not looked at yet: the bot looks at it (lookDownAhead).
                if (!glancedDown) glancedDown = lookDownAhead(from, to);
                continue;
            }
            // Far ahead, it waits for a quiet moment (NEAR_REPLAN).
            if (Math.hypot(from.x + 0.5 - here.x, from.y - here.y, from.z + 0.5 - here.z) > NEAR_REPLAN
                && t - lastForced < FAR_REPLAN_GAP_MS) return false;
            // What the cells round the step are now taken to be, from under the landing to over the head at the
            // start, so a record of a stalled trip says what made the step go (? never seen, ~ inferred).
            const note = (x, y, z) => { const b = believed(x, y, z); return `${b?.name}${b?.unseen ? '?' : ''}${b?.inferred ? '~' : ''}${b?.unseen || b?.inferred ? ` ${ruleAt(x, y, z)}` : ''}`; };
            const at = cellOf(to);
            // And whether the library's own steps still have it: if they do, one of fair legs' rules took it away.
            let library = null;
            if (!stopped) {
                legs.planning = true;
                try { library = librarySteps(movements, { ...from, remainingBlocks: path[i].remainingBlocks }).some(move => move.hash === to.hash); }
                catch { library = null; } finally { legs.planning = false; }
            }
            lastReplan = { step: i, from: `${from.x},${from.y},${from.z}`, to: to.hash, was: Math.round(to.cost * 10) / 10,
                now: Math.round(cost * 10) / 10, digs: to.toBreak?.length ?? 0, places: to.toPlace?.length ?? 0,
                cells: { fromHead: note(from.x, from.y + 2, from.z), under: note(at.x, at.y - 1, at.z), feet: note(at.x, at.y, at.z),
                    head: note(at.x, at.y + 1, at.z), over: note(at.x, at.y + 2, at.z) }, library,
                light: edition?.lightAt?.(bot, new Vec3(at.x, at.y, at.z)) ?? null, dark: isDark(at.x, at.y, at.z) };
            if (cost === Infinity) peekOver(to);
            return replan(t, cost === Infinity ? 'stepGone' : 'stepDearer');
        }
        return false;
    }

    // A climb a few steps ahead of the bot is looked up before the bot is on it, and again from each cell of it
    // as the bot goes up. A ladder or a vine leads straight up, and the walk looks level: the cells the climb
    // comes out through are over the bot's head, out of a narrow view, the whole way up, and a cell never seen is
    // open ground to a route. A player looks up a ladder before they climb it.
    //
    // The cells looked for are the ones each step straight up takes the bot's body through (the cell it comes to
    // and the two over it), and the feet and head of the next OFF_THE_TOP steps, which lead off the top of the
    // climb. When one of them within NEAR_REPLAN across hasn't been looked at, the bot looks up at it, once for
    // each such cell from where it stands, and takes in all of them that the look shows, at once: the walk
    // turns its eyes level again at its next tick. Seen, the top of the climb is planned on as it is: the
    // leaves a vine hangs from are in the way of the climb, or are dug. A step that digs or places is left out,
    // as the bot looks at what it works on.
    const OFF_THE_TOP = 2;
    const lookedUp = new Set();     // "spot|x,y,z": the cells looked up at, with where from
    /** Looks up at the first cell the climb ahead comes out through that hasn't been looked at; true when it looked. */
    function lookUpClimb(path, here) {
        const p = bot.entity?.position;
        if (!p || typeof bot.look !== 'function') return false;
        const cells = [];
        let from = { x: Math.floor(here.x), y: Math.floor(here.y), z: Math.floor(here.z) }, off = 0;
        for (let i = 0; i < Math.min(path.length, maxSteps); i++) {
            const to = path[i], cell = cellOf(to);
            const works = to.toBreak?.length || to.toPlace?.length;
            const up = !works && cell.x === from.x && cell.z === from.z && cell.y > from.y;
            if (up) off = OFF_THE_TOP;
            else if (works || off === 0) off = 0;
            else off--;
            if (up || (!works && off < OFF_THE_TOP && cells.length))
                for (let over = 0; over <= (up ? 2 : 1); over++) cells.push({ x: cell.x, y: cell.y + over, z: cell.z });
            if (!up && off === 0 && cells.length) break;    // past this climb: the next is looked up when it comes
            from = cell;
        }
        const at = cells.find(c => Math.hypot(c.x + 0.5 - p.x, c.z + 0.5 - p.z) <= NEAR_REPLAN && !lookedAt(believed(c.x, c.y, c.z)));
        if (!at) return false;
        const key = `${Math.floor(p.x)},${Math.floor(p.y)},${Math.floor(p.z)}|${at.x},${at.y},${at.z}`;
        if (lookedUp.has(key)) return false;
        if (lookedUp.size >= 64) lookedUp.delete(lookedUp.values().next().value);
        lookedUp.add(key);
        const eye = p.y + (bot.entity.eyeHeight ?? 1.62), ex = at.x + 0.5 - p.x, ez = at.z + 0.5 - p.z;
        Promise.resolve(bot.look(Math.atan2(-ex, -ez), Math.atan2(at.y + 0.5 - eye, Math.hypot(ex, ez)))).catch(() => {});
        looking(() => { for (const c of cells) believed(c.x, c.y, c.z); });
        noteNews();
        return true;
    }

    // A route digs through cells the bot has only guessed at: rock taken to go on behind a face, or to fill what it
    // hasn't seen underground. Where one of those cells is in plain sight from where the bot stands, with nothing it
    // knows of between its eye and the cell, the guess costs a look to check, and a player looks before they dig:
    // the room over the steps of a staircase is over the top of a level screen, and taken for rock, has the bot
    // dig its way up a stair that is open. So the first such cell a step within NEAR_REPLAN digs is glanced at,
    // once from where the bot stands: the walking look takes its pitch for a moment (`glance`, the `WALK_GLANCE` slot),
    // or the bot looks at it itself when no walk is turning its head. When the glance shows the cell open, the
    // route is planned again with what was seen. A cell behind rock the bot has looked at is left to the dig.
    const GUESS_GLANCE_MS = 500;        // how long the glance is held before the cell is judged
    const GUESS_GLANCE_HOLD_MS = 800;   // how long the walking look keeps the glance's pitch
    let guessGlance = null;             // { cell, path, at }: the glance under way
    let guessesLooked = null;           // { spot, path }: where the route's guessed digs were last looked over
    /** Glances at the first guessed block the route ahead digs; true when a glance has shown that block open. */
    function glanceAtGuessedDig(path, t) {
        if (guessGlance) {
            const { cell, path: glanced, at } = guessGlance;
            if (glanced !== path) guessGlance = null;
            else if (t - at < GUESS_GLANCE_MS) return false;
            else {
                guessGlance = null;
                const now = looking(() => believed(cell.x, cell.y, cell.z));
                if (!lookedAt(now) || now.boundingBox === 'block') return false;
                lastReplan = { step: 0, from: 'guessed', to: `${cell.x},${cell.y},${cell.z}` };
                return true;
            }
        }
        const p = bot.entity?.position;
        if (!p || typeof bot.look !== 'function' || !getPerception()?.screenNow?.()) return false;
        const eye = eyeOf(p), spot = spotOf(p);
        if (guessesLooked?.spot === spot && guessesLooked.path === path) return false;
        guessesLooked = { spot, path };
        for (let i = 0; i < Math.min(path.length, maxSteps); i++) {
            for (const cell of path[i].toBreak ?? []) {
                if (Math.hypot(cell.x + 0.5 - p.x, cell.y + 0.5 - eye.y, cell.z + 0.5 - p.z) > NEAR_REPLAN) continue;
                if (lookedAt(believed(cell.x, cell.y, cell.z))) continue;
                if (!lineOfSight(eye, cell.x + 0.5, cell.y + 0.5, cell.z + 0.5)) continue;
                const dx = cell.x + 0.5 - eye.x, dz = cell.z + 0.5 - eye.z;
                const pitch = Math.atan2(cell.y + 0.5 - eye.y, Math.hypot(dx, dz));
                guessGlance = { cell: { x: cell.x, y: cell.y, z: cell.z }, path, at: t };
                glance(pitch, GUESS_GLANCE_HOLD_MS);
                if (!bot.pathfinder?.isMoving?.()) Promise.resolve(bot.look(Math.atan2(-dx, -dz), pitch)).catch(() => {});
                noteNews();
                return false;
            }
        }
        return false;
    }

    // A step down next to the bot is kept only onto ground it has looked at (withoutBlindDrops), but nothing made
    // it look, and far off the same step is kept on ground believed. On top of a mass of rock, routes went off its
    // edge onto ground taken to lie behind the face below the rim; at the rim each was refused, the next went to
    // the column beside it, refused there in turn, and the bot paced the rim for a minute, back and forth. A player
    // at an edge looks over it, and when they can't see the foot of the drop from where they stand, they don't go
    // looking for it along the whole rim: they take the drop for a drop and go down some other way.
    //
    // So the landing of a step down refused this way is looked at while the route is planned again: the first
    // cell under it the bot hasn't seen, once for each column from where it stands (as lookAhead's glance down a
    // drop). And that column and the columns round it are held to be a drop with its foot unseen, for a while:
    // no step into them under the rim, down off it or along under it, lands on ground the bot hasn't looked at,
    // near or far (withoutBlindDrops).
    const blindColumns = new Map(); // "x,z" -> { y, at }: no blind step into the column below y, the rim's height
    function peekOver(to) {
        const p = bot.entity?.position;
        if (!p) return;
        const cell = cellOf(to);
        if (cell.y >= Math.floor(p.y) || Math.hypot(cell.x + 0.5 - p.x, cell.z + 0.5 - p.z) > STEP_LOOK) return;
        const down = unseenFoot(cell);
        if (down === null) return;
        holdBlind(cell, Math.floor(p.y));
        glanceDown(cell, down);
    }
    // How far down under a cell the first cell is that the bot hasn't looked at, within a drop's reach; null when
    // it has looked at all of them, or at something to land on (ground or water) above the first it hasn't.
    function unseenFoot(cell) {
        const fall = (bot.pathfinder?.movements?.maxDropDown ?? 4) + 1;
        for (let down = 1; down <= fall; down++) {
            const block = believed(cell.x, cell.y - down, cell.z);
            if (!lookedAt(block)) return down;
            if (block.boundingBox === 'block' || isWater(block)) return null;
        }
        return null;
    }
    // Holds a column and the columns round it as a drop with its foot unseen, from the height y down (blindColumn).
    function holdBlind(cell, y) {
        for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
            const key = `${cell.x + dx},${cell.z + dz}`;
            blindColumns.delete(key);
            if (blindColumns.size >= 256) blindColumns.delete(blindColumns.keys().next().value); // the oldest goes
            blindColumns.set(key, { y, at: clock() });
        }
    }
    // Looks at the cell `down` blocks under a cell, once for each column from where the bot stands. Returns the
    // look under way (a promise), or null when the bot has looked down that column from here already.
    function glanceDown(cell, down) {
        const p = bot.entity?.position;
        if (!p || typeof bot.look !== 'function') return null;
        const at = `${Math.floor(p.x)},${Math.floor(p.y)},${Math.floor(p.z)}`, column = `${cell.x},${cell.z}`;
        if (glanced.at !== at) glanced = { at, columns: new Set() };
        if (glanced.columns.has(column)) return null;
        glanced.columns.add(column);
        const eye = p.y + (bot.entity.eyeHeight ?? 1.62);
        const ex = cell.x + 0.5 - p.x, ez = cell.z + 0.5 - p.z;
        const look = Promise.resolve(bot.look(Math.atan2(-ex, -ez), Math.atan2(cell.y - down + 1 - eye, Math.hypot(ex, ez)))).catch(() => {});
        noteNews();
        return look;
    }

    // A way down a few steps ahead of the bot, onto ground it hasn't looked at, is looked at before the bot gets
    // there. Far ahead, a route goes down through cells never seen, open ground being both air and floor, and next
    // to the bot such a step is refused unless the ground under it has been seen (withoutBlindDrops), which has the
    // bot look over the edge (peekOver). But a bot building its way out over a drop plans again for each block it
    // places, and each new route goes down a few blocks past the end of what it has built: never near enough to be
    // refused, so nothing ever made it look down. Building out from the top of a frozen pond's basin, a bot built
    // on into the open air for the rest of its trip. A player at the end of what they have built looks down where
    // they are about to go down.
    //
    // So when a step down in the route, a few steps ahead (NEAR_REPLAN), lands on ground the bot hasn't looked
    // at, it looks down that column, once from where it stands. Seen, the ground is planned on as it is. When the
    // look has been made and the foot of the drop is still out of sight (under the lip of what the bot stands on,
    // say), the column is held as peekOver holds one, so the next route doesn't take it on faith. A look and then
    // a hold: what planning itself refuses is unchanged.
    const lookedDown = new Map(); // "x,z" -> { spot, done }: the look down that column, from where, and when it ended
    function lookDownAhead(from, to) {
        const p = bot.entity?.position;
        if (!p || typeof bot.look !== 'function') return false;
        const cell = cellOf(to), y = Math.floor(p.y);
        if (cell.y >= from.y || cell.y >= y || to.toBreak?.length || to.toPlace?.length) return false;
        if (Math.hypot(cell.x + 0.5 - p.x, cell.z + 0.5 - p.z) > NEAR_REPLAN) return false;
        const down = unseenFoot(cell);
        if (down === null) return false;
        const spot = `${Math.floor(p.x)},${y},${Math.floor(p.z)}`, column = `${cell.x},${cell.z}`;
        const looked = lookedDown.get(column);
        if (looked?.spot === spot) {
            if (!looked.done) return true; // the look is still under way
            // Looked down from here, and still unseen: a drop whose foot is out of sight from where the bot is.
            lookedDown.delete(column);
            holdBlind(cell, y);
            return true;
        }
        const look = glanceDown(cell, down);
        if (!look) {
            // Already looked down from here, as the bot set off (lookAhead) or at a step refused (peekOver).
            holdBlind(cell, y);
            return true;
        }
        const entry = { spot, done: 0 };
        lookedDown.delete(column);
        if (lookedDown.size >= 64) lookedDown.delete(lookedDown.keys().next().value);
        lookedDown.set(column, entry);
        look.then(() => { entry.done = clock(); });
        return true;
    }
    // Is a cell at height y in this column under the rim of a drop whose foot the bot couldn't see (peekOver)?
    function blindColumn(x, z, y) {
        const key = `${x},${z}`, held = blindColumns.get(key);
        if (!held) return false;
        if (clock() - held.at >= BLIND_HOLD_MS) { blindColumns.delete(key); return false; }
        return y < held.y;
    }

    // Handing the pathfinder its own settings back is its one way of being told to plan again.
    function replan(t, why) {
        lastForced = t;
        planView.stale = true; // as onReset does: the library tells of no reset while it has no path yet
        replans++;
        replanWhy[why] = (replanWhy[why] ?? 0) + 1;
        if (why === 'deadEnd') keptWay = null;
        else if (route?.length) keptWay = new Set(route.map(step => {
            const { x, y, z } = cellOf(step);
            return `${x},${y},${z}`;
        }));
        route = null;
        bot.pathfinder.setMovements(bot.pathfinder.movements);
        return true;
    }

    // Is the first cell of the route no longer one to go to? Its landing may have turned out to be air, or the cell
    // itself rock: a step planned through cells taken for open ground, underground, met the wall of the tunnel
    // the bot was digging, and with no dig on the step the bot walked into the rock until the pathfinder gave up
    // on it as stuck, seconds later. Not when its step places the ground or digs its way (the bot looks at what
    // it works on), nor when the bot is already in that cell.
    // A step's digs are taken off its list as each begins, so once the last is under way it is looked at as any other.
    function landingGone(movements, step, here) {
        if (!step || step.toPlace?.length || step.toBreak?.length) return false;
        const cell = cellOf(step);
        if (cell.x === Math.floor(here.x) && cell.z === Math.floor(here.z) && Math.abs(cell.y - here.y) < 1) return false;
        if (Math.hypot(cell.x + 0.5 - here.x, cell.y - here.y, cell.z + 0.5 - here.z) > horizon) return false;
        const at = movements.getBlock(cell, 0, 0, 0), under = movements.getBlock(cell, 0, -1, 0);
        // In the way as the library judges it (safeOrBreak): not passable, and not a door it would open.
        const inTheWay = block => !block.safe && !(movements.canOpenDoors && block.openable);
        if (inTheWay(at) || inTheWay(movements.getBlock(cell, 0, 1, 0))) return true;
        // Lava run into the cell, or under it: a dug step opened onto a pocket of it.
        if (isLava(at) || isLava(under)) return true;
        // A spike under it is no floor: one a dug step uncovered hangs from the block just dug, and falls.
        if (SPIKES.has(under.name)) return true;
        // Nothing to stand on, in or under the cell: but the cell over the top of a ladder or a vine is where
        // a climb comes out, held up by what it climbed.
        return !at.liquid && !under.physical && !under.liquid && !at.climbable && !under.climbable;
    }

    // The step under way, as the walk begins it, when it is a level step (or one up) onto ground the bot hasn't
    // looked at and can see from where it stands: the route is planned again before the bot takes it. A route takes
    // a step next to the bot on trust while its ground is out of sight (round the bend of a corridor, say), and the
    // look at the way ahead, a few times a second, mostly finds it in sight before the bot gets there. This makes
    // sure of it: a player at the corner looks round it before they step round. Weighed on the tick the step
    // begins, after the pathfinder's own tick and before its next one moves the bot, so the bot stands where the
    // ground is in sight while the route is planned, and the plan refuses the step until the ground is looked at.
    function checkStepUnderWay(step) {
        const here = bot.entity?.position, movements = bot.pathfinder?.movements;
        if (!here || !movements || !step?.hash || step.toBreak?.length || step.toPlace?.length) return false;
        const cell = cellOf(step), from = { x: Math.floor(here.x), y: Math.floor(here.y), z: Math.floor(here.z) };
        if (cell.y < from.y || Math.max(Math.abs(cell.x - from.x), Math.abs(cell.z - from.z)) !== 1) return false;
        if (here.y + (bot.entity.eyeHeight ?? 1.62) < cell.y + EYES_OVER) return false;
        const unlooked = looking(() => {
            if (movements.getBlock(cell, 0, 0, 0).liquid) return false;
            if (lookedAt(movements.getBlock(cell, 0, -1, 0))) return false;
            return !outOfSight(eyeOf(here), cell.x, cell.y - 1, cell.z);
        });
        if (!unlooked) return false;
        noteRefused(here, cell.x, cell.y - 1, cell.z);
        return replan(clock(), 'unlookedStep');
    }

    // The step under way, when it ends on snow the bot now sees lying too deep to step onto, or too deep for the
    // room over it, and the route doesn't dig it (digDeepSnow, digSnowUnderCeiling): snow on a step above the bot's eye shows how deep it lies only from close by.
    function snowedUnder(movements, step, here) {
        if (!step) return false;
        const cell = cellOf(step), from = { x: Math.floor(here.x), y: Math.floor(here.y), z: Math.floor(here.z) };
        if (cell.x === from.x && cell.y === from.y && cell.z === from.z) return false;
        const planned = step.toBreak?.length ?? 0;
        const move = { x: cell.x, y: cell.y, z: cell.z, cost: 0, toBreak: [...(step.toBreak ?? [])] };
        return !digDeepSnow(movements, from, move) || !digSnowUnderCeiling(movements, from, move) || move.toBreak.length > planned;
    }

    // The pathfinder gives a search 5 seconds, then ends the walk ("Took to long to decide path"), though the bot
    // was walking the best part of the route found so far all that time. Over the believed world a search toward
    // a goal far off underground seldom finishes: around the bot is a cave it has seen, and every way out of it
    // digs, so the search goes over the cave before it pays to dig. Replans start it afresh as the bot learns
    // the way; but none come while the bot digs, and a dig or two outlasted the 5 seconds: the walk was ended
    // and begun again, seconds lost every few blocks of a staircase up out of a cave. So under fair legs a
    // search has longer, while the bot walks on.
    const pathfinder = bot.pathfinder;
    const thinkBefore = pathfinder?.thinkTimeout;
    if (pathfinder && !(thinkBefore >= THINK_MS)) pathfinder.thinkTimeout = THINK_MS;

    // Every walk the pathfinder is sent on begins with a look at the way ahead (lookAhead), whichever skill
    // sends it: a walk to an item to pick up plans over the same ground as a walk to a place.
    // A skill that plans before it walks has looked for its goal already (lookedFor), and that look serves the
    // walk to it.
    // A walk that finds no way at all, when steps next to the bot were refused for ground it could see from where it
    // stands and hasn't looked at, looks at that ground and plans again (lookAtRefused), as a player at the corner
    // of a corridor looks round it. One that finds no way with a hole still to plug plugs it (plugByHand), and
    // one beside a hole just shut waits for the water it let in to run off its way back (letWaterRunOff); both
    // plan again.
    // `walk` is the pathfinder's goto, as the walk pipeline hands it on (walkOnLegs).
    const gotoLooking = async (walk, goal, ...rest) => {
        const looked = lookedFor === goal;
        lookedFor = null;
        if (!looked) {
            try { await lookAhead(goal); } catch (error) { console.warn('[fair legs] Could not look ahead:', error.message); }
            lookedFor = null;
        }
        for (;;) {
            try {
                return await walk(goal, ...rest);
            } catch (error) {
                let again = false;
                if (error?.name === 'NoPath') {
                    try { again = await lookAtRefused(); } catch (lookError) { console.warn('[fair legs] Could not look at the ground:', lookError.message); }
                    if (!again && !bot.interrupt_code) again = await plugByHand();
                    if (!again && !bot.interrupt_code) again = await letWaterRunOff();
                }
                // Not for a walk called off while it looked or waited.
                if (!again || bot.interrupt_code) throw error;
            }
        }
    };

    // Looks at the ground of a step refused next to the bot (noteRefused) that it can see from where it stands and
    // still hasn't looked at, the nearest first, each once from where it stands. True when it looked.
    let groundLooked = { at: '', cells: new Set() };
    async function lookAtRefused() {
        const p = bot.entity?.position;
        if (!p || typeof bot.look !== 'function') return false;
        const at = spotOf(p);
        if (refusedGround.at !== at) return false;
        if (groundLooked.at !== at) groundLooked = { at, cells: new Set() };
        const eye = eyeOf(p);
        const cell = looking(() => [...refusedGround.cells.entries()]
            .filter(([key, c]) => !groundLooked.cells.has(key) && !lookedAt(believed(c.x, c.y, c.z)) && !outOfSight(eye, c.x, c.y, c.z))
            .sort(([, a], [, b]) => Math.hypot(a.x + 0.5 - p.x, a.z + 0.5 - p.z) - Math.hypot(b.x + 0.5 - p.x, b.z + 0.5 - p.z))[0]);
        if (!cell) return false;
        const [key, { x, y, z }] = cell;
        groundLooked.cells.add(key);
        const dx = x + 0.5 - eye.x, dz = z + 0.5 - eye.z;
        await bot.look(Math.atan2(-dx, -dz), Math.atan2(y + 1 - eye.y, Math.hypot(dx, dz)));
        noteNews(); // what it sees now is news
        return true;
    }

    // A walk sent by its goal alone (the pathfinder's setGoal, as a reflex that backs away from a mob sends it) has
    // no goto to end when no way is found: its goal stays set, and the pathfinder waits. It looks at that ground as
    // a goto does, and is planned again. Asked once the pathfinder's own listeners have run: a goto that found no
    // way has taken its goal back by then, and looks for itself.
    let lookingRound = false;
    const onNoWay = result => {
        if (result?.status !== 'noPath' || lookingRound) return;
        setTimeout(async () => {
            const goal = bot.pathfinder?.goal;
            if (!goal || lookingRound || stopped) return;
            lookingRound = true;
            try {
                if (await lookAtRefused() && bot.pathfinder.goal === goal) replan(clock(), 'lookedRound');
            } catch (error) {
                console.warn('[fair legs] Could not look at the ground:', error.message);
            } finally {
                lookingRound = false;
            }
        }, 0);
    };
    bot.on('path_update', onNoWay);

    let timer = null;
    if (checkEveryMs > 0) {
        timer = setInterval(() => { try { check(); } catch (error) { console.warn('[fair legs] Could not check the way ahead:', error.message); } }, checkEveryMs);
        timer.unref?.(); // never the only thing keeping the process alive
    }

    let stopped = false;
    const legs = {
        /** Whether they were taken off the bot (`stop`). */
        get stopped() { return stopped; },
        believed, getBlock, addUnseenDiagonals, updateCollisionIndex, check, withoutBlindDrops, priceSteps, safeToBreak, isDark, roofOver, lookAhead,
        /** True while the pathfinder lists the steps from a cell (safeToBreak's rule holds only then). */
        planning: false,
        /** The places taken for dead ends now, for a stalled trip's record. */
        deadEnds: () => (inDeadEnd(NaN, NaN, NaN), deadEnds.map(end => [end.x, end.y, end.z])),
        /** Takes a spot for a dead end from now on, as one the bot went round and round in: routes go round it for a while. */
        shun(x, y, z) {
            if (deadEnds.length >= 32) deadEnds.shift();
            deadEnds.push({ x: Math.floor(x), y: Math.floor(y), z: Math.floor(z), until: clock() + DEAD_END_FOR, shunned: true });
        },
        /** Whether a spot is in a place the bot was told to go round (shun) and still does: a way it remembers into one is not one to follow. */
        shunnedAt(x, y, z) {
            const t = clock(), near = (a, b) => Math.abs(Math.floor(a) - b) <= DEAD_END_RADIUS;
            return deadEnds.some(end => end.shunned && end.until >= t && near(x, end.x) && near(y, end.y) && near(z, end.z));
        },
        /** What a drop's landing is taken for, for a trip's record: whether its floor was seen, and each thing that makes it a hole. */
        landing(x, y, z) {
            freshen();
            return { floorSeen: Boolean(seenAt(x, y - 1, z)), roof: roofOver(x, y + 1, z), pit: inPit(x, y, z), underground: deepRock()?.name ?? null,
                handy: handy(bot.pathfinder.movements) };
        },
        /** What unseen cells are taken for where the bot is: the rock's name underground, or null on the surface. */
        underground() { freshen(); return deepRock()?.name ?? null; },
        /**
         * Why a walk can't leave a cell, for a stalled trip's record: each step the library offers from it (with
         * this bot's believed blocks), its cost, how many blocks it digs and places, and whether these legs
         * keep it. A search that finds no way at all from where the bot stands shows here what refused it.
         */
        explainSteps(movements, node) {
            const offered = librarySteps(movements, node);
            addUnseenDiagonals(movements, node, offered);
            const kept = new Set(withoutBlindDrops(movements, node, offered));
            return offered.map(move => [move.hash, Math.round(move.cost * 10) / 10, move.toBreak?.length ?? 0, move.toPlace?.length ?? 0, kept.has(move)]);
        },
        /**
         * What the bot takes a cell for, and for one it hasn't seen, the rule that says so, with `hang` when it is
         * one near the bot over open air, which bears no weight: for a trip's record.
         */
        cellNote(x, y, z) {
            const block = believed(x, y, z);
            return `${block.name}${block.unseen ? '?' : ''}${block.inferred ? '~' : ''}${block.unseen || block.inferred ? ` ${ruleAt(x, y, z)}` : ''}${block.unseen && hangsOverOpenAir(x, y, z) ? ' hang' : ''}`;
        },
        /**
         * A walk to a goal by the pathfinder's goto, with the legs' looks: at the way ahead before it sets off,
         * and at ground a step was refused for when no way is found. `(walk, goal, ...rest)`, where `walk` is the
         * goto to walk by.
         */
        goto: gotoLooking,
        /** How many times a route was planned again because the way ahead was not as believed. */
        get replans() { return replans; },
        /** How many plans were asked for, by why: { ranOut, landingGone, stepGone, stepDearer, unlookedStep, lookedRound, deadEnd, dugOpen, breach, plugged }. */
        get replanWhy() { return { ...replanWhy, last: lastReplan }; },
        /** The holes water came in by that the bot still keeps clear of: [{ x, y, z, at, shut }], `at` on the legs' clock. */
        get breaches() { return [...breaches.values()].map(({ x, y, z, at, shut }) => ({ x, y, z, at: Math.round(at), shut: shut === true })); },
        /** Takes the bot's fair legs off again: it plans as stock Mindcraft does, and nothing is left listening. */
        stop() {
            clearInterval(timer);
            if (pathfinder && pathfinder.thinkTimeout === THINK_MS && thinkBefore !== undefined) pathfinder.thinkTimeout = thinkBefore;
            for (const [event, listener] of worldListeners) bot.off(event, listener);
            bot.off('blockUpdate', onBlockChange);
            bot.off('physicsTick', onTick);
            bot.off('diggingCompleted', onDug);
            for (const [event, listener] of pathEvents) bot.off(event, listener);
            bot.off('path_update', onNoWay);
            bot.off('path_update', lakeShutsIn);
            stopped = true;
        },
    };
    return legs;
}
