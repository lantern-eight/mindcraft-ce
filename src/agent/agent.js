import { History } from './history.js';
import { Coder } from './coder.js';
import { Prompter } from '../models/prompter.js';
import { initModes } from './modes.js';
import { initBot } from '../utils/mcdata.js';
import { containsCommand, commandExists, executeCommand, truncCommandMessage, isAction } from './commands/index.js';
import { ActionManager } from './action_manager.js';
import { MemoryBank } from './memory_bank.js';
import convoManager from './conversation.js';
import { handleTranslation, handleEnglishTranslation } from '../utils/translator.js';
import { keepChatPiecesPlain } from '../utils/text.js';
import { addBrowserViewer } from './vision/browser_viewer.js';
import { serverProxy, sendOutputToServer } from './mindserver_proxy.js';
import settings from './settings.js';
import { speak } from './speak.js';
import { AgentSystem } from './agents/system.js';
import { DecisionService } from './decisions.js';
import { log, validateNameFormat, handleDisconnection } from './connection_handler.js';
import { listModules, startModules, endModules, endModulesNow } from './modules.js';
import { readByModel } from './turn/result.js';
import { pushPositionIfMoved } from './topography/service.js';
import { Feed } from './topography/feed.js';
import { mapSourceFor } from './memory/index.js';
import { selfPrompterOf } from './self_prompting/points.js';

/** The chat command that applies a profile's skin, or null when the profile doesn't set one. */
export function skinCommand(profile) {
    return profile?.skin ? `/skin set URL ${profile.skin.model} ${profile.skin.path}` : null;
}

export class Agent {
    legacyStopGeneration = 0;
    // Where Cartography's map feed takes its chunks from (the `source` option in topography/feed.js).
    // Set before start(); null keeps the default, the columns the server has sent the bot.
    feedSource = null;
    // How many model calls are running for this agent's conversation; getStatus says 'thinking' while any is.
    prompting = 0;

    async start(load_mem=false, init_message=null, count_id=0, note=null) {
        this.last_sender = null;
        this.count_id = count_id;
        this.prompting = 0;
        this._disconnectHandled = false;

        // Initialize components
        this.actions = new ActionManager(this);
        this.prompter = new Prompter(this, settings.profile);
        this.name = (this.prompter.getName() || '').trim();
        console.log(`Initializing agent ${this.name}...`);
        console.log(`${this.name} action interface: ${this.prompter.use_tools ? 'native tool calling' : 'text !commands'}${this.prompter.use_brain ? ' (Brain/RP/Task agents)' : ''}`);
        
        // Validate Name Format
        // connection_handler now ensures the message has [LoginGuard] prefix
        const nameCheck = validateNameFormat(this.name);
        if (!nameCheck.success) {
            log(this.name, nameCheck.msg);
            process.exit(1);
            return;
        }
        
        this.history = new History(this);
        this.coder = new Coder(this);
        this.memory_bank = new MemoryBank();
        this.decisions = new DecisionService(this, this.prompter.profile.decisions ?? settings.decisions);
        convoManager.initAgent(this);
        if (this.prompter.use_tools) this.agentSystem = new AgentSystem(this);
        await this.prompter.initExamples();

        let save_data = null;
        if (load_mem) {
            save_data = this.history.load();
        }
        this.blocked_actions = settings.blocked_actions || [];

        // The modules are read before the bot is made: they are set up in the same tick as it, before its plugins load.
        const modules = await listModules();

        console.log(this.name, 'logging into minecraft...');
        this.bot = initBot(this.name);
        this.bot.on('mining_progress', ({message}) => this.actions.reportProgress(message));
        // The feed owns the chunk events and the seen ledger (see topography/feed.js).
        // Fork hook (docs/core-hooks.md, 46): under fair play the feed's chunks come from world memory (memory/map_feed.js).
        this.feedSource = mapSourceFor(this);
        this.feed = new Feed(this, { source: this.feedSource });
        this.seen = this.feed.seen;
        try { this.feed.attach(this.bot); } catch (e) { console.warn('[topography] chunk feed:', e?.message || e); }
        
        // Bind events
        this.bot.once('kicked', (reason) => this.onDisconnect('Kicked', reason));
        this.bot.once('end', (reason) => this.onDisconnect('Disconnected', reason));
        this.bot.on('error', (err) => {
            if (String(err).includes('Duplicate') || String(err).includes('ECONNREFUSED')) {
                 this.onDisconnect('Error', err);
            } else {
                 log(this.name, `[LoginGuard] Connection Error: ${String(err)}`);
            }
        });

        initModes(this);
        // This fork's modules (src/agent/modules.js), each off unless its setting turns it on. One that fails to
        // set up throws, and the agent does not start without it.
        startModules(this, modules);
        this.endModulesOnExit();

        this.bot.on('login', () => {
            console.log(this.name, 'logged in!');
            serverProxy.login();
            
            // Set skin for profile, requires Fabric Tailor. (https://modrinth.com/mod/fabrictailor)
            // With no skin configured nothing is sent: "/skin clear" is an unknown command on every
            // server without that mod, and shows up in its log at each login.
            const skin = skinCommand(this.prompter.profile);
            if (skin) this.bot.chat(skin);
        });
		const spawnTimeoutDuration = settings.spawn_timeout;
        const spawnTimeout = setTimeout(() => {
            const msg = `Bot has not spawned after ${spawnTimeoutDuration} seconds. Exiting.`;
            log(this.name, msg);
            this.exit(1);
        }, spawnTimeoutDuration * 1000);
        this.bot.once('spawn', async () => {
            try {
                clearTimeout(spawnTimeout);
                // From here on the session's history is worth saving if the connection drops.
                this.spawned = true;
                addBrowserViewer(this.bot, count_id);

                // wait for a bit so stats are not undefined
                await new Promise((resolve) => setTimeout(resolve, 1000));
                
                console.log(`${this.name} spawned.`);
                this.clearBotLogs();
              
                this._setupEventHandlers(save_data, init_message, note);
                this.startEvents();

            } catch (error) {
                console.error('Error in spawn event:', error);
                this.exit(0);
            }
        });
    }

