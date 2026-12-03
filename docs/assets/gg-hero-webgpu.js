// CARC homepage hero: Route 66 under New Mexico skies, as a live three.js scene.
//
// WebGPURenderer with TSL node materials; three.js falls back to WebGL2 on its own.
// Loaded by web/index.html only after the page has painted, and only when the visitor
// has not asked to save data. If anything here throws, the page keeps the SVG/D3 hero.
//
// Scene: neon CARC sign with chasing bulbs and an OPEN placard, an atom, 6,380 instanced
// stars (one per CPU core, cyan for the 80 GPUs), mesas after Enchanted Mesa near Acoma,
// junipers and desert scrub, and Lobo and Sparky's turquoise '59 Eldorado Biarritz, which
// slides into a broadside stop, U-turns and drives away. Daylight follows the seasons.
import * as THREE from 'three/webgpu';
import * as T from 'three/tsl';
import {bloom} from 'three/addons/tsl/display/BloomNode.js';

// meteorological seasons for New Mexico: Dec-Feb winter, Mar-May spring, Jun-Aug summer, Sep-Nov fall
const SEASONS = ['Winter', 'Spring', 'Summer', 'Fall'];
const seasonOfDate = d => [0, 0, 1, 1, 1, 2, 2, 2, 3, 3, 3, 0][d.getMonth()];
const carSvg = name => fetch(new URL(`gg-eldorado-${name}.svg`, import.meta.url)).then(r => { if (!r.ok) throw new Error(`${name} car: HTTP ${r.status}`); return r.text(); });

/**
 * @param {object} o
 * @param {HTMLElement} o.hero      the hero section (pointer parallax, visibility)
 * @param {HTMLElement} o.host      element the canvas goes into
 * @param {{motion: HTMLButtonElement, season: HTMLButtonElement}} o.controls
 * @param {() => boolean} o.isDark  current site theme
 */
