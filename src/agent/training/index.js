// SPDX-License-Identifier: CC0-1.0
// Training traces, as a module of the agent (src/agent/modules.js), and the module's public face: what reads a
// run back, rates it or sets its scenario. docs/training-traces.md describes what a trace holds.
export { training as default, installTrainingTraces } from './install.js';
export { TraceRecorder, SCHEMA, runId } from './recorder.js';
export { scrubber, withoutSecretFields } from '../../utils/secrets.js';
export { Traces } from './traces.js';
export { BUILT_IN_RULES, hostOf, labelAddress, trainingUseOf, ruleProblem } from './provider_rules.js';
export { readRun, readLines, listRuns } from './read.js';
export { appendLabel, writeScenario } from './annotate.js';