    async _setupEventHandlers(save_data, init_message, note=null) {
        this.agentSystem?.onSpawn();
        const ignore_messages = [
            "Set own game mode to",
            "Set the time to",
            "Set the difficulty to",
            "Teleported ",
            "Set the weather to",
            "Gamerule "
        ];
        
        const respondFunc = async (username, message) => {
            if (message === "") return;
            if (username === this.name) return;
            if (settings.only_chat_with.length > 0 && !settings.only_chat_with.includes(username)) return;
            try {
                if (ignore_messages.some((m) => message.startsWith(m))) return;

                this.shut_up = false;

                console.log(this.name, 'received message from', username, ':', message);

                if (convoManager.isOtherAgent(username)) {
                    console.warn('received whisper from other bot??')
                }
                else {
                    let translation = await handleEnglishTranslation(message);
                    this.handleMessage(username, translation);
                }
            } catch (error) {
                console.error('Error handling message:', error);
            }
        }

		this.respondFunc = respondFunc;

        this.bot.on('whisper', respondFunc);
        
        this.bot.on('chat', (username, message) => {
            if (serverProxy.getNumOtherAgents() > 0) return;
            // only respond to open chat messages when there are no other agents
            respondFunc(username, message);
        });

        // Set up auto-eat
        this.bot.autoEat.setOpts({
            priority: 'foodPoints',
            minHunger: 14,
            bannedFood: ["rotten_flesh", "spider_eye", "poisonous_potato", "pufferfish", "chicken"]
        });
        this.bot.autoEat.enableAuto();

        if (save_data?.self_prompt) {
            if (init_message) {
                await this.history.add('system', init_message);
            }
            await selfPrompterOf(this).handleLoad(save_data.self_prompt, save_data.self_prompting_state);
        }
        // A note from whoever started the agent (-q) goes into the behavior log, for the model to read with the
        // next message, without prompting it now.
        if (note) this.bot.modes.behavior_log += note + '\n';
        const last_sender = save_data?.last_sender;
        if (last_sender) this.last_sender = last_sender;
        // A bot it was talking to that is in the game picks the conversation up. Otherwise (no last sender, or
        // one not in the game yet, as when agents of a session start one after another) the start-up message
        // is used.
        if (last_sender && convoManager.otherAgentInGame(last_sender)) {
            const msg_package = {
                message: `You have restarted and this message is auto-generated. Continue the conversation with me.`,
                start: true
            };
            convoManager.receiveFromBot(last_sender, msg_package);
        }
        else if (init_message) {
            await this.handleMessage('system', init_message, 2);
        }
        else if (!note) {
            this.openChat("Hello world! I am "+this.name);
        }
    }

