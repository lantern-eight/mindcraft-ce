// SPDX-License-Identifier: CC0-1.0
// The throwaway Bedrock servers the live scripts start (tests/helpers/bedrock_server.js) and how a script picks
// between one of those and a server BEDROCK_TEST_HOST names (tests/live/bedrock_fixture.js). No Docker and no
// server: only what would be asked of Docker, and the choice made from the environment.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { IMAGE, LABEL, PLATFORM, SERVER_VERSION, cacheVolume, consoleArgs, containerArgs } from '../helpers/bedrock_server.js';
import { bedrockTestServer } from '../live/bedrock_fixture.js';

const args = containerArgs({ name: 'mindcraft-bedrock-test-1-24000', port: 24000, owner: 'host:1' });
const envOf = list => Object.fromEntries(list.flatMap((arg, i) => list[i - 1] === '-e' ? [arg.split(/=(.*)/s).slice(0, 2)] : []));
const valuesOf = (list, flag) => list.flatMap((arg, i) => list[i - 1] === flag ? [arg] : []);

test('a throwaway server makes the flat world the scenes are built for, as the committed server does', () => {
    const env = envOf(args);
    assert.equal(env.LEVEL_TYPE, 'FLAT');
    assert.equal(env.LEVEL_SEED, undefined);
    assert.equal(env.GAMEMODE, 'survival');
    assert.equal(env.DIFFICULTY, 'peaceful');
    assert.equal(env.ONLINE_MODE, 'false');
    assert.equal(env.ALLOW_LIST, 'false', 'the server will not start with an allow list and no accounts');
    assert.equal(env.ALLOW_CHEATS, 'true', 'the scenes are built from the console');
    assert.equal(env.VIEW_DISTANCE, '8');
    assert.equal(env.VERSION, SERVER_VERSION);
    assert.equal(env.EULA, 'TRUE');
});

test('a throwaway server can make the routing land instead', () => {
    const env = envOf(containerArgs({ name: 'n', port: 24000, owner: 'host:1', world: { levelType: 'DEFAULT', seed: 8091, viewDistance: 10 } }));
    assert.equal(env.LEVEL_TYPE, 'DEFAULT');
    assert.equal(env.LEVEL_SEED, '8091');
    assert.equal(env.VIEW_DISTANCE, '10');
});

test('a throwaway server is held to the processors a slow run gives it, and to none otherwise', () => {
    assert.deepEqual(valuesOf(containerArgs({ name: 'n', port: 24000, owner: 'host:1', cpus: '3' }), '--cpuset-cpus'), ['3']);
    assert.deepEqual(valuesOf(containerArgs({ name: 'n', port: 24000, owner: 'host:1', cpus: undefined }), '--cpuset-cpus'), []);
});

test('a throwaway server listens on its own two ports, on this machine only', () => {
    const env = envOf(args);
    assert.equal(env.SERVER_PORT, '24000');
    assert.equal(env.SERVER_UDP_PORTS, '24001', 'the connection itself goes over the port after the game port');
    assert.deepEqual(valuesOf(args, '-p').sort(),
        ['127.0.0.1:24000:24000/tcp', '127.0.0.1:24000:24000/udp', '127.0.0.1:24001:24001/udp']);
});

test('a throwaway server is labeled to be found again, and starts from the cached server program', () => {
    assert.equal(args[0], 'create');
    assert.deepEqual(valuesOf(args, '--label'), [`${LABEL}=1`, `${LABEL}.owner=host:1`]);
    assert.deepEqual(valuesOf(args, '--platform'), [PLATFORM]);
    assert.deepEqual(valuesOf(args, '--mount'), [`type=volume,src=${cacheVolume()},dst=/cache,readonly`]);
    const image = args.indexOf(IMAGE);
    assert.ok(image > 0);
    assert.match(args.at(-1), /cp -a \/cache\/\. \/data\/ && exec \/opt\/demoter-entry\.sh/);
});

test('a console line is passed to the container as an argument of its own, never written into the script', () => {
    const line = 'say "x"; rm -rf / $(whoami)';
    const command = consoleArgs('box', line);
    assert.deepEqual(command.slice(0, 4), ['exec', 'box', 'sh', '-c']);
    assert.ok(!command[4].includes(line));
    assert.deepEqual(command.slice(5), ['_', line]);
});

test('the throwaway server runs the same server version as the committed compose file', () => {
    const compose = readFileSync('tests/live/bedrock-server/docker-compose.yml', 'utf8');
    assert.equal(compose.match(/VERSION: "([^"]+)"/)[1], SERVER_VERSION);
    assert.match(compose, new RegExp(`image: ${IMAGE.replace(/[.:/]/g, '\\$&')}`));
});

test('BEDROCK_TEST_HOST points a script at that server instead of starting one', async () => {
    const server = await bedrockTestServer({ env: { BEDROCK_TEST_HOST: '127.0.0.1', BEDROCK_TEST_PORT: '19232', BEDROCK_TEST_CONSOLE: 'true' } });
    assert.equal(server.throwaway, false);
    assert.equal(server.host, '127.0.0.1');
    assert.equal(server.port, 19232);
    assert.equal(server.version, 'auto');
    assert.equal(server.hasConsole, true);
    await server.command('say hello', 0);
    await server.stop(); // leaves a server it didn't start alone
    await assert.rejects(server.fresh(), /BEDROCK_TEST_RESET/);
});

test('a server BEDROCK_TEST_HOST names is reset by BEDROCK_TEST_RESET', async () => {
    const server = await bedrockTestServer({ env: { BEDROCK_TEST_HOST: 'h', BEDROCK_TEST_RESET: 'exit 0' } });
    assert.equal(server.hasConsole, false);
    await server.fresh();
    const failing = await bedrockTestServer({ env: { BEDROCK_TEST_HOST: 'h', BEDROCK_TEST_RESET: 'echo broken >&2; exit 3' } });
    await assert.rejects(failing.fresh(), /the reset failed: broken/);
});
