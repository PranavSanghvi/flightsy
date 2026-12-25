// Fly it yourself: puts the rules (pilot.js) and the pictures (sky.js) together with controls, sound and instruments.
// app.js loads this only when someone takes off. makeFly({ a, b, mi, when, tint, seed, level, ... }) opens the cockpit and calls `landed` with the score.
const makeFly = async ({ a, b, mi, when, tint, seed, level, calm, metric, prefs, names, landed, closed, next }) => {
  const $ = id => document.getElementById(id), box = $('fly'), cv = $('flycv'), RAD = Math.PI / 180;
  const clamp = (n, a = 0, b = 1) => Math.max(a, Math.min(b, n)), smooth = (a, b, t) => { const x = clamp((t - a) / (b - a)); return x * x * (3 - 2 * x); }, mix = (a, b, t) => a + (b - a) * t, ease = (from, to, rate, dt) => from + (to - from) * (1 - Math.exp(-rate * dt));
  const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k], mul = (a, k) => a.map(n => n * k), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], unit = a => mul(a, 1 / (Math.hypot(...a) || 1));
  const chance = n => { const x = Math.sin(n * 127.1 + seed % 997) * 43758.5453; return x - Math.floor(x); };

  // ---------- getting ready ----------
  const say = (text, small = '') => { const k = text + '|' + small; if (say.last === k) return; say.last = k; $('flysay').hidden = !text; $('flysay').textContent = text; if (small) { const s = document.createElement('small'); s.textContent = small; $('flysay').append(s); } };
  let over = false, S = null, raf = 0, cleanup = [];
  const on = (el, type, fn, o) => { el.addEventListener(type, fn, o); cleanup.push(() => el.removeEventListener(type, fn, o)); };
  const close = () => { if (over) return; over = true; cancelAnimationFrame(raf); sound.stop(); S?.end(); for (const f of cleanup) f(); if (box.open) box.close(); const fresh = cv.cloneNode(); cv.replaceWith(fresh); closed(); }; // a new canvas each time, because its graphics memory was given back
  for (const id of ['flypause', 'flydone', 'flyfail', 'flysay']) $(id).hidden = true; $('flyfog').style.cssText = 'opacity:1;background:#08090b'; box.className = 'busy'; $('flyfrom').textContent = a.code; $('flyto').textContent = b.code; $('flyticks').replaceChildren(); $('flyat').style.left = 0;
  box.showModal(); say('Getting the plane ready');
  on(box, 'close', () => { if (!box.open) close(); }); /* the last flight's close arrives late, after the next one has opened */ on($('flyquit'), 'click', close);

  // ---------- sound, made on the spot ----------
  const sound = (() => {
    let ac, master, engine, wind, low; const noise = () => { const n = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate), d = n.getChannelData(0); let last = 0; for (let i = 0; i < d.length; i++) { last = (last + .04 * (Math.random() * 2 - 1)) / 1.02; d[i] = last * 6; } const s = ac.createBufferSource(); s.buffer = n; s.loop = true; return s; };
    const chain = (src, type, f, q = .7) => { const b = ac.createBiquadFilter(), g = ac.createGain(); b.type = type; b.frequency.value = f; b.Q.value = q; g.gain.value = 0; src.connect(b).connect(g).connect(master); src.start(); return { b, g }; };
    const go = () => { if (ac) return ac.resume().catch(() => {}); const C = window.AudioContext || window.webkitAudioContext; if (!C) return; ac = new C(); master = ac.createGain(); master.gain.value = prefs.mute ? 0 : .5; master.connect(ac.destination); engine = chain(noise(), 'lowpass', 180); wind = chain(noise(), 'bandpass', 900, .5); const o = ac.createOscillator(); o.type = 'triangle'; o.frequency.value = 62; low = chain(o, 'lowpass', 240); low.o = o; };
    const note = (f, at, long, loud) => { if (!ac) return; const o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime + at; o.type = 'sine'; o.frequency.value = f; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(loud, t + .012); g.gain.exponentialRampToValueAtTime(.0001, t + long); o.connect(g).connect(master); o.start(t); o.stop(t + long); };
    return { go, note, mute: m => { if (ac) master.gain.setTargetAtTime(m ? 0 : .5, ac.currentTime, .05); }, hush: h => { if (ac) (h ? ac.suspend() : ac.resume()).catch(() => {}); }, stop: () => { ac?.close().catch(() => {}); ac = null; },
      set: (power, speed, rough) => { if (!ac) return; const t = ac.currentTime; engine.g.gain.setTargetAtTime(.10 + power * .30, t, .25); engine.b.frequency.setTargetAtTime(130 + power * 240, t, .3); low.g.gain.setTargetAtTime(.02 + power * .05, t, .3); low.o.frequency.setTargetAtTime(48 + power * 46, t, .4); wind.g.gain.setTargetAtTime(speed * .16 + rough * .35, t, .2); wind.b.frequency.setTargetAtTime(500 + speed * 700, t, .3); },
      thump: loud => { if (!ac) return; const s = noise(), g = ac.createGain(), f = ac.createBiquadFilter(), t = ac.currentTime; f.type = 'lowpass'; f.frequency.value = 500; g.gain.setValueAtTime(loud, t); g.gain.exponentialRampToValueAtTime(.001, t + .5); s.connect(f).connect(g).connect(master); s.start(); s.stop(t + .5); } };
  })();
  sound.go();

  // ---------- the world along this route ----------
  const image = async url => { const i = new Image(); i.src = url; await i.decode(); return i; };
  let pictures; try { pictures = await Promise.all([image('day.jpg'), image('night.jpg')]); await new Promise(r => setTimeout(r, 30)); if (over) return; S = makeSky(cv, pictures); } catch (e) { console.error(e); }
  if (over) return; if (!S) { say('Flying needs WebGL 2, which this browser does not have.', 'Try an up-to-date Chrome, Safari or Firefox.'); box.classList.add('busy'); return; }
  const vec = ([lon, lat]) => [Math.cos(lat * RAD) * Math.sin(lon * RAD), Math.sin(lat * RAD), Math.cos(lat * RAD) * Math.cos(lon * RAD)], A = vec(a.ll), B = vec(b.ll), turn = unit(cross(A, B)), side = mul(turn, -1), ahead = cross(turn, A), far = Math.acos(clamp(dot(A, B), -1, 1));
  const frameAt = t => [side, add(mul(A, Math.cos(t)), ahead, Math.sin(t)), add(mul(A, -Math.sin(t)), ahead, Math.cos(t))]; // right, up and forward at an angle along the route
  const sunAt = ms => { const d = new Date(ms), n = (d - Date.UTC(d.getUTCFullYear(), 0, 0)) / 864e5, q = 2 * Math.PI * (n - 81) / 365, eot = 9.87 * Math.sin(2 * q) - 7.53 * Math.cos(q) - 1.5 * Math.sin(q); return vec([-15 * (d.getUTCHours() + d.getUTCMinutes() / 60 - 12 + eot / 60), 23.44 * Math.sin(q)]); };
  const hours = mi / 500 + .6, glance = document.createElement('canvas').getContext('2d', { willReadFrequently: true }); glance.canvas.width = glance.canvas.height = 3;
  const look = (img, [lon, lat]) => { glance.drawImage(img, (lon + 180) / 360 * img.width - 1.5, (90 - lat) / 180 * img.height - 1.5, 3, 3, 0, 0, 3, 3); const d = glance.getImageData(0, 0, 3, 3).data, s = [0, 0, 0]; for (let i = 0; i < 36; i += 4) for (let j = 0; j < 3; j++) s[j] += d[i + j] / 2295; return s; };
  const P = makePilot({ far, mi, seed, level });

  // An airport: buildings, runway lights, and how busy the area is, read from the night picture.
  const airport = (at, n) => {
    const town = smooth(.08, .5, look(pictures[1], at.ll)[0]), c = look(pictures[0], at.ll), wet = c[2] - Math.max(c[0], c[1] * .92) > .09, lights = [], R = i => chance(n * 1000 + i);
    const built = S.shape(({ block }) => {
      const wall = v => [v, v * .985, v * .96, 1]; block(440, 1400, 26, 330, 0, 19, wall(.66)); for (let i = 0; i < 7; i++) block(400, 1110 + i * 97, 34, 9, 0, 11, wall(.6)); block(560, 880, 9, 9, 0, 58, wall(.72)); block(560, 880, 15, 15, 58, 68, [.16, .22, .28, 1]);
      for (let i = 0; i < 3; i++) block(420, 520 - i * 130, 46, 48, 0, 24, wall(.5 + i * .05)); for (let i = 0; i < 6; i++) block(-330 - R(i) * 90, 500 + i * 330, 30 + R(i + 9) * 25, 40, 0, 10 + R(i + 20) * 9, wall(.45 + R(i + 40) * .2));
      if (!wet) for (let i = 0; i < 160 + 620 * town; i++) { const s = R(i + 60) < .5 ? -1 : 1, x = s * (760 + R(i + 1e3) ** 1.6 * 5200), z = -5200 + R(i + 2e3) * 13500, tall = 7 + R(i + 3e3) * 12 + (R(i + 4e3) < town * .22 ? 30 + R(i + 5e3) * 120 * town : 0), w = 10 + R(i + 6e3) * 16; block(x, z, w, 10 + R(i + 7e3) * 18, 0, tall, wall(.42 + R(i + 8e3) * .34)); }
    });
    const lamp = (x, z, r, g, b, y = 1.2, o = 1) => lights.push([x, y, z, 2.6, r, g, b, o, 0, 0]);
    for (let z = 0; z <= P.RUNWAY; z += 60) for (const m of [-1, 1]) lamp(m * (P.HALF + 2), z, 1, z > P.RUNWAY - 600 ? .78 : .95, z > P.RUNWAY - 600 ? .30 : .82);
    for (let x = -24; x <= 24; x += 4) { lamp(x, -4, .25, 1, .45); lamp(x, P.RUNWAY + 4, 1, .16, .12); } for (let z = 60; z < P.RUNWAY; z += 90) lamp(167, z, .22, .42, 1, 1, .7);
    for (let z = -60; z >= -840; z -= 60) { for (const x of [-3, 0, 3]) lamp(x, z, 1, .95, .85, 2); if (z === -300) for (let x = -22; x <= 22; x += 4) lamp(x, z, 1, .95, .85, 2); }
    return { town, built, lights };
  };
  const fields = [airport(a, 1), airport(b, 2)]; cleanup.push(() => fields.forEach(f => S.drop(f.built)));

  // ---------- controls: arrow keys or WASD, or hold and drag anywhere ----------
  const keys = new Set(), stick = { x: 0, y: 0 }, hand = { id: null, x: 0, y: 0, dx: 0, dy: 0 }; let paused = false, touchy = matchMedia('(pointer:coarse)').matches;
  const KEYS = { ArrowLeft: 'l', KeyA: 'l', ArrowRight: 'r', KeyD: 'r', ArrowUp: 'u', KeyW: 'u', ArrowDown: 'd', KeyS: 'd', Space: 'p' };
  const pause = p => { if (over || !$('flydone').hidden || !$('flyfail').hidden) return; paused = p; $('flypause').hidden = !p; keys.clear(); drop(); sound.hush(p); if (p) $('flyresume').focus(); else cv.focus(); };
  on(document, 'keydown', e => { if (e.code === 'Escape') { e.preventDefault(); if (!$('flydone').hidden || !$('flyfail').hidden) return close(); return pause(!paused); } if (e.target.closest?.('button') && (e.code === 'Space' || e.code === 'Enter') && (paused || !$('flydone').hidden || !$('flyfail').hidden)) return; const k = KEYS[e.code]; if (!k || paused || e.metaKey || e.ctrlKey) return; e.preventDefault(); touchy = false; keys.add(k); });
  on(document, 'keyup', e => { const k = KEYS[e.code]; if (k) { keys.delete(k); if (!paused && $('flydone').hidden && $('flyfail').hidden) e.preventDefault(); } }); on(box, 'cancel', e => e.preventDefault()); on(window, 'blur', () => { keys.clear(); if (P.phase !== 'done') pause(true); }); on(document, 'visibilitychange', () => { if (document.hidden) pause(true); });
  const drop = () => { hand.id = null; hand.dx = hand.dy = 0; $('flystick').hidden = true; };
  on(cv, 'pointerdown', e => { if (hand.id !== null || paused) return; touchy = e.pointerType !== 'mouse' || touchy; sound.go(); cv.setPointerCapture(e.pointerId); Object.assign(hand, { id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, dy: 0 }); const s = $('flystick'); s.hidden = false; s.style.left = e.clientX + 'px'; s.style.top = e.clientY + 'px'; s.firstElementChild.style.transform = ''; });
  on(cv, 'pointermove', e => { if (e.pointerId !== hand.id) return; const dx = e.clientX - hand.x, dy = e.clientY - hand.y, l = Math.max(1, Math.hypot(dx, dy) / 64); hand.dx = dx / 64 / l; hand.dy = dy / 64 / l; $('flystick').firstElementChild.style.transform = `translate(${dx / l * .6}px,${dy / l * .6}px)`; });
  for (const t of ['pointerup', 'pointercancel']) on(cv, t, e => { if (e.pointerId === hand.id) drop(); });
  const drawPrefs = () => { $('flyinvert').setAttribute('aria-pressed', !!prefs.invert); $('flymute').setAttribute('aria-pressed', !!prefs.mute); $('flymute').lastElementChild.textContent = prefs.mute ? 'Sound off' : 'Sound on'; }; drawPrefs();
  on($('flymenu'), 'click', () => pause(true)); on($('flyresume'), 'click', () => pause(false)); on($('flyinvert'), 'click', () => { prefs.set({ invert: !prefs.invert }); drawPrefs(); }); on($('flymute'), 'click', () => { prefs.set({ mute: !prefs.mute }); sound.mute(prefs.mute); drawPrefs(); });
  on($('flyleave'), 'click', close); on($('flyleave2'), 'click', close); on($('flyclose'), 'click', close); on($('flyretry'), 'click', () => { $('flyfail').hidden = true; keys.clear(); P.retry(); cv.focus(); });
  on($('flyagain'), 'click', () => { close(); next.again(); }); on($('flynext'), 'click', () => { close(); next.go(); }); $('flynext').hidden = !next.go;
  const read = dt => {
    const curve = v => Math.sign(v) * Math.abs(v) ** 1.4, x = clamp((keys.has('r') - keys.has('l')) + curve(hand.dx), -1, 1), y = clamp((keys.has('u') - keys.has('d')) - curve(hand.dy), -1, 1) * (prefs.invert ? -1 : 1);
    stick.x = ease(stick.x, x, x ? 5 : 9, dt); stick.y = ease(stick.y, y, y ? 5 : 9, dt); if (Math.abs(stick.x) < .01) stick.x = 0; return { x: stick.x, y: stick.y, power: keys.has('p') || hand.id !== null };
  };

  // ---------- words and instruments ----------
  const num = n => Math.round(n).toLocaleString('en-US'), up = () => touchy ? 'Drag up' : `Hold the ${prefs.invert ? 'down' : 'up'} arrow`;
  for (const g of P.gates) { const i = document.createElement('i'); i.style.left = g.s / P.span * 100 + '%'; $('flyticks').append(i); g.tick = i; }
  let told = 0, guide = '', guideAt = 0; const coach = () => {
    const p = P.phase, since = P.time - P.since; if (told > P.time) return;
    if (p === 'roll') return P.speed < 2 ? say(touchy ? 'Press and hold for full power' : 'Hold Space for full power', `${names[0]} to ${names[1]}`) : P.speed < P.ROTATE ? say('Keep it straight', touchy ? 'Drag left or right to steer' : 'Steer with the left and right arrows') : say('Pull up', up());
    if (p === 'climb') return since < 5 ? say('Climb into the cloud', up() + ' to climb faster') : say('');
    if (p === 'cruise') return since < 6 ? say('Fly through the rings', P.storms.length ? 'Go around the dark clouds' : touchy ? 'Drag to steer' : 'Steer with the arrow keys') : P.stormy ? say('Rough air', 'Steer out of the cloud') : P.span - P.s < P.pace * 4 ? say(`Starting down into ${names[1]}`) : say('');
    if (p === 'approach') {
      if (since < 3.5) return say('Runway ahead', 'Line up with it and follow the frames down'); if (P.y < 13 && P.z > -250) return say('Ease the nose up', touchy ? 'Drag up and hold until you touch down' : `${up()} until you touch down`);
      if (P.time > guideAt) { const off = P.y - Math.tan(P.SLOPE) * (P.AIM - P.z), drift = P.x + Math.sin(P.yaw) * 300; guide = off > 22 ? 'Too high' : off < -16 ? 'Too low' : Math.abs(P.x) > 13 && Math.abs(drift) > 10 ? drift > 0 ? 'Go left' : 'Go right' : 'Looking good'; guideAt = P.time + .5; }
      return say(guide, guide === 'Looking good' ? 'Hold this line' : guide === 'Too high' ? 'Let the nose down a little' : guide === 'Too low' ? 'Bring the nose up a little' : 'Turn gently, then level out');
    }
    if (p === 'rollout') return say(P.landing.fpm < 180 ? 'Smooth landing' : P.landing.fpm < 420 ? 'Good landing' : 'Firm landing', `${num(P.landing.fpm)} ft/min`); say('');
  };
  const gauges = () => {
    const high = P.phase === 'cruise' ? 33000 + (P.y - 1) * 9000 : P.phase === 'climb' || P.phase === 'approach' ? P.y * 3.281 : 0, set = (id, v) => { const e = $(id); if (e.textContent !== v) e.textContent = v; };
    set('flyspeed', num(P.speed * 1.944)); set('flyalt', num(high / (P.phase === 'cruise' ? 100 : 10)) + (P.phase === 'cruise' ? '00' : high >= 5 ? '0' : '')); set('flycomfort', num(P.comfort) + '%'); const hit = P.gates.filter(g => g.state === 'hit').length; set('flyrings', `${hit}/${P.gates.length}`);
    const t = P.phase === 'cruise' ? P.s / P.span : P.phase === 'roll' || P.phase === 'climb' ? 0 : 1; $('flyat').style.left = t * 100 + '%'; $('flystreak').textContent = P.streak > 2 && P.phase === 'cruise' ? `${P.streak} in a row, tailwind +${Math.round((P.boost - 1) * 100)}%` : '';
  };
  const WHY = { short: 'You touched down before the runway. Stay a little higher until you are over it.', side: 'You came down beside the runway. Line up early, then make small turns.', hard: 'That was too hard. Ease the nose up just before the ground.', wing: 'A wing was too low. Level out before you touch down.', long: 'You ran out of runway. Let the nose down a little sooner.' };
  const hear = ({ name, value }) => {
    if (name === 'hit') { sound.note(587 * 2 ** (Math.min(7, value) * 2 / 12), 0, .5, .12); sound.note(880 * 2 ** (Math.min(7, value) * 2 / 12), .07, .6, .09); P.gates.find(g => g.at === P.time)?.tick.classList.add('hit'); for (const g of P.gates) if (g.state) g.tick.className = g.state; }
    else if (name === 'miss') { for (const g of P.gates) if (g.state) g.tick.className = g.state; } else if (name === 'touch') sound.thump(clamp(.25 + value / 900, .3, 1)); else if (name === 'again') { say('Out of runway', 'Hold the power on and pull up sooner'); told = P.time + 3; }
    else if (name === 'fail') { sound.thump(.6); setTimeout(() => { if (over) return; $('flywhy').textContent = WHY[value.why]; $('flyfail').hidden = false; say(''); $('flyretry').focus(); }, 700); }
    else if (name === 'phase' && value === 'done') setTimeout(finish, 500);
  };
  const finish = () => {
    if (over) return; const r = P.result(), extra = landed(r), row = (t, v, n) => `<div><span>${t}</span><em>${v}</em><i><b style="width:${n}%"></b></i></div>`; say('');
    $('flyscore').textContent = r.score; $('flywhere').textContent = `Landed in ${names[1]}`; $('flybars').innerHTML = [1, 2, 3].map(n => `<i class="${n <= r.bars ? 'on' : ''}"></i>`).join(''); $('flybars').setAttribute('aria-label', `${r.bars} of 3 bars`);
    $('flyrows').innerHTML = row('Route', `${r.hit} of ${r.gates} rings`, r.route) + row('Comfort', `${r.comfort}%`, r.comfort) + row('Landing', `${num(r.fpm)} ft/min, ${num(r.off * (metric ? 1 : 3.281))} ${metric ? 'm' : 'ft'} off center`, r.landing);
    $('flynote').textContent = [extra, r.tries && `Landed on try ${r.tries + 1}, which costs ${r.tries * 15} landing points.`, r.bars < 3 && `${r.bars === 2 ? 90 : 75} points earns ${r.bars === 2 ? 'three' : 'two'} bars.`].filter(Boolean).join(' '); $('flydone').hidden = false; box.classList.add('over'); (next.go ? $('flynext') : $('flyclose')).focus();
  };

  // ---------- the camera and one frame ----------
  const eye = { x: 0, y: 0, yaw: 0, pitch: 0, roll: 0, started: '' }; let shake = 0, flash = 0;
  const axes = (yaw, pitch, roll) => { const sy = Math.sin(yaw), cy = Math.cos(yaw), sp = Math.sin(pitch), cp = Math.cos(pitch), r = [cy, 0, -sy], u = [-sy * sp, cp, -cy * sp], c = Math.cos(roll), s = Math.sin(roll); return [add(mul(r, c), u, -s), add(mul(u, c), r, s), [sy * cp, sp, cy * cp]]; };
  const fog = (o, light) => { const c = [.055, .066, .095].map((n, i) => Math.round(255 * mix(n, [.80, .85, .90][i], light))); $('flyfog').style.opacity = o; $('flyfog').style.background = `rgb(${c})`; };
  const draw = dt => {
    const cruise = P.phase === 'cruise', wide = cv.clientWidth / cv.clientHeight, zoom = clamp(wide * 1.05, .62, 1.0), size = cruise ? .115 : 38, back = size * (cruise ? 2.75 : 2.55) * (wide < 1 ? 1.18 : 1), rise = size * (cruise ? .62 : .50), key = cruise ? 'c' : P.phase === 'roll' || P.phase === 'climb' ? 'a' : 'b' + P.tries;
    const first = !key.startsWith('b'), t = cruise ? clamp(P.s / P.span) * far : first ? 0 : far, sunWorld = sunAt(when + hours * 36e5 * (cruise ? .04 + .92 * P.s / P.span : first ? 0 : 1)), world = frameAt(t), sun = world.map(v => dot(v, sunWorld)), light = S.dayness(sun[1]), wheel = cruise ? 0 : size * .115;
    const at = [P.x, P.y + wheel, cruise ? 0 : P.z], low = cruise ? -.115 : P.phase === 'approach' ? -.075 : -.055; if (eye.started !== key) Object.assign(eye, { started: key, x: at[0], y: at[1], yaw: P.yaw, pitch: 0, roll: 0 });
    eye.x = ease(eye.x, at[0], cruise ? 5 : 6, dt); eye.y = ease(eye.y, at[1], cruise ? 6 : 9, dt); eye.yaw = ease(eye.yaw, P.yaw * (cruise ? .55 : .9), 4, dt); eye.pitch = ease(eye.pitch, P.phase === 'climb' ? P.slope * .75 : cruise ? P.pitch * .25 : 0, 3, dt); eye.roll = ease(eye.roll, calm ? 0 : P.roll * .32, 4, dt);
    shake += dt; const j = calm ? 0 : P.bump + (P.phase === 'roll' || P.phase === 'rollout' ? clamp(P.speed / 90) * .07 : 0), wob = n => (Math.sin(shake * 47 * n + n) + Math.sin(shake * 31 * n + n * 3)) * j * .0055;
    const [r, u, f] = axes(eye.yaw + wob(1), low + eye.pitch + wob(1.3), eye.roll), o = [eye.x - Math.sin(eye.yaw) * back, eye.y + rise - Math.sin(eye.pitch) * back * .7, at[2] - Math.cos(eye.yaw) * back]; if (!cruise) o[1] = Math.max(5, o[1]);
    const cam = { o, r, u, f, zoom }, haze = S.fogColor(sun[1]), env = { sun, day: light, haze, time: P.time, near: cruise ? .02 : 2, fog: cruise ? 9 : 9500, world }, soft = [], body = axes(P.yaw, P.pitch, P.roll);
    const spot = (x, y, z) => add(add(add(at, body[0], x * size), body[1], y * size), body[2], z * size), blink = P.time % 1.1, lamp = size * .05;
    if (cruise) {
      const h = P.h, place = (s, x, y) => { const a = s * h, [, U, F] = frameAt(a); const v = add(mul(unit(add(U, side, x * h)), 1 + y * h), world[1], -1); return { v: world.map(w => dot(v, w) / h), turn: [[1, 0, 0], world.map(w => dot(U, w)), world.map(w => dot(F, w))] }; };
      const O = add(add(mul(world[1], 1 + h * o[1]), side, h * o[0]), world[2], h * o[2]), tall = Math.sqrt((1 + h * o[1]) ** 2 + (h * o[0]) ** 2 + (h * o[2]) ** 2) - 1; S.globe(cam, { ...env, up: unit(O), height: tall, h, sunWorld });
      S.solid(S.jet, at, size, body, { tint });
      const now = P.gates.find(g => !g.state); for (const g of P.gates) { const d = g.s - P.s; if (d > 7 || d < -.4) continue; const q = place(g.s, g.x, g.y), age = g.state ? P.time - g.at : 0, fade = smooth(7, 5.5, d) * (g.state === 'hit' ? 1 - age / .5 : g.state ? .25 : 1); if (fade > 0) S.solid(S.hoop, q.v, .155 * (g.state === 'hit' ? 1 + age * 1.3 : 1), q.turn, { kind: 1, tint: g === now ? [1, .80, .46] : [.40, .72, 1], alpha: fade, glow: g === now ? .85 : .5 }); }
      const low_ = smooth(.0, .32, sun[1]), white = [1, mix(.76, .98, low_), mix(.70, 1, low_)], puff = i => mix([.13, .155, .235][i], white[i], light ** .8);
      for (let i = Math.floor(P.s * 5) - 2; i < P.s * 5 + 36; i++) { const s = i / 5 + chance(i) * .2, d = s - P.s, x = (chance(i + 900) - .5) * 7, y = .50 + chance(i + 1800) * .62, near = Math.hypot(d + back, x - o[0], y - o[1]); if (P.gates.some(g => Math.abs(g.s - s) < .5 && Math.hypot(g.x - x, g.y - y) < .42)) continue; const q = place(s, x, y); for (let k = 0; k < 3; k++) soft.push([q.v[0] + (chance(i * 7 + k) - .5) * .34, q.v[1] + (chance(i * 9 + k) - .5) * .09, q.v[2] + (chance(i * 11 + k) - .5) * .2, .13 + chance(i * 5 + k) * .17, puff(0), puff(1), puff(2), .8 * smooth(7, 5, d) * smooth(.18, .5, near), 1, i + k * .37]); }
      if (Math.random() < dt * mix(1.6, .7, light)) flash = 1; flash *= Math.exp(-dt * 7); P.storms.forEach((c, n) => { const d = c.s - P.s; if (d > 7.5 || d < -.8) return; const q = place(c.s, c.x, c.y), z = flash * (n % 2 === Math.floor(P.time) % 2 ? 1 : .1), dark = mix(.10, .27, light) + z * .6; for (let k = 0; k < 14; k++) { const e = k * 2.4, w = .22 * Math.sqrt(k / 14); soft.push([q.v[0] + Math.cos(e) * w, q.v[1] + Math.sin(e) * w * .8 - .02, q.v[2] + (chance(n * 50 + k) - .5) * .3, .17 + chance(n * 60 + k) * .10, dark, dark * 1.04, dark * 1.16, .9 * smooth(7.5, 6, d) * smooth(-.8, -.2, d), 1, n * 9 + k]); } if (z > .1) soft.push([...q.v, .62, .55, .68, 1, z, 0, 0]); });
      fog(Math.max(1 - (P.time - P.since) / 1.5, smooth(P.span - P.pace * 1.3, P.span, P.s)), light);
    } else {
      const q = fields[first ? 0 : 1], l = Math.hypot(Math.sin(P.yaw), Math.cos(P.yaw)); S.field(cam, { ...env, plane: [at[0], P.y, at[2], size], way: [Math.sin(P.yaw) / l, Math.cos(P.yaw) / l], run: P.RUNWAY, half: P.HALF, base: P.CLOUD + 60, town: q.town });
      const flat = [[1, 0, 0], [0, 1, 0], [0, 0, 1]]; S.solid(q.built, [0, 0, 0], 1, flat, { kind: 2 }); S.solid(S.jet, at, size, body, { tint }); if (P.phase !== 'climb' || P.y < 60) S.solid(S.legs, at, size, body);
      if (P.phase === 'approach') for (const z of [-2300, -1750, -1250, -800, -400]) { const d = z - P.z; if (d < -30) continue; const slope = axes(0, -P.SLOPE, 0); S.solid(S.square, [0, Math.tan(P.SLOPE) * (P.AIM - z) + wheel, z], 27, slope, { kind: 1, tint: [.45, .78, 1], alpha: smooth(-30, 90, d) * smooth(2600, 1500, d) * .75, glow: .7 }); }
      const dim = mix(1, .30, light); for (const v of q.lights) { const e = v.slice(); e[7] *= dim; soft.push(e); } const run = (P.time * 2 % 1) * 900 - 900; soft.push([0, 2.5, Math.round(run / 60) * 60, 5, 1, 1, 1, .9, 0, 0]);
      const steep = Math.atan2(P.y, Math.max(1, P.AIM - P.z)) / RAD; [3.5, 3.17, 2.83, 2.5].forEach((n, i) => { const w = steep > n; soft.push([-P.HALF - 30 + i * 6, 1.5, P.AIM, 4.2, 1, w ? .97 : .10, w ? .92 : .06, 1, 0, 0]); });
      if (light < .6) soft.push([560, 73, 880, 9, 1, .2, .15, Math.sin(P.time * 3) * .5 + .5, 0, 0]);
      fog(P.phase === 'climb' ? smooth(P.CLOUD - 70, P.CLOUD + 50, P.y) : P.phase === 'approach' ? 1 - smooth(0, 1.8, P.time - P.since) : P.phase === 'roll' ? 1 - smooth(0, .8, P.time) : 0, light);
    }
    const nav = mix(1, .45, light); soft.push([...spot(-.476, .08, -.16), lamp, 1, .12, .1, nav, 0, 0], [...spot(.476, .08, -.16), lamp, .15, 1, .35, nav, 0, 0]); if (blink < .07 || blink > .16 && blink < .22) for (const m of [-1, 1]) soft.push([...spot(m * .47, .03, -.15), lamp * 2, 1, 1, 1, 1, 0, 0]); if (blink > .55 && blink < .65) soft.push([...spot(0, .06, .05), lamp * 1.6, 1, .15, .1, 1, 0, 0]);
    S.soft(soft);
  };

  let last = 0, scale = 1, slow = 16; const size = () => { const d = Math.min(2, devicePixelRatio || 1) * scale; S.size(cv.clientWidth * d, cv.clientHeight * d); };
  const act = dt => { P.step(dt, read(dt)); for (const e of P.events.splice(0)) hear(e); coach(); gauges(); const power = P.phase === 'roll' ? clamp(P.speed / 60) : P.phase === 'climb' ? 1 : P.phase === 'cruise' ? .55 + (P.boost - 1) : P.phase === 'approach' ? P.y < 12 ? .1 : .35 : P.phase === 'rollout' ? .8 * clamp(P.speed / 60) : .05; sound.set(power, clamp(P.speed / 200), P.stormy ? 1 : 0); };
  const tick = now => {
    if (over) return; raf = requestAnimationFrame(tick); const gap = now - last; last = now; if (paused) return; const dt = clamp(gap / 1000, 0, .05);
    if (gap < 200) { slow += (gap - slow) * .05; if (slow > 25 && scale > .45) { scale *= .84; slow = 16; } } // slow device: draw fewer dots rather than fewer frames
    size(); act(dt); draw(dt);
  };
  box.classList.remove('busy'); say(''); cv.focus(); last = performance.now(); raf = requestAnimationFrame(tick);
  return { P, keys, act, draw, size, close };
};