    requestInterrupt() {
        this.bot.interrupt_code = true;
        for (const stop of [() => this.bot.stopDigging(), () => this.bot.collectBlock.cancelTask(),
            () => this.bot.pathfinder.setGoal(null), () => this.bot.clearControlStates(),
            () => this.bot.pvp.stop(), () => this.bot.stopFishing?.(),
            () => this.bot.currentWindow ? this.bot.closeWindow(this.bot.currentWindow) : null]) {
            try { Promise.resolve(stop()).catch(error => console.warn('Action cleanup:', error.message)); }
            catch (error) { console.warn('Action cleanup:', error.message); }
        }
    }

    clearBotLogs() {
        this.bot.output = '';
        this.bot.interrupt_code = false;
    }

    shutUp() {
        this.agentSystem?.cancelTask();
        this.shut_up = true;
        if (selfPrompterOf(this).isActive()) {
            selfPrompterOf(this).stop(false);
        }
        convoManager.endAllConversations();
    }

    async handleMessage(source, message, max_responses=null) {
        const legacyStopGeneration = this.legacyStopGeneration;
        if (!source || !message) {
            console.warn('Received empty message from', source);
            return false;
        }

        let used_command = false;
        if (max_responses === null) {
            max_responses = settings.max_commands === -1 ? Infinity : settings.max_commands;
        }
        if (max_responses === -1) {
            max_responses = Infinity;
        }

        const self_prompt = source === 'system' || source === this.name;
        const from_other_bot = convoManager.isOtherAgent(source);

        if (!self_prompt && !from_other_bot) { // from user, check for forced commands
            const user_command_name = containsCommand(message);
            if (user_command_name) {
                if (!commandExists(user_command_name, this)) {
                    this.routeResponse(source, `Command '${user_command_name}' does not exist.`);
                    return false;
                }
                if (['!stop', '!restart', '!clearChat'].includes(user_command_name)) this.agentSystem?.cancelTask();
                if (user_command_name === '!stop' && !this.agentSystem) this.legacyStopGeneration++;
                this.routeResponse(source, `*${source} used ${user_command_name.substring(1)}*`);
                if (user_command_name === '!newAction') {
                    // all user-initiated commands are ignored by the bot except for this one
                    // add the preceding message to the history to give context for newAction
                    this.history.add(source, message);
                }
                let execute_res = await executeCommand(this, message);
                if (execute_res) 
                    this.routeResponse(source, execute_res);
                return true;
            }
        }

        if (from_other_bot)
            this.last_sender = source;

        // Now translate the message
        message = await handleEnglishTranslation(message);
        console.log('received message from', source, ':', message);

        const checkInterrupt = () => legacyStopGeneration !== this.legacyStopGeneration ||
            selfPrompterOf(this).shouldInterrupt(self_prompt) || this.shut_up || convoManager.responseScheduledFor(source);
        
        let behavior_log = this.bot.modes.flushBehaviorLog().trim();
        if (behavior_log.length > 0) {
            const MAX_LOG = 500;
            if (behavior_log.length > MAX_LOG) {
                behavior_log = '...' + behavior_log.substring(behavior_log.length - MAX_LOG);
            }
            behavior_log = 'Recent behaviors log: \n' + behavior_log;
            await this.history.add('system', behavior_log);
        }

        // Handle other user messages
        await this.history.add(source, message);
        this.history.save();

        if (!self_prompt && selfPrompterOf(this).isActive()) // message is from user during self-prompting
            max_responses = 1; // force only respond to this message, then let self-prompting take over
        if (this.agentSystem) {
            this.prompting++;
            try {
                return await this.agentSystem.handleMessage(source, message, checkInterrupt, max_responses);
            } finally {
                this.prompting = Math.max(0, this.prompting - 1);
            }
        }
        for (let i=0; i<max_responses; i++) {
            if (checkInterrupt()) break;
            let history = this.history.getHistory();
            this.prompting++;
            let res;
            try {
                res = await this.prompter.promptConvo(history, !self_prompt && !from_other_bot);
            } finally {
                this.prompting = Math.max(0, this.prompting - 1);
            }
            if (checkInterrupt()) break;

            console.log(`${this.name} full response to ${source}: ""${res}""`);

            if (res.trim().length === 0) {
                console.warn('no response')
                break; // empty response ends loop
            }

            let command_name = containsCommand(res);

            if (command_name) { // contains query or command
                res = truncCommandMessage(res); // everything after the command is ignored
                await this.history.add(this.name, res);
                
                if (!commandExists(command_name, this)) {
                    await this.history.add('system', `Command ${command_name} does not exist.`);
                    console.warn('Agent hallucinated command:', command_name)
                    continue;
                }

                if (checkInterrupt()) break;
                selfPrompterOf(this).handleUserPromptedCmd(self_prompt, isAction(command_name, this));

                if (settings.show_command_syntax === "full") {
                    this.routeResponse(source, res);
                }
                else if (settings.show_command_syntax === "shortened") {
                    // show only "used !commandname"
                    let pre_message = res.substring(0, res.indexOf(command_name)).trim();
                    let chat_message = `*used ${command_name.substring(1)}*`;
                    if (pre_message.length > 0)
                        chat_message = `${pre_message}  ${chat_message}`;
                    this.routeResponse(source, chat_message);
                }
                else {
                    // no command at all
                    let pre_message = res.substring(0, res.indexOf(command_name)).trim();
                    if (pre_message.trim().length > 0)
                        this.routeResponse(source, pre_message);
                }

                // Stop this command chain as well as any legacy turn awaiting a reply.
                if (command_name === '!stop') this.legacyStopGeneration++;
                let execute_res = await executeCommand(this, res);

                console.log('Agent executed:', command_name, 'and got:', execute_res);
                used_command = true;

                if (execute_res)
                    await this.history.add('system', readByModel(this, execute_res));
                else
                    break;
            }
            else { // conversation response
                await this.history.add(this.name, res);
                this.routeResponse(source, res);
                this.history.save();
                break;
            }
            
            this.history.save();
        }

        return used_command;
    }

