// SPDX-License-Identifier: CC0-1.0
// Where the bot looks while it walks.
//
// The pathfinder faces the way it walks and holds the head level. With a view all around that costs
// nothing, but through a player's screen a level look leaves out the ground closer than about two blocks:
// it is below the bottom of the screen. The bot would walk onto ground it has never seen, and route
// planning, which takes a cell never seen for open ground, could send it through the floor under its
// feet. A player walking looks a little down, at the ground a few steps ahead, and so does the bot: while
// the pathfinder walks under a narrow view, its level look is tilted down by WALKING_PITCH. Every other
// look, and any look with the view all around, is left as asked.
//
// Not on a step up, though. Tilted down, the top of the screen is only 10 degrees above level, and the cell the
// head goes into on a step up is higher than that: in a stair the bot was digging up out of a cave, the rock
// over the next step was never seen, the route took it for open, and the bot jumped into it again and again.
// A player climbing looks up the stair, so while the next step of the route is higher than the feet, the
// pathfinder's level look is left level: the ground of that step is still in view, below the middle.
//
// On a step down it looks further down, by DESCENT_PITCH. The floor of a step down lies under the cell ahead,
// too steep below the eye for the walking look to show it, and underground a cell never seen is taken for rock:
// a hole the bot steps down into would be floored with rock it had never seen, over whatever is really there. A
// player going down a stair or into a hole looks where the foot goes, and sees a drop under it before stepping.
//
// The pathfinder is not changed: the look it asks for is. The tilt is told to whatever wraps bot.look
// outside this (`pitchFor`), so the enderman gaze guard judges the look that is really made.

// 25 degrees down: the bottom of a screen 70 tall then meets the ground about one block ahead of the
// feet, and the top still shows the land ahead to a little above the horizon.
export const WALKING_PITCH = -25 * Math.PI / 180;
// 50 degrees down on a step down: the bottom of the screen is then nearly straight down, and the floor of the
// next step, a block lower and up to a block and a half ahead, is in view, as is a shaft under it.
export const DESCENT_PITCH = -50 * Math.PI / 180;

/**
 * Tilts the pathfinder's level look down while it walks under a narrow view. Once per bot.
 * @param {object} bot - after its plugins are loaded
 * @param {object} options
 * @param {() => object|null} options.getScreen - the screen the bot sees through, or null when it sees all
 *   around (perception's screenNow)
 */
export function installWalkingGaze(bot, { getScreen }) {
    if (!bot || typeof bot.look !== 'function' || bot.lookWalkingGaze) return;
    const look = bot.look;
    // The route the pathfinder walks: the list it was given, which it drops each step from as it is passed.
    let route = null;
    if (typeof bot.on === 'function') {
        bot.on('path_update', result => { route = Array.isArray(result?.path) ? result.path : null; });
        for (const event of ['path_reset', 'path_stop', 'goal_reached']) bot.on(event, () => { route = null; });
    }
    // How far the next step of the route is above the feet (below, when negative); 0 with no route.
    const rise = () => {
        const next = route?.[0], feet = bot.entity?.position;
        return next && feet ? next.y - feet.y : 0;
    };
    // The pathfinder's walking look is level, never forced: bot.look(yaw, 0). Others pass their own pitch.
    const pitchFor = (yaw, pitch, force) => {
        if (pitch !== 0 || force || !bot.pathfinder?.isMoving?.() || !getScreen()) return pitch;
        const step = rise();
        return step > 0.5 ? pitch : step < -0.5 ? DESCENT_PITCH : WALKING_PITCH;
    };
    const walking = (yaw, pitch, force) => look(yaw, pitchFor(yaw, pitch, force), force);
    walking.pitchFor = pitchFor;
    // Kept on the bot, not the function, so it holds whatever wraps bot.look after this.
    bot.lookWalkingGaze = pitchFor;
    if (look.gazeGuarded) walking.gazeGuarded = true;
    bot.look = walking;
}
