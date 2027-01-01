// SPDX-License-Identifier: CC0-1.0
// The bot's body: what its hands, eyes, legs and voice do, each as a pipeline, and what is asked of it, each as
// a slot (docs/framework.md).
//
// These are mineflayer's own methods, and the pathfinder's. Everything calls them through the bot (the skills,
// the pathfinder, mineflayer's plugins, code the model writes), so a module that stands in a band here stands in
// the way of all of them, and no module replaces a method of the bot itself.
//
// Each band says what is decided there, outermost first. Below every band is the method as the bot had it when the
// pipeline was put on. For most that is its first spawn: mineflayer's method, in the edition's shape
// (src/agent/bedrock/java_shapes.js), under Mindcraft's check that the action calling it has not been cancelled
// (src/agent/action_context.js). For the item in the hand it is as soon as the bot's plugins are in, so that check,
// which goes on at the first spawn, is outside them: a use a stopped action asks for is dropped before it gets to a
// band, and is not taken for an item in use.
import { definePipeline, defineSlot } from '../framework/index.js';

const bot = agent => agent.bot;
const pathfinder = agent => agent.bot?.pathfinder;

/** A pipeline over one of the bot's methods, there from the lifetime `at` on: the first spawn, unless told otherwise. */
const ofBot = (name, method, about, bands, { at = 'firstSpawn', ...more } = {}) =>
    definePipeline({ name, about, bands, method: { of: bot, name: method, at }, ...more });

// ---- Eyes ----

/**
 * `bot.look(yaw, pitch, force)`: every turn of the head, the pathfinder's each tick it walks included.
 * - `aim`: where the look is really headed (the pitch of a walking look).
 * - `pace`: how fast the head gets there. A turn made in steps runs the rest of the pipeline once a step.
 * - `guard`: what a look must not land on, judged at each step.
 */
export const LOOK = ofBot('look', 'look', 'Turns the head to a yaw and a pitch', ['aim', 'pace', 'guard']);

/**
 * `bot.lookAt(point, force)`: a look at a spot, which works out the yaw and pitch and calls `bot.look`.
 * - `aim`: whether this look is made at all (a dig whose crosshair is already on the block).
 */
export const LOOK_AT = ofBot('look_at', 'lookAt', 'Turns the head to a spot', ['aim']);

// ---- Hands, on blocks ----

/**
 * `bot.dig(block, forceLook, digFace)`.
 * - `lava`: the hole shut again when lava is behind it, before the dig ends (threat reflexes).
 * - `protect`: whose block it is, and whether the bot may break it.
 * - `reach`: whether a player's hands could, from where the bot stands and looks.
 * - `aim`: where on the block the crosshair goes.
 */
export const DIG = ofBot('dig', 'dig', 'Breaks a block', ['lava', 'protect', 'reach', 'aim']);

/**
 * `bot.placeBlock(referenceBlock, faceVector)`.
 * - `protect`: whether what the bot holds may go there: lava, fire and TNT are kept from what is someone's
 *   (good-neighbor rules). It is the outermost band, and answers at once: a refusal is thrown at the call, before
 *   anything is weighed or done. Good-neighbor rules also note here the cells the pathfinder sets out to fill,
 *   as it asks: its blocks are its own to take down again.
 * - `stand`: a placement begun while the bot holds itself at an edge goes out sneaking (fair play's holds.js). It is
 *   outside `reach`, so what it waits for is over when the reach is weighed.
 * - `reach`: as for a dig.
 *
 * This and the two below answer at once (they are sync pipelines over mineflayer's async methods: a call hands
 * back the method's own promise). mineflayer clicks a block without waiting when it opens it, crafts at a table
 * or goes to bed, so a refusal handed back as a rejected promise would be caught by nobody; thrown at the call,
 * it ends the caller there, with the reason. A band that waits on something (fair play's look before a click)
 * answers with a promise, as the method does.
 */
