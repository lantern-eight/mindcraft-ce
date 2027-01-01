// SPDX-License-Identifier: CC0-1.0
// Connecting to a Minecraft Bedrock Edition server.
//
// The bot was written for Java Edition. mineflayer hides most of the difference: asked for the Bedrock
// edition it speaks Bedrock's protocol and offers the same `bot` as on Java. What it can't hide is how a
// bot is *started*, because the two editions name versions differently, listen on different ports, sign in
// differently, and need different wiring around the connection. All of that is here, so the inherited
// start-up code needs one line to hand over (see docs/core-hooks.md) and stays as it is for Java.
//
// This file decides nothing about what the bot may know or do. It only gets it connected.
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import minecraftData from 'minecraft-data';
import { createBot as createMineflayerBot } from 'mineflayer';
import { pathfinder } from 'mineflayer-pathfinder';
import { plugin as pvp } from 'mineflayer-pvp';
import { plugin as collectblock } from 'mineflayer-collectblock';
import { guardBotActions } from '../action_context.js';
import { javaShapes, keepOpensHeard, recipesLikeGameData } from './java_shapes.js';
import { bedrockEater, oneMealAtATime } from './eating.js';
import { itemTagsFor } from './item_tags.js';
import { placeClearWith } from '../library/place_clear.js';
import './edition.js'; // fair play, world memory and chest sorting read Bedrock's game data through it
import { bedrockNamesFor } from './names.js';
import { loadReflectMetadataForLockdown } from './lockdown_ready.js';
import { translateNamesWith } from '../edition/java_names.js';
import { armorPlugin } from '../../utils/armor_pickup.js';
import { startBotWatches } from '../../utils/bot_watches.js';

const require = createRequire(import.meta.url);

// The port a Bedrock server listens on unless told otherwise. Java's is 25565, and this fork's sample
// settings use another one again, so a port can't simply be carried over from a Java setup.
export const DEFAULT_BEDROCK_PORT = 19132;

/** Is this bot set to play Bedrock Edition? Anything else, a missing setting included, means Java. */
export function isBedrock(settings) {
    return settings?.minecraft_edition === 'bedrock';
}

/**
 * Where each edition's server is taken to be while the settings don't say: its version and its port. Java's
 * are what this fork's sample settings always held; Bedrock's are whatever version the server runs, on its
 * usual port.
 */
export const EDITION_SERVER = {
    java: { minecraft_version: '26.4', port: 55916 },
    bedrock: { minecraft_version: 'auto', port: DEFAULT_BEDROCK_PORT },
};

/** Is this version or port left to the edition: null, missing, or an empty field of a form? */
export function leftToEdition(value) {
    return value === null || value === undefined || value === '';
}

/**
 * Fills in, in place, a `minecraft_version` and a `port` that are left to the edition with that edition's from
 * EDITION_SERVER, so that `minecraft_edition` alone switches a setup from one edition to the other. A value that
 * is set is kept, whatever it is: on Java, "auto" and -1 mean what they always did. For a copy of the settings,
 * made for the bot that connects: what was left open stays so where the settings are kept.
 */
export function followEdition(settings) {
    const server = EDITION_SERVER[isBedrock(settings) ? 'bedrock' : 'java'];
    for (const key of ['minecraft_version', 'port']) {
        if (leftToEdition(settings[key])) settings[key] = server[key];
    }
    return settings;
}

/** Does the installed game data have this version for the edition ("java" or "bedrock")? */
export function knowsVersion(edition, version) {
    const versions = minecraftData.versionsByMinecraftVersion[edition === 'bedrock' ? 'bedrock' : 'pc'];
    return versions[String(version).replace(/^bedrock_/, '')] !== undefined;
}

/**
 * The same Bedrock version under the two names the libraries use.
 *
 * Game data files keep both editions side by side and tell them apart by a `bedrock_` prefix, while the
 * protocol library wants the bare number. People write the bare number ("1.26.60"), so that is what
 * `minecraft_version` holds; the prefixed form is accepted too.
 *
 * "auto", or nothing, gives nulls: the protocol library then asks the server which version it runs.
 *
 * A version the installed game data doesn't have is refused here, with a message that says what to set.
 * The usual cause is a Java version number left in the setting, and without this check that surfaces much
 * later as an error from deep inside a library.
 */
