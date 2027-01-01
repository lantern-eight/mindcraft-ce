// SPDX-License-Identifier: CC0-1.0
// Good-neighbor rules, as a module of the agent (docs/framework.md).
//
// Each rule is its own switch under `good_neighbor`, and needs nothing else from this fork to be on:
//   - `protect_builds`: the bot doesn't break what other players built, nor what it built itself to stay
//     (protect.js says what counts, placing.js which of its own blocks are to stay);
//   - `protect_players` and `protect_animals`: the bot doesn't attack other players, nor mobs that are
//     plainly someone's (mobs.js; pens.js says which animals are fenced in);
//   - `protect_chests`: on its own idea the bot takes from and puts into only the chests that are its to use.
//     Whose a chest is comes from chest sorting's chest book (src/agent/storage/), so this one does nothing
//     with chest sorting off;
//   - `break_out`: held in on every side, the bot may break its way out through anyone's blocks (asked by stuck
//     recovery, which finds out that it is).
//   - `close_gates`: a gate, door or trapdoor the bot opens is shut behind it (gates.js), on a walk by the
//     walk's own step, otherwise once the bot is through it, by the mode `door_closing`. That mode, Mindcraft-CE's
//     name, is the switch a profile has for one bot.
// With any of the first three on, lava, fire and TNT are kept away from what that rule protects (hazards.js).
// Where each is enforced is enforce.js.
//
// What the rules read of the world:
//   - with fair play on, the world as the bot knows it (what it sees and remembers); with fair play off, or
//     seeing all around, the world as stock Mindcraft reads it;
//   - with world memory on, a block the bot saw someone put up is protected whatever it is made of, and
//     the bot's own blocks are known across restarts, with the player each kept block was built for; without
//     it, only what it placed this session is its own, and its kept blocks are its own build.
import Vec3 from 'vec3';
import { defineModule, runAlone } from '../framework/index.js';
import { BLOCK_OWNER, PLACEMENT_KIND, WORLD_MEMORY } from '../memory/points.js';
import { partnerOffset } from '../memory/kinds.js';
import { PERCEPTION, SIGHT_RULES } from '../perception/points.js';
import { fairLegsOf } from '../legs/points.js';
import { goodNeighborRules } from './rules.js';
import { editionOf } from '../edition/index.js';
import { watchLeads } from '../told_once/index.js';
import { compileArea, createProtector } from './protect.js';
import { createGrants, takeGrants } from './grants.js';
import { installAreas } from './areas.js';
import { scopeOf } from '../scope/scope.js';
import { guardAttacks, guardBot, guardChests, guardGates, guardHazards, guardShots, guardSweeps, refusalError, shutBehind } from './enforce.js';
import { createGateCloser } from './gates.js';
import { createHazardRule } from './hazards.js';
import { createMobRule } from './mobs.js';
import { onGroundSoon, sweepsOver } from './sweep.js';
import { createPenJudge } from './pens.js';
import { createHuntLeave, takeHuntLeave } from './hunt_leave.js';
import { chestRefusal } from '../library/chest_rule.js';
import { MOB_RULE } from '../library/points.js';
import { PROTECTOR } from './points.js';
import { COMMANDS } from '../commands/points.js';
import { MODES } from '../tick/points.js';
import * as mc from '../../utils/mcdata.js';
import * as world from '../library/world.js';
import { markTemporary, notePathfinderPlacing, placementKind } from './placing.js';
import { takeNamedBlock } from './named_block.js';
import { actionContext } from '../action_context.js';
import { askerOf } from '../turn/asker.js';
import { isAlive } from '../library/alive.js';

const SWEEP_LOOK = 6;   // how far round the bot someone beside a mob it hits is looked for: past what a blow reaches
const SIGHT_RANGE = 32; // how far a cell is checked for being in view right now; farther ones come from memory

export const goodNeighbor = defineModule({
    name: 'good_neighbor',
    about: 'The bot does not break what other players built, nor attack them or their animals',
    enabled: config => {
        const rules = goodNeighborRules(config);
        return rules.protect_builds === true || rules.protect_players === true || rules.protect_animals === true
            || rules.protect_chests === true || rules.close_gates === true;
    },
    // What the settings mean as rules, which fair play's policy reads too, and how a tree is told from what somebody
    // built of its logs, which a building is looked over by before it is saved.
    shares: ['rules.js', 'trees.js'],
    settings: ['good_neighbor', 'fair_play'],
    setup,
});