export const PLACE_BLOCK = ofBot('place_block', 'placeBlock', 'Places a block against another', ['protect', 'stand', 'reach'], { sync: true });
/** `bot._placeBlockWithOptions(referenceBlock, faceVector, options)`: what placeBlock is built on. Bands as for placeBlock. */
export const PLACE_BLOCK_WITH_OPTIONS = ofBot('place_block_with_options', '_placeBlockWithOptions', 'Places a block against another, with options', ['protect', 'stand', 'reach'], { sync: true });
/**
 * `bot._genericPlace(referenceBlock, faceVector, options)`: the click every placement comes down to, which is done
 * once it is sent; what a placement does after it only waits for the server's word.
 * - `stand`: the placement's click is out, so the bot need not go on sneaking for it (fair play's holds.js).
 */
export const GENERIC_PLACE = ofBot('generic_place', '_genericPlace', 'Sends the click of a placement', ['stand']);
/**
 * `bot.activateBlock(block)`: a click on a block (a door, a lever, a bed). `protect` and `reach` as for placeBlock.
 * - `stand`: sneaking changes what a click does, so one waits until a bot that holds itself at an edge has come to a
 *   stop and stands up (fair play's holds.js).
 * - `route`: the clicks a walk makes on the gates and doors it goes through (good-neighbor rules): a click that
 *   would shut one already shut, or one someone stands in, is passed over. It is the innermost band, so a click
 *   refused is never weighed. Which gates the bot opened, good neighbor learns by observing this pipeline.
 */
export const ACTIVATE_BLOCK = ofBot('activate_block', 'activateBlock', 'Uses a block', ['protect', 'stand', 'reach', 'route'], { sync: true });
/**
 * `bot.activateItem(offHand)`: the item in the hand used where the bot looks (a bucket emptied, a flint and steel
 * struck at nothing in reach), or held in use (a bow drawn, a shield raised in the off hand, a meal). Not async in
 * mineflayer, and it stays a plain call.
 * - `protect`: as for placeBlock.
 * - `hand`: what the hand is busy with (src/agent/hand.js), noted as the item goes to use. The tick reflexes. It is
 *   the innermost band, so a use that was refused or stopped is not noted. A raised shield is lowered first for a use
 *   in the main hand, which is refused when the shield may not be let go of.
 */
export const ACTIVATE_ITEM = ofBot('activate_item', 'activateItem', 'Uses the held item', ['protect', 'hand'], { sync: true, at: 'plugins' });
/**
 * `bot.deactivateItem()`: the item in use let go of (a bow's arrow loosed, a shield lowered, a meal stopped). Not
 * async in mineflayer.
 * - `protect`: whether it may be let go of now (an arrow loosed at what is someone's: good-neighbor rules). A band that
 *   keeps the call from going on leaves the item in use, on the server and in the hand's record. If it ends a use of
 *   the main hand some other way (the bot turned to another slot, say), it tells the record so: `noteItemRelease`
 *   (src/agent/hand.js).
 * - `hand`: the hand noted as free, as the let-go goes out. The tick reflexes.
 */
export const DEACTIVATE_ITEM = ofBot('deactivate_item', 'deactivateItem', 'Lets go of the item in use', ['protect', 'hand'], { sync: true, at: 'plugins' });
/**
 * `bot.consume()`: the food in hand eaten, to the end of the meal. mineflayer starts it itself, not through
 * `activateItem`.
 * - `protect`: whether it may be eaten now. Nothing stands here yet.
 * - `hand`: a raised shield lowered first, as for `activateItem`, and the hand held for the meal. The tick reflexes.
 */
