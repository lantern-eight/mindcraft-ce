// SPDX-License-Identifier: CC0-1.0
// Training traces, the module's public face. docs/training-traces.md describes what a trace holds.
export { installTrainingTraces } from './install.js';
export { TraceRecorder, SCHEMA, runId, scrubber, withoutSecretFields } from './recorder.js';
export { Traces } from './traces.js';
export { BUILT_IN_RULES, hostOf, labelAddress, trainingUseOf, ruleProblem } from './provider_rules.js';
export { readRun, readLines, listRuns } from './read.js';
export { appendLabel, writeScenario } from './annotate.js';
