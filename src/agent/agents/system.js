import { selfPrompterOf } from '../self_prompting/points.js';
import { savedPlacesOf } from '../points.js';
import { randomUUID } from 'node:crypto';
import { BrainAgent, brainToolsOf, CHECK_IN, notABrainTool, SUPERVISION } from './brain.js';
import { validateArguments } from './structured.js';
import { RPAgent } from './rp.js';
import { TaskAgent } from './task.js';
import { Hearing } from './hearing.js';
import { MessageQueue } from '../message_queue.js';
import settings from '../settings.js';
import { getToolDefinitions } from '../commands/tool_registry.js';
import { carryOut } from '../commands/tool_call.js';
import { asToolResult, toolResultText } from '../tool_result.js';
import { isOutOfIdeas, OUT_OF_IDEAS, responseProblem } from '../user_messages.js';
import { Facts } from '../../utils/facts.js';
import { Deaths, deathNews } from './deaths.js';
import { AFTER_DEATH, ONLY_ASKED } from './points.js';
import { FailedJobs } from './failed_jobs.js';
import { Asked } from './asked.js';
import { wakesOf } from './wakes.js';
import { jobInMemory, saidBy } from './job_limits.js';
import { BUDGET_VOICE } from '../budget/points.js';
import { ask } from '../framework/index.js';
import convoManager from '../conversation.js';
import { isOwnPrompting, isPerson, originOf } from '../turn/origin.js';

// How long a goal goes without a job before the Brain is asked about it, doubled each time nothing comes of it.
const GOAL_WAIT_MS = 30000;
const LONGEST_GOAL_WAIT_MS = 240000;

/** How much two texts have the same words, from 0 to 1, in any language that writes spaces between them. */
const likeness = (a,b) => {
    const tokens=s=>new Set(String(s).toLowerCase().split(/[^\p{L}\p{M}\p{N}_]+/u).filter(w=>w.length>2));
    const x=tokens(a),y=tokens(b);
    return x.size&&y.size?[...x].filter(w=>y.has(w)).length/Math.max(x.size,y.size):Number(a===b);
};
const near = (a,b) => likeness(a,b)>=0.8;
/** From here on, a job given while another is under way is that one, told again or with more to it. */
const SAME_JOB=0.5;
const LIMITS_TO_CHANGE='Limits of that job that no player set are your own, and you can change them.';
/** "givePlayer(Sam, bread, 2)". */
const stepWords=({action,args})=>`${action}(${Object.values(args).join(', ')})`;
/** A job as those keep it that are to bring it up again: { objective, asked }. */
const jobOf=({objective,asked=null})=>({objective,asked});
/** The jobs that wait for a directive: the one that comes next, and those it cut short. Saved by an older version, one is its objective alone. */
const waitingFor=({next,cut})=>[...(next?[{objective:next.args.objective,asked:next.asked}]:[]),...[cut??[]].flat().map(job=>typeof job==='string'?{objective:job}:job)];
/** The jobs that were cut short, in words, or ''. */
const cutWords=jobs=>!jobs.length?'':jobs.length===1?`The job it cut short: ${jobs[0].objective}. Give it again if it is still wanted.`
    :`The jobs it cut short: ${jobs.map(({objective})=>objective).join('; ')}. Give those again that are still wanted.`;
