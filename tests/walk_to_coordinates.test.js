import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import mcData from 'minecraft-data';
import { Vec3 } from 'vec3';
import { executeTool, getToolDefinitions } from '../src/agent/commands/tool_registry.js';
import { ActionManager } from '../src/agent/action_runtime.js';
import { setSettings } from '../src/agent/settings.js';
import { feetBlock, watchWalkingProgress } from '../src/agent/commands/tools/walk_to_coordinates.js';
import { tripIsCareful, tripWayOf } from '../src/agent/library/trip_way.js';
import { GAME_VERSION } from './helpers/game_version.js';
import { loadGameData } from './helpers/game_data.js';

await loadGameData(); // the walk is goToGoal's, which reads block names

function fixture(goto) {
    const bot=new EventEmitter();
    Object.assign(bot,{registry:mcData(GAME_VERSION),version:GAME_VERSION,entity:{position:new Vec3(0.5,64,0.5)},physics:{gravity:0.08},output:'',
        blockAt:pos=>({name:pos.y===64?'oak_stairs':'air',getProperties:()=>({facing:'north'})}),
        modes:{isOn:()=>true,pause(){},unpause(){}},
        chat:()=>assert.fail('walking must never use chat or teleport')});
    const old={old:true}; let selected;
    bot.pathfinder={movements:old,setMovements(value){this.movements=value;if(value!==old)selected=value;},
        getPathFromTo:function*(){yield {result:{status:'success',path:[]}};},
        setGoal(value){assert.equal(value,null);},
        goto:goal=>{
            // the walk is held to a careful trip on foot while it runs
            assert.equal(tripWayOf(bot),'walk'); assert.equal(tripIsCareful(bot),true);
            return goto(bot,goal);
        }};
    const agent={bot,clearBotLogs(){},requestInterrupt(){}};
    agent.actions=new ActionManager(agent);
    return {agent,bot,old,getSelected:()=>selected};
}

test('walking uses safe collision-aware pathfinding in cheat mode and verifies the destination',async()=>{
    setSettings({building_tools:true,allow_insecure_coding:false});
    const f=fixture(bot=>{bot.entity.position=new Vec3(2.5,65,3.5);return Promise.resolve();});
    const args={x:2,y:65,z:3};
    const result=await executeTool(f.agent,'walkToCoordinates',args);
    assert.equal(result.status,'ok'); assert.match(result.text,/"reached":true/);
    const m=f.getSelected();assert.equal(m.canDig,false);assert.equal(m.allow1by1towers,false);
    assert.deepEqual(m.scafoldingBlocks,[]);assert.equal(m.canOpenDoors,true);assert.equal(m.allowParkour,false);assert.equal(m.allowSprinting,false);
    assert.equal(f.bot.pathfinder.movements,f.old);
    assert.equal(tripWayOf(f.bot),'any','the trip way is put back');assert.equal(tripIsCareful(f.bot),false);
    assert.ok(!getToolDefinitions({blocked_actions:['goToCoordinates']}).some(t=>t.function.name==='walkToCoordinates'));
});

test('failed walking reports the actual position and surrounding blocks instead of success',async()=>{
    const f=fixture(()=>Promise.reject(new Error('No path to the goal!')));
    const result=await executeTool(f.agent,'walkToCoordinates',{x:2,y:65,z:3});
    assert.equal(result.status,'failed');assert.equal(result.code,'unreachable');
    assert.match(result.text,/"actual":\{"x":0.5,"y":64,"z":0.5\}/);
    assert.match(result.text,/oak_stairs/);assert.match(result.text,/No path/);
    assert.equal(f.bot.pathfinder.movements,f.old);
});

