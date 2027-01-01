import { randomUUID } from 'node:crypto';
import { everythingHad } from '../library/had.js';
import { ago, howLong } from '../library/how_long.js';

export class checklistItem {
    constructor(description) {this.description=description;this.completed=false;}
}
const NOTES_KEPT=10,NOTE_LENGTH=300,DONE_READ_OUT=3;
/** A day of the game. What was finished longer ago no longer says how things are, and a younger goal needs no age. */
export const GAME_DAY_MS=20*60000;
/** How many of an item the bot has: in its bag, worn or held in either hand. */
export const heldCount=(bot,item)=>everythingHad(bot)?.[item]??0;
// A goal is active, waiting (`waiting_for`, in words, since `waiting_since`) or completed. `log` holds its latest notes,
// { at, text }. Each goal added, completed or removed is told as a `goal` fact ({ op, name, target, verified, error }) to
// `events` (src/utils/facts.js), when there is one. A completion checked against the bag says how the check went.
// `asker` is the person a goal was set for, when one asked, or the lead of a helper, and `asked_for` what they said.
// `set_at` is when it was set, `moved_at` when something last came of it (a step, a note, more of its item), and `done_at`
// when it was completed, for as long as that is read out. A goal saved before there were these has none.
// A goal that is a part of a shared project (src/agent/projects/) has that part's key as `part`, and as `had` how many of
// its item were counted among everyone at it.
export class Goals {
    constructor({events=null}={}) {this.goals=[];this.events=events;}
    addGoal(name,goal_description='',priority=1,check_list=[],target=null) {
        const existing=this.getGoal(name);
        const goal=existing&&existing.status!=='completed'?existing:{id:randomUUID(),name,goal_description,priority,check_list,status:'active',target,log:[],set_at:Date.now()};
        if(goal!==existing) this.goals.push(goal);
        else if(goal.status==='waiting') this.resume(goal.id); // whoever sets it again wants it now
        this.events?.tell('goal',{op:'add',name,target:goal.target??null});
        return goal;
    }
    setPriority(name,priority) {const goal=this.getGoal(name);if(goal) goal.priority=priority;}
    removeGoal(name) {
        this.events?.tell('goal',{op:'remove',name});
        this.goals=this.goals.filter(g=>g.name!==name&&g.id!==name);
    }
    listGoals() {return this.goals;}
    /** The goal with this id or name. A name can be given again once its goal is done: then the open one is meant, or else the latest. */
    getGoal(name) {
        const named=this.goals.filter(g=>g.name===name);
        return this.goals.find(g=>g.id===name)??named.findLast(g=>g.status!=='completed')??named.at(-1);
    }
    /** What to say of a name that no goal has: the goal it is a step of, or else the goals there are. */
    notAGoal(name) {
        const plain=text=>String(text??'').trim().toLowerCase(),asked=plain(name),open=this.goals.filter(g=>g.status!=='completed');
        const isStep=({description})=>{const step=plain(description);return Boolean(step&&asked)&&(step.startsWith(asked)||asked.startsWith(step));};
        const whole=open.find(g=>g.check_list.some(isStep));
        if(whole) return `Unknown goal: ${name}. It is a step of the goal "${whole.name}".`;
        return `Unknown goal: ${name}. ${open.length?`Your open goals: ${open.map(g=>`"${g.name}"`).join(', ')}.`:'You have no open goal.'}`;
    }
    complete(name,bot) {
        const goal=this.getGoal(name);
        const target=goal?.target??null;
        try {
            if(!goal) throw new Error(this.notAGoal(name));
            if(goal.target) {
                const held=heldCount(bot,goal.target.item);
                if(!this.isFulfilled(goal,bot)) throw new Error(`Goal needs ${goal.target.count} ${goal.target.item}; inventory has ${held}${goal.had>held?`, and ${goal.had} were counted among everyone`:''}`);
            }
        } catch(error) {
            this.events?.tell('goal',{op:'complete',name,target,verified:false,error:String(error?.message||error)});
            throw error;
        }
        goal.status='completed';goal.done_at=Date.now();delete goal.waiting_for;delete goal.waiting_since;
        this.events?.tell('goal',{op:'complete',name:goal.name,target,verified:target?true:null});
        return goal;
    }
    /** Whether the bot has what a goal with an inventory target asks for, or those at a shared part have it between them. */
    isFulfilled({target,had=0},bot) {return Boolean(target)&&Math.max(heldCount(bot,target.item),had)>=target.count;}
    /** Gives a goal its steps. One that was done already stays done. */
    plan(name,steps) {
        const goal=this.getGoal(name),done=new Set(goal.check_list.filter(i=>i.completed).map(i=>i.description));
        goal.check_list=steps.map(step=>Object.assign(new checklistItem(step),{completed:done.has(step)}));
    }
    addNote(name,text) {
        const goal=this.getGoal(name);
        goal.log=[...(goal.log??[]),{at:Date.now(),text:String(text).trim().slice(0,NOTE_LENGTH)}].slice(-NOTES_KEPT);
        this.moved(goal.id);
    }
    /** Something came of a goal. */
    moved(name) {this.getGoal(name).moved_at=Date.now();}
    /** What was finished so far says nothing of how things are now: the bot died, and lost what it had. */
    forgetFinished() {for(const goal of this.goals) delete goal.done_at;}
    /** Sets a goal aside until something comes. Whoever knows what that is calls resume. `own`: no player had a word in it. */
    wait(name,waitingFor,{own=false}={}) {Object.assign(this.getGoal(name),{status:'waiting',waiting_for:waitingFor,waiting_since:Date.now(),own_wait:own});}
    resume(name) {const goal=this.getGoal(name);goal.status='active';delete goal.waiting_for;delete goal.waiting_since;delete goal.own_wait;}
    waiting() {return this.goals.filter(g=>g.status==='waiting');}
    active() {return this.goals.filter(g=>g.status==='active');}
    /** Active or waiting: what is still to come. */
    open() {return this.goals.filter(g=>g.status!=='completed');}
    listFormattedGoal(name) {
        const g=this.getGoal(name);
        if(!g) return `Goal '${name}' not found.`;
        const state=g.status==='waiting'?`waiting for: ${g.waiting_for}`:g.status;
        return [`${[`${g.name} (${state}`,`priority ${g.priority}`,...this.ageOf(g)].join(', ')}): ${g.goal_description}`,
            ...(g.status==='completed'?[]:[...g.check_list.map(i=>`[${i.completed?'x':' '}] ${i.description}`),
                ...(g.log??[]).map(({at,text})=>`- ${text}${Number.isFinite(at)?` (${ago(Date.now()-at)})`:''}`)])].join('\n');
    }
    /** How long ago an open goal was set, and for how long nothing has come of it, once it is a day of the game or more. */
    ageOf({status,set_at:set,moved_at:moved=set}) {
        const since=at=>Number.isFinite(at)&&Date.now()-at>=GAME_DAY_MS?howLong(Date.now()-at):null;
        if(status==='completed') return [];
        const still=status==='active'?since(moved):null;
        return [...(since(set)?[`set ${since(set)} ago`]:[]),...(still?[moved===set?'nothing new since':`nothing new for ${still}`]:[])];
    }
    /** Every goal that is open, the most important first, then the latest few that were done within a day of the game. */
    listFormattedGoals() {
        const open=this.open().sort((a,b)=>b.priority-a.priority);
        const done=this.goals.filter(g=>g.status==='completed'&&Date.now()-g.done_at<GAME_DAY_MS).slice(-DONE_READ_OUT);
        return [...open,...done].map(g=>this.listFormattedGoal(g.id)).join('\n')||'No current goals.';
    }
    markChecklistItem(name,description,completed=true) {
        const item=this.getGoal(name)?.check_list.find(i=>i.description===description);
        if(!item) return false;
        if(completed&&!item.completed) this.moved(name);
        item.completed=completed;return true;
    }
    toJSON() {return structuredClone(this.goals);}
    restore(goals) {
        if(!Array.isArray(goals)) return;
        const statusOf=g=>g.status==='completed'||(g.status==='waiting'&&typeof g.waiting_for==='string')?g.status:'active';
        const notesOf=g=>Array.isArray(g.log)?g.log.filter(note=>typeof note?.text==='string'):[];
        this.goals=goals.filter(g=>g&&typeof g.name==='string').slice(-100).map(g=>({...g,id:g.id||randomUUID(),
            status:statusOf(g),log:notesOf(g),moved_at:g.moved_at??notesOf(g).findLast(({at})=>Number.isFinite(at))?.at,priority:Number.isFinite(g.priority)?g.priority:1,
            target:g.target&&typeof g.target.item==='string'&&Number.isSafeInteger(g.target.count)&&g.target.count>0?g.target:null,
            check_list:Array.isArray(g.check_list)?g.check_list.filter(i=>i&&typeof i.description==='string'):[]}));
    }
}