export function bedrockVersion(version) {
    if (!version || version === 'auto') return { number: null, dataName: null };
    const number = String(version).replace(/^bedrock_/, '');
    if (!knowsVersion('bedrock', number)) {
        const newest = minecraftData.versions.bedrock.find(v => v.releaseType === 'release')?.minecraftVersion;
        throw new Error(`minecraft_version is "${version}", which is not a Bedrock Edition version the installed game data knows. ` +
            `Set it to the server's Bedrock version${newest ? ` (the newest known is "${newest}")` : ''}, or to "auto".`);
    }
    return { number, dataName: `bedrock_${number}` };
}

/**
 * Are the libraries that play Bedrock Edition installed? package.json pins them (docs/library-forks.md), so
 * they are missing only from an install that left them out or replaced them with the released libraries,
 * which play Java Edition alone: mineflayer there has no Bedrock adapter, and a Bedrock bot would fail deep
 * inside it, with an error that says nothing of the reason.
 */
export function bedrockLibrariesInstalled() {
    try {
        require.resolve('mineflayer/lib/bedrock_plugins/client_input.js');
        return true;
    } catch {
        return false;
    }
}

export const BEDROCK_LIBRARIES_MISSING = 'minecraft_edition is "bedrock", but the libraries that play Bedrock Edition ' +
    'are not installed. Run `SKIP_BUILD=1 npm install` to install them, or set minecraft_edition to "java".';

/**
 * The three settings that say where the bot will connect, made ready for a Bedrock server.
 *
 * For Java, the code that starts agents first asks the server what it is and writes the answer over these
 * settings. The question is a Java one, and a Bedrock server doesn't answer it, so on Bedrock the settings
 * are taken as they stand. -1 means "find the port" on Java, by scanning; here it means the Bedrock default.
 *
 * A version that can't work is refused here, so the mistake is reported once, by the code that starts
 * agents, before a process is started for a bot that could never join. So is a checkout without the
 * Bedrock libraries. (`librariesInstalled` is only a parameter so that a test can say either.)
 */
export function bedrockServer(settings, { librariesInstalled = bedrockLibrariesInstalled } = {}) {
    bedrockVersion(settings.minecraft_version);
    if (!librariesInstalled()) throw new Error(BEDROCK_LIBRARIES_MISSING);
    return {
        host: settings.host,
        port: settings.port > 0 ? settings.port : DEFAULT_BEDROCK_PORT,
        minecraft_version: settings.minecraft_version,
    };
}

// RakNet, the older of the two ways to reach a Bedrock server, has a fast compiled backend that is only
// built on some machines; docs/core-hooks.md says which. Is it here?
function hasCompiledRakNet() {
    try {
        require('raknet-native');
        return true;
    } catch {
        return false;
    }
}

/**
 * The options mineflayer needs to create a Bedrock bot from this fork's settings.
 *
 * `compiledRakNet` is only a parameter so that a test can say which kind of machine it is on.
 */
export function bedrockBotOptions(settings, username, { compiledRakNet = hasCompiledRakNet() } = {}) {
    const { dataName } = bedrockVersion(settings.minecraft_version);
    const options = {
        edition: 'bedrock',
        username,
        host: settings.host,
        port: settings.port > 0 ? settings.port : DEFAULT_BEDROCK_PORT,
        // The same setting as on Java. "microsoft" signs in with an Xbox account, which a server in online
        // mode requires; the library prints a code to enter in a browser the first time, then remembers.
        // mineflayer's own default for Bedrock is offline, so this has to be said either way.
        offline: settings.auth !== 'microsoft',
    };
    // Left out for "auto": naming no version is how the library is asked to find it.
    if (dataName) options.version = dataName;
    // Without the compiled backend the library falls back to a JavaScript one by itself, but only after
    // trying the missing one and printing a long error about it. Naming the JavaScript backend up front
    // makes the connection use it at once. The look for the server before connecting doesn't read this
    // option yet and still tries the compiled backend, which fails quietly there
    // (PrismarineJS/bedrock-protocol#846); a current server is found over HTTP anyway.
    if (!compiledRakNet) options.raknetBackend = 'jsp-raknet';
    return options;
}