    async routeResponse(to_player, message) {
        if (this.shut_up) return;
        let self_prompt = to_player === 'system' || to_player === this.name;
        if (self_prompt && this.last_sender) {
            // this is for when the agent is prompted by system while still in conversation
            // so it can respond to events like death but be routed back to the last sender
            to_player = this.last_sender;
        }

        if (convoManager.isOtherAgent(to_player) && convoManager.inConversation(to_player)) {
            // if we're in an ongoing conversation with the other bot, send the response to it
            convoManager.sendToBot(to_player, message);
        }
        else {
            // otherwise, use open chat
            this.openChat(message);
            // note that to_player could be another bot, but if we get here the conversation has ended
        }
    }

    async openChat(message) {
        let to_translate = message;
        let remaining = '';
        let command_name = containsCommand(message);
        let translate_up_to = command_name ? message.indexOf(command_name) : -1;
        if (translate_up_to != -1) { // don't translate the command
            to_translate = to_translate.substring(0, translate_up_to);
            remaining = message.substring(translate_up_to);
        }
        message = [(await handleTranslation(to_translate)).trim(), remaining].filter(part => part).join(' ');
        // newlines are interpreted as separate chats, which triggers spam filters. replace them with spaces
        message = message.replaceAll('\n', ' ');
        // a long message goes out in pieces, and a piece starting with '/' would run as a command.
        // mineflayer cuts chat every 256 characters, or 100 on versions before 1.11.
        message = keepChatPiecesPlain(message, this.bot.supportFeature?.('lessCharsInChat') ? 100 : 256);
        // the game gets at most max_ingame_chat_chars of it; the MindServer page gets all of it
        const limit = settings.max_ingame_chat_chars ?? 1000;
        const inGameMessage = message.length > limit && limit > 0
            ? message.substring(0, limit - 3) + '...' : message;

        if (settings.only_chat_with.length > 0) {
            for (let username of settings.only_chat_with) {
                this.bot.whisper(username, inGameMessage);
            }
            sendOutputToServer(this.name, message);
        }
        else {
            if (settings.speak) {
                speak(to_translate, this.prompter.profile.speak_model);
            }
            if (settings.chat_ingame) {this.bot.chat(inGameMessage);}
            sendOutputToServer(this.name, message);
        }
    }

