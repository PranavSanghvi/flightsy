{
// ---------- helpers ----------
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const today = () => { const d = new Date(); return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(n => String(n).padStart(2, '0')).join('-'); };
const day = (s, o) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d).toLocaleDateString('en-US', o); };
const store = { get: k => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch {} } };
const still = matchMedia('(prefers-reduced-motion:reduce)');
const EARTH = 3958.8, AROUND = 24901;
const AIRLINES = {AA: 'American', AC: 'Air Canada', AF: 'Air France', AI: 'Air India', AM: 'Aeromexico', AS: 'Alaska', AY: 'Finnair', B6: 'JetBlue', BA: 'British Airways', CX: 'Cathay Pacific', DL: 'Delta', EK: 'Emirates', EY: 'Etihad', F9: 'Frontier', FR: 'Ryanair', G4: 'Allegiant', HA: 'Hawaiian', IB: 'Iberia', '6E': 'IndiGo', JL: 'Japan Airlines', KE: 'Korean Air', KL: 'KLM', LH: 'Lufthansa', LX: 'SWISS', NH: 'ANA', NK: 'Spirit', NZ: 'Air New Zealand', QF: 'Qantas', QR: 'Qatar Airways', SK: 'SAS', SQ: 'Singapore Airlines', TK: 'Turkish Airlines', TP: 'TAP Air Portugal', U2: 'easyJet', UA: 'United', UK: 'Vistara', UL: 'SriLankan', VS: 'Virgin Atlantic', WN: 'Southwest', WS: 'WestJet', S2: 'JetLite', WW: 'WOW air'};
// Logos are in logos/, by airline code. These three have none, so they get a tile with their code. A second color is for text that is not white.
const LIVERY = {UK: '#4b1d52 #d9b36a', S2: '#1c3f94', WW: '#a3238e'};
const CODES = new Map(Object.entries(AIRLINES).map(([c, n]) => [n.toLowerCase(), c]));
const mark = f => {
  const n = (f.number || '').slice(0, 2).toUpperCase(), c = CODES.get((f.airline || '').trim().toLowerCase()) || (AIRLINES[n] ? n : ''), [bg, ink = '#fff'] = (LIVERY[c] || '').split(' ');
  if (c && !bg) return `<img class="mark" src="logos/${c}.png" alt="" width="30" height="30" loading="lazy">`;
  return c ? `<b class="mark" style="background:${bg};color:${ink}" aria-hidden="true">${c}</b>` : `<b class="mark" aria-hidden="true">${PLANE}</b>`;
};

// ---------- state ----------
let airports = new Map(), low = null, high = null, flights = [], loaded = false;
let guest = false, year = 'all', tab = 'flights', sel = null, port = null, unsure = false, query = '', editing = null;
let km = store.get('unit') === 'km';
const view = { lon: -150, lat: 10, k: .55, flat: false };
let look = 'live';
const dist = m => Math.round(km ? m * 1.609344 : m).toLocaleString('en-US') + (km ? ' km' : ' mi');
const A = c => airports.get(c);
const city = c => A(c)?.city || c || 'Unknown';
const region = new Intl.DisplayNames(['en'], { type: 'region' });
const flown = f => f.date < today();
const enrich = f => {
  const a = A(f.from), b = A(f.to);
  return { ...f, a, b, mi: a && b ? d3.geoDistance(a.ll, b.ll) * EARTH : 0 };
};
const byYear = f => year === 'all' || f.date.startsWith(year);
const inView = () => flights.filter(f => byYear(f) && (!port || f.from === port || f.to === port) && (!unsure || f.check));

