import { Goals, checklistItem } from '../goals/goals.js';
import { toolCallMessage } from '../../models/_tool_request.js';
import { parseObject, functionTool } from './structured.js';
import { getToolDefinitions } from '../commands/tool_registry.js';
import { kernelOf } from '../framework/index.js';
import { withNews } from '../turn/result.js';

/** How what the Brain is told unasked begins, and a routine check on a running job. */
export const SUPERVISION='[Supervision event]';
export const CHECK_IN=`${SUPERVISION} Periodic status:`;

export const brainTools=[
    functionTool('directTask','Assign the Task one concrete objective, briefing and constraints. Do not replace healthy work just to repeat it.',{
        objective:{type:'string'},briefing:{type:'string'},constraints:{type:'string',description:'Limits, if the job needs any. Name the player who set one: a limit without a name is your own, and ends with the job.'},tools:{type:'array',items:{type:'string'}},model:{type:'string'},
        replace:{type:'boolean',description:'true: a new job in place of the one under way. false: more for the one under way, which goes on. Left out, a clearly different job replaces it.'},
    },['objective']),
    functionTool('injectNote','Give new context to the running Task without restarting it.',{note:{type:'string'}}),
    functionTool('stopTask','Cancel current work.',{}),
    functionTool('say','Say a useful user-facing message. Completion is reported once.',{message:{type:'string'}}),
    functionTool('wait','No action is needed now.',{}),
    functionTool('addGoal','Record a durable goal. Supply an inventory target when success can be measured.',{
        name:{type:'string'},description:{type:'string'},priority:{type:'number'},item:{type:'string'},count:{type:'integer'},
    },['name']),
    functionTool('completeGoal','Mark a goal complete after verifying evidence; inventory targets are checked in code.',{name:{type:'string'}}),
    functionTool('removeGoal','Remove a goal no longer wanted.',{name:{type:'string'}}),
];

const added = new WeakMap(); // kernel -> what its modules added, in order: a tool, or { name, tools }

const moduleTool = ({ name, description, properties = {}, required, ends = false, covers = null, perform }) => {
    if (typeof perform !== 'function') throw new TypeError(`The Brain tool ${name} needs a perform function`);
    return { ...functionTool(name, description, properties, required), ends, covers, perform };
};

/** Adds a module's tool, or its tools, to its agent's Brain (BRAIN_TOOLS, points.js), and returns what takes it out again. */
export function addBrainTool(kernel, given) {
    const entries = added.get(kernel) ?? [];
    const entry = given.tools ? given : moduleTool(given);
    if (!given.tools && [...brainTools, ...entries].some(tool => tool.function?.name === given.name)) throw new Error(`The Brain has a tool named ${given.name} already`);
    added.set(kernel, [...entries, entry]);
    return () => added.set(kernel, added.get(kernel).filter(other => other !== entry));
}
/** The tools an agent's Brain has: the built-in ones, then its modules'. A module's has a `perform` beside its definition. */
export function brainToolsOf(agent) {
    const entries = added.get(kernelOf(agent));
    return entries?.length ? [...brainTools, ...entries.flatMap(entry => (entry.tools ? entry.tools(agent).map(moduleTool) : [entry]))] : brainTools;
}

// What the Brain has of its own for a job's tool it may reach for.
const OWN_WAY={startConversation:'say'};
/** What to tell a Brain that calls a tool it has not got: how to have it done instead, or which tools it has. */
export function notABrainTool(agent,name) {
    if(Object.hasOwn(OWN_WAY,name)) return `Unknown Brain tool '${name}'. To say something yourself, call ${OWN_WAY[name]}.`;
    const other=brainToolsOf(agent).find(tool=>tool.covers?.(name)); // core hook 102: a module's tool that does it
    if(other) return `Unknown Brain tool '${name}'. ${other.function.name} does it.`;
    if(getToolDefinitions(agent).some(tool=>tool.function.name===name)) return `Unknown Brain tool '${name}'. It is for a job: give one with directTask.`;
    return `Unknown Brain tool '${name}'. You have: ${brainToolsOf(agent).map(tool=>tool.function.name).join(', ')}.`;
}

