import { getBlockId, getItemId, nameInPlay, normalizeMinecraftName, matchingNameHint } from "../../utils/mcdata.js";
import { actionsList } from './actions.js';
import { queryList } from './queries.js';
import { topographyList } from './topography.js';
import settings from '../settings.js';
import { terrainUnavailableMessage } from '../topography/service.js';
import { kernelOf } from '../framework/kernel.js';

let suppressNoDomainWarning = true;

// Mindcraft-CE's commands: the same for every agent, and never changed after the start.
const stockCommands = Object.freeze(queryList.concat(topographyList, actionsList));
const stockByName = new Map(stockCommands.map(command => [command.name, command]));
const stockActions = new Set(actionsList);

// Fork hook (docs/core-hooks.md, 10): the commands an agent's modules add are that agent's own. They are kept by
// the agent's kernel (src/agent/framework/), so the agent and its bot find the same ones, and an agent with no
// kernel has Mindcraft-CE's alone.
/** Kernel -> its own commands: name -> { command, action, under }, in the order added. */
const ownLists = new WeakMap();
const ownOf = agentOrBot => {
    const kernel = agentOrBot ? kernelOf(agentOrBot) : null;
    return kernel ? ownLists.get(kernel) ?? null : null;
};
/** What a name stands for: the entry on top, unless a module withholds it anywhere down the line, which wins. */
const held = entry => {
    for (let each = entry; each; each = each.under) if (!each.command) return each;
    return entry;
};

// Fork hook (docs/core-hooks.md, 64): a command the agent's `blocked_actions` names is left out wherever its
// commands are read, whoever adds it and whenever.
const UNBLOCKABLE = new Set(['!stop', '!stats', '!inventory', '!goal']);
/** The names among these that `blocked_actions` cannot block: the agent says so at its start. */
export const unblockableAmong = names => names.filter(name => UNBLOCKABLE.has(name));
const blocked = (agent, name) => !UNBLOCKABLE.has(name) && (agent?.blocked_actions ?? []).includes(name);

/**
 * The commands an agent has: Mindcraft-CE's, then those its modules added (one that took a stock command's name
 * stands at the end, in its place), less those its modules withheld and those it has blocked. With no agent, Mindcraft-CE's.
 * @param {object} [agent]
 * @returns {object[]}
 */
export function getCommands(agent = null) {
    const own = ownOf(agent);
    const commands = own
        ? [...stockCommands.filter(command => !own.has(command.name)), ...[...own.values()].map(entry => held(entry).command).filter(Boolean)]
        : stockCommands;
    return commands.filter(command => !blocked(agent, command.name));
}

const TOPOGRAPHY_COMMANDS = new Set(topographyList.map(command => command.name));

function topographyDisabled(agent) {
    const profile = agent?.prompter?.profile;
    const enabled = profile?.cartography_enabled ?? settings.cartography_enabled ?? false;
    return enabled === false;
}

/** True when a command is hidden for this agent: the map commands while `cartography_enabled` is off. */
export function isCommandHidden(agent, name) {
    const commandName = name.startsWith('!') ? name : `!${name}`;
    return TOPOGRAPHY_COMMANDS.has(commandName) && topographyDisabled(agent);
}

/** Message to return instead of running a command right now (map commands outside the overworld), else null. */
export function commandUnavailableMessage(agent, name) {
    const commandName = name.startsWith('!') ? name : `!${name}`;
    if (isCommandHidden(agent, commandName))
        return `Command ${commandName} is disabled for this agent.`;
    if (TOPOGRAPHY_COMMANDS.has(commandName))
        return terrainUnavailableMessage(agent);
    return null;
}

/** The command an agent has by this name (see getCommands), or undefined. */
export function getCommand(name, agent = null) {
    if (blocked(agent, name)) return undefined;
    const own = ownOf(agent)?.get(name);
    return own ? held(own).command ?? undefined : stockByName.get(name);
}

/**
 * Gives an agent a command of its own, for the `COMMANDS` registry (src/agent/commands/points.js), which is how
 * a module adds one. `action: true` says the command makes the bot do something, as opposed to answering a
 * question, so isAction() treats it like the built-in ones. A name the agent has already is an error, unless
 * `replace: true` says the command is meant to stand in that one's place; one command may, a second that tries
 * is an error. `withhold: true` takes the command of that name away from the agent instead (only its `name` is
 * read): a module under whose rules the command could only be refused. Any number of modules may withhold a name,
 * and while one does, the agent hasn't got it, whatever was added over it.
 * @param {object} kernel - the agent's kernel (`kernelOf(agent)`)
 * @param {object} command - `name` starting with "!", `perform(agent, ...args)`
 * @param {{action?: boolean, replace?: boolean, withhold?: boolean}} [options]
 * @returns {() => void} takes the command out again, and puts back the one it took the place of
 */
