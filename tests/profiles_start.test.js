// SPDX-License-Identifier: CC0-1.0
// Every profile that comes with Mindcraft can start with the default settings. Native tools are on by default, and a bot whose
// chat model can't be sent any stops as it starts, unless its profile turns them off.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import settings from '../settings.js';
import { createModel, selectAPI } from '../src/models/_model_map.js';
import { supportsNativeTools } from '../src/models/_tool_request.js';

const root = new URL('../', import.meta.url);
const read = file => JSON.parse(readFileSync(new URL(file, root), 'utf8'));
const files = ['andy.json', ...readdirSync(new URL('profiles/', root)).filter(name => name.endsWith('.json')).map(name => `profiles/${name}`)];

// a model is made here and asked nothing, so any key will do
for (const key of Object.keys(read('keys.example.json'))) process.env[key] ||= 'none';

for (const file of files) {
    test(`${file} has a chat model that takes tools, or leaves them out`, () => {
        const profile = read(file);
        if (!(profile.use_function_calling ?? settings.use_function_calling)) return;
        assert.ok(supportsNativeTools(createModel(selectAPI(profile.model))));
    });
}