export const CONSUME = ofBot('consume', 'consume', 'Eats the food in hand', ['protect', 'hand'], { at: 'plugins' });
/** `bot.openContainer(block)`. `reach`: as for a dig. */
export const OPEN_CONTAINER = ofBot('open_container', 'openContainer', 'Opens a container', ['reach']);
/** `bot.openChest(block)`. `reach`: as for a dig. */
export const OPEN_CHEST = ofBot('open_chest', 'openChest', 'Opens a chest', ['reach']);
/** `bot.openFurnace(block)`. `reach`: as for a dig. */
export const OPEN_FURNACE = ofBot('open_furnace', 'openFurnace', 'Opens a furnace', ['reach']);
/**
 * `bot.openBlock(block)`: what every way of opening a container block goes through, so one observer of it sees
 * every container the bot opens.
 * - `protect`: whose the chest is (good-neighbor rules). Opening is never refused here: the window handed back
 *   is held to whether the bot may take from or put into it.
 * - `reach`: as for a dig.
 */
export const OPEN_BLOCK = ofBot('open_block', 'openBlock', 'Opens a block that has a window', ['protect', 'reach']);

// ---- Hands, in a window ----
//
// mineflayer's calls that move items in an open window, under a container's own withdraw and deposit: each
// reaches the next inside the plugin, past the bot, so each is a pipeline by itself. They answer at once, as
// placeBlock does (a refusal is thrown at the call; the call hands back the method's own promise).
// - `protect`: whether the bot may take from or put into the container (good-neighbor rules, for a chest).

/** `bot.clickWindow(slot, mouseButton, mode)`: a click on a slot of the open window. */
export const CLICK_WINDOW = ofBot('click_window', 'clickWindow', 'Clicks a slot of the open window', ['protect'], { sync: true });
/** `bot.transfer(options)`: items of a kind moved from one range of slots to another. */
export const TRANSFER = ofBot('transfer', 'transfer', 'Moves items from one range of slots to another', ['protect'], { sync: true });
/** `bot.moveSlotItem(sourceSlot, destSlot)`: what is in one slot moved to another. */
export const MOVE_SLOT_ITEM = ofBot('move_slot_item', 'moveSlotItem', 'Moves what is in one slot to another', ['protect'], { sync: true });
/** `bot.putAway(slot)`: a slot shift-clicked out to the other side of the window. */
export const PUT_AWAY = ofBot('put_away', 'putAway', 'Shift-clicks a slot out to the other side of the window', ['protect'], { sync: true });
/** `bot.putSelectedItemRange(start, end, window, slot)`: what the cursor holds put down in a range of slots. */
export const PUT_SELECTED_ITEM_RANGE = ofBot('put_selected_item_range', 'putSelectedItemRange', 'Puts down what the cursor holds in a range of slots', ['protect'], { sync: true });

// And the container's own two, which the skills call on the window an opening hands back. A window is a new object each
// time, so these are run by windows.js and not wrapped by the kernel: each is handed the window first, then what the
// window's method is handed. mineflayer's are async, and a refusal arrives as a rejection.

/** `window.withdraw(itemType, metadata, count)`: items taken out of an open container. */
export const WITHDRAW = definePipeline({ name: 'withdraw', about: 'Takes items out of an open container', bands: ['protect'] });
/** `window.deposit(itemType, metadata, count)`: items put into an open container. */
export const DEPOSIT = definePipeline({ name: 'deposit', about: 'Puts items into an open container', bands: ['protect'] });

// ---- Hands, on mobs ----

/**
 * `bot.attack(entity)`. Not async in mineflayer, and the combat plugin calls it on its own timer.
 * - `protect`: whether the bot may hit this player or mob at all (good-neighbor rules). It is the outermost
 *   band: a hit that is refused is not weighed for reach.
 * - `reach`: whether a player could land the hit. A swing that may not be made is refused to an action, and
 *   just not made for the plugin.
 * - `tally`: what a hit that goes out uses up (a player's leave to hunt, good-neighbor rules). It is the innermost
 *   band, so a swing refused or not made uses up nothing.
 * A band may answer with a promise of whether the blow was struck, for one it holds back a moment (good neighbor's hop). One
 * that is in the way of the next blow answers false.
 */