export async function startHero({hero, host, controls, isDark}) {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let night = isDark(), timeScale = reduce ? 0 : 1;
  let season = seasonOfDate(new Date());
  try { const q = SEASONS.findIndex(n => n.toLowerCase() === new URLSearchParams(location.search).get('season')); if (q >= 0) season = q; } catch(e) {}
  const [CAR_FRONT, CAR_AWAY, CAR_SIDE] = await Promise.all(['front', 'rear', 'side'].map(carSvg));

  const {uniform, uv, vec3, color, mix, smoothstep, step, fract, sin, abs, length, positionLocal, normalize, texture, instancedBufferAttribute, pass, fog, rangeFogFactor, float, vec2, positionWorld, cameraPosition, mx_noise_float, mx_fractal_noise_float, dot, vec4} = T;

  const renderer = new THREE.WebGPURenderer({antialias:true});
  await renderer.init();   // throws without WebGPU or WebGL2; the caller keeps the SVG hero
  const pr = Math.min(devicePixelRatio, 2);
  renderer.setPixelRatio(pr);
  host.appendChild(renderer.domElement);
  hero.dataset.renderer = renderer.backend.isWebGPUBackend ? 'webgpu' : 'webgl2';

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(50, 1, .5, 6000);
  const uTime = uniform(0), uNight = uniform(night ? 1 : 0), uNeon = uniform(3);
  // night palette, then one daytime palette per season (winter, spring, summer, fall)
  const NIGHT = {top:'#04060c', hor:'#16424c', ground:'#0b0e14', mesa:'#0f131c', talus:'#0c1017', juni:'#06080c', far:'#122a33', road:'#191d26', fog:'#102a32', snow:'#40525c', tint:'#56696e'};
  const DAYS = [
    {top:'#3a8cc2', hor:'#dfe6e6', ground:'#c2a27f', mesa:'#d0a27c', talus:'#a88a70', juni:'#45513a', far:'#aeb1b6', road:'#6d6a66', fog:'#dde2e0', snow:'#fbfdff', tint:'#ece4d6'},
    {top:'#4c9cc6', hor:'#efdfbb', ground:'#c99c66', mesa:'#d4a277', talus:'#ae8767', juni:'#4b5a38', far:'#bfb29c', road:'#6d675f', fog:'#e9d7b0', snow:'#f7f3ea', tint:'#ffffff'},
    {top:'#2f8fae', hor:'#e8d9b4', ground:'#c4925d', mesa:'#d29c70', talus:'#a98262', juni:'#435533', far:'#97a083', road:'#68625a', fog:'#ddd4b8', snow:'#f7f3ea', tint:'#ffffff'},
    {top:'#2b82be', hor:'#f1dcb0', ground:'#c79661', mesa:'#d89e6c', talus:'#ad8463', juni:'#4a5537', far:'#b9a587', road:'#6d675f', fog:'#e9d5ad', snow:'#f7f3ea', tint:'#fff6e6'}
  ];
  const U = {}, CN = {}, CD = {}, CS = DAYS.map(() => ({}));
  for (const k in NIGHT) { CN[k] = new THREE.Color(NIGHT[k]); CD[k] = new THREE.Color(); DAYS.forEach((d, i) => CS[i][k] = new THREE.Color(d[k])); U[k] = uniform(new THREE.Color()); }
  // season weights (x winter, y spring, z summer, w fall); the day-only versions fade out at night
  const sw = [0, 0, 0, 0]; sw[season] = 1;
  const uSeas = uniform(new THREE.Vector4(...sw)), uDay = uniform(night ? 0 : 1);
  const wWin = uSeas.x.mul(uDay), wSpr = uSeas.y.mul(uDay), wSum = uSeas.z.mul(uDay), wFal = uSeas.w.mul(uDay);
  const uSnowLine = uniform(150);
  scene.fogNode = fog(U.fog, rangeFogFactor(60, 2400));
  const flat = (node, opts = {}) => { const m = new THREE.MeshBasicNodeMaterial(opts); m.colorNode = node; return m; };

  // sky dome
  const skyMat = flat(mix(U.hor, U.top, smoothstep(-.02, .5, normalize(positionLocal).y)), {side:THREE.BackSide, fog:false, depthWrite:false});
  const sky = new THREE.Mesh(new THREE.SphereGeometry(4000, 32, 16), skyMat); sky.renderOrder = -2; scene.add(sky);

  // ground and Route 66, with procedural detail that fades out with distance
  const pw = positionWorld;
  const nearK = float(1).sub(smoothstep(20, 240, length(pw.xz.sub(cameraPosition.xz))));
  const patches = mx_fractal_noise_float(vec3(pw.x.mul(.011), pw.z.mul(.011), 1.7), 4).mul(.5).add(.5);
  const grain = mx_noise_float(vec3(pw.x.mul(2.4), pw.z.mul(2.4), 0)).mul(.5).add(.5);
  const pebble = smoothstep(.62, .78, mx_noise_float(vec3(pw.x.mul(7), pw.z.mul(7), 4)));
  const ripple = sin(pw.x.mul(.85).add(pw.z.mul(.3)).add(patches.mul(10))).mul(.5).add(.5);
  const wash = smoothstep(.55, .75, mx_fractal_noise_float(vec3(pw.x.mul(.03), pw.z.mul(.006), 8), 3).mul(.5).add(.5));
  const groundCol = U.ground.mul(patches.mul(.34).add(.78)).mul(ripple.mul(.1).mul(nearK).add(.95))
    .mul(grain.sub(.5).mul(.28).mul(nearK).add(1)).mul(pebble.mul(-.3).mul(nearK).add(1)).mul(wash.mul(.12).add(1));
  // winter: patchy snow left over from the last storm
  const snowPatch = smoothstep(.56, .63, mx_fractal_noise_float(vec3(pw.x.mul(.08), pw.z.mul(.08), 3), 3).mul(.5).add(.5).add(grain.sub(.5).mul(.12))).mul(wWin).mul(.9);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(8000, 8000), flat(mix(groundCol, U.snow.mul(grain.mul(.08).add(.92)), snowPatch))); ground.rotation.x = -Math.PI / 2; scene.add(ground);
  const dash = step(abs(uv().x.sub(.5)), float(.012)).mul(step(.55, fract(uv().y.mul(160))));
  const edge = step(float(.47), abs(uv().x.sub(.5))).mul(.35);
  const asphalt = mx_noise_float(vec3(pw.x.mul(3.2), pw.z.mul(3.2), 5)).mul(.5).add(.5);
  const patchwork = mx_fractal_noise_float(vec3(pw.x.mul(.06), pw.z.mul(.02), 9), 3).mul(.5).add(.5);
  const crack = smoothstep(.012, 0, abs(mx_noise_float(vec3(pw.x.mul(1.8), pw.z.mul(.55), 2)))).mul(nearK).mul(.16);
  const tarmac = U.road.mul(asphalt.sub(.5).mul(.3).mul(nearK).add(1)).mul(patchwork.mul(.18).add(.91)).mul(crack.mul(-1).add(1));
  const dust = smoothstep(.36, .5, abs(uv().x.sub(.5))).mul(.55);
  const roadCol = mix(mix(mix(tarmac, U.ground, dust), color('#d9d3c4').mul(asphalt.mul(.2).add(.85)), dash), color('#8a8578'), edge);
  const road = new THREE.Mesh(new THREE.PlaneGeometry(8, 900), flat(roadCol, {polygonOffset:true, polygonOffsetFactor:-4, polygonOffsetUnits:-4}));
  road.rotation.x = -Math.PI / 2; road.position.set(0, .05, -440); scene.add(road);

  // mesas: sheer jointed sandstone cliffs under a caprock, on broad talus aprons dotted with juniper (after Enchanted Mesa, near Acoma)
  const cut = (pts, z, col) => { const s = new THREE.Shape(pts.map(p => new THREE.Vector2(p[0], p[1]))); const m = new THREE.Mesh(new THREE.ShapeGeometry(s), flat(col)); m.position.z = z; scene.add(m); return m; };
  const pl = positionLocal, n3 = (a, b, c) => mx_noise_float(vec3(a, b, c)), n01 = (a, b, c) => n3(a, b, c).mul(.5).add(.5);
  let seed = 7; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const strata = top => {
    const wob = n3(pl.x.mul(.05), pl.y.mul(.09), top).mul(2.2);
    const band = sin(pl.y.mul(.62).add(wob)).mul(.5).add(.5);
    const fine = n01(pl.x.mul(.6), pl.y.mul(1.4), top * 2);
    return U.talus.mul(band.mul(.16).add(.88)).mul(fine.mul(.12).add(.94));
  };
  const cliffMat = (h, th, xl, xr, sd, bedK) => {
    const x = pl.x, y = pl.y;
    const column = n01(x.mul(.3), y.mul(.02), sd);
    const broad = n01(x.mul(.07), y.mul(.008), sd + 4);
    const breaks = smoothstep(.3, .6, n01(x.mul(.2), y.mul(.07), sd + 7));
    const joint = smoothstep(.07, 0, abs(n3(x.mul(.2), y.mul(.01), sd + 5))).mul(breaks.mul(.6).add(.4));
    const joint2 = smoothstep(.05, 0, abs(n3(x.mul(.45), y.mul(.018), sd + 6))).mul(breaks);
    const recess = smoothstep(.62, .78, n01(x.mul(.13), y.mul(.012), sd + 14));
    const sunlit = smoothstep(th, h, y);
    const fine = n01(x.mul(1.1), y.mul(.18), sd + 2);
    const bed = sin(y.mul(1.3).add(n3(x.mul(.05), y.mul(.05), sd + 1).mul(2))).mul(.5).add(.5);
    const varnish = smoothstep(.62, .86, n01(x.mul(.55), y.mul(.006), sd + 9)).mul(smoothstep(th, h, y));
    const foot = smoothstep(th, th + (h - th) * .45, y);
    const capT = (h - th) * .2;
    const cap = smoothstep(h - capT, h - capT * .75, y);
    const under = smoothstep(capT * .3, 0, abs(y.sub(h - capT * 1.05)));
    const side = float(1).sub(smoothstep(xl + 16, xl + 3, x).mul(.3)).add(smoothstep(xr - 5, xr - .5, x).mul(.06));
    const rock = U.mesa.mul(column.mul(.3).add(.83)).mul(broad.mul(.16).add(.92)).mul(float(1).sub(recess.mul(.22))).mul(sunlit.mul(.12).add(.95)).mul(fine.mul(.1).add(.95)).mul(bed.mul(bedK).add(1 - bedK / 2))
      .mul(float(1).sub(joint.mul(.38)).sub(joint2.mul(.18))).mul(float(1).sub(varnish.mul(.22)))
      .mul(foot.mul(.2).add(.82)).mul(cap.mul(.12).add(1)).mul(float(1).sub(under.mul(.25))).mul(side);
    const dusting = smoothstep(h - 1.6, h - .3, y).add(smoothstep(.82, .96, bed).mul(smoothstep(.55, .7, n01(x.mul(.25), y.mul(.3), sd + 12))).mul(.7)).min(1);
    return mix(rock, U.snow, dusting.mul(wWin).mul(.9));
  };
  const talusMat = (th, sd) => {
    const x = pl.x, y = pl.y, ht = y.div(th);
    const tone = n01(x.mul(.5), y.mul(.7), sd + 20);
    const lit = smoothstep(.35, .55, n3(x.mul(1.3), y.mul(2), sd + 21));
    const shadow = smoothstep(.35, .55, n3(x.mul(1.3), y.add(.45).mul(2), sd + 21)).sub(lit).max(0);
    const juniper = smoothstep(.74, .8, n01(x.mul(.42), y.mul(.75), sd + 30)).mul(float(1).sub(smoothstep(.85, 1.1, ht)));
    const scree = mix(U.talus, U.mesa.mul(.95), ht.mul(.45).min(.6)).mul(tone.mul(.22).add(.89)).mul(lit.mul(.14).add(1)).mul(float(1).sub(shadow.mul(.32)));
    const snow = smoothstep(.6, .7, n01(x.mul(.16), y.mul(.3), sd + 40)).mul(wWin).mul(.8);
    return mix(mix(scree, U.snow, snow), U.juni.mul(tone.mul(.3).add(.85)), juniper);
  };
  const butte = ({x0, xl, xr, x1, h, th, z, sd, bedK = .07}) => {
    const jag = () => rnd() - .5;
    const wall = (xb, dir) => {
      const p = [];
      for (let i = 0; i <= 10; i++) p.push([xb + dir * i * .16 + jag() * 2.2, th * .4 + (h - 3 - th * .4) * i / 10]);
      p.push([xb + dir * 2.4, h - 2.6], [xb + dir * .2, h - 2.1], [xb + dir * .5, h]);   // undercut below an overhanging caprock lip
      return p;
    };
    const top = []; for (let x = xl + 3; x < xr - 3; x += 3 + rnd() * 4) top.push([x, h + jag() * .6 - (rnd() < .07 ? 1.2 : 0)]);
    cut([[xl - 2, 0], ...wall(xl, 1), ...top, ...wall(xr, -1).reverse(), [xr + 2, 0]], z, cliffMat(h, th, xl, xr, sd, bedK));
    const T = [[x0, 0]], N = 18, apron = (t, xs) => [xs, th * t ** 1.7 + rnd() * .9 * t];
    for (let i = 1; i <= N; i++) T.push(apron(i / N, x0 + (xl + 4 - x0) * i / N));
    for (let x = xl + 8; x < xr - 8;) {
      if (rnd() < .14) { const w = 2.5 + rnd() * 3; T.push([x, th + jag()], [x + w, th + 4 + rnd() * 6], [x + 2 * w, th + jag()]); x += 2 * w + 3; }   // scree cone up a gully
      else { T.push([x, th + jag() * 2]); x += 4 + rnd() * 5; }
    }
    for (let i = N; i >= 1; i--) T.push(apron(i / N, x1 - (x1 - (xr - 4)) * i / N));
    T.push([x1, 0]);
    cut(T, z + .8, talusMat(th, sd));
  };
  butte({x0:-276, xl:-228, xr:-112, x1:-66, h:62, th:21, z:-300, sd:3});
  butte({x0:38, xl:98, xr:196, x1:252, h:37, th:19, z:-340, sd:8, bedK:.16});
  cut([[-60,0],[-30,14],[10,9],[40,16],[80,0]], -380, strata(16));
  // far ranges: a snowline that moves with the seasons, golden aspen stands in fall
  const peaks = [[-2600, 0]]; for (let x = -2600; x <= 2600; x += 90 + rnd() * 120) peaks.push([x, 60 + rnd() * 150]); peaks.push([2600, 0]);
  const ridge = mx_fractal_noise_float(vec3(pl.x.mul(.012), pl.y.mul(.03), 11), 3).mul(.5).add(.5);
  const farBase = U.far.mul(smoothstep(0, 210, pl.y).mul(.16).add(.9)).mul(ridge.mul(.14).add(.93));
  const aspen = smoothstep(.58, .72, n01(pl.x.mul(.035), pl.y.mul(.08), 17)).mul(smoothstep(70, 90, pl.y)).mul(float(1).sub(smoothstep(140, 160, pl.y))).mul(wFal);
  const snowline = smoothstep(uSnowLine, uSnowLine.add(5), pl.y.add(n3(pl.x.mul(.04), pl.y.mul(.015), 13).mul(16)));
  cut(peaks, -1500, mix(mix(farBase, color('#e8a72a').mul(1.15), aspen), U.snow, snowline));

  // stars: one sprite per core, cyan for GPUs
  const N = 6380, pos = new Float32Array(N * 3), rd = new Float32Array(N * 4);
  for (let i = 0; i < N; i++) {
    const y = .03 + .97 * rnd() ** 1.3, r = Math.sqrt(1 - y * y), th = rnd() * Math.PI * 2;
    pos.set([3500 * r * Math.cos(th), 3500 * y, 3500 * r * Math.sin(th)], i * 3);
    rd.set([rnd(), rnd(), i >= 6300 ? 1 : 0, rnd()], i * 4);
  }
  const P = instancedBufferAttribute(new THREE.InstancedBufferAttribute(pos, 3));
  const R = instancedBufferAttribute(new THREE.InstancedBufferAttribute(rd, 4));
  const load = sin(uTime.mul(R.y.mul(1.6).add(.25)).add(R.x.mul(6.283))).mul(.5).add(.5);
  const starMat = new THREE.PointsNodeMaterial({transparent:true, depthWrite:false, fog:false, sizeAttenuation:false});
  starMat.positionNode = P;
  starMat.sizeNode = mix(mix(1.3, 2.8, R.w), 5.0, R.z).mul(load.mul(.55).add(.55)).mul(pr);
  starMat.colorNode = mix(color('#f7efdf'), color('#3fd6e4').mul(2.4), R.z).mul(load.mul(.7).add(.45));
  starMat.opacityNode = float(1).sub(smoothstep(.2, .5, length(uv().sub(.5)))).mul(uNight);
  const stars = new THREE.Sprite(starMat); stars.count = N; stars.frustumCulled = false; stars.renderOrder = -1; scene.add(stars);

  // canvas helpers
  const canvasTex = (w, h, draw, k = 2) => { const c = document.createElement('canvas'); c.width = w * k; c.height = h * k; const g = c.getContext('2d'); g.scale(k, k); draw(g, w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };
  await Promise.all(['300px Righteous', '80px Pacifico'].map(f => document.fonts.load(f).catch(() => {})));
  const starburst = (cols) => canvasTex(256, 256, (g) => {
    g.translate(128, 128); g.lineCap = 'round';
    for (let i = 0; i < 9; i++) { const a = i / 9 * Math.PI * 2, L = 60 + (i % 3) * 30, c = cols[i % cols.length];
      g.strokeStyle = c; g.lineWidth = 5; g.beginPath(); g.moveTo(0, 0); g.lineTo(Math.cos(a) * L, Math.sin(a) * L); g.stroke();
      g.fillStyle = c; g.beginPath(); g.arc(Math.cos(a) * L, Math.sin(a) * L, 9, 0, 7); g.fill(); }
  });
  const spriteOf = (tex, size, x, y, z, spin, glow) => {
    const m = new THREE.SpriteNodeMaterial({transparent:true, depthWrite:false});
    m.colorNode = texture(tex).rgb.mul(glow); m.opacityNode = texture(tex).a; m.rotationNode = uTime.mul(spin);
    const s = new THREE.Sprite(m); s.scale.set(size, size, 1); s.position.set(x, y, z); scene.add(s); return s;
  };

  // desert scrub: high-res canvas billboards, instanced (bush and yucca follow the site's own SVG shapes)
  const prng = s => () => (s = s * 16807 % 2147483647) / 2147483647;
  // one-seed juniper foliage: lumpy dark blue-green tufts, lit from the right, with frosty blue berries
  const crown = (g, r, cx, cy, rx, ry, n) => {
    const lobe = a => 1 + .16 * Math.sin(a * 3 + 1.3) + .1 * Math.sin(a * 5 + .4), t = [];
    for (let i = 0; i < n; i++) { const a = r() * Math.PI * 2, d = Math.sqrt(r()), L = lobe(a); t.push([cx + Math.cos(a) * rx * d * L, cy + Math.sin(a) * ry * d * L, 9 + r() * 12]); }
    t.forEach(([x, y, z]) => { g.fillStyle = '#2c392f'; g.beginPath(); g.arc(x - 5, y + 7, z, 0, 7); g.fill(); });
    t.forEach(([x, y, z]) => { g.fillStyle = r() < .5 ? '#4b5b46' : '#414f3e'; g.beginPath(); g.arc(x, y, z * .85, 0, 7); g.fill(); });
    t.forEach(([x, y, z]) => { if ((x - cx) / rx + (cy - y) / ry > .1 && r() < .75) { g.fillStyle = r() < .5 ? '#66775a' : '#748364'; g.beginPath(); g.arc(x + 4, y - 5, z * .45, 0, 7); g.fill(); } });
    for (let i = 0; i < 600; i++) { const a = r() * 7, d = Math.sqrt(r()) * .95 * lobe(a); g.fillStyle = r() < .5 ? 'rgba(20,32,22,.4)' : 'rgba(150,172,122,.35)'; g.fillRect(cx + Math.cos(a) * rx * d, cy + Math.sin(a) * ry * d, 3, 3); }
    for (let i = 0; i < n / 8; i++) { const a = r() * 7, d = Math.sqrt(r()) * .9; g.fillStyle = r() < .6 ? '#93a2ad' : '#7d8c9a'; g.beginPath(); g.arc(cx + Math.cos(a) * rx * d, cy + Math.sin(a) * ry * d, 2.4, 0, 7); g.fill(); }
  };
  const plant = (draw) => canvasTex(512, 512, (g) => { g.lineCap = 'round'; g.lineJoin = 'round'; draw(g); });
  const SCRUB = {
    bush: plant(g => { g.translate(256, 400); g.scale(7.5, 7.5);
      [[0,0,22,14],[-16,4,14,10],[16,4,15,10],[0,-10,13,9]].forEach(([x,y,rx,ry]) => { const gr = g.createRadialGradient(x - rx * .3, y - ry * .5, 1, x, y, rx * 1.1); gr.addColorStop(0, '#b9c68c'); gr.addColorStop(1, '#6f7f4c'); g.fillStyle = gr; g.beginPath(); g.ellipse(x, y, rx, ry, 0, 0, 7); g.fill(); });
      g.fillStyle = 'rgba(0,0,0,.18)'; g.beginPath(); g.ellipse(5, 6, 13, 7, 0, 0, 7); g.fill();
      g.strokeStyle = '#7d8c56'; g.lineWidth = 1.4; [[-4,-16,-7,-24],[3,-17,5,-26],[10,-13,14,-20],[-12,-8,-17,-15]].forEach(([a,b,c,d]) => { g.beginPath(); g.moveTo(a, b); g.lineTo(c, d); g.stroke(); });
      g.fillStyle = '#d8d29a'; for (let i = 0; i < 26; i++) { g.beginPath(); g.arc(Math.sin(i * 7.3) * 26, Math.cos(i * 3.1) * 9 - 4, .7, 0, 7); g.fill(); } }),
    yucca: plant(g => { g.translate(256, 470); g.scale(9, 9);
      [[0,2,-20,-12,-3,-3],[0,2,-13,-22,-1,-4],[0,2,1,-26,3,-4],[0,2,14,-21,3,-3],[0,2,21,-10,4,-1],[0,2,-22,2,-4,3],[0,2,22,3,4,4],[0,2,-17,-17,-2,-3],[0,2,9,-24,2,-4]].forEach((p, i) => { g.fillStyle = i % 2 ? '#8ea36a' : '#a8bb80'; g.beginPath(); g.moveTo(p[0], p[1]); g.lineTo(p[2], p[3]); g.lineTo(p[4], p[5]); g.fill(); });
      g.strokeStyle = '#a69466'; g.lineWidth = 1.6; g.beginPath(); g.moveTo(0, -4); g.lineTo(0, -40); g.stroke();
      for (let i = 0; i < 9; i++) { g.fillStyle = i % 2 ? '#f3ecd2' : '#e4dab8'; g.beginPath(); g.ellipse((i % 3 - 1) * 2.4, -48 + i * 1.3, 1.6, 2.2, 0, 0, 7); g.fill(); } }),
    creosote: plant(g => { g.translate(256, 480);
      for (let i = 0; i < 34; i++) { const a = -Math.PI / 2 + (i / 33 - .5) * 2.2, L = 170 + 90 * Math.abs(Math.sin(i * 2.7)); const x = Math.cos(a) * L, y = Math.sin(a) * L;
        g.strokeStyle = '#6b5b45'; g.lineWidth = 3; g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(x * .4, y * .7, x, y); g.stroke();
        for (let j = 0; j < 7; j++) { const t = .35 + j * .1; g.fillStyle = j % 2 ? '#7f9152' : '#a2b46f'; g.beginPath(); g.ellipse(x * t + Math.sin(i + j) * 6, y * t, 9, 6, a, 0, 7); g.fill(); } } }),
    cholla: plant(g => { g.translate(256, 490);
      const seg = (x, y, a, n, w) => { if (n === 0) return; const L = 70 - (4 - n) * 8, x2 = x + Math.cos(a) * L, y2 = y + Math.sin(a) * L;
        g.strokeStyle = '#8d9a62'; g.lineWidth = w; g.beginPath(); g.moveTo(x, y); g.lineTo(x2, y2); g.stroke();
        g.strokeStyle = '#b8c48a'; g.lineWidth = w * .35; g.beginPath(); g.moveTo(x - 3, y); g.lineTo(x2 - 3, y2); g.stroke();
        g.fillStyle = '#efe9cf'; for (let k = 0; k < 10; k++) { g.beginPath(); g.arc(x + (x2 - x) * k / 10 + Math.sin(k * 5) * w * .5, y + (y2 - y) * k / 10, 1.6, 0, 7); g.fill(); }
        seg(x2, y2, a - .55, n - 1, w * .85); if (n > 1) seg(x2, y2, a + .6, n - 2, w * .8); };
      g.strokeStyle = '#5f5640'; g.lineWidth = 26; g.beginPath(); g.moveTo(0, 0); g.lineTo(0, -120); g.stroke();
      seg(0, -120, -Math.PI / 2 - .5, 3, 24); seg(0, -120, -Math.PI / 2 + .55, 3, 24); }),
    rock: plant(g => { g.translate(256, 470);
      g.fillStyle = '#a08f78'; g.beginPath(); g.moveTo(-200, 0); g.lineTo(-170, -110); g.lineTo(-60, -190); g.lineTo(70, -170); g.lineTo(180, -80); g.lineTo(205, 0); g.closePath(); g.fill();
      g.fillStyle = '#c4b499'; g.beginPath(); g.moveTo(-170, -110); g.lineTo(-60, -190); g.lineTo(70, -170); g.lineTo(-20, -100); g.closePath(); g.fill();
      g.fillStyle = '#7a6a56'; g.beginPath(); g.moveTo(70, -170); g.lineTo(180, -80); g.lineTo(205, 0); g.lineTo(40, 0); g.lineTo(-20, -100); g.closePath(); g.fill();
      g.strokeStyle = 'rgba(60,48,36,.5)'; g.lineWidth = 4; g.beginPath(); g.moveTo(-90, -60); g.lineTo(-30, -20); g.lineTo(10, -40); g.stroke(); }),
    junTree: plant(g => { g.translate(256, 500); const r = prng(3);
      g.strokeStyle = '#4e4033'; g.lineWidth = 24; g.beginPath(); g.moveTo(0, 0); g.bezierCurveTo(-16, -50, 14, -100, -4, -150); g.stroke();
      g.lineWidth = 13; g.beginPath(); g.moveTo(-4, -150); g.quadraticCurveTo(-50, -180, -92, -236); g.moveTo(-4, -150); g.quadraticCurveTo(34, -196, 62, -262); g.stroke();
      g.strokeStyle = '#8c7a66'; g.lineWidth = 3; [[-6, -10, -12, -70], [4, -30, 8, -110], [-2, -90, -8, -140]].forEach(([a, b, c, d]) => { g.beginPath(); g.moveTo(a, b); g.lineTo(c, d); g.stroke(); });
      crown(g, r, -78, -226, 92, 66, 120); crown(g, r, 70, -270, 80, 70, 100); crown(g, r, 0, -326, 156, 138, 280); }),
    junBush: plant(g => { g.translate(256, 490); const r = prng(9);
      g.strokeStyle = '#4e4033'; g.lineWidth = 9; [[-60, -50], [0, -70], [60, -46]].forEach(([x, y]) => { g.beginPath(); g.moveTo(x * .3, 0); g.lineTo(x, y); g.stroke(); });
      crown(g, r, -60, -110, 140, 100, 160); crown(g, r, 50, -130, 170, 115, 220); }),
    chamisa: plant(g => { g.translate(256, 486); const r = prng(11);
      for (let i = 0; i < 90; i++) { const a = -Math.PI / 2 + (r() - .5) * 2, L = 150 + r() * 90; g.strokeStyle = r() < .5 ? '#8d9a7a' : '#a3ad8c'; g.lineWidth = 3; g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(Math.cos(a) * L * .3, Math.sin(a) * L * .6, Math.cos(a) * L, Math.sin(a) * L * .9); g.stroke(); }
      for (let i = 0; i < 300; i++) { const a = -Math.PI * r(), d = .62 + r() * .4, x = Math.cos(a) * 205 * d, y = -55 + Math.sin(a) * 180 * d; g.fillStyle = ['#d9a91f', '#ebc232', '#f5d955'][Math.floor(r() * 3)]; g.beginPath(); g.arc(x, y, 7 + r() * 7, 0, 7); g.fill(); }
      for (let i = 0; i < 70; i++) { const a = -Math.PI * (.05 + r() * .5), d = .7 + r() * .3; g.fillStyle = '#fbe887'; g.beginPath(); g.arc(Math.cos(a) * 200 * d, -55 + Math.sin(a) * 176 * d, 4 + r() * 4, 0, 7); g.fill(); } }),
    mallow: plant(g => { g.translate(256, 496); const r = prng(5);
      for (let i = 0; i < 16; i++) { const a = -Math.PI / 2 + (r() - .5) * 1.2, L = 230 + r() * 180, ex = Math.cos(a) * L, ey = Math.sin(a) * L;
        g.strokeStyle = '#94a184'; g.lineWidth = 5; g.beginPath(); g.moveTo(0, 0); g.lineTo(ex, ey); g.stroke();
        for (let j = 0; j < 4; j++) { const t = .12 + j * .1; g.fillStyle = '#a9b697'; g.beginPath(); g.ellipse(ex * t + (j % 2 ? 14 : -14), ey * t, 18, 11, 0, 0, 7); g.fill(); }
        for (let j = 0; j < 6; j++) { const t = .5 + j * .09, x = ex * t + (j % 2 ? 9 : -9), y = ey * t; g.fillStyle = j % 3 ? '#ef7a45' : '#f39158'; g.beginPath(); g.arc(x, y, 14, 0, 7); g.fill(); g.fillStyle = '#fbc28f'; g.beginPath(); g.arc(x, y, 5, 0, 7); g.fill(); } } }),
    marigold: plant(g => { g.translate(256, 496); const r = prng(13);
      for (let i = 0; i < 22; i++) { const x = (r() - .5) * 300, y = -20 - r() * 50; g.fillStyle = r() < .5 ? '#a9b39a' : '#bcc4ae'; g.beginPath(); g.ellipse(x, y, 34, 18, (r() - .5), 0, 7); g.fill(); }
      for (let i = 0; i < 26; i++) { const bx = (r() - .5) * 260, x = bx + (r() - .5) * 60, y = -120 - r() * 120;
        g.strokeStyle = '#9aa58a'; g.lineWidth = 3; g.beginPath(); g.moveTo(bx, -30); g.lineTo(x, y); g.stroke();
        g.fillStyle = r() < .5 ? '#f4c534' : '#f7d24e'; for (let k = 0; k < 9; k++) { const a = k / 9 * Math.PI * 2; g.beginPath(); g.ellipse(x + Math.cos(a) * 14, y + Math.sin(a) * 14, 10, 5, a, 0, 7); g.fill(); }
        g.fillStyle = '#d18f1c'; g.beginPath(); g.arc(x, y, 7, 0, 7); g.fill(); } })
  };
  // seasonal look for the scrub: dry and straw-coloured in winter, flushed green in spring and after the monsoon
  const seasonal = c => { const l = dot(c, vec3(.3, .59, .11)); const dry = vec3(l.mul(1.12), l.mul(.98), l.mul(.74));
    return mix(mix(c, dry, wWin.mul(.6).add(wFal.mul(.3))), c.mul(vec3(.9, 1.08, .86)), wSum.mul(.7).add(wSpr.mul(.5))); };
  const scatter = (tex, n, minS, maxS, {near = 7, season: seas = false} = {}) => {
    const p = new Float32Array(n * 3), sc = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) {
      let x, z; do { z = near - (near + 433) * rnd() ** 1.45; x = (rnd() < .5 ? -1 : 1) * (5.6 + rnd() ** 1.25 * 190); } while (Math.hypot(x + 12, z + 22) < 4);
      const k = minS + (maxS - minS) * rnd(); p.set([x, 0, z], i * 3); sc.set([k, k], i * 2);
    }
    const m = new THREE.SpriteNodeMaterial({alphaTest:.5});
    m.positionNode = instancedBufferAttribute(new THREE.InstancedBufferAttribute(p, 3));
    m.scaleNode = instancedBufferAttribute(new THREE.InstancedBufferAttribute(sc, 2));
    m.colorNode = (seas ? seasonal(texture(tex).rgb) : texture(tex).rgb).mul(U.tint); m.opacityNode = texture(tex).a;
    const sp = new THREE.Sprite(m); sp.count = n; sp.center.set(.5, .06); sp.frustumCulled = false; scene.add(sp); return sp;
  };
  scatter(SCRUB.bush, 380, .9, 2.2, {season:true});
  scatter(SCRUB.creosote, 420, 1.2, 2.6, {season:true});
  scatter(SCRUB.yucca, 150, 1.4, 2.6, {season:true});
  scatter(SCRUB.cholla, 170, 1.5, 3, {season:true});
  scatter(SCRUB.rock, 320, .4, 1.6);
  scatter(SCRUB.junBush, 140, 1.6, 3.2, {near:-6});
  scatter(SCRUB.junTree, 70, 3.2, 6, {near:-18});
  // day-only seasonal plants: globemallow and desert marigold in spring, chamisa (rabbitbrush) in fall
  const SEASONAL = [[], [scatter(SCRUB.mallow, 340, 1, 1.9), scatter(SCRUB.marigold, 320, .8, 1.4)], [], [scatter(SCRUB.chamisa, 300, 1, 2.1)]];

  // the neon sign
  const sign = new THREE.Group(); sign.position.set(-12, 0, -22); sign.rotation.set(0, .28, -.07); scene.add(sign);
  const dark = flat(color('#151822'));
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(.16, .2, 9, 12), dark); pole.position.y = 4.5; sign.add(pole);
  const signTex = canvasTex(1024, 640, (g, w, h) => {
    g.fillStyle = '#12151f'; g.fillRect(0, 0, w, h);
    g.shadowColor = '#3fd6e4'; g.shadowBlur = 28; g.strokeStyle = '#3fd6e4'; g.lineWidth = 14; g.strokeRect(46, 46, w - 92, h - 92);
    g.textAlign = 'center'; g.shadowColor = '#f7efdf'; g.shadowBlur = 16; g.fillStyle = '#f7efdf'; g.font = '290px Righteous, sans-serif'; g.fillText('CARC', w / 2, 360);
    g.save(); g.translate(w / 2, 500); g.rotate(-.05); g.shadowColor = '#3fd6e4'; g.shadowBlur = 24; g.fillStyle = '#3fd6e4'; g.font = '76px Pacifico, cursive'; g.fillText('advanced research computing', 0, 0); g.restore();
  });
  const uFlick = uniform(1);
  const face = flat(texture(signTex).rgb.mul(uNeon).mul(uFlick));
  const panel = new THREE.Mesh(new THREE.BoxGeometry(9.6, 6, .45), [dark, dark, dark, dark, face, dark]); panel.position.y = 10.5; sign.add(panel);
  const bulbs = [];
  for (let i = 0; i < 16; i++) { const u = uniform(new THREE.Color()); const b = new THREE.Mesh(new THREE.SphereGeometry(.16, 12, 8), flat(u)); b.position.set(-4.5 + i * .6, 7.05, .3); sign.add(b); bulbs.push(u); }
  const WORDS = ['OPEN SCIENCE', 'OPEN SOURCE', 'OPEN 24 HOURS'];
  const pc = document.createElement('canvas'); pc.width = 1280; pc.height = 320;
  const drawPlacard = word => { const g = pc.getContext('2d'), w = 640, h = 160; g.setTransform(2, 0, 0, 2, 0, 0); g.clearRect(0, 0, w, h); g.save();
    g.fillStyle = '#12151f'; g.beginPath(); g.roundRect(12, 12, w - 24, h - 24, 64); g.fill();
    g.shadowColor = '#f7efdf'; g.shadowBlur = 16; g.strokeStyle = '#f7efdf'; g.lineWidth = 8; g.stroke();
    g.fillStyle = '#f7efdf'; g.font = '66px Righteous, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(word, w / 2, h / 2 + 4); g.restore(); };
  drawPlacard(WORDS[0]);
  const placardTex = new THREE.CanvasTexture(pc); placardTex.colorSpace = THREE.SRGBColorSpace; placardTex.anisotropy = 8;
  const placardNode = texture(placardTex);
  const placard = new THREE.Mesh(new THREE.PlaneGeometry(6, 1.5), flat(placardNode.rgb.mul(uNeon.mul(.8)), {transparent:true}));
  placard.material.opacityNode = placardNode.a; placard.position.set(-.4, 5.6, .32); placard.rotation.z = .05; sign.add(placard);
  const burstA = starburst(['#3fd6e4', '#ff4d6a', '#f7efdf']), burstB = starburst(['#ff4d6a', '#a7a8aa', '#3fd6e4']);
  const sb1 = spriteOf(burstA, 3.4, -15.6, 14.4, -22.8, .15, uNeon.mul(.7));
  const sb2 = spriteOf(burstB, 2.6, -8.2, 14.2, -20.6, -.2, uNeon.mul(.7));
  spriteOf(burstA, 70, -190, 260, -900, .05, uNeon.mul(.5));
  spriteOf(burstB, 52, 330, 180, -1100, -.04, uNeon.mul(.45));

  // atom
  const atom = new THREE.Group(); atom.position.set(-2, 46, -130); scene.add(atom);
  const ringCols = ['#a7a8aa', '#3fd6e4', '#ff4d6a'], electrons = [];
  ringCols.forEach((c, i) => {
    const ring = new THREE.Group(); ring.rotation.set(Math.PI / 2 + (i - 1) * .5, i * 1.05, 0);
    ring.add(new THREE.Mesh(new THREE.TorusGeometry(12, .07, 6, 160), flat(color(c).mul(uNeon.mul(.55)), {fog:false})));
    const e = new THREE.Mesh(new THREE.SphereGeometry(.55, 16, 12), flat(color(c).mul(uNeon), {fog:false})); ring.add(e);
    electrons.push(e); atom.add(ring);
  });
  atom.add(new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), flat(color('#f7efdf').mul(uNeon), {fog:false})));

  // daytime: sun and a monsoon cloud with rain
  const sunTex = canvasTex(256, 256, (g) => { const r = g.createRadialGradient(128, 128, 0, 128, 128, 128); r.addColorStop(0, 'rgba(255,248,220,1)'); r.addColorStop(.25, 'rgba(255,240,190,.95)'); r.addColorStop(1, 'rgba(247,233,184,0)'); g.fillStyle = r; g.fillRect(0, 0, 256, 256); });
  const sun = spriteOf(sunTex, 260, 420, 520, -1800, 0, float(1.3)); sun.material.opacityNode = texture(sunTex).a.mul(uDay); sun.material.fog = false;
  const cloudTex = canvasTex(512, 256, (g) => { g.fillStyle = '#f4f6f7'; [[256,150,200,46],[230,112,150,42],[280,80,110,36],[250,52,70,26]].forEach(([x,y,rx,ry]) => { g.beginPath(); g.ellipse(x, y, rx, ry, 0, 0, 7); g.fill(); }); g.fillStyle = '#c5d0da'; g.beginPath(); g.ellipse(256, 176, 210, 30, 0, 0, Math.PI); g.fill(); });
  const clouds = [[-60, 120, -520, 120], [110, 150, -760, 150]].map(([x, y, z, s]) => {
    const c = spriteOf(cloudTex, s, x, y, z, 0, float(1)); c.scale.y = s / 2; c.material.opacityNode = texture(cloudTex).a.mul(uDay);
    const rainMat = new THREE.MeshBasicNodeMaterial({transparent:true, depthWrite:false});
    rainMat.colorNode = color('#8fa5b5');
    rainMat.opacityNode = step(.62, fract(uv().y.mul(22).add(uTime.mul(1.4)))).mul(step(.72, fract(uv().x.mul(34)))).mul(uv().y).mul(.55).mul(wSum);
    const rain = new THREE.Mesh(new THREE.PlaneGeometry(s * .62, y), rainMat); rain.position.set(x, y / 2 - 4, z - 1); scene.add(rain);
    return c;
  });
  // fall: Balloon Fiesta over the mesas
  const balloonTex = cols => canvasTex(256, 320, (g) => {
    const env = new Path2D(); env.moveTo(110, 246); env.bezierCurveTo(70, 200, 20, 150, 22, 100); env.bezierCurveTo(24, 42, 72, 10, 128, 10); env.bezierCurveTo(184, 10, 232, 42, 234, 100); env.bezierCurveTo(236, 150, 186, 200, 146, 246); env.closePath();
    g.save(); g.clip(env);
    const hw = y => Math.sqrt(Math.max(0, 1 - ((y - 100) / (y < 100 ? 92 : 156)) ** 2));
    for (let i = -5; i < 5; i++) { g.fillStyle = cols[(i + 10) % cols.length]; g.beginPath();
      for (let y = 6; y <= 252; y += 6) g.lineTo(128 + 112 * Math.sin(i / 5 * Math.PI / 2) * hw(y), y);
      for (let y = 252; y >= 6; y -= 6) g.lineTo(128 + 112 * Math.sin((i + 1) / 5 * Math.PI / 2) * hw(y), y);
      g.fill(); }
    const sh = g.createLinearGradient(20, 0, 236, 0); sh.addColorStop(0, 'rgba(30,20,20,.38)'); sh.addColorStop(.6, 'rgba(30,20,20,0)'); sh.addColorStop(1, 'rgba(30,20,20,.12)'); g.fillStyle = sh; g.fillRect(0, 0, 256, 260);
    const hi = g.createRadialGradient(160, 70, 4, 160, 70, 90); hi.addColorStop(0, 'rgba(255,255,255,.4)'); hi.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = hi; g.fillRect(0, 0, 256, 260);
    g.restore();
    g.strokeStyle = '#4a3c30'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(112, 246); g.lineTo(117, 280); g.moveTo(144, 246); g.lineTo(139, 280); g.stroke();
    g.fillStyle = '#7a5634'; g.fillRect(115, 278, 26, 22); g.fillStyle = '#a07a50'; g.fillRect(115, 278, 26, 4);
  });
  const BAL = [['#ba0c2f', '#f7efdf'], ['#007a86', '#f2c43d', '#ff4d6a', '#f7efdf'], ['#e8743b', '#f3c63f', '#3d6fb6', '#7a3fa0', '#2f9e6a']].map(balloonTex);
  const balloons = [[-150, 110, -700, 22], [-60, 165, -950, 25], [40, 92, -600, 17], [175, 140, -820, 21], [265, 205, -1100, 28], [-265, 190, -1050, 25], [95, 235, -1250, 23], [-20, 70, -480, 11]].map(([x, y, z, sz], i) => {
    const b = spriteOf(BAL[i % 3], sz, x, y, z, 0, float(1)); b.scale.y = sz * 1.25; b.material.depthWrite = true; b.material.alphaTest = .5; b.userData.y = y; b.visible = false; return b;
  });
  SEASONAL[3].push(...balloons);

  // Lobo and Sparky's Cadillac, from the site's own SVG
  const loader = new THREE.TextureLoader();
  // Each view is a billboard. alphaTest drops the empty part of the quad, and with no depth write and a late draw
  // the quad can never cut a rectangle out of the stars, the dust or anything else behind it.
  const svgTex = (s, w = 2048, h = 1088) => { const t = loader.load('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(s.replace('<svg ', `<svg width="${w}" height="${h}" `))); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };
  const uRoll = uniform(0);
  const carSprite = (tex, w) => { const m = new THREE.SpriteNodeMaterial({transparent:true, depthWrite:false, alphaTest:.04}); m.colorNode = texture(tex).rgb.mul(mix(1, .8, uNight)); m.opacityNode = texture(tex).a; m.rotationNode = uRoll;
    const s = new THREE.Sprite(m); s.center.set(.5, .08); s.scale.set(w, 2.975, 1); s.renderOrder = 5; s.visible = false; s.userData.w = w; scene.add(s); return s; };
  const carFront = carSprite(svgTex(CAR_FRONT), 5.6), carAway = carSprite(svgTex(CAR_AWAY), 5.6), carSide = carSprite(svgTex(CAR_SIDE, 2048, 580), 10.5);
  const glowTex = canvasTex(128, 128, (g) => { const r = g.createRadialGradient(64, 64, 0, 64, 64, 64); r.addColorStop(0, 'rgba(255,250,230,1)'); r.addColorStop(1, 'rgba(255,250,230,0)'); g.fillStyle = r; g.fillRect(0, 0, 128, 128); });
  const lamps = [-1, 1].map(() => { const m = new THREE.SpriteNodeMaterial({transparent:true, depthWrite:false, blending:THREE.AdditiveBlending}); m.colorNode = color('#fff4d6').mul(2.5); m.opacityNode = texture(glowTex).a.mul(uNight); const s = new THREE.Sprite(m); s.scale.set(.9, .9, 1); s.renderOrder = 7; s.visible = false; scene.add(s); return s; });
  // dust kicked up by the slide and the wheelspin
  const puffTex = canvasTex(128, 128, (g) => { [[64, 70, 46], [44, 60, 30], [84, 58, 32], [62, 46, 30]].forEach(([x, y, r]) => { const gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, 'rgba(255,255,255,.9)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 128, 128); }); });
  const dustCol = mix(color('#e6d3ad'), color('#3b434c'), uNight);
  const puffs = Array.from({length:28}, () => { const a = uniform(0), m = new THREE.SpriteNodeMaterial({transparent:true, depthWrite:false}); m.colorNode = dustCol; m.opacityNode = texture(puffTex).a.mul(a); m.rotationNode = uniform(Math.random() * 6);
    const s = new THREE.Sprite(m); s.renderOrder = 6; s.visible = false; s.userData = {a, life:0, age:0, v:new THREE.Vector3(), k:1}; scene.add(s); return s; });
  let puffNext = 0;
  const puff = (x, z, spread, up) => { const p = puffs[puffNext++ % puffs.length], d = p.userData; d.age = 0; d.life = 1.4 + Math.random() * .8; d.k = .9 + Math.random() * .8;
    d.v.set((Math.random() - .5) * spread, up * (.4 + Math.random() * .6), (Math.random() - .3) * 1.2); p.position.set(x + (Math.random() - .5) * 1.2, .35, z + .4); p.visible = true; };
  // skid marks: four tyre tracks traced from the same yaw curve the car follows, revealed as it slides
  const SK = {x0:-8, x1:2, z0:-57, z1:-4};
  const skidAt = s => { const e = 1 - (1 - s) ** 2; return {x:-1.9 - 1.6 * e, z:-53 + 44 * e, th:Math.PI / 2 * (1 - (1 - s) ** 2.6)}; };
  const skidTex = canvasTex(256, 1024, (g) => {
    const W = 256, H = 1024, X = x => (x - SK.x0) / (SK.x1 - SK.x0) * W, Z = z => (SK.z1 - z) / (SK.z1 - SK.z0) * H;
    g.lineCap = 'round';
    [[3.06, 1.47], [3.06, -1.47], [-2.45, 1.47], [-2.45, -1.47]].forEach(([a, b], i) => {
      for (let k = 0; k < 120; k++) { const p = skidAt(k / 120), q = skidAt((k + 1) / 120);
        const w = (r) => [r.x + Math.sin(r.th) * a + Math.cos(r.th) * b, r.z + Math.cos(r.th) * a - Math.sin(r.th) * b];
        const [ax, az] = w(p), [bx, bz] = w(q), slip = Math.sin(p.th * 2) * .7 + .3;
        g.strokeStyle = `rgba(14,12,10,${(.22 + .5 * slip) * (i < 2 ? .7 : 1)})`; g.lineWidth = 7; g.beginPath(); g.moveTo(X(ax), Z(az)); g.lineTo(X(bx), Z(bz)); g.stroke(); }
    });
  }, 1);
  const uSkidZ = uniform(-99), uSkidA = uniform(0);
  const skidMat = new THREE.MeshBasicNodeMaterial({transparent:true, depthWrite:false, polygonOffset:true, polygonOffsetFactor:-6, polygonOffsetUnits:-6});
  skidMat.colorNode = color('#0e0c0a'); skidMat.opacityNode = texture(skidTex).a.mul(uSkidA).mul(step(pw.z, uSkidZ));
  const skid = new THREE.Mesh(new THREE.PlaneGeometry(SK.x1 - SK.x0, SK.z1 - SK.z0), skidMat);
  skid.rotation.x = -Math.PI / 2; skid.position.set((SK.x0 + SK.x1) / 2, .07, (SK.z0 + SK.z1) / 2); scene.add(skid);

  // post: bloom for the neon
  const pipeline = new THREE.RenderPipeline(renderer);
  const scenePass = pass(scene, camera), sceneColor = scenePass.getTextureNode('output');
  const glow = bloom(sceneColor, .8, .4, .78);
  pipeline.outputNode = vec4(sceneColor.rgb.add(glow.rgb), 1);   // always opaque: nothing on the page shows through

  // sizing and pointer parallax
  const fit = () => { const W = host.clientWidth, H = host.clientHeight; renderer.setSize(W, H); camera.aspect = W / Math.max(H, 1); camera.fov = camera.aspect < .9 ? 68 : 50; camera.updateProjectionMatrix(); };
  const ro = new ResizeObserver(fit); ro.observe(host); fit();
  const aim = {x:0, y:0}, look = {x:0, y:0};
  hero.addEventListener('pointermove', e => { const r = hero.getBoundingClientRect(); aim.x = (e.clientX - r.left) / r.width - .5; aim.y = (e.clientY - r.top) / r.height - .5; });
  hero.addEventListener('pointerleave', () => { aim.x = 0; aim.y = 0; });

  const ease = x => x * x * (3 - 2 * x);
  // the drive, 25 s: barrel in head-on, yaw into a 90 degree slide and stop broadside, U-turn and drive away
  // yaw th: 0 faces the camera, 90 is broadside with the nose to the right, 180 faces away
  const view = (x, z, th, bob) => {
    const d = th * 180 / Math.PI;
    const [s, w] = d < 45 ? [carFront, 5.6 * (1 - .15 * d / 45)] : d < 135 ? [carSide, 10.5 * (.5 + .5 * (1 - Math.abs(d - 90) / 45))] : [carAway, 5.6 * (.85 + .15 * (d - 135) / 45)];
    s.visible = true; s.scale.x = w; s.position.set(x, .02 + bob, z);
    if (s === carFront) [-1, 1].forEach((k, i) => { lamps[i].visible = true; lamps[i].position.set(x + k * 1.43 * w / 5.6, .78 + bob, z + .1); });
    if (s === carSide) { lamps[0].visible = true; lamps[0].position.set(x + 4.8 * w / 10.5, .77 + bob, z + .1); }
  };
  let lastT = 0;
  function drive(t, dt){
    const T = t % 25, bump = Math.abs(Math.sin(t * 9)) * .04;
    [carFront, carAway, carSide, ...lamps].forEach(s => s.visible = false); uRoll.value = 0;
    if (timeScale === 0 && t < .01) { view(-3.5, -9, Math.PI / 2, 0); uSkidZ.value = -7; uSkidA.value = 1; }
    else if (T < 6) { view(-1.9, -520 + 467 * T / 6, 0, bump); uSkidZ.value = -99; uSkidA.value = 1; }
    else if (T < 7.2) {
      const s = (T - 6) / 1.2, p = skidAt(s); view(p.x, p.z, p.th, 0);
      uRoll.value = -.06 * Math.sin(Math.PI * s); uSkidZ.value = p.z + 3;
      if (Math.floor(T * 22) !== Math.floor(lastT * 22)) puff(p.x, p.z, 3 * (1 - s) + .6, 1.2);
    }
    else if (T < 10) { const u = T - 7.2; view(-3.5, -9, Math.PI / 2, .07 * Math.exp(-u * 4) * Math.abs(Math.sin(u * 14))); uSkidZ.value = -6; }
    else if (T < 12.2) {
      const s = (T - 10) / 2.2, ph = ease(s) * Math.PI / 2, R = 5.4;
      view(-3.5 + R * Math.sin(ph), -9 - R + R * Math.cos(ph), Math.PI / 2 + ph, bump);
      if (s < .45 && Math.floor(T * 14) !== Math.floor(lastT * 14)) puff(-3.5 + R * Math.sin(ph) - 2.4 * Math.cos(ph), -9 - R + R * Math.cos(ph), 1.4, .8);
    }
    else if (T < 20) view(1.9, -14.4 - 506 * ((T - 12.2) / 7.8) ** 2.2, Math.PI, bump);
    if (T > 19) uSkidA.value = Math.max(0, 1 - (T - 19) / 5);
    lastT = T;
    puffs.forEach(p => { const d = p.userData; if (!p.visible) return; d.age += dt;
      if (d.age > d.life) { p.visible = false; return; }
      const k = d.age / d.life; p.position.addScaledVector(d.v, dt); d.v.multiplyScalar(1 - dt * 1.5);
      const sz = (1 + k * 3.4) * d.k; p.scale.set(sz, sz, 1); d.a.value = .5 * (1 - k) ** 1.6; });
  }

  let t = 0, last = performance.now(), dayMix = night ? 0 : 1, word = 0;
  const tc = new THREE.Color();
  const frame = now => {
    const dt = Math.min(now - last, 60) / 1000; last = now; t += dt * timeScale; uTime.value = t;
    dayMix += ((night ? 0 : 1) - dayMix) * Math.min(1, dt * 2.5);
    sw.forEach((w, i) => { const to = i === season ? 1 : 0; sw[i] = Math.abs(to - w) < 1e-3 ? to : w + (to - w) * Math.min(1, dt * 2.5); });
    uSeas.value.set(...sw);
    for (const k in U) { CD[k].setRGB(0, 0, 0); CS.forEach((c, i) => { CD[k].r += c[k].r * sw[i]; CD[k].g += c[k].g * sw[i]; CD[k].b += c[k].b * sw[i]; }); U[k].value.copy(tc.lerpColors(CN[k], CD[k], dayMix)); }
    const dot4 = v => v.reduce((a, x, i) => a + x * sw[i], 0);
    uSnowLine.value = 150 + (dot4([92, 150, 420, 205]) - 150) * dayMix;
    sun.position.y = dot4([330, 480, 620, 440]);
    SEASONAL.forEach((list, i) => list.forEach(o => o.visible = dayMix > .5 && sw[i] > .5));
    balloons.forEach((b, i) => { b.position.y = b.userData.y + Math.sin(t * .15 + i * 1.7) * 6; b.position.x += Math.sin(t * .05 + i) * .01; });
    uDay.value = dayMix; uNight.value = 1 - dayMix; uNeon.value = 1.75 - .6 * dayMix;
    glow.strength.value = .8 - .6 * dayMix;
    const fl = t % 6.5; uFlick.value = (fl > 3.1 && fl < 3.22) || (fl > 3.38 && fl < 3.45) ? .35 : 1;
    const head = Math.floor(t * 7) % 16;
    bulbs.forEach((u, i) => { const on = (i - head + 16) % 16 < 3; u.value.set(on ? (i % 2 ? '#ff4d6a' : '#f7efdf') : '#2a2e3a'); if (on) u.value.multiplyScalar(1 + 1.6 * (1 - dayMix)); });
    const w = Math.floor(t / 4) % WORDS.length; if (w !== word) { word = w; drawPlacard(WORDS[w]); placardTex.needsUpdate = true; }
    atom.rotation.y = t * .12; atom.rotation.z = Math.sin(t * .2) * .2;
    electrons.forEach((e, i) => { const a = t * (1.1 + i * .35) + i * 2; e.position.set(Math.cos(a) * 12, Math.sin(a) * 12, 0); });
    clouds.forEach((c, i) => { c.position.x += Math.sin(t * .1 + i) * .02; });
    drive(t, dt * timeScale);
    look.x += (aim.x - look.x) * Math.min(1, dt * 3); look.y += (aim.y - look.y) * Math.min(1, dt * 3);
    const narrow = camera.aspect < .9;
    camera.position.set((narrow ? -3 : 0) + look.x * 2.2, 1.8 - look.y * .8, 10);
    camera.lookAt((narrow ? -6 : 0) + look.x * 6, (narrow ? 9 : 19) - look.y * 2, -90);
    pipeline.render();
  };
  // render only while the hero is on screen; requestAnimationFrame already stops in background tabs
  let running = false;
  const run = on => { if (on === running) return; running = on; last = performance.now(); renderer.setAnimationLoop(on ? frame : null); };
  new IntersectionObserver(([e]) => run(e.isIntersecting)).observe(hero);
  run(true);

  // controls: pause/play (WCAG 2.2.2) and a season preview, shown only in daylight
  const {motion: mb, season: sb} = controls;
  const syncControls = () => {
    const today = season === seasonOfDate(new Date());
    sb.hidden = night; sb.textContent = SEASONS[season];
    sb.setAttribute('aria-label', `Season: ${SEASONS[season]}${today ? ', matching today' : ''}. Show ${SEASONS[(season + 1) % 4].toLowerCase()}`);
    mb.textContent = timeScale ? 'Pause' : 'Play'; mb.setAttribute('aria-pressed', String(!timeScale));
  };
  sb.addEventListener('click', () => { season = (season + 1) % 4; syncControls(); });
  mb.addEventListener('click', () => { timeScale = timeScale ? 0 : 1; syncControls(); });
  // follow the site's day/night toggle (data-theme on <html>) and the system theme
  const retheme = () => { night = isDark(); syncControls(); };
  new MutationObserver(retheme).observe(document.documentElement, {attributes:true, attributeFilter:['data-theme']});
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', retheme);
  syncControls();
}
