// SPDX-License-Identifier: CC0-1.0
// Which way a placed block comes out, and where to stand to have it come out a given way.
//
// The game turns a block by how it is placed: by the way the player looks as they click (a stair, a door, a chest), or
// by the side they click (a log lies along it, a ladder hangs on it), and the point clicked sets the half (a slab, a
// stair, a trapdoor). So a player who wants a stair facing north stands south of the spot and clicks a side they can
// see, looking north. The bot does the same: it looks at the point it clicks, as for any other block, and the block
// comes out as that look and that side make it. It never clicks a point it isn't looking at, which would turn the
// block without the bot turning, and click a side it might not see.
//
//   unsettable(name, wanted)     which of the states asked for no click can give
//   placedStates(name, wanted)   those that say how it is placed, without the ones it has anyway
//   statesIn(blockType)          the states written after a block's name
//   comesOut(name, click)        the states a click gives a block
//   sidesFor(name, wanted, ...)  the neighbors whose side can give the states asked for, and the point to click on each
//   GoalPlacedAs                 a place to stand from which one of those clicks gives them
//
// The names are Java's, on both editions. The game turns most blocks the same way on both; what it turns otherwise is in
// `turning`, the edition seam's answer (`turning()`), which the functions here take last. None is Java's.
import pf from 'mineflayer-pathfinder';

// A compass point's step on the ground: north is toward -z, as in the game.
const WAYS = { north: { x: 0, z: -1 }, south: { x: 0, z: 1 }, east: { x: 1, z: 0 }, west: { x: -1, z: 0 } };
const OPPOSITE = { north: 'south', south: 'north', east: 'west', west: 'east', up: 'down', down: 'up' };

// mineflayer's player eye height, for a spot the bot isn't standing in yet.
export const EYE_HEIGHT = 1.62;
// How far the eye may be from the point clicked: within every edition's survival reach to the block's box.
const CLICK_REACH = 4;

// The bot may still slide a little as it clicks, so a look near the line between two ways counts as neither.
const CLEARLY = 0.1;
const between = (a, b) => Math.abs(a - b) <= CLEARLY * Math.max(a, b);

/** The compass point a look goes to, as the game rounds it, or null when it is straight up or down, or about between two. */
function compass({ x, z }) {
    if (between(Math.abs(x), Math.abs(z))) return null;
    if (Math.abs(x) > Math.abs(z)) return x > 0 ? 'east' : 'west';
    return z > 0 ? 'south' : 'north';
}
// Where the eye is over a spot, from the middle of its floor, for Bedrock's rule (see sixWay).
const NEAR = 1.5, OVER = 2;
/**
 * The way a player looks as a barrel, a piston or an observer takes it, up and down included: null when it is about
 * between two. Java goes by the look itself. Bedrock goes by where the player is (`from`, the eye from the middle of the
 * spot's floor): up or down only from within a block and a half to each side, looking down with the eye two blocks over
 * the spot's floor and up with it under that floor. From flat ground beside the spot, no such block faces up or down there.
 */
function sixWay({ look, from, turning }) {
    if (turning?.sixWayByPlace) {
        const aside = Math.max(Math.abs(from.x), Math.abs(from.z));
        const isNear = (at, line) => Math.abs(at - line) < CLEARLY;
        const over = from.y > OVER ? 'down' : from.y < 0 ? 'up' : null;
        if (aside > NEAR + CLEARLY) return compass(look);
        if (isNear(from.y, OVER) || isNear(from.y, 0) || (over && isNear(aside, NEAR))) return null;
        return over ?? compass(look);
    }
    const level = Math.max(Math.abs(look.x), Math.abs(look.z));
    if (between(Math.abs(look.y), level)) return null;
    return Math.abs(look.y) > level ? (look.y > 0 ? 'up' : 'down') : compass(look);
}
/** The way a face looks out. */
const wayOf = face => (face.y > 0 ? 'up' : face.y < 0 ? 'down' : compass(face));

