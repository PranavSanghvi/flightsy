// The shared video, shot like a film: a camera that dives to the first airport, chases the plane on the big trips,
// rushes through the short ones and pulls back at the end. app.js loads this only when someone makes a video.
const makeCinema = ({ list, facts, earth, shown, og, out, route, look, lines, dist, city, SW, SH, SX }) => {
  const BEAT = .5, FOCAL = 430, ICE = '143,211,255', HOT = '255,95,126', INTRO = 3, END = 8;
  // ---------- small vector helpers ----------
  const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k], mul = (a, k) => a.map(n => n * k), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], len = a => Math.hypot(...a), unit = a => mul(a, 1 / (len(a) || 1));
  const mix = (a, b, t) => add(mul(a, 1 - t), b, t), clamp = (n, a = 0, b = 1) => Math.max(a, Math.min(b, n)), smooth = (a, b, t) => { const x = clamp((t - a) / (b - a)); return x * x * (3 - 2 * x); };
  const turn = (a, b, t) => { const c = clamp(dot(a, b), -1, 1), w = Math.acos(c); return w < 1e-4 ? b : w > 3.1 ? unit(add(mix(a, b, t), [0, .01, 0])) : unit(add(mul(a, Math.sin((1 - t) * w)), b, Math.sin(t * w))); };
  const spinY = (v, a) => [v[0] * Math.cos(a) + v[2] * Math.sin(a), v[1], v[2] * Math.cos(a) - v[0] * Math.sin(a)];
  const fade = (dt, tau) => 1 - Math.exp(-dt / tau);

  // ---------- pacing: the longest and most varied trips get the chase camera, everything else rushes past ----------
  const heroes = new Set(), want = list.length <= 5 ? list.length : 2;
  const ends = f => { const p = route(f.a, f.b).pts; return [p[p.length >> 1].v, p.at(-1).v]; };
  while (heroes.size < want) { // a trip counts for less when it looks like one already chosen
    const score = f => [...heroes].reduce((n, h) => { const [a, b] = ends(f), [c, d] = ends(h); return n * clamp(.12 + len(add(a, c, -1)) * .5 + len(add(b, d, -1)) * .35); }, f.mi);
    heroes.add(d3.greatest(list.filter(f => !heroes.has(f)), score));
  }
  const heroBeats = list.length === 1 ? 10 : 7, runs = [];
  for (const f of list) { const last = runs.at(-1); if (heroes.has(f)) runs.push({ hero: true, flights: [f], beats: heroBeats }); else if (last && !last.hero) last.flights.push(f); else runs.push({ flights: [f], beats: 1 }); }
  const rush = runs.filter(r => !r.hero), rushing = d3.sum(rush, r => r.flights.length); // beats are shared out between the rushes
  let spare = Math.max(0, Math.min(46, Math.round(rushing * 1.1)) - rush.length); while (spare-- > 0) d3.greatest(rush, r => r.flights.length / r.beats ** 1.4).beats++;
  const legs = []; let at = INTRO * BEAT;
  for (const r of runs) {
    const T = r.beats * BEAT, m = r.flights.length, d = r.hero ? T : Math.min(.9, T) /* about one or two planes in the air at once */;
    const ways = r.flights.map(f => route(f.a, f.b)), middle = w => w.pts[w.pts.length >> 1].v; let sum = 0;
    const waits = ways.map((w, j) => j ? sum += 1 + 2 * Math.acos(clamp(dot(middle(w), middle(ways[j - 1])), -1, 1)) : 0); // a jump across the world gets longer, so the camera can keep up
    r.flights.forEach((f, j) => legs.push({ f, hero: r.hero, r: ways[j], s: at + (m > 1 ? waits[j] / sum * (T - d) : 0), d })); at += T;
  }
  legs.forEach((l, i) => { const p = legs[i - 1], n = legs[i + 1]; l.joinA = l.hero && p?.hero && p.f.to === l.f.from; l.joinB = l.hero && n?.hero && n.f.from === l.f.to; });
  const flown = at, seconds = flown + END * BEAT, first = legs[0], home = unit(list.reduce((s, f) => add(add(s, f.a.v ||= first.r.pts[0].v && route(f.a, f.b).pts[0].v), f.b.v ||= route(f.a, f.b).pts.at(-1).v), [0, .4, 0]));

  // ---------- the path of one flight, lower than on the map so the camera can sit behind it ----------
  const point = (r, t) => { const x = clamp(t) * (r.pts.length - 1), i = Math.min(r.pts.length - 2, Math.floor(x)), a = r.pts[i], b = r.pts[i + 1], u = x - i; return { v: turn(a.v, b.v, u), up: (a.up + (b.up - a.up) * u) * .42 }; };
  const spot = p => mul(p.v, 1 + p.up);
  const heading = (r, t) => { const a = point(r, Math.max(0, t - .02)).v, b = point(r, Math.min(1, t + .02)).v, m = point(r, t).v, h = add(b, a, -1); return unit(add(h, m, -dot(h, m))); };
  const progress = (l, T) => { const x = clamp((T - l.s) / l.d); return l.hero ? x * .35 + .65 * x * x * (3 - 2 * x) : x * .5 + .5 * x * x * (3 - 2 * x); };

  // ---------- camera ----------
  let O = [0, 0, 5], right, up, fwd, prev = null, focus = null, leave = null, head = null, D = 5, cy = 300;
  const seen = P => { const d = add(P, O, -1), t = clamp(-dot(O, d) / dot(d, d)), c = add(O, d, t); return dot(c, c) > .9985; };
  const project = P => { const d = add(P, O, -1), z = dot(d, fwd); return z < .02 ? null : [SW / 2 + dot(d, right) / z * FOCAL, cy - dot(d, up) / z * FOCAL, z]; };
  const place = P => seen(P) ? project(P) : null;
  const north = v => unit(add([0, 1, 0], v, -v[1]));
  const shoot = (T, dt) => {
    const live = legs.filter(l => T >= l.s && T < l.s + l.d), hero = live.find(l => l.hero), next = legs.find(l => l.s > T);
    let want, far, chase = 0, pose;
    if (T >= flown) { const x = T - flown; leave ||= focus; want = focus = turn(leave, spinY(home, .3 - x * .12), smooth(0, 1.5, x)); far = 3.05; }
    else if (hero) {
      const t = progress(hero, T), x = (T - hero.s) / hero.d, p = point(hero.r, t), h0 = heading(hero.r, t), stretch = clamp(hero.r.far / 1.6), arc = Math.sin(Math.PI * x);
      head = head && hero.joinA ? unit(mix(head, h0, fade(dt, .16))) : h0; want = p.v; far = 2.1;
      chase = Math.min(hero.joinA ? 1 : smooth(0, .3, x), hero.joinB ? 1 : 1 - smooth(.76, 1, x));
      const h = unit(add(head, p.v, -dot(head, p.v))), side = cross(h, p.v), swing = Math.sin(x * Math.PI * 1.2 - .5) * .1, alt = .17 + arc * (.1 + .38 * stretch), back = .2 + arc * .2 * stretch;
      const eye = mul(unit(add(add(p.v, h, -back), side, swing)), 1 + p.up + alt), aim = add(spot(p), h, .16 + .1 * stretch);
      pose = { eye, aim, up: unit(add(p.v, side, .16 * Math.sin(x * Math.PI * 2))) };
    } else {
      // look a little ahead, and mostly at the newest plane
      const near = legs.filter(q => q.s <= T + .4 && q.s + q.d > T), l = near.length ? near : next ? [next] : legs.slice(-1);
      const sum = l.reduce((s, q, i) => add(s, point(q.r, q.hero ? 0 : .5).v, 3 ** i), [0, 0, 0]);
      want = unit(sum); far = 2.6; if (T < INTRO * BEAT) { const x = T / (INTRO * BEAT); want = turn(unit(add(first.r.pts[0].v, cross([0, 1, 0], first.r.pts[0].v), -1.4)), first.r.pts[0].v, smooth(0, 1, x)); far = 4.6 - 2.5 * smooth(.1, 1, x); focus = want; D = far; }
    }
    // ease towards the action, gently for nearby places and faster only when the planes would leave the picture
    const gap = focus ? Math.acos(clamp(dot(focus, want), -1, 1)) : 0;
    focus = gap ? turn(focus, want, Math.min(fade(dt, hero ? .35 : .7), (hero ? 1.5 : .8 + Math.max(0, gap - .4) * 3) * dt / gap)) : want; D += (far - D) * fade(dt, T >= flown ? .5 : .35);
    let eye = mul(focus, D), aim = [0, 0, 0], sky = north(focus);
    if (pose) { const e = unit(eye), q = unit(pose.eye), c = chase; eye = mul(turn(e, q, c), len(eye) * (1 - c) + len(pose.eye) * c); aim = mix(aim, pose.aim, c ** .6); sky = unit(mix(sky, pose.up, smooth(0, .8, c))); }
    O = eye; fwd = unit(add(aim, O, -1)); right = unit(cross(fwd, sky)); up = cross(right, fwd);
    cy += ((T >= flown ? 292 : 320 - 45 * chase) - cy) * fade(dt, .3);
    const dir = unit(O), spin = prev ? cross(prev, dir) : [0, 0, 0], blur = mul(spin, Math.min(.7, .09 / (len(spin) || 1))); prev = dir;
    // the sun races round, so trips cross from day into night; the ending is dark so the routes glow
    const lon = Math.atan2(focus[0], focus[2]) + ((look === 'live' ? 390 : 540) - Math.min(300, 25 * flown) * (1 - smooth(0, 1, T / flown))) * Math.PI / 180;
    return { chase, hero, live, sun: unit([Math.sin(lon), .25, Math.cos(lon)]), blur };
  };

  // ---------- drawing ----------
  const g = og, stroke = (a, b, rgb, w, o) => { g.strokeStyle = `rgba(${rgb},${o})`; g.lineWidth = w; g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke(); };
  const line = (l, from, to, rgb, w, o) => { // whole runs in one stroke, broken where the Earth hides them
    let pen = null, z = 0, n = 0; g.beginPath(); const m = Math.max(2, Math.ceil((to - from) * 48));
    for (let i = 0; i <= m; i++) { const q = place(spot(point(l.r, from + (to - from) * i / m))); if (q) { pen ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1]); z += q[2]; n++; } pen = q; }
    if (!n) return; const k = w * clamp(1.6 / (z / n), .8, 2.2); g.strokeStyle = `rgba(${rgb},${o * .18})`; g.lineWidth = k * 5; g.stroke(); g.strokeStyle = `rgba(${rgb},${o})`; g.lineWidth = k; g.stroke();
  };
  const ring = (v, size, rgb, w, o) => { // a circle lying on the ground
    const e = unit(cross([.01, 1, .02], v)), n = cross(v, e); let pen = null; g.beginPath();
    for (let i = 0; i <= 40; i++) { const a = i / 20 * Math.PI, q = place(mul(unit(add(add(v, e, Math.cos(a) * size), n, Math.sin(a) * size)), 1.002)); if (q) pen ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1]); pen = q; }
    g.strokeStyle = `rgba(${rgb},${o})`; g.lineWidth = w; g.stroke();
  };
  const orb = (x, y, r, rgb, o) => { const q = g.createRadialGradient(x, y, 0, x, y, r); q.addColorStop(0, `rgba(${rgb},${o})`); q.addColorStop(1, `rgba(${rgb},0)`); g.fillStyle = q; g.fillRect(x - r, y - r, r * 2, r * 2); };
  const SHAPE = [[14, 0], [10, -2], [3, -2], [-3, -13], [-6, -13], [-3, -2], [-9, -2], [-12, -6], [-14, -6], [-12, 0], [-14, 6], [-12, 6], [-9, 2], [-3, 2], [-6, 13], [-3, 13], [3, 2], [10, 2]];
  const plane = (l, t, size) => { // drawn flat in the sky, so it tilts and shrinks with the camera
    const p = point(l.r, t), P = spot(p), q = place(P); if (!q) return; const h = heading(l.r, t), s = cross(h, p.v), k = size * q[2] / FOCAL / 14, bank = Math.sin(t * Math.PI * 2) * .35;
    orb(q[0], q[1], size * 2.6, HOT, size > 20 ? .5 : .3); const pts = SHAPE.map(([x, y]) => project(add(add(add(P, h, x * k), s, y * k * Math.cos(bank)), p.v, y * k * Math.sin(bank)))); if (pts.some(a => !a)) return;
    g.globalCompositeOperation = 'source-over'; g.fillStyle = '#fff'; g.beginPath(); pts.forEach((a, i) => i ? g.lineTo(a[0], a[1]) : g.moveTo(a[0], a[1])); g.closePath(); g.fill(); g.globalCompositeOperation = 'lighter';
  };
  const text = (s, x, y, size, weight, rgb, o = 1, align = 'center', max = 316) => { if (o <= 0) return; g.textAlign = align; g.font = `${weight} ${size}px Geist,sans-serif`; const w = g.measureText(s).width; if (w > max) g.font = `${weight} ${size * max / w}px Geist,sans-serif`; g.fillStyle = `rgba(${rgb},${o})`; g.fillText(s, x, y); };
  // a departure board: each letter flips a few times, then settles
  const board = (a, b, y, age, n, o) => {
    const w = 31, h = 42, gap = 3, x0 = SW / 2 - (6 * w + 4 * gap + 34) / 2, all = a + b; g.globalAlpha = o;
    for (let i = 0; i < 6; i++) {
      const x = x0 + i * (w + gap) + (i > 2 ? 34 - gap : 0), left = .1 + i * .045 - age, flip = left > 0, c = flip ? String.fromCharCode(65 + (n * 7 + i * 11 + (n * n) % 5) % 26) : all[i];
      g.fillStyle = '#0b0e12e6'; g.beginPath(); g.roundRect(x, y, w, h, 6); g.fill(); g.strokeStyle = '#ffffff24'; g.lineWidth = .8; g.stroke();
      g.save(); g.translate(x + w / 2, y + h / 2); if (flip) g.scale(1, .55 + .45 * Math.abs(Math.sin(n * 1.9 + i))); text(c, 0, 10.5, 30, 600, flip ? '160,172,184' : '255,255,255', 1); g.restore();
      g.fillStyle = '#05070acc'; g.fillRect(x, y + h / 2 - .5, w, 1);
    }
    g.save(); g.translate(SW / 2, y + h / 2); g.scale(.62, .62); g.fillStyle = `rgb(${ICE})`; g.beginPath(); SHAPE.forEach((v, i) => i ? g.lineTo(...v) : g.moveTo(...v)); g.closePath(); g.fill(); g.restore(); g.globalAlpha = 1;
  };
  const titled = []; for (const l of legs) if (l.hero || !titled.length || l.s - titled.at(-1).s > .33) titled.push(l); // each title stays up long enough to read
  const years = []; for (const l of legs) { const y = l.f.date.slice(0, 4), last = years.at(-1); if (last?.y === y) continue; if (last && l.s - last.t < .3) last.y = y; else years.push({ y, t: l.s }); }
  const ports = d3.rollups(list.flatMap(f => [f.a, f.b]), v => v.length, a => a.code).sort((a, b) => b[1] - a[1]).map(([c]) => list.flatMap(f => [f.a, f.b]).find(a => a.code === c));
  const total = facts.mi, one = list.length === 1;
  const words = (T, n, S) => {
    const shade = (y0, y1, o) => { const q = g.createLinearGradient(0, y0, 0, y1); q.addColorStop(0, '#05070a00'); q.addColorStop(1, `rgba(5,7,10,${o})`); g.fillStyle = q; g.fillRect(0, Math.min(y0, y1), SW, Math.abs(y1 - y0)); };
    shade(200, 0, .85); shade(410, SH, .92);
    const x = T - flown, end = x > 0, cur = legs.findLast(l => l.s <= T);
    if (T < INTRO * BEAT) { const o = smooth(.1, .5, T) * (1 - smooth(1.15, 1.5, T)); text(one ? lines.date : facts.years, SW / 2, 118, 34, 600, '255,255,255', o); text(one ? `${city(list[0].from)} to ${city(list[0].to)}` : `${list.length} flights`, SW / 2, 143, 16, 500, ICE, o); return; }
    const y = years.findLast(q => q.t <= T);
    if (!end && !one && y) { const a = T - y.t, o = Math.max(0, 1 - a / .75); if (o > 0 && years.length > 1) { g.save(); g.translate(SW / 2, 330); const k = 1.12 - .12 * Math.min(1, a / .3) + a * .05; g.scale(k, k); g.globalCompositeOperation = 'lighter'; text(y.y, 0, 48, 142, 700, '255,255,255', o * .42, 'center', 400); g.restore(); } }
    const mi = d3.sum(legs, l => l.f.mi * progress(l, T)), pop = end ? 1 + .1 * Math.exp(-x * 6) : 1, rise = i => smooth(.45 + i * .16, .85 + i * .16, x);
    text(end ? one ? lines.date : facts.years : one ? lines.date : new Date(cur.f.date + 'T12:00').toLocaleDateString('en-US', { month: 'long', year: 'numeric' }), SW / 2, 88, 15, 600, ICE);
    g.save(); g.translate(SW / 2, 134); g.scale(pop, pop); text(dist(end ? total : mi), 0, 0, 48, 600, '255,255,255'); g.restore();
    if (!end) {
      const l = titled.findLast(q => q.s <= T) || cur;
      board(l.f.from, l.f.to, 462, (T - l.s) * (l.hero ? 1 : 3), n, 1); text(`${city(l.f.from)} to ${city(l.f.to)}`, SW / 2, 525, 14, 500, '196,205,214');
      return;
    }
    const cells = one ? [] : [[list.length, list.length === 1 ? 'flight' : 'flights'], [facts.airports, 'airports'], [facts.lands, facts.lands === 1 ? 'country' : 'countries']];
    cells.forEach(([v, w], i) => { const o = rise(i), px = SW / 2 + (i - 1) * 98, up_ = (1 - o) * 14; text(Math.round(v * smooth(.45 + i * .16, 1.3 + i * .16, x)), px, 482 + up_, 32, 600, '255,255,255', o); text(w, px, 500 + up_, 13, 500, '180,190,200', o); });
    if (one) board(list[0].from, list[0].to, 456, x, n, 1);
    text(lines.brag, SW / 2, 526, 15, 600, ICE, rise(4)); text('flightsy', SW / 2, 550, 13, 600, '255,255,255', rise(5) * .8);
  };

  let last = null;
  // Frames must be asked for in order, because the camera eases from where it was.
  const frame = (n, fps, quiet) => {
    const T = n / fps, dt = last === null ? 1 / fps : T - last, S = shoot(T, dt); last = T; if (quiet) return;
    const b = [...right, ...up, ...fwd]; earth.film({ w: SW, h: SH, d: SX, x: SW / 2, y: cy, f: FOCAL, o: O, b, blur: S.blur, sun: S.sun, look, k: clamp(2 / (len(O) - .6), 1, 4), t: T });
    g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; g.drawImage(shown, 0, 0, out.width, out.height); g.setTransform(SX, 0, 0, SX, 0, 0); g.lineCap = g.lineJoin = 'round'; g.globalCompositeOperation = 'lighter';
    const x = T - flown, flash = x > 0 ? Math.exp(-Math.abs(x - .5) / .35) : 0, drawn = new Map();
    for (const l of legs) if (T >= l.s) { const k = [l.f.from, l.f.to].sort().join(), done = T >= l.s + l.d, d = drawn.get(k); if (done) drawn.set(k, { l, end: Math.max(d?.end || 0, l.s + l.d) }); }
    for (const { l, end } of drawn.values()) { const fresh = Math.exp(-(T - end) / .7), base = x > 0 ? .55 + .45 * flash : .3 + .12 * (1 - S.chase); line(l, 0, 1, ICE, 1.1 + fresh + flash * 1.4, Math.min(1, base + fresh * .6)); }
    if (x > .3) [...drawn.values()].forEach(({ l }, i) => { const h = ((x * .55 + i * .37) % 1) * 1.2; if (h < 1) line(l, Math.max(0, h - .12), h, '255,255,255', 1.8, .8); });
    for (const p of ports) { const landed = legs.filter(l => T >= l.s + (l.f.to === p.code ? l.d : 0) && (l.f.to === p.code || l.f.from === p.code)); if (!landed.length) continue; const q = place(mul(p.v, 1.002)); if (q) { orb(q[0], q[1], 7, ICE, .7); g.fillStyle = '#fff'; g.beginPath(); g.arc(q[0], q[1], 1.7, 0, 7); g.fill(); } }
    for (const l of S.live) {
      const t = progress(l, T), tail = l.hero ? .55 : 1, from = Math.max(0, t - tail), m = l.hero ? 40 : 14; let a = null;
      if (l.hero && from > 0) line(l, 0, from, HOT, 1.2, .35);
      g.lineCap = 'butt'; // round ends would overlap and look like beads
      for (let i = 0; i <= m; i++) { const u = i / m, q = place(spot(point(l.r, from + (t - from) * u))); if (q && a) { const k = clamp(1.5 / q[2], .7, 2.4), o = (.25 + .75 * u * u); stroke(a, q, HOT, k * (l.hero ? 9 : 5) * u + 1, o * .22); stroke(a, q, u > .85 ? '255,215,225' : HOT, k * (l.hero ? 2.4 : 1.7) * (.4 + .6 * u), o); } a = q; }
      g.lineCap = 'round'; plane(l, t, l.hero ? 25 : 17);
    }
    for (const l of legs) { // a pulse of light where a plane lands
      const age = T - l.s - l.d; if (age < 0 || age > .8) continue; const v = l.f.b.v, o = (1 - age / .8) ** 2, foot = place(mul(v, 1.002)), top = foot && project(mul(v, 1 + .1 * Math.min(1, age * 8)));
      ring(v, .015 + age * .09, l.hero ? HOT : ICE, l.hero ? 2.2 : 1.2, o); if (foot && l.hero) { orb(foot[0], foot[1], 42, HOT, o * .7); if (top) stroke(foot, top, '255,235,240', 2, o); }
    }
    g.globalCompositeOperation = 'source-over';
    const tags = [], name = (p, on) => { const q = place(mul(p.v, 1.002)); if (!q || q[1] < 160 || q[1] > 450) return; const w = on ? 40 : 30, gap = on ? 20 : 7, box = [q[0] + gap, q[1] - 8, q[0] + gap + w, q[1] + 8]; if (box[2] > SW - 6 || tags.some(o => box[0] < o[2] && box[2] > o[0] && box[1] < o[3] && box[3] > o[1])) return; tags.push(box); g.textAlign = 'left'; g.font = `600 ${on ? 15 : 11.5}px Geist,sans-serif`; g.lineWidth = 3; g.strokeStyle = 'rgba(4,8,12,.8)'; g.strokeText(p.code, box[0], q[1] + 5); g.fillStyle = '#fff'; g.fillText(p.code, box[0], q[1] + 5); };
    if (S.hero) { name(S.hero.f.b, true); name(S.hero.f.a, true); } else if (x > .6) for (const p of ports.slice(0, 16)) name(p);
    const v = g.createRadialGradient(SW / 2, SH / 2, 230, SW / 2, SH / 2, 400); v.addColorStop(0, '#0000'); v.addColorStop(1, '#0009'); g.fillStyle = v; g.fillRect(0, 0, SW, SH);
    words(T, n, S);
    const dark = 1 - T / .35; if (dark > 0) { g.fillStyle = `rgba(5,7,10,${dark})`; g.fillRect(0, 0, SW, SH); }
  };
  return { seconds, frame, legs, runs };
};