/**
 * Sets good-neighbor rules up on an agent by hand: a test, a live scene, a host of its own.
 * @param {object} agent - the agent, once it has a bot
 * @param {object} [options]
 * @param {object} [options.config] - the settings to go by
 * @param {string} [options.areasDir] - where the protected areas players mark are kept
 * @returns {{protector: object|null, grants: object|null, mobRule: object|null, stop: () => void}|null} null
 *   when every rule is off
 */
export const installGoodNeighbor = (agent, options) => runAlone(goodNeighbor, agent, options);

function setup(ctx) {
    const { bot } = ctx;
    const rules = goodNeighborRules(ctx.config);
    const edition = () => editionOf(bot.registry);
    const javaName = name => (bot.registry ? edition().javaNameOf(bot.registry, name) : name);

    // What the bot knows at a cell. Under fair play it is what it sees or remembers; a cell it knows
    // nothing of is unknown, never read from the world.
    const sightLimited = () => { const rules = ctx.ask(SIGHT_RULES); return Boolean(rules) && rules.sight !== 'all'; };
    const blockAt = (x, y, z) => {
        if (!sightLimited()) return bot.blockAt?.(new Vec3(x, y, z)) ?? null;
        const legs = fairLegsOf(bot);
        if (legs) {
            // Not what fair legs only take a cell to be for planning (ground guessed to go on behind a face the
            // bot saw, kept until the cell is seen): that is a guess, not something the bot knows is there. Ground
            // guessed behind the wall of a room the bot had looked at stayed bedrock after the room was gone, under
            // the leaves of a tree that grew there, and the tree, touching bedrock, was taken for someone's build.
            const block = legs.believed(x, y, z);
            return block?.unseen || block?.inferred ? null : block;
        }
        return ctx.ask(PERCEPTION)?.believedAt(x, y, z, SIGHT_RANGE) ?? null;
    };

    const builds = rules.protect_builds === true, mobs = rules.protect_players === true || rules.protect_animals === true;
    const buildRule = builds ? setupBuildRule(ctx, rules, { blockAt, javaName, edition }) : null;
    const mobRule = mobs ? setupMobRule(ctx, rules, { blockAt, javaName, edition }) : null;

    // Chests: what the bot moves in and out of one follows whose it is. Chest sorting knows whose (its chest
    // book) and answers the CHEST_RULE slot (library/chest_rule.js); with it off there is no rule, and nothing is
    // refused.
    if (rules.protect_chests === true) guardChests(ctx, { refusal: (block, way) => chestRefusal(bot, block, way) });
    // Gates, doors and trapdoors: the ones the bot opens are shut behind it.
    if (rules.close_gates === true) setupGates(ctx, { blockAt, javaName, edition });
    if (!builds && !mobs) return { protector: null, grants: null, mobRule: null, stop: ctx.stop };

    // Lava, fire and TNT, kept from the blocks the build rule protects and the players and mobs the other does.
    const reach = 32; // past the farthest any hazard is kept from someone
    const spared = () => world.getNearbyEntities(bot, reach)
        .filter(entity => entity !== bot.entity && entity.id !== bot.entity?.id)
        .map(entity => ({ position: entity.position, who: mobRule.refusal(entity)?.who }))
        .filter(other => other.who);
    guardHazards(ctx, createHazardRule({
        blockAt, javaName,
        refusalOf: buildRule ? block => buildRule.protector.refusal(block) : null,
        others: mobRule ? spared : () => [],
    }));
    return {
        protector: buildRule?.protector ?? null,
        grants: buildRule?.grants ?? null,
        mobRule,
        stop: ctx.stop,
    };
}

// Whether a gate's state reads open: Java gives `open` as true or false, Bedrock's `open_bit` as 1 or 0 under
// the name `open` (the edition seam's builder names).
const OPEN = new Set([true, 'true', 1, '1']);

/**
 * Has the bot shut the gates, doors and trapdoors it opens: on a walk by the walk's own step, otherwise from
 * where it stands once it is through, by the mode `door_closing` (Mindcraft-CE's name and place in the list,
 * without CE's going round shutting ones others left open). The mode is the switch: off, the bot shuts nothing.
 * A bot with no modes (a test's) has the walk's steps alone.
 */