/** Whether a request was refused because of a usage limit. */
const overBudget = error => String(error?.code??'').startsWith('budget_');
// How long after a failed request the Brain is told again what it could not be told, doubled each time, and how often.
const TELL_AGAIN_MS=30000;
const TOLD_AGAIN=4;
// What the agent system tells of its work (`events`, src/utils/facts.js), each where it happens, for whoever
// listens (the training recorder): `directive` ({ previous, current, last }) whenever the directive being worked
// on changes; `interrupt` ({ what }) when work is stopped from outside the Brain; `brain_tool` ({ call, result, status })
// when a Brain tool's result goes back to the Brain, with how it went (src/agent/tool_result.js); `goal` ({ op, name, target, verified, error }) from the
// goals; and from the Task and here, `tool_end` ({ call, result, ms, ran, args }) when a tool's result goes into the
// conversation (`ran` and `args`: the tool that ran and what it was given, when it is another than the one called), `stalled` ({ kind, blocker }) when the
// Task ends work that got nowhere, with the last failure's words, and `reply_dropped` ({ role, reason }) when a model's
// reply came back to work that was stopped or replaced meanwhile, and is not used.
export class AgentSystem {
    constructor(agent,{now=Date.now}={}) {
        this.events=new Facts();
        this.agent=agent;this.now=now;this.queue=new MessageQueue();this.brain=new BrainAgent(agent,this.queue,{events:this.events});
        this.rp=new RPAgent(agent);this.task=new TaskAgent(agent,this.queue,{events:this.events});agent.taskAgent=this.task;
        this.pending=Promise.resolve();this.activeTask=null;this.generation=0;this.currentDirective=null;this.lastDirective=null;
        this.ready=false;this.lastCheck=now();this.retasks=0;this.lastFingerprint='';this.lastSaid=null;
        // Whether a player stopped the work: until someone asks for something again, nothing is started or taken up.
        this.held=false;
        this.hearing=null; // with no Brain, what is said during the answer under way (hearing.js)
        this.goalSince=null;this.goalChecks=0; // since when a goal has had no job, and how often the Brain was asked about it
        this.limited=null; // work a usage limit cut short, for when it lifts: { directive, source, unread }
        this.resumed=null; // the action taken up again for what the last directive has going on (`goesOn`)
        this.missed=null; // an event the Brain could not be told, since its request failed: { source, message, at, times }
        this.failedJobs=new FailedJobs(agent,near);
        this.asked=new Asked({now});
        this.said=null; // what someone said that the Brain is answering now, { who, text, at }: null while it answers an event
        this.deaths=new Deaths(what=>{this.wakeAfterDeath(what).catch(error=>console.warn('After a death:',error.message));},{now});
    }
    /** Ends the work in hand. `outcome`: what the job that ends is told as, `stopped` or `died`. */
    cancelTask(outcome='stopped') {
        // What was stopped: the directive, or the conversation the Task was having.
        const what=this.currentDirective?.objective??(this.task?.is_running?'conversation':null);
        if(what) this.events.tell('interrupt',{what});
        this.hearing=null; // work that is ending reads nothing more
        this.generation++;this.task.cancelTask();this.queue.clear();clearTimeout(this.wakeTimer);this.wakeTimer=null;
        this.agent.prompter?.cancelPending?.();this.pendingWake=null;
        if(this.currentDirective) this.lastDirective={...this.currentDirective,outcome};
        this.setDirective(null);
    }
    /** A player has stopped the work: it ends, and stays stopped until someone asks for something. */
    hold() {this.cancelTask();this.held=true;this.limited=this.missed=null;this.deaths.forget();this.asked.forget();}
    /** The bot has died: what it was doing ends, and is kept for when the bot is back. */
    died() {
        const {currentDirective,task}=this;
        // With a Brain, work with no directive is a job already ended that is still winding down.
        const answering=!this.agent.prompter.use_brain&&task?.is_running&&!['system',this.agent.name].includes(task.source);
        const cut=currentDirective??(this.goingOn()?this.lastDirective:null)??(answering?{source:task.source}:null);
        this.cancelTask('died');
        this.brain.goals.forgetFinished();
        this.deaths.died(cut&&{...cut,cut:waitingFor(cut)});
    }
    respawned() {this.deaths.respawned();}
    // Tells whoever was working that the bot died and is back. A Brain is always asked, since it has goals to go on
    // with; a single agent only when a death cut its answer short. A job begun meanwhile goes on undisturbed.
    async wakeAfterDeath(what) {
        if(this.held||this.currentDirective) return;
        const generation=this.generation;
        let advice=null;
        try {advice=await ask(this.agent,AFTER_DEATH)?.(what);} catch(error) {console.warn('Advice after a death:',error.message);}
        if(generation!==this.generation||this.currentDirective) return;
        const news=deathNews(what,advice);
        if(this.agent.prompter.use_brain) this.wake(what.cut?.source??'system',news,{kind:'death'});
        else if(what.cut&&!selfPrompterOf(this.agent).isActive())
            this.agent.handleMessage('system',`${news}\nGo on with what you were asked, if it still makes sense.`).catch(error=>console.warn('After the death:',error.message));
    }
    // The directive being worked on. Every change goes through here, so the change is told.
    setDirective(next) {
        const previous=this.currentDirective??null;
        this.currentDirective=next??null;
        if(this.currentDirective) {this.goalChecks=0;this.limited=null;}
        if(previous?.id!==this.currentDirective?.id) this.events.tell('directive',{previous,current:this.currentDirective,last:this.lastDirective});
    }
    /** Halts the bot, and drops the action it would take up again by itself when idle, such as an endless follow. */
    async halt() {
        this.agent.actions?.cancelResume?.();
        await this.agent.actions?.stop();
    }
    /** Whether a message says stop and nothing else, with or without the bot's name before it. */
    isPlainStop(message) {
        const addressed=message.trim().replace(new RegExp(`^${String(this.agent.name).replace(/[.*+?^${}()|[\]\\]/g,'\\$&')}[, ]+`,'i'),'');
        return /^(?:stop|cancel|stop it|cancel that|stop now)[.!\s]*$/i.test(addressed);
    }
    /** A player's stop: ends the work in hand, what waits behind it and a goal the bot prompts itself with. */
    async stopEverything(source) {
        this.hold();
        const goal=selfPrompterOf(this.agent);
        // Not waited for: the goal's loop ends once the turn it is in has seen that it is cancelled.
        if(!goal.isStopped()) goal.stop(false).catch(error=>console.warn('Goal stop:',error.message));
        // Saved at once: the last save, as the message came in, has the work and the goal still on, and a bot that
        // crashed before the next one would take them up again.
        try {await this.agent.history?.save?.();} catch(error) {console.warn('Stop not saved:',error.message);}
        await this.halt();
        await this.say(source,'Stopped.');
        return true;
    }
    async recordWorldEvent(note) {
        if (this.agent.prompter.use_brain) this.brain.recordNote(note);
        await this.agent.history.add('system', note);
        await this.agent.history.save();
    }
    handleMessage(source,message,shouldInterrupt=()=>false,maxResponses=settings.agent_max_steps??50,onResult=null) {
        if(maxResponses<=0) return Promise.resolve(false);
        if(this.isPlainStop(message)) return this.stopEverything(source);
        // What the system or the bot itself has to say waits for the work to end.
        if(this.hearing&&['player','admin','bot'].includes(originOf(this.agent,source))&&!message.startsWith('(AUTO MESSAGE)'))
            return this.hear({source,message,shouldInterrupt,maxResponses,onResult});
        return this.answer(source,message,shouldInterrupt,maxResponses,onResult);
    }
    /** A bot without a Brain is spoken to at work: the work under way takes it in, or an answer of its own follows. */
    async hear(said) {
        const {source,message,shouldInterrupt,maxResponses,onResult}=said,generation=this.generation;
        const meant=this.agent.decisions?.enabled?await this.triage(source,message):null;
        if(generation!==this.generation||meant==='other') return false;
        if(meant==='stop') return await this.stopEverything(source);
        if(!this.hearing) return await this.answer(source,message,shouldInterrupt,maxResponses,onResult);
        this.held=false;
        // A reply to an earlier request must not silence this one's.
        if(this.lastSaid?.source===source) this.lastSaid=null;
        return await this.hearing.add(said);
    }
    /** What the decision model makes of a message before anyone answers it: `other` when it is for someone else, `stop`, or null. */
    async triage(source,message) {
        if(['system',this.agent.name,'ADMIN'].includes(source)) return null;
        const triage=await this.agent.decisions.triage(source,message),sure=this.agent.decisions.config.min_probability;
        const named=message.toLowerCase().includes(String(this.agent.name).toLowerCase());
        if(!named&&triage?.addressed<=1-sure) return 'other';
        return triage?.intent==='stop'&&triage.addressed>=sure?'stop':null;
    }
    answer(source,message,shouldInterrupt,maxResponses,onResult) {
        const generation=this.generation;
        const interrupted=()=>generation!==this.generation||shouldInterrupt();
        const operation=this.pending.then(async()=>{
            if(interrupted()) return false;
            const supervision = message.startsWith(SUPERVISION), event = supervision && !message.startsWith(CHECK_IN);
            if (!supervision) {
                this.retasks = 0;
                // A reply to an earlier request must not silence the current one.
                if (this.lastSaid?.source === source) this.lastSaid = null;
            }
            const meant=this.agent.decisions?.enabled&&!supervision?await this.triage(source,message):null;
            if(interrupted()||meant==='other') return false;
            if(meant==='stop') return await this.stopEverything(source);
            // Someone asks the bot for something, so what a stop held back may go on. Words meant for another do not.
            if(!supervision&&source!=='system') {this.held=false;this.goalChecks=0;}
            if(!this.agent.prompter.use_brain) {
                const hearing=this.hearing=new Hearing(this.agent);
                const runner=new TaskAgent(this.agent,undefined,{events:this.events,hearing});
                this.task=runner;this.agent.taskAgent=runner;runner.source=source;
                let result;
                try {
                    result=await runner.runLoop(this.agent.history.getHistory(),null,true,interrupted,
                        Math.min(maxResponses,settings.agent_max_steps??50));
                    this.stopHearing(hearing,result.usedTool,generation);
                } catch(error) {
                    this.stopHearing(hearing,false,generation);
                    if(!interrupted()) {
                        console.warn('Native conversation failed:',error.stack||error);
                        if(overBudget(error)) this.limited={directive:null,source};
                        await this.reportProblem(source,error);
                    }
                    if(typeof onResult==='function') onResult({stalled:false,usedTool:false,progressed:false,failed:true,cancelled:Boolean(interrupted()),error:error?.message||String(error)});
                    return false;
                }
                if(!result.work_done&&result.chat_response&&!interrupted()&&(this.fromPerson(source)||!isOutOfIdeas(result.chat_response))) await this.say(source,result.chat_response);
                await this.agent.history.save();
                if(typeof onResult==='function') onResult(result);
                return result.usedTool;
            }
            this.said=supervision||isOwnPrompting(originOf(this.agent,source))?null:{...saidBy(source,message),at:this.now()};
            try {
                const used=await this.assess(source,message,interrupted);
                this.missed=null;
                if(typeof onResult==='function') onResult({stalled:false,usedTool:Boolean(used),progressed:Boolean(used),brain:true});
                return used;
            }
            catch(error) {
                if(!interrupted()) {
                    console.warn('Brain request failed:',error.stack||error);
                    if(overBudget(error)) this.limited={directive:this.limited?.directive??null,source};
                    else if(event) this.missed={source,message:this.missed?.message??message.slice(SUPERVISION.length).trim(),at:this.now(),times:(this.missed?.times??0)+1};
                    // A player who spoke is told, and anyone of an event the first time. What comes after is the bot's own trying,
                    // and a routine check that failed is made again anyway.
                    if(!supervision||overBudget(error)||(event&&this.missed.times===1)) await this.reportProblem(source,error);
                }
                if(typeof onResult==='function') onResult({stalled:false,usedTool:false,progressed:false,failed:true,cancelled:Boolean(interrupted()),brain:true,error:error?.message||String(error)});
                return false;
            } finally {this.said=null;}
        });
        this.pending=operation.catch(()=>{});
        return operation;
    }
    /** The answer under way is over. What was said and it never read is answered next, unless a stop ended all of it. */
    stopHearing(hearing,outcome,generation) {
        if(this.hearing===hearing) this.hearing=null;
        hearing.close(outcome,generation===this.generation
            ?({source,message,shouldInterrupt,maxResponses,onResult})=>this.answer(source,message,shouldInterrupt,maxResponses,onResult):null);
    }
    async assess(source,message,interrupted=()=>false,attempt=0,steps=0,told=false) {
        const decision=await this.brain.processRequest(source,message);
        if(interrupted()&&decision) {
            this.events.tell('reply_dropped',{role:'brain',reason:'interrupted'});
            // The reply is in the conversation, and a provider refuses one with a call that has no result.
            for(const call of decision.operations??[]) this.toolResult(call,'Cancelled before execution.','cancelled');
        }
        if(interrupted()||!decision) return false;
        if(decision.operations) {
            let errorText='',terminal=false,turnedDown=false,spoke=false;
            // What a Brain writes beside a wait goes to nobody. With no job under way that loses the answer to a
            // finished job, or leaves one it only said it would start ("I'll look around first"), and no event will
            // come. It is told so, once a turn. A job this same reply stops is no longer under way.
            const named=name=>decision.operations.some(call=>call.name===name);
            const unheard=!told&&source!=='system'&&Boolean(decision.text?.trim())&&!['directTask','injectNote','say'].some(named);
            for(const call of decision.operations) {
                if(interrupted()) {this.toolResult(call,'Cancelled before execution.','cancelled');continue;}
                if(errorText) {this.toolResult(call,'NOT executed: an earlier supervision tool failed. Reassess its error first.','blocked');continue;}
                let result,status='ok',made=false;
                try {
                    result=await carryOut(this.agent,call,{by:'brain',stopped:()=>Boolean(interrupted()),perform:call=>{made=true;return this.apply(call,source,interrupted,steps);}});
                    if(typeof result==='object'&&result) {status=asToolResult(result).status;result=toolResultText(result);} // from a module, in the call's place
                    else if(result===false) status='cancelled'; // stopped on the way to a new job
                    // stopTask alone does not end the turn: a Brain that stops the work and then waits to be told it
                    // stopped has not yet given the job that takes its place.
                    // A call that something else answered in its place was not made: the Brain has that answer to go on from.
                    if(!made) turnedDown=true;
                    else if(call.name==='wait'&&unheard&&(!this.currentDirective||named('stopTask'))) {
                        told=true;result=`${this.nothingComes()} What you wrote was not sent to the player.`;
                    }
                    else if(call.name==='say') spoke=true;
                    else if(['directTask','injectNote','wait'].includes(call.name)||brainToolsOf(this.agent).find(t=>t.function.name===call.name)?.ends) terminal=true;
                } catch(error) {result=`Error: ${error.message}`;errorText=result;status='failed';}
                this.toolResult(call,result,status);
            }
            await this.agent.history?.save();
            if(errorText&&!this.currentDirective&&!interrupted()) {
                if(attempt<2) return await this.assess(source,`Correct the reported supervision-tool errors or explain the blocker: ${errorText}`,interrupted,attempt+1,steps+1,told);
                console.warn('Brain could not proceed:',errorText);
                if(this.fromPerson(source)) await this.say(source,OUT_OF_IDEAS.unplanned);
            }
            // Words end a turn. But a Brain that looks something up beside them ("I'm off to find sheep", and what it remembers
            // of sheep) means to go on from what it finds, and with no job and no goal nothing would wake it again. Asked once.
            const goesOn=spoke&&!terminal&&!told&&!this.currentDirective&&!this.commanded()&&!this.brain.goals.active().length
                &&decision.operations.some(call=>!['say','stopTask'].includes(call.name));
            if(spoke&&!goesOn) terminal=true;
            if(!errorText&&(!terminal||turnedDown)&&!interrupted()) {
                const what=goesOn?`What you said has been sent, so do not say it again. ${this.nothingComes()} If there is something for you to do, give the job now with directTask. If not, wait.`
                    :'Assign concrete work, answer the player, or wait if no work remains.';
                if(steps+1<(settings.agent_max_steps??50))
                    return await this.assess(source,`Continue from these supervision-tool results. ${what}`,interrupted,attempt,steps+1,told||goesOn);
                if(this.fromPerson(source)) await this.say(source,OUT_OF_IDEAS.unfinished);
            }
            return Boolean(this.currentDirective);
        }
        if(decision.route==='rp') {await this.reply(source,message,decision,interrupted);return false;}
        if(decision.route==='task') {
            await this.reply(source,message,decision,interrupted);
            return await this.startDirective({objective:decision.task_description,briefing:decision.task_system_prompt,
                replace:{cancel_and_start:true,inject:false}[decision.task_action]},source,interrupted);
        }
        throw new Error(`Unknown Brain route: ${decision.route}`);
    }
    async apply(call,source,interrupted=()=>false,step=0) {
        const a=call.arguments||{};
        const definition=brainToolsOf(this.agent).find(t=>t.function.name===call.name);
        if(!definition) throw new Error(notABrainTool(this.agent,call.name,a));
        validateArguments(definition,a);
        if(definition.perform) return String(await definition.perform(this.agent,a,{source,step,interrupted})??'Done.');
        if(['addGoal','completeGoal','removeGoal'].includes(call.name)) {
            const list=this.brain.applyGoalCall(call,this.answering()?this.said:null),by=this.answering();
            if(call.name==='addGoal') {if(by) this.asked.led(this.said,{goal:true});return list;}
            if(by&&call.name==='removeGoal') this.asked.forget();
            return this.brain.goals.open().length?list:`${list}\n${['No goal is open now.',this.asked.words()].join(' ').trim()}`;
        }
        if(call.name==='say') {
            if(typeof a.message!=='string') throw new Error('say requires message');
            // null: the bot is to be quiet, or this went to other bots, who had it already.
            return await this.say(source,a.message,true)===null?'Not said: it told the others nothing new, or you were asked to be quiet.':'Message delivered.';
        }
        if(call.name==='wait') return this.currentDirective||this.commanded()||!this.runsDry()?'Waiting for relevant events.':this.nothingComes();
        if(call.name==='stopTask') {
            const cut=cutWords(this.cutByQuickOrder());
            if(this.answering()) this.asked.over((this.currentDirective??this.lastDirective)?.asked,{calledOff:true});
            this.task.cancelTask();
            // Notes still queued were for this task. The next one starts without them.
            this.queue.clear();
            await this.halt();
            if(this.currentDirective) this.lastDirective={...this.currentDirective,outcome:'stopped'};
            this.setDirective(null);
            return ['Task stopped.',cut].filter(Boolean).join(' ');
        }
        if(call.name==='injectNote') {
            if(typeof a.note!=='string') throw new Error('injectNote requires a note');
            // A job that has ended reads no more, also while what follows from its end is still being seen to.
            if(!this.currentDirective&&this.lastDirective?.outcome!=='stopped'&&this.lastDirective)
                return await this.startDirective({...this.lastDirective,objective:this.lastDirective.objective,briefing:a.note},source,interrupted);
            if(!this.currentDirective) return 'No job is under way, so nobody read the note. Give the job with directTask if there is one to do.';
            this.queue.enqueue({source,message:a.note,type:'context'});return 'Context queued without replacing work.';
        }
        if(call.name==='directTask') {
            if(this.answering()) this.asked.led(this.said);
            return await this.startDirective(a,source,interrupted);
        }
        throw new Error(`Unknown Brain tool '${call.name}'`);
    }
    /** `waited`: the jobs a short order cut short, which are brought up again after this one. `asked`: whom it is for (askedBy). */
    async startDirective(args,source,interrupted=()=>false,{waited=this.cutByQuickOrder(),asked=this.askedBy(source,args.objective)}={}) {
        if(typeof args.objective!=='string'||!args.objective.trim()) throw new Error('directTask requires an objective');
        if(args.tools!==undefined) {
            const available=new Set(getToolDefinitions(this.agent).map(t=>t.function.name));
            if(!Array.isArray(args.tools)||args.tools.some(name=>typeof name!=='string'||!available.has(name)))
                throw new Error(`Tool grants require exact available names. Available: ${[...available].join(', ')}`);
        }
        const under=this.activeTask&&!this.task.cancelJob?this.currentDirective:null;
        // More about the job under way is context, not a fresh task. A different one is meant to be done, unless it says otherwise.
        const more=under&&!args.replace&&(args.replace===false||likeness(under.objective,args.objective)>=SAME_JOB);
        // A short order has no model that could read of it, and is soon over: what is given meanwhile comes next.
        if(under?.steps&&!args.replace&&(more||!under.steps.some(({lasts})=>lasts))) {
            const before=under.next;
            under.next={args,source,asked};
            return `It begins once this is done: ${under.objective}${before?`. It replaces the one that was to come next: ${before.args.objective}`:''}`;
        }
        if(more) {
            this.queue.enqueue({source,message:[args.objective,args.briefing,args.constraints].filter(Boolean).join('\n'),type:'context'});
            return 'Updated the active task without restarting it. With replace=true this is a new task in its place.';
        }
        if(this.activeTask&&!this.currentDirective) await this.activeTask;
        if(this.activeTask) {this.task.cancelTask();await this.halt();await this.activeTask;this.queue.clear();}
        if(interrupted()) return false;
        const fingerprint=this.fingerprint();
        if(this.lastDirective&&near(this.lastDirective.objective,args.objective)&&fingerprint===this.lastFingerprint) this.retasks++;
        else this.retasks=0;
        this.lastFingerprint=fingerprint;
        if(this.retasks>=3) {
            if(this.fromPerson(source)) await this.say(source,'I have paused repeated attempts without progress. I need a different approach.');
            return 'Repeated unchanged task refused. Change approach or ask the player.';
        }
        // Validate selected endpoints before handing the task off.
        this.agent.prompter.selectTaskModel?.(args.model||this.agent.prompter.model_selection?.default_task_model);
        const directive={id:randomUUID(),objective:args.objective,briefing:args.briefing||'',constraints:args.constraints||'',
            tools:args.tools,cut:waited.filter(({objective})=>!near(objective,args.objective)),model:args.model||(this.agent.prompter.model_selection?.enabled?this.agent.prompter.model_selection.default_task_model:undefined),source,asked,startedAt:this.now()};
        await this.agent.history?.add('system',jobInMemory(directive));
        this.launch(directive,()=>this.task.performTask(directive.objective,[directive.briefing,directive.constraints].filter(Boolean).join('\n'),directive));
        return under&&args.replace===undefined?`Task assigned. It replaces the one that was under way: ${under.objective}`:'Task assigned.';
    }
    /**
     * The jobs that wait for a short order, while it is under way or the follow it began goes on. They are brought up
     * again once that is over, however many short orders come after one another.
     * @returns {{objective: string, asked: object|null}[]}
     */
    cutByQuickOrder() {
        const {currentDirective:now,lastDirective:last}=this;
        if(now) return now.steps?waitingFor(now):[];
        return this.goingOn()?waitingFor(last):[];
    }
    /** What a short order has going on by itself (an endless follow), by its command's name, or null. One a player typed since is not it. */
    goingOn() {return this.lastDirective?.goesOn&&this.resumed&&this.agent.actions?.resume_func===this.resumed?this.lastDirective.goesOn:null;}
    /**
     * Has a few commands carried out in order, as a job with no Task model behind it, in place of any job under way.
     * @param {{action: string, args: object, beside?: boolean, lasts?: boolean}[]} steps - checked already. `beside`: what
     *   goes on by itself (an endless follow) goes on through it. `lasts`: it can go on for a night, so nothing waits for its end
     * @param {string} source - who asked
     * @param {object} [options]
     * @param {boolean} [options.staysWith] - whoever the bot follows, it goes on following afterwards
     * @param {() => boolean} [options.interrupted] - whether this was stopped meanwhile: then nothing is begun
     * @returns {Promise<{begun: boolean, cut: string|null}>} `cut`: the jobs that wait for this one, in words
     */
    async startSteps(steps,source,{staysWith=false,interrupted=()=>false}={}) {
        const now=this.currentDirective,cut=now&&!now.steps?[jobOf(now),...waitingFor(now)]:this.cutByQuickOrder();
        const waiting=cut.map(({objective})=>objective).join('; ')||null;
        const goesOn=staysWith?this.task.goesOn??this.goingOn():null;
        if(this.activeTask) {
            this.task.cancelTask();
            // What goes on is taken up again once these steps are done.
            await (goesOn?this.agent.actions?.stop():this.halt());
            await this.activeTask;this.queue.clear();
        }
        if(interrupted()) return {begun:false,cut:waiting};
        const objective=steps.map(stepWords).join(', then ');
        const directive={id:randomUUID(),objective,briefing:'',constraints:'',source,asked:this.askedBy(source),startedAt:this.now(),steps,cut,goesOn,own:!this.said};
        this.launch(directive,()=>this.task.performSteps(directive));
        return {begun:true,cut:waiting};
    }
    /**
     * An action that is taken up again by itself has failed. When it is what a short order had going on, the Brain is told
     * why, with the job that waited for it. `resumed`: what the bot was to take up again as that action began.
     */
    endedByItself(action,why,resumed) {
        const last=this.lastDirective;
        if(last?.goesOn!==action||!resumed||resumed!==this.resumed||this.currentDirective||this.held) return;
        // By now the last order can be another, one done beside it: the meal eaten on the way.
        const step=last.steps?.findLast(({action:begun})=>begun===action),what=step?stepWords(step):action;
        this.lastDirective={...last,objective:what,goesOn:null,outcome:'blocked',result:{work_done:false,blocked:true,reason:why}};
        this.brain.recordTaskOutcome(this.lastDirective.result);
        this.wake(last.source,[`Task blocked: ${what}: ${why}`,cutWords(waitingFor(last))].filter(Boolean).join('\n'));
    }
    // Starts the work of a directive, and sees to what follows when it ends, however it was carried out.
    launch(directive,work) {
        const {source}=directive;
        // A follow the Brain began is over once it gives the bot something else to do.
        if(this.goingOn()&&!directive.goesOn) this.agent.actions?.cancelResume?.();
        this.setDirective(directive);this.lastCheck=this.now();
        const generation=this.generation;
        this.task.source=source;
        let next=null; // the job given while these steps were under way, which begins as they end
        // How it goes on from here: read as the Brain is asked, since by then the next job can be under way.
        let over=null; // what a person had asked for, when this was all of it
        const stands=()=>this.currentDirective?`Under way now: ${this.currentDirective.objective}`:this.runsDry()?this.nothingUnderWay(over):'';
        const active=work().then(async result=>{
                if(generation!==this.generation||this.task.cancelJob||this.currentDirective?.id!==directive.id) return;
                next=directive.next;
                this.resumed=this.agent.actions?.resume_func??null;
                this.lastDirective={...directive,outcome:result.work_done?'done':result.blocked?'blocked':'paused',result,goesOn:this.resumed?result.goesOn??directive.goesOn??null:null};
                const unread=this.takeUnread();
                this.setDirective(null);this.brain.recordTaskOutcome(result);
                if(this.agent.decisions?.enabled&&result.work_done) {
                    const goals=this.brain.goals.active().filter(g=>!g.target);
                    const completed=await this.agent.decisions.checkGoals(goals,{results:this.task.lastResults,inventory:this.fingerprint()});
                    if(generation===this.generation) for(const id of completed) this.brain.goals.complete(id,this.agent.bot);
                }
                if(generation!==this.generation||this.task.cancelJob) return;
                // That a job ran out of ideas is for the Brain, which has the rest of the story and may have another way.
                const unsaid=!result.work_done&&isOutOfIdeas(result.chat_response);
                if(!result.work_done&&result.chat_response&&!unsaid) await this.say(source,result.chat_response);
                // Fixed steps that went well are what the Brain wanted, and leave it nothing to decide, unless they were its own
                // idea and nothing is left to do after them. A job they cut short waits on while what they began goes on.
                const waits=this.lastDirective.goesOn||next?'':cutWords(directive.cut);
                if(directive.steps&&result.work_done&&!waits&&!unread) {
                    if(directive.own&&!next&&!this.lastDirective.goesOn&&this.runsDry()) this.wake(source,`Done: ${directive.objective}. ${this.nothingUnderWay()}`);
                    return;
                }
                if(result.work_done) this.failedJobs.done(directive);
                if(result.work_done&&!directive.steps) over=this.asked.over(directive.asked);
                // Which model had a job says nothing of steps that no model had a part in.
                const hint=result.work_done||directive.steps?'':this.failedJobs.note(directive);
                const tools=directive.steps?'':`\nRecent tools: ${JSON.stringify(this.task.lastResults)}`;
                const limits=result.work_done||!directive.constraints?'':`\n${LIMITS_TO_CHANGE}`;
                const untold=unsaid&&this.fromPerson(source)?`\nNobody has told ${source} how this went.`:'';
                this.wake(source,`Task ${this.lastDirective.outcome}: ${JSON.stringify(result)}${tools}${limits}${waits&&`\n${waits}`}${hint}${unread}${untold}`,{stands});
            }).catch(async error=>{
                if(generation!==this.generation||this.task.cancelJob) return;
                console.warn('Task failed:',error.stack||error);
                const unread=this.takeUnread();
                if(overBudget(error)) {
                    // The job is no failure, and the Brain can't be asked either: it is told once the limit lifts.
                    this.lastDirective={...directive,outcome:'paused',result:{chat_response:error.message,limited:true}};this.setDirective(null);
                    this.limited={directive,source,unread};
                    await this.reportProblem(source,error);
                    return;
                }
                next=directive.next;
                this.lastDirective={...directive,outcome:'blocked',error:error.message};this.setDirective(null);
                await this.reportProblem(source,error);
                this.wake(source,`Task error: ${error.message}${this.failedJobs.note(directive)}${unread}`,{stands});
            }).finally(async()=>{
                if(this.activeTask===active) {this.activeTask=null;this.queue.clear();}
                await this.agent.history?.save();
                if(!next||generation!==this.generation||this.activeTask) return;
                const answer=await this.startDirective(next.args,next.source,()=>generation!==this.generation,{waited:directive.cut,asked:next.asked})
                    .catch(error=>`Task error: ${error.message}`);
                if(generation===this.generation&&!String(answer).startsWith('Task assigned')) this.wake(next.source,`${next.args.objective}: ${answer}`,{kind:'next'});
            })
            // Only a task that replaces this one waits for its end, so what fails there (the save, the reply) is logged.
            .catch(error=>console.error('Failed to finish up after the task:',error?.message??error));
        this.activeTask=active;
    }
    /** What the Brain sent to a job and the job had not read when it ended, in words for the Brain. The next job doesn't get it. */
    takeUnread() {
        const notes=this.queue.drain().map(({message})=>message);
        return notes.length?`\nIt ended before it read this from you: ${notes.join('\n')}`:'';
    }
    // Asks the Brain what comes next. Events that come close together make one request: of each `kind` the latest
    // is told, and different kinds are told together, as the news of whoever waits for an answer when only one of them is.
    // `stands` answers, as the Brain is asked, how things stand by then: told after everything else.
    wake(source,message,{kind='work',stands=null}={}) {
        if(!this.ready||!this.agent.prompter.use_brain) return;
        const kinds=this.pendingWake?.kinds??new Map();kinds.set(kind,{message,stands});
        const before=this.pendingWake?.source;
        this.pendingWake={source:source==='system'&&before?before:source,kinds,message:[...kinds.values()].map(({message:text})=>text).join('\n')};
        if(this.wakeTimer) return;
        this.wakeTimer=setTimeout(()=>{this.wakeTimer=null;this.flushWake().catch(error=>console.warn('Brain wake:',error.message));},250);
        this.wakeTimer.unref?.();
    }
    async flushWake() {
        const event=this.pendingWake;this.pendingWake=null;
        if(!event||!this.ready) return;
        const generation=this.generation;
        if(event.message.startsWith('Periodic status:')&&this.agent.decisions?.enabled&&this.currentDirective) {
            const status=await this.agent.decisions.taskStatus(this.currentDirective.objective,this.task.lastResults);
            if(generation!==this.generation) return;
            if(status==='continue'&&(this.gatedChecks||0)<3) {this.gatedChecks=(this.gatedChecks||0)+1;return;}
            this.gatedChecks=0;
        }
        const stand=[...event.kinds?.values()??[]].map(({stands})=>stands?.()).filter(Boolean);
        await this.handleMessage(event.source,`${SUPERVISION} ${[event.message,...stand].join('\n')}`,()=>false,1);
    }
    tick() {
        if(!this.ready) return;
        this.resumeAfterLimit();
        this.tellAgain();
        if(!this.agent.prompter.use_brain) return;
        const seconds=this.agent.prompter.profile?.brain_check_in_seconds??settings.brain_check_in_seconds??60;
        if(seconds<=0) return;
        if(!this.currentDirective) {this.watchGoals();return;}
        this.goalSince=null;
        if(this.currentDirective.steps) return; // nothing for the Brain to look over
        if(this.now()-this.lastCheck<seconds*1000) return;
        this.lastCheck=this.now();
        this.wake(this.currentDirective.source,`Periodic status: ${this.agent.actions.currentActionLabel||'awaiting Task response'}. ${this.agent.actions.progress?.message||''}`);
    }
    // An event the Brain could not be told is told again after a while: nothing else would wake it, unless it has goals.
    tellAgain() {
        const {missed}=this;
        if(!missed||missed.times>TOLD_AGAIN||this.held||this.wakeTimer||this.agent.prompting||this.now()-missed.at<TELL_AGAIN_MS*2**(missed.times-1)) return;
        missed.at=Infinity; // until it is known how this one went
        this.wake(missed.source,`The request that told you this failed, so here it is again. ${missed.message}`);
    }
    // Whether the bot does what a command told it to, now or as soon as it is idle again (an endless follow). It is then at
    // work with no job of the Brain's, and what a mode does of itself is not that.
    commanded() {
        const {actions}=this.agent;
        return Boolean(actions?.resume_func)||(!this.agent.isIdle()&&!this.ownIdea());
    }
    ownIdea() {return Boolean(this.agent.actions?.currentActionLabel?.startsWith('mode:'));}
    // Work a usage limit cut short is taken up once there is room below the limit, by whoever was at it, unless a player
    // has stopped it meanwhile or something else is under way.
    resumeAfterLimit() {
        const {limited,agent}=this;
        if(!limited||this.held||!this.deaths.alive||this.deaths.times||this.activeTask||this.commanded()||this.wakeTimer||agent.prompting||agent.prompter.usage?.available?.()===false) return;
        this.limited=null;
        const brain=agent.prompter.use_brain,job=limited.directive;
        const told=`The usage limit that paused you has lifted. ${job
            ?`It cut this job short: ${job.objective}. If it is still wanted, take it up again with directTask, from how things stand now.${limited.unread??''}`
            :'Go on from where the conversation stopped, if it still makes sense.'}`;
        if(brain) this.wake(limited.source,told,{kind:'limit'});
        else if(!selfPrompterOf(agent).isActive()) agent.handleMessage('system',told).catch(error=>console.warn('After the usage limit:',error.message));
    }
    /**
     * Whether the Brain may be given something to do unasked: no work of the Brain's or a
     * command's is under way or about to be, and nobody stopped the bot.
     */
    isFree() {
        return this.ready&&!this.held&&this.deaths.alive&&!this.deaths.times&&!this.currentDirective&&!this.activeTask&&!this.commanded()&&!this.wakeTimer&&!this.agent.prompting
            &&!convoManager.inConversation()&&this.agent.prompter.usage?.available?.()!==false;
    }
    /** Whether nothing will ask the Brain for more once the work in hand is over. A helper starts nothing by itself. */
    runsDry() {return !this.brain.goals.open().length&&!ask(this.agent,ONLY_ASKED)?.();}
    /** What the Brain is told when nothing is under way: that nothing will come, when so, and what a person asked for. `over`: what of that was done just now. */
    nothingUnderWay(over=null) {
        return [this.nothingComes(),this.brain.goals.open().length?'':this.asked.words(over)].filter(Boolean).join(' ');
    }
    /** That no job is under way and, when nothing will ask the Brain for more, what there still is that wakes it. */
    nothingComes() {
        if(!this.runsDry()) return 'No job is under way.';
        const wakes=['someone speaks to you',...wakesOf(this.agent)],last=wakes.pop();
        return `No job is under way and no goal is open, so nothing will wake you until ${wakes.length?`${wakes.join(', ')} or `:''}${last}.`;
    }
    // A goal is worked on through jobs. When none is under way and nothing else will bring one, the Brain is asked.
    watchGoals() {
        if(!this.isFree()||!this.brain.goals.active().length) {this.goalSince=null;return;}
        this.goalSince??=this.now();
        if(this.now()-this.goalSince<Math.min(GOAL_WAIT_MS*2**this.goalChecks,LONGEST_GOAL_WAIT_MS)) return;
        if(!this.agent.isIdle()) return; // a mode is at something: as soon as it is done
        this.goalSince=null;this.goalChecks++;
        this.wake('system','No job is under way, and your goals are not done. Give the next job toward one with directTask, taking another way if the last one failed. If a goal is done, complete it; if it is no longer wanted, remove it.',{kind:'goals'});
    }
    async reply(source,message,decision,interrupted) {
        const reply=decision.reply||await this.rp.respond(source,message,decision);
        if(reply&&!decision.reply&&interrupted()) this.events.tell('reply_dropped',{role:'rp',reason:'interrupted'});
        if(reply&&!interrupted()) {await this.say(source,reply);await this.agent.history.save();}
    }
    /** Hands the Brain the result of one of its tools. The words alone don't say how it went, so whoever listens is told. */
    toolResult(call,result,status='ok') {
        this.events.tell('brain_tool',{call,result:String(result),status});
        this.brain.recordToolResult(call,result);
    }
    async say(source,text,transform=false) {
        if(!text?.trim()) return;
        const generation=this.generation;
        if(this.lastSaid?.source===source&&this.lastSaid.text===text&&this.now()-this.lastSaid.at<10000) return;
        const replies=this.rp.replies;
        if(transform&&this.agent.prompter.profile?.use_rp_agent!==false) text=await this.rp.transform(text,source);
        if(generation!==this.generation) {
            // A line put into the character's voice is said only if nothing was stopped while it was rewritten.
            if(this.rp.replies!==replies) this.events.tell('reply_dropped',{role:'rp',reason:'interrupted'});
            return;
        }
        this.lastSaid={source,text,at:this.now()};
        try {await this.agent.history?.add(this.agent.name,text);} catch(error) {console.warn('Reply history:',error.message);}
        return await this.agent.routeResponse(source,text);
    }
    /**
     * Says that a request failed. Another bot is not told: it would answer, and two bots whose requests fail would tell
     * each other so without end. It is said in open chat instead, for people to see, and the other bot asks again
     * once it has waited long enough.
     */
    async reportProblem(source,error) {
        // A usage limit is told once, not to everyone who asks something of the bot while it lasts.
        const voice=overBudget(error)?ask(this.agent,BUDGET_VOICE):null;
        if(voice) {voice();return;}
        const text=responseProblem(error);
        if(this.agent.botListening?.(source)) await this.agent.openChat(text);
        else await this.say(source,text);
    }
    /** The person whose words the Brain is answering now, or null. */
    answering() {return this.said&&this.fromPerson(this.said.who)?this.said.who:null;}
    /**
     * Whom a job given now is for and what they said, `{who, text}`, or null for the bot's own idea. It is for whoever is
     * being answered. A job taken up again is for whom it was before. Else it goes on with what the last one was for, until
     * that is done, and then with what the same person still has a goal open for.
     */
    askedBy(source,objective=null) {
        if(this.said) return this.said;
        const last=this.lastDirective,again=objective&&waitingFor(this.currentDirective??last??{}).find(job=>near(job.objective,objective));
        if(again) return again.asked??null;
        if(isOwnPrompting(originOf(this.agent,source))) return null;
        const before=last?.source===source?last:null;
        if(before?.asked&&(before.outcome!=='done'||before.own)) return before.asked;
        const words=new Set(this.brain.goals.open().filter(({asker})=>asker===source).map(({asked_for:text=''})=>text));
        // Of several wishes it can be any.
        if(words.size) return {who:source,text:words.size===1?[...words][0]:''};
        return before?null:{who:source,text:''};
    }
    fromPerson(source) {return isPerson(originOf(this.agent,source));}
    fingerprint() {return JSON.stringify(this.agent.bot?.inventory?.items()?.map(i=>[i.name,i.count])||[]);}
    snapshot() {return {version:1,goals:this.brain.goals.toJSON(),notes:this.rp.playerNotes,locations:savedPlacesOf(this.agent)?.getJson?.(),
        directive:this.currentDirective??this.limited?.directive??null,lastDirective:this.lastDirective,asked:this.asked.kept,cut:this.held?[]:this.cutByQuickOrder(),held:this.held,scope:this.scope()};}
    scope() {return `${settings.host}:${settings.port}/${settings.world_id||this.agent.bot?.worldIdentity||'unknown'}/${this.agent.bot?.game?.dimension||'unknown'}`;}
    restore(state, turns = []) {
        if (state?.version === 1) this.saved = state;
        if (this.agent.prompter.use_brain && turns.length) {
            this.brain.message_history.push(...turns, {
                role: 'system',
                content: 'The preceding conversation is from before the restart. Use it for context. Reassess any prior work against the current world and the latest request before taking action.'
            });
        }
    }
    onSpawn() {
        this.ready=true;
        if(this.saved) {
            this.brain.goals.restore(this.saved.goals);
            this.held=this.saved.held===true;
            this.asked.restore(this.saved.asked);
            this.rp.playerNotes=Object.assign(Object.create(null),this.saved.notes||{});
            if(this.saved.scope===this.scope()&&this.saved.locations) savedPlacesOf(this.agent)?.loadJson?.(this.saved.locations);
            // A follow that went on by itself is over with the process, and the job that waited behind it is not.
            const {directive,lastDirective}=this.saved,cut=cutWords(waitingFor(directive??this.saved));
            if(this.saved.scope===this.scope()&&(directive||cut)) {
                if(directive) this.lastDirective={...directive,outcome:'paused'};
                this.wake((directive??lastDirective)?.source??'system',[directive?`Restarted. Reassess this saved objective against fresh world state before resuming: ${directive.objective}`
                    :`Restarted, which ended this: ${lastDirective?.objective}.`,cut].filter(Boolean).join('\n'));
            }
            this.saved=null;
        }
    }
}