/**
 * Let the connection go ahead when the server shows its key.
 *
 * A current dedicated server takes a direct connection by a short exchange over HTTP on its game port,
 * and signs its side with a key. The protocol library stops there unless the program using it says the
 * key is acceptable, because over plain HTTP nothing else vouches for it.
 *
 * There is nothing here to check it against. A stock dedicated server makes a new key every time it
 * starts, so a key remembered from last time would refuse the same server after every restart. So the key
 * is accepted and printed. That is the trust a bot gives any server it is pointed at on a home network:
 * whoever answers at that address. A key someone has pinned in the options is left to the library, which
 * enforces it.
 *
 * It is set on the client after it is made, not passed in as an option: an option under `nethernet`
 * would also tell the library to try that transport only, and a server that speaks the older one could
 * no longer be reached. The library reads this when it opens the connection, which is after it has
 * looked for the server, so setting it straight away is early enough.
 */
export function acceptServerKey(client, log = console.log) {
    const nethernet = client?.options?.nethernet;
    if (!nethernet || nethernet.serverKey || nethernet.onServerKey) return;
    nethernet.onServerKey = (fingerprint, origin) => {
        log(`[bedrock] The server at ${origin} identified itself with key ${fingerprint}.`);
        return true;
    };
}

/**
 * The bot's game data as the rest of the code may read it: everything in the registry, with recipes
 * answered differently.
 *
 * The recipes in the installed game data are for an old Bedrock version and are laid out another way than
 * Java's, which is the way the skills read them. A Bedrock server sends its own recipes when the bot joins;
 * those are handed out here, in Java's layout (see java_shapes.js).
 *
 * The object handed back reads through to the registry for everything else, so the numbers the server
 * handed out are still the ones in use. Biomes are the registry's own: the world answers with a biome's
 * number (java_shapes.js), and a number the table lacks reads as "unknown" where Mindcraft names it.
 */
export function gameDataFor(registry, bot = null) {
    const recipes = new Proxy({}, {
        get: (_target, key) => (typeof key === 'string' && /^-?\d+$/.test(key) ? recipesLikeGameData(bot, Number(key)) : undefined),
    });
    return Object.create(registry, {
        recipes: { value: recipes, enumerable: true },
    });
}

/**
 * A name for the world the bot joined, from what a Bedrock server says when the bot joins, or null when
 * it gives nothing to go by.
 *
 * World memory keeps one set of files per world, and tells worlds apart by this name (`bot.worldIdentity`).
 * A Java server sends a hash of the world's seed for it. A Bedrock server sends the seed itself, which a
 * file name has no need to show, so it is hashed here. The level's name is no use: it is often a dedicated
 * server's default, the same on every server. A seed of 0 is what a server sends to keep its seed to itself; then the world
 * is told apart by the server's address, as on Java.
 */
export function worldIdentityOf(startGame) {
    const seed = startGame?.seed; // a 64-bit number, as two 32-bit halves or as one big number
    if (seed === undefined || seed === null) return null;
    const text = Array.isArray(seed) ? seed.join(':') : String(seed);
    if (/^[0:]+$/.test(text)) return null;
    return createHash('sha256').update(text).digest('hex').slice(0, 16);
}

/**
 * Have a bot come back as the player it was.
 *
 * A server in offline mode has no account to know a player by. A Bedrock one goes by an ID that the client makes up for
 * itself (`SelfSignedId`), and not by the name. The protocol library makes up a new one for each connection, so a bot
 * that joined again was a new player to the server, with an empty bag, at the world's spawn. Here it is made from the
 * name, as a Java server in offline mode makes its own. With a Microsoft account the account is what counts.
 */