function setupGates(ctx, { blockAt, javaName, edition }) {
    const { bot, agent } = ctx;
    const closer = gateCloser(bot, { blockAt, javaName, edition });
    const mode = agent?.bot?.modes ? {
        name: 'door_closing',
        description: 'Shut the doors, gates and trapdoors you open behind you once through them.',
        interrupts: ['all'], // it interrupts nothing: a door is shut in passing, with one click, while the action goes on
        on: true,
        active: false,
        update: () => shutBehind(bot, closer, ({ x, y, z }) => bot.blockAt?.(new Vec3(x, y, z)) ?? null),
    } : null;
    if (mode) ctx.register(MODES, mode, { after: 'elbow_room' });
    guardGates(ctx, closer, { shutting: () => mode?.on ?? true });
    return closer;
}

/** The gate closer for a bot, reading gates as the bot knows them and what stands in one as it sees it. */
export function gateCloser(bot, { blockAt, javaName, edition }) {
    const stateOf = block => {
        if (!block?.name) return null;
        let open = null, half;
        try {
            const props = typeof block.getProperties === 'function' && bot.registry ? edition().builderProps(block) : null;
            if (props && 'open' in props) open = OPEN.has(props.open);
            if (props?.half) half = String(props.half);
        } catch { /* a block whose state can't be read is left as unknown */ }
        return { name: javaName(block.name), open, half };
    };
    const read = ({ x, y, z }) => stateOf(blockAt(x, y, z));
    // A player or a mob standing in the gate's cell, or with its feet a block under it (a door's upper half): a
    // gate isn't shut on someone walking through behind the bot. An item, an orb or an arrow lying there is no
    // one, and doesn't hold the gate open.
    const occupied = ({ x, y, z }) => world.getNearbyEntities(bot, 8).some(entity => entity !== bot.entity
        && entity.id !== bot.entity?.id && entity.position && isAlive(bot, entity)
        && Math.floor(entity.position.x) === x && Math.floor(entity.position.z) === z
        && entity.position.y >= y - 1 && entity.position.y < y + 2);
    return createGateCloser({ read, readBlock: stateOf, occupied });
}

// What a bot was given and has placed, for as long as it is in the game: a player's leave stands when the rules are set up
// afresh because a setting changed. `grants`: the blocks a player let it break (grants.js). `leave`: the animals a player
// let it hunt (hunt_leave.js). `placed`: the blocks it set down itself.
const given = new WeakMap();
function givenTo(bot) {
    if (!given.has(bot)) given.set(bot, { grants: createGrants(), leave: createHuntLeave(), placed: new Map() });
    return given.get(bot);
}

/**
 * The rule for players and mobs: every attack of the bot's goes through it, the skills that pick a target can
 * ask it, and a player can give leave to hunt in a pen.
 */
function setupMobRule(ctx, rules, { blockAt, javaName, edition }) {
    const { bot } = ctx;
    // A cell as the pen test reads it: the block's name, and whether it stops a body.
    const readBody = (x, y, z) => {
        const block = blockAt(x, y, z);
        if (!block?.name) return null;
        const box = block.boundingBox ?? bot.registry?.blocksByName?.[block.name]?.boundingBox;
        return { name: javaName(block.name), solid: box === 'block' };
    };
    const pens = createPenJudge({ read: readBody });
    // Which mobs are on a lead the server may say only once, so those it has said already count too (told_once/).
    let leads = null;
    ctx.at('plugins', () => { if (bot.registry && !leads) leads = watchLeads(bot); });
    ctx.own(() => leads?.stop());
    // What a name tag says, as mineflayer reads it on either edition. A mob without one has none to read.
    const nameTagOf = entity => {
        try { return String(entity.getCustomName?.() ?? '').trim() || null; }
        catch { return null; }
    };
    const { leave } = givenTo(bot);
    const rule = createMobRule({
        rules: { players: rules.protect_players === true, animals: rules.protect_animals === true },
        // Hostile by what it is (a zombie), or a neutral mob showing its own anger: not an animal the bot went for.
        // Mindcraft-CE remembers each mob the bot attacks as provoked for a while (library/mobs.js noteAggro), and
        // its isHostile counts that, so a fenced-in cow the bot hunts on leave would pass as hostile, its hits
        // would use none of the leave, and the leave would go on to the next cow in the pen.
        isHostile: entity => mc.isHostile(entity) && !mc.isHarmless(entity)
            && (!mc.isNeutral(entity) || (Boolean(bot.registry) && edition().isAngered(bot.registry, entity))),
        isBaby: entity => Boolean(bot.registry) && edition().isBaby(entity, bot.registry),
        isTamed: entity => Boolean(bot.registry) && edition().isTamed(bot.registry, entity),
        nameTagOf,
        onLead: entity => Boolean(leads?.held(entity)),
        penned: entity => pens.penned(entity),
        isCalm: entity => mc.isNeutral(entity) && !mc.isHostile(entity),
        leave,
    });
    guardAttacks(ctx, rule);
    // A sword's blow reaches past its target: who stands beside it is spared by how the blow is struck.
    guardSweeps(ctx, { sweeps: target => sweepsOver({
        me: bot.entity, target, sweep: bot.registry ? edition().sweepOf(bot.heldItem?.name) : null,
        others: () => world.getNearbyEntities(bot, SWEEP_LOOK), spare: rule.bystander,
    }), grounded: () => onGroundSoon(bot.entity, (x, y, z) => {
        const block = blockAt(x, y, z);
        return !block || block.boundingBox === 'block'; // what it hasn't seen may be ground
    }) });
    // An arrow is a hit too, on whatever it meets first on its way: as far as the bot knows, a cell it hasn't
    // seen is open.
    guardShots(ctx, rule, {
        entitiesNear: () => world.getNearbyEntities(bot, 96),
        solidAt: (x, y, z) => blockAt(x, y, z)?.boundingBox === 'block',
    });
    // The skills and modes that pick their own target ask it first (library/mob_rule.js).
    ctx.provide(MOB_RULE, rule);
    // With players never attacked, the command for it is only a way to be refused.
    if (rules.protect_players === true) ctx.register(COMMANDS, { name: '!attackPlayer' }, { withhold: true });
    // A player gives leave to hunt in chat, in their own words: `!allowHunt cow 2`. Never the model, never another bot.
    takeHuntLeave(ctx, { leave });
    const what = [rules.protect_players === true && 'other players', rules.protect_animals === true && 'other players\' animals'].filter(Boolean).join(' and ');
    console.log(`[good neighbor] Never attacking ${what}.`);
    return rule;
}

