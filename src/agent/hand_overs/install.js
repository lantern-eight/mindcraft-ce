// SPDX-License-Identifier: CC0-1.0
// Handing things over between bots, as a module of the agent. A person who is brought something sees it coming, stands
// still and picks it up. A bot is at work on something else and walks on, and the other one throws into the grass behind it or
// never gets near enough to throw.
//
// So the giver tells the receiver, through the MindServer, that something is on its way (`HAND_OVER`, asked by giveToPlayer),
// and the receiver waits for it (receiving.js). It is told once more when it is thrown, and when it is over. A person is left alone: they have eyes for it, and are told nothing.
import { defineModule, runAlone } from '../framework/index.js';
import { HAND_OVER } from '../library/points.js';
import { serverProxy } from '../mindserver_proxy.js';
import { createReceiving } from './receiving.js';

const TELLS_WITHIN = 24;  // blocks: from farther off the walk takes longer than anybody waits
const ANSWER_MS = 800;    // for the other one's word that it waits

/** Hand-overs between bots, as a module of the agent (docs/framework.md). */
export const handOvers = defineModule({
    name: 'hand_overs',
    about: 'Has a bot that is brought something by another stand still and pick it up',
    enabled: config => config.hand_overs === true,
    settings: ['hand_overs'],
    setup,
});

/** Sets it up on an agent by hand: a test, a live scene. Its options: `socket` and `bots`, in place of the MindServer's. */
export const installHandOvers = (agent, options) => runAlone(handOvers, agent, options);

function setup(ctx) {
    const { bot } = ctx, { socket = serverProxy.getSocket(), bots = () => serverProxy.getAgents() } = ctx.options;
    if (!socket?.on) return null;
    const receiving = createReceiving(ctx);
    ctx.listen(socket, 'hand-over', (from, word, answer) => answer?.(receiving.hears(from, word)));
    ctx.every(receiving.EVERY_MS, receiving.look);

    const tell = (name, word) => new Promise(resolve => { socket.timeout(ANSWER_MS).emit('hand-over', name, word, (error, answer) => resolve(error ? null : answer)); });
    ctx.provide(HAND_OVER, (username, item, count) => {
        const name = bots().find(other => other.in_game && other.name.toLowerCase() === username.toLowerCase())?.name;
        if (!name || name === bot.username) return null;
        receiving.ends('It gives something itself'); // hands full of its own, it waits for nobody
        let told = false;
        return {
            async near(blocks) {
                if (told || blocks > TELLS_WITHIN) return;
                told = true;
                await tell(name, { item, count });
            },
            thrown() { if (told) void tell(name, { thrown: true }); },
            over() { if (told) void tell(name, { over: true }); },
        };
    });
    return receiving;
}
