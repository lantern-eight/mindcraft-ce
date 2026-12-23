// SPDX-License-Identifier: CC0-1.0
// What the installed game data has no entry for on Bedrock, though the server has it.
//
// The library's list of Bedrock mobs is older than the version the bot plays. A mob it doesn't list reaches the bot
// as a thing of no kind and no size: not hostile, so no reflex sees it coming and no fight takes it on, and zero
// blocks tall, so a swing at it is measured to its feet. The same goes for an effect it doesn't list: the bot has
// it, under a number with no name. Both are filled in here as the bot joins, under the names and in the shape Java's
// data has them, before the first mob is seen. An entry the installed data does have is left alone, so this goes
// quiet by itself once the data has caught up.
//
// Sizes are the ones in Bedrock's own behavior files (the `collision_box` of each mob, 1.26.70); the effect's number
// is the one a 1.26.71 server sends.
const HOSTILE = [
    ['bogged', 'Bogged', 0.6, 1.9],
    ['breeze', 'Breeze', 0.6, 1.77],
    ['creaking', 'Creaking', 0.9, 2.7],
    ['frostbite', 'Frostbite', 0.6, 1.9],
    ['parched', 'Parched', 0.6, 1.9],
    ['warden', 'Warden', 0.9, 2.9],
];
const EFFECTS = [{ id: 38, name: 'Freezing', displayName: 'Freezing', type: 'bad' }];

/**
 * Adds the mobs and effects the bot's Bedrock game data lacks to it, in place.
 * @param {object} registry - the bot's game data
 */
export function fillMissingData(registry) {
    const { entitiesArray, entitiesByName, entities } = registry ?? {};
    if (Array.isArray(entitiesArray) && entitiesByName) {
        let id = Math.max(0, ...entitiesArray.map(entry => entry.id ?? 0));
        for (const [name, displayName, width, height] of HOSTILE) {
            if (entitiesByName[name]) continue;
            const entry = { id: ++id, name, displayName, width, height, type: 'hostile', category: 'Hostile mobs' };
            entitiesArray.push(entry);
            entitiesByName[name] = entry;
            if (entities) entities[id] = entry;
        }
    }
    const { effectsArray, effectsByName, effects } = registry ?? {};
    if (!effectsByName) return;
    for (const effect of EFFECTS) {
        if (effectsByName[effect.name]) continue;
        effectsByName[effect.name] = effect;
        effectsArray?.push(effect);
        if (effects && !effects[effect.id]) effects[effect.id] = effect;
    }
}