// ---------- map ----------
const cv = $('map'), screen_ = cv.getContext('2d'), earth = makeEarth($('earth'));
const ICE = '143,211,255', HOT = '255,95,126', WHITE = '240,246,250', GOLD = '242,196,109';
let cx = screen_, filming = false, W = 0, H = 0, dpr = 1, C = { x: 0, y: 0, w: 1, h: 1 }, proj, cam, dirty = true, moving = 0, anim = null, tour = null, spots = [], been = new Set(), lastDraw = 0, calm = 0, touched = performance.now(), born = 0;
const RAD = Math.PI / 180, phone = () => innerWidth <= 860;
const paint = () => { dirty = true; };
const stir = () => { moving = touched = performance.now(); bake(); paint(); };
// While nobody is touching it the globe sways gently; bake() folds that sway into the real view.
const sway = now => still.matches || view.flat || tour || anim || sel ? 0 : Math.sin((now - calm) / 5200) * 14 * Math.min(1, Math.max(0, (now - calm) / 4000));
const bake = () => { view.lon += lastSway; lastSway = 0; calm = performance.now() + 2500; };
let lastSway = 0;
const frame = now => {
  const s = now < calm ? 0 : sway(now), wobble = view.lon + s; lastSway = s;
  if (view.flat) {
    proj = d3.geoEqualEarth().scale(Math.max(C.w / 5.4, C.h / 2.9) * view.k).translate([C.x, C.y]).rotate([-view.lon, 0]);
    proj.translate([C.x, C.y * 2 - proj([view.lon, view.lat])[1]]); cam = null;
  } else {
    const r = Math.min(C.w * (phone() ? .47 : .42), C.h * .42) * view.k;
    proj = d3.geoOrthographic().scale(r).translate([C.x, C.y]).rotate([-wobble, -view.lat]).clipAngle(90);
    cam = { r, lon: wobble, sl: Math.sin(wobble * RAD), cl: Math.cos(wobble * RAD), sp: Math.sin(view.lat * RAD), cp: Math.cos(view.lat * RAD) };
  }
  proj.precision(.5);
};
const vec = ([lon, lat]) => { const a = lon * RAD, b = lat * RAD; return [Math.cos(b) * Math.sin(a), Math.sin(b), Math.cos(b) * Math.cos(a)]; };
// Screen position of a point `up` earth radii above the ground, or null when the globe hides it.
const spot3 = (p, up = 0) => {
  const x = p.v[0] * cam.cl - p.v[2] * cam.sl, z = p.v[0] * cam.sl + p.v[2] * cam.cl, y = p.v[1] * cam.cp - z * cam.sp, q = p.v[1] * cam.sp + z * cam.cp, s = 1 + up;
  return q < 0 && x * x + y * y < 1 / (s * s) ? null : [C.x + x * s * cam.r, C.y - y * s * cam.r];
};
const place = (p, up) => view.flat ? proj(p.ll) : spot3(p, up);
const routes = new Map(), STEPS = 48;
const route = (a, b) => {
  const k = a.code + b.code; if (routes.has(k)) return routes.get(k);
  const at = d3.geoInterpolate(a.ll, b.ll), far = d3.geoDistance(a.ll, b.ll), top = Math.min(.42, .02 + far * .2);
  const pts = d3.range(STEPS + 1).map(i => { const ll = at(i / STEPS); return { ll, v: vec(ll), up: top * Math.sin(Math.PI * i / STEPS) }; });
  const r = { pts, far, phase: (k.charCodeAt(0) * 7 + k.charCodeAt(4) * 13 + k.charCodeAt(2) * 3) % 17 / 17 }; routes.set(k, r); return r;
};
const along = (r, t) => { const f = Math.min(STEPS - 1e-6, Math.max(0, t * STEPS)), i = Math.floor(f), u = f - i, a = r.pts[i], b = r.pts[i + 1], ll = d3.geoInterpolate(a.ll, b.ll)(u); return { ll, v: vec(ll), up: a.up + (b.up - a.up) * u }; };
const trace = pts => { // draws only the visible runs, and breaks where the flat map wraps round
  let last = null; cx.beginPath();
  for (const p of pts) { if (p && last && Math.abs(p[0] - last[0]) < W * .5) cx.lineTo(...p); else if (p) cx.moveTo(...p); last = p; }
};
const glow = (pts, rgb, w, a) => {
  trace(pts); cx.strokeStyle = `rgba(${rgb},${a * .16})`; cx.lineWidth = w * 5; cx.stroke();
  cx.strokeStyle = `rgba(${rgb},${a})`; cx.lineWidth = w; cx.stroke();
};
const drawPlain = world => { // flat map, and the globe where WebGL is missing
  const path = d3.geoPath(proj, cx);
  if (!view.flat) { cx.fillStyle = '#101a24'; cx.beginPath(); path({ type: 'Sphere' }); cx.fill(); }
  cx.fillStyle = '#1e2831'; cx.beginPath(); path(world.land); cx.fill();
  cx.fillStyle = '#285069'; cx.beginPath(); for (const c of world.list) if (been.has(c.properties.name)) path(c); cx.fill();
  cx.strokeStyle = '#0b1117'; cx.lineWidth = .8; cx.beginPath(); path(world.edges); cx.stroke();
};
const draw = now => {
  frame(now); cx.clearRect(0, 0, W, H);
  const busy = now - moving < 200 || anim || tour, world = busy || !high ? low : high, gl = earth && !earth.lost;
  if (gl) earth.draw({ w: W, h: H, d: dpr * detail, x: C.x, y: C.y, r: cam?.r || 1, lon: cam?.lon || 0, lat: view.lat, k: view.k, look, t: still.matches ? 0 : now / 1000 });
  if (!low) return;
  if (view.flat || !gl) drawPlain(world);
  else if (view.k > 2.4) { cx.strokeStyle = `rgba(190,220,240,${Math.min(.34, (view.k - 2.4) * .2)})`; cx.lineWidth = .8; cx.beginPath(); d3.geoPath(proj, cx)(world.edges); cx.stroke(); }

  const set = tour ? tour.list.slice(0, tour.i) : inView(), lines = new Map();
  for (const f of set) if (f.a && f.b) {
    const k = [f.from, f.to].sort().join(), l = lines.get(k) || { f, n: 0, past: false };
    l.n++; l.past ||= flown(f); lines.set(k, l);
  }
  const chosen = !tour && sel && flights.find(f => f.id === sel), grow = still.matches ? 1 : Math.min(1, (now - born) / 1600);
  cx.lineCap = cx.lineJoin = 'round'; cx.globalCompositeOperation = 'lighter';
  const order_ = [...lines.values()].sort((a, b) => a.n - b.n);
  for (const [i, l] of order_.entries()) {
    const r = route(l.f.a, l.f.b), end = tour ? 1 : d3.easeCubicOut(Math.min(1, Math.max(0, grow * 1.6 - i / order_.length * .6)));
    const pts = r.pts.slice(0, Math.max(2, Math.ceil(end * STEPS) + 1)).map(p => place(p, p.up)), won = tab === 'fly' && !tour && pilot.routes[pair(l.f.from, l.f.to)], a = chosen ? .13 : won ? .95 : tab === 'fly' && !tour ? .34 : l.past ? .72 : .8;
    if (!l.past) cx.setLineDash([2, 6]);
    glow(pts, won ? GOLD : l.past ? ICE : WHITE, 1 + Math.min(1.8, (l.n - 1) * .3), a); cx.setLineDash([]);
    if (still.matches || chosen || end < 1 || !l.past) continue;
    // a comet of light runs along each route
    const head = ((now / (2600 + r.far * 2600) + r.phase) % 1) * 1.5 - .1, tail = [];
    for (let j = 0; j <= 9; j++) { const t = head - j * .012; if (t >= 0 && t <= 1) { const p = along(r, t); tail.push(place(p, p.up)); } else tail.push(null); }
    for (let j = 0; j < 9; j++) if (tail[j] && tail[j + 1] && Math.abs(tail[j][0] - tail[j + 1][0]) < W * .4) { cx.beginPath(); cx.moveTo(...tail[j]); cx.lineTo(...tail[j + 1]); cx.strokeStyle = `rgba(255,255,255,${(1 - j / 9) * .85})`; cx.lineWidth = 2.6 - j * .18; cx.stroke(); }
  }
  cx.globalCompositeOperation = 'source-over';
  const plane = (r, t, rgb) => {
    const p = along(r, t), q = along(r, Math.min(1, t + .012)), o = along(r, Math.max(0, t - .012)), at = place(p, p.up), m = place(q, q.up), n = place(o, o.up); if (!at || !m || !n) return;
    cx.save(); cx.translate(...at); cx.rotate(Math.atan2(m[1] - n[1], m[0] - n[0])); cx.shadowColor = `rgb(${rgb})`; cx.shadowBlur = 16 * dpr; cx.fillStyle = '#fff'; cx.beginPath();
    [[14, 0], [10, -2], [3, -2], [-3, -13], [-6, -13], [-3, -2], [-9, -2], [-12, -6], [-14, -6], [-12, 0], [-14, 6], [-12, 6], [-9, 2], [-3, 2], [-6, 13], [-3, 13], [3, 2], [10, 2]].forEach((v, i) => cx[i ? 'lineTo' : 'moveTo'](...v)); cx.closePath(); cx.fill(); cx.restore();
  };
  if (chosen?.a && chosen?.b) { const r = route(chosen.a, chosen.b); glow(r.pts.map(p => place(p, p.up)), HOT, 3, 1); plane(r, still.matches ? .5 : d3.easeSinInOut((now / 5200) % 1), HOT); }

  const count = new Map();
  for (const f of set) for (const c of [f.from, f.to]) if (A(c)) count.set(c, (count.get(c) || 0) + 1);
  if (chosen) for (const c of [chosen.from, chosen.to]) if (A(c)) count.set(c, count.get(c) || 1);
  if (tour?.now) {
    const f = tour.now, r = route(f.a, f.b), n = Math.max(1, Math.ceil(tour.t * 40));
    glow(d3.range(n + 1).map(j => { const p = along(r, tour.t * j / n); return place(p, p.up); }), HOT, 3, 1); plane(r, tour.t, HOT);
    count.set(f.from, count.get(f.from) || 1);
  }
  spots = []; const boxes = [];
  for (const [c, n] of [...count].sort((x, y) => y[1] - x[1])) {
    const a = A(c); a.v ||= vec(a.ll); const at = place(a, 0); if (!at) continue;
    const [x, y] = at; if (x < -20 || y < -20 || x > W + 20 || y > H + 20) continue;
    const r = 2 + Math.min(3.4, Math.sqrt(n) * .55), on = c === port || chosen && (chosen.from === c || chosen.to === c), rgb = on ? HOT : ICE;
    if ((n > 5 || on) && !still.matches) { const t = (now / 2600 + n * .13) % 1; cx.strokeStyle = `rgba(${rgb},${(1 - t) * .7})`; cx.lineWidth = 1.3; cx.beginPath(); cx.arc(x, y, r + t * (on ? 22 : 13), 0, 7); cx.stroke(); }
    cx.fillStyle = `rgba(${rgb},.28)`; cx.beginPath(); cx.arc(x, y, r + 3.5, 0, 7); cx.fill();
    cx.fillStyle = '#fff'; cx.beginPath(); cx.arc(x, y, r, 0, 7); cx.fill();
    spots.push({ c, x, y, r, on });
  }
  for (const { c, x, y, r, on } of [...spots].sort((a, b) => b.on - a.on)) {
    if (chosen && !on) continue;
    cx.font = `600 ${on ? 17 : 13}px Geist,sans-serif`;
    const w = cx.measureText(c).width, hits = b => boxes.some(o => b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1])
      || spots.some(o => o.c !== c && o.x + o.r > b[0] && o.x - o.r < b[2] && o.y + o.r > b[1] && o.y - o.r < b[3]);
    const sides = [x + r + 6, x - r - 6 - w].map(l => [l, y - 9, l + w, y + 9]), b = sides.find(b => !hits(b)) || (on && sides[0]);
    if (b) { boxes.push(b); cx.lineWidth = 4; cx.strokeStyle = 'rgba(4,8,12,.8)'; cx.strokeText(c, b[0], y + 5); cx.fillStyle = '#fff'; cx.fillText(c, b[0], y + 5); }
  }
};
// Full speed while something moves, about 30 frames a second for the idle glow, and nothing at all with reduced motion.
const loop = now => {
  requestAnimationFrame(loop); if (!W || filming) return;
  const live = anim || tour || now - moving < 250 || now - born < 1800;
  // slow device: if frames keep taking over 32 ms while moving, draw the Earth at a lower resolution
  if (live && now - lastDraw < 250) { pace += (now - lastDraw - pace) * .06; if (pace > 32 && detail > .5) { detail -= .17; pace = 16; } }
  const resting = still.matches || now - touched > 9e4; // after 90 s untouched the glow rests, to save battery
  if (dirty || live || !resting && now - lastDraw > 30) { dirty = false; lastDraw = now; draw(now); }
};
let pace = 16, detail = 1;
for (const t of ['pointerdown', 'pointermove', 'keydown']) addEventListener(t, () => { touched = performance.now(); }, { passive: true });
const flyTo = (to, ms = 1300) => {
  bake(); cancelAnimationFrame(anim); anim = null; if (still.matches) ms = 0;
  const from = { ...view }, turn = d3.geoInterpolate([from.lon, from.lat], [to.lon, to.lat]), t0 = performance.now();
  const step = now => {
    const t = ms ? Math.min(1, Math.max(0, (now - t0) / ms)) : 1, e = d3.easeCubicInOut(t);
    [view.lon, view.lat] = turn(e); view.k = from.k * Math.pow(to.k / from.k, e); anim = t < 1 ? requestAnimationFrame(step) : null; calm = performance.now() + 1500; paint();
  };
  anim = requestAnimationFrame(step);
};
const fitView = list => {
  const pts = (list || inView()).flatMap(f => [f.a, f.b]).filter(Boolean).map(a => a.ll); if (!pts.length) return null;
  const v = [0, 0, 0]; for (const p of new Map(pts.map(p => [p.join(), p])).values()) vec(p).forEach((n, i) => v[i] += n);
  const c = [Math.atan2(v[0], v[2]) / RAD, Math.atan2(v[1], Math.hypot(v[0], v[2])) / RAD], far = d3.max(pts, p => d3.geoDistance(p, c));
  return { lon: c[0], lat: Math.max(-55, Math.min(list ? 60 : 38, c[1])), k: view.flat && far > 1 ? 1 : Math.max(1, Math.min(4.2, .72 / Math.sin(Math.min(1.5, Math.max(.05, far))))) };
};
const fit = (list, ms) => { const v = fitView(list); if (v) flyTo(v, ms); };
const halt = () => { stopTour(); cancelAnimationFrame(anim); anim = null; };
const zoom = f => { halt(); view.k = Math.max(.7, Math.min(24, view.k * f)); stir(); };
const pan = (dx, dy) => { const d = 1 / RAD / proj.scale(); bake(); view.lon = ((view.lon - dx * d + 540) % 360) - 180; view.lat = Math.max(-85, Math.min(85, view.lat + dy * d)); stir(); };
const fingers = new Map(); let drift = 0, gap = 0, fling = [0, 0], flingAt = 0;
const spread = () => { const [a, b] = [...fingers.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
cv.addEventListener('pointerdown', e => { cv.setPointerCapture(e.pointerId); fingers.set(e.pointerId, { x: e.offsetX, y: e.offsetY }); fling = [0, 0]; bake(); if (fingers.size === 1) drift = 0; else { gap = spread(); drift = 99; } });
cv.addEventListener('pointermove', e => {
  const p = fingers.get(e.pointerId); if (!p || !proj) return;
  const dx = e.offsetX - p.x, dy = e.offsetY - p.y; p.x = e.offsetX; p.y = e.offsetY; drift += Math.abs(dx) + Math.abs(dy); if (drift < 5) return;
  if (fingers.size === 1) { halt(); pan(dx, dy); fling = [fling[0] * .6 + dx * .4, fling[1] * .6 + dy * .4]; flingAt = performance.now(); }
  else if (fingers.size === 2) { const g = spread(); if (gap) zoom(g / gap); gap = g; pan(dx / 2, dy / 2); }
});
const coast = () => { // the globe keeps spinning for a moment after a flick
  if (fingers.size || anim || tour || Math.hypot(...fling) < .25) return; pan(...fling); fling = fling.map(n => n * .94); requestAnimationFrame(coast);
};
const lift = e => {
  if (!fingers.delete(e.pointerId) || e.type === 'pointercancel') return;
  if (drift > 6) { if (!fingers.size && !still.matches && performance.now() - flingAt < 60) coast(); return; }
  const hit = spots.map(s => ({ ...s, d: Math.hypot(s.x - e.offsetX, s.y - e.offsetY) })).filter(s => s.d < 24).sort((a, b) => a.d - b.d)[0];
  if (tour) return stopTour();
  sel = null; port = hit && port !== hit.c ? hit.c : null; render();
};
cv.addEventListener('pointerup', lift); cv.addEventListener('pointercancel', lift);
cv.addEventListener('wheel', e => { e.preventDefault(); zoom(Math.exp(-e.deltaY * (e.ctrlKey ? .01 : .0016))); }, { passive: false });
cv.addEventListener('keydown', e => {
  const m = { ArrowLeft: [40, 0], ArrowRight: [-40, 0], ArrowUp: [0, 40], ArrowDown: [0, -40] }[e.key];
  if (m) pan(...m); else if (e.key === '+' || e.key === '=') zoom(1.3); else if (e.key === '-') zoom(1 / 1.3); else return;
  e.preventDefault();
});
// The globe is centred in whatever part of the screen the list leaves free.
const measure = () => {
  const r = cv.getBoundingClientRect(); W = r.width; H = r.height; if (!W) return;
  const d = Math.min(2, devicePixelRatio || 1);
  if (cv.width !== Math.round(W * d) || cv.height !== Math.round(H * d)) { dpr = d; cv.width = Math.round(W * d); cv.height = Math.round(H * d); cx.setTransform(d, 0, 0, d, 0, 0); }
  if (phone()) { const free = H - Math.min(H * .56, SHEET[sheet](H)), y0 = 74, y1 = free - 62; C = { w: W, h: Math.max(150, y1 - y0) * 1.16, x: W / 2, y: (y0 + y1) / 2 }; }
  else C = { w: W - 438, h: H, x: (W - 438) / 2, y: H / 2 - 6 };
  paint();
};
const sizer = new ResizeObserver(measure);
const SHEET = { low: () => 92, mid: h => Math.round(h * .5), high: h => Math.round(h * .9) }; let sheet = 'mid';
const setSheet = s => { sheet = s; document.documentElement.dataset.sheet = s; document.documentElement.style.setProperty('--sheet', SHEET[s](innerHeight) + 'px'); measure(); };
{
  const g = $('grip'), p = $('panel'); let y0 = null, h0 = 0, far = 0;
  g.addEventListener('pointerdown', e => { y0 = e.clientY; h0 = p.offsetHeight; far = 0; g.setPointerCapture(e.pointerId); p.classList.add('drag'); });
  g.addEventListener('pointermove', e => { if (y0 === null) return; far = e.clientY - y0; document.documentElement.style.setProperty('--sheet', Math.max(92, Math.min(innerHeight * .92, h0 - far)) + 'px'); });
  const end = () => { if (y0 === null) return; y0 = null; p.classList.remove('drag'); if (Math.abs(far) < 6) return; const h = p.offsetHeight, near = Object.keys(SHEET).sort((a, b) => Math.abs(SHEET[a](innerHeight) - h) - Math.abs(SHEET[b](innerHeight) - h))[0]; const names = Object.keys(SHEET), i = names.indexOf(sheet); setSheet(near !== sheet ? near : Math.abs(far) > 40 ? names[Math.max(0, Math.min(2, i + (far < 0 ? 1 : -1)))] : sheet); };
  g.addEventListener('pointerup', end); g.addEventListener('pointercancel', end);
  g.addEventListener('click', () => { if (Math.abs(far) < 6) setSheet({ low: 'mid', mid: 'high', high: 'low' }[sheet]); far = 0; });
  addEventListener('resize', () => setSheet(sheet));
}
// Land, visited countries and borders as one picture for the shader: red, green and blue.
const maskCv = document.createElement('canvas'); let maskKey = '';
const drawMask = () => {
  if (!earth || !low) return; const world = high || low, key = [...been].sort().join() + !!high; if (key === maskKey) return; maskKey = key;
  maskCv.width = 2048; maskCv.height = 1024; const m = maskCv.getContext('2d'), path = d3.geoPath(d3.geoEquirectangular().scale(2048 / (2 * Math.PI)).translate([1024, 512]), m);
  m.fillStyle = '#000'; m.fillRect(0, 0, 2048, 1024); m.globalCompositeOperation = 'lighter';
  m.fillStyle = '#f00'; m.beginPath(); path(world.land); m.fill();
  m.fillStyle = '#0f0'; m.beginPath(); for (const c of world.list) if (been.has(c.properties.name)) path(c); m.fill();
  m.strokeStyle = '#00f'; m.lineWidth = 1.1; m.beginPath(); path(world.edges); m.stroke();
  earth.mask(maskCv); paint();
};
const setLook = l => { look = l; view.flat = l === 'flat'; for (const b of $('looks').children) b.setAttribute('aria-pressed', b.dataset.look === l); paint(); };

// ---------- replay ----------
const stopTour = () => { if (!tour) return; cancelAnimationFrame(tour.raf); tour = null; $('play').lastElementChild.textContent = 'Replay'; $('play').classList.remove('on'); $('caption').hidden = true; bake(); roll(milesNow); paint(); };
const startTour = () => {
  const list = inView().filter(f => flown(f) && f.a && f.b).sort(order); if (!list.length) return toast('No flown routes to replay here.');
  bake(); cancelAnimationFrame(anim); anim = null; sel = null; if (phone()) setSheet('low'); render();
  tour = { list, i: 0, t: 0, now: list[0], total: 0, last: performance.now() };
  $('play').lastElementChild.textContent = 'Stop'; $('play').classList.add('on'); $('caption').hidden = false; $('caption').style.left = C.x + 'px'; 
  const say = () => { const f = tour.now; $('miles').innerHTML = big(tour.total); $('caption').innerHTML = `${esc(city(f.from))} to ${esc(city(f.to))}<small>${day(f.date, { month: 'short', day: 'numeric', year: 'numeric' })}, ${dist(tour.total + f.mi)} so far</small>`; };
  say();
  const tick = now => {
    if (!tour) return;
    const dt = Math.min(60, now - tour.last), f = tour.now; tour.last = now;
    tour.t += still.matches ? dt / 700 : dt / (350 + Math.min(1300, f.mi * .2));
    if (still.matches) { [view.lon, view.lat] = d3.geoInterpolate(f.a.ll, f.b.ll)(.5); if (tour.t < 1) tour.t = Math.min(tour.t, .99); }
    else { const p = d3.geoInterpolate(f.a.ll, f.b.ll)(Math.min(1, tour.t)), g = d3.geoInterpolate([view.lon, view.lat], p)(1 - Math.exp(-dt / 260)); view.lon = g[0]; view.lat = g[1]; }
    if (tour.t >= 1) {
      tour.total += f.mi; tour.i++; tour.t = 0; tour.now = tour.list[tour.i];
      if (!tour.now) { const done = tour.total, n = tour.i; stopTour(); if (phone()) setSheet('mid'); fit(); return toast(`${n} flights, ${dist(done)}`); }
      say();
    }
    // closer in for short hops, further out for long ones
    if (!view.flat && tour.now) { const want = Math.max(1.05, Math.min(3, 1.5 / Math.sqrt(Math.max(.2, tour.now.mi / 2400)))); view.k += (want - view.k) * (1 - Math.exp(-dt / 900)); }
    paint(); tour.raf = requestAnimationFrame(tick);
  };
  tour.raf = requestAnimationFrame(tick);
};

// ---------- panel ----------
// Flights on one day run in the order they connect. Known departure times always win; the rest are placed so that
// each flight leaves from where the last one landed, starting from where the day before ended.
const connect = list => {
  const byTime = (a, b) => a.date.localeCompare(b.date) || (a.time || '99').localeCompare(b.time || '99'); let at = '', n = 0;
  for (const [, day] of d3.groups(list.slice().sort(byTime), f => f.date)) {
    let best = day, top = -1;
    const go = (done, left, score) => {
      if (!left.length) { if (score > top) { top = score; best = done; } return; }
      left.forEach((f, i) => { if (!f.time || !left.some(x => x.time && x.time < f.time)) go([...done, f], left.filter((_, j) => j !== i), score + (f.from === (done.at(-1)?.to ?? at) ? 1 : 0)); });
    };
    if (day.length > 1 && day.length < 7) go([], day, 0);
    for (const f of best) f.seq = n++; at = best.at(-1).to;
  }
  return list;
};
const order = (a, b) => a.date.localeCompare(b.date) || a.seq - b.seq;
const PLANE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2c-1 0-1.6 1-1.6 2.6V9L2 14v2l8.4-2.600V19L8 20.800V22l4-1 4 1v-1.200L13.600 19v-5.600L22 16v-2l-8.400-5V4.600C13.600 3 13 2 12 2z"/></svg>';
const card = f => {
  const open = f.id === sel, name = [f.airline, f.number].filter(Boolean).join(' ') || 'Airline not known';
  return `<div class="f${open ? ' sel' : ''}${flown(f) ? '' : ' ahead'}"><button type="button" data-f="${esc(f.id)}" aria-expanded="${open}">
    <span class="leg"><span>${esc(f.from || '?')}</span><i>${PLANE}</i><span>${esc(f.to || '?')}</span></span>
    <span class="ends"><span>${esc(city(f.from))}</span><span>${esc(city(f.to))}</span></span>
    <span class="meta"><span>${mark(f)}${day(f.date, { month: 'short', day: 'numeric' })}, ${esc(name)}</span><span>${f.mi ? dist(f.mi) : ''}</span></span></button>
    ${open ? `<div class="more"><p>${[day(f.date, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }), f.time && 'Scheduled ' + f.time.replace('-', ' to ') + ' local', f.operator && 'Operated by ' + f.operator, f.note].filter(Boolean).map(esc).join('<br>')}</p>
      ${guest ? canFly(f) ? `<div class="row"><button type="button" data-fly="${esc(f.id)}">Fly it yourself</button></div>` : '' : `${f.check && flown(f) ? '<p>This one is marked for checking. Did you take it?</p>' : ''}
      <div class="row">${f.check && flown(f) ? `<button type="button" class="go" data-took="${esc(f.id)}">I took it</button>` : ''}${canFly(f) ? `<button type="button" data-fly="${esc(f.id)}">Fly it yourself</button>` : ''}<button type="button" data-edit="${esc(f.id)}">Edit</button><button type="button" data-del="${esc(f.id)}">Delete</button></div>`}</div>` : ''}</div>`;
};
const bars = (rows, fmt, go) => { const top = Math.max(1, ...rows.map(r => r[1])); return rows.map(([k, v, code]) => `<${go ? `button type="button" data-port="${esc(code)}"` : 'div'} class="b"><span>${esc(k)}</span><em>${fmt(v)}</em><i style="width:${v / top * 100}%"></i></${go ? 'button' : 'div'}>`).join(''); };
const tallyUp = (list, keys) => { const m = new Map(); for (const f of list) for (const k of keys(f)) if (k) m.set(k, (m.get(k) || 0) + 1); return [...m].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])); };
const flightsHTML = () => {
  const q = query.trim().toLowerCase(), hit = f => !q || [f.from, f.to, city(f.from), city(f.to), f.a && region.of(f.a.cc), f.b && region.of(f.b.cc), f.airline, f.operator, f.number, f.date, f.note].join(' ').toLowerCase().includes(q);
  const list = inView().filter(hit), next = list.filter(f => !flown(f)).sort(order), past = list.filter(flown).sort((a, b) => order(b, a));
  if (!list.length) return `<div class="empty">${flights.length ? 'No flights match. Clear the search or pick another year.' : 'No flights yet. Add your first one and watch it appear on the globe.<div class="row"><button type="button" class="go" data-do="add">Add a flight</button><button type="button" data-do="import">Import CSV</button><button type="button" data-do="sample">See a sample</button></div>'}</div>`;
  const group = (t, l) => `<h2>${esc(t)}<span>${l.length} ${l.length === 1 ? 'flight' : 'flights'}, ${dist(d3.sum(l, f => f.mi))}</span></h2>${l.map(card).join('')}`;
  return (next.length ? group('Upcoming', next) : '') + d3.groups(past, f => f.date.slice(0, 4)).map(([y, l]) => group(y, l)).join('');
};
const statsHTML = () => {
  const l = inView().filter(flown), known = l.filter(f => f.mi), mi = d3.sum(l, f => f.mi);
  if (!l.length) return '<p class="empty">No flown flights here yet.</p>';
  const ports = tallyUp(l, f => [A(f.from) && f.from, A(f.to) && f.to]), lands = [...new Set(ports.map(p => A(p[0]).cc))].map(c => region.of(c)).sort();
  const routes_ = tallyUp(known, f => [[f.from, f.to].sort().join(' – ')]), hours = Math.round(d3.sum(known, f => f.mi / 500 + .6));
  const span = d3.sort(known, f => -f.mi), lost = l.length - known.length, MOON = 238855;
  const leg = (t, f) => `<div class="c"><h3>${t}</h3><div class="leg"><span>${esc(f.from)}</span><i>${PLANE}</i><span>${esc(f.to)}</span></div><p class="ends" style="margin-top:6px"><span>${dist(f.mi)}</span><span>${f.date.slice(0, 4)}</span></p></div>`;
  return `<div class="grid"><div class="c all hero"><h3>Distance flown</h3><div class="big">${dist(mi)}</div><div class="moon"><i style="width:${Math.min(100, mi / MOON * 100)}%"></i></div><p>${mi < MOON ? Math.round(mi / MOON * 100) + '% of the way to the Moon' : (mi / MOON).toFixed(1) + ' trips to the Moon'}, or ${(mi / AROUND).toFixed(1)} times around the Earth</p></div>
    ${[[l.length, 'Flights'], ['~' + hours.toLocaleString('en-US'), 'Hours in the air'], [ports.length, 'Airports'], [lands.length, 'Countries']].map(([n, t]) => `<div class="c"><h3>${t}</h3><div class="big">${n}</div></div>`).join('')}
    ${known.length ? leg('Longest', span[0]) + leg('Shortest', span.at(-1)) : ''}
    <div class="c all"><h3>Most used airports</h3>${bars(ports.slice(0, 8).map(([c, n]) => [`${c} ${city(c)}`, n, c]), n => n, true)}</div>
    <div class="c all"><h3>Airlines</h3>${bars(tallyUp(l, f => [f.airline]).slice(0, 10), n => n)}</div>
    <div class="c all"><h3>Most flown routes</h3>${bars(routes_.slice(0, 6), n => n)}</div>
    <div class="c all"><h3>Countries</h3><div class="tags">${lands.map(c => `<span>${esc(c)}</span>`).join('')}</div></div></div>
    <p class="foot">Distances are great circle routes between airports, and hours are estimated from them. Countries include connections.${lost ? ` ${lost} ${lost === 1 ? 'flight has' : 'flights have'} a missing airport, so ${lost === 1 ? 'its' : 'their'} distance isn’t counted.` : ''}</p>
    <div class="row"><button type="button" id="unit">Show ${km ? 'miles' : 'kilometers'}</button><button type="button" id="csv">Download CSV</button></div>`;
};
// the headline number rolls to its new value
let milesNow = 0, rolling = 0;
const big = m => dist(m).replace(/ (\w+)$/, '<small>$1</small>');
const roll = to => {
  cancelAnimationFrame(rolling); const from = milesNow, t0 = performance.now(); milesNow = to; if (still.matches || from === to) { $('miles').innerHTML = big(to); return; }
  const step = now => { const t = Math.min(1, Math.max(0, (now - t0) / 1100)); $('miles').innerHTML = big(from + (to - from) * d3.easeCubicOut(t)); if (t < 1) rolling = requestAnimationFrame(step); }; rolling = requestAnimationFrame(step);
};
const render = () => {
  if (!loaded) return;
  const past = flights.filter(f => byYear(f) && flown(f)), used = new Set(past.flatMap(f => [A(f.from), A(f.to)]).filter(Boolean));
  $('tally').textContent = past.length ? `${past.length} ${past.length === 1 ? 'flight' : 'flights'}, ${used.size} airports, ${new Set([...used].map(a => a.cc)).size} countries` : flights.length ? 'Nothing flown in this view' : 'Your map is ready for its first flight';
  if (!tour) roll(d3.sum(past, f => f.mi));
  if (low) been = new Set([...used].map(a => low.where(a.ll)).filter(Boolean));
  drawMask();
  const ys = [...new Set(flights.map(f => f.date.slice(0, 4)))].sort().reverse(), left = $('years').scrollLeft;
  const sums = d3.rollup(flights, v => [d3.sum(v.filter(flown), f => f.mi), d3.sum(v, f => f.mi)], f => f.date.slice(0, 4)), most = d3.max([...sums.values()], v => Math.max(...v)) || 1;
  const yb = (id, on, text, y, v, ahead) => `<button type="button" id="${id}" aria-pressed="${on}" data-y="${y}" class="${ahead ? 'ahead' : ''}" ${y === 'all' ? '' : `aria-label="${y}, ${dist(v)}"`}><i style="height:${4 + v / most * 42}px"></i>${text}</button>`;
  $('years').innerHTML = yb('y-all', year === 'all', 'All', 'all', most, false) + ys.map(y => { const [a, b] = sums.get(y); return yb('y-' + y, year === y, y, y, a || b, !a); }).join('');
  $('years').scrollLeft = left;
  for (const b of $('tabs').children) b.setAttribute('aria-pressed', b.dataset.tab === tab);
  $('find').hidden = tab !== 'flights' || !flights.length; $('years').hidden = !flights.length;
  const todo = flights.filter(f => f.check && flown(f)).length, n = $('note'); n.hidden = !(demo || port || unsure || todo && tab === 'flights');
  n.innerHTML = port ? `<span>${esc(port)}, ${esc(A(port)?.name || city(port))}</span><button type="button" id="clear">Clear</button>`
    : demo ? `<span>${guest ? 'Flights shared with you' : 'These are sample flights'}</span><button type="button" id="real">${guest ? 'Open mine' : 'Start my own'}</button>`
    : unsure ? `<span>Showing ${todo} to check</span><button type="button" id="clear">Show all</button>` : `<span>${todo} ${todo === 1 ? 'flight needs' : 'flights need'} a quick check</span><button type="button" id="check">Review</button>`;
  const b = $('body'), top = b.scrollTop, focus = document.activeElement?.closest?.('#body [data-f]')?.dataset.f;
  b.innerHTML = tab === 'flights' ? flightsHTML() : tab === 'fly' ? flyHTML() : statsHTML(); b.scrollTop = top;
  if (focus) [...b.querySelectorAll('[data-f]')].find(e => e.dataset.f === focus)?.focus({ preventScroll: true });
  paint();
};
let toastTimer;
const toast = (text, act, fn) => { const t = $('toast'); t.textContent = text; if (act) { const b = document.createElement('button'); b.type = 'button'; b.textContent = act; b.onclick = () => { t.hidden = true; fn(); }; t.append(b); } t.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => t.hidden = true, act ? 9000 : 4000); };

