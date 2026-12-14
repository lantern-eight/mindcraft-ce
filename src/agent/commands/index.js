import { getBlockId, getItemId, normalizeMinecraftName } from "../../utils/mcdata.js";
import { actionsList } from './actions.js';
import { queryList } from './queries.js';
import { topographyList } from './topography.js';
import settings from '../settings.js';
import { terrainUnavailableMessage } from '../topography/service.js';
import { cameraIsFair } from '../fairplay/vision_rule.js';

let suppressNoDomainWarning = true;

const commandList = queryList.concat(topographyList, actionsList);
const commandMap = {};
for (let command of commandList) {
    commandMap[command.name] = command;
}

// Fork hook (docs/core-hooks.md, 64): a blocked command is left out wherever the commands are read, whoever
// adds it and whenever, so a command a module adds after the block was set is blocked too.
const blockedCommands = new Set();
const shown = command => !blockedCommands.has(command.name);

// Expose canonical definitions to native tool calling without a second registry of actions.
export function getCommands() {
    return Object.values(commandMap).filter(shown);
}

const TOPOGRAPHY_COMMANDS = new Set(topographyList.map(command => command.name));

function topographyDisabled(agent) {
    const profile = agent?.prompter?.profile;
    const enabled = profile?.cartography_enabled ?? settings.cartography_enabled ?? false;
    return enabled === false;
}

// Fork hook (docs/core-hooks.md, 60): the camera's commands, hidden while fair play limits sight.
const CAMERA_COMMANDS = new Set(['!lookAtPlayer', '!lookAtPosition']);

/**
 * True when a command is hidden for this agent: the map commands while `cartography_enabled` is off, and the
 * camera's while fair play limits sight (its pictures show dark places lit).
 */
export function isCommandHidden(agent, name) {
    const commandName = name.startsWith('!') ? name : `!${name}`;
    if (CAMERA_COMMANDS.has(commandName)) return !cameraIsFair(agent?.prompter?.profile, settings);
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

export function getCommand(name) {
    return blockedCommands.has(name) ? undefined : commandMap[name];
}

// Lets a module add a command of its own without editing the lists in actions.js and queries.js.
// Returns false when a command of that name already exists. A different command holding the name is
// warned about, since the module's command then goes missing; the same command again (a module installed
// twice in one process) is quietly left as it is. `action: true` says the command makes the bot do something,
// as opposed to answering a question, so isAction() treats it like the built-in ones.
//
// A module that means to take a name over from the command that holds it says so with `replace: true`: its
// command stands in the other's place from then on. One command may take a name over; a second one that tries
// is an error, since which of the two the bot ended up with would depend on the order they came in.
export function registerCommand(command, { action = false, replace = false } = {}) {
    if (!command?.name?.startsWith('!') || typeof command.perform !== 'function')
        throw new Error('A command needs a name starting with "!" and a perform function');
    const holder = commandMap[command.name];
    if (holder === command) return false;
    if (holder && !replace) {
        console.warn(`Command ${command.name} was not added: another command already has that name`);
        return false;
    }
    if (holder) {
        if (takenOver.has(command.name)) throw new Error(`Command ${command.name} was taken over already: two commands can't both replace it`);
        takenOver.set(command.name, { holder, action: actionsList.includes(holder) });
        commandList.splice(commandList.indexOf(holder), 1);
        if (actionsList.includes(holder)) actionsList.splice(actionsList.indexOf(holder), 1);
    }
    commandMap[command.name] = command;
    commandList.push(command);
    if (action) actionsList.push(command);
    return true;
}
const takenOver = new Map(); // a name a command was given in another's place -> the command that held it

// Takes a command out that registerCommand added, and puts back the one it took the place of. A command whose
// place was taken is taken out from under the one that has it, so it does not come back when that one goes. One
// that is not there (any more) is left alone. Returns whether it was taken out.
export function unregisterCommand(command) {
    if (!command?.name) return false;
    if (takenOver.get(command.name)?.holder === command && commandMap[command.name] !== command) {
        takenOver.delete(command.name);
        return true;
    }
    if (commandMap[command.name] !== command) return false;
    delete commandMap[command.name];
    commandList.splice(commandList.indexOf(command), 1);
    if (actionsList.includes(command)) actionsList.splice(actionsList.indexOf(command), 1);
    const before = takenOver.get(command.name);
    if (before) {
        takenOver.delete(command.name);
        commandMap[command.name] = before.holder;
        commandList.push(before.holder);
        if (before.action) actionsList.push(before.holder);
    }
    return true;
}

// The command that holds a name, blocked or not: for the code that keeps the list.
export function commandNamed(name) {
    return commandMap[name] ?? null;
}

// Blocks commands by name, from now on. The names are kept, not the commands: see blockedCommands.
export function blacklistCommands(commands) {
    const unblockable = ['!stop', '!stats', '!inventory', '!goal'];
    for (let command_name of commands) {
        if (unblockable.includes(command_name)){
            console.warn(`Command ${command_name} is unblockable`);
            continue;
        }
        blockedCommands.add(command_name);
    }
}

const commandRegex = /!(\w+)(?:\(((?:-?\d+(?:\.\d+)?|true|false|"[^"]*")(?:\s*,\s*(?:-?\d+(?:\.\d+)?|true|false|"[^"]*"))*)\))?/
const argRegex = /-?\d+(?:\.\d+)?|true|false|"[^"]*"/g;