export const ATTACK = ofBot('attack', 'attack', 'Hits a mob', ['protect', 'reach', 'tally'], { sync: true });
/**
 * `bot.pvp.attack(entity)`: the combat plugin (mineflayer-pvp) set on a mob, which it then chases and hits on
 * its own timer, each hit through `ATTACK`.
 * - `protect`: whether the bot may go after this player or mob at all, refused before the chase starts.
 * It answers at once, as the plugin's own method is called: a refusal is thrown at the call, never left as a
 * promise that nobody awaits.
 */
export const CHASE = definePipeline({
    name: 'chase', about: 'Sets the combat plugin on a mob', bands: ['protect'], sync: true,
    method: { of: agent => agent.bot?.pvp, name: 'attack', at: 'firstSpawn' },
});
/** `bot.activateEntity(entity)`. `stand` as for a click on a block, `reach` as for a hit. */
export const ACTIVATE_ENTITY = ofBot('activate_entity', 'activateEntity', 'Uses a mob', ['stand', 'reach']);
/** `bot.activateEntityAt(entity, position)`: a click on one spot of a mob. `stand` as for a click on a block. */
export const ACTIVATE_ENTITY_AT = ofBot('activate_entity_at', 'activateEntityAt', 'Uses a mob at a spot on it', ['stand']);
/** `bot.useOn(entity)`. `stand` as for a click on a block, `reach` as for a hit. */
export const USE_ON = ofBot('use_on', 'useOn', 'Uses the held item on a mob', ['stand', 'reach']);

// ---- Legs ----

/**
 * `bot.setControlState(control, state)`: a movement key pressed or let go. The pathfinder calls it every physics
 * tick, so what stands here is short.
 * - `hold`: a key that may not be pressed for now (no jumping among the crops).
 * - `steer`: which keys take the bot the way it means to go, from the way it faces.
 */
export const CONTROL = ofBot('control', 'setControlState', 'Presses a movement key, or lets it go', ['hold', 'steer'], { sync: true });

/**
 * Walks toward a heading on the movement keys, whichever way the bot faces: `(yaw|null) => boolean`.
 *
 * With the head turning at a player's speed, a move that walks without the pathfinder (a reflex backing away
 * while it turns to run) would go the way the bot faces, not the way it means to go. Called with a yaw, the
 * bot's forward key is traded each tick for the keys that go that way, until it is called with null, or until
 * the pathfinder walks somewhere and looks its own way. It answers false, or nobody answers, where the head turns
 * at once: forward is the way the bot means to go then, for as long as nothing else turns the head.
 */
export const KEY_WALK = defineSlot({ name: 'key_walk', about: 'Walks toward a heading on the keys while the head turns at a player\'s speed' });

/**
 * Lifts the walking look to a pitch for a moment: `(pitch, ms) => void`, the pitch in radians.
 *
 * The pathfinder asks for its look every tick, so a look of anyone else's made while it walks is turned away from
 * at once. A player lifts their eyes to something up ahead for a moment without breaking step: route planning asks
 * for that toward a block it would dig on a guess. Fair play's walking look answers (fairplay/walking_gaze.js):
 * for that long it takes the pitch asked for, the way it faces unchanged. With no answer, nothing is lifted.
 */
export const WALK_GLANCE = defineSlot({ name: 'walk_glance', about: 'Lifts the walking look to a pitch for a moment' });

/**
 * `bot.pathfinder.goto(goal)`: a walk to a goal, to its end.
 * - `leave`: getting out of where the bot has shut itself in, before the walk is planned (nights' shelter).
 * - `look`: what the bot looks at before and along the walk, and what it does when no way is found.
 * - `lava`: a walk held while a hole onto lava is shut (threat reflexes), and gone on with.
 */
