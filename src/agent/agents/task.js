import { executeTool, getToolDefinitions, isForEveryJob, isToolAction } from '../commands/tool_registry.js';
import { carryOut } from '../commands/tool_call.js';
import { toolCallMessage, supportsToolImages } from '../../models/_tool_request.js';
import settings from '../settings.js';
import { asToolResult, toolResult, toolResultText } from '../tool_result.js';
import { readByModel, withNews } from '../turn/result.js';
import { ToolNarrator } from '../narration.js';
import { parseObject, chatText, functionTool, validateArguments } from './structured.js';
import { OUT_OF_IDEAS, playerNarration, stallMessage } from '../user_messages.js';

import { readFile } from 'node:fs/promises';
import { parseBuildingSnapshot, buildingSnapshotSummary } from '../building_inspections.js';
import { visionSettings } from '../vision/vision_settings.js';
import { selfPrompterOf } from '../self_prompting/points.js';
import { ask } from '../framework/index.js';
import { TOOL_OFFER } from '../commands/points.js';
import { ToolStallGuard, WALKS } from './tool_stall_guard.js';
import { GO_ON, SPOKEN_TO } from './hearing.js';
import { whoseLimits } from './job_limits.js';

const controls = [
    functionTool('taskDone','Declare the assigned objective complete, with factual evidence.',{summary:{type:'string'}},[]),
    functionTool('taskBlocked','Return control to the Brain with a specific blocker after reasonable recovery attempts.',{reason:{type:'string'}}),
    functionTool('requestTools','Request additional available tools for this directive.',{names:{type:'array',items:{type:'string'}},reason:{type:'string'}},['names']),
];

// The result of a command, or BEGUN once it is one that the bot takes up again when idle, such as an endless follow. How
// that ends, if it does, is seen to by whoever listens to the bot's actions (AgentSystem.endedByItself).
const LOOK_MS=250;
const BEGUN=toolResult('ok','Begun. It goes on until something else is asked.');
function begunOrDone(agent,action,running,goesOn=()=>agent.actions?.resume_func&&agent.actions.resume_name===`action:${action}`) {
    let look;
    const begun=new Promise(resolve=>{look=setInterval(()=>{if(goesOn()) resolve(BEGUN);},LOOK_MS);});
    running.catch(()=>{});
    return Promise.race([running,begun]).finally(()=>clearInterval(look));
}

// Walks to one place: what the same reply asks for after one was meant to be done there. A bed is slept in, so what
// comes after goToBed is not for beside it.
const GOES_THERE=/^(?:goTo(?!Bed)|walkTo)/;
// Actions that are the same wherever the bot stands, and those that find their own way to a chest, a furnace or a player.
const ANYWHERE=new Set(['stop','stfu','restart','clearChat','setMode','setThreatRule','goal','endGoal','startConversation','endConversation','equip','consume',
    'rememberToldPlace','forgetPlace','markRememberedChests','putAway','fetchItem','bringItem','getTool','stash','fileInbox','collectFurnace']);
// Whether a call is of use only where the walk before it was to end. Other walks are not, nor is one with coordinates of its own.
const forThatPlace=call=>!ANYWHERE.has(call.name)&&!WALKS.test(call.name)&&(call.arguments?.x??call.arguments?.x1)===undefined;

// A job that may look for a mob may hit it too: whoever lists the tools for a hunt often leaves that one out.
const granted=tools=>new Set(tools.includes('searchForEntity')?[...tools,'attack']:tools);
// The tools whose skill (library/skills.js) has another name, which is the one the skills' docs speak of.
const TOOL_OF_SKILL={attackNearest:'attack',attackEntity:'attack',collectBlock:'collectBlocks',goToPosition:'goToCoordinates',placeBlock:'placeBlockAt',craftItem:'craftRecipe'};
const toolNamed=name=>{const bare=name.replace(/^(skills\.|!)/,'');return Object.hasOwn(TOOL_OF_SKILL,bare)?TOOL_OF_SKILL[bare]:bare;};

