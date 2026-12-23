// What a bot did in a scene, kept short, for a failure's message: where it was twice a second, its walks, digs, clicks
// on blocks, health and the server's corrections, each with its time from the scene's start. A scene that fails once in
// twenty runs is told by its log alone.
//
//   const trace = traceOf(bot);
//   trace.start();              a scene begins: what came before is dropped
//   trace.note('the shield went up');
//   trace.text()                the account so far
const MOST = 400;

export function traceOf(bot) {
    let lines = [], began = Date.now(), lastAt = '';
    const spot = p => (p ? `${p.x.toFixed(1)},${p.y.toFixed(1)},${p.z.toFixed(1)}` : 'nowhere');
    const note = text => {
        lines.push(`${((Date.now() - began) / 1000).toFixed(2)} ${text}`);
        if (lines.length > MOST) lines.shift();
    };
    const timer = setInterval(() => {
        const at = spot(bot.entity?.position);
        if (at === lastAt) return;
        lastAt = at;
        note(`at ${at}${bot.entity?.onGround === false ? ' in the air' : ''}`);
    }, 500);
    timer.unref();
    bot.once('end', () => clearInterval(timer));
    bot.on('path_update', ({ status, path }) => { if (status !== 'partial') note(`path ${status}, ${path.length} steps`); });
    bot.on('path_reset', reason => note(`path reset: ${reason}`));
    bot.on('goal_updated', goal => note(goal ? `goal ${goal.constructor.name}` : 'goal cleared'));
    bot.on('diggingCompleted', block => note(`dug ${block?.name} at ${spot(block?.position)}`));
    bot.on('diggingAborted', block => note(`dig of ${block?.name} at ${spot(block?.position)} cut short`));
    bot.on('startedAttacking', () => note('attack begins'));
    bot.on('stoppedAttacking', () => note('attack ends'));
    bot.on('attackedTarget', () => note('hit'));
    bot.on('forcedMove', () => note(`put at ${spot(bot.entity?.position)} by the server`));
    // Set up before the agent's modules are, this is under them: the clicks it hears are the ones that go out.
    const click = bot.activateBlock;
    if (typeof click === 'function') bot.activateBlock = function (block, ...rest) {
        note(`click on ${block?.name} at ${spot(block?.position)}`);
        return click.call(this, block, ...rest);
    };
    let health = bot.health;
    bot.on('health', () => {
        if (health !== undefined && bot.health < health) note(`hurt, ${health.toFixed(1)} to ${bot.health.toFixed(1)}`);
        health = bot.health;
    });
    return {
        note,
        start() { lines = []; began = Date.now(); lastAt = ''; },
        text: () => ` what happened: ${lines.join('; ')}`,
    };
}