export const GOTO = definePipeline({
    name: 'goto', about: 'Walks to a goal', bands: ['leave', 'look', 'lava'],
    method: { of: pathfinder, name: 'goto', at: 'firstSpawn' },
});

/**
 * `bot.pathfinder.bestHarvestTool(block)`: the tool a walk digs a block with, asked for every block a route
 * search weighs digging, and again when the walk digs it.
 * - `choose`: another choice than the fastest tool.
 */
export const HARVEST_TOOL = definePipeline({
    name: 'harvest_tool', about: 'Chooses the tool a walk digs a block with', bands: ['choose'], sync: true,
    method: { of: pathfinder, name: 'bestHarvestTool', at: 'firstSpawn' },
});

/**
 * `bot.tool.equipForBlock(block, options)`: the tool for a dig taken in hand, by every dig but a walk's.
 * - `choose`: another choice than the fastest tool.
 */
export const EQUIP_FOR_BLOCK = definePipeline({
    name: 'equip_for_block', about: 'Takes the tool for a dig in hand', bands: ['choose'],
    method: { of: agent => agent.bot?.tool, name: 'equipForBlock', at: 'firstSpawn' },
});

/**
 * `bot.autoEat.eat(...)`: a meal the eating plugin starts on its own. A meal that is named comes as `{ food: item }`.
 * - `choose`: what is eaten, or nothing, which answers `false`. Asked whenever the bot is hungry, with food in its bag that
 *   the plugin itself would not eat too.
 * - `moment`: whether now is a time to eat: not in a fight, nothing hostile in reach; a starving bot eats anyway. The
 *   tick reflexes. A meal passed up answers `false`.
 * - `share`: whether the hands are free for it. A meal passed up answers `false`, as the plugin's own does.
 * - `hand`: the hand held for the whole meal (src/agent/hand.js), and the use let go of when it is over. The tick
 *   reflexes. The plugin waits for the server to say the meal is eaten, which can be later
 *   than a press of the button is taken to last. It is inside `share`, so a meal passed up holds nothing.
 */
export const EAT = definePipeline({
    name: 'eat', about: 'Eats, when the eating plugin finds the bot hungry', bands: ['choose', 'moment', 'share', 'hand'],
    method: { of: agent => agent.bot?.autoEat, name: 'eat', at: 'plugins' },
});

// ---- Voice ----

/**
 * `bot.chat(message)`. It is there from the moment mineflayer's plugins are loaded, and things are said before
 * the first spawn.
 * - `filter`: what may be said, and how it is worded. A message refused is dropped.
 */
export const CHAT = definePipeline({
    name: 'chat', about: 'Says something in chat', bands: ['filter'], sync: true, refused: () => undefined,
    method: { of: bot, name: 'chat', at: 'plugins' },
});

/** `bot.whisper(username, message)`. `filter`: as for chat. */
export const WHISPER = definePipeline({
    name: 'whisper', about: 'Whispers to a player', bands: ['filter'], sync: true, refused: () => undefined,
    method: { of: bot, name: 'whisper', at: 'plugins' },
});

// ---- Modes ----

/**
 * `bot.modes.setOn(name, on)`: a mode turned on or off, by a command, a profile or code.
 * - `lock`: a mode that may not be turned on. A switch refused answers `false`, so whoever asked can say so.
 */
export const MODE_SWITCH = definePipeline({
    name: 'mode_switch', about: 'Turns one of the bot\'s modes on or off', bands: ['lock'], sync: true, refused: () => false,
    method: { of: agent => agent.bot?.modes, name: 'setOn' },
});

/** `bot.modes.loadJson(json)`: every mode set at once, from a profile or a save. `lock`: as for one mode. */
export const MODE_LOAD = definePipeline({
    name: 'mode_load', about: 'Sets all of the bot\'s modes from a saved state', bands: ['lock'], sync: true,
    method: { of: agent => agent.bot?.modes, name: 'loadJson' },
});