export function comeBackAsTheSamePlayer(client, username) {
    // The library lays these over what it sends about the player when it logs in, which is later.
    const about = client?.options?.offline && client.options.skinData;
    if (!about) return;
    const hash = createHash('md5').update(`OfflinePlayer:${username}`).digest('hex');
    about.SelfSignedId = [hash.slice(0, 8), hash.slice(8, 12), `3${hash.slice(13, 16)}`, `a${hash.slice(17, 20)}`, hash.slice(20)].join('-');
}

/**
 * Create the bot for a Bedrock server and wire up what every bot needs.
 *
 * `useGameData` is given the bot's game data once the bot knows its version. On Bedrock the server hands
 * out the numbers for items and block states when the bot joins, and the bot's registry is where they
 * land. Game data loaded afresh by version name, as the Java start-up does, would hold different numbers
 * for the same things, so the rest of the code must read the bot's own copy (see gameDataFor).
 *
 * What the Java start-up does and this leaves out, on purpose:
 *   - the Fabric registry handshake: Fabric is a Java mod loader;
 *   - the position-packet throttle: it works around a Java server's packet limit, and Bedrock movement
 *     is a different packet on a fixed tick;
 *   - the filter for unreadable packets: it names errors of the Java protocol library;
 *   - the world's seed from Java's login packet, which world memory uses to tell worlds apart. Bedrock
 *     sends its seed when the game starts instead, and worldIdentityOf makes the name from that.
 *
 * `createBot` is only a parameter so that a test can stand in for mineflayer.
 */
export function initBedrockBot(username, settings, useGameData, { createBot = createMineflayerBot } = {}) {
    // Before the connection loads its libraries, so that model-written code can run (lockdown_ready.js).
    loadReflectMetadataForLockdown();
    const bot = createBot(bedrockBotOptions(settings, username));
    acceptServerKey(bot._client);
    comeBackAsTheSamePlayer(bot._client, username);
    // The tick loop in its two phases around the plugins, and the mob watches, as on Java (src/utils/bot_watches.js):
    // the tick reflexes run on the loop, and a fight counts only a kill the death watch saw (mobs.hasDied).
    startBotWatches(bot);

    // The same plugins as on Java, in the same order, except the one that eats. Each of these four was
    // reported working on the Bedrock adapter by the adapter's author. The one that eats can't be loaded
    // on Bedrock: it stops while loading, on a helper that compares the game version with Java version
    // numbers. The agent sets eating up by name when it starts, so this fork's own eater for Bedrock is
    // put where it looks (eating.js).
    bot.loadPlugin(pathfinder);
    bot.loadPlugin(pvp);
    bot.loadPlugin(collectblock);
    bot.loadPlugin(armorPlugin);
    bot.loadPlugin(javaShapes); // where the adapter's answers have another shape than on Java
    // A block placed under itself in mid-jump waits until the bot is clear of it. Bedrock's placing pauses 120 ms
    // after its look before the click goes out: about three game ticks. It turns to the face clicked first, as
    // before: Java's click at the crosshair, with no turn, hasn't been tried on the Bedrock adapter's placing.
    bot.loadPlugin(placeClearWith({ clickLagTicks: 3, clickAtCrosshair: false }));
    bot.loadPlugin(oneMealAtATime); // before anything eats: the eater, the skills and the model all go through it
    bot.autoEat = bedrockEater(bot);

    bot.once('spawn', () => {
        guardBotActions(bot);
        keepOpensHeard(bot); // after the guard, which wraps the opens the adapter calls without waiting
    });
    bot.once('resourcePack', () => {
        bot.acceptResourcePack();
    });
    bot.once('login', () => {
        // What each tag in a recipe means, where the adapter's crafting looks for it (item_tags.js).
        bot.registry.itemTags = itemTagsFor(bot.registry);
        useGameData(gameDataFor(bot.registry, bot));
        // Code that goes by a block's name alone knows Java's; this bot's are Bedrock's (names.js).
        translateNamesWith(bedrockNamesFor(bot.registry.version?.minecraftVersion));
    });
    bot._client?.once?.('start_game', packet => {
        const identity = worldIdentityOf(packet);
        if (identity) bot.worldIdentity = identity;
    });

    return bot;
}