// How a state comes from a click: `look`, the way the player looks; `face`, the way the clicked face looks out; `upper`,
// whether the point clicked is on the upper half of a side; `from`, where the eye is; `turning`, how this game differs.
const along = ({ look }) => compass(look);
const back = ({ look }) => OPPOSITE[compass(look)] ?? null;
const onWall = ({ face }) => (face.y === 0 ? wayOf(face) : null);
const half = ({ face, upper }) => (face.y > 0 || (face.y === 0 && !upper) ? 'bottom' : 'top');

// What the click decides for each kind of block, the first that fits. A block not here comes out one way however it is
// placed, or by a rule this table leaves out (buttons, levers, standing signs, a door's hinge).
const RULES = [
    [/_stairs$/, { facing: along, half }],
    [/_slab$/, { type: half }],
    [/_trapdoor$/, { facing: click => (click.turning?.trapdoorsByLook ? null : onWall(click)) ?? back(click), half }],
    [/_door$/, { facing: along, half: () => 'lower' }],
    [/(^|_)bed$/, { facing: along, part: () => 'foot' }],
    [/_fence_gate$/, { facing: click => (click.turning?.gatesFaceBack ? back(click) : along(click)) }],
    [/(^|_)campfire$/, { facing: along }],
    [/^(furnace|blast_furnace|smoker|chest|trapped_chest|ender_chest|lectern|loom|stonecutter|carved_pumpkin|jack_o_lantern|beehive|bee_nest|chiseled_bookshelf|repeater|comparator)$|copper_chest$|_glazed_terracotta$/, { facing: back }],
    [/^(barrel|dispenser|dropper|piston|sticky_piston)$/, { facing: click => OPPOSITE[sixWay(click)] ?? null }],
    [/^observer$/, { facing: sixWay }],
    [/_(log|wood|stem|hyphae|pillar|froglight)$|^(bamboo_block|stripped_bamboo_block|hay_block|bone_block|basalt|polished_basalt|deepslate|infested_deepslate|muddy_mangrove_roots|chain|iron_chain)$|copper_chain$/,
        { axis: ({ face }) => (face.y ? 'y' : face.x ? 'x' : 'z') }],
    [/^ladder$|(^|_)wall_(torch|sign|banner)$/, { facing: onWall }],
    [/^end_rod$|lightning_rod$/, { facing: ({ face }) => wayOf(face) }],
    [/^hopper$/, { facing: ({ face }) => (face.y ? 'down' : OPPOSITE[wayOf(face)]) }],
];
const ruleOf = name => RULES.find(([names]) => names.test(name))?.[1] ?? {};
/** Whether a click decides how a block of this name is turned. */
export const canTurn = name => Object.keys(ruleOf(name)).length > 0;
// States a block just placed has, whatever the click.
const FRESH = { open: 'false', powered: 'false', waterlogged: 'false', extended: 'false', triggered: 'false', occupied: 'false', persistent: 'true' };
// The same for some kinds of block: what inspecting one shows, and so what a model may ask for.
const FRESH_OF = [
    [/_stairs$/, { shape: 'straight' }],
    [/chest$/, { type: 'single' }],
    [/campfire$|^redstone_(wall_)?torch$/, { lit: 'true' }],
    [/furnace$|^smoker$|candle$|^redstone_lamp$|copper_bulb$/, { lit: 'false' }],
];

/** The states written after a block's name, as in `oak_stairs[facing=north,half=top]`: none is {}, and null can't be read. */
export function statesIn(blockType) {
    const written = /^[^[\]]+(?:\[([a-z0-9_:=, ]*)\])?$/.exec(blockType);
    if (!written) return null;
    const pairs = (written[1] ?? '').split(',').map(pair => pair.trim()).filter(Boolean).map(pair => pair.split('=').map(part => part.trim()));
    return pairs.every(pair => pair.length === 2 && pair[0] && pair[1]) ? Object.fromEntries(pairs) : null;
}