export function addCommand(kernel, command, { action = false, replace = false, withhold = false } = {}) {
    if (!command?.name?.startsWith('!') || (!withhold && typeof command.perform !== 'function'))
        throw new Error('A command needs a name starting with "!" and a perform function');
    if (!kernel) throw new Error(`The command ${command.name} is an agent's own: it is added through the agent's kernel`);
    if (!ownLists.has(kernel)) ownLists.set(kernel, new Map());
    const own = ownLists.get(kernel);
    const holder = own.get(command.name) ?? (stockByName.has(command.name) ? null : undefined);
    const taken = holder !== undefined;
    if (taken && !replace && !withhold)
        throw new Error(`the command ${command.name} is another's already (to take its place, register with replace: true)`);
    if (taken && !withhold && takenOver(own, command.name))
        throw new Error(`Command ${command.name} was taken over already: two commands can't both replace it`);
    const entry = { command: withhold ? null : command, action: !!action, under: holder ?? null, replaced: taken && !withhold };
    own.set(command.name, entry);
    return () => {
        if (own.get(command.name) === entry) {
            if (entry.under) own.set(command.name, entry.under);
            else own.delete(command.name);
            return;
        }
        // Something stands over it: it leaves the line, and what it stood over is under the one above it now.
        for (let other = own.get(command.name); other; other = other.under) {
            if (other.under === entry) { other.under = entry.under; break; }
        }
    };
}

/** Whether the command holding a name took it over from another (only one may). */
function takenOver(own, name) {
    for (let entry = own.get(name); entry; entry = entry.under) if (entry.replaced) return true;
    return false;
}

const commandRegex = /!(\w+)(?:\(((?:-?\d+(?:\.\d+)?|true|false|"[^"]*")(?:\s*,\s*(?:-?\d+(?:\.\d+)?|true|false|"[^"]*"))*)\))?/
const everyCommandRegex = new RegExp(commandRegex, 'g');
const argRegex = /-?\d+(?:\.\d+)?|true|false|"[^"]*"/g;
// What stands before a bare call: nothing on its line, or the end of a sentence.
const beforeBareRegex = /(?:^|[\n:\p{Sentence_Terminal}])\s*$/u;
// The numbers and booleans a bare call ends in, after its text.
const trailingValuesRegex = /(?:[\s,]+(?:-?\d+(?:\.\d+)?|true|false))+$/;

/**
 * The command that words give, as a match of commandRegex: the first call in them. A command named in a sentence without
 * the arguments it takes may only be spoken of ("I will use !collectBlocks to get logs"), so a call with arguments after
 * it goes first, and so does a !stop; with neither, the name is taken for the call. Everything that looks for a command
 * in words asks here, so they all find the same one.
 * @param {string} message
 * @param {object} [agent] - whose commands they are (see getCommands)
 * @returns {RegExpMatchArray | null}
 */
function matchCommand(message, agent = null) {
    let named = null;
    for (const match of message.matchAll(everyCommandRegex)) {
        const command = getCommand('!' + match[1], agent);
        if (match[2] || bareArgument(message, match, command) || match[1] === 'stop') return match;
        // Brackets that can't be read are a call all the same, with a mistake in it to tell of.
        const complete = command && (!numParams(command) || message[match.index + match[0].length] === '('
            || (commandParams(command).every(param => param.optional) && beforeBareRegex.test(message.slice(0, match.index))));
        if (complete && !named) return match;
        named ??= match;
    }
    return named;
}

/**
 * The command in some words, with its `!`, or null.
 * @param {string} message
 * @param {object} [agent] - whose commands they are
 */
export function containsCommand(message, agent = null) {
    const commandMatch = matchCommand(message, agent);
    return commandMatch ? '!' + commandMatch[1] : null;
}

/** What stands before the command in some words; all of them when there is none. */
export function wordsBeforeCommand(message, agent = null) {
    return message.slice(0, matchCommand(message, agent)?.index);
}

export function commandExists(commandName, agent = null) {
    if (!commandName.startsWith("!"))
        commandName = "!" + commandName;
    return getCommand(commandName, agent) !== undefined;
}

/**
 * Converts a string into a boolean.
 * @param {string} input
 * @returns {boolean | null} the boolean or `null` if it could not be parsed.
 * */
function parseBoolean(input) {
    switch(input.toLowerCase()) {
        case 'false': //These are interpreted as flase;
        case 'f':
        case '0':
        case 'off':
            return false;
        case 'true': //These are interpreted as true;
        case 't':
        case '1':
        case 'on':
            return true;
        default:
            return null;
    }
}