export class BrainAgent {
    // events: where the goals tell of their changes (the agent system's, system.js).
    constructor(agent,queue,{events=null}={}) {this.agent=agent;this.messageQueue=queue;this.goals=new Goals({events});this.message_history=[];this.active_goal=null;}
    async processRequest(source,message) {
        const checkIn=message.startsWith(CHECK_IN);
        const task=this.agent.agentSystem?.currentDirective;
        const content=`${source}: ${message}\nGoals:\n${this.goals.listFormattedGoals()}\nCurrent task: ${task?.objective||'none'}\nRecent outcome: ${this.lastOutcome||'none'}`;
        // Fork hook (docs/core-hooks.md, 273): what the bot has to tell in passing goes under the next message.
        this.message_history.push({role:'user',content:withNews(this.agent,'brain',content)});
        if(this.message_history.length>80) {
            const next=this.message_history.findIndex((m,i)=>i>=this.message_history.length-40&&m.role==='user');
            if(next>0) this.message_history=this.message_history.slice(next);
        }
        const [text,calls,reasoning]=await this.agent.prompter.handleRequest('brain',this.message_history,
            brainToolsOf(this.agent).map(({type,function:definition})=>({type,function:definition})),null,{checkIn});
        this.message_history.push(toolCallMessage(text,calls,reasoning));
        if(calls.length) return {route:'control',operations:calls,text};
        const parsed=parseObject(text);
        if(parsed&&['task','rp'].includes(parsed.route)) {
            if(parsed.route==='task'&&typeof parsed.task_description!=='string') throw new Error('Brain task decision needs a description');
            return parsed;
        }
        if(text?.trim()) return {route:'rp',reply:text};
        throw new Error('Brain returned neither a decision nor a reply');
    }
    recordToolResult(call,result) {
        this.message_history.push({role:'tool',name:call.name,tool_call_id:call.id,content:String(result)});
        // Trim only at complete exchanges, never orphan a provider tool-result message.
        if(this.message_history.length>40) {
            const next=this.message_history.findIndex((m,i)=>i>10&&m.role==='user');
            if(next>0) this.message_history=this.message_history.slice(next);
        }
    }
    /**
     * Notes something that happened in the world. While the calls of the last reply are still being carried out, the
     * note goes before that reply: a provider may take the results of calls only straight after them.
     */
    recordNote(note) {
        const history=this.message_history;
        const last=history.findLastIndex(message=>message.role!=='tool');
        const open=(history[last]?.tool_calls?.length??0)>history.length-1-last;
        history.splice(open?last:history.length,0,{role:'system',content:note});
    }
    recordTaskOutcome(result) {this.lastOutcome=JSON.stringify(result);}
    // asker: the person the Brain was answering, or null for the bot's own idea.
    applyGoalCall(call,asker=null) {
        const a=call.arguments||{};
        if(typeof a.name!=='string'||!a.name.trim()) throw new Error(`${call.name} requires a goal name`);
        if(call.name==='addGoal') {
            let target=null;
            if(a.item!==undefined||a.count!==undefined) {
                if(typeof a.item!=='string'||!Number.isSafeInteger(a.count)||a.count<1) throw new Error('Inventory goal requires item and positive integer count');
                target={item:a.item.replace(/^minecraft:/,''),count:a.count};
            }
            const goal=this.goals.addGoal(a.name,a.description||'',Number.isFinite(a.priority)?a.priority:1,[],target);
            if(asker) goal.asker=asker;
        } else if(call.name==='completeGoal') this.goals.complete(a.name,this.agent.bot);
        else this.goals.removeGoal(a.name);
        return this.goals.listFormattedGoals();
    }
}
