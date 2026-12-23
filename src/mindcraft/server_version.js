// SPDX-License-Identifier: CC0-1.0
// Whether a Java server that answered a ping is one the bot can speak to, from the version it names and the
// number of the protocol it speaks. mcserver.js asks before its own checks of the version.
import mc from 'minecraft-protocol';
import minecraftData from 'minecraft-data';

const versionData = version => minecraftData.versionsByMinecraftVersion.pc[version];
const listed = version => mc.supportedVersions.find(v => version === v || version.startsWith(`${v}.`));

// The protocols the client speaks. A version listed by its major number alone (1.7) stands for the newest of its releases.
const spoken = new Set(mc.supportedVersions.map(version => (versionData(version)
    ?? minecraftData.versions.pc.find(v => v.majorVersion === version && /^[\d.]+$/.test(v.minecraftVersion)))?.version)
    .filter(protocol => protocol !== undefined));

/**
 * Can the client play this version? The version itself is listed as supported, or it is a patch release of one
 * that speaks a protocol the client does, by the game data (26.1.2 speaks 26.1's). That the data knows a version is
 * not enough: it lists new releases before anything can play them.
 */
export const isSupported = version => typeof version === 'string' && (mc.supportedVersions.includes(version)
    || (listed(version) !== undefined && spoken.has(versionData(version)?.version)));

/**
 * The supported version this one is a patch release of, when the client can't play the patch, else null. A patch
 * release can have a protocol of its own: 26.4.1 does, and a 26.4 client can't join a 26.4.1 server.
 */
const otherPatchOf = version => (typeof version === 'string' && !isSupported(version) && listed(version)) || null;

/** The version to name when asking a server what it is: the one the bot will speak, when that is known. */
export function pingVersion(version) {
    return isSupported(version) ? version : undefined;
}

/**
 * Throws, with the version named, when the bot can't speak to this server.
 *
 * A server's name for its version isn't the whole answer: a protocol-translating proxy or plugin may name the
 * version behind it and still speak the client's. Such a server gives the client's own protocol number in its
 * answer, so a version set by hand is refused over the server's name for itself only when the number differs too.
 *
 * The error's `refused` is true when joining is sure to fail, so nothing should be started for it. It is false
 * for "auto" on a server with an unknown name that speaks a protocol the client knows: the client goes by that
 * number when it connects.
 * @param {{version: string|null, protocol?: number}} server - what the ping answered
 * @param {string} version - the version asked for, or "auto"
 * @param {string} found - the server in words, for the message
 */
export function refuseUnspeakable(server, version, found) {
    const auto = version === 'auto';
    const refuse = (named, refused) => {
        const near = otherPatchOf(named);
        const why = near
            ? `version ${named} is unsupported: it is a patch release of ${near} with a protocol this client does not speak. A ${near} server works.`
            : `version ${named} is unsupported. Supported versions are: ${mc.supportedVersions.join(', ')}.`;
        throw Object.assign(new Error(`MC server was found ${found}, but ${why}`), { refused });
    };
    const asked = auto ? server.version : version;
    if (typeof asked !== 'string') return; // no version to go by, which the caller reports
    if (!isSupported(asked)) {
        const named = minecraftData.postNettyVersionsByProtocolVersion.pc[server.protocol] ?? [];
        refuse(asked, !auto || !named.some(v => isSupported(v.minecraftVersion)));
    }
    if (otherPatchOf(server.version) && server.protocol !== versionData(version)?.version) refuse(server.version, true);
}
