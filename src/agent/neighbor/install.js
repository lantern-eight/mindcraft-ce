// SPDX-License-Identifier: CC0-1.0
// Turns good-neighbor rules on for an agent. Called once from agent.js.
//
// Each rule is its own switch under `good_neighbor`, and needs nothing else from this fork to be on:
//   - `protect_builds`: the bot doesn't break what other players built, nor what it built itself to stay
//     (protect.js says what counts, placing.js which of its own blocks are to stay);
//   - `protect_players` and `protect_animals`: the bot doesn't attack other players, nor mobs that are
//     plainly someone's (mobs.js; pens.js says which animals are fenced in);
//   - `protect_chests`: on its own idea the bot takes from and puts into only the chests that are its to use.
//     Whose a chest is comes from chest sorting's chest book (src/agent/storage/), so this one does nothing
//     with chest sorting off;
//   - `close_gates`: a gate or door the bot opens to walk through is shut behind it (gates.js).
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
import settings from '../settings.js';
import { goodNeighborRules } from './rules.js';
import { editionOf } from '../edition/index.js';
import { compileArea, createProtector } from './protect.js';
import { createGrants, grantListener } from './grants.js';
import { installAreas } from './areas.js';
import { scopeOf } from '../scope/scope.js';
import convoManager from '../conversation.js';
import { guardAttacks, guardBot, guardChests, guardGates, guardHazards, guardShots, oncePluginsLoad } from './enforce.js';
import { createGateCloser } from './gates.js';
import { createHazardRule } from './hazards.js';
import { createMobRule } from './mobs.js';
import { createPenJudge } from './pens.js';
import { createHuntLeave, huntLeaveListener } from './hunt_leave.js';
import { setMobRule } from '../library/mob_rule.js';
import { chestRefusal } from '../library/chest_rule.js';
import { blacklistCommands } from '../commands/index.js';
import * as mc from '../../utils/mcdata.js';
import * as world from '../library/world.js';
import { notePathfinderPlacing, placementKind } from './placing.js';
import { actionContext } from '../action_context.js';
import { isAlive } from '../library/alive.js';

const SIGHT_RANGE = 32; // how far a cell is checked for being in view right now; farther ones come from memory

/**
 * @param {object} agent - the agent, once it has a bot
 * @param {object} [options]
 * @param {object} [options.config] - the settings to go by
 * @param {(names: string[]) => void} [options.blockCommands] - takes commands away from the model
 * @param {string} [options.areasDir] - where the protected areas players mark are kept
 * @returns {{protector: object|null, grants: object|null, mobRule: object|null, stop: () => void}|null} null
 *   when every rule is off
 */
export function installGoodNeighbor(agent, { config = settings, blockCommands = blacklistCommands, areasDir = null } = {}) {
    const rules = goodNeighborRules(config);
    const builds = rules.protect_builds === true, mobs = rules.protect_players === true || rules.protect_animals === true;
    const chests = rules.protect_chests === true, gates = rules.close_gates === true;
    if (!builds && !mobs && !chests && !gates) return null;
    const bot = agent.bot;
    const edition = () => editionOf(bot.registry);
    const javaName = name => (bot.registry ? edition().javaNameOf(bot.registry, name) : name);

    // What the bot knows at a cell. Under fair play it is what it sees or remembers; a cell it knows
    // nothing of is unknown, never read from the world.
    const fair = () => agent.fairPlay && agent.fairPlay.policy?.sight !== 'all' ? agent.fairPlay : null;
    const blockAt = (x, y, z) => {
        const fp = fair();
        if (!fp) return bot.blockAt?.(new Vec3(x, y, z)) ?? null;
        if (fp.legs) {
            // Not what fair legs only take a cell to be for planning (ground guessed to go on behind a face the
            // bot saw, kept until the cell is seen): that is a guess, not something the bot knows is there. Ground
            // guessed behind the wall of a room the bot had looked at stayed bedrock after the room was gone, under
            // the leaves of a tree that grew there, and the tree, touching bedrock, was taken for someone's build.
            const block = fp.legs.believed(x, y, z);
            return block?.unseen || block?.inferred ? null : block;
        }
        return fp.perception?.believedAt(x, y, z, SIGHT_RANGE) ?? null;
    };

    const parts = [];
    const buildRule = builds ? installBuildRule(agent, rules, { blockAt, javaName, edition, config, areasDir }) : null;
    if (buildRule) parts.push(buildRule);
    const mobRule = mobs ? installMobRule(agent, rules, { blockAt, javaName, edition, blockCommands }) : null;
    if (mobRule) parts.push(mobRule);

    // Chests: what the bot moves in and out of one follows whose it is. Chest sorting knows whose (its chest
    // book) and hands the rule over through library/chest_rule.js; with it off there is no rule, and nothing is
    // refused.
    if (chests) parts.push({ stop: guardChests(bot, { refusal: (block, way) => chestRefusal(bot, block, way) }) });
    // Gates and doors: the ones the bot opens on a walk are shut behind it.
    if (gates) parts.push({ stop: guardGates(bot, gateCloser(bot, { blockAt, javaName, edition })) });
    if (!builds && !mobs) return { protector: null, grants: null, mobRule: null, stop() { for (const part of parts) part.stop(); } };

    // Lava, fire and TNT, kept from the blocks the build rule protects and the players and mobs the other does.
    const reach = 32; // past the farthest any hazard is kept from someone
    const spared = () => world.getNearbyEntities(bot, reach)
        .filter(entity => entity !== bot.entity && entity.id !== bot.entity?.id)
        .map(entity => ({ position: entity.position, who: mobRule.rule.refusal(entity)?.who }))
        .filter(other => other.who);
    const hazards = createHazardRule({
        blockAt, javaName,
        refusalOf: buildRule ? block => buildRule.protector.refusal(block) : null,
        others: mobRule ? spared : () => [],
    });
    parts.push({ stop: guardHazards(bot, hazards) });
    return {
        protector: buildRule?.protector ?? null,
        grants: buildRule?.grants ?? null,
        mobRule: mobRule?.rule ?? null,
        stop() { for (const part of parts) part.stop(); },
    };
}

