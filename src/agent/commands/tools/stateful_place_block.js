import BaseTool from "../base_tool.js";
import CommandProperty from "../property.js";
import * as skills from "../../library/skills.js";
import { Vec3 } from 'vec3';
import { blockSnapshot } from './block_state.js';
import { assertActionOwner } from '../../action_context.js';
import { toolResult } from '../../tool_result.js';
import { blockToPlace, javaNameOf, normalizeMinecraftName } from '../../../utils/mcdata.js';
import { unsettable } from '../../library/turned_blocks.js';
import { editionOf } from '../../edition/index.js';

const offsets = {north: [0, 0, -1], south: [0, 0, 1], east: [1, 0, 0], west: [-1, 0, 0]};
// A door or bed is two blocks. The skill's /setblock path sets both, so the
// explicit-state path must too: the other half, with the same states.
export function otherHalf(block, desired, x, y, z) {
    if (block.endsWith('_door')) {
        const upper = desired.half === 'upper';
        return {pos: new Vec3(x, y + (upper ? -1 : 1), z), states: {...desired, half: upper ? 'lower' : 'upper'}, ownStates: {...desired, half: upper ? 'upper' : 'lower'}};
    }
    // Bedrock has one block for every bed, named `bed`.
    if (block === 'bed' || block.endsWith('_bed')) {
        const head = desired.part === 'head';
        const [dx, , dz] = offsets[desired.facing ?? 'north'];
        const sign = head ? -1 : 1;
        return {pos: new Vec3(x + sign * dx, y, z + sign * dz), states: {...desired, part: head ? 'foot' : 'head'}, ownStates: {...desired, part: head ? 'head' : 'foot'}};
    }
    return null;
}

class PlaceBlockAtTool extends BaseTool {
    constructor() {
        const properties = new CommandProperty('properties', 'Optional desired block states as strings, e.g. {"facing":"north","half":"bottom"}. By hand (outside cheat mode) a block takes the states placing it gives: which way it faces, its half, a log\'s axis.', 'object', false);
        properties.schema = {additionalProperties: {type: 'string'}};
        super(
            "placeBlockAt",
            "Place a block at specific coordinates and verify the resulting state. Use properties to specify exact block states: the facing of stairs, doors, chests or furnaces, the half of stairs and trapdoors, the type of a slab (top or bottom), the axis of a log. Inspect construction with inspectBlock or inspectBlocks when needed.",
            [
                new CommandProperty("type", "The block type to place.", "string", true),
                new CommandProperty("x", "The x coordinate.", "integer", true),
                new CommandProperty("y", "The y coordinate.", "integer", true),
                new CommandProperty("z", "The z coordinate.", "integer", true),
                new CommandProperty("placeOn", "The preferred side to place on: top, bottom, north, south, east, west, or side. Defaults to bottom.", "string", false), properties
            ]
        );
    }