    startEvents() {
        // Custom events
        this.bot.on('time', () => {
            if (this.bot.time.timeOfDay == 0)
            this.bot.emit('sunrise');
            else if (this.bot.time.timeOfDay == 6000)
            this.bot.emit('noon');
            else if (this.bot.time.timeOfDay == 12000)
            this.bot.emit('sunset');
            else if (this.bot.time.timeOfDay == 18000)
            this.bot.emit('midnight');
        });

        let prev_health = this.bot.health;
        this.bot.lastDamageTime = 0;
        this.bot.lastDamageTaken = 0;
        this.bot.on('health', () => {
            if (this.bot.health < prev_health) {
                this.bot.lastDamageTime = Date.now();
                this.bot.lastDamageTaken = prev_health - this.bot.health;
            }
            prev_health = this.bot.health;
        });
        // Logging callbacks
        this.bot.on('error' , (err) => {
            console.error('Error event!', err);
        });
        // Use connection handler for runtime disconnects
        this.bot.on('end', (reason) => {
            if (!this._disconnectHandled) {
                const { msg } = handleDisconnection(this.name, reason);
                this.cleanKill(msg);
            }
        });
        this.bot.on('death', () => {
            // The hit that killed the bot is no danger to it once it has respawned: self_preservation
            // reads these to tell that the bot is dying.
            this.bot.lastDamageTime = 0;
            this.bot.lastDamageTaken = 0;
            this.agentSystem?.cancelTask();
            this.actions.cancelResume();
            this.actions.stop().catch(error => console.error('Error stopping after death:', error));
        });
        this.bot.on('kicked', (reason) => {
            if (!this._disconnectHandled) {
                const { msg } = handleDisconnection(this.name, reason);
                this.cleanKill(msg);
            }
        });
        this.bot.on('messagestr', async (message, _, jsonMsg) => {
            if (jsonMsg.translate && jsonMsg.translate.startsWith('death') && message.startsWith(this.name)) {
                console.log('Agent died: ', message);
                let death_pos = this.bot.entity.position;
                this.memory_bank.rememberPlace('last_death_position', death_pos.x, death_pos.y, death_pos.z);
                // a death can end the process before the next save: keep the place now
                try { await this.history.save(); }
                catch (error) { console.error('Error saving history after death:', error); }
                let death_pos_text = null;
                if (death_pos) {
                    death_pos_text = `x: ${death_pos.x.toFixed(2)}, y: ${death_pos.y.toFixed(2)}, z: ${death_pos.z.toFixed(2)}`;
                }
                const dimension = this.bot.game.dimension;
                const note = `You died at position ${death_pos_text || "unknown"} in the ${dimension} dimension with the final message: '${message}'. Your place of death is saved as 'last_death_position'. Previous actions were stopped.`;
                try {
                    if (this.agentSystem) await this.agentSystem.recordWorldEvent(note);
                    else await this.handleMessage('system', `${note} You have respawned and can return if needed.`);
                } catch (error) {
                    console.error('Error handling death message:', error);
                }
            }
        });
        this.bot.on('idle', () => {
            this.bot.clearControlStates();
            this.bot.pathfinder.stop(); // clear any lingering pathfinder
            this.bot.modes.unPauseAll();
            setTimeout(() => {
                if (this.isIdle()) {
                    this.actions.resumeAction();
                }
            }, 1000);
        });

        // This update loop ensures that each update() is called one at a time, even if it takes longer than the interval
        const INTERVAL = 300;
        let last = Date.now();
        setTimeout(async () => {
            // Fork hook (docs/core-hooks.md, 67): the loop stops once the agent is exiting, so no mode acts on
            // the world while the modules save.
            while (!this._exiting) {
                let start = Date.now();
                // one error in a mode or a module's tick would end this loop for good, and with it every mode
                try {
                    await this.update(start - last);
                } catch (err) {
                    console.error('Error in the agent update loop:', err);
                }
                let remaining = INTERVAL - (Date.now() - start);
                if (remaining > 0) {
                    await new Promise((resolve) => setTimeout(resolve, remaining));
                }
                last = start;
            }
        }, INTERVAL);

        this.bot.emit('idle');
    }

    async update(delta) {
        this.agentSystem?.tick();
        await this.bot.modes.update();
        pushPositionIfMoved(this);
    }