/** The states a click gives a block of this name, those the click decides. */
export function comesOut(name, click) {
    return Object.fromEntries(Object.entries(ruleOf(name)).map(([key, from]) => [key, from(click)]));
}

const isFresh = (name, key, value) => (FRESH_OF.find(([names, states]) => names.test(name) && key in states)?.[1] ?? FRESH)[key] === String(value);
/** The states asked for that the click has to give: the rest a block just placed has anyway. */
const byClick = (name, wanted) => Object.entries(wanted).filter(([key, value]) => key in ruleOf(name) || !isFresh(name, key, value));
/**
 * The states asked for that say how the block is to be placed. Those it has anyway as it is placed are left out: they
 * change later (a door is opened, a furnace burns, a stair meets another), and it is still the block asked for.
 */
export const placedStates = (name, wanted) => Object.fromEntries(byClick(name, wanted));
const gives = (name, wanted, click) => {
    const states = comesOut(name, click);
    return byClick(name, wanted).every(([key, value]) => states[key] === String(value));
};

// The looks a player may have: enough of them that every way a block can come out is among them.
const STEPS = [-1, -0.4, 0, 0.4, 1];
const LOOKS = STEPS.flatMap(x => STEPS.flatMap(y => STEPS.map(z => ({ x, y, z })))).filter(({ x, y, z }) => x || y || z);
const FACES = [[0, 1, 0], [0, -1, 0], [1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1]].map(([x, y, z]) => ({ x, y, z }));
const turnedTo = (face, look) => face.x * look.x + face.y * look.y + face.z * look.z < 0;
const FROM = 2.7; // blocks: the eye that far back along the look is over a spot as a player who stands higher is
/** Whether some look at this face gives the states asked for. */
const canGive = (name, wanted, face, turning) => LOOKS.some(look => turnedTo(face, look)
    && [true, false].some(upper => gives(name, wanted, { look, face, upper, turning, from: { x: -look.x * FROM, y: -look.y * FROM, z: -look.z * FROM } })));

/**
 * The states asked for that no click gives a block of this name: a door's hinge, both halves of a slab at once.
 * @param {string} name - the block's name, as Java has it
 * @param {Object<string, string>} wanted
 * @returns {string[]} as "hinge=left"; none when each can be had
 */
export function unsettable(name, wanted) {
    return byClick(name, wanted).filter(([key, value]) => !FACES.some(face => canGive(name, { [key]: value }, face))).map(([key, value]) => `${key}=${value}`);
}

/** Whether the block goes by the click in any of the states asked for. */
export const isTurned = (name, wanted) => byClick(name, wanted).length > 0;

/**
 * The point on a block's face the bot clicks, from where the half comes: the middle of the face, or on a side
 * a quarter of a block up or down from it for a top or bottom half. The same point mineflayer's placing
 * looks at and clicks.
 * @param {{x:number,y:number,z:number}} blockPos - the block clicked
 * @param {{x:number,y:number,z:number}} face - the step out of it, through the face clicked
 * @param {'top'|'bottom'} [part]
 */
export function clickPoint(blockPos, face, part) {
    let dy = 0.5 + face.y * 0.5;
    if (face.y === 0 && part === 'top') dy += 0.25;
    if (face.y === 0 && part === 'bottom') dy -= 0.25;
    return { x: blockPos.x + 0.5 + face.x * 0.5, y: blockPos.y + dy, z: blockPos.z + 0.5 + face.z * 0.5 };
}

/** The half a click on a side is for, of the states asked for. */
export const halfOf = wanted => wanted.half ?? wanted.type;

/** The bot's eye, where it stands now. */
export function eyeOf(bot) {
    const p = bot.entity.position;
    return { x: p.x, y: p.y + (bot.entity.eyeHeight ?? EYE_HEIGHT), z: p.z };
}