    async execute(agent, type, x, y, z, placeOn = 'bottom', properties = {}) {
        type = normalizeMinecraftName(type);
        const bot = agent.bot, pos = new Vec3(x, y, z);
        if (!/^[a-z0-9_]+$/.test(type)) throw new Error('Invalid block type.');
        // Fork hook (docs/core-hooks.md, 61): by the game's own names for it, which on Bedrock may not be Java's.
        const { block, item } = blockToPlace(bot.registry, type) ?? {};
        if (!block) throw new Error(`Unknown block type: ${type}.`);
        if (!properties || typeof properties !== 'object' || Array.isArray(properties)) throw new Error('properties must be an object.');
        for (const [key, value] of Object.entries(properties)) {
            // Fork hook (docs/core-hooks.md, 71): the values a property may take are asked of the edition seam.
            const allowed = editionOf(bot.registry).builderValues(bot.registry, block, key);
            if (typeof value !== 'string' || !allowed?.includes(value)) throw new Error(`Invalid state ${key}=${value} for ${block}.`);
        }
        const desired = Object.fromEntries(Object.entries(properties));
        const statesMatch = (snapshot, states) => snapshot.loaded && skills.placementMatches(snapshot.name, block) && Object.entries(states).every(([key,value]) => String(snapshot.properties[key]) === String(value));
        const matches = snapshot => statesMatch(snapshot, desired);
        // A door or bed is placed only when its other half stands where this
        // half says it should, with the same states: a lone half, a wrong
        // facing, or an old door already standing there is not the requested one.
        const otherHalfOf = snapshot => otherHalf(block, {...snapshot.properties, ...desired}, x, y, z);
        const halvesMatch = snapshot => {
            if (!matches(snapshot)) return false;
            const half = otherHalfOf(snapshot);
            return !half || statesMatch(blockSnapshot(bot, half.pos), half.states);
        };
        const before = blockSnapshot(bot, pos);
        // Fork hook (docs/core-hooks.md, 57): a spot the bot hasn't seen is placed at as any other; placeBlock looks first.
        if (!before.loaded && before.seen !== false) return toolResult('failed', `Chunk not loaded at ${pos}.`, 'unloaded');
        // Fork hook (docs/core-hooks.md, 71): the right block stands there, remembered by name alone: its state is not known.
        if (before.stateSeen === false && Object.keys(desired).length && skills.placementMatches(before.name, block))
            return toolResult('failed', `A ${before.name} is remembered at ${pos}, but not which way it is set; look at it, then try again.`, 'unseen');
        if (matches(before)) {
            const half = otherHalfOf(before);
            const other = half && blockSnapshot(bot, half.pos);
            // This half is in sight but the other isn't: say so rather than guess whether the whole one is there.
            if (other?.seen === false) return toolResult('failed', `This half is in place, but the bot hasn't seen ${half.pos}, where the other half goes; move to where it can see that spot, then try again.`, 'unseen');
            if (other && !other.loaded) return toolResult('failed', `Chunk not loaded at ${half.pos}, where the other half goes.`, 'unloaded');
            if (halvesMatch(before)) return toolResult('ok', `Already matches: ${JSON.stringify(before)}`);
        }
        // Fork hook (docs/core-hooks.md, 61): a block is turned by the way it is placed (library/turned_blocks.js).
        const neverSet = bot.modes.isOn('cheat') ? [] : unsettable(javaNameOf(block), desired);
        if (neverSet.length)
            return toolResult('failed', `Placing ${type} by hand can't give ${neverSet.join(', ')}. Leave that out, or place it as it comes.`, 'unsupported_state');
        const actionFn = async () => {
            assertActionOwner(bot);
            if (Object.keys(desired).length && bot.modes.isOn('cheat')) {
                if (bot.restrict_to_inventory && !bot.inventory.findInventoryItem(item))
                    return toolResult('blocked', `Cannot place ${type}: restricted to current inventory.`, 'missing_item');
                const stateList = states => Object.entries(states).map(([key, value]) => `${key}=${value}`).join(',');
                const partner = otherHalf(block, desired, x, y, z);
                // One half set without the other would leave a broken door. A spot
                // the bot hasn't seen is set as any other, as the target is.
                const partnerSnapshot = partner && blockSnapshot(bot, partner.pos);
                if (partnerSnapshot && !partnerSnapshot.loaded && partnerSnapshot.seen !== false)
                    return toolResult('failed', `Chunk not loaded at ${partner.pos}, where the other half goes.`, 'unloaded');
                bot.chat(`/setblock ${x} ${y} ${z} ${block}[${stateList(partner?.ownStates ?? desired)}]`);
                if (partner) bot.chat(`/setblock ${partner.pos.x} ${partner.pos.y} ${partner.pos.z} ${block}[${stateList(partner.states)}]`);
            } else {
                const placed = await skills.placeBlock(bot, type, x, y, z, placeOn, false, desired);
                if (!placed) return toolResult('failed', `Placement failed at ${pos}. ${bot.output || ''}`, 'placement_failed');
            }
            let actual;
            const deadline = Date.now() + 2500;
            do {
                assertActionOwner(bot);
                actual = blockSnapshot(bot, pos);
                if (halvesMatch(actual)) return toolResult('ok', `Placement verified: ${JSON.stringify(actual)}`, null, { progressed: true });
                await new Promise(resolve => setTimeout(resolve, 100));
            } while (Date.now() < deadline);
            const half = matches(actual) && otherHalfOf(actual);
            const otherSnapshot = half && blockSnapshot(bot, half.pos);
            const other = half ? ` The other half at ${half.pos} is ${JSON.stringify(otherSnapshot)}.` : '';
            const missing = [actual, otherSnapshot].find(snapshot => snapshot && !snapshot.loaded);
            return toolResult('failed', `Placement not verified. Expected ${JSON.stringify({name:block, properties:desired})}; observed ${JSON.stringify(actual)}.${other}`,
                !missing ? 'state_mismatch' : missing.seen === false ? 'unseen' : 'unloaded');
        };
        const code_return = await agent.actions.runAction('action:placeBlockAt', actionFn);
        return code_return;
    }
}

export default PlaceBlockAtTool;