export class TaskAgent {
    // events: where the Task tells how each tool call ended (`tool_end`), of a reply it did not use
    // (`reply_dropped`) and of work it ended for getting nowhere (`stalled`): the agent system's (system.js).
    // hearing: what is said to the bot during a conversation loop, for it to read (hearing.js).
    constructor(agent, messageQueue, {events=null,hearing=null}={}) {
        this.agent=agent;this.messageQueue=messageQueue;this.events=events;this.hearing=hearing;this.is_running=false;this.cancelJob=false;
        this.currentTaskDescription=null;this.currentStep=0;this.allowedTools=null;this.lastResults=[];
        this.pendingVisionRequest=null;
        this.goesOn=null; // what fixed steps under way have begun that goes on by itself (performSteps)
    }
    async performTask(description, systemPrompt='', directive={}) {
        if(this.is_running) throw new Error('A task is already running');
        this.is_running=true;this.cancelJob=false;this.currentTaskDescription=description;this.currentStep=0;
        this.allowedTools=Array.isArray(directive.tools)?granted(directive.tools):null;
        this.directive=directive;
        try {
            this.model=this.agent.prompter.selectTaskModel?.(directive.model||this.agent.prompter.model_selection?.default_task_model)
                ||this.agent.prompter.task_model||this.agent.prompter.chat_model;
            const template=this.agent.prompter.profile.task_agent||'';
            const {system:header,fresh}=template?await this.agent.prompter.layoutRequest(template,[],null,{role:'task'}):{system:'',fresh:[]};
            this.fresh=fresh;
            const prompt=`${header}\n${systemPrompt}\n${whoseLimits(directive)}\nUse native tools. Call taskDone when the assigned objective is verified complete, or taskBlocked with a specific blocker.\nObjective: ${description}`;
            return await this.runLoop([{role:'user',content:description}],prompt,false);
        } finally {
            this.is_running=false;this.currentTaskDescription=null;this.currentStep=0;this.fresh=[];
        }
    }
    /**
     * Carries out a directive of fixed steps with no model asked: each a command and its arguments, until one doesn't
     * go well. A step that goes on by itself, such as an endless follow, counts as done once it has begun. It goes on through
     * the steps that can be done `beside` it, ends before any other, and is named in the result when it still goes on
     * (`goesOn`). What each step came to is there too (`results`), for the Brain to read at its next turn.
     */
    async performSteps(directive) {
        const {id,steps,objective}=directive,results=[],goingOn=()=>this.goesOn?{goesOn:this.goesOn}:{};
        if(this.is_running) throw new Error('A task is already running');
        this.is_running=true;this.cancelJob=false;this.currentTaskDescription=objective;this.lastResults=[];this.directive=directive;
        this.goesOn=null;
        try {
            for(const [i,{action,args,beside=false}] of steps.entries()) {
                if(this.goesOn&&!beside) {
                    this.goesOn=null;this.agent.actions?.cancelResume?.();
                    await this.agent.actions?.stop();
                    if(this.cancelJob) break;
                }
                const call={id:`${id}-${i}`,name:action,arguments:args},started=Date.now();
                let result;
                try {result=asToolResult(await begunOrDone(this.agent,action,executeTool(this.agent,action,args,{ownJob:true})));}
                catch(error) {result=toolResult('failed',error.message,error.code||'error');}
                if(this.cancelJob) break;
                if(result===BEGUN) this.goesOn=action;
                result=readByModel(this.agent,result);
                this.events?.tell('tool_end',{call,result,ms:Date.now()-started});
                const text=toolResultText(result);
                await this.agent.history?.add('system',`${action}: ${text}`);
                results.push(`${action}: ${text}`);
                this.lastResults=[...this.lastResults,{name:action,...result}].slice(-8);
                if(result.status!=='ok') return {work_done:false,blocked:true,results,reason:text,...goingOn()};
            }
            return {work_done:!this.cancelJob,results,...goingOn()};
        } finally {
            this.is_running=false;this.currentTaskDescription=null;this.goesOn=null;
        }
    }
    async runLoop(history,prompt=null,conversation=true,shouldInterrupt=()=>false,maxSteps=settings.agent_max_steps??50) {
        if(!Number.isSafeInteger(maxSteps)||maxSteps<1) throw new Error('agent_max_steps must be a positive integer');
        let usedTool=false,noTools=0;
        let executed=0;
        const callLimit=settings.agent_max_tool_calls??80;
        const batchLimit=settings.max_tool_calls_per_response??12;
        if(!Number.isSafeInteger(callLimit)||callLimit<1||!Number.isSafeInteger(batchLimit)||batchLimit<1) throw new Error('Tool call limits must be positive integers');
        const wasRunning=this.is_running;
        this.is_running=true;
        const stallGuard=new ToolStallGuard(this.agent,{isAction:name=>isToolAction(this.agent,name)});
        // Why, in the last failure's own words: for the Brain. The player is told in plain ones.
        const lastFailure=()=>stallGuard.lastFailure?{blocker:stallGuard.lastFailure}:{};
        let attemptProgressed=false;
        let narrator;
        const hearing=conversation?this.hearing:null;
        let goingOn=false; // whether an action of this work was left to go on by itself
        try {
            // A module may offer the job fewer tools than there are, and answer or pass on the calls to its own (TOOL_OFFER).
            const offer=this.allowedTools?null:ask(this.agent,TOOL_OFFER)?.(()=>getToolDefinitions(this.agent))??null;
            narrator=new ToolNarrator(this.agent,this.source);
            this.narrator=narrator;
            this.requestRole=conversation?'conversation':'task';
            for(let step=1;step<=maxSteps;step++) {
                this.currentStep=step;
                for(const item of this.messageQueue?.drain()||[]) {
                    if(item.type==='cancel') this.cancelTask();
                    else history.push({role:'user',content:`[Update from ${item.source}]: ${item.message}`});
                }
                if(this.cancelJob||shouldInterrupt()) break;
                const said=hearing?.read();
                if(said) history.push({role:'user',content:said.words});
                // A person may ask for the same thing once more, or say how it can be done.
                if(said?.byPerson) {stallGuard.reset();stallGuard.forgetFailures();}
                const available=getToolDefinitions(this.agent);
                const definitions=offer?[...offer.offered]:available.filter(t=>!this.allowedTools||this.allowedTools.has(t.function.name)||!isToolAction(this.agent,t.function.name)||isForEveryJob(this.agent,t.function.name));
                if(!conversation) definitions.push(...controls.filter(t=>!offer||t.function.name!=='requestTools'));
                narrator.startThinking();
                const [text,calls,reasoning]=conversation
                    ?await this.agent.prompter.promptTools(history,definitions)
                    :await this.agent.prompter.requestTools(history,prompt,definitions,null,this.model||this.agent.prompter.task_model||this.agent.prompter.chat_model,'task',{fresh:this.fresh||[]});
                narrator.endThinking();
                if(this.cancelJob||shouldInterrupt()) {this.events?.tell('reply_dropped',{role:this.requestRole,reason:'interrupted'});break;}
                history.push(toolCallMessage(text,calls,reasoning));
                const justHeard=hearing?.answered()??false;
                const parsed=parseObject(text),visible=chatText(text);
                const recorded=[text,...calls.map(c=>`Tool call ${c.name}: ${JSON.stringify(c.arguments)}`)].filter(Boolean).join('\n');
                if(recorded) await this.agent.history?.add(this.agent.name,recorded);
                if(this.cancelJob||shouldInterrupt()) break;
                await narrator.assistant(visible,{hasCalls:calls.length>0,question:parsed?.input_from_user_needed===true,to:visible.trim()?hearing?.listeners(justHeard?null:this.source):null});
                let handoff=null;
                let batchExecuted=0,acted=false;
                let loopWarning=null,stalled=false,stallKind=null;
                let strandedBy=null; // the walk of this reply that did not get there
                for(const asked of calls) {
                    if(this.cancelJob||shouldInterrupt()) break;
                    // What is run: the model's own call, or the one it stands for when a module's tool passes it on.
                    let call=asked;
                    let control=!conversation&&controls.find(t=>t.function.name===call.name);
                    let result;
                    const started=Date.now();
                    let held=null; // why it is not carried out, though nothing is wrong with it: `{ text, code }`
                    try {
                        if(executed>=callLimit||batchExecuted>=batchLimit) {
                            result=toolResult('blocked','This call was NOT executed because the tool-call budget was reached.','tool_budget');
                            history.push({role:'tool',name:call.name,tool_call_id:call.id,content:toolResultText(result)});
                            this.events?.tell('tool_end',{call,result,ms:0});
                            continue;
                        }
                        const opened=offer?.open(asked);
                        if(opened?.call) {call=opened.call;control=!conversation&&controls.find(t=>t.function.name===call.name);}
                        if(control) validateArguments(control,call.arguments);
                        if(!control&&isToolAction(this.agent,call.name)) {
                            // A reply that takes in what was said gets its first call done, however much is said meanwhile.
                            if(hearing?.personUnread&&!(justHeard&&!acted)) held={text:SPOKEN_TO,code:'spoken_to'};
                            else if(strandedBy&&forThatPlace(call)) held={text:`This call was NOT executed: ${strandedBy} did not get there, so you are not where it was to be done. Make it again if it still makes sense from here.`,code:'not_there'};
                        }
                        if(!held) {executed++;batchExecuted++;}
                        if(held) result=toolResult('blocked',held.text,held.code);
                        else if(opened?.text!==undefined) result=toolResult('ok',opened.text);
                        else if(!conversation&&call.name==='taskDone') {
                            handoff={work_done:true,chat_response:call.arguments.summary||visible};
                            result=toolResult('ok','Task completion handed to Brain.');
                        } else if(!conversation&&call.name==='taskBlocked') {
                            if(typeof call.arguments.reason!=='string'||!call.arguments.reason.trim()) throw new Error('taskBlocked requires a reason');
                            // A reason too technical for the chat still reaches the Brain, which has the words for the player.
                            const words=playerNarration(call.arguments.reason);
                            handoff={work_done:false,chat_response:words||OUT_OF_IDEAS.unfinished,...!words&&{blocker:call.arguments.reason},blocked:true};
                            result=toolResult('blocked',call.arguments.reason);
                        } else if(!conversation&&call.name==='requestTools') {
                            if(!Array.isArray(call.arguments.names)||call.arguments.names.some(n=>typeof n!=='string')) throw new Error('requestTools needs a string array');
                            const allowed=new Set(available.map(t=>t.function.name));
                            const names=call.arguments.names,requested=new Set(names.map(toolNamed).filter(n=>allowed.has(n)));
                            for(const name of requested) this.allowedTools?.add(name);
                            result=toolResult('ok',`Available: ${[...requested].join(', ')||'none'}. Unavailable: ${names.filter(n=>!allowed.has(toolNamed(n))).join(', ')||'none'}.`);
                        } else {
                            if(!offer&&!definitions.some(t=>t.function.name===call.name)) throw new Error(`Tool ${call.name} is not granted; use requestTools`);
                            result=asToolResult(await carryOut(this.agent,call,{by:this.requestRole,stopped:()=>Boolean(this.cancelJob||shouldInterrupt()),perform:async call=>{
                                await narrator.beforeTool(call);
                                selfPrompterOf(this.agent).handleUserPromptedCmd(this.source==='system'||this.source===this.agent.name,isToolAction(this.agent,call.name));
                                console.log(`[TaskAgent] Calling tool ${call.name}`,call.arguments);
                                const running=executeTool(this.agent,call.name,call.arguments,{ownJob:true});
                                if(!hearing) {
                                    const said=await running;
                                    // The answer is the Brain's to hear: a job that waits for it reports that none came.
                                    return said===undefined&&!conversation&&call.name==='startConversation'
                                        ?`Sent. The answer comes in chat and is dealt with there, not in this job. Asking was your part of it, and it is done: call taskDone now, with "asked ${call.arguments.player_name}" as the summary, unless the objective has other work.`:said;
                                }
                                // An action without an end of its own goes on while the model reads what was said.
                                const done=await begunOrDone(this.agent,call.name,running,()=>hearing.unread&&this.endless(call));
                                if(isToolAction(this.agent,call.name)) {acted=true;goingOn=done===BEGUN;}
                                return done;
                            }}));
                            usedTool=true;
                        }
                    } catch(error) {result=toolResult('failed',error.message,error.code||'error');}
                    if(this.cancelJob||shouldInterrupt()) break;
                    if(GOES_THERE.test(call.name)) strandedBy=['failed','blocked','cancelled'].includes(result.status)?call.name:null;
                    const currentModel = conversation ? this.agent.prompter.chat_model : (this.model || this.agent.prompter.task_model || this.agent.prompter.chat_model);
                    if (visionSettings(this.agent.prompter.profile, settings).nativeVision && result.attachments?.length && !supportsToolImages(currentModel)) {
                        const vision = this.agent.prompter.vision_model;
                        // The same vision model the legacy look commands use: vision_model,
                        // or the chat model when the profile names none.
                        if (vision?.sendVisionRequest) {
                            try {
                                const image = await readFile(result.attachments[0].path);
                                if(this.cancelJob||shouldInterrupt()) break;
                                const description = await this._requestVision(vision, [], 'Describe this first-person Minecraft screenshot accurately.', image);
                                result = {...result, text: `${result.text}\n[Screenshot described in text by the vision model]: ${description}`, attachments: []};
                            } catch (error) { result = {...result, text:`${result.text}\n[Vision fallback failed: ${error.message}]`, attachments: []}; }
                        } else result = {...result, text:`${result.text}\n[Image saved; this model has no configured native vision and no vision model can describe it.]`, attachments: []};
                    }
                    if(this.cancelJob||shouldInterrupt()) break;
                    const snapshot=visionSettings(this.agent.prompter.profile, settings).buildingTools && call.name === 'inspectBuilding' && result.status === 'ok' ? parseBuildingSnapshot(toolResultText(result), {summaries:true}) : null;
                    // A building inspection is a grid that is parsed again, here and at each later request (to
                    // shorten the older ones), so nothing is added under it: what the modules have to tell the
                    // model waits for the next result (RESULT and NEWS, src/agent/turn/points.js).
                    // The stall guard goes by the tool's own words: a note added once would make a repeat look new.
                    const ownContent=snapshot ? buildingSnapshotSummary(snapshot) : toolResultText(result);
                    if(!snapshot) result=readByModel(this.agent,result);
                    // The news is in what this model reads alone (Fork hook, docs/core-hooks.md, 273): the Brain, which is
                    // handed the last results, hears the same news itself.
                    const content=snapshot ? toolResultText(result) : withNews(this.agent,this.requestRole,toolResultText(result));
                    const recordedContent=snapshot ? ownContent : content;
                    if(!control&&!held) {
                        const verdict=stallGuard.record(call,result,ownContent);
                        if(verdict.progressed) {attemptProgressed=true;loopWarning=null;}
                        if(verdict.warning&&!loopWarning) loopWarning=verdict.warning;
                        if(verdict.stalled) {stalled=true;stallKind=stallKind||verdict.stallKind;}
                    }
                    history.push({role:'tool',name:asked.name,tool_call_id:call.id,content,
                        ...(visionSettings(this.agent.prompter.profile, settings).nativeVision && result.attachments?.length ? {attachments:result.attachments} : {})});
                    this.events?.tell('tool_end',{call:asked,result,ms:Date.now()-started,...(call===asked?{}:{ran:call.name,args:call.arguments})});
                    await this.agent.history?.add('system',`${call.name}: ${recordedContent}`);
                    if(this.cancelJob||shouldInterrupt()) break;
                    this.lastResults.push({name:call.name,...result,...(snapshot ? {text:recordedContent} : {})});this.lastResults=this.lastResults.slice(-8);
                    if(!control&&!held) await narrator.afterTool(result,call);
                    if(handoff||stalled) break;
                }
                if(loopWarning&&!stalled&&!handoff) history.push({role:'user',content:loopWarning});
                await this.agent.history?.save();
                if(handoff) return {...handoff,steps:step,usedTool,progressed:attemptProgressed};
                if(stalled) {
                    this.events?.tell('stalled',{kind:stallKind||'stalled',blocker:stallGuard.lastFailure});
                    const message=stallMessage(stallKind);
                    return {chat_response:message,steps:step,work_done:false,blocked:true,stalled:true,stallKind:stallKind||'stalled',
                        ...lastFailure(),progressed:attemptProgressed,usedTool};
                }
                if(executed>=callLimit) return {chat_response:OUT_OF_IDEAS.unfinished,steps:step,work_done:false,...lastFailure(),usedTool,progressed:attemptProgressed};
                if(!calls.length) {
                    if(justHeard&&!goingOn&&step<maxSteps) {history.push({role:'user',content:GO_ON});continue;}
                    if(conversation) return {chat_response:visible,steps:step,work_done:true,usedTool,progressed:attemptProgressed};
                    if(parsed?.work_done===true) return {chat_response:visible,steps:step,work_done:true,usedTool,progressed:attemptProgressed};
                    noTools++;
                    if(this.agent.decisions?.enabled) {
                        const status=await this.agent.decisions.taskStatus(this.currentTaskDescription,this.lastResults);
                        if(status==='done') return {chat_response:visible,steps:step,work_done:true,usedTool,progressed:attemptProgressed};
                        if(status==='blocked') return {chat_response:visible||OUT_OF_IDEAS.unfinished,steps:step,work_done:false,blocked:true,usedTool,progressed:attemptProgressed};
                    }
                    if(noTools>=3) return {chat_response:OUT_OF_IDEAS.no_progress,steps:step,work_done:false,blocked:true,...lastFailure(),usedTool,progressed:attemptProgressed};
                    history.push({role:'user',content:'Continue the next concrete step with native tools, or call taskDone/taskBlocked with evidence.'});
                } else noTools=0;
            }
            return {chat_response:this.cancelJob||shouldInterrupt()?'':OUT_OF_IDEAS.unfinished,steps:this.currentStep,work_done:false,...lastFailure(),usedTool,progressed:attemptProgressed};
        } catch(error) {
            if(this.cancelJob||shouldInterrupt()) return {chat_response:'',steps:this.currentStep,work_done:false,usedTool,progressed:attemptProgressed};
            throw error;
        } finally {
            narrator?.close();this.narrator=null;this.requestRole=null;
            this.is_running=wasRunning;
        }
    }
    /** Whether the action a call began has no end of its own: one the bot takes up again when idle, or a stay for good. */
    endless({name,arguments:args}) {
        const {resume_func:again,resume_name}=this.agent.actions??{};
        return Boolean(again&&resume_name===`action:${name}`)||(name==='stay'&&args?.type<0);
    }
    cancelTask() {
        this.cancelJob=true;this.narrator?.close();
        this.pendingVisionRequest?.cancel();
        if(this.requestRole) this.agent.prompter?.cancelPending?.(this.requestRole);
    }
    async _requestVision(vision, messages, systemMessage, imageBuffer) {
        const prompter = this.agent.prompter;
        if (prompter?.requestVision) return await prompter.requestVision(messages, systemMessage, imageBuffer, this.requestRole || 'task');
        const controller = new AbortController();
        let cancel;
        const cancelled = new Promise((_, reject) => { cancel = () => reject(new Error('Request cancelled')); });
        const request = Promise.resolve().then(() => vision.sendVisionRequest(messages, systemMessage, imageBuffer, controller.signal));
        request.catch(() => {});
        const entry = {cancel: () => { controller.abort(); cancel(); }};
        this.pendingVisionRequest = entry;
        try { return await Promise.race([request, cancelled]); }
        finally { if (this.pendingVisionRequest === entry) this.pendingVisionRequest = null; }
    }
    _parseResponse(text) {return parseObject(text);}
}