/**
 * The sides of the spot whose neighbor can be clicked for the states asked for, from somewhere.
 * @param {string} name - the block's name, as Java has it
 * @param {Object<string, string>} wanted
 * @param {{x:number,y:number,z:number}} target - the cell the block goes in
 * @param {{x:number,y:number,z:number}[]} dirs - the steps from it to the neighbors to choose from
 * @param {object} [turning] - how this game turns blocks otherwise than Java (the edition seam)
 * @returns {{d: object, face: object, point: object, spot: object, turning: object}[]} for clickGives and GoalPlacedAs
 */
export function sidesFor(name, wanted, target, dirs, turning) {
    const spot = { x: target.x + 0.5, y: target.y, z: target.z + 0.5 };
    return dirs.map(d => ({ d, face: { x: -d.x || 0, y: -d.y || 0, z: -d.z || 0 } }))
        .filter(({ face }) => canGive(name, wanted, face, turning))
        .map(({ d, face }) => ({ d, face, spot, turning, point: clickPoint({ x: target.x + d.x, y: target.y + d.y, z: target.z + d.z }, face, halfOf(wanted)) }));
}

/** The sides such a block can be built off, in words: "the east or west". */
export function sidesInWords(name, wanted) {
    const sides = FACES.filter(face => canGive(name, wanted, face)).map(face => ({ up: 'below', down: 'above' })[wayOf(face)] ?? `to the ${OPPOSITE[wayOf(face)]}`);
    return sides.length > 1 ? `${sides.slice(0, -1).join(', ')} or ${sides.at(-1)}` : sides[0] ?? 'nowhere';
}

/**
 * Whether from `eye` the bot can click a side and have the block come out as asked: the look gives it, the face
 * is turned toward the eye, and the point is within reach.
 */
export function clickGives(name, wanted, eye, { point, face, spot, turning }) {
    const look = { x: point.x - eye.x, y: point.y - eye.y, z: point.z - eye.z };
    return turnedTo(face, look) && Math.hypot(look.x, look.y, look.z) <= CLICK_REACH
        && gives(name, wanted, { look, face, upper: face.y === 0 && point.y - Math.floor(point.y) > 0.5, turning, from: spot && { x: eye.x - spot.x, y: eye.y - spot.y, z: eye.z - spot.z } });
}

const STANDS = [[0.5, 0.5], [0.2, 0.2], [0.2, 0.8], [0.8, 0.2], [0.8, 0.8]]; // in a cell

/**
 * A place to stand from which one of `sides` can be clicked with the block coming out as asked: two blocks from
 * the spot on the side the player would stand for a block turned by their look, or near it. The bot's body must
 * stay out of the spot itself.
 */
export class GoalPlacedAs extends pf.goals.GoalNear {
    /**
     * @param {string} name - the block's name, as Java has it
     * @param {Object<string, string>} wanted
     * @param {{x:number,y:number,z:number}} target - the cell the block goes in
     * @param {{point:object, face:object}[]} sides - from sidesFor
     */
    constructor(name, wanted, target, sides) {
        // The compass points the player may look to for it. With only one, they stand on the far side of the spot from it.
        const upper = halfOf(wanted) === 'top';
        const ways = Object.values(WAYS).filter(way => sides.some(({ face, turning }) => {
            const look = { ...way, y: -0.4 };
            return turnedTo(face, look) && gives(name, wanted, { look, face, upper, turning, from: { x: -2 * way.x, y: 1, z: -2 * way.z } });
        }));
        const way = ways.length === 1 ? ways[0] : { x: 0, z: 0 };
        super(target.x - 2 * way.x, target.y, target.z - 2 * way.z, 1);
        Object.assign(this, { name, wanted, target, sides });
    }

    isEnd(node) {
        if (node.x === this.target.x && node.z === this.target.z && node.y >= this.target.y - 1 && node.y <= this.target.y) return false;
        // A walk ends somewhere in the cell, not at its middle, so the click has to do from all of it.
        return this.sides.some(side => STANDS.every(([dx, dz]) => clickGives(this.name, this.wanted, { x: node.x + dx, y: node.y + EYE_HEIGHT, z: node.z + dz }, side)));
    }
}
