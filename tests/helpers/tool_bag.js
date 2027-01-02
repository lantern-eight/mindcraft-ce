// SPDX-License-Identifier: CC0-1.0
// A bag of real items for a stand-in bot, whose tools wear and break, and a stand-in for crafting a stone pickaxe from it.
import { EventEmitter } from 'node:events';
import itemFactory from 'prismarine-item';
import registryFactory from 'prismarine-registry';
import { GAME_VERSION } from './game_version.js';

const registry = registryFactory(GAME_VERSION);
const Item = itemFactory(registry);
const FIRST = 9, END = 45, HOTBAR = 36;

/** A stack of something, a tool with this many uses left of it. */
export function thing(name, { count = 1, left = null, enchants = [] } = {}) {
    const made = new Item(registry.itemsByName[name].id, count);
    if (left !== null) made.durabilityUsed = made.maxDurability - left;
    if (enchants.length) made.enchants = enchants;
    return made;
}

/**
 * Gives a bot a bag with these things in it. What it takes in hand goes to the hotbar's first slot, as `bot.equip` does, and
 * `bot.wear()` uses the tool there once: it breaks with its last use, and the slot is empty then.
 */
export function giveBag(bot, things) {
    const slots = Array(46).fill(null);
    const inventory = Object.assign(new EventEmitter(), {
        slots, selectedItem: null,
        items: () => slots.slice(FIRST, END).filter(Boolean),
        emptySlotCount: () => slots.slice(FIRST, END).filter(item => !item).length,
        updateSlot(slot, item) {
            const before = slots[slot];
            slots[slot] = item;
            if (item) item.slot = slot;
            inventory.emit('updateSlot', slot, before, item);
        },
    });
    const put = item => inventory.updateSlot(slots.findIndex((there, slot) => slot >= FIRST && slot !== HOTBAR && !there), item);
    Object.assign(bot, {
        registry, inventory, quickBarSlot: 0,
        equip(item) {
            const from = item.slot, held = slots[HOTBAR];
            inventory.updateSlot(HOTBAR, item);
            if (from !== HOTBAR) inventory.updateSlot(from, held);
            return Promise.resolve();
        },
        wear() {
            const held = slots[HOTBAR];
            if (!held?.maxDurability) return;
            if (held.durabilityUsed + 1 >= held.maxDurability) inventory.updateSlot(HOTBAR, null);
            else held.durabilityUsed++;
        },
    });
    Object.defineProperty(bot, 'heldItem', { get: () => slots[HOTBAR], set() {}, configurable: true });
    for (const item of things) put(item);

    const take = (name, count) => {
        const stack = inventory.items().find(item => item.name === name);
        if (!stack || stack.count < count) throw new Error(`not enough ${name}`);
        stack.count -= count;
        if (!stack.count) inventory.updateSlot(stack.slot, null);
    };
    const RECIPES = { stick: [{ oak_planks: 2 }, 4], stone_pickaxe: [{ cobblestone: 3, stick: 2 }, 1] };
    const crafted = [];
    return {
        crafted,
        uses: name => inventory.items().filter(item => item.name === name).map(item => item.maxDurability - item.durabilityUsed),
        /** In the place of `craftRecipe`: what each recipe takes, and what it makes. */
        craft(_bot, name) {
            crafted.push(name);
            const [needs, count] = RECIPES[name];
            for (const [what, n] of Object.entries(needs)) take(what, n);
            put(thing(name, { count }));
            bot.output += `Successfully crafted ${name}.\n`;
            return Promise.resolve(true);
        },
    };
}
