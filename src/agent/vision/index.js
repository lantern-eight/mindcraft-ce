// SPDX-License-Identifier: CC0-1.0
// Vision as a module: Mindcraft-CE's camera (`allow_vision`), which takes a picture from the bot's eye and has
// the vision model say what is in it.
//
// The interpreter and the camera are Mindcraft-CE's own (vision_interpreter.js, camera.js). What the module adds
// is where they stand: the camera is made here once the bot is in the world, rather than by the agent, and the
// two look commands are the module's, so an agent without vision has neither. Native vision's tools ask for the
// camera through the VISION slot (points.js).
import { defineModule } from '../framework/index.js';
import { COMMANDS } from '../commands/points.js';
import { cameraIsFair } from '../fairplay/vision_rule.js';
import { VisionInterpreter } from './vision_interpreter.js';
import { lookCommands } from './commands.js';
import { VISION } from './points.js';

export const vision = defineModule({
    name: 'vision',
    about: 'Mindcraft-CE\'s camera: pictures from the bot\'s eye, described by the vision model',
    // Off while fair play limits sight: the camera draws dark places lit (fairplay/vision_rule.js).
    enabled: (config, profile) => config.allow_vision === true && cameraIsFair(profile, config),
    // What the rest of the agent reads of vision without the module: the settings native vision's tools and the
    // prompt are shaped by, and the browser view of what the bot sees (`render_bot_view`), which is no camera, with
    // the check of its optional packages that it loads by.
    shares: ['vision_settings.js', 'browser_viewer.js', 'viewer_packages.js'],
    setup,
});

function setup(ctx) {
    for (const command of lookCommands) ctx.register(COMMANDS, command, { action: true });
    // The camera needs the bot's world and game version, which it has once it stands in the world.
    // A test hands in its own interpreter: the real one draws with the graphics card.
    const { interpreter = agent => new VisionInterpreter(agent) } = ctx.options;
    ctx.at('firstSpawn', life => {
        const made = interpreter(ctx.agent);
        life.provide(VISION, made);
        // Taken off the agent, the camera's workers and graphics context are freed with it.
        life.own(() => made.close?.());
    });
}

export default vision;
