// The Earth itself: one full-screen shader that traces a sphere, so it stays round and sharp at any zoom.
// makeEarth(canvas) returns null when WebGL2 is missing; the app then draws a plain globe instead.
const makeEarth = canvas => {
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance' });
  if (!gl) return null;
  const vs = '#version 300 es\nin vec2 p;void main(){gl_Position=vec4(p,0.,1.);}';
  const fs = `#version 300 es
precision highp float; out vec4 o;
uniform vec2 C, V; uniform float R, K, T, D; uniform vec3 S; uniform int M;
uniform sampler2D night, day, mask;
const float PI = 3.14159265;
float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
void main(){
  vec2 f = gl_FragCoord.xy, p = (f - C) / R; float r = length(p);
  // space: a faint blue haze and two layers of stars that drift as the globe turns
  vec3 sky = mix(vec3(.030,.034,.042), vec3(.036,.062,.092), exp(-r * .55));
  if (M == 3) { o = vec4(.031, .043, .055, 1.); return; }
  for (int i = 0; i < 2; i++) {
    float cell = (i == 0 ? 34. : 71.) * D; vec2 q = f + vec2(V.x, V.y) * (i == 0 ? 60. : 110.) * D, id = floor(q / cell);
    float h = hash(id + float(i) * 17.); vec2 at = (id + .2 + .6 * vec2(hash(id + 3.1), hash(id + 7.7))) * cell;
    sky += step(.45, h) * smoothstep((.5 + h * .75) * D, 0., length(q - at)) * (.25 + .75 * h) * (.75 + .25 * sin(T * (1. + h * 2.) + h * 40.));
  }
  vec2 L = normalize(vec2(-.55, .83));
  float side = .55 + .45 * dot(p / max(r, .001), L);
  float halo = exp(-(max(r, 1.) - 1.) * 9.) * .55 + exp(-(max(r, 1.) - 1.) * 40.) * .5;
  vec3 outer = sky + vec3(.22, .56, 1.) * halo * side;
  float edge = smoothstep(1. + 1. / R, 1. - 1. / R, r);
  if (edge <= 0.) { o = vec4(outer, 1.); return; }
  float z = sqrt(max(0., 1. - r * r));
  float y1 = p.y * cos(V.y) + z * sin(V.y), z1 = -p.y * sin(V.y) + z * cos(V.y);
  float lat = asin(clamp(y1, -1., 1.)), lon = V.x + atan(p.x, z1);
  vec2 uv = vec2(fract(lon / (2. * PI) + .5), .5 - lat / PI);
  float lod = log2(4096. / (2. * PI * R)) - log2(max(z, .2)) - .3;
  vec3 m = textureLod(mask, uv, max(0., lod - 1.)).rgb, col;
  vec3 g = vec3(cos(lat) * sin(lon), y1, cos(lat) * cos(lon));
  vec3 n = vec3(p, z), l = normalize(vec3(-.5, .62, .6)); float lamp = max(0., dot(n, l));
  if (M == 2) {
    float step_ = radians(1.5) / exp2(floor(log2(max(K, 1.)) + .35));
    float row = (floor(lat / step_) + .5) * step_, cnt = max(1., floor(2. * PI * cos(row) / step_)), w = 2. * PI / cnt;
    float lc = (floor((lon + PI) / w) + .5) * w - PI;
    vec2 d = vec2((lon - lc) * cos(row), lat - row) / step_;
    vec3 c = textureLod(mask, vec2(fract(lc / (2. * PI) + .5), .5 - row / PI), 0.).rgb;
    float aa = 1. / (R * step_ * max(z, .25)), dotv = smoothstep(.34 + aa, .34 - aa, length(d));
    col = mix(vec3(.030, .042, .056), vec3(.070, .098, .125), lamp);
    col = mix(col, mix(vec3(.36, .43, .50), vec3(.56, .83, 1.), c.g) * (.45 + .7 * lamp), dotv * step(.5, c.r));
  } else {
    vec3 nt = textureLod(night, uv, max(0., lod)).rgb, dy = textureLod(day, uv, max(0., lod)).rgb;
    float grey = dot(dy, vec3(.3, .5, .2)), lights = smoothstep(.12, .46, nt.r);
    vec3 dark = vec3(.012, .034, .066) * (.7 + .8 * lamp) + vec3(.13, .19, .26) * grey * (.5 + .9 * lamp) * mix(.55, 1.25, m.r);
    dark += vec3(.020, .060, .095) * m.g + vec3(1., .76, .46) * lights * 1.7 + nt * .34;
    float spec = pow(max(0., dot(reflect(-l, n), vec3(0., 0., 1.))), 22.) * (1. - m.r);
    dark += vec3(.16, .32, .48) * spec * .5;
    if (M == 1) {
      float s = dot(g, S), dl = smoothstep(-.10, .22, s);
      vec3 lit = pow(dy, vec3(.92)) * (.30 + 1.0 * max(0., s)) * 1.12;
      lit += vec3(1., .42, .16) * exp(-pow((s - .04) * 11., 2.)) * .10;
      col = mix(dark, lit, dl);
    } else col = dark;
    col += vec3(.45, .70, .90) * m.b * (M == 1 ? .10 : .13);
  }
  float rim = pow(1. - z, 3.2);
  col = col * (1. - rim * .35) + vec3(.20, .52, 1.) * rim * (.35 + .75 * side);
  o = vec4(mix(outer, col, edge), 1.);
}`;
  const prog = gl.createProgram();
  for (const [t, s] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const sh = gl.createShader(t); gl.shaderSource(sh, s); gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) { console.error(gl.getShaderInfoLog(sh)); return null; }
    gl.attachShader(prog, sh);
  }
  gl.linkProgram(prog); if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;
  gl.useProgram(prog);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const at = gl.getAttribLocation(prog, 'p'); gl.enableVertexAttribArray(at); gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 0, 0);
  const u = n => gl.getUniformLocation(prog, n), U = Object.fromEntries(['C', 'V', 'R', 'K', 'T', 'D', 'S', 'M'].map(n => [n, u(n)]));
  const tex = ['night', 'day', 'mask'].map((n, i) => {
    const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t); gl.uniform1i(u(n), i);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, 1, 1, 0, gl.RGB, gl.UNSIGNED_BYTE, new Uint8Array(3)); return t;
  });
  const fill = (i, src) => {
    gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, tex[i]); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, src); gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  };
  const image = async url => { const i = new Image(); i.src = url; await i.decode(); return i; };
  const E = {
    ready: false, lost: false,
    mask: src => fill(2, src),
    load: () => Promise.all([image('night.jpg'), image('day.jpg')]).then(([n, d]) => { fill(0, n); fill(1, d); E.ready = true; }),
    // Direction of the sun right now, in the same axes the shader uses for the ground.
    sun: () => {
      const d = new Date(), n = (d - Date.UTC(d.getUTCFullYear(), 0, 0)) / 864e5, b = 2 * Math.PI * (n - 81) / 365;
      const eot = 9.87 * Math.sin(2 * b) - 7.53 * Math.cos(b) - 1.5 * Math.sin(b), h = d.getUTCHours() + d.getUTCMinutes() / 60;
      const lon = -15 * (h - 12 + eot / 60) * Math.PI / 180, lat = 23.44 * Math.sin(b) * Math.PI / 180;
      return [Math.cos(lat) * Math.sin(lon), Math.sin(lat), Math.cos(lat) * Math.cos(lon)];
    },
    draw: ({ w, h, d, x, y, r, lon, lat, k, look, t }) => {
      if (canvas.width !== Math.round(w * d) || canvas.height !== Math.round(h * d)) { canvas.width = Math.round(w * d); canvas.height = Math.round(h * d); }
      gl.viewport(0, 0, canvas.width, canvas.height);
      const mode = look === 'flat' ? 3 : look === 'dots' || !E.ready ? 2 : look === 'live' ? 1 : 0;
      gl.uniform2f(U.C, x * d, (h - y) * d); gl.uniform1f(U.R, r * d); gl.uniform2f(U.V, lon * Math.PI / 180, lat * Math.PI / 180);
      gl.uniform1f(U.K, k); gl.uniform1f(U.T, t); gl.uniform1f(U.D, d); gl.uniform3fv(U.S, E.sun()); gl.uniform1i(U.M, mode);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
  };
  canvas.addEventListener('webglcontextlost', () => { E.lost = true; });
  return E;
};