export function containsCommand(message) {
    const commandMatch = message.match(commandRegex);
    if (commandMatch)
        return "!" + commandMatch[1];
    return null;
}

export function commandExists(commandName) {
    if (!commandName.startsWith("!"))
        commandName = "!" + commandName;
    return getCommand(commandName) !== undefined;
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



// todo: handle arrays?
/**
 * Returns an object containing the command, the command name, and the comand parameters.
 * If parsing unsuccessful, returns an error message as a string.
 * @param {string} message - A message from a player or language model containing a command.
 * @returns {string | Object}
 */
export function parseCommandMessage(message) {
    const commandMatch = message.match(commandRegex);
    if (!commandMatch) return `Command is incorrectly formatted`;

    const commandName = "!"+commandMatch[1];

    let args;
    if (commandMatch[2]) args = commandMatch[2].match(argRegex);
    else args = [];

    const command = getCommand(commandName);
    if(!command) return `${commandName} is not a command.`

    const params = commandParams(command);
    const paramNames = commandParamNames(command);
    
    if (args.length !== params.length)
        return `Command ${command.name} was given ${args.length} args, but requires ${params.length} args.`;

    
    for (let i = 0; i < args.length; i++) {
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
            if(getBlockId(arg) == null) return  `Invalid block type: ${arg}.`
        } else if(param.type === 'ItemName') { //Check that there is an item with this name
            if(getItemId(arg) == null) return `Invalid item type: ${arg}.`
        } else if(param.type === 'BlockOrItemName') {
            if(getBlockId(arg) == null && getItemId(arg) == null) return  `Invalid block or item type: ${arg}.`
        }
        args[i] = arg;
    }
    
    return { commandName, args };
}

export function truncCommandMessage(message) {
    const commandMatch = message.match(commandRegex);
    if (commandMatch) {
        return message.substring(0, commandMatch.index + commandMatch[0].length);
    }
    return message;
}

export function isAction(name) {
    return actionsList.find(action => action.name === name) !== undefined;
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
    let parsed = parseCommandMessage(message);
    if (typeof parsed === 'string')
        return parsed; //The command was incorrectly formatted or an invalid input was given.
    else {
        const unavailable = commandUnavailableMessage(agent, parsed.commandName);
        if (unavailable)
            return unavailable;
        console.log('parsed command:', parsed);
        const command = getCommand(parsed.commandName);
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
    for (let command of commandList.filter(shown)) {
        if (isCommandHidden(agent, command.name)) {
            continue;
        }
        if (agent.blocked_actions.includes(command.name)) {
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