// ---------- saving ----------
const FIELDS = ['date', 'airline', 'operator', 'number', 'from', 'to', 'time', 'note', 'check'];
const plain = f => Object.fromEntries(FIELDS.map(k => [k, f[k] ?? (k === 'check' ? false : '')]));
const db = makeStore(); let demo = false, turn = 0;
const problem = e => e?.name === 'QuotaExceededError' ? 'This browser is out of space, so that did not save.' : /limit reached/i.test(e?.message) ? 'You have reached the limit of 5,000 flights.' : 'That did not save. Check your connection and try again.';
const show = list => { flights = connect(list.map(f => ({ ...plain({}), ...f })).filter(f => /^\d{4}-\d\d-\d\d$/.test(f.date)).map(enrich)); if (sel && !flights.some(f => f.id === sel)) sel = null; if (year !== 'all' && !flights.some(byYear)) year = 'all'; loaded = true; render(); };
// Each load remembers its turn, so a slow answer for an earlier account never replaces a newer one.
const refresh = async arrive => {
  const mine = ++turn; let list;
  try { list = await db.load(); } catch (e) { console.error(e); if (mine === turn && !loaded) $('tally').textContent = 'Your flights could not be loaded. Reload to try again.'; return; }
  if (mine !== turn || demo) return; show(list); if (!arrive) return;
  if (flights.length) { born = performance.now(); fit(null, 2200); } else flyTo({ lon: -40, lat: 24, k: 1 }, 2200);
};
const write = async fn => { try { turn++; await fn(); return true; } catch (e) { console.error(e); toast(problem(e)); return false; } };
const put = async f => {
  const real = demo ? [] : flights; if (!await write(() => db.put({ ...plain(f), id: f.id }))) return false;
  demo = false; show([...real.filter(x => x.id !== f.id), f]); refresh(); return true;
};
const remove = async f => {
  if (demo) { show(flights.filter(x => x.id !== f.id)); return; }
  if (await write(() => db.remove(f.id))) { sel = null; show(flights.filter(x => x.id !== f.id)); toast('Flight deleted', 'Undo', () => put(f)); }
};
// Made-up trips for people who want to look around first. They are never saved.
const SAMPLE = [['2024-03-09', 'United', 'UA901', 'SFO', 'LHR'], ['2024-03-17', 'British Airways', 'BA285', 'LHR', 'SFO'], ['2024-07-02', 'Delta', 'DL422', 'JFK', 'LAX'], ['2024-10-11', 'Japan Airlines', 'JL1', 'SFO', 'HND'], ['2024-10-20', 'Singapore Airlines', 'SQ637', 'NRT', 'SIN'], ['2024-10-28', 'Qantas', 'QF2', 'SIN', 'SYD'], ['2024-11-09', 'Qantas', 'QF11', 'SYD', 'LAX'], ['2025-02-14', 'Air France', 'AF83', 'SFO', 'CDG'], ['2025-02-20', 'Air France', 'AF1204', 'CDG', 'FCO'], ['2025-02-27', 'Emirates', 'EK98', 'FCO', 'DXB'], ['2025-03-03', 'Emirates', 'EK763', 'DXB', 'JNB'], ['2025-03-12', 'Emirates', 'EK764', 'JNB', 'DXB'], ['2025-06-21', 'LATAM', 'LA505', 'MIA', 'SCL'], ['2025-07-01', 'LATAM', 'LA704', 'SCL', 'MAD'], ['2025-09-05', 'Icelandair', 'FI614', 'JFK', 'KEF']].map((r, i) => ({ id: 'sample-' + i, date: r[0], airline: r[1], number: r[2], from: r[3], to: r[4] }));

