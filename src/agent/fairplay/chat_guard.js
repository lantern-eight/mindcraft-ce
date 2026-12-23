// SPDX-License-Identifier: CC0-1.0
// The chat guard: what the bot sends in chat is what a survival player could type in the chat box.
//
// mineflayer's bot.chat, on both editions, sends a message that starts with '/' whole, as a command. Any
// other message goes out in pieces, one per line and each line cut every 256 characters (100 on Java before
// 1.11), and a piece that starts with '/' reaches the server as a command too. So does a piece that starts
// with spaces and then '/' on Java servers before 1.19, which trim chat before they look at it.
//
// A line that starts with '/' is a command written into the message, and the guard holds it to the
// allowlist: one that isn't on it stops the whole message. A '/' that a cut puts at the start of a piece is
// where the message's length happens to put it, and is chat: the guard swaps it for a slash that looks the
// same and runs nothing.
//
// It also takes out what a player can't type and a server kicks for: the formatting sign '§' and control
// characters. Line breaks stay in plain chat, where they split the message; in a command, which is sent
// whole, they become spaces. A carriage return on its own becomes a space, so it splits nothing.
import { Refusal } from '../framework/index.js';
import { CHAT, WHISPER } from '../body/points.js';

// What takes the place of a '/' a cut puts at the start of a piece: a slash that looks the same and runs nothing.
const PLAIN_SLASH = '∕';

/** The longest piece mineflayer's bot.chat sends. Bedrock's chat uses 256, and its game data has no `lessCharsInChat`. */
export function chatPieceLength(bot) {
    return bot?.supportFeature?.('lessCharsInChat') ? 100 : 256;
}

/** Whether a server can take a piece of chat for a command: it starts with '/', after any spaces. */
export function runsAsCommand(piece) {
    return piece.trimStart().startsWith('/');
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
 * `text` with each piece a cut starts made plain: a '/' at its start, or after spaces there, swapped for one
 * that runs nothing. The first piece of each line is left as it is. A swap adds no characters, so the cuts
 * stay where they are.
 */
export function plainAtCuts(text, limit = 256) {
    if (text.startsWith('/') || !(limit > 0)) return text;
    return text.split('\n').map(line => {
        let kept = line.substring(0, limit);
        for (let i = limit; i < line.length; i += limit) kept += line.substring(i, i + limit).replace(/^(\s*)\//, `$1${PLAIN_SLASH}`);
        return kept;
    }).join('\n');
}

/**
 * `text` with only what a player can type: no formatting codes ('§' and the letter after it), no other '§',
 * and no control characters but line breaks in plain chat. A command loses the spaces in front of it, so it
 * is sent as the command it is on every server.
 */
export function cleanChat(text) {
    const cleaned = text.replace(/\r\n/g, '\n').replace(/[\r\t]/g, ' ')
        // eslint-disable-next-line no-control-regex -- control characters are what this takes out
        .replace(/§[0-9a-fk-orx]?/gi, '').replace(/[\x00-\x09\x0b-\x1f\x7f]/g, '');
    return runsAsCommand(cleaned) ? cleaned.trimStart().replace(/\n/g, ' ') : cleaned;
}

/**
 * Decides whether a chat message may be sent: plain chat always, slash commands only from the allowlist.
 * The verdict carries the cleaned message to send in its place.
 */
export function makeChatGuard(policy) {
    const allowed = new Set(policy.slash_allowlist.map(c => c.toLowerCase()));
    return (message, limit = 256) => {
        const cleaned = cleanChat(String(message));
        if (policy.slash_commands === true) return { allowed: true, message: cleaned };
        // Made plain at the cuts of the cleaned text, which are where mineflayer cuts what is sent.
        const text = plainAtCuts(cleaned, limit);
        const pieces = chatPieces(text, limit);
        for (const [index, piece] of pieces.entries()) {
            if (!runsAsCommand(piece)) continue;
            const command = piece.trimStart().slice(1).split(/\s+/)[0].toLowerCase().replace(/^minecraft:/, '');
            if (allowed.has(command)) continue;
            const reason = index === 0
                ? `Slash commands are off in fair play (/${command} was not sent).`
                : `Slash commands are off in fair play: part of the message would have run /${command}, so none of it was sent.`;
            return { allowed: false, reason };
        }
        return { allowed: true, message: text };
    };
}

/**
 * Puts what the bot says through the chat guard, and cleans what it whispers. A message the guard blocks is
 * dropped with a warning.
 * @param {object} ctx - the module's context
 * @param {(message: string, pieceLength: number) => {allowed: boolean, message?: string, reason?: string}} chatGuard
 * @param {(text: string) => void} [warn]
 */
export function guardChat(ctx, chatGuard, warn = console.warn) {
    const bot = ctx.bot;
    ctx.intercept(CHAT, 'filter', (next, message, ...rest) => {
        // Anything else is mineflayer's to refuse, with its own error.
        if (typeof message !== 'string' && typeof message !== 'number') return next(message, ...rest);
        const verdict = chatGuard(message, chatPieceLength(bot));
        if (!verdict.allowed) {
            warn(`[fair play] ${verdict.reason}`);
            throw new Refusal(verdict.reason);
        }
        return next(verdict.message ?? message, ...rest);
    });
    // A whisper's every piece is sent as "/tell <name> <piece>", so no piece of it runs another command.
    ctx.intercept(WHISPER, 'filter', (next, username, message, ...rest) =>
        next(username, typeof message === 'string' ? cleanChat(message) : message, ...rest));
}