    isIdle() {
        // an action that is waiting for another to stop is about to run: the gap between the two is not idleness
        return !this.taskAgent?.is_running && !this.actions.executing && !this.actions.waitingToStart;
    }

    /**
     * What the agent is doing now: acting on an action, waiting on the model, working on its goal, or idle.
     * @returns {{status: string, action?: string}}
     */
    getStatus() {
        if (!this.isIdle()) return { status: 'acting', action: (this.actions.currentActionLabel || 'an action').replace(/^(action|mode):/, '') };
        if (this.prompting > 0) return { status: 'thinking' };
        if (selfPrompterOf(this).isActive()) return { status: 'acting', action: 'its goal' };
        return { status: 'idle' };
    }

    // Ends the process when the bot is kicked, its connection ends, or it can't connect. Handled once, for
    // whichever of those comes first. A bot that has spawned exits through cleanKill, which saves the
    // session's history first; one that never spawned has nothing new to save, and leaves the history
    // file as it was. Returns when the process has been told to exit.
    onDisconnect(event, reason) {
        if (this._disconnectHandled) return this._exiting;
        this._disconnectHandled = true;

        // handleDisconnection logs the reason to the console and the MindServer.
        const { msg } = handleDisconnection(this.name, reason);
        if (this.spawned) {
            try {
                this.cleanKill(msg);
            } catch (error) {
                console.error(`[onDisconnect] ${this.name}: failed to save before exiting`, error?.message || error);
            }
        }
        return this.exit(1);
    }

    // Ends the process, once the modules have done what they must first (saving their files), which is waited
    // for up to a deadline. The first call decides the exit code; a later one waits for the same exit.
    exit(code = 1) {
        if (this._exiting) return this._exiting;
        // Held before anything is stopped or ended: a module that reaches the exit again from its own end (through
        // cleanKill, say) waits for this one, and its exit code does not get in first.
        let begun;
        this._exiting = new Promise(resolve => { begun = resolve; });
        // Once an exit starts the bot does nothing more: the update loop (and with it the modes) stops, and the
        // action running now is stopped, so nothing the bot does lands after the history was saved.
        try {
            this.actions?.cancelResume?.();
            this.actions?.stop?.()?.catch?.(() => {});
        } catch (error) { console.error(`[exit] ${this.name}: could not stop the action running`, error?.message || error); }
        begun(endModules(this)
            .catch(error => console.error(`[exit] ${this.name}: the modules did not end cleanly`, error?.message || error))
            .then(() => process.exit(code)));
        return this._exiting;
    }

    // A process that ends any other way (an uncaught error, a `process.exit` somewhere else) waits for nothing.
    // The modules are still told of the end as it goes, so what they do at once is done: world memory's last
    // save is synchronous, and is written. After `exit` this does nothing, as the end comes once.
    endModulesOnExit(proc = process) {
        proc.once('exit', () => endModulesNow(this));
    }

    // A stop asked for from outside the process (the MindServer stops an agent with SIGINT, a service manager
    // with SIGTERM) ends it as a disconnect does: through cleanKill, which saves the session's history first,
    // and through exit, which lets the modules save their files. Exit code 0, so the process is not taken for
    // crashed and started again. A bot that never spawned has no history to save, and only its modules end.
    exitOnStopSignals(proc = process) {
        for (const signal of ['SIGINT', 'SIGTERM']) {
            proc.once(signal, () => (this.spawned ? this.cleanKill(`Stopped (${signal}).`, 0) : this.exit(0)));
        }
    }

    cleanKill(msg='Killing agent process...', code=1) {
        this.agentSystem?.cancelTask();
        console.error(`[cleanKill] ${this.name}: ${msg} (exit code ${code})`);
        this.history.add('system', msg);
        // The connection is already gone when cleanKill runs from an 'end'/'kicked'
        // handler, so bot.chat may not be callable. Throwing here would skip
        // history.save() and process.exit(), leaving the agent in a broken state.
        try {
            if (typeof this.bot?.chat === 'function') {
                this.bot.chat(code > 1 ? 'Restarting.': 'Exiting.');
            }
        } catch (error) {
            console.error(`[cleanKill] ${this.name}: failed to send exit message`, error?.message || error);
        }
        this.history.save();
        return this.exit(code);
    }
}