// ---------- form ----------
const FORM = ['date', 'number', 'from', 'to', 'airline', 'note'], fold = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const search = q => {
  q = fold(q.trim()); if (q.length < 2) return [];
  const out = []; for (const a of airports.values()) { const c = fold(a.city), i = a.code.toLowerCase() === q ? 0 : c.startsWith(q) ? 1 : fold(a.name).includes(q) ? 2 : 9; if (i < 9) out.push([i - (flights.some(f => f.from === a.code || f.to === a.code) ? .5 : 0) - (a.big ? .4 : 0), a]); }
  return out.sort((x, y) => x[0] - y[0]).slice(0, 5).map(x => x[1]);
};
// Only a bare code or the exact text a suggestion fills in counts, so "New York" is never read as the code NEW.
const resolve = v => { v = v.trim(); const c = v.slice(0, 3).toUpperCase(); return A(c) && (v.length === 3 || v === `${c} ${city(c)}`) ? c : ''; };
const openForm = (f, vals) => {
  editing = f?.id || null; $('dlgt').textContent = f ? 'Edit flight' : 'Add a flight'; $('next').hidden = !!f; $('ferr').textContent = '';
  for (const k of FORM) { const v = (vals || f || {})[k] || ''; $('f-' + k).value = (k === 'from' || k === 'to') && A(v) ? `${v} ${city(v)}` : v; }
  $('s-from').innerHTML = $('s-to').innerHTML = ''; if (!$('dlg').open) $('dlg').showModal();
};
for (const [k, id, go] of [['from', 'f-from', 'f-to'], ['to', 'f-to', 'f-airline'], ['g-from', 'g-from', 'g-to'], ['g-to', 'g-to', 'g-to']]) {
  $(id).addEventListener('input', e => { $('s-' + k).innerHTML = resolve(e.target.value) && e.target.value.trim().length > 3 ? '' : search(e.target.value).map(a => `<button type="button" data-c="${esc(a.code)}">${esc(a.code)} ${esc(a.city || a.name)}, ${esc(a.cc)}</button>`).join(''); });
  $('s-' + k).addEventListener('click', e => { const c = e.target.closest('button')?.dataset.c; if (!c) return; $(id).value = `${c} ${city(c)}`; $('s-' + k).innerHTML = ''; $(go).focus(); });
}
$('f-number').addEventListener('change', e => { const v = e.target.value = e.target.value.toUpperCase().replace(/\s+/g, ''), a = AIRLINES[v.slice(0, 2)]; if (a && !$('f-airline').value) $('f-airline').value = a; });
const submit = async again => {
  const v = Object.fromEntries(FORM.map(k => [k, $('f-' + k).value.trim()])), old = flights.find(f => f.id === editing);
  for (const k of ['from', 'to']) v[k] = resolve(v[k]);
  const bad = !/^\d{4}-\d\d-\d\d$/.test(v.date) ? 'Pick the date of the flight.' : !v.from ? 'Choose a departure airport from the list.' : !v.to ? 'Choose an arrival airport from the list.' : v.from === v.to ? 'The two airports are the same.' : '';
  $('ferr').textContent = bad; if (bad) return;
  const clash = !editing && !demo && flights.some(f => f.date === v.date && f.from === v.from && f.to === v.to);
  if (clash) { $('ferr').textContent = 'You already have this route on that day.'; return; }
  const changed = old && (old.number !== v.number || old.date !== v.date || old.from !== v.from || old.to !== v.to);
  const f = { ...(old ? plain(old) : {}), ...(changed ? { time: '', operator: '' } : {}), ...v, id: editing || `${v.date}-${v.from}${v.to}-${Math.random().toString(36).slice(2, 7)}` };
  if (!old) f.check = false;
  $('save').disabled = $('next').disabled = true; const ok = await put(f); $('save').disabled = $('next').disabled = false;
  if (!ok) { $('ferr').textContent = 'Not saved. Your entries are still here.'; return; }
  if (again) { openForm(null, { date: v.date, from: v.to }); $('f-number').focus(); return toast('Saved. Now the next leg.'); }
  $('dlg').close(); year = 'all'; port = null; unsure = false; sel = f.id; tab = 'flights'; render(); const r = enrich(f); if (r.mi) fit([r]);
};
$('form').addEventListener('submit', e => { e.preventDefault(); submit(false); });
$('next').addEventListener('click', () => submit(true));
$('cancel').addEventListener('click', () => $('dlg').close());

