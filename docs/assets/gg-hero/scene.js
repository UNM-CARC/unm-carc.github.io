// CARC hero: Route 66 outside Albuquerque, any season, day or night. Everything here is in metres; the camera stands on the road looking west.
import * as THREE from 'three/webgpu';
import * as T from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';

// Everything in this folder is fetched with this module's own ?v=..., so one new value on the page refreshes all of it.
const V = new URL(import.meta.url).search;
const [{ buildCar }, { buildLobo, buildSparky }, { buildSign }, { buildPlants }] = await Promise.all(
  ['car', 'figures', 'sign', 'plants'].map(n => import(`./${n}.js${V}`)),
);

const {
  uniform,
  uv,
  vec2,
  vec3,
  vec4,
  float,
  color,
  mix,
  step,
  fract,
  sin,
  abs,
  length,
  normalize,
  texture,
  positionLocal,
  positionWorld,
  instancedBufferAttribute,
  pass,
  mrt,
  output,
  emissive,
  renderOutput,
  normalMap,
  mx_fractal_noise_float,
  mx_noise_float,
  screenUV,
  atan,
  asin,
  exp,
  clamp,
  saturate,
  attribute,
} = T;
// ramps may run either way here; the built-in is undefined when its edges are reversed
const smoothstep = (a, b, x) => {
  a = float(a);
  b = float(b);
  const t = float(x).sub(a).div(b.sub(a)).clamp(0, 1);
  return t.mul(t).mul(float(3).sub(t.mul(2)));
};
export const SEASONS = ['winter', 'spring', 'summer', 'fall'];
const V3 = (x, y, z) => new THREE.Vector3(x, y, z),
  sst = (a, b, x) => {
    x = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return x * x * (3 - 2 * x);
  },
  lerp = (a, b, t) => a + (b - a) * t,
  D2R = Math.PI / 180;

// light for each season: sun colour and height (the texture bakes used the same numbers), sky fill, haze
const SUN_AZ = -128,
  DAY = {
    winter: { sun: [3.0, 2.72, 2.3], el: 24, sky: [0.3, 0.44, 0.72], tint: [1, 0.98, 0.95], snow: 1, wet: 0 },
    spring: { sun: [3.3, 3.08, 2.75], el: 40, sky: [0.32, 0.45, 0.7], tint: [1, 0.99, 0.96], snow: 0, wet: 0 },
    summer: { sun: [2.9, 2.66, 2.3], el: 34, sky: [0.36, 0.45, 0.6], tint: [0.86, 0.9, 0.78], snow: 0, wet: 0.5 },
    fall: { sun: [3.7, 2.55, 1.45], el: 15, sky: [0.3, 0.38, 0.58], tint: [1.02, 0.98, 0.9], snow: 0, wet: 0 },
  };
const look = (s, night) => {
  const d = DAY[SEASONS[s]];
  return night
    ? {
        sun: [0.155, 0.19, 0.265].map(v => v * (s === 2 ? 0.8 : 1)),
        el: 32,
        sky: [0.015, 0.025, 0.045],
        tint: d.tint,
        snow: d.snow,
        wet: s === 2 ? 1 : d.wet,
        gain: 2.3,
        skyK: 0.09 * 2.9,
        landK: 0.3 * 1.55,
        envK: 0.12 * 2.6,
        night: 1,
      }
    : { ...d, gain: 1, skyK: 1.5 * 0.92, landK: 2.6 * 0.92, envK: 3.0 * 0.72, night: 0 };
};

