// SPDX-License-Identifier: CC0-1.0
// The framework's public face: what a module, and the code that hosts modules, imports of it.
export { defineModule } from './module.js';
export { createKernel, kernelOf, LIFETIMES } from './kernel.js';
export { followBot } from './bot_lifetimes.js';
export { loadExtraModules, EXTRA_MODULES_DIR } from './extra_modules.js';
export { createScope } from './scope.js';