// ---------- events ----------
$('add').addEventListener('click', () => openForm(null, { date: today() }));
$('tabs').addEventListener('click', e => { const t = e.target.dataset.tab; if (t) { tab = t; render(); $('body').scrollTop = 0; } });
$('years').addEventListener('click', e => { const y = e.target.closest('button')?.dataset.y; if (!y) return; stopTour(); year = y; sel = port = null; born = performance.now(); render(); $('body').scrollTop = 0; fit(); });
$('note').addEventListener('click', e => { if (e.target.id === 'real') { if (guest) { location.replace(location.pathname); return; } demo = false; sel = port = null; flights = []; refresh(true); return; }
  if (e.target.id === 'clear') port = null, unsure = false; else if (e.target.id === 'check') unsure = true, year = 'all'; else return; sel = null; render(); $('body').scrollTop = 0; });
$('q').addEventListener('input', e => { query = e.target.value; render(); });
$('body').addEventListener('click', async e => {
  const b = e.target.closest('button'); if (!b) return; const d = b.dataset, get = i => flights.find(f => f.id === i);
  if (d.f) { stopTour(); sel = sel === d.f ? null : d.f; render(); const f = get(sel); if (phone() && sheet === 'high') setSheet('mid'); if (f?.mi) fit([f]); else if (!sel) bake(); }
  else if (d.fly) takeOff(get(d.fly));
  else if (d.do === 'today') takeOff(todays()); else if (d.do === 'any') { $('anyerr').textContent = ''; $('any').showModal(); }
  else if (d.edit) openForm(get(d.edit));
  else if (d.del) remove(get(d.del));
  else if (d.took) { b.disabled = true; if (await put({ ...get(d.took), check: false })) toast('Marked as flown'); else b.disabled = false; }
  else if (d.port) { stopTour(); port = d.port; sel = null; render(); $('body').scrollTop = 0; fit(); }
  else if (b.id === 'unit') { km = !km; store.set('unit', km ? 'km' : 'mi'); render(); }
  else if (b.id === 'csv') saveCSV();
  else if (d.do === 'add') $('add').click(); else if (d.do === 'import') $('file').click();
  else if (d.do === 'sample') { demo = true; turn++; show(SAMPLE); born = performance.now(); fit(null, 1800); }
});
$('play').addEventListener('click', () => { if (!tour) return startTour(); stopTour(); if (phone()) setSheet('mid'); fit(); });
$('fit').addEventListener('click', () => { stopTour(); fit(); });
$('looks').addEventListener('click', e => { const l = e.target.dataset.look; if (!l) return; bake(); store.set('view', l); setLook(l); if (l === 'flat' || view.k > 7) fit(); });
$('zin').addEventListener('click', () => zoom(1.4)); $('zout').addEventListener('click', () => zoom(1 / 1.4));
$('tabs').addEventListener('click', () => { if (phone() && sheet === 'low') setSheet('mid'); });