/**
 * The protection rule for blocks: the pathfinder and the bot's own dig leave other players' builds alone, and
 * a player can grant a block.
 */
function setupBuildRule(ctx, rules, { blockAt, javaName, edition }) {
    const { agent, bot } = ctx;

    // The areas from the settings. One that can't be read is said once and left out, not guessed at.
    const fixed = [];
    for (const area of rules.protected_areas ?? []) {
        const compiled = compileArea(area);
        if (compiled) fixed.push(compiled);
        else console.warn(`[good neighbor] A protected area needs a name and either min and max corners or x, z and radius: ${JSON.stringify(area)}`);
    }
    // With those, the areas players mark in chat (`!protectArea`), kept per world; routes go round both kinds.
    const areas = installAreas(ctx, {
        fixed, baseDir: ctx.options.areasDir ?? `./bots/${agent.name}/neighbor`,
        scope: () => scopeOf(bot, ctx.config),
    });

    const leavesPersist = stateId => Boolean(bot.registry) && edition().leavesPersist(bot.registry, stateId);
    const read = (x, y, z) => {
        const block = blockAt(x, y, z);
        if (!block?.name) return null;
        const name = javaName(block.name);
        const live = block.stateId != null && block.rememberedAt === undefined;
        return { name, placedLeaves: name.endsWith('_leaves') && live ? leavesPersist(block.stateId) : null };
    };

    const otherHalfAt = (x, y, z) => {
        const block = blockAt(x, y, z);
        if (!/(^|_)(bed|door)$/.test(block?.name ?? '')) return null;
        let state = null;
        try { state = block.getProperties?.() ?? null; } catch { /* a block whose state can't be read is taken by its own cell alone */ }
        const to = partnerOffset(block.name, state);
        return to && { x: x + to.x, y: y + to.y, z: z + to.z };
    };

    // What the bot placed this session, for when world memory is off (or hasn't caught up yet): the cell, what
    // it put there, whether to keep it (placing.js), the player it built it for, when that is plain, and the action
    // that placed it, which may rework it while it runs. A block it placed is its own only while that block is still there; once the cell holds
    // something else, someone else put it there, and it isn't the bot's to break.
    const { placed, grants } = givenTo(bot);
    askerOf(agent); // who is being answered is kept from the first ask on
    const cellKey = p => `${Math.floor(p.x)},${Math.floor(p.y)},${Math.floor(p.z)}`;
    const onPlaced = (oldBlock, newBlock) => {
        const p = (newBlock ?? oldBlock)?.position;
        if (!p) return;
        const asker = askerOf(agent).soleAsker();
        placed.set(cellKey(p), {
            name: newBlock?.name ? javaName(newBlock.name) : null,
            kind: placementKind(bot, newBlock ?? oldBlock),
            action: actionContext(bot)?.id ?? null,
            owner: asker.asked ? asker.by : null,
        });
    };
    // Of what it placed before the rule was last off, only what still stands is its own.
    for (const [key, { name }] of placed) {
        const there = read(...key.split(',').map(Number))?.name;
        if (there && there !== name) placed.delete(key);
    }
    // A grant is used up once its block is broken.
    const onDug = block => {
        if (!block?.position) return;
        placed.delete(cellKey(block.position));
        grants.use(Math.floor(block.position.x), Math.floor(block.position.y), Math.floor(block.position.z));
    };
    const onUpdate = (oldBlock, newBlock) => {
        const p = newBlock?.position;
        if (!p || placed.size === 0) return;
        const key = cellKey(p);
        // By Java's names, so a Bedrock furnace the bot placed is still its own while it burns (`lit_furnace`).
        if (placed.has(key) && placed.get(key).name !== javaName(newBlock.name)) placed.delete(key);
    };
    // mineflayer's digging plugin removes every 'diggingCompleted' listener when the bot dies; put this one back.
    const onDeath = () => queueMicrotask(() => { bot.off('diggingCompleted', onDug); bot.on('diggingCompleted', onDug); });

    // The action a walk is for. The pathfinder plans and digs from its own loop, outside every action, so the
    // action that set its goal is the one a route works for: it may dig through what that action built (a hut
    // it built round itself, say), as the action itself may, while it still runs.
    let goalAction = null;
    const onGoal = goal => { goalAction = goal ? actionContext(bot)?.id ?? null : null; };
    const onGoalReached = () => { goalAction = null; };
    // A stand-in for a bot that tells of nothing has nothing to listen to.
    if (typeof bot.on === 'function') {
        ctx.listen(bot, 'blockPlaced', onPlaced);
        ctx.listen(bot, 'diggingCompleted', onDug);
        ctx.listen(bot, 'blockUpdate', onUpdate);
        ctx.listen(bot, 'death', onDeath);
        ctx.listen(bot, 'goal_updated', onGoal);
        ctx.listen(bot, 'goal_reached', onGoalReached);
    }
    const stillRunning = id => !agent.actions || agent.actions.owner?.id === id;
    const currentAction = () => actionContext(bot)?.id ?? (goalAction != null && stillRunning(goalAction) ? goalAction : null);

    const protector = createProtector({
        read, javaName, areas: areas.all, leavesPersist,
        tagOf: (x, y, z) => ctx.ask(WORLD_MEMORY)?.tagOf(x, y, z) ?? null,
        ownerOf: (x, y, z) => ctx.ask(WORLD_MEMORY)?.ownerOf(x, y, z) ?? null,
        placedNow: (x, y, z) => placed.get(`${x},${y},${z}`) ?? null,
        otherHalfAt,
        currentAction,
        dimension: () => bot.game?.dimension ?? 'overworld',
        grantsAt: (x, y, z) => grants.grantsAt(x, y, z),
    });
    guardBot(ctx, protector, takeNamedBlock(ctx));
    // What another module asks of the rule: whether a block is someone's, and a say in it (farming's fields).
    ctx.provide(PROTECTOR, {
        refusal: block => protector.refusal(block),
        words: block => { const reason = protector.refusal(block); return reason ? refusalError(block, reason).message : null; },
        whose: ({ x, y, z }) => protector.whose(Math.floor(x), Math.floor(y), Math.floor(z)),
        temporary: cell => markTemporary(bot, cell),
        permit: fn => protector.permit(fn),
        breaksOut: () => rules.break_out === true,
    });
    // What world memory asks of the rules: whether a remembered block in the way is someone's, and whether a
    // block the bot just placed is to stay or to take down again.
    ctx.provide(BLOCK_OWNER, cell => protector.refusal({ name: cell.name, position: cell, rememberedAt: 0 }) ?? null);
    ctx.provide(PLACEMENT_KIND, block => placementKind(bot, block));
    // The cells the pathfinder sets out to fill, noted as it asks: its blocks are its to take down (placing.js).
    notePathfinderPlacing(ctx);
    // A player grants in chat, in their own words: `!allowBreak x y z`. Never the model, never another bot.
    takeGrants(ctx, { grants, ownersKnown: () => Boolean(ctx.ask(WORLD_MEMORY)) });
    console.log(`[good neighbor] Protecting other players' builds and the bot's own${areas.all().length ? `, and ${areas.all().length} protected area(s)` : ''}.`);
    return { protector, grants };
}
