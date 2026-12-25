// What you see while flying: the globe from the cruise, the ground around a runway, the plane, gates, clouds and lights.
// Everything is placed in a local frame: x to the right, y up, z along the route. makeSky(canvas) returns null without WebGL2.
const makeSky = (canvas, pictures) => {
  const gl = canvas.getContext('webgl2', { antialias: true, alpha: false, powerPreference: 'high-performance' }); if (!gl) return null;
  const NOISE = `
float hash(vec3 p){ p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float hash2(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float noise(vec3 p){ vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y), mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z); }
float noise2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(hash2(i), hash2(i + vec2(1,0)), f.x), mix(hash2(i + vec2(0,1)), hash2(i + vec2(1,1)), f.x), f.y); }
float fbm(vec3 p, int n){ float a = .5, s = 0., w = 0.; for (int i = 0; i < n; i++) { s += a * noise(p); w += a; p = p * 2.03 + 17.1; a *= .5; } return s / w; }
float fbm2(vec2 p, int n){ float a = .5, s = 0., w = 0.; for (int i = 0; i < n; i++) { s += a * noise2(p); w += a; p = mat2(1.6, 1.2, -1.2, 1.6) * p + 7.3; a *= .5; } return s / w; }`;
  const SKY = `
// e is the height above the horizon (0 to 1), d the direction and U straight up. The sun decides everything else.
vec3 horizon(float up){ float day = smoothstep(-.14, .22, up); return mix(vec3(.030, .046, .085), vec3(.62, .77, .90), day) + vec3(.34, .13, .03) * exp(-pow((up - .03) * 7., 2.)); }
vec3 heaven(float e, vec3 d, vec3 U, vec3 S, float high){
  float up = dot(U, S), day = smoothstep(-.14, .22, up), low = exp(-pow((up - .02) * 6., 2.));
  vec3 top = mix(vec3(.008, .013, .034), mix(vec3(.11, .30, .66), vec3(.045, .14, .42), high), day);
  vec3 c = mix(horizon(up), top, pow(clamp(e * 1.7, 0., 1.), .62)); float near = max(0., dot(d, S));
  c += vec3(1., .40, .12) * low * exp(-max(e, 0.) * 6.) * pow(.5 + .5 * dot(d, S), 4.) * .8;
  c += vec3(1., .86, .66) * (pow(near, 900.) * 1.2 + pow(near, 60.) * .16 + pow(near, 8.) * .06) * smoothstep(-.1, .06, up);
  if (day < .8 && e > 0.) { vec3 q = d * 210.; vec3 id = floor(q); float k = hash(id); if (k > .985) c += (1. - day / .8) * smoothstep(.42, .0, length(fract(q) - .5)) * (k - .985) * 66. * smoothstep(0., .2, e) * vec3(.85, .92, 1.); }
  return c;
}`;
  const GROUND = `
uniform sampler2D dayMap, nightMap;
vec2 UV(vec3 g){ return vec2(fract(atan(g.x, g.z) / 6.2831853 + .5), .5 - asin(clamp(g.y, -1., 1.)) / 3.14159265); }
vec3 smooth_(sampler2D s, vec2 uv, float lod){ // the picture has one dot per 10 km, so blend its dots softly up close
  if (lod > .5) return textureLod(s, uv, lod).rgb;
  vec2 z = vec2(textureSize(s, 0)), p = uv * z - .5, f = fract(p); p -= f; vec2 f2 = f * f, f3 = f2 * f;
  vec2 w0 = (1. - f) * (1. - f) * (1. - f) / 6., w1 = (4. - 6. * f2 + 3. * f3) / 6., w3 = f3 / 6., w2 = 1. - w0 - w1 - w3, a = w0 + w1, b = w2 + w3, o0 = p - .5 + w1 / a, o1 = p + 1.5 + w3 / b;
  return mix(mix(textureLod(s, (o0 + .5) / z, 0.).rgb, textureLod(s, (vec2(o1.x, o0.y) + .5) / z, 0.).rgb, b.x), mix(textureLod(s, (vec2(o0.x, o1.y) + .5) / z, 0.).rgb, textureLod(s, (o1 + .5) / z, 0.).rgb, b.x), b.y);
}
float sea(vec3 c){ return smoothstep(.055, .115, c.b - max(c.r, c.g * .92)) * smoothstep(.62, .40, c.r); }`;
  const HEAD = '#version 300 es\nprecision highp float; precision highp sampler2D; out vec4 o;\nuniform vec2 Z; uniform float F, T; uniform mat3 B, W; uniform vec3 S, eye;\n';

  // ---------- the globe from cruising height ----------
  const GLOBE = HEAD + NOISE + SKY + GROUND + `
uniform vec3 N; uniform float H, h;
float cloud(vec3 g, int n){ float c = noise(g * (.23 / h) + 3.), b = fbm(g * (1.5 / h), n); return smoothstep(.60 - c * .22, .86 - c * .12, b); }
bool shell(vec3 d, float top, out float t){ float b = (1. + H) * dot(N, d), c = (H - top) * (2. + H + top), q = b * b - c; if (b > 0. || q < 0.) return false; t = c / (-b + sqrt(q)); return true; }
void main(){
  vec3 d = normalize(B * vec3((gl_FragCoord.xy - .5 * Z) / F, 1.)), O = (1. + H) * N, col; float dip = acos(1. / (1. + H)), e = sin(asin(clamp(dot(N, d), -1., 1.)) + dip), t, far = sqrt(H * (2. + H));
  vec3 haze = horizon(dot(N, S)) + vec3(1., .40, .12) * exp(-pow((dot(N, S) - .02) * 6., 2.)) * pow(.5 + .5 * dot(d, S), 4.) * .6;
  if (!shell(d, 0., t)) { o = vec4(heaven(e, d, N, S, 1.), 1.); return; }
  vec3 g = normalize(O + t * d); float up = dot(g, S), day = smoothstep(-.10, .20, up), foot = t / F / max(.05, -dot(d, g)), lod = log2(max(foot * 652., 1e-4));
  // break up the soft picture with detail that is finer the closer you are
  float fine = smoothstep(.35, .02, foot * 9. / h), a = fbm(g * (4. / h), 5) - .5, b = fbm(g * (4. / h) + 40., 4) - .5; vec3 s1 = normalize(cross(vec3(.01, 1., .02), g)), s2 = cross(g, s1);
  vec3 g2 = normalize(g + (s1 * a + s2 * b) * .0032); vec3 land = smooth_(dayMap, UV(g2), lod), base = land; float wet = sea(land), hi = fbm(g * (17. / h), 4) - .5;
  float relief = (fbm(g * (4. / h) + S * .10, 5) - .5 - a) * -2.2; land *= 1. + (1. - wet) * (hi * .55 * fine + a * .55 + relief * day);
  land = mix(land, vec3(.012, .050, .105) + base * .35, wet * .75);
  vec3 lit = pow(max(land, 0.), vec3(.92)) * (.26 + 1.12 * max(0., up)) * 1.12 + vec3(1., .42, .16) * exp(-pow((up - .05) * 9., 2.)) * .10;
  vec3 m = normalize(g + (vec3(noise(g * (60. / h) + T * .3), noise(g * (60. / h) + 9. - T * .3), noise(g * (60. / h) + 21.)) - .5) * .10); lit += vec3(1., .88, .66) * wet * pow(max(0., dot(reflect(d, m), S)), 90.) * .9 * day;
  vec3 nt = smooth_(nightMap, UV(g), lod); float town = smoothstep(.10, .46, nt.r), spark = smoothstep(.60, .80, noise(g * (30. / h))) * 1.6 + smoothstep(.55, .75, noise(g * (11. / h) + 5.));
  vec3 dark = vec3(.010, .020, .040) + base * vec3(.10, .15, .22) * (1. + hi * fine) + vec3(1., .70, .38) * town * mix(1., spark, fine) * 1.25;
  col = mix(dark, lit, day); col *= 1. - .38 * day * cloud(normalize(g + S * h * .5), 3); col = mix(col, haze, clamp(pow(t / far, 2.6) * .92, 0., 1.));
  // three thin layers make the clouds look thick as you pass over them
  float seen = 1.; vec3 puff = vec3(0.);
  for (int i = 0; i < 3; i++) { float tc; if (!shell(d, h * (.46 - .07 * float(i)), tc)) continue; vec3 q = normalize(O + tc * d); float c = cloud(q, 5); c = clamp(c * 1.35 - .30 * float(2 - i), 0., 1.); if (c <= 0.) continue;
    float u = dot(q, S), light = clamp(.86 + (cloud(q, 3) - cloud(normalize(q + (S - q * u) * h * .10), 3)) * .9, .45, 1.15), dl = smoothstep(-.12, .22, u);
    vec3 w = mix(vec3(.055, .072, .115), mix(vec3(1., .72, .60), vec3(.97, .98, 1.), smoothstep(.02, .34, u)) * light, dl); w = mix(w, haze, clamp(pow(tc / far, 2.6) * .9, 0., 1.)); puff += seen * c * w; seen *= 1. - c; if (seen < .03) break; }
  o = vec4(col * seen + puff, 1.);
}`;

  // ---------- the ground around an airport, life size ----------
  const FIELD = HEAD + NOISE + SKY + GROUND + `
uniform vec4 plane; uniform vec2 way; uniform float RUN, HALF, BASE, lift, town;
float box(vec2 p, vec2 c, vec2 r, float w){ vec2 d = smoothstep(r + w, r - w, abs(p - c)); return d.x * d.y; }
vec3 place(vec2 q){ return normalize(W[1] + (W[0] * q.x + W[2] * q.y) / 6371000.); }
float cover(vec2 q){ return smoothstep(.44, .72, fbm2(q / 1900. + T * .002, 5)); }
void main(){
  vec3 d = normalize(B * vec3((gl_FragCoord.xy - .5 * Z) / F, 1.)); float up = S.y, day = smoothstep(-.14, .22, up);
  vec3 haze = horizon(up) + vec3(1., .40, .12) * exp(-pow((up - .02) * 6., 2.)) * pow(.5 + .5 * dot(d, S), 4.) * .6;
  if (d.y > -.0004) { vec3 c = heaven(max(d.y, 0.), d, vec3(0., 1., 0.), S, 0.); float t = (BASE - eye.y) / max(d.y, .004); vec2 q = eye.xz + d.xz * t;
    float k = cover(q) * smoothstep(16000., 1500., t); vec3 w = mix(vec3(.045, .058, .085) + vec3(.09, .06, .03) * town, mix(vec3(.95, .55, .36), vec3(.80, .85, .91), smoothstep(.02, .3, up)) * (.72 + .42 * fbm2(q / 420., 4)), day);
    o = vec4(mix(c, w, k * .92), 1.); return; }
  float t = -eye.y / d.y, w = t / F, wide = w / max(-d.y, .01); vec2 q = eye.xz + d.xz * t; vec3 g = place(q);
  float r = fbm2(q / 2600., 4), n = fbm2(q / 46., 4), lod = log2(max(wide / 6371000. * 652., 1e-4)); vec3 base = smooth_(dayMap, UV(place(q + (r - .5) * 9000.)), lod);
  float airport = smoothstep(1100., 620., abs(q.x)) * smoothstep(-1500., -700., q.y) * smoothstep(RUN + 1500., RUN + 700., q.y), wet = sea(base) * (1. - airport), near = smoothstep(9000., 1200., t);
  float cold = smoothstep(.55, .75, min(base.r, base.b)); vec3 dry = max(base, vec3(.05, .07, .03)); dry = mix(dry, vec3(.16, .20, .09), sea(base));
  // fields and roads, tinted by the real colour of this part of the world
  vec2 p = mat2(.94, .34, -.34, .94) * q + vec2(r * 260., 0.), cell = vec2(430., 270.), id = floor(p / cell), f = fract(p / cell); float k = hash2(id), road = max(smoothstep(6. + wide, 4. - wide, abs(f.x - .5) * -cell.x + cell.x * .5), smoothstep(6. + wide, 4. - wide, abs(f.y - .5) * -cell.y + cell.y * .5)) / (1. + wide * .12);
  vec3 land = dry * mix(1., mix(.66, 1.42, k), near * (1. - cold)) * vec3(1. + (k - .5) * .25, 1., 1. - (k - .5) * .2) * (.80 + .40 * n);
  land = mix(land, dry * .52 * vec3(.8, 1., .75), smoothstep(.56, .64, fbm2(q / 300. + 9., 4)) * .75 * (1. - cold)); land = mix(land, vec3(.34, .34, .33), road * .55 * near);
  vec2 b = q / 74., bi = floor(b), bf = fract(b); float block = box(bf, vec2(.5), vec2(.36), wide / 74.) , roof = hash2(bi); float city = smoothstep(.42, .62, fbm2(q / 1500. + 3., 3) + (town - .5) * .55) * (1. - airport);
  land = mix(land, mix(vec3(.20, .20, .20), mix(vec3(.34, .33, .32), vec3(.62, .60, .57), roof), block), city * (.25 + .6 * near)); land = mix(land, mix(dry * 1.12, vec3(.30, .37, .17), .45) * (.86 + .28 * n) * mix(1., .975 + .05 * step(.5, fract(q.x / 44.)), near), airport * (1. - cold * .8));
  // runway, taxiway and apron
  float z = q.y, x = q.x, pave = box(q, vec2(0., RUN * .5), vec2(HALF + 6., RUN * .5 + 60.), w * 2. + .3), taxi = max(box(q, vec2(190., RUN * .5), vec2(12., RUN * .5), w * 2. + .3), box(q, vec2(420., RUN * .5), vec2(130., 620.), w * 2. + .3));
  for (int i = 0; i < 5; i++) taxi = max(taxi, box(q, vec2(105., 60. + float(i) * (RUN - 120.) / 4.), vec2(90., 12.), w * 2. + .3)); taxi = max(taxi, box(q, vec2(245., RUN * .5), vec2(60., 14.), w * 2. + .3));
  land = mix(land, vec3(.30, .31, .32) * (.92 + .16 * n), taxi); land = mix(land, vec3(.25, .26, .27) * (.86 + .28 * n), pave * step(-1e5, x)); float a = z < RUN * .5 ? z : RUN - z, line = w + .10, along = wide + .4, rub = smoothstep(180., 420., a) * smoothstep(1000., 560., a) * smoothstep(9., 2., abs(abs(x) - 3.6));
  land *= 1. - .42 * rub * pave; float paint_ = box(vec2(abs(x), z), vec2(HALF - 1.2, RUN * .5), vec2(.6, RUN * .5), line);
  paint_ = max(paint_, smoothstep(.55 + line, .55 - line, abs(x)) * smoothstep(15. + along, 15. - along, abs(mod(a, 60.) - 30.)) * step(80., a)); // centre line
  paint_ = max(paint_, smoothstep(along, -along, abs(a - 27.) - 15.) * smoothstep(.95 + line, .95 - line, abs(mod(abs(x), 3.8) - 1.9)) * step(abs(x), HALF - 3.)); // piano keys
  paint_ = max(paint_, box(vec2(abs(x), a), vec2(8.5, 380.), vec2(3.2, 26.), along)); for (int i = 0; i < 3; i++) if (i != 1) paint_ = max(paint_, box(vec2(abs(x), a), vec2(8.5, 180. + float(i) * 200.), vec2(2.4 - .6 * float(i), 11.), along));
  land = mix(land, vec3(.90), paint_ * pave * .92 * (.86 + .14 * n));
  float wave = noise2(q / 9. + T * .4) + noise2(q / 23. - T * .3); vec3 m = normalize(vec3((noise2(q / 13. + T * .5) - .5) * .16, 1., (noise2(q / 11. - T * .4 + 5.) - .5) * .16)); vec3 water = mix(vec3(.02, .10, .17), haze * .55, pow(1. - clamp(-d.y, 0., 1.), 5.)) * (.9 + .1 * wave);
  land = mix(land, water, wet); vec3 warm = mix(vec3(1.15, .72, .46), vec3(1.10, 1.04, .95), smoothstep(.02, .35, up)), col = land * (warm * max(0., up) * 1.15 + mix(vec3(.05, .075, .13), vec3(.42, .48, .56), day)); col += warm * wet * pow(max(0., dot(reflect(d, m), S)), 70.) * .8 * day;
  // shadow of the plane, softer the higher it is: the best clue for how far there is left to fall
  vec2 u = q - plane.xz - S.xz / max(S.y, .25) * plane.y * day * .9; float ps = plane.w * .5; vec2 v = vec2(u.x * way.y - u.y * way.x, u.x * way.x + u.y * way.y); float soft = 1.6 + plane.y * .11, body = smoothstep(soft, -soft, length(vec2(v.x, max(0., abs(v.y) - ps * .9))) - 2.1), wing = smoothstep(soft, -soft, abs(v.y + abs(v.x) * .42 - 2.5) - 3.1) * smoothstep(ps * .95 + soft, ps * .95 - soft, abs(v.x));
  col *= 1. - max(body, wing) * .62 * exp(-plane.y / 210.);
  // night: streets, houses and the plane's own lights
  float dim = 1. - smoothstep(-.06, .14, up); if (dim > 0.) { float on = 0., size_ = 2.2 + wide * .9; vec3 hue = vec3(0.); for (int i = 0; i < 2; i++) { float cw = i == 0 ? 31. : 53.; vec2 c = (i == 0 ? q : mat2(.8, .6, -.6, .8) * q) / cw, ci = floor(c); vec2 j = .5 + .52 * (vec2(hash2(ci + 5.), hash2(ci + 11.)) - .5); float lampy = step(.62, hash2(ci + 3. + float(i) * 40.)) * exp(-pow(length(fract(c) - j) * cw / size_, 2.)) / (1. + wide * .22); on += lampy; hue += lampy * mix(vec3(1., .60, .28), vec3(1., .88, .74), hash2(ci + 21.)); }
    float blur = smoothstep(5., 26., wide), dense = (city * 1.15 + road * .5 * near + .06) * (.25 + town);
    col += dim * (1. - wet) * (1. - airport) * dense * (mix(hue * 1.9, vec3(1., .70, .42) * .10, blur) + vec3(1., .66, .36) * .022); vec2 l = q - plane.xz; float fw = dot(l, way), sd = abs(dot(l, vec2(way.y, -way.x))); col += land * dim * smoothstep(20., 60., fw) * smoothstep(420., 90., fw) * smoothstep(.34, .0, sd / max(fw, 1.)) * exp(-plane.y / 60.) * vec3(1.5, 1.45, 1.3); }
  o = vec4(mix(col, haze, 1. - exp(-pow(t / 9500., 1.25))), 1.);
}`;

  // ---------- solid things: the plane, gates and buildings ----------
  const MESH_V = `#version 300 es
layout(location=0) in vec3 p; layout(location=1) in vec3 n; layout(location=2) in vec4 c; uniform mat3 M, V; uniform vec3 P; uniform float size; uniform vec4 lens; out vec3 nn, at, body; out vec4 cc;
void main(){ at = M * (p * size) + P; vec3 v = at * V; nn = M * n; cc = c; body = p; gl_Position = vec4(v.x * lens.x, v.y * lens.y, v.z * lens.z + lens.w, v.z); }`;
  const MESH_F = `#version 300 es
precision highp float; in vec3 nn, at, body; in vec4 cc; out vec4 o; uniform vec3 S, haze, tint; uniform float day, fog, alpha, glow; uniform int kind;
float hash2(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
void main(){
  vec3 n = normalize(nn), e = -normalize(at); if (kind == 1) { float r = pow(1. - abs(dot(n, e)), 1.4); o = vec4(tint * (glow * (.55 + r)), 0.) * alpha; return; }
  if (dot(n, e) < 0. && kind == 0) n = -n; vec3 c = cc.a > .85 ? cc.rgb : cc.rgb, sun = mix(vec3(1.1, .62, .38), vec3(1.08, 1.03, .96), smoothstep(.02, .35, S.y)) * day; float lit = max(0., dot(n, S));
  if (cc.a > .7 && cc.a < .8) c = mix(c, tint, 1.); // painted in the airline's colour
  if (cc.a > .5 && cc.a < .7) { float w = step(abs(body.y - .012), .0042) * step(abs(fract(body.z * 58.) - .5), .24) * step(abs(body.z - .05), .33) * step(.02, abs(body.x)); c = mix(c, vec3(.07, .09, .12), w * .85); float cock = step(.445, body.z) * step(body.z, .474) * step(.006, body.y) * step(body.y, .026); c = mix(c, vec3(.05, .07, .10), cock); c = mix(c, vec3(.62, .66, .70), smoothstep(-.018, -.026, body.y) * .7); }
  vec3 col = c * (sun * lit * 1.02 + mix(kind == 0 ? vec3(.17, .20, .28) * (1. + .7 * n.y) : vec3(.06, .075, .115), mix(vec3(.34, .37, .42), vec3(.52, .60, .70), n.y * .5 + .5), day)); vec3 r = reflect(-e, n); if (kind == 0) col += sun * pow(max(0., dot(r, S)), 40.) * .5 + mix(vec3(.03, .05, .09), vec3(.35, .45, .55), day) * pow(1. - max(0., dot(n, e)), 4.) * .55;
  if (kind == 2) { vec2 q = vec2(abs(n.x) > .5 ? body.z : body.x, body.y) / vec2(5.5, 4.), id = floor(q); vec2 f = fract(q); float pane = step(.22, f.x) * step(f.x, .78) * step(.3, f.y) * step(f.y, .78) * step(abs(n.y), .5); col = mix(col, mix(col * .72, vec3(.30, .40, .50), .35), pane * day); col += pane * (1. - day) * step(.52, hash2(id + floor(body.xz / 70.) * 7.)) * vec3(1., .74, .44) * .85; }
  if (cc.a > .7 && cc.a < .8 && kind == 0) col += tint * (1. - day) * .42 * smoothstep(-.02, .10, body.y);
  if (cc.a < .1) col = cc.rgb * mix(1.5, .5, day);
  o = vec4(mix(col, haze, 1. - exp(-pow(length(at) / fog, 1.25))), 1.) * alpha;
}`;
  // ---------- soft things: puffs of cloud, storms and lights, always facing you ----------
  const SOFT_V = `#version 300 es
layout(location=0) in vec2 k; layout(location=1) in vec4 at; layout(location=2) in vec4 c; layout(location=3) in vec2 e; uniform mat3 V; uniform vec4 lens; out vec2 q; out vec4 cc; out vec2 ee;
void main(){ vec3 v = at.xyz * V; q = k; cc = c; ee = e; v.xy += k * at.w; gl_Position = vec4(v.x * lens.x, v.y * lens.y, v.z * lens.z + lens.w, v.z); }`;
  const SOFT_F = `#version 300 es
precision highp float; in vec2 q, ee; in vec4 cc; out vec4 o; uniform vec2 sun; uniform float T;` + NOISE + `
void main(){ float r = length(q); if (r > 1.) discard;
  if (ee.x < .5) { float a = exp(-r * r * 7.) * (1. - r) + smoothstep(.16, .06, r); o = vec4(cc.rgb * a * cc.a, 0.); return; }
  vec2 p = q * 1.7 + ee.y * 13.; float n = fbm(vec3(p, ee.y * 5. + T * .03), 5), a = smoothstep(.0, .55, (1. - r) * 1.15 - (1. - n) * .72 + .12), l = .90 + (n - fbm(vec3(p + sun * .30, ee.y * 5. + T * .03), 4)) * .55 + dot(q, sun) * .13; a *= smoothstep(1., .7, r) * cc.a; o = vec4(cc.rgb * l * a, a); }`;

  const program = (vs, fs) => {
    const p = gl.createProgram(); for (const [t, s] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) { const sh = gl.createShader(t); gl.shaderSource(sh, s); gl.compileShader(sh); gl.attachShader(p, sh); if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw Error('shader: ' + gl.getShaderInfoLog(sh)); }
    gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw Error('link: ' + gl.getProgramInfoLog(p));
    const u = {}; for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) { const n = gl.getActiveUniform(p, i).name; u[n] = gl.getUniformLocation(p, n); } return { p, u };
  };
  const FULL = '#version 300 es\nlayout(location=0) in vec2 p;void main(){gl_Position=vec4(p,0.,1.);}';
  const globe = program(FULL, GLOBE), field = program(FULL, FIELD), solid = program(MESH_V, MESH_F), soft = program(SOFT_V, SOFT_F);
  const buffer = data => { const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW); return b; };
  const full = gl.createVertexArray(); gl.bindVertexArray(full); buffer(new Float32Array([-1, -1, 3, -1, -1, 3])); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const MOST = 1400, bits = new Float32Array(MOST * 10), softs = gl.createVertexArray(); gl.bindVertexArray(softs); buffer(new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1])); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const many = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, many); gl.bufferData(gl.ARRAY_BUFFER, bits.byteLength, gl.DYNAMIC_DRAW); for (const [i, n, at] of [[1, 4, 0], [2, 4, 16], [3, 2, 32]]) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, 40, at); gl.vertexAttribDivisor(i, 1); }
  const textures = pictures.map(img => { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, img); gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); return t; });

  // ---------- shapes ----------
  const unit = a => { const l = Math.hypot(...a) || 1; return a.map(n => n / l); }, minus = (a, b) => a.map((n, i) => n - b[i]), cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const shape = build => {
    const v = [], tri = (a, b, c, col, na, nb, nc) => { const n = na || unit(cross(minus(b, a), minus(c, a))); for (const [p, q] of [[a, na || n], [b, nb || n], [c, nc || n]]) v.push(...p, ...q, ...col); }, quad = (a, b, c, d, col) => { tri(a, b, c, col); tri(a, c, d, col); };
    build({ tri, quad,
      tube: (stations, col, n = 28, x = 0) => { // round sections along z: [z, radius, height]
        const ring = stations.map(([z, r, y = 0]) => Array.from({ length: n + 1 }, (_, i) => { const a = i / n * Math.PI * 2; return [x + Math.cos(a) * r, y + Math.sin(a) * r, z]; })), out_ = i => { const a = i / n * Math.PI * 2; return [Math.cos(a), Math.sin(a), 0]; };
        for (let s = 0; s + 1 < ring.length; s++) { const slope = (stations[s][1] - stations[s + 1][1]) / ((stations[s][0] - stations[s + 1][0]) || 1e-6); for (let i = 0; i < n; i++) { const a = unit([...out_(i).slice(0, 2), -slope]), b = unit([...out_(i + 1).slice(0, 2), -slope]); tri(ring[s][i], ring[s][i + 1], ring[s + 1][i + 1], col, a, b, b); tri(ring[s][i], ring[s + 1][i + 1], ring[s + 1][i], col, a, b, a); } }
      },
      blade: (sections, col, upright) => { // a wing between sections: [out, height, front, back, thickness]
        const ring = sections.map(([x, y, f, b, t]) => [[f, 0], [f + (b - f) * .3, t], [b, 0], [f + (b - f) * .3, -t]].map(([z, k]) => upright ? [k, y, z] : [x, y + k, z]));
        for (let s = 0; s + 1 < ring.length; s++) for (let i = 0; i < 4; i++) quad(ring[s][i], ring[s][(i + 1) % 4], ring[s + 1][(i + 1) % 4], ring[s + 1][i], col); const e = ring.at(-1); quad(e[0], e[1], e[2], e[3], col);
      },
      block: (x, z, w, d, y0, y1, col) => { const a = [x - w, y0, z - d], b = [x + w, y1, z + d], p = (i, j, k) => [i ? b[0] : a[0], j ? b[1] : a[1], k ? b[2] : a[2]]; const side = (n, ...q) => { tri(q[0], q[1], q[2], col, n, n, n); tri(q[0], q[2], q[3], col, n, n, n); };
        side([0, 1, 0], p(0, 1, 0), p(1, 1, 0), p(1, 1, 1), p(0, 1, 1)); side([1, 0, 0], p(1, 0, 0), p(1, 1, 0), p(1, 1, 1), p(1, 0, 1)); side([-1, 0, 0], p(0, 0, 0), p(0, 1, 0), p(0, 1, 1), p(0, 0, 1)); side([0, 0, 1], p(0, 0, 1), p(1, 0, 1), p(1, 1, 1), p(0, 1, 1)); side([0, 0, -1], p(0, 0, 0), p(1, 0, 0), p(1, 1, 0), p(0, 1, 0)); },
    });
    const vao = gl.createVertexArray(); gl.bindVertexArray(vao); const b = buffer(new Float32Array(v)); for (const [i, n, at] of [[0, 3, 0], [1, 3, 12], [2, 4, 24]]) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, 40, at); } return { vao, n: v.length / 10, b };
  };
  const WHITE = [.93, .94, .95], SKIN = [...WHITE, .6], GREY = [.60, .63, .67, .9], PAINT = [1, 1, 1, .75], METAL = [.36, .38, .41, .9], BLACK = [.05, .05, .06, .9];
  const jet = shape(({ tube, blade }) => {
    tube([[.5, .003, -.014], [.494, .014, -.013], [.478, .027, -.010], [.45, .040, -.005], [.41, .049, -.001], [.36, .053, 0], [-.16, .053, 0], [-.26, .048, .005], [-.36, .034, .016], [-.44, .019, .026], [-.49, .008, .031], [-.5, .002, .032]], SKIN, 36);
    for (const m of [-1, 1]) {
      blade([[m * .03, -.026, .155, -.085, .017], [m * .165, -.012, .050, -.085, .011], [m * .445, .016, -.092, -.140, .004], [m * .462, .026, -.108, -.150, .003]], GREY); blade([[m * .462, .026, -.108, -.150, .002], [m * .478, .080, -.150, -.172, .0015]], PAINT);
      blade([[m * .012, .030, -.385, -.470, .006], [m * .175, .040, -.462, -.497, .002]], GREY);
      tube([[.118, .020, -.066], [.122, .026, -.066], [.105, .0295, -.066], [.055, .029, -.065], [.005, .022, -.063], [-.012, .017, -.062]], PAINT, 24, m * .158); tube([[.116, .0205, -.066], [.112, .001, -.066]], BLACK, 24, m * .158); tube([[-.008, .017, -.062], [-.030, .006, -.061]], METAL, 16, m * .158); blade([[m * .158, -.040, .075, -.02, .004], [m * .158, -.014, .045, -.05, .004]], GREY, false);
    }
    blade([[0, .036, -.300, -.462, .0075], [0, .070, -.350, -.468, .0065], [0, .205, -.448, -.498, .003]], PAINT, true);
  });
  const legs = shape(({ block, tube }) => { block(0, .37, .0025, .003, -.105, -.04, METAL); block(0, .37, .009, .008, -.115, -.098, BLACK); for (const m of [-1, 1]) { block(m * .072, -.03, .004, .004, -.10, -.02, METAL); block(m * .072, -.03, .011, .020, -.115, -.092, BLACK); } });
  const hoop = shape(({ tri }) => { const n = 72, k = 8, at = (i, j) => { const a = i / n * Math.PI * 2, b = j / k * Math.PI * 2, r = 1 + Math.cos(b) * .019; return [[Math.cos(a) * r, Math.sin(a) * r, Math.sin(b) * .019], [Math.cos(a) * Math.cos(b), Math.sin(a) * Math.cos(b), Math.sin(b)]]; }; for (let i = 0; i < n; i++) for (let j = 0; j < k; j++) { const [a, na] = at(i, j), [b, nb] = at(i + 1, j), [c, nc] = at(i + 1, j + 1), [d, nd] = at(i, j + 1); tri(a, b, c, [1, 1, 1, 1], na, nb, nc); tri(a, c, d, [1, 1, 1, 1], na, nc, nd); } });
  const frame_ = shape(({ block }) => { const w = .035; block(0, 0, 1, w, 1 - w * 2, 1, [1, 1, 1, 1]); block(0, 0, 1, w, -1, -1 + w * 2, [1, 1, 1, 1]); block(1 - w, 0, w, w, -1, 1, [1, 1, 1, 1]); block(w - 1, 0, w, w, -1, 1, [1, 1, 1, 1]); });

  // ---------- one frame ----------
  let cam, env, lens, w = 0, high = 0, bold = 1; const NIGHT = [.030, .046, .085], NOON = [.62, .77, .90];
  const dayness = up => { const x = Math.max(0, Math.min(1, (up + .14) / .36)); return x * x * (3 - 2 * x); }, fogColor = up => { const k = dayness(up), s = Math.exp(-(((up - .03) * 7) ** 2)); return NIGHT.map((n, i) => n + (NOON[i] - n) * k + [.34, .13, .03][i] * s); };
  const start = (p, c, e) => { // c: camera { o, r, u, f, zoom }, e: { world: [right, up, forward], sun, day, fog }
    cam = c; env = e; bold = c.zoom * high; const near = e.near, far = e.fog * 9; lens = [2 * bold / w, 2 * bold / high, (far + near) / (far - near), -2 * far * near / (far - near)];
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, w, high); gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.clear(gl.DEPTH_BUFFER_BIT); gl.useProgram(p.p); gl.bindVertexArray(full);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, textures[0]); gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, textures[1]); gl.uniform1i(p.u.dayMap, 0); gl.uniform1i(p.u.nightMap, 1); gl.uniform2f(p.u.Z, w, high); gl.uniform1f(p.u.F, bold); gl.uniform1f(p.u.T, e.time);
  };
  const G = {
    dayness, fogColor, shape, drop: s => { gl.deleteVertexArray(s.vao); gl.deleteBuffer(s.b); },
    size: (a, b) => { a = Math.max(1, Math.round(a)); b = Math.max(1, Math.round(b)); if (canvas.width !== a || canvas.height !== b) { canvas.width = a; canvas.height = b; } w = a; high = b; },
    globe: (c, e) => { start(globe, c, e); const u = globe.u, [R, U, N] = e.world, turn = v => [0, 1, 2].map(i => R[i] * v[0] + U[i] * v[1] + N[i] * v[2]); gl.uniformMatrix3fv(u.B, false, [...turn(c.r), ...turn(c.u), ...turn(c.f)]); gl.uniform3fv(u.N, e.up); gl.uniform1f(u.H, e.height); gl.uniform1f(u.h, e.h); gl.uniform3fv(u.S, e.sunWorld); gl.drawArrays(gl.TRIANGLES, 0, 3); },
    field: (c, e) => { start(field, c, e); const u = field.u; gl.uniformMatrix3fv(u.B, false, [...c.r, ...c.u, ...c.f]); gl.uniformMatrix3fv(u.W, false, e.world.flat()); gl.uniform3fv(u.eye, c.o); gl.uniform3fv(u.S, e.sun); gl.uniform4fv(u.plane, e.plane); gl.uniform2fv(u.way, e.way); gl.uniform1f(u.RUN, e.run); gl.uniform1f(u.HALF, e.half); gl.uniform1f(u.BASE, e.base); gl.uniform1f(u.town, e.town); gl.drawArrays(gl.TRIANGLES, 0, 3); },
    // Solid shapes. `turn` holds the shape's own right, up and forward directions.
    solid: (what, at, size, turn, { kind = 0, tint = [1, 1, 1], alpha = 1, glow = 1 } = {}) => {
      const u = solid.u; gl.useProgram(solid.p); gl.enable(gl.DEPTH_TEST); gl.depthMask(kind !== 1); if (kind === 1) { gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); } else gl.disable(gl.BLEND);
      gl.uniformMatrix3fv(u.M, false, turn.flat()); gl.uniformMatrix3fv(u.V, false, [...cam.r, ...cam.u, ...cam.f]); gl.uniform3f(u.P, at[0] - cam.o[0], at[1] - cam.o[1], at[2] - cam.o[2]); gl.uniform1f(u.size, size); gl.uniform4fv(u.lens, lens); gl.uniform3fv(u.S, env.sun); gl.uniform3fv(u.haze, env.haze); gl.uniform3fv(u.tint, tint); gl.uniform1f(u.day, env.day); gl.uniform1f(u.fog, env.fog); gl.uniform1f(u.alpha, alpha); gl.uniform1f(u.glow, glow); gl.uniform1i(u.kind, kind);
      gl.bindVertexArray(what.vao); gl.drawArrays(gl.TRIANGLES, 0, what.n); gl.depthMask(true);
    },
    jet, legs, hoop, square: frame_,
    // Soft things, far to near: [x, y, z, size, r, g, b, a, 0 for a light or 1 for cloud, seed]
    soft: list => {
      const f = cam.f, o = cam.o, seen = []; for (const s of list) { const z = (s[0] - o[0]) * f[0] + (s[1] - o[1]) * f[1] + (s[2] - o[2]) * f[2]; if (z > env.near) seen.push([z, s]); } seen.sort((a, b) => b[0] - a[0]); const n = Math.min(MOST, seen.length), from = seen.length - n;
      for (let i = 0; i < n; i++) { const [z, s] = seen[from + i], at = i * 10; for (let j = 0; j < 10; j++) bits[at + j] = s[j]; bits[at] -= o[0]; bits[at + 1] -= o[1]; bits[at + 2] -= o[2]; if (!s[8]) bits[at + 3] = Math.max(s[3], z / bold * 2.6); /* far lights never shrink below a dot */ }
      gl.useProgram(soft.p); gl.enable(gl.DEPTH_TEST); gl.depthMask(false); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.bindBuffer(gl.ARRAY_BUFFER, many); gl.bufferSubData(gl.ARRAY_BUFFER, 0, bits, 0, n * 10); const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], sx = dot(env.sun, cam.r), sy = dot(env.sun, cam.u), l = Math.hypot(sx, sy) || 1;
      gl.uniformMatrix3fv(soft.u.V, false, [...cam.r, ...cam.u, ...cam.f]); gl.uniform4fv(soft.u.lens, lens); gl.uniform2f(soft.u.sun, sx / l, sy / l); gl.uniform1f(soft.u.T, env.time); gl.bindVertexArray(softs); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n); gl.depthMask(true);
    },
    end: () => gl.getExtension('WEBGL_lose_context')?.loseContext(),
  };
  return G;
};
