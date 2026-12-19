// SPDX-License-Identifier: CC0-1.0
// Whether the libraries that play Bedrock Edition are installed. Only the bedrock branch pins them, so on
// main a test that needs them is skipped, with this as the reason. Use it as `{ skip: needsBedrockLibraries }`.
import { bedrockLibrariesInstalled } from '../../src/agent/bedrock/connect.js';

export const needsBedrockLibraries = bedrockLibrariesInstalled()
    ? false
    : 'needs the Bedrock Edition libraries, which the bedrock branch pins';

// Whether mineflayer is Java Edition's pin. The bedrock branch installs the Bedrock adapter in its place, a
// mineflayer cut from 26.3's branch before some of the Java pin's fixes; a Bedrock bot never runs its Java
// plugins. A test of those plugins' fixes is skipped there, with this as the reason: `{ skip: needsJavaMineflayer }`.
export const needsJavaMineflayer = bedrockLibrariesInstalled()
    ? 'tests Java Edition\'s mineflayer pin, which the bedrock branch replaces with the Bedrock adapter'
    : false;
