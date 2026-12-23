// SPDX-License-Identifier: CC0-1.0
// The live scenarios start a throwaway server each run. Its jar unpacks (and for Paper, downloads and patches)
// the game into its working folder on first start, which costs about a minute. jarCacheArgs points that work
// at one shared folder instead, so only the first run pays for it.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { existsSync, rmSync } from 'node:fs';
import { jarCacheArgs, serverJar, serverVersionMismatch } from './helpers/server_jar_cache.js';
import { tempDir } from './helpers/temp_dir.js';

test('by default the cache is a folder under server_data, passed as bundlerRepoDir', () => {
    const args = jarCacheArgs({}, { create: false });
    assert.deepEqual(args, [`-DbundlerRepoDir=${path.resolve('server_data/jar-cache')}`]);
});

test('MC_TEST_JAR_CACHE picks another folder, made if missing', () => {
    const root = tempDir('jar-cache-test-');
    const dir = path.join(root, 'nested', 'cache');
    try {
        const args = jarCacheArgs({ MC_TEST_JAR_CACHE: dir });
        assert.deepEqual(args, [`-DbundlerRepoDir=${dir}`]);
        assert.ok(existsSync(dir), 'the folder is created so the server does not have to');
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});

test('MC_TEST_JAR_CACHE=off gives the old behavior: each server unpacks its own copy', () => {
    assert.deepEqual(jarCacheArgs({ MC_TEST_JAR_CACHE: 'off' }), []);
});

test('a folder with "!" in its path is refused, since Paper will not start from one', () => {
    assert.throws(() => jarCacheArgs({ MC_TEST_JAR_CACHE: '/tmp/bad!dir' }, { create: false }), /!/);
});

test('the jar named is the one started, when its name is for the version played or for none', () => {
    const none = () => false, all = () => true;
    assert.equal(serverJar('26.4', {}, none), path.resolve('server_data/local-test/server.jar'));
    assert.equal(serverJar('26.4', { MC_TEST_SERVER_JAR: '/jars/server.jar' }, all), '/jars/server.jar');
    assert.equal(serverJar('26.4', { MC_TEST_SERVER_JAR: '/jars/launcher-26.4.jar' }, all), '/jars/launcher-26.4.jar');
    assert.equal(serverJar('1.21.11', { MC_TEST_SERVER_JAR: '/jars/paper-1.21.11-130.jar' }, all), '/jars/paper-1.21.11-130.jar');
});

test('a jar named for another game version gives way to the jar for the version played', () => {
    // A machine's settings name one jar. The tests move to a newer game, or a run asks for an older one
    // (MC_TEST_VERSION), and the jar for it is found by its name: beside the one named first.
    const has = (...files) => file => files.includes(file);
    const env = { MC_TEST_SERVER_JAR: '/jars/launcher-26.3.jar' };
    assert.equal(serverJar('26.4', env, has('/jars/launcher-26.4.jar', path.resolve('server_data/jar-cache/launcher-26.4.jar'))),
        '/jars/launcher-26.4.jar');
    assert.equal(serverJar('26.3', { MC_TEST_SERVER_JAR: '/jars/server-26.4.jar' }, has('/jars/server-26.3.jar')), '/jars/server-26.3.jar');
    // Then the shared folder, the one MC_TEST_JAR_CACHE names before the default one.
    const shared = path.resolve('server_data/jar-cache/launcher-26.4.jar');
    assert.equal(serverJar('26.4', env, has(shared)), shared);
    assert.equal(serverJar('26.4', { ...env, MC_TEST_JAR_CACHE: '/cache' }, has('/cache/launcher-26.4.jar', shared)), '/cache/launcher-26.4.jar');
    assert.equal(serverJar('26.4', { ...env, MC_TEST_JAR_CACHE: 'off' }, has(shared)), shared);
    // With no jar for the version, the one named is started, and the fixture says what it turned out to be.
    assert.equal(serverJar('26.4', env, has()), '/jars/launcher-26.3.jar');
});

test('a server of another game version than the tests play is told apart by its log', () => {
    const log = version => `[10:27:34] [Server thread/INFO]: Starting minecraft server version ${version}\n`;
    assert.equal(serverVersionMismatch(log('26.4'), '26.4'), null);
    assert.match(serverVersionMismatch(log('26.3'), '26.4'), /is Minecraft 26\.3 and the tests play 26\.4.*MC_TEST_SERVER_JAR.*MC_TEST_VERSION=26\.3/);
    // 26.1 and 26.1.2 speak one protocol: a bot told one joins a server of the other.
    assert.equal(serverVersionMismatch(log('26.1.2'), '26.1'), null);
    // A log that doesn't say (not started yet, or a server that words it differently) is no mismatch.
    assert.equal(serverVersionMismatch('', '26.4'), null);
});