// Whether a gate's state reads open: Java gives `open` as true or false, Bedrock's `open_bit` as 1 or 0 under
// the name `open` (the edition seam's builder names).
const OPEN = new Set([true, 'true', 1, '1']);

/** The gate closer for a bot, reading gates as the bot knows them and what stands in one as it sees it. */
export function gateCloser(bot, { blockAt, javaName, edition }) {
    const read = ({ x, y, z }) => {
        const block = blockAt(x, y, z);
        if (!block?.name) return null;
        let open = null;
        try {
            const props = typeof block.getProperties === 'function' && bot.registry ? edition().builderProps(block) : null;
            if (props && 'open' in props) open = OPEN.has(props.open);
        } catch { /* a block whose state can't be read is left as unknown */ }
        return { name: javaName(block.name), open };
    };
    // A player or a mob standing in the gate's cell, or with its feet a block under it (a door's upper half): a
    // gate isn't shut on someone walking through behind the bot. An item, an orb or an arrow lying there is no
    // one, and doesn't hold the gate open.
    const occupied = ({ x, y, z }) => world.getNearbyEntities(bot, 8).some(entity => entity !== bot.entity
        && entity.id !== bot.entity?.id && entity.position && isAlive(bot, entity)
        && Math.floor(entity.position.x) === x && Math.floor(entity.position.z) === z
        && entity.position.y >= y - 1 && entity.position.y < y + 2);
    return createGateCloser({ read, occupied });
}

/**
 * The rule for players and mobs: every attack of the bot's goes through it, the skills that pick a target can
 * ask it, and a player can give leave to hunt in a pen.
 */
function installMobRule(agent, rules, { blockAt, javaName, edition, blockCommands }) {
    const bot = agent.bot;
    // A cell as the pen test reads it: the block's name, and whether it stops a body.
    const readBody = (x, y, z) => {
        const block = blockAt(x, y, z);
        if (!block?.name) return null;
        const box = block.boundingBox ?? bot.registry?.blocksByName?.[block.name]?.boundingBox;
        return { name: javaName(block.name), solid: box === 'block' };
    };
    const pens = createPenJudge({ read: readBody });
    // Which mobs are on a lead is listened for where the game says it by packet, so from the first one sent.
    let leads = null;
    const cancelLeads = oncePluginsLoad(bot, () => { leads = edition().leadWatch(bot); }, () => Boolean(bot.registry));
    // What a name tag says, as mineflayer reads it on either edition. A mob without one has none to read.
    const nameTagOf = entity => {
        try { return String(entity.getCustomName?.() ?? '').trim() || null; }
        catch { return null; }
    };
    const leave = createHuntLeave();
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
        leave,
    });
    const unguardHits = guardAttacks(bot, rule);
    // An arrow is a hit too, on whatever it meets first on its way: as far as the bot knows, a cell it hasn't
    // seen is open.
    const unguardShots = guardShots(bot, rule, {
        entitiesNear: () => world.getNearbyEntities(bot, 96),
        solidAt: (x, y, z) => blockAt(x, y, z)?.boundingBox === 'block',
    });
    const unguard = () => { unguardHits(); unguardShots(); };
    setMobRule(bot, rule);
    // With players never attacked, the command for it is only a way to be refused.
    if (rules.protect_players === true) blockCommands(['!attackPlayer']);
    // A player gives leave to hunt in chat, in their own words: `!allowHunt cow 2`. Never the model, never another bot.
    const listener = huntLeaveListener(agent, { leave, isBot: name => convoManager.isOtherAgent(name) });
    const what = [rules.protect_players === true && 'other players', rules.protect_animals === true && 'other players\' animals'].filter(Boolean).join(' and ');
    console.log(`[good neighbor] Never attacking ${what}.`);
    return { rule, stop() { listener.stop(); unguard(); setMobRule(bot, null); cancelLeads(); leads?.stop(); } };
}