test('timeout and cancellation stop pathfinding and restore prior movement settings',async()=>{
    // Walks that never end by themselves; each is ended when the test is over, so the walk's own timers stop.
    const hung=[];
    const f=fixture(()=>new Promise((resolve,reject)=>hung.push(reject)));let stops=0;
    f.bot.pathfinder.setGoal=()=>{stops++;};
    const timed=await executeTool(f.agent,'walkToCoordinates',{x:2,y:65,z:3,timeoutMs:1000});
    assert.equal(timed.status,'failed');assert.equal(timed.code,'timeout');
    assert.equal(stops,1);assert.equal(f.bot.pathfinder.movements,f.old);
    const pending=executeTool(f.agent,'walkToCoordinates',{x:2,y:65,z:3});
    await new Promise(resolve=>setImmediate(resolve));
    await f.agent.actions.stop();
    const cancelled=await pending;assert.equal(cancelled.status,'cancelled');
    assert.equal(stops,2);assert.equal(f.bot.pathfinder.movements,f.old);
    for (const end of hung) end(new Error('the test is over'));
});

test('unloaded destinations, flying and false arrival cannot report success',async()=>{
    const f=fixture(async()=>{});
    const result=await executeTool(f.agent,'walkToCoordinates',{x:2,y:65,z:3});
    assert.equal(result.status,'failed');assert.equal(result.code,'unreachable');
    f.bot.physics.gravity=0;
    assert.equal((await executeTool(f.agent,'walkToCoordinates',{x:2,y:65,z:3})).code,'flying');
    f.bot.blockAt=()=>null;
    assert.equal((await executeTool(f.agent,'walkToCoordinates',{x:2,y:65,z:3})).code,'unloaded');
});

test('walking progress watchdog ignores jitter and detects a genuine stop',async()=>{
    let now=0;const bot={entity:{position:new Vec3(0,64,0)}};
    const monitor=watchWalkingProgress(bot,{stagnantMs:100,intervalMs:5,now:()=>now});
    try {
        bot.entity.position.x=0.1;now=80;
        await new Promise(resolve=>setTimeout(resolve,15));
        bot.entity.position.x=0.35;now=90;
        await new Promise(resolve=>setTimeout(resolve,15));
        now=189;
        await new Promise(resolve=>setTimeout(resolve,15));
        now=200;
        await assert.rejects(monitor.promise,error=>error.code==='stuck');
    } finally {monitor.stop();}
});

test('under fair play a destination the bot has not seen is walked to, and the clues are only what it knows',async()=>{
    const { WORLD_QUERIES } = await import('../src/agent/library/world_queries.js');
    const { answer } = await import('./helpers/slots.js');
    setSettings({building_tools:true});
    let walked=0;
    const f=fixture(()=>{walked++;return Promise.reject(new Error('No path to the goal!'));});
    // the bot knows nothing round it: every spot is unseen, whatever the server sent
    answer(f.agent, WORLD_QUERIES, { blockAt:()=>null, believedAt:()=>null, whyNoBlock:()=>'unseen' });
    f.bot.blockAt=()=>null;
    const result=await executeTool(f.agent,'walkToCoordinates',{x:2,y:65,z:3});
    assert.equal(walked,1,'not refused as unloaded');
    assert.equal(result.code,'unreachable');
    assert.doesNotMatch(result.text,/oak_stairs/);
    assert.match(result.text,/"seen":false/);
});

test('a walk onto a block lower than full counts the floor above it as reached',async()=>{
    setSettings({building_tools:true,allow_insecure_coding:false});
    // Dirt path and farmland are 15/16 high: the feet end at y 64.9375, under block 65.
    const f=fixture(bot=>{bot.entity.position=new Vec3(2.5,64.9375,3.5);return Promise.resolve();});
    const result=await executeTool(f.agent,'walkToCoordinates',{x:2,y:65,z:3});
    assert.equal(result.status,'ok',result.text);
    assert.deepEqual(feetBlock(new Vec3(2.5,65.5,3.5)),new Vec3(2,65,3)); // bottom slab keeps its cell
    assert.deepEqual(feetBlock(new Vec3(2.5,64,3.5)),new Vec3(2,64,3)); // a full block below is not the floor above
});
