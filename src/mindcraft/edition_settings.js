// SPDX-License-Identifier: CC0-1.0
// An agent's version and port on the MindServer, which follow its edition while nobody has set them.
//
// The MindServer keeps both as they were set: null, a missing value or an empty field is left to the edition.
// What the bot connects with is worked out from that beside it, and never written over it, so that changing the
// edition alone is enough to switch an agent, however it was made. Here is what the MindServer needs for that:
// what the page's forms start from, and what a change made there does.
import { EDITION_SERVER, bedrockServer, followEdition, isBedrock, knowsVersion, leftToEdition } from '../agent/bedrock/connect.js';

const editionOf = settings => (isBedrock(settings) ? 'bedrock' : 'java');
const FOLLOWING = ['minecraft_version', 'port'];

/** The edition by name, and the version and the port as they were set, with null for one left to the edition. */
export function enteredIn(settings) {
    const entered = { minecraft_edition: editionOf(settings) };
    for (const key of FOLLOWING) entered[key] = leftToEdition(settings?.[key]) ? null : settings[key];
    return entered;
}

/**
 * The settings as the bot is to have them: `found` is what was worked out when its server was last looked for
 * (a port searched for, the version behind "auto"), and the edition gives what is still open.
 */
export function workedOut(settings, found = null) {
    return followEdition({ ...settings, ...found });
}

// Is this value one of the edition that is left behind, and no choice for the new one? A version is, unless only
// the new edition has it. A port is when it is that edition's usual one.
function belongsTo(edition, key, value) {
    if (key === 'port') return value === EDITION_SERVER[edition].port;
    const other = edition === 'java' ? 'bedrock' : 'java';
    return value !== 'auto' && (knowsVersion(edition, value) || !knowsVersion(other, value));
}

/**
 * An agent's settings after a change: `after` as it was sent, for an agent that had `before`.
 *
 * With another edition, a version or port that came back unchanged and was the old edition's is left to the new
 * one. That holds for an agent whose settings have the old edition's own values written into them too, as those
 * saved by an earlier release do, and for a client that sends back the values the bot connects with (`shown`).
 *
 * Throws, with what to set, when the new settings are ones no bot could start with.
 */
export function settingsAfterChange(before, after, shown = before) {
    const settings = { ...after };
    const from = editionOf(before);
    if (editionOf(settings) !== from) {
        for (const key of FOLLOWING) {
            const unchanged = settings[key] === before[key] || settings[key] === shown[key];
            if (unchanged && !leftToEdition(settings[key]) && belongsTo(from, key, settings[key])) settings[key] = null;
        }
    }
    if (isBedrock(settings)) bedrockServer(followEdition({ ...settings }));
    return settings;
}

/**
 * A session's world as one of its agents takes it: the host, port, version and sign-in given for all of them.
 * They are the first agent's, so an agent that plays the other edition keeps its own version and port.
 */
export function worldFor(world, settings, first) {
    if (editionOf(settings) === editionOf(first)) return world;
    return Object.fromEntries(Object.entries(world).filter(([key]) => !FOLLOWING.includes(key)));
}

/**
 * The list of settings for the page's forms and for agents made through them: a new agent plays the edition
 * settings.js names, and the version and the port say what each edition gives them while they are empty.
 */
export function specFor(spec, root_settings) {
    const listed = { ...spec, minecraft_edition: { ...spec.minecraft_edition, default: editionOf(root_settings) } };
    for (const key of FOLLOWING) {
        listed[key] = { ...spec[key], follows_edition: { java: EDITION_SERVER.java[key], bedrock: EDITION_SERVER.bedrock[key] } };
    }
    return listed;
}