/**
 * The protection rule for blocks: the pathfinder and the bot's own dig leave other players' builds alone, and
 * a player can grant a block.
 */
function installBuildRule(agent, rules, { blockAt, javaName, edition, config, areasDir }) {
    const bot = agent.bot;

    // The areas from the settings. One that can't be read is said once and left out, not guessed at.
    const fixed = [];
    for (const area of rules.protected_areas ?? []) {
        const compiled = compileArea(area);
        if (compiled) fixed.push(compiled);
        else console.warn(`[good neighbor] A protected area needs a name and either min and max corners or x, z and radius: ${JSON.stringify(area)}`);
    }
    // With those, the areas players mark in chat (`!protectArea`), kept per world; routes go round both kinds.
    const areas = installAreas(agent, {
        fixed, baseDir: areasDir ?? `./bots/${agent.name}/neighbor`,
        scope: () => scopeOf(bot, config), isBot: name => convoManager.isOtherAgent(name),
    });

    const leavesPersist = stateId => Boolean(bot.registry) && edition().leavesPersist(bot.registry, stateId);
    const read = (x, y, z) => {
        const block = blockAt(x, y, z);
        if (!block?.name) return null;
        const name = javaName(block.name);
        const live = block.stateId != null && block.rememberedAt === undefined;
        return { name, placedLeaves: name.endsWith('_leaves') && live ? leavesPersist(block.stateId) : null };
    };

    // What the bot placed this session, for when world memory is off (or hasn't caught up yet): the cell, what
    // it put there, whether to keep it (placing.js), and the action that placed it, which may rework it while
    // it runs. A block it placed is its own only while that block is still there; once the cell holds
    // something else, someone else put it there, and it isn't the bot's to break.
    const placed = new Map();
    const cellKey = p => `${Math.floor(p.x)},${Math.floor(p.y)},${Math.floor(p.z)}`;
    const onPlaced = (oldBlock, newBlock) => {
        const p = (newBlock ?? oldBlock)?.position;
        if (!p) return;
        placed.set(cellKey(p), {
            name: newBlock?.name ? javaName(newBlock.name) : null,
            kind: placementKind(bot, newBlock ?? oldBlock),
            action: actionContext(bot)?.id ?? null,
        });
    };
    // Blocks a player let the bot break (grants.js): a grant is used up once its block is broken.
    const grants = createGrants();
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
    bot.on?.('blockPlaced', onPlaced);
    bot.on?.('diggingCompleted', onDug);
    bot.on?.('blockUpdate', onUpdate);
    // mineflayer's digging plugin removes every 'diggingCompleted' listener when the bot dies; put this one back.
    const onDeath = () => queueMicrotask(() => { bot.off?.('diggingCompleted', onDug); bot.on?.('diggingCompleted', onDug); });
    bot.on?.('death', onDeath);

    // The action a walk is for. The pathfinder plans and digs from its own loop, outside every action, so the
    // action that set its goal is the one a route works for: it may dig through what that action built (a hut
    // it built round itself, say), as the action itself may, while it still runs.
    let goalAction = null;
    const onGoal = goal => { goalAction = goal ? actionContext(bot)?.id ?? null : null; };
    const onGoalReached = () => { goalAction = null; };
    bot.on?.('goal_updated', onGoal);
    bot.on?.('goal_reached', onGoalReached);
    const stillRunning = id => !agent.actions || agent.actions.owner?.id === id;
    const currentAction = () => actionContext(bot)?.id ?? (goalAction != null && stillRunning(goalAction) ? goalAction : null);

    const protector = createProtector({
        read, javaName, areas: areas.all, leavesPersist,
        tagOf: (x, y, z) => agent.worldMemory?.tagOf(x, y, z) ?? null,
        ownerOf: (x, y, z) => agent.worldMemory?.ownerOf(x, y, z) ?? null,
        placedNow: (x, y, z) => placed.get(`${x},${y},${z}`) ?? null,
        currentAction,
        dimension: () => bot.game?.dimension ?? 'overworld',
        grantsAt: (x, y, z) => grants.grantsAt(x, y, z),
    });
    const unguard = guardBot(bot, protector);
    // The cells the pathfinder sets out to fill, noted as it asks: its blocks are its to take down (placing.js).
    const unnote = notePathfinderPlacing(bot);
    // A player grants in chat, in their own words: `!allowBreak x y z`. Never the model, never another bot.
    const listener = grantListener(agent, { grants, isBot: name => convoManager.isOtherAgent(name),
        ownersKnown: () => Boolean(agent.worldMemory) });
    console.log(`[good neighbor] Protecting other players' builds and the bot's own${areas.all().length ? `, and ${areas.all().length} protected area(s)` : ''}.`);
    return {
        protector,
        grants,
        stop() { listener.stop(); areas.stop(); unguard(); unnote(); bot.off?.('blockPlaced', onPlaced); bot.off?.('diggingCompleted', onDug); bot.off?.('blockUpdate', onUpdate); bot.off?.('death', onDeath); bot.off?.('goal_updated', onGoal); bot.off?.('goal_reached', onGoalReached); },
    };
}