/**
 * @param {number} value - the value to check
 * @param {number} lowerBound
 * @param {number} upperBound
 * @param {string} endpointType - The type of the endpoints represented as a two character string. `'[)'` `'()'` 
 */
function checkInInterval(number, lowerBound, upperBound, endpointType) {
    switch (endpointType) {
        case '[)':
            return lowerBound <= number && number < upperBound;
        case '()':
            return lowerBound < number && number < upperBound;
        case '(]':
            return lowerBound < number && number <= upperBound;
        case '[]':
            return lowerBound <= number && number <= upperBound;
        default:
            throw new Error('Unknown endpoint type:', endpointType)
    }
}



/**
 * The bare form of a call, `!recall home`, for a command whose first parameter is a string and whose others are
 * optional: the rest of the line is that string, but for the values a command with more parameters ends in, which
 * go to those (`!attack zombie 3`). `!recall('home')`, with the quotes the documented form doesn't take, reads the
 * same. Only a command that starts a line or a sentence is read this way: one named inside a sentence ("what does
 * !goal do?") is being talked about, and the rest of that sentence is not its argument.
 * truncCommandMessage and parseCommandMessage both read it here, so a model's reply and a player's message end the
 * command in the same place.
 * @returns {{args: string[], length: number} | null} the arguments, and how many characters after the command's
 *     name they took; null when the call has brackets the regex read, is inside a sentence, or the
 *     command takes no bare argument
 */
