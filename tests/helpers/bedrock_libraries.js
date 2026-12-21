// SPDX-License-Identifier: CC0-1.0
// Whether the libraries that play Bedrock Edition are installed. package.json pins them for both editions (docs/library-forks.md),
// so this matters only for an install that left them out; a test that needs them is skipped there, with this as
// the reason. Use it as `{ skip: needsBedrockLibraries }`.
import { bedrockLibrariesInstalled } from '../../src/agent/bedrock/connect.js';

export const needsBedrockLibraries = bedrockLibrariesInstalled()
    ? false
    : 'needs the Bedrock Edition libraries, which this install left out';