export async function start({
  host,
  hero,
  overlay,
  panel,
  season,
  night,
  still,
  onProgress,
  forceWebGL = false,
  onError = () => {},
  note = () => {},
}) {
  const renderer = new THREE.WebGPURenderer({ antialias: true, powerPreference: 'high-performance', forceWebGL });
  renderer.onError = e => onError(`${e.type}: ${e.message}`);
  renderer.onDeviceLost = e => onError(`device lost: ${e.message}`);
  await renderer.init();
  host.append(renderer.domElement);
  note('renderer ready');
  const DPR = Math.min(devicePixelRatio, 2);
  renderer.setPixelRatio(DPR);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  const scene = new THREE.Scene(),
    camera = new THREE.PerspectiveCamera(46, 1, 0.3, 6000);

  // ---- files -------------------------------------------------------------------------------------------------------
  const url = p => new URL(p + V, import.meta.url).href,
    loader = new THREE.TextureLoader();
  let done = 0,
    want = 13;
  const tick = x => {
    onProgress?.(Math.min(1, ++done / want));
    return x;
  };
  const tex = (n, { srgb = true, rep = false, aniso = 8 } = {}) =>
    loader.loadAsync(url(`${n}.webp`)).then(t => {
      t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      if (rep) t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.anisotropy = aniso;
      return tick(t);
    });
  const json = n =>
      fetch(url(n))
        .then(r => {
          if (!r.ok) throw new Error(`${n}: HTTP ${r.status}`);
          return r.json();
        })
        .then(tick),
    key = (s, n) => `${SEASONS[s]}-${n ? 'night' : 'day'}`;
  const envPix = async n => {
    const im = new Image();
    im.src = url(`env-${n}.webp`);
    await im.decode();
    const c = document.createElement('canvas');
    c.width = im.width;
    c.height = im.height;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(im, 0, 0);
    return tick(g.getImageData(0, 0, c.width, c.height));
  };
  const cache = {},
    state = (s, n) =>
      (cache[key(s, n)] ||= Promise.all([tex('sky-' + key(s, n)), tex('land-' + key(s, n)), envPix(key(s, n))]).catch(e => {
        delete cache[key(s, n)];
        throw e;
      }));
  const [S0, gC, gN, rC, rN, pD, sF, sG, sW, signData, starData, road] = await Promise.all([
    state(season, night),
    tex('ground-c', { rep: true }),
    tex('ground-n', { srgb: false, rep: true }),
    tex('road-c', { rep: true }),
    tex('road-n', { srgb: false, rep: true }),
    tex('plants'),
    tex('sign-face'),
    tex('sign-glow'),
    tex('sign-words', { srgb: false }),
    json('sign.json'),
    json('stars.json'),
    json('road.json'),
  ]);

  const uT = uniform(0),
    U = {
      gain: uniform(1),
      night: uniform(0),
      snow: uniform(0),
      wet: uniform(0),
      season: uniform(new THREE.Vector4()),
      tint: uniform(V3(1, 1, 1)),
      gtint: uniform(V3(1, 1, 1)),
      neon: uniform(V3(0, 0, 0)),
      wind: uniform(1),
      shDir: uniform(new THREE.Vector2(1, -1)),
      shAmt: uniform(0.5),
      sign: uniform(V3(-5.35, 0, -17.2)),
    };
  const roadAt = d => {
      const i = Math.min(road.length - 2, Math.max(0, d / 20)),
        k = Math.floor(i);
      return [lerp(road[k][0], road[k + 1][0], i - k), lerp(road[k][1], road[k + 1][1], i - k)];
    },
    roadX = d => (d < 0 ? 1 : roadAt(d)[0]);
  const height = (x, z) =>
    sst(5.2, 15, Math.abs(x - roadX(-z))) *
    (0.2 * Math.sin(x * 0.31 + 1) * Math.cos(z * 0.27) + 0.1 * Math.sin(x * 0.71 + z * 0.5) + 0.05 * Math.sin(x * 1.9 - z * 1.3));

  // ---- sky and distant land: ray-traced panoramas, cross-faded when the season or hour changes -----------------------
  const twin = t => {
    const c = t.clone();
    c.needsUpdate = true;
    return c;
  }; // each slot needs a texture of its own, or the two samplers are merged
  const sA = texture(S0[0]),
    sB = texture(twin(S0[0])),
    lA = texture(S0[1]),
    lB = texture(twin(S0[1])),
    uX = uniform(0),
    kA = uniform(1),
    kB = uniform(1),
    lkA = uniform(1),
    lkB = uniform(1),
    uFlash = uniform(0),
    uFlashAz = uniform(8);
  const dirN = normalize(positionLocal),
    azD = atan(dirN.x, dirN.z.negate()).div(D2R),
    elD = asin(clamp(dirN.y, -1, 1)).div(D2R);
  const skyUV = vec2(
      azD
        .add(sin(uT.mul(0.012)).mul(1.1))
        .add(62)
        .div(124),
      float(1).sub(float(48).sub(elD).div(49)),
    ),
    landUV = vec2(azD.add(54).div(108), float(1).sub(float(14).sub(elD).div(15.6)));
  const landOf = (t, k) => {
    const c = t.sample(clamp(landUV, vec2(0.0005), vec2(0.9995, 0.997)));
    return vec4(c.rgb.mul(k), c.a.mul(step(landUV.y, 0.997)));
  };
  const skyOf = (t, k) => t.sample(clamp(skyUV, vec2(0.001), vec2(0.999))).rgb.mul(k),
    skyC = mix(skyOf(sA, kA), skyOf(sB, kB), uX),
    lum = skyC.dot(vec3(0.33));
  const fl = exp(azD.sub(uFlashAz).div(7.5).pow(2).add(elD.sub(9).div(8).pow(2)).negate()).mul(uFlash),
    LA = landOf(lA, lkA),
    LB = landOf(lB, lkB),
    land = mix(LA, LB, uX);
  const skyMat = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false, fog: false });
  skyMat.colorNode = mix(skyC.add(vec3(0.75, 0.82, 1.1).mul(fl.mul(lum.mul(9).add(0.03)))), land.rgb.mul(fl.mul(0.7).add(1)), land.a);
  const sky = new THREE.Mesh(new THREE.SphereGeometry(4000, 96, 48), skyMat);
  sky.renderOrder = -20;
  sky.frustumCulled = false;
  scene.add(sky);

  // ---- stars: the 6,300 brightest in the catalogue, one for each core, placed for Albuquerque; the brightest 80 stand for the GPUs ----
  const N = starData.n,
    sp = new THREE.InstancedBufferAttribute(new Float32Array(N * 3), 3),
    sd = new THREE.InstancedBufferAttribute(new Float32Array(N * 4), 4),
    sc = new THREE.InstancedBufferAttribute(new Float32Array(N * 3), 3),
    su = new THREE.InstancedBufferAttribute(new Float32Array(N * 2), 2);
  for (let i = 0; i < N; i++) {
    const m = starData.mag[i],
      f = Math.pow(10, -0.4 * (m - 3)),
      bv = starData.bv[i],
      w = sst(-0.1, 1.5, bv);
    sc.setXYZ(i, lerp(0.72, 1.0, w), lerp(0.84, 0.78, w), lerp(1.12, 0.52, w));
    sd.setXYZW(
      i,
      Math.min(4.4, 1.35 + 1.5 * Math.pow(f, 0.42)),
      Math.min(1.7, 0.1 + 0.52 * Math.pow(f, 0.62)),
      i < 80 ? 1 : 0,
      ((i * 137.5) % 360) * D2R,
    );
  }
  const placeStars = s => {
    const d = starData.dir[SEASONS[s]];
    for (let i = 0; i < N; i++) {
      const a = d[i * 2] * D2R,
        e = d[i * 2 + 1] * D2R;
      sp.setXYZ(i, Math.sin(a) * Math.cos(e) * 3600, Math.sin(e) * 3600, -Math.cos(a) * Math.cos(e) * 3600);
      su.setXY(i, sst(1, 14, d[i * 2 + 1]) * (s === 2 ? starData.cloud[i] : 1), 0);
    }
    sp.needsUpdate = su.needsUpdate = true;
  };
  const sm = new THREE.PointsNodeMaterial({
      transparent: true,
      depthWrite: false,
      fog: false,
      sizeAttenuation: false,
      blending: THREE.AdditiveBlending,
    }),
    SD = instancedBufferAttribute(sd),
    SP = instancedBufferAttribute(sp),
    sdir = SP.normalize(),
    sLand = vec2(atan(sdir.x, sdir.z.negate()).div(D2R).add(54).div(108), float(1).sub(float(14).sub(asin(sdir.y).div(D2R)).div(15.6)));
  const twk = sin(uT.mul(SD.w.mul(0.9).add(1.2)).add(SD.w.mul(9)))
    .mul(0.5)
    .add(0.5);
  sm.positionNode = SP;
  sm.sizeNode = SD.x.mul(DPR * (DPR > 1 ? 0.8 : 1));
  sm.colorNode = mix(instancedBufferAttribute(sc), vec3(0.42, 0.98, 1.15), SD.z.mul(0.55))
    .mul(SD.y)
    .mul(mix(0.72, 1.18, twk))
    .mul(1.5);
  const landA = mix(lA.sample(sLand).a, lB.sample(sLand).a, uX).mul(step(sLand.y, 0.997));
  sm.opacityNode = float(1)
    .sub(smoothstep(0.12, 0.5, length(uv().sub(0.5))))
    .mul(U.night)
    .mul(instancedBufferAttribute(su).x)
    .mul(float(1).sub(landA));
  const stars = new THREE.Sprite(sm);
  stars.count = N;
  stars.frustumCulled = false;
  stars.renderOrder = -19;
  scene.add(stars);

  // ---- light ---------------------------------------------------------------------------------------------------------
  const sun = new THREE.DirectionalLight('#fff', 3);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -17, right: 17, top: 15, bottom: -13, near: 1, far: 90 });
  sun.shadow.normalBias = 0.022;
  sun.shadow.bias = -0.0004;
  sun.shadow.radius = 2.2;
  sun.shadow.autoUpdate = false;
  sun.shadow.needsUpdate = true;
  sun.target.position.set(-1.5, 2, -13);
  scene.add(sun, sun.target);
  const EW = S0[2].width,
    EH = S0[2].height,
    envA = new Float32Array(EW * EH * 4),
    env = new THREE.DataTexture(envA, EW, EH, THREE.RGBAFormat, THREE.FloatType);
  env.mapping = THREE.EquirectangularReflectionMapping;
  env.magFilter = env.minFilter = THREE.LinearFilter;
  scene.environment = env;
  // the lit sign as the car sees it, added to the reflections
  const glowSpots = [
    [-2.6, 8, 1, 0.1, 0.05, 0.8],
    [-0.9, 8.2, 1, 0.52, 0.1, 0.8],
    [0.8, 8, 0.1, 0.9, 0.85, 0.8],
    [2.5, 8.2, 1, 0.14, 0.42, 0.8],
    [-2, 6, 0.08, 0.85, 0.85, 0.9],
    [0, 6, 0.5, 0.85, 0.75, 0.9],
    [1.8, 6, 0.08, 0.85, 0.85, 0.9],
    [-2, 4.3, 0.2, 0.8, 0.4, 0.5],
    [0.6, 4.3, 0.7, 0.2, 0.5, 0.6],
    [-1.5, 10, 1, 0.5, 0.12, 0.45],
    [0.6, 10.1, 1, 0.5, 0.12, 0.45],
    [2.6, 9.7, 1, 0.5, 0.12, 0.45],
    [3.9, 8.2, 1, 0.5, 0.12, 0.45],
    [3.9, 6.8, 1, 0.45, 0.1, 0.5],
    [-1.8, 11.5, 1, 0.7, 0.5, 0.5],
  ];
  const fillEnv = (A, B, x, a, b) => {
    // rows are flipped and the seam is turned a quarter so it lines up with the scene
    const qa = EW >> 2,
      ka = (a.envK * (1 - x)) / 65025,
      kb = (b.envK * x) / 65025,
      da = A.data,
      db = B.data;
    for (let y = 0; y < EH; y++) {
      const below = Math.max(0, 1 - ((y + 0.5) / EH) * 2),
        gk = 1 - 0.72 * sst(0.06, 0.55, below);
      for (let i = 0; i < EW; i++) {
        const s = ((EH - 1 - y) * EW + ((i + qa) % EW)) * 4,
          o = (y * EW + i) * 4;
        for (let k = 0; k < 3; k++) envA[o + k] = (da[s + k] * da[s + k] * ka + db[s + k] * db[s + k] * kb) * gk;
        envA[o + 3] = 1;
      }
    }
    const g = lerp(0.1, 1.5, lerp(a.night, b.night, x));
    for (const [sx, sy, r, gg, bb, w] of glowSpots) {
      const dx = -4.9 + sx * 0.97,
        dy = sy - 0.8,
        dz = -7.6 + sx * 0.2,
        l = Math.hypot(dx, dy, dz),
        u = (Math.atan2(dz, dx) / (2 * Math.PI) + 0.5) * EW,
        v = (Math.asin(dy / l) / Math.PI + 0.5) * EH,
        rad = ((w / l) * EH) / Math.PI,
        R = Math.ceil(rad * 2.2);
      for (let j = -R; j <= R; j++)
        for (let i = -R; i <= R; i++) {
          const f = Math.exp(-(i * i + j * j) / (rad * rad)) * g,
            o = ((Math.round(v) + j) * EW + ((Math.round(u) + i + EW) % EW)) * 4;
          envA[o] += r * f;
          envA[o + 1] += gg * f;
          envA[o + 2] += bb * f;
        }
    }
    env.needsUpdate = true;
    env.needsPMREMUpdate = true;
  };

  // ---- the ground ----------------------------------------------------------------------------------------------------
  const pw = positionWorld,
    d2 = length(pw.xz),
    Std = o => new THREE.MeshStandardNodeMaterial(o),
    mac = mx_fractal_noise_float(vec3(pw.x.mul(0.055), pw.z.mul(0.055), 1.7), 3),
    mac2 = mx_noise_float(vec3(pw.x.mul(0.35), pw.z.mul(0.35), 6.1));
  const gUV = pw.xz.div(3.4),
    gUV2 = vec2(pw.x.mul(0.8).add(pw.z.mul(0.6)), pw.z.mul(0.8).sub(pw.x.mul(0.6))).div(8.3),
    blend = smoothstep(-0.25, 0.3, mac2);
  const c1 = texture(gC, gUV).rgb,
    c2 = texture(gC, gUV2).rgb,
    n1 = texture(gN, gUV).rgb,
    n2_ = texture(gN, gUV2).rgb,
    soil = mix(c1, c2, blend.mul(0.55)).mul(mac.mul(0.3).add(1.0)),
    gh = n1.z.mul(0.55).add(n2_.z.mul(0.45));
  const cover = saturate(mac.mul(0.9).add(mac2.mul(0.35)).add(0.55)),
    grassy = mix(vec3(0.33, 0.27, 0.14), vec3(0.17, 0.21, 0.075), saturate(U.season.z.mul(0.8).add(U.season.y.mul(0.28)))),
    farT = smoothstep(12, 70, d2);
  const dry = mix(soil, grassy, cover.mul(mix(0.16, 0.62, farT))).mul(U.gtint),
    snowK = smoothstep(0.36, 0.6, float(0.56).add(mac.mul(0.55)).add(mac2.mul(0.16)).sub(gh.sub(0.5).mul(0.9)).add(farT.mul(0.05))).mul(
      U.snow,
    ),
    snowC = vec3(0.8, 0.83, 0.88).mul(mac2.mul(0.05).add(1));
  const nearRoad = smoothstep(7.5, 4.0, abs(pw.x.sub(1))).mul(smoothstep(60, 30, d2)),
    gm = Std({ transparent: true, metalness: 0 });
  gm.colorNode = mix(dry.mul(mix(1, 0.62, U.wet.mul(0.8))).mul(nearRoad.mul(0.1).add(1)), snowC, snowK);
  gm.roughnessNode = mix(mix(0.96, 0.55, U.wet.mul(smoothstep(0.62, 0.3, gh))), 0.72, snowK);
  gm.normalNode = normalMap(
    vec3(
      mix(n1.xy, n2_.xy, blend.mul(0.55))
        .sub(0.5)
        .mul(mix(float(1.5), 0.35, snowK))
        .mul(smoothstep(60, 10, d2))
        .add(0.5),
      1,
    ),
  );
  gm.opacityNode = smoothstep(96, 52, d2);
  const gg = new THREE.PlaneGeometry(230, 150, 230, 150).rotateX(-Math.PI / 2).translate(0, 0, -58);
  {
    const p = gg.attributes.position;
    for (let i = 0; i < p.count; i++) p.setY(i, height(p.getX(i), p.getZ(i)));
    gg.computeVertexNormals();
  }
  const ground = new THREE.Mesh(gg, gm);
  ground.receiveShadow = true;
  ground.renderOrder = -10;
  scene.add(ground);

  // Route 66: a ribbon that follows the surveyed line of the road into the distance
  const rg = new THREE.BufferGeometry();
  {
    const pos = [],
      uvs = [],
      idx = [];
    let s = 0,
      px = 1,
      n = 0;
    for (let d = -16; d < 1000; d += d < 60 ? 2 : d < 260 ? 6 : 16) {
      const [x, h] = d < 0 ? [1, 0] : roadAt(d),
        k = sst(45, 150, d);
      s = d;
      const tx = roadX(d + 2) - roadX(d - 2),
        l = Math.hypot(tx, 4),
        nx = 4 / l,
        nz = tx / l;
      for (let j = 0; j <= 6; j++) {
        const o = (j / 6 - 0.5) * 9.6;
        pos.push(x + nx * o, 0.014 + h * k + k * 0.05 + 0.045 * (1 - (o / 4.8) ** 2) * 1, -d + nz * o);
        uvs.push(j / 6, s / 24.4);
        if (n && j) {
          const a = (n - 1) * 7 + j - 1;
          idx.push(a, a + 1, a + 7, a + 1, a + 8, a + 7);
        }
      }
      n++;
    }
    rg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    rg.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    rg.setIndex(idx);
    rg.computeVertexNormals();
  }
  const rc = texture(rC),
    rn = texture(rN),
    rx = abs(uv().x.sub(0.5)).mul(9.6),
    rm = Std({ transparent: true, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }),
    slush = smoothstep(
      0.5,
      0.74,
      smoothstep(2.6, 3.9, rx)
        .mul(0.62)
        .add(mac2.mul(0.32))
        .add(mac.mul(0.3))
        .add(smoothstep(0.45, 0.1, rx).mul(0.16))
        .add(0.12),
    )
      .mul(U.snow)
      .mul(0.93),
    pud = smoothstep(0.08, 0.3, mac2.add(mac.mul(0.8)).add(smoothstep(0.55, 0.0, abs(rx.sub(1.1))).mul(0.25))).mul(U.wet);
  const rcol = rc.rgb.mul(vec3(1.02, 1.0, 0.97)).mul(mix(1, 0.42, U.wet.mul(0.85)));
  rm.colorNode = mix(rcol, snowC, slush);
  rm.opacityNode = rc.a.mul(smoothstep(1000, 520, d2));
  rm.roughnessNode = mix(mix(rn.z, mix(0.42, 0.05, pud), U.wet), 0.75, slush);
  rm.normalNode = normalMap(
    vec3(
      rn.xy
        .sub(0.5)
        .mul(smoothstep(40, 6, d2))
        .mul(float(1).sub(pud.mul(0.95)))
        .mul(1.2)
        .add(0.5),
      1,
    ),
  );
  // the wet road mirrors the lit sign: an analytic stand-in for a planar reflection, smeared by the asphalt
  const uSignM = uniform(new THREE.Matrix4()),
    rd = positionWorld.sub(T.cameraPosition).normalize(),
    rr = vec3(rd.x, rd.y.negate(), rd.z),
    jit = mx_noise_float(vec3(pw.x.mul(3.1), pw.z.mul(1.1), uT.mul(0.05))).mul(0.045),
    sc0 = U.sign.z.sub(pw.z).div(rr.z.min(-0.01)),
    hit = pw.add(rr.mul(sc0)),
    hx = hit.x.sub(U.sign.x).div(0.965).add(jit.mul(2)),
    hy = hit.y,
    [bx0, bx1, by0, by1] = signData.box;
  const suv = vec2(hx.sub(bx0).div(bx1 - bx0), hy.sub(by0).div(by1 - by0)),
    inside = step(0, suv.x).mul(step(suv.x, 1)).mul(step(0, suv.y)).mul(step(suv.y, 1)),
    refl = texture(sG, suv)
      .level(float(4))
      .rgb.add(texture(sG, suv.add(vec2(0, 0.055))).level(float(5)).rgb)
      .add(texture(sG, suv.sub(vec2(0, 0.055))).level(float(5)).rgb)
      .div(3);
  sG.generateMipmaps = true;
  const fres = float(1).sub(rd.y.negate()).pow(4).mul(0.9).add(0.05);
  rm.emissiveNode = refl
    .mul(inside)
    .mul(U.wet)
    .mul(U.night)
    .mul(fres)
    .mul(mix(0.3, 1.15, pud))
    .mul(smoothstep(-3.8, -9, pw.z))
    .mul(1.5);
  const roadM = new THREE.Mesh(rg, rm);
  roadM.receiveShadow = true;
  roadM.renderOrder = -9;
  roadM.frustumCulled = false;
  scene.add(roadM);

  // ---- props ---------------------------------------------------------------------------------------------------------
  const canvas = (w, h, draw) => {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    draw(c.getContext('2d'), w, h);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    return t;
  };
  const sign = buildSign(signData, { face: sF, glow: sG, words: sW }, uT, U.night);
  sign.group.position.copy(U.sign.value);
  sign.group.rotation.y = 0.2;
  scene.add(sign.group);
  const keep = (x, z, k) =>
    (Math.abs(x + 5.3) < 4.6 && z > -20 && z < -15.6 && k !== 'grass') ||
    Math.hypot(x + 7.2, z + 17.4) < 1.0 ||
    Math.hypot(x + 3.6, z + 17.4) < 0.7 ||
    (z > -6.5 && k !== 'grass' && k !== 'mallow' && k !== 'sunflower') ||
    (k !== 'grass' && x < 1 && x > -6.5 && z > -15) ||
    (k === 'juniper' && Math.abs(Math.atan2(x, -z) / D2R + 14) < 13);
  const snowTex = { t: null },
    plantSnow = () => (snowTex.t ||= tex('plants-snow'));
  const atlas = { dry: pD, snow: season === 0 ? await plantSnow() : twin(pD) };
  const plants = buildPlants(atlas, height, roadX, keep, U, uT);
  scene.add(plants.group);

  const wood = Std({ roughness: 0.95 });
  wood.colorNode = mix(
    vec3(0.17, 0.135, 0.105),
    vec3(0.31, 0.27, 0.225),
    mx_noise_float(positionWorld.mul(vec3(18, 1.4, 18)))
      .mul(0.5)
      .add(0.5),
  );
  const inst = (g, m, list) => {
      const o = new THREE.InstancedMesh(g, m, list.length);
      list.forEach((k, i) => o.setMatrixAt(i, k));
      o.castShadow = o.receiveShadow = true;
      o.frustumCulled = false;
      scene.add(o);
      return o;
    },
    at = (x, y, z, ry = 0, s = 1, rz = 0) =>
      new THREE.Matrix4().compose(V3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, ry, rz)), V3(s, s, s));
  const poles = [];
  for (let d = 30, i = 0; d < 700; d += 41, i++) {
    const [x, h] = roadAt(d);
    poles.push([x - 11.5 - 0.3 * Math.sin(i * 3), h * sst(45, 150, d), -d, Math.atan2(roadX(d + 10) - roadX(d - 10), -20) * -1 + Math.PI]);
  }
  inst(
    new THREE.CylinderGeometry(0.115, 0.165, 9.6, 10).translate(0, 4.8, 0),
    wood,
    poles.map((p, i) => at(p[0], p[1] - 0.1, p[2], i, 1, 0.012 * Math.sin(i * 5))),
  );
  inst(
    new THREE.BoxGeometry(2.5, 0.11, 0.09).translate(0, 8.9, 0.15),
    wood,
    poles.map(p => at(p[0], p[1], p[2], p[3])),
  );
  inst(
    new THREE.BoxGeometry(1.9, 0.1, 0.09).translate(0, 8.1, 0.15),
    wood,
    poles.map(p => at(p[0], p[1], p[2], p[3])),
  );
  const glassI = new THREE.MeshPhysicalNodeMaterial({ color: '#5fb8ae', roughness: 0.08, transparent: true, opacity: 0.8, clearcoat: 1 }),
    OFF = [
      [-1.15, 9.05],
      [-0.6, 9.05],
      [0.6, 9.05],
      [1.15, 9.05],
      [-0.85, 8.24],
      [0.85, 8.24],
    ];
  const ins = [],
    wv = [];
  poles.forEach((p, i) =>
    OFF.forEach(([ox, oy]) => {
      ins.push(at(p[0] + Math.cos(p[3]) * ox, p[1] + oy, p[2] + 0.15 - Math.sin(p[3]) * ox));
      const n = poles[i + 1];
      if (n)
        for (let k = 0; k < 12; k++)
          for (const j of [k, k + 1]) {
            const t = j / 12;
            wv.push(lerp(p[0] + ox, n[0] + ox, t), lerp(p[1], n[1], t) + oy + 0.1 - 2.6 * t * (1 - t), lerp(p[2], n[2], t));
          }
    }),
  );
  inst(new THREE.CylinderGeometry(0.035, 0.05, 0.11, 8), glassI, ins);
  const wl = new THREE.LineSegments(
    new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(wv, 3)),
    new THREE.LineBasicNodeMaterial({ transparent: true, opacity: 0.55 }),
  );
  wl.material.colorNode = mix(vec3(0.05), vec3(0.01, 0.012, 0.016), U.night);
  wl.frustumCulled = false;
  scene.add(wl);
  // cedar-stave fence with barbed wire
  const posts = [],
    fv = [];
  for (let d = 9, i = 0; d < 130; d += 3.1, i++) {
    const x = roadX(d) - 16.5,
      y = height(x, -d);
    posts.push(at(x + 0.1 * Math.sin(i * 7), y - 0.05, -d, i * 2.3, 0.86 + 0.2 * Math.abs(Math.sin(i * 3.7)), 0.05 * Math.sin(i * 11)));
    const x2 = roadX(d + 3.1) - 16.5;
    for (const h of [0.38, 0.72, 1.05]) fv.push(x, y + h, -d, x2, height(x2, -d - 3.1) + h, -d - 3.1);
  }
  inst(
    (() => {
      const g = new THREE.CylinderGeometry(0.045, 0.062, 1.28, 7, 5).translate(0, 0.64, 0),
        p = g.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const y = p.getY(i);
        p.setX(i, p.getX(i) * (1 + 0.25 * Math.sin(y * 9)) + 0.03 * Math.sin(y * 4));
        p.setZ(i, p.getZ(i) * (1 + 0.2 * Math.cos(y * 7)));
      }
      g.computeVertexNormals();
      return g;
    })(),
    wood,
    posts,
  );
  const fw = new THREE.LineSegments(
    new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(fv, 3)),
    wl.material,
  );
  fw.frustumCulled = false;
  scene.add(fw);
  // US 66 shield, in the cut-out style of the period
  const shield = g => {
    g.beginPath();
    g.moveTo(128, 18);
    g.bezierCurveTo(96, 34, 60, 34, 38, 14);
    g.bezierCurveTo(28, 36, 12, 58, 14, 92);
    g.bezierCurveTo(16, 150, 58, 214, 128, 244);
    g.bezierCurveTo(198, 214, 240, 150, 242, 92);
    g.bezierCurveTo(244, 58, 228, 36, 218, 14);
    g.bezierCurveTo(196, 34, 160, 34, 128, 18);
    g.closePath();
  };
  const shT = canvas(256, 256, g => {
    shield(g);
    g.fillStyle = '#e9e5d8';
    g.fill();
    g.save();
    g.clip();
    g.fillStyle = 'rgba(120,70,30,.20)';
    for (let i = 0; i < 26; i++) {
      g.beginPath();
      g.arc((i * 97) % 256, (i * 61) % 256, 2 + (i % 6), 0, 7);
      g.fill();
    }
    g.restore();
    g.lineWidth = 6;
    g.strokeStyle = '#15151a';
    shield(g);
    g.stroke();
    g.fillStyle = '#15151a';
    g.textAlign = 'center';
    g.font = '700 23px "Arial Narrow",Arial,sans-serif';
    g.fillText('NEW MEXICO', 128, 62);
    g.fillRect(22, 74, 212, 5);
    g.font = '700 25px Arial,sans-serif';
    g.fillText('U    S', 128, 104);
    g.font = '700 98px "Arial Narrow",Arial,sans-serif';
    g.fillText('66', 128, 190);
  });
  const post66 = new THREE.Group();
  {
    const m = Std({ map: shT, alphaTest: 0.5, roughness: 0.45, metalness: 0.1, side: THREE.DoubleSide }),
      s = new THREE.Mesh(new THREE.PlaneGeometry(0.74, 0.74), m);
    s.position.set(0, 2.22, 0.06);
    s.castShadow = true;
    const p = new THREE.Mesh(new THREE.BoxGeometry(0.1, 2.7, 0.1).translate(0, 1.25, 0), wood);
    p.castShadow = true;
    post66.add(s, p);
    post66.position.set(5.75, 0, -23.5);
    post66.rotation.set(0, -0.12, 0.025);
    scene.add(post66);
  }
  // river stones round the sign's footing and along the shoulder
  {
    const g = new THREE.IcosahedronGeometry(1, 3),
      p = g.attributes.position,
      v = V3();
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i);
      const n = 1 + 0.16 * Math.sin(v.x * 3.1 + v.y * 2) + 0.13 * Math.sin(v.y * 4.3 + v.z * 3.3) + 0.07 * Math.sin(v.z * 8 + v.x * 6);
      p.setXYZ(i, v.x * n, v.y * n * 0.66, v.z * n * 0.86);
    }
    g.computeVertexNormals();
    const m = Std({ roughness: 0.9 }),
      q = positionWorld;
    m.colorNode = mix(
      mix(vec3(0.3, 0.22, 0.16), vec3(0.46, 0.38, 0.3), mx_noise_float(q.mul(1.7)).mul(0.5).add(0.5)).mul(
        mx_noise_float(q.mul(21)).mul(0.22).add(1),
      ),
      vec3(0.8, 0.83, 0.88),
      smoothstep(0.55, 0.8, T.normalWorld.y).mul(U.snow),
    );
    const L = [];
    for (let i = 0; i < 46; i++) {
      const a = i * 2.4,
        b = i < 23 ? [-7.2, -17.45] : [-3.62, -17.4],
        r = (i < 23 ? 0.62 : 0.42) + (i % 5) * 0.07;
      L.push(at(b[0] + Math.cos(a) * r * 1.25, 0.05, b[1] + Math.sin(a) * r, a, 0.1 + ((i * 7) % 11) * 0.011));
    }
    for (let i = 0; i < 70; i++) {
      const d = 4 + ((i * 37) % 60),
        sd_ = i % 2 ? 1 : -1,
        x = 1 + sd_ * (4.5 + (((i * 53) % 100) / 100) * 9);
      if (keep(x, -d, 'rock')) continue;
      L.push(at(x, height(x, -d) + 0.0, -d, i, 0.05 + ((i * 29) % 17) * 0.012));
    }
    inst(g, m, L);
  }

  // ---- the Cadillac --------------------------------------------------------------------------------------------------
  const plateT = canvas(512, 256, (g, w, h) => {
    g.fillStyle = '#e9b526';
    g.fillRect(0, 0, w, h);
    g.strokeStyle = '#a3182a';
    g.lineWidth = 8;
    g.strokeRect(10, 10, w - 20, h - 20);
    g.fillStyle = '#a3182a';
    g.textAlign = 'center';
    g.font = '700 30px Arial,sans-serif';
    g.fillText('LAND OF ENCHANTMENT', w / 2, 48);
    g.font = '900 138px "Arial Narrow",Arial,sans-serif';
    g.fillText('CARC', w / 2, 178);
    g.font = '700 34px Arial,sans-serif';
    g.fillText('NEW MEXICO 59', w / 2, 230);
  });
  const car = buildCar(plateT),
    body = new THREE.Group(),
    rig = new THREE.Group();
  {
    const w = car.wheels;
    rig.add(body);
    [...car.group.children].forEach(c => {
      if (!w.includes(c)) body.add(c);
    });
    w.forEach(x => rig.add(x));
    scene.add(rig);
  }
  const lobo = buildLobo(uT),
    sparky = buildSparky();
  lobo.group.position.set(-0.13, 1.28, -0.38);
  sparky.group.position.set(-0.1, 1.0, 0.36);
  body.add(lobo.group, sparky.group);
  const beam = new THREE.SpotLight('#ffe3b0', 0, 60, 0.46, 1, 1.6);
  beam.position.set(2.75, 0.72, 0);
  beam.target.position.set(14, -0.3, 0);
  rig.add(beam, beam.target);
  const tail = new THREE.PointLight('#ff2414', 0, 9, 1.8);
  tail.position.set(-3.5, 0.85, 0);
  rig.add(tail);
  const soft = canvas(256, 128, g => {
    const im = g.createImageData(256, 128);
    for (let y = 0; y < 128; y++)
      for (let x = 0; x < 256; x++) {
        const u = Math.abs(x / 127.5 - 1),
          v = Math.abs(y / 63.5 - 1),
          d = Math.hypot(Math.max(0, u - 0.6) / 0.4, Math.max(0, v - 0.34) / 0.66);
        im.data[(y * 256 + x) * 4 + 3] = 235 * Math.pow(Math.max(0, 1 - d), 1.7);
      }
    g.putImageData(im, 0, 0);
  });
  const ao = new THREE.Mesh(
    new THREE.PlaneGeometry(6.6, 3.0).rotateX(-Math.PI / 2),
    new THREE.MeshBasicNodeMaterial({
      color: '#05060a',
      map: soft,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -8,
      polygonOffsetUnits: -8,
    }),
  );
  ao.position.y = 0.004;
  ao.renderOrder = 2;
  rig.add(ao);

  // the drive: in fast, a slide to a stop beside the sign, a long pose, then a U-turn and away
  const T_IN = 5.4,
    T_SL = 1.9,
    T_HOLD = 17,
    T_OUT = 10,
    LOOP = T_IN + T_SL + T_HOLD + T_OUT + 1.5,
    END = { x: -0.62, z: -9.35, th: 60 * D2R };
  const laneL = d => ({ x: roadX(d) - 1.85, z: -d, th: Math.atan2(roadX(d - 3) - roadX(d + 3), 6) }),
    D0 = 42;
  const slide = s => {
    const e = 1 - (1 - s) ** 2,
      a = laneL(D0);
    return { x: lerp(a.x, END.x, e), z: lerp(a.z, END.z, e), th: lerp(a.th, END.th, 1 - (1 - s) ** 2.7) };
  };
  const out = [];
  {
    let x = END.x,
      z = END.z,
      th = END.th,
      v = 0,
      d = 0;
    const dt = 1 / 60;
    for (let t = 0; t <= T_OUT + 0.1; t += dt) {
      v += (t < 2.6 ? 2.9 : t < 4.2 ? 3.6 : 6.4) * dt;
      const turn = 180 + Math.max(-40, Math.min(24, (x - roadX(-z) - 1.85) * 8));
      th += Math.max(-1.1, Math.min(1.1, (turn * D2R - th) * 2.4)) * dt * Math.min(1, v / 3.4);
      x += Math.sin(th) * v * dt;
      z += Math.cos(th) * v * dt;
      d += v * dt;
      out.push([x, z, th, d, v]);
    }
    const lane = 2.85;
    for (let i = 0; i < out.length; i++) {
      const k = sst(5, 8.5, i / 60);
      out[i][0] = lerp(out[i][0], roadX(-out[i][1]) + 1.85, k);
    }
  }
  const pose = t => {
    if (t < T_IN) {
      const u = t / T_IN,
        d = lerp(D0, 262, 1 - u) - 0;
      return { ...laneL(d), roll: 0, pitch: 0, dist: -d, steer: 0, v: 40, lift: roadAt(d)[1] * sst(45, 150, d) };
    }
    if (t < T_IN + T_SL) {
      const s = (t - T_IN) / T_SL,
        p = slide(s);
      return {
        ...p,
        roll: -0.062 * Math.sin(Math.PI * s ** 0.8),
        pitch: -0.022 * Math.sin(Math.PI * s),
        dist: 220 + 12 * (1 - (1 - s) ** 2),
        steer: -0.42 * Math.sin(Math.PI * s ** 0.7),
        v: 30 * (1 - s),
        slip: s,
        lift: 0,
      };
    }
    const h = t - T_IN - T_SL;
    if (h < T_HOLD)
      return {
        ...END,
        roll: 0.034 * Math.exp(-h * 2.6) * Math.cos(h * 9),
        pitch: 0.012 * Math.exp(-h * 2.4) * Math.sin(h * 8),
        dist: 232,
        steer: 0,
        v: 0,
        lift: 0,
        hold: h,
      };
    const o = Math.min(out.length - 1, (h - T_HOLD) * 60),
      i = Math.floor(o),
      a = out[i],
      b = out[Math.min(out.length - 1, i + 1)],
      k = o - i,
      th = lerp(a[2], b[2], k);
    return {
      x: lerp(a[0], b[0], k),
      z: lerp(a[1], b[1], k),
      th,
      roll: o < 230 ? 0.022 * Math.sin((o / 230) * Math.PI) : 0,
      pitch: 0.014 * Math.exp(-o / 60),
      dist: 232 + a[3],
      steer: -Math.max(-0.5, Math.min(0.5, ((b[2] - a[2]) * 60 * 3.3) / Math.max(2, a[4]))),
      v: a[4],
      go: o / 60,
      lift: roadAt(-a[1])[1] * sst(45, 150, -a[1]),
    };
  };
  // tyre marks traced from the same path the wheels take
  const SK = { x0: -7, x1: 5, z0: -45, z1: -4 },
    skT = canvas(768, 2048, (g, W, H) => {
      const X = x => ((x - SK.x0) / (SK.x1 - SK.x0)) * W,
        Z = z => ((z - SK.z0) / (SK.z1 - SK.z0)) * H;
      g.lineCap = 'butt';
      for (const [a, b] of [
        [1.86, 0.775],
        [1.86, -0.775],
        [-1.442, 0.775],
        [-1.442, -0.775],
      ])
        for (let k = 0; k < 240; k++) {
          const w = p => [p.x + Math.sin(p.th) * a - Math.cos(p.th) * b, p.z + Math.cos(p.th) * a + Math.sin(p.th) * b],
            p = slide(k / 240),
            q = slide((k + 1) / 240),
            [ax, az] = w(p),
            [bx, bz] = w(q),
            sl = Math.abs(Math.sin(p.th - 0.05));
          for (let r = 0; r < 4; r++) {
            const o = (r - 1.5) * 2.4 * (1 + sl);
            g.strokeStyle = `rgba(12,11,10,${(0.3 + 0.62 * sl) * (0.65 + 0.35 * Math.sin(k * 2.3 + r * 4 + a))})`;
            g.lineWidth = 2.3 * (1 + sl);
            g.beginPath();
            g.moveTo(X(ax) + o, Z(az));
            g.lineTo(X(bx) + o, Z(bz));
            g.stroke();
          }
        }
    });
  const uSkZ = uniform(-99),
    uSkA = uniform(0),
    skm = Std({
      transparent: true,
      depthWrite: false,
      roughness: 0.6,
      polygonOffset: true,
      polygonOffsetFactor: -6,
      polygonOffsetUnits: -6,
    });
  skm.colorNode = vec3(0.012);
  skm.opacityNode = texture(skT)
    .a.mul(uSkA)
    .mul(smoothstep(0.6, 0, pw.z.sub(uSkZ)));
  const skid = new THREE.Mesh(new THREE.PlaneGeometry(SK.x1 - SK.x0, SK.z1 - SK.z0).rotateX(-Math.PI / 2), skm);
  skid.position.set((SK.x0 + SK.x1) / 2, 0.064, (SK.z0 + SK.z1) / 2);
  skid.renderOrder = 1;
  scene.add(skid);
  // tyre smoke and dust
  const pT = canvas(128, 128, g => {
    let s = 7;
    const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 60; i++) {
      const a = r() * 6.28,
        d = 34 * Math.sqrt(r()),
        x = 64 + Math.cos(a) * d,
        y = 64 + Math.sin(a) * d,
        R = 9 + r() * 20,
        q = g.createRadialGradient(x, y, 0, x, y, R);
      q.addColorStop(0, 'rgba(255,255,255,.17)');
      q.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = q;
      g.fillRect(0, 0, 128, 128);
    }
  });
  const uPuff = uniform(V3(1, 1, 1)),
    puffs = Array.from({ length: 44 }, (_, i) => {
      const a = uniform(0),
        m = new THREE.SpriteNodeMaterial({ transparent: true, depthWrite: false });
      m.colorNode = uPuff.mul(texture(pT).a.mul(0.35).add(0.72));
      m.opacityNode = texture(pT).a.mul(a);
      m.rotationNode = uniform(i * 1.7);
      const s = new THREE.Sprite(m);
      s.renderOrder = 6;
      s.visible = false;
      s.userData = { a, age: 9, life: 1, v: V3(0, 0, 0), k: 1 };
      scene.add(s);
      return s;
    });
  let pn = 0;
  const puff = (x, z, vx, vz, k) => {
    const p = puffs[pn++ % puffs.length],
      d = p.userData;
    d.age = 0;
    d.life = 1.5 + Math.random() * 1.4;
    d.k = k * (0.7 + Math.random() * 0.8);
    d.v.set(vx + (Math.random() - 0.5) * 1.4, 0.35 + Math.random() * 0.7, vz + (Math.random() - 0.5) * 1.4);
    p.position.set(x, 0.22, z);
    p.visible = true;
  };

  // ---- what each season adds -----------------------------------------------------------------------------------------
  const Z = [new THREE.Group(), new THREE.Group(), new THREE.Group(), new THREE.Group()];
  Z.forEach(g => scene.add(g));
  // winter: luminarias (paper bags, sand and a candle) along the road, the New Mexico Christmas custom
  const flick = sin(uT.mul(7.3).add(T.instanceIndex.toFloat().mul(2.1)))
    .mul(0.5)
    .add(sin(uT.mul(12.7).add(T.instanceIndex.toFloat().mul(5.3))).mul(0.3))
    .mul(0.1)
    .add(0.95);
  {
    const L = [];
    for (let d = 6.2; d < 86; d += 2.05)
      for (const s of [-1, 1]) {
        const x = roadX(d) + s * 4.55;
        if (s < 0 && d > 15.4 && d < 19) continue;
        L.push(at(x + 0.08 * Math.sin(d * 9), 0.02, -d, Math.sin(d * 5) * 0.3, 1));
      }
    const g = new THREE.BoxGeometry(0.18, 0.29, 0.12, 2, 4, 1).translate(0, 0.145, 0),
      p = g.attributes.position;
    for (let i = 0; i < p.count; i++) if (p.getY(i) > 0.28) p.setY(i, 0.29 + 0.008 * Math.sin(p.getX(i) * 90));
    const m = Std({ roughness: 0.9, side: THREE.DoubleSide }),
      y = positionLocal.y.div(0.29);
    m.colorNode = vec3(0.42, 0.27, 0.14);
    m.emissiveNode = mix(vec3(2.3, 1.02, 0.24), vec3(0.85, 0.28, 0.05), smoothstep(0.12, 0.95, y))
      .mul(flick)
      .mul(U.night)
      .mul(1.25);
    const b = inst(g, m, L);
    Z[0].add(b);
    const pool = new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      polygonOffset: true,
      polygonOffsetFactor: -9,
      polygonOffsetUnits: -9,
    });
    pool.colorNode = vec3(1, 0.46, 0.13)
      .mul(smoothstep(0.5, 0, length(uv().sub(0.5))).pow(2.2))
      .mul(0.36)
      .mul(flick)
      .mul(U.night);
    const pl = inst(new THREE.PlaneGeometry(2.3, 2.3).rotateX(-Math.PI / 2).translate(0, 0.06, 0), pool, L);
    pl.castShadow = pl.receiveShadow = false;
    pl.renderOrder = 3;
    Z[0].add(pl);
  }
  // summer: lightning in the monsoon
  const bolts = [0, 1, 2].map(k => {
    let s = 31 + k * 977;
    const r = () => (s = (s * 16807) % 2147483647) / 2147483647,
      v = [],
      seg = (x, y, w, top, dir, depth) => {
        while (y > (depth ? top : 0) && w > 0.4) {
          const ny = y - 14 - r() * 22,
            nx = x + dir * 9 + (r() - 0.5) * 26;
          v.push(x - w, y, 0, x + w, y, 0, nx - w * 0.97, ny, 0, x + w, y, 0, nx + w * 0.97, ny, 0, nx - w * 0.97, ny, 0);
          if (!depth && r() < 0.24) seg(nx, ny, w * 0.5, ny - 60 - r() * 130, (r() - 0.5) * 3, 1);
          x = nx;
          y = ny;
        }
      };
    seg(0, 420, 1.9, 0, 0, 0);
    const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(v, 3)),
      m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, transparent: true, depthWrite: false });
    m.colorNode = vec3(3.2, 3.5, 5);
    m.emissiveNode = vec3(2.2, 2.4, 4);
    const b = new THREE.Mesh(g, m);
    b.visible = false;
    b.frustumCulled = false;
    Z[2].add(b);
    return b;
  });
  let nextBolt = 2.5,
    boltT = 9,
    boltI = 0;
  // fall: the Balloon Fiesta. Aloft by day; tethered and glowing by night
  const BP = [
      ['#c4122f', '#f7e8c8', '#e9781f', '#f4c02c'],
      ['#0e7f88', '#f4c02c', '#d9234b', '#f7efdf'],
      ['#e4572e', '#f3b61f', '#2f6db5', '#7a3fa0', '#2a9d6b'],
      ['#1c3f94', '#f5c518', '#d62839', '#ffffff'],
    ],
    bT = BP.map((c, k) =>
      canvas(1024, 512, (g, W, H) => {
        const n = 24;
        for (let i = 0; i < n; i++)
          for (let j = 0; j < 16; j++) {
            const q =
              k === 0 ? (j >> 1) + (i >> 1) : k === 1 ? i + (j > 5 && j < 10 ? j : 0) : k === 2 ? i + j : j > 4 && j < 9 ? i >> 1 : j >> 2;
            g.fillStyle = c[((q % c.length) + c.length) % c.length];
            g.fillRect((i * W) / n, (j * H) / 16, W / n + 1, H / 16 + 1);
          }
        g.strokeStyle = 'rgba(0,0,0,.28)';
        g.lineWidth = 1.6;
        for (let i = 0; i <= n; i++) {
          g.beginPath();
          g.moveTo((i * W) / n, 0);
          g.lineTo((i * W) / n, H);
          g.stroke();
        }
        g.strokeStyle = 'rgba(0,0,0,.10)';
        for (let j = 1; j < 26; j++) {
          g.beginPath();
          g.moveTo(0, (j * H) / 26);
          g.lineTo(W, (j * H) / 26);
          g.stroke();
        }
      }),
    );
  const env_ = (() => {
    const pr = [
      [1.0, 0],
      [0.985, 0.2],
      [0.93, 0.4],
      [0.8, 0.62],
      [0.62, 0.79],
      [0.36, 0.935],
      [0.0, 1.0],
    ];
    const pts = [
        new THREE.Vector2(0.13, -1.36),
        new THREE.Vector2(0.3, -1.14),
        new THREE.Vector2(0.52, -0.86),
        new THREE.Vector2(0.74, -0.56),
        new THREE.Vector2(0.91, -0.28),
        ...pr.map(p => new THREE.Vector2(p[0], p[1])),
      ],
      c = new THREE.SplineCurve(pts).getPoints(48);
    const g = new THREE.LatheGeometry(c, 144),
      p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const a = Math.atan2(p.getX(i), p.getZ(i)),
        b = 1 - 0.03 * Math.pow(Math.abs(Math.cos(a * 12)), 6);
      p.setX(i, p.getX(i) * b);
      p.setZ(i, p.getZ(i) * b);
    }
    g.computeVertexNormals();
    return g;
  })();
  const balloons = [
    [-1, 74, -300, 9.2, 0, 10],
    [16, 38, -205, 9, 1, 24],
    [-64, 96, -330, 8.6, 2],
    [58, 88, -430, 9, 3, 34],
    [-20, 150, -640, 8.8, 0],
    [44, 168, -760, 9, 1, 44],
    [-150, 128, -520, 9, 3],
    [118, 60, -540, 8.6, 2],
    [92, 210, -980, 9.2, 0],
    [-10, 66, -820, 8.5, 2],
    [180, 150, -700, 9, 1],
    [-230, 190, -900, 9, 0],
    [250, 96, -900, 8.8, 3],
    [28, 262, -1300, 9, 2],
  ].map(([x, y, z, r, k, ng], i) => {
    const g = new THREE.Group(),
      ub = uniform(0),
      m = new THREE.MeshPhysicalNodeMaterial({ map: bT[k], roughness: 0.62, side: THREE.DoubleSide });
    const tc = texture(bT[k]);
    m.emissiveNode = tc.rgb.mul(mix(vec3(1.5, 0.78, 0.34), vec3(0.62, 0.36, 0.2), smoothstep(0.0, 0.8, uv().y))).mul(ub);
    const e = new THREE.Mesh(env_, m);
    e.rotation.y = i * 1.3;
    g.add(e);
    const bk = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.13, 0.15), Std({ color: '#7a5230', roughness: 0.9 }));
    bk.position.y = -1.72;
    g.add(bk);
    const cr = [];
    for (const a of [-1, 1]) for (const b of [-1, 1]) cr.push(a * 0.115, -1.34, b * 0.115, a * 0.07, -1.66, b * 0.07);
    g.add(
      new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(cr, 3)), wl.material),
    );
    g.scale.setScalar(r);
    g.userData = {
      day: V3(x, y, z),
      night: ng !== undefined ? V3((ng - 14) * 3.6 + 10, r * 1.79 + 1.5, -150 - ng * 3.4) : null,
      ub,
      ph: i * 1.9,
    };
    Z[3].add(g);
    return g;
  });

  // ---- picture: bloom from what is truly lit, film response, a trace of grain ------------------------------------------
  const pipeline = new THREE.RenderPipeline(renderer),
    sp_ = pass(scene, camera);
  sp_.setMRT(mrt({ output, emissive }));
  const outC = sp_.getTextureNode('output'),
    emi = sp_.getTextureNode('emissive'),
    gl = bloom(emi, 0.5, 0.55, 0);
  pipeline.outputColorTransform = false;
  const vig = float(1).sub(
      length(screenUV.sub(vec2(0.5, 0.46)).mul(vec2(1, 0.92)))
        .pow(2.6)
        .mul(0.62),
    ),
    grain = fract(sin(T.screenCoordinate.x.mul(12.9898).add(T.screenCoordinate.y.mul(78.233)).add(fract(uT).mul(37))).mul(43758.5453)).sub(
      0.5,
    );
  renderer.toneMappingExposure = 1;
  const graded = renderOutput(vec4(outC.rgb.add(gl.rgb).mul(vig), 1), THREE.ACESFilmicToneMapping, THREE.SRGBColorSpace);
  pipeline.outputNode = vec4(graded.rgb.add(grain.mul(0.013)), 1);

  // lamps standing in for the light the tubes throw on the desert
  const NL = [
    ['#ff4a38', -1.6, 3.3, 2.6, 34],
    ['#2ad6d0', 0.9, 3.4, 2.9, 30],
    ['#ffa437', 3.4, 3.2, 2.2, 22],
  ].map(([c, x, y, z, i]) => {
    const l = new THREE.PointLight(c, 0, 48, 1.75);
    l.position.set(x, y, z);
    l.userData.i = i;
    sign.group.add(l);
    return l;
  });

  // ---- state ---------------------------------------------------------------------------------------------------------
  let cur = { s: season, n: night, L: look(season, night), T: S0 },
    nxt = null,
    x = 0,
    envStep = -1,
    running = !still,
    t = still ? T_IN + T_SL + 7 : 3.7,
    last = performance.now(),
    word = -1,
    queued = null,
    shadowTick = 0;
  const mixL = (a, b, k) => {
      const o = {};
      for (const p in a) o[p] = Array.isArray(a[p]) ? a[p].map((v, i) => lerp(v, b[p][i], k)) : lerp(a[p], b[p], k);
      return o;
    },
    sw = [0, 0, 0, 0];
  const apply = () => {
    const L = nxt ? mixL(cur.L, nxt.L, x) : cur.L,
      e = L.el * D2R,
      a = SUN_AZ * D2R;
    sun.color.setRGB(...L.sun.map(v => (v * L.gain) / 3.7));
    sun.intensity = Math.PI * 3.7;
    sun.position
      .set(Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e))
      .multiplyScalar(44)
      .add(sun.target.position);
    SEASONS.forEach((_, i) => (sw[i] = (cur.s === i ? 1 - x : 0) + (nxt && nxt.s === i ? x : 0)));
    U.season.value.set(...sw);
    U.snow.value = L.snow;
    U.wet.value = L.wet;
    U.night.value = L.night;
    U.gain.value = L.gain;
    U.gtint.value.set(...L.tint);
    const c = 1 / Math.tan(e);
    U.shDir.value.set(Math.sin(-a) * Math.min(c, 2.6), Math.cos(a) * Math.min(c, 2.6)).multiplyScalar(1);
    U.shAmt.value = lerp(0.62, 0.4, L.night);
    U.tint.value.set(...L.sun.map((v, i) => (v * 0.74 + L.sky[i] * 0.8) * L.gain));
    const nk = L.night;
    U.neon.value.set(0.55 * nk, 0.34 * nk, 0.38 * nk);
    sign.u.gain.value = lerp(0.46, 0.86, nk);
    sign.u.glow.value = lerp(0.1, 0.52, nk);
    NL.forEach(l => (l.intensity = l.userData.i * nk));
    beam.intensity = 95 * nk;
    tail.intensity = 3 * nk;
    car.mats.lens.emissiveIntensity = 2.6 * nk;
    car.mats.amber.emissiveIntensity = 0.9 * nk;
    car.mats.tail.emissiveIntensity = lerp(0.1, 1.7, nk);
    sparky.eye.emissiveIntensity = lerp(0.9, 2.4, nk);
    sparky.bulb.emissiveIntensity = lerp(0.5, 1.8, nk);
    gl.strength.value = lerp(0.05, 0.2, nk);
    gl.radius.value = lerp(0.35, 0.62, nk);
    const pf = L.sun.map((v, i) => (v * 0.55 + L.sky[i] * 0.9) * L.gain);
    uPuff.value.set(pf[0] * 0.42 + 0.1 * nk, pf[1] * 0.385 + 0.05 * nk, pf[2] * 0.34 + 0.06 * nk);
    kA.value = cur.L.skyK;
    lkA.value = cur.L.landK;
    if (nxt) {
      kB.value = nxt.L.skyK;
      lkB.value = nxt.L.landK;
    }
    uX.value = nxt ? x : 0;
    const es = nxt ? Math.floor(x * 5) : 99;
    if (es !== envStep) {
      envStep = es;
      fillEnv(cur.T[2], (nxt || cur).T[2], nxt ? es / 5 : 0, cur.L, (nxt || cur).L);
    }
    const vis = nxt ? (x > 0.5 ? nxt : cur) : cur;
    if (vis.s !== apply.s) {
      apply.s = vis.s;
      plants.setSeason(vis.s);
      placeStars(vis.s);
      Z.forEach((g, i) => (g.visible = i === vis.s));
    }
    balloons.forEach(b => {
      const d = b.userData,
        n = vis.n;
      b.visible = !n || !!d.night;
    });
    apply.n = vis.n;
    sun.shadow.intensity = lerp(1, 0.78, nk);
    sun.shadow.needsUpdate = true;
  };
  let goal = '';
  // cross-fade to another season or time of day; only the latest request counts, however the downloads finish
  const set = async (s, n) => {
    goal = key(s, n);
    if (nxt) {
      queued = [s, n];
      return;
    }
    if (s === cur.s && n === cur.n) return;
    const [tx] = await Promise.all([
      state(s, n),
      s === 0 && !snowTex.t
        ? plantSnow().then(v => {
            atlas.snow = v;
            plants.setSnow(v);
          })
        : 0,
    ]);
    if (goal !== key(s, n)) return;
    if (nxt) {
      queued = [s, n];
      return;
    }
    sB.value = tx[0];
    lB.value = tx[1];
    nxt = { s, n, L: look(s, n), T: tx };
    x = 0;
    envStep = -1;
  };

  // ---- framing: keep the car and sign in the clear part of the picture, beside the copy or above it ---------------------
  const aim = { x: 0, y: 0 },
    lk = { x: 0, y: 0 },
    view = { pitch: 0.16 };
  const fit = () => {
    const W = host.clientWidth,
      H = Math.max(1, host.clientHeight),
      side = getComputedStyle(overlay).position === 'absolute';
    renderer.setSize(W, H);
    const free = side ? Math.max(320, panel.getBoundingClientRect().left - host.getBoundingClientRect().left) : W;
    const f = Math.max(47.5, Math.min(68, (2 * Math.atan((0.425 * H) / free)) / D2R));
    camera.fov = f;
    camera.aspect = W / H;
    view.pitch = Math.atan(0.4 * Math.tan((f * D2R) / 2));
    const sh = side ? 0.5 * W - free * 0.505 : 0;
    if (sh > 4) camera.setViewOffset(W, H, sh, 0, W, H);
    else camera.clearViewOffset();
    camera.updateProjectionMatrix();
  };
  new ResizeObserver(fit).observe(host);
  fit();
  hero.addEventListener('pointermove', e => {
    const r = hero.getBoundingClientRect();
    aim.x = (e.clientX - r.left) / r.width - 0.5;
    aim.y = (e.clientY - r.top) / r.height - 0.5;
  });
  hero.addEventListener('pointerleave', () => {
    aim.x = aim.y = 0;
  });

  const drive = (tt, dt) => {
    const p = pose(tt),
      q = rig;
    q.position.set(p.x, p.lift + 0.058, p.z);
    q.rotation.y = p.th - Math.PI / 2;
    body.rotation.set(p.roll, 0, p.pitch);
    body.position.y = p.v > 1 ? Math.sin(tt * 23) * 0.004 + Math.sin(tt * 9.1) * 0.006 : Math.sin(tt * 38) * 0.0009;
    q.visible = tt < LOOP - 1.2;
    ao.visible = q.position.z > -60;
    car.wheels.forEach(w => {
      const u = w.userData;
      u.spin.rotation.z = (-p.dist / car.tireRadius) * u.side;
      if (u.front) w.rotation.y = (u.side < 0 ? Math.PI : 0) - p.steer;
    });
    const wind = p.v > 2 ? 1 : 0.32;
    lobo.wind.value = lerp(lobo.wind.value, wind, Math.min(1, dt * 2));
    const h = p.hold ?? -1;
    lobo.head.rotation.y = h > 0 ? -0.62 * sst(0.8, 1.8, h) * (1 - sst(12.5, 13.6, h)) + 0.03 * Math.sin(tt * 1.3) : -p.steer * 0.6;
    lobo.head.rotation.z = h > 0 ? 0.03 * Math.sin(tt * 0.9) : 0;
    sparky.head.rotation.y = h > 0 ? -0.55 * sst(0.4, 1.2, h) + 0.12 * Math.sin(tt * 0.8) : 0.1 * Math.sin(tt * 2);
    sparky.fore.rotation.x =
      h > 0.6 && h < 14 ? 0.42 * Math.sin(tt * 6.2) * (Math.sin(tt * 0.7) > -0.35 ? 1 : 0.1) : 0.12 * Math.sin(tt * 11) * wind;
    sparky.ball.position.x = 0.006 * Math.sin(tt * 13) * wind;
    if (tt < T_IN) {
      uSkZ.value = -99;
      uSkA.value = 1;
    } else if (tt < T_IN + T_SL) {
      uSkZ.value = p.z + 1.4;
      uSkA.value = 0.95;
    } else {
      uSkZ.value = 9;
      uSkA.value = tt > LOOP - 6 ? Math.max(0, (LOOP - 1 - tt) / 5) : 0.95;
    }
    if (dt > 0) {
      const back = k => [p.x - Math.sin(p.th) * 1.5 + Math.cos(p.th) * k * 0.8, p.z - Math.cos(p.th) * 1.5 - Math.sin(p.th) * k * 0.8];
      if (p.slip > 0.08 && p.slip < 0.96)
        for (const k of [-1, 1])
          if (Math.random() < dt * 26) {
            const b = back(k);
            puff(b[0], b[1], 1.2, 3.2 * (1 - p.slip), 1.15);
          }
      if (p.go > 0.15 && p.go < 3.6 && Math.random() < dt * 20) {
        const b = back(Math.random() < 0.5 ? -1 : 1);
        puff(b[0], b[1], -Math.sin(p.th) * 1.4, -Math.cos(p.th) * 1.4, 1);
      }
      if (tt < T_IN && tt > 1 && Math.random() < dt * 9) puff(p.x - 1.3, p.z - 3, 0, -1, 1.2);
    }
    puffs.forEach(s => {
      const d = s.userData;
      if (!s.visible) return;
      d.age += dt;
      if (d.age > d.life) {
        s.visible = false;
        return;
      }
      const k = d.age / d.life;
      s.position.addScaledVector(d.v, dt);
      d.v.multiplyScalar(1 - dt * 1.3);
      const z = (0.6 + Math.pow(k, 0.6) * 3.0) * d.k;
      s.scale.set(z, z, 1);
      d.a.value = 0.42 * Math.pow(1 - k, 1.5) * sst(0, 0.06, k);
    });
    return p.v > 0.2 || h < 1.2;
  };
  apply();
  drive(t % LOOP, 0);
  note('scene built');
  await sp_.compileAsync(renderer);
  note('shaders ready');
  let shown = false,
    frames = 0;
  const ready = {};
  // has anything reached the canvas? read straight after drawing, while the frame is still there
  const eye = document.createElement('canvas');
  eye.width = eye.height = 24;
  const drawn = () => {
    const g = eye.getContext('2d', { willReadFrequently: true });
    g.clearRect(0, 0, 24, 24);
    g.drawImage(renderer.domElement, 0, 0, 24, 24);
    const d = g.getImageData(0, 0, 24, 24).data;
    let lo = 255,
      hi = 0,
      a = 0;
    for (let i = 0; i < d.length; i += 4) {
      const v = d[i] + d[i + 1] + d[i + 2];
      lo = Math.min(lo, v);
      hi = Math.max(hi, v);
      a += d[i + 3];
    }
    return { ok: hi - lo > 24, lo, hi, alpha: Math.round(a / 576) };
  };
  // keep it smooth: drop the internal resolution a step when frames run long, and stop drawing when scrolled out of sight
  let inView = true,
    ratio = DPR,
    slow = 0,
    seen = 0;
  new IntersectionObserver(e => {
    inView = e[0].isIntersecting;
  }).observe(host);
  const pace = ms => {
    if (!running || ++seen < 40) return;
    slow += (ms - slow) * 0.06;
    if (slow > 27 && ratio > 0.7) {
      ratio = Math.max(0.7, ratio * 0.82);
      renderer.setPixelRatio(ratio);
      fit();
      seen = 0;
      slow = 0;
    }
  };
  renderer.setAnimationLoop(now => {
    if (!inView && shown) {
      last = now;
      return;
    }
    pace(now - last);
    const raw = Math.min(now - last, 70) / 1000,
      dt = running ? raw : 0;
    last = now;
    t += dt;
    uT.value = t;
    if (nxt) {
      x = Math.min(1, x + raw / 1.6);
      const e = x;
      if (x >= 1) {
        cur = nxt;
        nxt = null;
        x = 0;
        sA.value = cur.T[0];
        lA.value = cur.T[1];
        envStep = -1;
      }
      apply();
      if (!nxt && queued) {
        const q = queued;
        queued = null;
        set(...q);
      }
    }
    const moving = drive(t % LOOP, dt);
    if (moving || shadowTick++ % 5 === 0) sun.shadow.needsUpdate = true;
    sign.update(t);
    if (Z[2].visible) {
      nextBolt -= dt;
      if (nextBolt < 0) {
        nextBolt = 3 + Math.random() * 6;
        boltT = 0;
        boltI = Math.floor(Math.random() * 3);
        uFlashAz.value = 2 + Math.random() * 13;
        const b = bolts[boltI],
          a = uFlashAz.value * D2R;
        b.position.set(Math.sin(a) * 2400, 6, -Math.cos(a) * 2400);
        b.rotation.y = -a;
      }
      boltT += dt;
      const f = boltT < 0.09 ? 1 : boltT < 0.15 ? 0.25 : boltT < 0.24 ? 0.85 : Math.max(0, 0.55 - (boltT - 0.24) * 1.6);
      uFlash.value = running ? f * lerp(0.12, 1, U.night.value) : 0;
      bolts.forEach(
        (b, i) => (b.visible = running && i === boltI && (boltT < 0.09 || (boltT > 0.15 && boltT < 0.24)) && U.night.value > 0.4),
      );
    } else uFlash.value = 0;
    if (Z[3].visible)
      balloons.forEach((b, i) => {
        const d = b.userData,
          n = apply.n && d.night;
        b.position.copy(n ? d.night : d.day);
        if (!n) {
          b.position.y += Math.sin(t * 0.11 + d.ph) * 3.4;
          b.position.x += Math.sin(t * 0.05 + d.ph) * 5;
          b.rotation.y = t * 0.03 + d.ph;
        } else b.rotation.z = 0.012 * Math.sin(t * 0.7 + d.ph);
        const w = Math.sin(t * 0.9 + d.ph * 2.3),
          k = sst(-0.35, 0.15, w);
        d.ub.value = n ? 0.1 + 1.05 * k * (0.9 + 0.1 * Math.sin(t * 23 + i)) : 0.06 + 0.1 * sst(0.82, 0.9, Math.sin(t * 0.33 + d.ph));
      });
    lk.x += (aim.x - lk.x) * Math.min(1, raw * 3);
    lk.y += (aim.y - lk.y) * Math.min(1, raw * 3);
    camera.position.set(lk.x * 0.95, 1.42 - lk.y * 0.3, 0);
    const yaw = -7.2 * D2R + lk.x * 0.035,
      pt = view.pitch - lk.y * 0.02;
    camera.lookAt(camera.position.x + Math.sin(yaw) * 10, camera.position.y + Math.tan(pt) * 10, -Math.cos(yaw) * 10);
    sky.position.copy(camera.position);
    try {
      pipeline.render();
    } catch (e) {
      onError('render: ' + (e.stack || e));
      renderer.setAnimationLoop(null);
      return;
    }
    frames++;
    if (ready.probe) {
      ready.probe(drawn());
      ready.probe = null;
    }
    if (!shown) {
      shown = true;
      ready.cb?.();
    }
  });
  return {
    backend: renderer.backend.isWebGPUBackend ? 'WebGPU' : 'WebGL2',
    set,
    run(v) {
      running = v;
    },
    get busy() {
      return !!nxt;
    },
    seek(v) {
      t = v;
    },
    onReady(f) {
      shown ? f() : (ready.cb = f);
    },
    times: { park: T_IN + T_SL + 6, slide: T_IN + 1.1, out: T_IN + T_SL + T_HOLD + 3 },
    probe: () => new Promise(r => (ready.probe = r)),
    stop() {
      renderer.setAnimationLoop(null);
      renderer.domElement.remove();
      try {
        renderer.dispose();
      } catch (e) {}
    },
    get frames() {
      return frames;
    },
    get ratio() {
      return ratio;
    },
    settle: () => renderer.backend.device?.queue?.onSubmittedWorkDone?.() ?? Promise.resolve(),
  };
}