// ---------- account and data ----------
const saveCSV = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([CSV.write(flights.slice().sort(order))], { type: 'text/csv' })); a.download = 'flightsy.csv'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); };
const drawMe = () => {
  const u = db.user; $('acct').classList.toggle('in', !!u); $('gin').hidden = !db.accounts || !!u; $('out').hidden = $('danger').hidden = !u; $('sure').hidden = true; $('meerr').textContent = '';
  $('mewho').textContent = u ? `Signed in as ${u.email}. Your flights sync to every device you sign in on.` : db.accounts ? 'Your flights are saved in this browser only. Sign in to keep them safe and see them on every device.' : 'Your flights are saved in this browser only. Download a CSV to back them up or move them to another device.';
};
const trying = async (btn, fn) => { btn.disabled = true; $('meerr').textContent = ''; try { await fn(); } catch (e) { console.error(e); $('meerr').textContent = 'That did not work. Check your connection and try again.'; } btn.disabled = false; };
$('acct').addEventListener('click', () => { drawMe(); $('me').showModal(); });
$('meclose').addEventListener('click', () => $('me').close());
$('gin').addEventListener('click', e => trying(e.currentTarget, db.google));
$('out').addEventListener('click', e => trying(e.currentTarget, async () => { await db.signOut(); $('me').close(); }));
$('kill').addEventListener('click', () => { $('sure').hidden = false; $('kill2').focus(); });
$('kill2').addEventListener('click', e => trying(e.currentTarget, async () => { await db.deleteAccount(); $('me').close(); toast('Your account and flights are deleted'); }));
$('exp').addEventListener('click', saveCSV);
$('imp').addEventListener('click', () => $('file').click());
$('file').addEventListener('change', async e => {
  const file = e.target.files[0]; e.target.value = ''; if (!file) return; $('me').close();
  try {
    if (file.size > 2e6) throw Error('That file is too large.');
    const { list, bad } = CSV.read(await file.text(), c => !!A(c)), have = new Set(demo ? [] : flights.map(f => [f.date, f.number, f.from, f.to].join()));
    const add = list.filter(f => { const k = [f.date, f.number, f.from, f.to].join(); return !have.has(k) && have.add(k); });
    if (add.length) { turn++; try { await db.putMany(add); } catch (err) { throw Error(problem(err)); } demo = false; year = 'all'; sel = port = null; await refresh(true); }
    const n = (k, w) => `${k} ${w}${k === 1 ? '' : 's'}`, same = list.length - add.length;
    toast([`${n(add.length, 'flight')} added`, same && `${same} already here`, bad.length && `${n(bad.length, 'row')} skipped (line ${bad.slice(0, 5).join(', ')})`].filter(Boolean).join(', '));
  } catch (err) { toast(err.message || 'That file could not be read.'); }
});

