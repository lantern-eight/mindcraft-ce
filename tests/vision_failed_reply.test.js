// SPDX-License-Identifier: CC0-1.0
// A provider answers a failed request with a line of its own. In place of a description, that is a failed look.
import test from 'node:test';
import assert from 'node:assert/strict';
import { agentOn, openaiModel } from './helpers/model_stub.js';
import { tempDir } from './helpers/temp_dir.js';

const root = process.cwd();
test.before(() => process.chdir(tempDir('vision-failed-')));
test.after(() => process.chdir(root));

test('a picture nobody described is a failed look, not a description', async () => {
    const agent = agentOn({ chat: openaiModel('m') });
    agent.prompter.vision_model = { sendVisionRequest: () => Promise.resolve('My brain disconnected, try again.') };
    await assert.rejects(agent.prompter.requestVision([], 'Describe.', Buffer.from([1])), /My brain disconnected/);
});

test('the look commands\' picture goes the same way', async () => {
    const agent = agentOn({ chat: openaiModel('m') });
    agent.prompter.vision_model = { sendVisionRequest: () => Promise.resolve('An unexpected error occurred, please try again.') };
    await assert.rejects(agent.prompter.promptVision([], Buffer.from([1])), /unexpected error/);
    agent.prompter.vision_model = { sendVisionRequest: () => Promise.resolve('A cow on a hill.') };
    assert.equal(await agent.prompter.promptVision([], Buffer.from([1])), 'A cow on a hill.');
});
