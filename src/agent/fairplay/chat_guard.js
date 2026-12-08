// SPDX-License-Identifier: CC0-1.0
// The chat guard: what the bot sends in chat is what a survival player could type in the chat box.
//
// mineflayer's bot.chat, on both editions, sends a message that starts with '/' whole, as a command. Any
// other message goes out in pieces, one per line and each line cut every 256 characters (100 on Java before
// 1.11), and a piece that starts with '/' reaches the server as a command too. So the guard looks at every
// piece the message will be sent in, and a piece that would run a command not on the allowlist stops the
// whole message.
//
// It also takes out what a player can't type and a server kicks for: the formatting sign '§' and control
// characters. Line breaks stay in plain chat, where they split the message; in a command, which is sent
// whole, they become spaces.

/** The longest piece mineflayer's bot.chat sends. Bedrock's chat uses 256, and its game data has no `lessCharsInChat`. */
export function chatPieceLength(bot) {
    return bot?.supportFeature?.('lessCharsInChat') ? 100 : 256;
}

/** The pieces mineflayer's bot.chat sends `text` in. A piece starting with '/' goes to the server as a command. */
export function chatPieces(text, limit = 256) {
    if (text.startsWith('/')) return [text];
    const pieces = [];
    for (const line of text.split('\n')) {
        for (let i = 0; i < line.length; i += limit) pieces.push(line.substring(i, i + limit));
    }
    return pieces;
}

/**
 * `text` with only what a player can type: no formatting codes ('§' and the letter after it), no other '§',
 * and no control characters but line breaks in plain chat.
 */
export function cleanChat(text) {
    const cleaned = text.replace(/\r\n?/g, '\n').replace(/\t/g, ' ')
        // eslint-disable-next-line no-control-regex -- control characters are what this takes out
        .replace(/§[0-9a-fk-orx]?/gi, '').replace(/[\x00-\x09\x0b-\x1f\x7f]/g, '');
    return cleaned.startsWith('/') ? cleaned.replace(/\n/g, ' ') : cleaned;
}

/**
 * Decides whether a chat message may be sent: plain chat always, slash commands only from the allowlist.
 * The verdict carries the cleaned message to send in its place.
 */
export function makeChatGuard(policy) {
    const allowed = new Set(policy.slash_allowlist.map(c => c.toLowerCase()));
    return (message, limit = 256) => {
        const text = cleanChat(String(message));
        if (policy.slash_commands === true) return { allowed: true, message: text };
        const pieces = chatPieces(text, limit);
        for (const [index, piece] of pieces.entries()) {
            if (!piece.startsWith('/')) continue;
            const command = piece.slice(1).split(/\s+/)[0].toLowerCase().replace(/^minecraft:/, '');
            if (allowed.has(command)) continue;
            const reason = index === 0
                ? `Slash commands are off in fair play (/${command} was not sent).`
                : `Slash commands are off in fair play: part of the message would have run /${command}, so none of it was sent.`;
            return { allowed: false, reason };
        }
        return { allowed: true, message: text };
    };
}

/** Wraps the real bot.chat with the chat guard, and cleans what bot.whisper sends. Blocked messages are dropped with a warning. */
export function guardChat(bot, chatGuard, warn = console.warn) {
    const chat = bot.chat;
    bot.chat = function (message, ...rest) {
        // Anything else is mineflayer's to refuse, with its own error.
        if (typeof message !== 'string' && typeof message !== 'number') return chat.call(this, message, ...rest);
        const verdict = chatGuard(message, chatPieceLength(bot));
        if (!verdict.allowed) { warn(`[fair play] ${verdict.reason}`); return; }
        return chat.call(this, verdict.message ?? message, ...rest);
    };
    // A whisper's every piece is sent as "/tell <name> <piece>", so no piece of it runs another command.
    const whisper = bot.whisper;
    if (typeof whisper !== 'function') return;
    bot.whisper = function (username, message, ...rest) {
        if (typeof message !== 'string') return whisper.call(this, username, message, ...rest);
        return whisper.call(this, username, cleanChat(message), ...rest);
    };
}