// ---------- share ----------
// Videos and pictures are drawn here, on this device, at 1080 by 1920. draw() is borrowed: its size, canvas and
// camera are swapped for one frame and put straight back.
const SW = 360, SH = 640, SX = 3, layer = document.createElement('canvas'), out = $('shot'), og = out.getContext('2d');
let kind = 'video', job = 0, made = {}, link = '';
layer.width = out.width = SW * SX; layer.height = out.height = SH * SX;
const picked = () => { const one = sel && flights.find(f => f.id === sel); return (one ? [one] : inView()).filter(f => flown(f) && f.a && f.b).sort(order); };
const count_ = (n, w) => `${n.toLocaleString('en-US')} ${w}${n === 1 ? '' : 's'}`;
const facts = l => { const a = new Map(l.flatMap(f => [f.a, f.b]).map(p => [p.code, p])); return { mi: d3.sum(l, f => f.mi), airports: a.size, lands: new Set([...a.values()].map(p => p.cc)).size, years: [...new Set([l[0].date.slice(0, 4), l.at(-1).date.slice(0, 4)])].join(' to ') }; };
const shoot = (list, i, t, v, now, words) => {
  const keep = [W, H, dpr, C, cx, tour, sel, detail, { ...view }];
  try {
    W = SW; H = SH; dpr = SX; C = { x: SW / 2, y: 326, w: 155 / (phone() ? .47 : .42), h: SH }; cx = layer.getContext('2d'); cx.setTransform(SX, 0, 0, SX, 0, 0);
    detail = 1; sel = null; tour = { list, i, t, now: list[i] }; Object.assign(view, v); draw(now);
    og.setTransform(1, 0, 0, 1, 0, 0); og.fillStyle = '#080b0e'; og.fillRect(0, 0, out.width, out.height);
    if (earth && !earth.lost) og.drawImage($('earth'), 0, 0, out.width, out.height);
    og.drawImage(layer, 0, 0);
  } finally { [W, H, dpr, C, cx, tour, sel, detail] = keep; Object.assign(view, keep[8]); paint(); }
  og.setTransform(SX, 0, 0, SX, 0, 0); og.textAlign = 'center';
  for (const [y0, y1] of [[190, 0], [470, SH]]) { const g = og.createLinearGradient(0, y0, 0, y1); g.addColorStop(0, '#05070a00'); g.addColorStop(.6, '#05070acc'); og.fillStyle = g; og.fillRect(0, Math.min(y0, y1), SW, Math.abs(y1 - y0)); }
  const say = (text, y, size, weight, color) => { og.font = `${weight} ${size}px Geist,sans-serif`; const wide = og.measureText(text).width; if (wide > 316) og.font = `${weight} ${size * 316 / wide}px Geist,sans-serif`; og.fillStyle = color; og.fillText(text, SW / 2, y); };
  say(words[0], 98, 15, 600, '#8fd3ff'); say(words[1], 145, 48, 600, '#fff'); say(words[2], 508, 21, 600, '#fff'); say(words[3], 530, 15, 500, '#b4bcc4'); say('flightsy', 556, 13, 600, '#8fd3ff');
};
const endWords = (l, s) => l.length === 1 ? [day(l[0].date, { month: 'long', year: 'numeric' }), dist(s.mi), `${city(l[0].from)} to ${city(l[0].to)}`, l[0].airline || ''] : [s.years, dist(s.mi), count_(l.length, 'flight'), `${count_(s.airports, 'airport')}, ${s.lands} ${s.lands === 1 ? 'country' : 'countries'}`];
// On the flat map a tall frame is narrow, so zoom out until every route fits.
const wholeView = l => {
  const v = fitView(l); if (!view.flat) return v;
  const lls = l.flatMap(f => route(f.a, f.b).pts.filter((_, i) => i % 6 === 0).map(q => q.ll));
  for (let i = 0; i < 4; i++) { // centre on the middle of the routes, not on their average
    const p = d3.geoEqualEarth().scale(1).translate([0, 0]).rotate([-v.lon, 0]), xy = lls.map(p), [x0, x1] = d3.extent(xy, q => q[0]), [y0, y1] = d3.extent(xy, q => q[1]);
    v.k = Math.min(3, Math.min(128 / Math.max(.02, -x0, x1), 125 / Math.max(.02, (y1 - y0) / 2)) / (SH / 2.9)); [v.lon, v.lat] = p.invert([i < 3 ? (x0 + x1) / 2 : 0, (y0 + y1) / 2]);
  }
  return v;
};
const still_ = l => shoot(l, l.length, 0, wholeView(l), 4e5, endWords(l, facts(l)));
const script = src => new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => no(Error('load')); document.head.append(s); });
const encoderFor = async () => {
  if (!window.VideoEncoder) return null;
  for (const codec of ['avc1.640028', 'avc1.4d0028', 'avc1.42e028']) { const c = { codec, width: out.width, height: out.height, bitrate: 8e6, framerate: 30 }; try { if ((await VideoEncoder.isConfigSupported(c)).supported) return c; } catch {} }
  return null;
};
const direct = (list, s) => makeCinema({ list, facts: s, earth, shown: $('earth'), og, out, route, look, dist, city, SW, SH, SX, lines: {
  date: day(list[0].date, { month: 'long', year: 'numeric' }),
  brag: s.mi >= AROUND ? `${(s.mi / AROUND).toFixed(1)} times around the Earth` : list.length === 1 ? [list[0].airline, `about ${Math.round(s.mi / 500 + .6)} hours in the air`].filter(Boolean).join(', ') : `${Math.round(s.mi / AROUND * 100)}% of the way around the Earth`,
} });
const film = async (list, id, progress) => {
  const config = await encoderFor(); if (!config) throw Error('unsupported');
  if (!window.Mp4Muxer) await script('vendor/mp4-muxer.js');
  // The flat map has no globe to fly round, so it keeps the simpler video.
  const flat = view.flat || !earth || earth.lost; if (!flat) { if (typeof makeCinema === 'undefined') await script('cinema.js'); await earth.pictures?.catch(() => {}); }
  const s = facts(list), many = list.length > 12, FPS = 30, cinema = flat ? null : direct(list, s), fly = Math.max(4500, Math.min(26000, list.length * 450)), total = Math.round((cinema ? cinema.seconds : (fly + 3500) / 1000) * FPS);
  const cost = list.map(f => Math.sqrt(f.mi + 150)), ends = [...d3.cumsum(cost)].map(c => c / d3.sum(cost) * fly), before = [0, ...d3.cumsum(list, f => f.mi)];
  const muxer = new Mp4Muxer.Muxer({ target: new Mp4Muxer.ArrayBufferTarget(), video: { codec: 'avc', width: out.width, height: out.height, frameRate: FPS }, fastStart: 'in-memory' });
  let broken = null; const enc = new VideoEncoder({ output: (c, m) => muxer.addVideoChunk(c, m), error: e => { broken = e; } }); enc.configure(config);
  const closeness = f => view.flat ? (many ? 1.7 : 2.2) : many ? 1.12 : Math.max(1.05, Math.min(2.4, 1.5 / Math.sqrt(Math.max(.2, f.mi / 2400))));
  const v = { lon: list[0].a.ll[0], lat: list[0].a.ll[1], k: closeness(list[0]) }, last = wholeView(list); let from = null, turn;
  try {
    for (let n = 0; n < total; n++) {
      const ms = n * 1000 / FPS;
      if (cinema) cinema.frame(n, FPS);
      else if (ms < fly) {
        const i = Math.min(list.length - 1, ends.findIndex(e => ms < e)), f = list[i], a = i ? ends[i - 1] : 0, t = d3.easeSinInOut((ms - a) / (ends[i] - a));
        const g = d3.geoInterpolate([v.lon, v.lat], d3.geoInterpolate(f.a.ll, f.b.ll)(t))(1 - Math.exp(-1000 / FPS / (many ? 380 : 320))); v.lon = g[0]; v.lat = Math.max(-60, Math.min(60, g[1])); v.k += (closeness(f) - v.k) * .04;
        shoot(list, i, t, v, 4e5 + ms, [day(f.date, { month: 'long', year: 'numeric' }), dist(before[i] + f.mi * t), `${city(f.from)} to ${city(f.to)}`, many ? `Flight ${i + 1} of ${list.length}` : f.airline || '']);
      } else {
        if (!from) { from = { ...v }; turn = d3.geoInterpolate([v.lon, v.lat], [last.lon, last.lat]); }
        const e = d3.easeCubicInOut(Math.min(1, (ms - fly) / 1300)), g = turn(e);
        shoot(list, list.length, 0, { lon: g[0], lat: g[1], k: from.k * Math.pow(last.k / from.k, e) }, 4e5 + ms, endWords(list, s));
      }
      const frame_ = new VideoFrame(out, { timestamp: Math.round(n * 1e6 / FPS), duration: Math.round(1e6 / FPS) }); enc.encode(frame_, { keyFrame: n % 60 === 0 }); frame_.close();
      do await new Promise(r => setTimeout(r)); while (enc.encodeQueueSize > 4 && !broken && id === job);
      if (broken) throw broken; if (id !== job) return null; progress((n + 1) / total);
    }
    await enc.flush(); muxer.finalize(); return new File([muxer.target.buffer], 'flightsy.mp4', { type: 'video/mp4' });
  } finally { if (enc.state !== 'closed') enc.close(); }
};
// A shared link carries the flights inside itself, after the #, which browsers never send to a server.
const b64 = { to: u => btoa(Array.from(u, c => String.fromCharCode(c)).join('')).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''), from: s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0)) };
const days = s => Date.parse(s + 'T00:00:00Z') / 864e5;
const pack = async list => {
  if (!window.CompressionStream) return ''; const names = [...new Set(list.map(f => f.airline))]; let at = 0;
  const rows = list.map(f => { const d = days(f.date), r = (d - at).toString(36) + f.from + f.to + names.indexOf(f.airline).toString(36); at = d; return r; });
  const zip = new Response(new Blob([JSON.stringify([names, rows.join()])]).stream().pipeThrough(new CompressionStream('deflate-raw')));
  return new URL('.', document.baseURI).href.replace(/\/$/, '') + '#m=' + b64.to(new Uint8Array(await zip.arrayBuffer()));
};
const unpack = async hash => {
  if (hash.length > 60000) throw Error('too long');
  const reader = new Blob([b64.from(hash.slice(3))]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader(), text = new TextDecoder(); let s = '';
  for (;;) { const { done, value } = await reader.read(); if (done) break; s += text.decode(value, { stream: true }); if (s.length > 3e5) { reader.cancel(); throw Error('too long'); } }
  const [names, rows] = JSON.parse(s); let at = 0;
  const list = String(rows).split(',').slice(0, 5000).map((r, i) => {
    const m = /^(-?[0-9a-z]{1,5})([A-Z]{3})([A-Z]{3})([0-9a-z]{1,3})$/.exec(r); if (!m) throw Error('bad row'); at += parseInt(m[1], 36);
    return { id: 'shared-' + i, date: new Date(at * 864e5).toISOString().slice(0, 10), from: m[2], to: m[3], airline: String(names[parseInt(m[4], 36)] ?? '').slice(0, 80) };
  }).filter(f => A(f.from) && A(f.to) && /^\d{4}-/.test(f.date));
  if (!list.length) throw Error('empty'); return list;
};
const canSend = f => { try { return !!navigator.canShare?.({ files: [f] }); } catch { return false; } };
const drawShare = () => {
  const busy = made.busy, file = kind === 'link' ? null : made[kind], video = kind === 'video' && file;
  for (const b of $('kinds').children) b.setAttribute('aria-pressed', b.dataset.kind === kind);
  $('shot').hidden = !!video; $('clip').hidden = !video; $('bar_').hidden = !busy;
  if (video) { if ($('clip').src !== made.url) $('clip').src = made.url; $('clip').play().catch(() => {}); } else $('clip').pause();
  $('shmake').hidden = kind !== 'video' || !!file || busy; $('shsend').hidden = kind === 'link' ? !link || !navigator.share : !file || !canSend(file); $('shsave').hidden = !file; $('shcopy').hidden = kind !== 'link' || !link;
  $('shcopy').classList.toggle('go', $('shsend').hidden); $('shsave').classList.toggle('go', $('shsend').hidden);
  $('shsay').textContent = made.error || (busy ? 'Making your video. Keep this page open.' : kind === 'video' ? (file ? `Ready, ${(file.size / 1e6).toFixed(0) || 1} MB. Made for stories, chats and texts.` : 'A tall time lapse for Instagram, Snapchat, WhatsApp or Messages.')
    : kind === 'image' ? 'A tall picture for stories and chats.' : link ? 'Opens a globe people can spin. It shows routes, dates and airlines, not flight numbers or notes. Anyone with the link can see it, and it can’t be taken back.' : 'This browser can’t make links. Try an up-to-date Chrome or Safari.');
};
const closeShare = () => { job++; if (made.url) URL.revokeObjectURL(made.url); $('clip').removeAttribute('src'); $('clip').load(); made = {}; filming = false; $('earth').style.visibility = ''; paint(); };
$('share').addEventListener('click', async () => {
  const list = picked(); if (!list.length) return toast(sel ? 'Upcoming flights stay private. Pick one you have taken.' : 'No flown routes to share here.');
  if (!low) return; stopTour(); bake(); const id = ++job, s = facts(list), one = list.length === 1; made = { list }; link = '';
  $('shwhat').textContent = one ? `${city(list[0].from)} to ${city(list[0].to)}, ${dist(s.mi)}` : `${port ? port + ', ' : ''}${s.years}: ${count_(list.length, 'flight')}, ${dist(s.mi)}`;
  await document.fonts?.load('600 48px Geist').catch(() => {}); if (id !== job) return;
  still_(list); $('sh').showModal(); drawShare();
  out.toBlob(b => { if (id === job && b) { made.image = new File([b], 'flightsy.jpg', { type: 'image/jpeg' }); drawShare(); } }, 'image/jpeg', .93);
  const l = await pack(list).catch(() => ''); if (id === job) { link = l; drawShare(); }
});
$('kinds').addEventListener('click', e => { const k = e.target.dataset.kind; if (!k || made.busy) return; kind = k; made.error = ''; drawShare(); });
$('shmake').addEventListener('click', async () => {
  const id = job, list = made.list; made.busy = filming = true; made.error = ''; $('bar_').firstElementChild.style.width = 0; $('earth').style.visibility = 'hidden'; drawShare();
  try { const f = await film(list, id, p => { $('bar_').firstElementChild.style.width = p * 100 + '%'; }); if (id !== job) return; made.video = f; made.url = URL.createObjectURL(f); }
  catch (e) { console.error(e); if (id !== job) return; made.error = e.message === 'unsupported' ? 'This browser can’t make videos. Share the picture, or open flightsy in an up-to-date Chrome or Safari.' : 'The video did not finish. Try again, or share the picture.'; }
  made.busy = filming = false; $('earth').style.visibility = ''; still_(list); drawShare();
});
$('shsend').addEventListener('click', async () => { try { await navigator.share(kind === 'link' ? { url: link } : { files: [made[kind]] }); } catch (e) { if (e.name !== 'AbortError') { made.error = 'Sharing did not open. ' + (kind === 'link' ? 'Copy the link instead.' : 'Save it, then share it from your photos or files.'); drawShare(); } } });
$('shsave').addEventListener('click', () => { const a = document.createElement('a'), f = made[kind]; a.href = URL.createObjectURL(f); a.download = f.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 6e4); });
$('shcopy').addEventListener('click', async () => { try { await navigator.clipboard.writeText(link); $('shsay').textContent = 'Link copied.'; } catch { made.error = 'The link could not be copied.'; drawShare(); } });
$('shclose').addEventListener('click', () => $('sh').close());
$('sh').addEventListener('close', closeShare);

