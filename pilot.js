// The rules of flying: how the plane moves, what counts, and the score. No drawing and no page access, so it can run anywhere.
// A flight has two scales. Near the ground, distances are meters around a runway that starts at z = 0 and runs along +z.
// In the cruise they are in `h`, the cruising height, and measured along the great circle, so a short hop and a long haul handle alike.
const makePilot = ({ far, mi, seed = 1, level = 0 }) => {
  const RUNWAY = 2800, HALF = 25, CLOUD = 240, ROTATE = 72, APPROACH = 72, SLOPE = 3 * Math.PI / 180, AIM = 380, START = -2900;
  const clamp = (n, a, b) => Math.max(a, Math.min(b, n)), ease = (from, to, rate, dt) => from + (to - from) * (1 - Math.exp(-rate * dt)), deg = Math.PI / 180;
  const random = () => { seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };

  // ---------- the cruise: gates to fly through, storms to go round ----------
  const h = clamp(far * .06, .0035, .04), span = far / h, seconds = 22 + 28 * Math.sqrt(mi / 3450), pace = span / seconds;
  const count = Math.max(5, Math.floor((seconds - 6) / 2.9)), gates = [], storms = [];
  for (let i = 0, x = 0, y = 1; i < count; i++) {
    if (i) { x = clamp(x + (random() * 2 - 1) * (.42 + .3 * level), -1.1, 1.1); y = clamp(y + (random() * 2 - 1) * (.2 + .14 * level), .78, 1.3); }
    gates.push({ s: pace * (4 + i * (seconds - 6) / count), x, y, state: '' });
  }
  for (let i = 3; i < count - 1; i += 4 - Math.round(level)) { // beside the way through, so cutting a corner is what costs you
    const a = gates[i - 1], b = gates[i], side = random() < .5 ? -1 : 1;
    storms.push({ s: (a.s + b.s) / 2, x: (a.x + b.x) / 2 + side * (.62 - .1 * level), y: (a.y + b.y) / 2, r: .3 });
  }
  const wind = (random() < .5 ? -1 : 1) * (.2 + random() * .4 + level * 3.6), offset = (random() < .5 ? -1 : 1) * (70 + random() * 60 + level * 90);

  // ---------- the plane ----------
  const P = {
    RUNWAY, HALF, CLOUD, ROTATE, SLOPE, AIM, h, span, pace, gates, storms, wind,
    phase: 'roll', time: 0, x: 0, y: 0, z: 40, s: 0, speed: 0, yaw: 0, pitch: 0, roll: 0, slope: 0, vx: 0, vy: 0, boost: 1, streak: 0, comfort: 100, bump: 0, held: 0, tries: 0, landing: null, failed: '', events: [],
  };
  const tell = (name, value) => P.events.push({ name, value });
  const enter = phase => { P.phase = phase; P.since = P.time; tell('phase', phase); };
  P.since = 0;

  const ground = (dt, x) => { P.yaw = ease(clamp(P.yaw + x * .22 * dt, -.12, .12), 0, .9, dt); P.x += Math.sin(P.yaw) * P.speed * dt; P.z += P.speed * dt; if (Math.abs(P.x) > HALF - 5) { P.x = clamp(P.x, 5 - HALF, HALF - 5); P.yaw = 0; P.bump = .5; } };
  // Letting go of the stick levels the wings and slowly points the plane at `home`: down the runway, and a touch towards its middle for newer pilots.
  const air = (dt, x, slope, bank, home = 0) => {
    P.roll = ease(P.roll, x * bank * deg, 3.2, dt); P.yaw += 9.8 * Math.tan(P.roll) / P.speed * 1.6 * dt; if (Math.abs(x) < .05) P.yaw = ease(P.yaw, home, .5, dt); P.yaw = clamp(P.yaw, -.6, .6);
    P.slope = ease(P.slope, slope, 1.9, dt); P.vy = Math.sin(P.slope) * P.speed;
    P.x += Math.sin(P.yaw) * Math.cos(P.slope) * P.speed * dt; P.z += Math.cos(P.yaw) * Math.cos(P.slope) * P.speed * dt; P.y += P.vy * dt;
  };
  const touch = () => {
    const fpm = Math.round(-P.vy * 196.85), off = Math.abs(P.x);
    P.y = 0; const why = P.z < 0 ? 'short' : off > HALF - 2 ? 'side' : fpm > 950 ? 'hard' : Math.abs(P.roll) > 14 * deg ? 'wing' : '';
    if (why) return fail(why, fpm);
    const soft = clamp((700 - fpm) / 580, 0, 1), centre = clamp((22 - off) / 19, 0, 1), zone = P.z < 200 ? clamp(P.z / 200, 0, 1) : clamp((1500 - P.z) / 750, 0, 1);
    P.landing = { fpm, off, z: P.z, points: Math.round(Math.max(0, 60 * soft + 20 * centre + 20 * zone - 15 * P.tries)) };
    P.bump = clamp(fpm / 500, .15, 1.2); P.roll = 0; P.vy = 0; tell('touch', fpm); enter('rollout');
  };
  const fail = (why, fpm = 0) => { P.failed = why; P.speed = 0; P.vy = 0; if (P.y <= 0) P.bump = 1.4; tell('fail', { why, fpm }); enter('failed'); };
  P.approach = () => { // also used to try the landing again
    Object.assign(P, { x: offset, y: Math.tan(SLOPE) * (AIM - START) + 12, z: START, speed: APPROACH, yaw: 0, roll: 0, pitch: 0, slope: -SLOPE, vy: 0, vx: 0, failed: '', bump: 0, held: 0 }); enter('approach');
  };
  P.retry = () => { P.tries++; P.approach(); };

  const move = {
    roll: (dt, i) => {
      P.speed = Math.max(0, P.speed + (i.power ? 7.2 : -2.5) * dt); ground(dt, i.x); P.roll = ease(P.roll, 0, 4, dt);
      const lift = P.speed >= ROTATE && i.y > .15 || P.z > RUNWAY - 420 && P.speed > 40; // near the end the plane lifts off by itself
      P.pitch = ease(P.pitch, lift ? .12 : 0, 3, dt); if (lift) { P.speed = Math.max(P.speed, ROTATE); P.slope = .01; tell('lift'); enter('climb'); }
      if (P.z > RUNWAY - 380) { P.z = 40; P.x = 0; P.speed = 0; tell('again'); }
    },
    climb: (dt, i) => {
      P.speed = ease(P.speed, 125, .22, dt); air(dt, i.x, (8 + i.y * 6) * deg, 26); P.pitch = ease(P.pitch, P.slope + 3 * deg, 4, dt);
      if (P.y < .5) P.y = .5; if (P.y > CLOUD + 70) { Object.assign(P, { x: 0, y: .96, s: 0, vx: 0, vy: 0, yaw: 0 }); enter('cruise'); }
    },
    cruise: (dt, i) => {
      P.boost = ease(P.boost, 1 + Math.min(.4, P.streak * .05), 1.2, dt); const v = pace * P.boost, before = P.s; P.s += v * dt; P.speed = 247 * P.boost;
      P.roll = ease(P.roll, i.x * 46 * deg, 5, dt); P.vx = ease(P.vx, P.roll / (46 * deg) * .68, 4, dt); P.vy = ease(P.vy, i.y * .46, 4.5, dt);
      const x = P.x + P.vx * dt, y = P.y + P.vy * dt; P.x = clamp(x, -1.6, 1.6); P.y = clamp(y, .62, 1.5); if (P.x !== x) P.vx = 0; if (P.y !== y) P.vy = 0;
      P.yaw = P.vx * .5; P.pitch = P.vy * .62;
      for (const g of gates) if (!g.state && P.s >= g.s && before < g.s) {
        const hit = Math.hypot(P.x - g.x, P.y - g.y) < .185; g.state = hit ? 'hit' : 'miss'; g.at = P.time; P.streak = hit ? P.streak + 1 : 0; tell(g.state, P.streak);
      }
      P.stormy = storms.some(c => Math.hypot((P.s - c.s) * .8, P.x - c.x, P.y - c.y) < c.r);
      if (P.stormy) { P.comfort -= 16 * dt; P.bump = Math.max(P.bump, .6); }
      if (Math.abs(i.x) > .9) P.comfort -= 1.2 * dt; P.comfort = Math.max(0, P.comfort);
      if (P.s >= span) { P.stormy = false; P.approach(); }
    },
    approach: (dt, i) => {
      const gust = (.35 + level) * (Math.sin(P.time * 1.7) + Math.sin(P.time * 2.9 + 1)) * .5, low = P.y < 14 ? .35 : 1;
      // The flare: over the runway, holding the nose up lets the plane settle softly. Hold it too long and the wings give up and drop you.
      const over = P.z > -250 && P.y < 30, up = Math.max(0, i.y); P.held = over ? Math.max(0, P.held + (up > .1 ? up : -1) * dt) : 0;
      const free = -SLOPE + i.y * (i.y > 0 ? 4.6 : 4) * deg, settle = -Math.min(APPROACH * Math.sin(SLOPE), .5 + .28 * P.y) / P.speed, drop = clamp((P.held - 6.5) * .9, 0, 3.4) / P.speed;
      air(dt, i.x, (over ? -SLOPE + Math.min(0, i.y) * 4 * deg + (settle + SLOPE) * up - drop : free) + gust * .35 * deg * low, 27, clamp(-P.x / 2000, -.05, .05) * (1 - level * .8)); P.x += (wind + gust) * low * dt;
      P.pitch = ease(P.pitch, P.slope + 5.5 * deg, 3, dt); P.speed = ease(P.speed, P.y < 14 ? 64 : APPROACH, .4, dt); P.y = Math.min(P.y, CLOUD - 20);
      if (P.y <= 0) touch(); else if (P.z > RUNWAY - 500) fail('long');
    },
    rollout: (dt, i) => { P.speed = Math.max(0, P.speed - 11 * dt); P.pitch = ease(P.pitch, 0, 1.6, dt); ground(dt, i.x); if (P.speed < 6) enter('done'); },
    failed: dt => { P.pitch = ease(P.pitch, 0, 3, dt); P.roll = ease(P.roll, 0, 3, dt); },
    done: dt => { P.speed = Math.max(0, P.speed - 6 * dt); P.z += P.speed * dt; },
  };
  let spare = 0;
  P.step = (dt, input) => { // always moves in the same small steps, so a slow phone and a fast desktop fly the same flight
    spare = Math.min(.1, spare + dt); const i = { x: clamp(input.x, -1, 1), y: clamp(input.y, -1, 1), power: input.power };
    while (spare >= 1 / 120) { spare -= 1 / 120; P.time += 1 / 120; P.bump = ease(P.bump, 0, 3, 1 / 120); move[P.phase](1 / 120, i); }
  };
  P.result = () => {
    const hit = gates.filter(g => g.state === 'hit').length, route = Math.round(hit / gates.length * 100), comfort = Math.round(P.comfort), landing = P.landing?.points ?? 0;
    const score = Math.round(route * .4 + comfort * .2 + landing * .4); return { score, bars: score >= 90 ? 3 : score >= 75 ? 2 : 1, hit, gates: gates.length, route, comfort, landing, ...P.landing, tries: P.tries };
  };
  return P;
};
if (typeof module !== 'undefined') module.exports = makePilot;
