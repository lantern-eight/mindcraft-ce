// SPDX-License-Identifier: CC0-1.0
// One shared folder for what a server jar unpacks on its first start.
//
// Both kinds of jar the live scenarios run are launchers, not the server itself. Mojang's server jar unpacks
// its libraries and the real server jar next to it; Paper's launcher first downloads Mojang's jar and patches
// it, which takes about a minute. Both write into their working folder, and every throwaway server gets a
// fresh one, so every run used to pay that minute again.
//
// Both launchers read the Java system property `bundlerRepoDir` and put that work there instead. They check
// each file's hash before using it, so a folder shared between runs, or between jars of different game
// versions, is reused when it matches and redone when it doesn't. Only one server should fill it at a time:
// run the live scripts one after another, as they need anyway (they share a port).
import path from 'node:path';
import { existsSync, mkdirSync } from 'node:fs';
import minecraftData from 'minecraft-data';

const DEFAULT_DIR = 'server_data/jar-cache';

/**
 * The extra Java arguments that point a server jar at the shared cache folder.
 * @param {object} env - where to read MC_TEST_JAR_CACHE from: a folder, or `off` for no cache.
 * @param {{create?: boolean}} options - create the folder if missing (on by default; tests turn it off).
 * @returns {string[]} arguments to put before `-jar`.
 */
export function jarCacheArgs(env = process.env, { create = true } = {}) {
    const choice = env.MC_TEST_JAR_CACHE;
    if (choice === 'off') return [];
    const dir = path.resolve(choice || DEFAULT_DIR);
    // Paper's launcher refuses to run from a path with '!' in it (it breaks jar URLs). Say so here, where the
    // reason is clear, rather than as a server that never finishes starting.
    if (dir.includes('!')) throw new Error(`MC_TEST_JAR_CACHE may not contain '!': ${dir}`);
    if (create) mkdirSync(dir, { recursive: true });
    return [`-DbundlerRepoDir=${dir}`];
}

/** The game version a jar's file name gives, or null: `launcher-26.3.jar` is 26.3, `server.jar` says nothing. */
function versionNamed(jar) {
    return path.basename(jar, '.jar').match(/\d+\.\d+(?:\.\d+)?/)?.[0] ?? null;
}

/**
 * The server jar a run starts. MC_TEST_SERVER_JAR names it, and a machine sets that once, so it goes on naming
 * the jar of one game version after the tests have moved to the next, or while a run asks for another
 * (MC_TEST_VERSION). So a jar whose file name gives another version than the one the tests play gives way to
 * the jar for that version, where there is one: beside it under the same name with the version changed
 * (`launcher-26.3.jar` to `launcher-26.4.jar`), or else in the shared folder (MC_TEST_JAR_CACHE, then
 * server_data/jar-cache) as `launcher-<version>.jar`. A
 * machine then keeps a jar for each version it tests, and the version alone picks between them. With no such
 * jar the named one is kept, and the fixture says which game it turned out to be (serverVersionMismatch).
 * @param {string} version - the game version the tests play
 * @param {object} [env] - where to read MC_TEST_SERVER_JAR from
 * @param {(file: string) => boolean} [exists]
 * @returns {string} the jar's path, which may not exist
 */
export function serverJar(version, env = process.env, exists = existsSync) {
    const named = path.resolve(env.MC_TEST_SERVER_JAR || 'server_data/local-test/server.jar');
    const other = versionNamed(named);
    if (!other || other === version) return named;
    const beside = path.join(path.dirname(named), path.basename(named).replace(other, version));
    const folders = [env.MC_TEST_JAR_CACHE, DEFAULT_DIR].filter(folder => folder && folder !== 'off');
    return [beside, ...folders.map(folder => path.resolve(folder, `launcher-${version}.jar`))].find(exists) ?? named;
}

/**
 * What to say when a started server is not the game the tests play, or null when it is, or when its log
 * doesn't say. A bot that speaks one version to a server of another is turned away at login with a line about
 * an outdated client, which doesn't say that the jar is the one to change. Two versions that speak one
 * protocol (26.1 and 26.1.2) are the same game here.
 * @param {string} log - the server's output so far
 * @param {string} version - the game version the tests play
 * @returns {string|null}
 */
export function serverVersionMismatch(log, version) {
    const runs = log.match(/Starting minecraft server version (\S+)/)?.[1];
    if (!runs || runs === version) return null;
    const protocol = name => minecraftData.versionsByMinecraftVersion.pc[name]?.version;
    if (protocol(runs) !== undefined && protocol(runs) === protocol(version)) return null;
    return `The server jar is Minecraft ${runs} and the tests play ${version}: set MC_TEST_SERVER_JAR to a ${version} server jar, or MC_TEST_VERSION=${runs} to play that one`;
}