function bareArgument(message, commandMatch, command) {
    if (commandMatch[2] || !command) return null;
    const params = commandParams(command);
    if (params[0]?.type !== 'string' || !params.slice(1).every(param => param.optional)) return null;
    if (!beforeBareRegex.test(message.slice(0, commandMatch.index))) return null;
    const rest = message.slice(commandMatch.index + commandMatch[0].length).match(/^(?:[ \t]+|(?=\())([^\n]*)/);
    // the punctuation that ends the line is the sentence's, not the argument's
    let value = rest?.[1].trim().replace(/\p{Sentence_Terminal}+$/u, '');
    if (value?.startsWith('(') && value.endsWith(')')) value = value.slice(1, -1).trim();
    if (!value) return null;
    const trailing = params.length > 1 ? value.match(trailingValuesRegex) : null;
    const args = trailing ? [value.slice(0, trailing.index), ...trailing[0].match(argRegex)] : [value];
    return { args, length: rest[0].length };
}

// todo: handle arrays?
/**
 * Returns an object containing the command, the command name, and the comand parameters.
 * If parsing unsuccessful, returns an error message as a string.
 * @param {string} message - A message from a player or language model containing a command.
 * @returns {string | Object}
 */
export function parseCommandMessage(message, agent = null) {
    const commandMatch = matchCommand(message, agent);
    if (!commandMatch) return `Command is incorrectly formatted`;

    const commandName = "!"+commandMatch[1];

    const command = getCommand(commandName, agent);
    if(!command) return `${commandName} is not a command.`

    const params = commandParams(command);
    const paramNames = commandParamNames(command);
    const required = params.filter(param => !param.optional).length;

    let args;
    if (commandMatch[2]) args = commandMatch[2].match(argRegex);
    else args = [];
    const bare = bareArgument(message, commandMatch, command);
    if (args.length === 0 && bare) args = bare.args;

    if (args.length < required || args.length > params.length) {
        const plural = n => `${n} ${n === 1 ? 'arg' : 'args'}`;
        const wanted = required === params.length ? plural(params.length) : `${required} to ${plural(params.length)}`;
        return `Command ${command.name} was given ${plural(args.length)}, but requires ${wanted}.`;
    }

    for (let i = 0; i < params.length; i++) {
        if (i >= args.length) {
            args[i] = params[i].default;
            continue;
        }
        const param = params[i];
        //Remove any extra characters
        let arg = args[i].trim();
        if ((arg.startsWith('"') && arg.endsWith('"')) || (arg.startsWith("'") && arg.endsWith("'"))) {
            arg = arg.substring(1, arg.length-1);
        }
        
        //Convert to the correct type
        switch(param.type) {
            case 'int':
                arg = Number.parseInt(arg); break;
            case 'float':
                arg = Number.parseFloat(arg); break;
            case 'boolean':
                arg = parseBoolean(arg); break;
            case 'BlockName':
            case 'BlockOrItemName':
            case 'ItemName':
                arg = normalizeMinecraftName(arg);
                if (arg.endsWith('plank') || arg.endsWith('seed'))
                    arg += 's'; // add 's' to for common mistakes like "oak_plank" or "wheat_seed"
                arg = nameInPlay(arg, param.type); // core hook B8
                break;
            case 'string':
                break;
            default:
                throw new Error(`Command '${commandName}' parameter '${paramNames[i]}' has an unknown type: ${param.type}`);
        }
        if(arg === null || Number.isNaN(arg))
            return `Error: Param '${paramNames[i]}' must be of type ${param.type}.`

        if(typeof arg === 'number') { //Check the domain of numbers
            const domain = param.domain;
            if(domain) {
                /**
                 * Javascript has a built in object for sets but not intervals.
                 * Currently the interval (lowerbound,upperbound] is represented as an Array: `[lowerbound, upperbound, '(]']`
                 */
                if (!domain[2]) domain[2] = '[)'; //By default, lower bound is included. Upper is not.

                if(!checkInInterval(arg, ...domain)) {
                    return `Error: Param '${paramNames[i]}' must be an element of ${domain[2][0]}${domain[0]}, ${domain[1]}${domain[2][1]}.`;
                    //Alternatively arg could be set to the nearest value in the domain.
                }
            } else if (!suppressNoDomainWarning) {
                console.warn(`Command '${commandName}' parameter '${paramNames[i]}' has no domain set. Expect any value [-Infinity, Infinity].`)
                suppressNoDomainWarning = true; //Don't spam console. Only give the warning once.
            }
        } else if(param.type === 'BlockName') { //Check that there is a block with this name
            if(getBlockId(arg) == null) return `Invalid block type: ${arg}.${matchingNameHint(arg, 'blocks')}`;
        } else if(param.type === 'ItemName') { //Check that there is an item with this name
            if(getItemId(arg) == null) return `Invalid item type: ${arg}.${matchingNameHint(arg, 'items')}`;
        } else if(param.type === 'BlockOrItemName') {
            if(getBlockId(arg) == null && getItemId(arg) == null)
                return `Invalid block or item type: ${arg}.${matchingNameHint(arg, 'both')}`;
        }
        args[i] = arg;
    }
    
    return { commandName, args };
}

export function truncCommandMessage(message, agent = null) {
    const commandMatch = matchCommand(message, agent);
    if (!commandMatch) return message;
    const bare = bareArgument(message, commandMatch, getCommand('!' + commandMatch[1], agent));
    return message.substring(0, commandMatch.index + commandMatch[0].length + (bare?.length ?? 0));
}

export function isAction(name, agent = null) {
    const own = ownOf(agent)?.get(name);
    if (!own) return stockActions.has(stockByName.get(name));
    const entry = held(own);
    return Boolean(entry.command) && entry.action;
}

/**
 * @param {Object} command
 * @returns {Object[]} The command's parameters.
 */
function commandParams(command) {
    if (!command.params)
        return [];
    return Object.values(command.params);
}

/**
 * @param {Object} command
 * @returns {string[]} The names of the command's parameters.
 */
function commandParamNames(command) {
    if (!command.params)
        return [];
    return Object.keys(command.params);
}

function numParams(command) {
    return commandParams(command).length;
}

export async function executeCommand(agent, message) {
    let parsed = parseCommandMessage(message, agent);
    if (typeof parsed === 'string')
        return parsed; //The command was incorrectly formatted or an invalid input was given.
    else {
        const unavailable = commandUnavailableMessage(agent, parsed.commandName);
        if (unavailable)
            return unavailable;
        console.log('parsed command:', parsed);
        const command = getCommand(parsed.commandName, agent);
        let numArgs = 0;
        if (parsed.args) {
            numArgs = parsed.args.length;
        }
        if (numArgs !== numParams(command))
            return `Command ${command.name} was given ${numArgs} args, but requires ${numParams(command)} args.`;
        else {
            const result = await command.perform(agent, ...parsed.args);
            return result;
        }
    }
}

export function getCommandDocs(agent) {
    const typeTranslations = {
        //This was added to keep the prompt the same as before type checks were implemented.
        //If the language model is giving invalid inputs changing this might help.
        'float':             'number',
        'int':               'number',
        'BlockName':         'string',
        'ItemName':          'string',
        'BlockOrItemName':   'string',
        'boolean':           'bool'
    }
    let docs = `\n*COMMAND DOCS\n You can use the following commands to perform actions and get information about the world. 
    Use the commands with the syntax: !commandName or !commandName("arg1", 1.2, ...) if the command takes arguments.\n
    Do not use codeblocks. Use double quotes for strings. Only use one command in each response, trailing commands and comments will be ignored.\n`;
    // The commands the agent has blocked are left out of the list already.
    for (let command of getCommands(agent)) {
        if (isCommandHidden(agent, command.name)) {
            continue;
        }
        docs += command.name + ': ' + command.description + '\n';
        if (command.params) {
            docs += 'Params:\n';
            for (let param in command.params) {
                docs += `${param}: (${typeTranslations[command.params[param].type]??command.params[param].type}) ${command.params[param].description}\n`;
            }
        }
    }
    return docs + '*\n';
}
