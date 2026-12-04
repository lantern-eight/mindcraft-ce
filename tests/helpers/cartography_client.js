// SPDX-License-Identifier: CC0-1.0
// Mindcraft-CE's cartography client, for the routing head-to-head, taken from Mindcraft-CE's own git history
// rather than copied into this repository.
//
// The client is the part of Cartography for Mindcraft that lives in Mindcraft-CE (MIT, by milkucha): the feed
// that sends the map the chunks a bot loads, merged as mindcraft-ce#148, and the routed travel that walks a
// long trip by the map's waypoints, which is still to come (its first version was mindcraft-ce#141). Until
// this fork has merged them, the head-to-head reads them out of git into server_data/, which is not tracked,
// and points their imports of Mindcraft-CE's own modules at this checkout's, so their walking goes through
// the same travel skill (and, under fair play, the same fair legs) as everything else here.
//
// Needs the refs fetched: `git fetch upstream develop` and `git fetch upstream refs/pull/141/head:refs/cartography/pr-141`.
// A checkout without them (a test machine with no upstream remote) uses the files already written out, when
// server_data/cartography-client/ has been copied over from one that has them.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

// Each file of the client and the ref it comes from. The feed is #148's, as merged; the routing is #141's,
// the only published version of it, which imports what #148 also exports.
const FILES = [
    ['upstream/develop', 'src/agent/topography/service.js'],
    ['upstream/develop', 'src/agent/topography/feed.js'],
    ['upstream/develop', 'src/agent/topography/seen.js'],
    ['refs/cartography/pr-141', 'src/agent/library/route_travel.js'],
];

/**
 * Writes the client out under server_data/ and returns the paths to import it from.
 * @returns {{ refs: object, service: string, feed: string, routeTravel: string }}
 */
export function cartographyClient({ root = path.resolve('server_data/cartography-client') } = {}) {
    const settings = pathToFileURL(path.resolve('src/agent/settings.js')).href;
    const skills = pathToFileURL(path.resolve('src/agent/library/skills.js')).href;
    const at = file => pathToFileURL(path.join(root, file)).href;
    const paths = { service: at('agent/topography/service.js'), feed: at('agent/topography/feed.js'), routeTravel: at('agent/library/route_travel.js') };
    // The files as git has them are kept too, under raw/, so a machine without the refs can point them at its
    // own checkout.
    const refsFile = path.join(root, 'refs.json');
    const raw = file => path.join(root, 'raw', file);
    let refs = {};
    let fromGit = true;
    for (const [ref, file] of FILES) {
        let text;
        if (fromGit) {
            try {
                text = execFileSync('git', ['show', `${ref}:${file}`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
                refs[file] = execFileSync('git', ['rev-parse', '--short', ref], { encoding: 'utf8' }).trim();
                mkdirSync(path.dirname(raw(file)), { recursive: true });
                writeFileSync(raw(file), text);
            } catch {
                if (!existsSync(refsFile)) throw new Error(`Can't read ${file} from ${ref}: fetch it first (see tests/helpers/cartography_client.js)`);
                fromGit = false;
                refs = JSON.parse(readFileSync(refsFile, 'utf8'));
            }
        }
        if (!fromGit) text = readFileSync(raw(file), 'utf8');
        // Their imports of Mindcraft-CE's own modules point at this checkout's; their imports of each other stay.
        text = text.replaceAll("from '../settings.js'", `from '${settings}'`).replaceAll("import('./skills.js')", `import('${skills}')`);
        const out = path.join(root, file.replace(/^src\//, ''));
        mkdirSync(path.dirname(out), { recursive: true });
        writeFileSync(out, text);
    }
    if (fromGit) writeFileSync(refsFile, JSON.stringify(refs, null, 1));
    return { refs, ...paths };
}
