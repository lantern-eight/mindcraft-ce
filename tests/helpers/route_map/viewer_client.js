// SPDX-License-Identifier: CC0-1.0
// The route page's own script, run in the browser (viewer.js puts it in the page as it is). It draws the map
// from the data in the page, and the 3D view with three.js, which the page carries too.
/* global THREE */
(() => {
    const data = JSON.parse(document.getElementById('data').textContent);
    const { box, land, sets, trips, colours } = data;
    const C = colours;
    const state = {
        view: 'map', time: 0, playing: false, legs: 'both', events: true,
        setsOn: sets.map(() => true), tripsOn: new Map(trips.map(trip => [trip.id, true])),
        picked: null, hovered: null, scale: 1, ox: 0, oy: 0,
    };
    const longest = Math.max(1, ...trips.map(trip => trip.seconds));
    const shown = () => trips.filter(trip => state.setsOn[trip.set] && state.tripsOn.get(trip.id) && (state.legs === 'both' || trip.leg === state.legs));
    const colourOf = trip => sets[trip.set].colour;

    // ---- Where a trip was at a time ----
    function at(trip, t) {
        const p = trip.path;
        if (t <= p[0][0]) return p[0];
        for (let i = 1; i < p.length; i++) {
            if (t <= p[i][0]) {
                const a = p[i - 1], b = p[i], f = b[0] > a[0] ? (t - a[0]) / (b[0] - a[0]) : 1;
                return [t, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f, a[3] + (b[3] - a[3]) * f, a[4]];
            }
        }
        return p[p.length - 1];
    }

    // ---- Controls ----
    const setsBox = document.getElementById('sets');
    sets.forEach((set, i) => {
        const label = document.createElement('label');
        label.innerHTML = `<input type="checkbox" checked> <span class="swatch" style="background:${set.colour}"></span> ${set.key} (${set.count})`;
        label.querySelector('input').addEventListener('change', e => { state.setsOn[i] = e.target.checked; redraw(); });
        setsBox.appendChild(label);
    });
    document.getElementById('legs').addEventListener('change', e => { state.legs = e.target.value; redraw(); });
    document.getElementById('show-events').addEventListener('change', e => { state.events = e.target.checked; redraw(); });
    const slider = document.getElementById('time'), timeLabel = document.getElementById('time-label');
    slider.max = String(Math.ceil(longest));
    const setTime = t => { state.time = t; slider.value = String(Math.round(t)); timeLabel.textContent = `${Math.round(t)} s`; redraw(); };
    slider.addEventListener('input', () => setTime(Number(slider.value)));
    const playButton = document.getElementById('play');
    let lastFrame = null;
    const tick = now => {
        if (!state.playing) return;
        if (lastFrame !== null) {
            const t = state.time + (now - lastFrame) / 1000 * Number(document.getElementById('speed').value);
            if (t >= longest) { setTime(longest); state.playing = false; playButton.textContent = 'Play'; return; }
            setTime(t);
        }
        lastFrame = now;
        requestAnimationFrame(tick);
    };
    playButton.addEventListener('click', () => {
        state.playing = !state.playing;
        playButton.textContent = state.playing ? 'Pause' : 'Play';
        if (state.playing) { if (state.time >= longest) state.time = 0; lastFrame = null; requestAnimationFrame(tick); }
    });

    // ---- The trip list, and the table ----
    const list = document.getElementById('trip-list');
    trips.forEach(trip => {
        const row = document.createElement('label');
        row.className = `trip${trip.arrived ? '' : ' missed'}`;
        row.innerHTML = `<input type="checkbox" checked> <span class="swatch" style="background:${colourOf(trip)}"></span> ${trip.name}`
            + `<span class="result">${trip.arrived ? `${trip.seconds} s` : trip.deaths ? 'died' : `short ${Math.round(trip.left ?? 0)}`}</span>`;
        row.querySelector('input').addEventListener('change', e => { state.tripsOn.set(trip.id, e.target.checked); redraw(); });
        row.addEventListener('mouseenter', () => { state.hovered = trip.id; redraw(); });
        row.addEventListener('mouseleave', () => { state.hovered = null; redraw(); });
        list.appendChild(row);
    });
    const table = document.getElementById('table');
    const count = (trip, kind) => trip.events.filter(e => e.kind === kind).length;
    table.innerHTML = '<tr><th>Trip</th><th>Arrived</th><th>Seconds</th><th>Walked</th><th>Climb</th><th>Dug</th><th>Stalls</th><th>Falls</th><th>Deaths</th></tr>'
        + trips.map(trip => `<tr><td>${trip.name}</td><td>${trip.arrived ? 'yes' : `no, ${Math.round(trip.left ?? 0)} short`}</td><td>${trip.seconds}</td>`
            + `<td>${trip.walked ?? ''}</td><td>${trip.climb ?? ''}</td><td>${trip.dug ?? ''}</td><td>${count(trip, 'stall')}</td><td>${count(trip, 'fall')}</td><td>${trip.deaths}</td></tr>`).join('');

    // ---- Markers: the same shapes as the pictures ----
    const KINDS = {
        stall: ['stall (stood still 30 s+)', C.STATUS.warning], dither: ['dither (moved, got no nearer)', C.STATUS.warning],
        fall: ['long fall (5 blocks+)', C.STATUS.serious], death: ['death', C.STATUS.critical], short: ['ended short', C.TEXT],
        refused: ['block refused', C.STATUS.serious], stretch: ['stretch toward the goal ended', C.TEXT_DIM], snapshot: ['blocks round the bot kept (replay): click for them in 3D', C.TEXT],
    };
    function marker(g, kind, x, y) {
        const colour = KINDS[kind][1];
        g.lineWidth = 2;
        g.beginPath();
        if (kind === 'stall' || kind === 'snapshot') { g.arc(x, y, 5, 0, Math.PI * 2); }
        else if (kind === 'dither') { g.moveTo(x, y - 6); g.lineTo(x + 6, y); g.lineTo(x, y + 6); g.lineTo(x - 6, y); g.closePath(); }
        else if (kind === 'fall') { g.moveTo(x, y + 6); g.lineTo(x - 6, y - 5); g.lineTo(x + 6, y - 5); g.closePath(); }
        else if (kind === 'short') { g.rect(x - 5, y - 5, 10, 10); }
        else if (kind === 'death') { g.moveTo(x - 6, y - 6); g.lineTo(x + 6, y + 6); g.moveTo(x + 6, y - 6); g.lineTo(x - 6, y + 6); }
        else if (kind === 'refused') { g.moveTo(x - 4, y); g.lineTo(x + 4, y); g.moveTo(x, y - 4); g.lineTo(x, y + 4); }
        else { g.moveTo(x, y - 4); g.lineTo(x, y + 4); }
        const filled = ['stall', 'dither', 'fall'].includes(kind);
        g.strokeStyle = 'rgba(0,0,0,0.8)'; g.lineWidth = filled ? 3 : 5; g.stroke();
        if (filled) { g.fillStyle = colour; g.fill(); } else { g.strokeStyle = colour; g.lineWidth = kind === 'death' ? 3 : 2; g.stroke(); }
    }
    const key = document.getElementById('key');
    for (const [kind, [words]] of Object.entries(KINDS)) {
        const c = document.createElement('canvas'); c.width = 16; c.height = 16;
        marker(c.getContext('2d'), kind, 8, 8);
        const row = document.createElement('div'); row.className = 'trip'; row.appendChild(c);
        row.appendChild(document.createTextNode(` ${words}`)); key.appendChild(row);
    }
    key.insertAdjacentHTML('beforeend', '<div class="trip note">Solid lines: the way there. Dashed: the way back. Dots: where each bot is at the slider\'s time.</div>');

    // ---- The map ----
    const canvas = document.getElementById('map'), g = canvas.getContext('2d');
    const terrain = new Image();
    terrain.onload = () => { fit(); redraw(); };
    terrain.src = land.image;
    const toScreen = (x, z) => [state.ox + (x - box.x0 + 0.5) * state.scale, state.oy + (z - box.z0 + 0.5) * state.scale];
    const toWorld = (sx, sy) => [box.x0 + (sx - state.ox) / state.scale - 0.5, box.z0 + (sy - state.oy) / state.scale - 0.5];
    function fit() {
        const r = canvas.getBoundingClientRect();
        state.scale = Math.min(r.width / land.width, r.height / land.height) * 0.95;
        state.ox = (r.width - land.width * state.scale) / 2; state.oy = (r.height - land.height * state.scale) / 2;
    }
    function resize() {
        const r = canvas.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
        canvas.width = Math.round(r.width * dpr); canvas.height = Math.round(r.height * dpr);
        g.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    function drawMap() {
        const r = canvas.getBoundingClientRect();
        g.fillStyle = C.SURFACE; g.fillRect(0, 0, r.width, r.height);
        if (!terrain.complete) return;
        g.imageSmoothingEnabled = state.scale < 1;
        g.drawImage(terrain, state.ox, state.oy, land.width * state.scale, land.height * state.scale);
        const [ax, ay] = toScreen(data.route.from[0], data.route.from[2]), [bx, by] = toScreen(data.route.to[0], data.route.to[2]);
        g.setLineDash([2, 5]); g.strokeStyle = 'rgba(239,239,239,0.55)'; g.lineWidth = 1.2;
        g.beginPath(); g.moveTo(ax, ay); g.lineTo(bx, by); g.stroke(); g.setLineDash([]);
        const visible = shown();
        const focus = state.hovered ?? state.picked?.trip;
        for (const trip of visible) {
            const strong = trip.id === focus;
            g.globalAlpha = focus && !strong ? 0.35 : 0.9;
            g.beginPath();
            trip.path.forEach((p, i) => { const [x, y] = toScreen(p[1], p[3]); if (i) g.lineTo(x, y); else g.moveTo(x, y); });
            g.lineJoin = 'round'; g.setLineDash([]); g.strokeStyle = 'rgba(0,0,0,0.7)'; g.lineWidth = strong ? 5.5 : 3.8; g.stroke();
            g.setLineDash(trip.leg === 'back' ? [7, 4] : []); g.strokeStyle = colourOf(trip); g.lineWidth = strong ? 3.5 : 1.8; g.stroke();
            g.setLineDash([]); g.globalAlpha = 1;
        }
        if (state.events) for (const trip of visible) for (const e of trip.events) {
            if (e.kind === 'dither' && e.box) {
                const [x0, y0] = toScreen(e.box.x[0] - 0.5, e.box.z[0] - 0.5), [x1, y1] = toScreen(e.box.x[1] + 0.5, e.box.z[1] + 0.5);
                g.setLineDash([4, 3]); g.strokeStyle = C.STATUS.warning; g.lineWidth = 1.2; g.strokeRect(x0, y0, x1 - x0, y1 - y0); g.setLineDash([]);
            }
            const [x, y] = toScreen(e.x, e.z);
            marker(g, e.kind, x, y);
        }
        // Each bot where it was at the slider's time; a trip already over shows where it ended.
        for (const trip of visible) {
            const p = at(trip, state.time), [x, y] = toScreen(p[1], p[3]);
            g.beginPath(); g.arc(x, y, 6, 0, Math.PI * 2); g.fillStyle = colourOf(trip); g.fill();
            g.strokeStyle = state.time > trip.seconds ? C.TEXT_DIM : C.TEXT; g.lineWidth = 2; g.stroke();
        }
        for (const [x, y, letter] of [[ax, ay, 'S'], [bx, by, 'T']]) {
            g.beginPath(); g.arc(x, y, 9, 0, Math.PI * 2); g.fillStyle = C.TEXT; g.fill();
            g.fillStyle = C.SURFACE; g.font = 'bold 11px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(letter, x, y + 0.5);
        }
    }

    // Pan by dragging, zoom with the wheel round the pointer.
    let drag = null;
    canvas.addEventListener('mousedown', e => { drag = { x: e.clientX, y: e.clientY, ox: state.ox, oy: state.oy, moved: false }; });
    window.addEventListener('mouseup', e => {
        if (drag && !drag.moved && state.view === 'map') pick(e);
        drag = null;
    });
    window.addEventListener('mousemove', e => {
        if (drag) {
            if (Math.abs(e.clientX - drag.x) + Math.abs(e.clientY - drag.y) > 3) drag.moved = true;
            state.ox = drag.ox + e.clientX - drag.x; state.oy = drag.oy + e.clientY - drag.y; redraw(); return;
        }
        if (e.target === canvas) hover(e);
    });
    canvas.addEventListener('wheel', e => {
        e.preventDefault();
        const r = canvas.getBoundingClientRect(), sx = e.clientX - r.left, sy = e.clientY - r.top;
        const [wx, wz] = toWorld(sx, sy);
        state.scale = Math.max(0.2, Math.min(40, state.scale * Math.exp(-e.deltaY * 0.0015)));
        state.ox = sx - (wx - box.x0 + 0.5) * state.scale; state.oy = sy - (wz - box.z0 + 0.5) * state.scale;
        redraw();
    }, { passive: false });
    canvas.addEventListener('dblclick', () => { fit(); redraw(); });

    // What is under the pointer: a marker first, then the nearest point of a trip's line.
    function under(e) {
        const r = canvas.getBoundingClientRect(), sx = e.clientX - r.left, sy = e.clientY - r.top;
        let best = null;
        const near = (x, y, limit) => { const d = Math.hypot(x - sx, y - sy); return d <= limit ? d : null; };
        for (const trip of shown()) {
            if (state.events) for (const event of trip.events) {
                const [x, y] = toScreen(event.x, event.z), d = near(x, y, 9);
                if (d !== null && (!best || best.event === undefined || d < best.d)) best = { d, trip, event };
            }
        }
        if (best) return best;
        for (const trip of shown()) for (const p of trip.path) {
            const [x, y] = toScreen(p[1], p[3]), d = near(x, y, 7);
            if (d !== null && (!best || d < best.d)) best = { d, trip, point: p };
        }
        return { ...best, sx, sy };
    }
    const tip = document.getElementById('tip'), where = document.getElementById('where');
    function groundAt(wx, wz) {
        const h = land.heights, x = Math.round((wx - box.x0) / h.step), z = Math.round((wz - box.z0) / h.step);
        if (x < 0 || z < 0 || x >= h.width || z >= h.height) return null;
        return heights[z * h.width + x];
    }
    function hover(e) {
        const r = canvas.getBoundingClientRect(), [wx, wz] = toWorld(e.clientX - r.left, e.clientY - r.top);
        const ground = groundAt(wx, wz);
        where.textContent = `x ${Math.round(wx)}, z ${Math.round(wz)}${ground !== null ? `, ground y ${ground}` : ''}`;
        const found = under(e);
        if (!found?.trip) { tip.style.display = 'none'; return; }
        let words;
        if (found.event) {
            const ev = found.event;
            words = `${KINDS[ev.kind][0]} at ${ev.t ?? '?'} s\n${found.trip.name}\n${[ev.x, ev.y, ev.z].map(v => (v === null ? '?' : Math.round(v))).join(', ')}`
                + (ev.detail?.seconds !== undefined && ev.detail.seconds !== null ? `\nfor ${ev.detail.seconds} s` : '') + '\nclick for its record';
        } else {
            const p = found.point;
            words = `${found.trip.name}\nat ${p[0]} s: ${Math.round(p[1])}, ${Math.round(p[2])}, ${Math.round(p[3])}${p[4] ? `\n${p[4]}` : ''}`;
        }
        tip.textContent = words; tip.style.display = 'block';
        tip.style.left = `${Math.min(found.sx + 14, r.width - 370)}px`; tip.style.top = `${found.sy + 14}px`;
    }
    function pick(e) {
        const found = under(e);
        const details = document.getElementById('details');
        if (!found?.trip) { state.picked = null; redraw(); return; }
        state.picked = { trip: found.trip.id };
        const trip = found.trip;
        let html = `<p><b>${trip.name}</b><br>${trip.arrived ? `arrived in ${trip.seconds} s` : trip.deaths ? 'died' : `ended ${Math.round(trip.left ?? 0)} blocks short after ${trip.seconds} s`}`
            + `${trip.walked !== null ? `, walked ${trip.walked}` : ''}${trip.climb !== null ? `, climbed ${trip.climb}` : ''}</p>`;
        if (found.event) {
            const ev = found.event;
            html += `<p><b>${KINDS[ev.kind][0]}</b> at ${ev.t ?? '?'} s</p>`;
            // The blocks round the bot then, if a replay kept them at this moment or within ten seconds of it.
            const shot = ev.snapshot ? ev : trip.events.filter(e => e.snapshot && Math.abs((e.t ?? 0) - (ev.t ?? 0)) <= 10)
                .sort((a, b) => Math.abs(a.t - ev.t) - Math.abs(b.t - ev.t))[0];
            if (shot) html += `<div id="snapshot" style="height:280px;border-radius:4px;overflow:hidden"></div><p class="note">The blocks round the bot at ${shot.t} s (drag to turn): the bot in its colour, white the route planned then.</p>`;
            html += `<pre></pre>`;
            details.innerHTML = html;
            details.querySelector('pre').textContent = JSON.stringify(ev.detail, null, 1);
            if (shot) showSnapshot(document.getElementById('snapshot'), shot.snapshot, colourOf(trip));
            setTime(ev.t ?? state.time);
        } else {
            details.innerHTML = html;
            setTime(found.point[0]);
        }
    }

    // ---- A replay's snapshot of the blocks round the bot, in 3D, in the details box ----
    let snapshotView = null;
    function showSnapshot(holder, shot, colour) {
        if (snapshotView) { snapshotView.stop = true; snapshotView.renderer.dispose(); }
        const renderer = new THREE.WebGLRenderer({ antialias: true });
        renderer.setPixelRatio(window.devicePixelRatio || 1);
        const r = holder.getBoundingClientRect();
        renderer.setSize(r.width, r.height);
        holder.appendChild(renderer.domElement);
        const scene = new THREE.Scene(); scene.background = new THREE.Color(C.PANEL);
        const camera = new THREE.PerspectiveCamera(45, r.width / r.height, 0.1, 500);
        camera.position.set(14, 14, 14);
        scene.add(new THREE.AmbientLight(0xffffff, 0.7));
        const sun = new THREE.DirectionalLight(0xffffff, 0.5); sun.position.set(-1, 3, 2); scene.add(sun);
        // Each kind of block as one set of cubes; water and lava see-through; plants left out (no colour).
        const byKind = new Map();
        for (const [x, y, z, i] of shot.cells) {
            if (!shot.colours[i]) continue;
            if (!byKind.has(i)) byKind.set(i, []);
            byKind.get(i).push([x, y, z]);
        }
        const cube = new THREE.BoxGeometry(1, 1, 1), place = new THREE.Object3D();
        for (const [i, cells] of byKind) {
            const wet = /water|lava/.test(shot.names[i]);
            const material = new THREE.MeshLambertMaterial({ color: shot.colours[i], transparent: wet, opacity: wet ? 0.4 : 1, depthWrite: !wet });
            const mesh = new THREE.InstancedMesh(cube, material, cells.length);
            cells.forEach(([x, y, z], k) => { place.position.set(x + 0.5, y + 0.5, z + 0.5); place.updateMatrix(); mesh.setMatrixAt(k, place.matrix); });
            scene.add(mesh);
        }
        const bot = new THREE.Mesh(new THREE.BoxGeometry(0.6, 1.8, 0.6), new THREE.MeshBasicMaterial({ color: colour }));
        bot.position.set(0.5, 0.9, 0.5); scene.add(bot);
        const yaw = shot.yaw ?? 0;
        scene.add(new THREE.ArrowHelper(new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw)), new THREE.Vector3(0.5, 1.9, 0.5), 2, 0xffffff));
        const [fx, fy, fz] = shot.feet;
        const steps = (shot.plan ?? []).map(([x, y, z]) => new THREE.Vector3(x - fx + 0.5, y - fy + 0.1, z - fz + 0.5))
            .filter(v => Math.abs(v.x) < 9 && Math.abs(v.z) < 9 && v.y > -5 && v.y < 6);
        if (steps.length > 1) scene.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(steps), new THREE.LineBasicMaterial({ color: 0xffffff })));
        for (const v of steps) { const dot = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffffff })); dot.position.copy(v); scene.add(dot); }
        const controls = new THREE.OrbitControls(camera, renderer.domElement);
        controls.target.set(0.5, 1, 0.5); controls.update();
        snapshotView = { renderer, stop: false };
        const view = snapshotView;
        const loop = () => { if (view.stop) return; renderer.render(scene, camera); requestAnimationFrame(loop); };
        loop();
    }

    // ---- The 3D view ----
    const heights = (() => {
        const bytes = atob(land.heights.data), buffer = new ArrayBuffer(bytes.length), view = new Uint8Array(buffer);
        for (let i = 0; i < bytes.length; i++) view[i] = bytes.charCodeAt(i);
        return new Int16Array(buffer);
    })();
    let three = null;
    function setUp3d() {
        const holder = document.getElementById('three');
        const renderer = new THREE.WebGLRenderer({ antialias: true });
        renderer.setPixelRatio(window.devicePixelRatio || 1);
        holder.appendChild(renderer.domElement);
        const scene = new THREE.Scene();
        scene.background = new THREE.Color(C.SURFACE);
        const camera = new THREE.PerspectiveCamera(50, 1, 1, 20000);
        const h = land.heights, cx = (box.x0 + box.x1) / 2, cz = (box.z0 + box.z1) / 2;
        let lowest = Infinity;
        for (const v of heights) lowest = Math.min(lowest, v);
        const world = new THREE.Group();
        scene.add(world);
        // The land: a sheet of points every `step` blocks, coloured from the map's own picture.
        const sample = document.createElement('canvas'); sample.width = land.width; sample.height = land.height;
        const sg = sample.getContext('2d'); sg.drawImage(terrain, 0, 0);
        const pixels = sg.getImageData(0, 0, land.width, land.height).data;
        const positions = new Float32Array(h.width * h.height * 3), colours3 = new Float32Array(h.width * h.height * 3);
        for (let z = 0; z < h.height; z++) for (let x = 0; x < h.width; x++) {
            const i = z * h.width + x, bx = Math.min(land.width - 1, x * h.step), bz = Math.min(land.height - 1, z * h.step);
            positions.set([box.x0 + bx - cx, heights[i] - lowest, box.z0 + bz - cz], i * 3);
            const p = (bz * land.width + bx) * 4;
            colours3.set([pixels[p] / 255, pixels[p + 1] / 255, pixels[p + 2] / 255], i * 3);
        }
        const index = [];
        for (let z = 0; z < h.height - 1; z++) for (let x = 0; x < h.width - 1; x++) {
            const a = z * h.width + x, b = a + 1, c = a + h.width, d = c + 1;
            index.push(a, c, b, b, c, d);
        }
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
        geometry.setAttribute('color', new THREE.BufferAttribute(colours3, 3));
        geometry.setIndex(index);
        geometry.computeVertexNormals();
        const material = new THREE.MeshLambertMaterial({ vertexColors: true, transparent: true, opacity: 1, side: THREE.DoubleSide });
        world.add(new THREE.Mesh(geometry, material));
        scene.add(new THREE.AmbientLight(0xffffff, 0.75));
        const sun = new THREE.DirectionalLight(0xffffff, 0.55); sun.position.set(-1, 2, -1); scene.add(sun);
        // The trips, a line each, at the height the bot's feet were, and a dot for each bot.
        const lines = new Map(), dots = new Map();
        for (const trip of trips) {
            const points = trip.path.map(p => new THREE.Vector3(p[1] - cx, p[2] - lowest + 0.3, p[3] - cz));
            const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(points),
                trip.leg === 'back' ? new THREE.LineDashedMaterial({ color: colourOf(trip), dashSize: 4, gapSize: 2 }) : new THREE.LineBasicMaterial({ color: colourOf(trip) }));
            if (trip.leg === 'back') line.computeLineDistances();
            world.add(line); lines.set(trip.id, line);
            const dot = new THREE.Mesh(new THREE.SphereGeometry(2.2, 12, 8), new THREE.MeshBasicMaterial({ color: colourOf(trip) }));
            world.add(dot); dots.set(trip.id, dot);
        }
        // Events as small markers in their colours, stood on a thin post so they show over the land.
        const events = new THREE.Group(); world.add(events);
        for (const trip of trips) for (const e of trip.events) {
            if (['stretch', 'refused'].includes(e.kind)) continue;
            const y = (e.y ?? (groundAt(e.x, e.z) ?? lowest)) - lowest;
            const m = new THREE.Mesh(new THREE.OctahedronGeometry(2.4), new THREE.MeshBasicMaterial({ color: KINDS[e.kind][1] }));
            m.position.set(e.x - cx, y + 6, e.z - cz); m.userData.trip = trip.id; events.add(m);
            const post = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(e.x - cx, y, e.z - cz), new THREE.Vector3(e.x - cx, y + 6, e.z - cz)]),
                new THREE.LineBasicMaterial({ color: KINDS[e.kind][1] }));
            post.userData.trip = trip.id; events.add(post);
        }
        for (const [letter, end] of [['S', data.route.from], ['T', data.route.to]]) {
            const m = new THREE.Mesh(new THREE.CylinderGeometry(3, 3, 30, 16), new THREE.MeshBasicMaterial({ color: C.TEXT }));
            m.position.set(end[0] - cx, end[1] - lowest + 15, end[2] - cz); m.name = letter; world.add(m);
        }
        const span = Math.max(land.width, land.height);
        camera.position.set(-span * 0.35, span * 0.45, span * 0.75);
        const controls = new THREE.OrbitControls(camera, renderer.domElement);
        controls.target.set(0, 20, 0); controls.update();
        three = { renderer, scene, camera, controls, world, material, lines, dots, events, lowest, cx, cz };
        const size = () => {
            const r = holder.getBoundingClientRect();
            renderer.setSize(r.width, r.height); camera.aspect = r.width / Math.max(1, r.height); camera.updateProjectionMatrix();
        };
        window.addEventListener('resize', size); size();
        document.getElementById('exaggerate').addEventListener('input', e => { world.scale.y = Number(e.target.value); });
        document.getElementById('opacity').addEventListener('input', e => { material.opacity = Number(e.target.value); material.depthWrite = material.opacity > 0.95; });
        world.scale.y = Number(document.getElementById('exaggerate').value);
        const loop = () => { if (state.view === '3d') { update3d(); renderer.render(scene, camera); } requestAnimationFrame(loop); };
        loop();
    }
    function update3d() {
        if (!three) return;
        const on = new Set(shown().map(trip => trip.id));
        for (const trip of trips) {
            three.lines.get(trip.id).visible = on.has(trip.id);
            const dot = three.dots.get(trip.id), p = at(trip, state.time);
            dot.visible = on.has(trip.id);
            dot.position.set(p[1] - three.cx, p[2] - three.lowest + 1.5, p[3] - three.cz);
        }
        for (const m of three.events.children) m.visible = state.events && on.has(m.userData.trip);
    }
    function switchTo(view) {
        state.view = view;
        document.body.classList.toggle('three', view === '3d');
        document.getElementById('view-map').setAttribute('aria-pressed', String(view === 'map'));
        document.getElementById('view-3d').setAttribute('aria-pressed', String(view === '3d'));
        canvas.style.display = view === 'map' ? 'block' : 'none';
        document.getElementById('three').style.display = view === '3d' ? 'block' : 'none';
        tip.style.display = 'none';
        if (view === '3d' && !three) setUp3d();
        redraw();
    }
    document.getElementById('view-map').addEventListener('click', () => switchTo('map'));
    document.getElementById('view-3d').addEventListener('click', () => switchTo('3d'));

    function redraw() { if (state.view === 'map') drawMap(); }
    window.addEventListener('resize', () => { resize(); redraw(); });
    resize();
})();
