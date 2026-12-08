// SPDX-License-Identifier: CC0-1.0
// Every slash command a Java bot sends, watched at the packet. A vanilla server doesn't log a player's
// commands, so a live script that shows the bot ran none (a fair player has none) watches what leaves the
// client instead.

/**
 * Starts watching `bot`'s outgoing packets; call it once the bot has joined. The list it returns fills with each
 * command sent from then on, as typed: `/give @s diamond`.
 */
export function watchCommands(bot) {
    const commands = [];
    const write = bot._client.write.bind(bot._client);
    bot._client.write = (name, params, ...rest) => {
        // From 1.19 a command has packets of its own; before, it went as a chat message starting with '/'.
        if (name.startsWith('chat_command')) commands.push(`/${params?.command}`);
        else if (name === 'chat' && String(params?.message).startsWith('/')) commands.push(params.message);
        return write(name, params, ...rest);
    };
    return commands;
}
