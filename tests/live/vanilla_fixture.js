import {spawn} from 'node:child_process';
import {mkdirSync,writeFileSync,existsSync,rmSync,cpSync} from 'node:fs';
import path from 'node:path';
import {once} from 'node:events';
// Fork hook: reuse what the server jar unpacks on first start (see the helper).
import {jarCacheArgs,serverJar,serverVersionMismatch} from '../helpers/server_jar_cache.js';
import {GAME_VERSION} from '../helpers/game_version.js';
// Fork hook: clear away the worlds of earlier runs (see the helper).
import {pruneTestWorlds} from '../helpers/test_worlds.js';
// Fork hook: the server goes with this script, however it ends (see the helper).
import {assertPortFree,pruneLeftoverServers,releaseOnExit} from '../helpers/test_servers.js';
export const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
export async function waitFor(check,timeout=30000,detail=()=> '') {
    const started=Date.now();
    while(!check()) {
        if(Date.now()-started>timeout) throw new Error(`Timed out: ${detail()}`);
        await delay(50);
    }
}
// Fork hook: `properties` overrides server.properties lines, e.g. normal terrain and a seed for the timing bench.
// Fork hook: `heap` is the most memory the server may take, for a server that makes a lot of land at once.
// Fork hook: `world` is the folder of a saved world to go on from; the server plays on a copy of it.
export async function vanillaFixture(port=55918,{properties={},heap='1G',world=null}={}) {
    await pruneLeftoverServers();pruneTestWorlds();await assertPortFree(port);
    const dir=path.resolve(`server_data/agent-verification-${Date.now()}-${port}`);
    // Fork hook: the jar for the game version the tests play, where the one named is another version's (see the helper).
    const jar=serverJar(GAME_VERSION);
    if(!existsSync(jar)) throw new Error(`Set MC_TEST_SERVER_JAR to a Minecraft Java ${GAME_VERSION} server jar`);
    mkdirSync(dir,{recursive:true});writeFileSync(path.join(dir,'eula.txt'),'eula=true\n');
    if(world) cpSync(world,path.join(dir,'world'),{recursive:true});
    const defaults=`server-ip=127.0.0.1\nserver-port=${port}\nonline-mode=false\nwhite-list=false\nenforce-secure-profile=false\nlevel-type=minecraft:flat\ngamemode=survival\ndifficulty=peaceful\nspawn-protection=0\nview-distance=3\nsimulation-distance=3\nmax-tick-time=120000\npause-when-empty-seconds=0\n`;
    const lines=Object.fromEntries(defaults.trim().split('\n').map(line=>line.split('=')).map(([key,...value])=>[key,value.join('=')]));
    // The flat world is what scenes build on, and a village there would put its buildings and its water into a
    // scene. Land made for its terrain (a seed of normal land) keeps its structures, as the game makes it.
    if((properties['level-type']??lines['level-type'])==='minecraft:flat') lines['generate-structures']='false';
    writeFileSync(path.join(dir,'server.properties'),Object.entries({...lines,...properties}).map(([key,value])=>`${key}=${value}`).join('\n')+'\n');
    const server=spawn(process.env.MC_TEST_JAVA||'/usr/lib/jvm/java-25-openjdk-amd64/bin/java',
        ['-Djava.net.preferIPv4Stack=true',...jarCacheArgs(),'-Xms256M',`-Xmx${heap}`,'-jar',jar,'nogui'],{cwd:dir,stdio:['pipe','pipe','pipe']});
    releaseOnExit(server,dir);
    let log='',failed=null,closed=false;server.stdout.on('data',data=>{log+=data;});server.stderr.on('data',data=>{log+=data;});
    server.once('error',error=>{failed=error;});server.once('close',()=>{closed=true;});
    // A server that doesn't start is stopped and its folder removed, so it holds neither its port nor the disk,
    // and the error says why it didn't start.
    try {
        await waitFor(()=>log.includes('Done (')||failed!==null||closed,90000,()=>log.slice(-1800));
        if(!log.includes('Done (')) throw new Error(`The test server ended before it started (${failed?.message??`exit code ${server.exitCode}`}): ${log.slice(-1800)}`);
        // Fork hook: a server of another game version than the bot will speak is stopped here, with the reason.
        const mismatch=serverVersionMismatch(log,GAME_VERSION);
        if(mismatch) throw new Error(mismatch);
    } catch(error) {
        if(server.pid&&server.exitCode===null&&server.signalCode===null) {server.kill('SIGKILL');await once(server,'exit');}
        rmSync(dir,{recursive:true,force:true,maxRetries:5});
        throw error;
    }
    return {dir,port,get log(){return log;},command:async text=>{server.stdin.write(`${text}\n`);await delay(180);},
        stop:async()=>{
            if(server.exitCode!==null) return;
            server.stdin.write('stop\n');const timer=setTimeout(()=>server.kill('SIGTERM'),15000);
            await once(server,'exit');clearTimeout(timer);
        }};
}