// ---------- fly it yourself ----------
// Scores stay in this browser. A route counts as flown in either direction.
const pilot = { miles: 0, landings: 0, routes: {}, mute: false, invert: false }; try { const p = JSON.parse(store.get('pilot-v1')); if (p && typeof p.routes === 'object') Object.assign(pilot, p); } catch {}
const pair = (x, y) => [x, y].sort().join('-'), keep = () => store.set('pilot-v1', JSON.stringify(pilot)), canFly = f => f.mi >= 50;
const RANKS = [[0, 'Student pilot'], [2500, 'Private pilot'], [15000, 'First officer'], [50000, 'Captain'], [150000, 'Senior captain']], rankAt = m => d3.bisectRight(RANKS.map(r => r[0]), m) - 1;
const DAILY = ['LIS GIG', 'SFO HNL', 'JFK KEF', 'LHR JFK', 'DEL KTM', 'JNB CPT', 'ZRH NCE', 'SEA ANC', 'DXB MLE', 'CDG RAK', 'HKG DPS', 'OSL TOS', 'LIM CUZ', 'ATH JTR', 'MIA SJU', 'SYD ZQN', 'NRT SIN', 'SCL PUQ', 'CAI NBO', 'YVR YYC', 'MEX CUN', 'IST TBS', 'BOM GOI', 'EZE USH', 'LAX PPT', 'MAD TFN', 'PER SIN', 'BOS YHZ', 'ARN KEF', 'ICN CTS', 'GVA FNC'].map(s => s.split(' '));
const seedOf = s => [...s].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619), 2166136261) >>> 0;
const todays = () => { const list = DAILY.filter(([x, y]) => A(x) && A(y)), d = today(), [from, to] = list[Math.round(days(d)) % list.length]; return { ...enrich({ from, to }), daily: d }; };
const barsOf = r => r ? `<span class="bars_" role="img" aria-label="${r.bars} of 3 bars">${[1, 2, 3].map(n => `<i class="${n <= r.bars ? 'on' : ''}"></i>`).join('')}</span>` : '';
// One flight for each route in view: the latest one taken, or the next one booked.
const myRoutes = () => [...d3.rollup(inView().filter(canFly).sort(order), v => v.findLast(flown) || v[0], f => pair(f.from, f.to)).values()].reverse();
const flyHTML = () => {
  const at = rankAt(pilot.miles), up = RANKS[at + 1], list = myRoutes(), won = list.filter(f => pilot.routes[pair(f.from, f.to)]), left = list.filter(f => !won.includes(f)), day_ = todays(), best = pilot.today?.date === day_.daily ? pilot.today : null;
  const row = f => { const r = pilot.routes[pair(f.from, f.to)]; return `<div class="r"><div><b>${esc(f.from)} to ${esc(f.to)}</b><small>${esc(city(f.from))} to ${esc(city(f.to))}, ${dist(f.mi)}</small></div><span class="got">${r ? `${barsOf(r)}<br>Best ${r.best}` : ''}</span><button type="button" data-fly="${esc(f.id)}" aria-label="Fly ${esc(f.from)} to ${esc(f.to)}">Fly</button></div>`; };
  return `<div class="grid"><div class="c all pilot"><h3>${RANKS[at][1]}</h3><div class="big">${dist(pilot.miles)}</div>${up ? `<div class="moon"><i style="width:${(pilot.miles - RANKS[at][0]) / (up[0] - RANKS[at][0]) * 100}%"></i></div><p>${pilot.landings ? `Flown by hand in ${count_(pilot.landings, 'landing')}. ` : 'Take off, cruise and land it yourself. '}${dist(up[0] - pilot.miles)} to ${up[1].toLowerCase()}</p>` : `<p style="margin-top:8px">Flown by hand in ${count_(pilot.landings, 'landing')}</p>`}</div></div>
    <h2>Today’s route</h2><div class="r all_"><div><b>${day_.from} to ${day_.to}</b><small>${esc(city(day_.from))} to ${esc(city(day_.to))}, ${dist(day_.mi)}</small></div><span class="got">${best ? `${barsOf(best)}<br>Best ${best.best}` : ''}</span><button type="button" class="go" data-do="today">Fly</button></div>
    ${left.length ? `<h2>Your routes to fly<span>${won.length} of ${list.length} flown</span></h2>${left.map(row).join('')}` : ''}${won.length ? `<h2>${left.length ? 'Flown by you' : 'You have flown every route here'}<span>${count_(won.length, 'route')}</span></h2>${won.map(row).join('')}` : ''}
    ${list.length ? '' : '<p class="foot">Add your flights and each route you have taken shows up here to fly.</p>'}<div class="row" style="margin-top:14px"><button type="button" data-do="any">Fly anywhere</button></div>
    <p class="foot">Routes you land turn gold on the map. The light matches the date and time of your flight. Scores are saved in this browser.</p>`;
};
// The tail takes the airline's color: the strongest color in its logo.
const tailColor = async f => {
  const n = (f.number || '').slice(0, 2).toUpperCase(), c = CODES.get((f.airline || '').trim().toLowerCase()) || (AIRLINES[n] ? n : ''), plain_ = [.36, .68, .88]; if (!c) return plain_;
  if (LIVERY[c]) { const h = LIVERY[c]; return [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255); }
  try {
    const i = new Image(); i.src = `logos/${c}.png`; await i.decode(); const g = document.createElement('canvas').getContext('2d'); g.canvas.width = g.canvas.height = 32; g.drawImage(i, 0, 0, 32, 32); const d = g.getImageData(0, 0, 32, 32).data, bins = new Map();
    for (let p = 0; p < d.length; p += 4) { const [r, gr, b, al] = d.subarray(p, p + 4), strong = (Math.max(r, gr, b) - Math.min(r, gr, b)) * al / 255; if (strong < 40) continue; const k = [r, gr, b].map(v => v >> 6).join(), s = bins.get(k) || [0, 0, 0, 0]; s[0] += r * strong; s[1] += gr * strong; s[2] += b * strong; s[3] += strong; bins.set(k, s); }
    const top = d3.greatest(bins.values(), s => s[3]); return top ? top.slice(0, 3).map(v => v / top[3] / 255) : plain_;
  } catch { return plain_; }
};
// Times are saved as local time, so longitude gives a close enough clock for where the sun was. No time means 10 in the morning, and no date means now.
const leaving = f => { if (!f.date) return Date.now(); const [, h, m] = /^(\d\d?):(\d\d)/.exec(f.time || '') || [0, 10, 0]; return Date.parse(f.date + 'T00:00:00Z') + (+h * 60 + +m - f.a.ll[0] * 4) * 6e4; };
let flying = false;
const takeOff = async f => {
  if (flying || !f?.a || !f.b || !canFly(f)) return; flying = true; stopTour(); bake(); filming = true; const at = rankAt(pilot.miles), k = pair(f.from, f.to), tries = pilot.routes[k]?.n || 0;
  const closed = () => { flying = filming = false; render(); paint(); }, rest = myRoutes().filter(x => pair(x.from, x.to) !== k), then = rest.find(x => !pilot.routes[pair(x.from, x.to)]);
  try {
    const color = tailColor(f); if (typeof makeFly === 'undefined') await Promise.all(['pilot.js', 'sky.js', 'fly.js'].map(script));
    await makeFly({ a: f.a, b: f.b, mi: f.mi, when: leaving(f), tint: await color, seed: seedOf(f.daily || k + tries), level: f.daily ? .35 : at / (RANKS.length - 1), calm: still.matches, metric: km, names: [city(f.from), city(f.to)], closed,
      prefs: { get mute() { return pilot.mute; }, get invert() { return pilot.invert; }, set: v => { Object.assign(pilot, v); keep(); } }, next: { again: () => takeOff(f), go: then && (() => takeOff(then)) },
      landed: r => {
        const old = pilot.routes[k], better = d => !d || r.score > d.best, note = []; pilot.miles += f.mi; pilot.landings++; pilot.routes[k] = { best: Math.max(r.score, old?.best || 0), bars: Math.max(r.bars, old?.bars || 0), n: tries + 1 };
        if (f.daily && (pilot.today?.date !== f.daily || better(pilot.today))) pilot.today = { date: f.daily, best: r.score, bars: r.bars }; keep(); const now = rankAt(pilot.miles);
        if (now > at) note.push(`You made ${RANKS[now][1].toLowerCase()}.`); if (!old) note.push('This route is now gold on your map.'); else if (better(old)) note.push(`New best, up from ${old.best}.`); return note.join(' ');
      } });
  } catch (e) { console.error(e); if ($('fly').open) $('fly').close(); closed(); toast('The plane did not load. Check your connection and try again.'); }
};
$('anyform').addEventListener('submit', e => { e.preventDefault(); const from = resolve($('g-from').value), to = resolve($('g-to').value), f = from && to && enrich({ from, to }); $('anyerr').textContent = !from ? 'Choose a departure airport from the list.' : !to ? 'Choose an arrival airport from the list.' : from === to ? 'The two airports are the same.' : !canFly(f) ? 'Those two are too close together. Pick airports at least 50 miles apart.' : ''; if ($('anyerr').textContent) return; $('any').close(); takeOff(f); });
$('anyclose').addEventListener('click', () => $('any').close());

// ---------- start ----------
const prepare = t => {
  const o = t.objects.countries, list = topojson.feature(t, o).features;
  return { list, land: topojson.merge(t, o.geometries), edges: topojson.mesh(t, o, (a, b) => a !== b), where: d3.group ? (memo => ll => { const k = ll.join(); if (!memo.has(k)) memo.set(k, list.find(c => d3.geoContains(c, ll))?.properties.name); return memo.get(k); })(new Map()) : null };
};
const json = async u => { const r = await fetch(u); if (!r.ok) throw Error(u + ' ' + r.status); return r.json(); };
const start = async () => {
  // 'look' is the old key. It was saved as night on every visit, chosen or not, so a night there is not counted as a choice.
  const old = store.get('look'), chosen = store.get('view') || (old === 'night' ? '' : old);
  setLook(['live', 'night', 'dots', 'flat'].includes(chosen) ? chosen : 'live');
  setSheet('mid'); sizer.observe(cv); born = performance.now(); requestAnimationFrame(loop);
  document.fonts?.ready.then(paint); earth?.load().then(paint).catch(console.error);
  try {
    const [ap, w] = await Promise.all([json('airports.json'), json('world-low.json')]);
    for (const [code, name, c, cc, lat, lon, big] of ap) airports.set(code, { code, name, city: c, cc, ll: [lon, lat], big });
    low = prepare(w); paint();
  } catch (e) { console.error(e); $('tally').textContent = 'The map data did not load. Reload to try again.'; return; }
  json('world.json').then(w => { high = prepare(w); low.where = high.where; render(); paint(); }).catch(console.error);
  if (location.hash.startsWith('#m=')) try {
    const list = await unpack(location.hash); guest = demo = true; document.documentElement.classList.add('guest'); show(list); born = performance.now(); fit(null, 2200);
  } catch (e) { console.error(e); toast('That shared link is not complete, so here is your own map.'); }
  addEventListener('hashchange', () => { if (location.hash.startsWith('#m=')) location.reload(); });
  db.onUser(() => { drawMe(); if (guest) return; demo = false; flights = []; sel = port = null; if (db.moved) toast(`${db.moved} ${db.moved === 1 ? 'flight' : 'flights'} moved into your account`); refresh(true); });
  // pick up changes made on another device or in another tab
  document.addEventListener('visibilitychange', () => { if (!document.hidden && loaded && !demo) refresh(); });
  addEventListener('storage', e => { if (e.key === 'flights-v1' && !db.user && !demo) refresh(); });
};
start();
}
