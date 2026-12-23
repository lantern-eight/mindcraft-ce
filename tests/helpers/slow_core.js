// SPDX-License-Identifier: CC0-1.0
// Holding one run of the fleet to one core of its machine, with busy programs on that core beside it
// (fleet.js, --slow): what a bot has on a home computer that is full of other things, without filling the machine.
//
// It is the company on the core that brings such bugs out, not the one core. A Bedrock scene that failed 7 times
// in 14 with two machines kept wholly busy passed 11 of 11 with a core to itself, and failed 9 of 9 with two busy
// programs or more on that core, on a machine with the rest of its cores idle.
//
// Linux only (WSL too): it takes `taskset` and `lscpu`, and macOS has no way to hold a program to a core.

/** How many busy programs share the core unless --slow= says. */
export const SLOW_HOGS = 2;

/** --slow or --slow=N, as a number of busy programs; 0 when it isn't asked for. */
export function slowAsked(argv = process.argv) {
    if (argv.includes('--slow')) return SLOW_HOGS;
    const asked = argv.find(a => a.startsWith('--slow='))?.slice('--slow='.length);
    if (asked === undefined) return 0;
    const hogs = Number(asked);
    if (!Number.isInteger(hogs) || hogs < 1) throw new Error(`--slow= takes how many busy programs share a run's core, 1 or more, not "${asked}"`);
    return hogs;
}

// One processor of each core (a core with two threads is two processors, which slow each other), all but the
// first core, which is left to the machine.
const CORES = `lscpu -p=CPU,CORE,SOCKET | awk -F, '!/^#/ && !seen[$2 "," $3]++ { print $1 }' | tail -n +2`;

/** A shell line that prints how many slow runs a machine has room for at once: none where it can't hold a run to a core. */
export const countCores = `if command -v taskset >/dev/null && command -v lscpu >/dev/null; then echo "cores $(${CORES} | wc -l)"; else echo "cores 0"; fi`;

/**
 * The shell lines that put the script they are in, and everything it starts from then on, on a core no other slow
 * run has, with `hogs` busy programs. A Bedrock server is not started by the script but by Docker, so it is told
 * the core (BEDROCK_TEST_CPUS, bedrock_server.js). With no core free they do as `busy` says, which has to end the script.
 * The busy programs end by themselves once the script has.
 */
export function takeCore(hogs, { busy, locks = '/tmp/mindcraft-fleet-core-' }) {
    return [
        'core=""',
        `for cpu in $(${CORES}); do`,
        // A link's target is written with the link, so a lock is never seen without the process it belongs to.
        `  held="${locks}$cpu"`,
        '  if ! ln -sn $$ "$held" 2>/dev/null; then',
        '    if kill -0 "$(readlink "$held")" 2>/dev/null; then continue; fi',
        '    rm -f "$held"; ln -sn $$ "$held" 2>/dev/null || continue',
        '  fi',
        '  core=$cpu; break',
        'done',
        `if [ -z "$core" ]; then held=""; ${busy}; fi`,
        'taskset -cp "$core" $$ >/dev/null',
        'export BEDROCK_TEST_CPUS="$core"',
        'hogs=""',
        `for n in $(seq ${hogs}); do`,
        `  sh -c 'while kill -0 "$1" 2>/dev/null; do i=0; while [ $i -lt 100000 ]; do i=$((i + 1)); done; done' busy $$ </dev/null >/dev/null 2>&1 &`,
        '  hogs="$hogs $!"',
        'done',
    ];
}

/** What the script's own trap has to do as it ends: let go of the core, and end the busy programs. Harmless when none was taken. */
export const LET_GO = '[ -z "${held:-}" ] || rm -f "$held"; [ -z "${hogs:-}" ] || kill $hogs 2>/dev/null';
