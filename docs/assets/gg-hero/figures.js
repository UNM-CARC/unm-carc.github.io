// Lobo (a grey wolf in aviators and a red bandana, driving) and Sparky (a tin robot riding shotgun, waving), as 3D figures.
import * as THREE from 'three/webgpu';
import {
  attribute,
  uniform,
  positionLocal,
  positionGeometry,
  normalLocal,
  vec3,
  float,
  mix,
  mx_worley_noise_float,
  mx_noise_float,
} from 'three/tsl';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
// ramps may run either way here; the built-in is undefined when its edges are reversed
const smoothstep = (a, b, x) => {
  a = float(a);
  b = float(b);
  const t = float(x).sub(a).div(b.sub(a)).clamp(0, 1);
  return t.mul(t).mul(float(3).sub(t.mul(2)));
};

const V = (x, y, z) => new THREE.Vector3(x, y, z),
  len = Math.hypot;
// a small surface-nets mesher: turns a signed distance function into a smooth mesh
function mesh(f, lo, hi, n) {
  const d = hi.map((h, i) => (h - lo[i]) / n),
    N = n + 1,
    val = new Float32Array(N * N * N),
    id = (i, j, k) => i + N * (j + N * k);
  for (let k = 0; k < N; k++)
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) val[id(i, j, k)] = f(lo[0] + i * d[0], lo[1] + j * d[1], lo[2] + k * d[2]);
  const vi = new Int32Array(N * N * N).fill(-1),
    pos = [],
    idx = [],
    E = [];
  for (let a = 0; a < 8; a++) for (let b = 1; b < 8; b <<= 1) if (!(a & b)) E.push([a, a | b]);
  for (let k = 0; k < n; k++)
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        const c = [];
        let m = 0;
        for (let a = 0; a < 8; a++) {
          c[a] = val[id(i + (a & 1), j + ((a >> 1) & 1), k + (a >> 2))];
          if (c[a] < 0) m++;
        }
        if (m === 0 || m === 8) continue;
        let x = 0,
          y = 0,
          z = 0,
          q = 0;
        for (const [a, b] of E)
          if (c[a] < 0 !== c[b] < 0) {
            const t = c[a] / (c[a] - c[b]);
            x += (a & 1) + t * ((b & 1) - (a & 1));
            y += ((a >> 1) & 1) + t * (((b >> 1) & 1) - ((a >> 1) & 1));
            z += (a >> 2) + t * ((b >> 2) - (a >> 2));
            q++;
          }
        vi[id(i, j, k)] = pos.length / 3;
        pos.push(lo[0] + (i + x / q) * d[0], lo[1] + (j + y / q) * d[1], lo[2] + (k + z / q) * d[2]);
      }
  for (let k = 1; k < n; k++)
    for (let j = 1; j < n; j++)
      for (let i = 1; i < n; i++) {
        const a = val[id(i, j, k)] < 0;
        const quad = (p, q, r, s, fl) => {
          if (p < 0 || q < 0 || r < 0 || s < 0) return;
          fl ? idx.push(p, q, r, p, r, s) : idx.push(p, r, q, p, s, r);
        };
        if (a !== val[id(i + 1, j, k)] < 0) quad(vi[id(i, j - 1, k - 1)], vi[id(i, j, k - 1)], vi[id(i, j, k)], vi[id(i, j - 1, k)], a);
        if (a !== val[id(i, j + 1, k)] < 0) quad(vi[id(i - 1, j, k - 1)], vi[id(i - 1, j, k)], vi[id(i, j, k)], vi[id(i, j, k - 1)], a);
        if (a !== val[id(i, j, k + 1)] < 0) quad(vi[id(i - 1, j - 1, k)], vi[id(i, j - 1, k)], vi[id(i, j, k)], vi[id(i - 1, j, k)], a);
      }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
const smin = (a, b, k) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
};
const ell = (x, y, z, c, r) => {
  const u = (x - c[0]) / r[0],
    v = (y - c[1]) / r[1],
    w = (z - c[2]) / r[2],
    q = len(u, v, w);
  return (q - 1) * Math.min(...r) * 0.9;
};
const cap = (x, y, z, a, b, r0, r1) => {
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]],
    l = d[0] ** 2 + d[1] ** 2 + d[2] ** 2,
    t = Math.min(1, Math.max(0, ((x - a[0]) * d[0] + (y - a[1]) * d[1] + (z - a[2]) * d[2]) / l));
  return len(x - a[0] - d[0] * t, y - a[1] - d[1] * t, z - a[2] - d[2] * t) - (r0 + (r1 - r0) * t);
};

// Wolf space: +x is where he looks, y up, head centre at the origin.
export function buildLobo(uTime) {
  const g = new THREE.Group(),
    head = new THREE.Group();
  g.add(head);
  const ear = (x, y, z, s) => {
    const zz = z * s;
    const o = cap(x, y, zz, [-0.045, 0.085, 0.07], [-0.062, 0.222, 0.098], 0.047, 0.008),
      inn = ell(x, y, zz, [-0.008, 0.15, 0.084], [0.03, 0.075, 0.034]);
    return Math.max(o, -inn);
  };
  const fHead = (x, y, z) => {
    let d = ell(x, y, z, [-0.02, 0.025, 0], [0.125, 0.108, 0.108]);
    d = smin(d, ell(x, y, z, [-0.045, -0.045, 0], [0.105, 0.105, 0.138]), 0.07); // skull, cheek ruff
    d = smin(d, cap(x, y, z, [0.06, -0.018, 0], [0.196, -0.046, 0], 0.062, 0.034), 0.055);
    d = smin(d, cap(x, y, z, [0.05, -0.062, 0], [0.168, -0.08, 0], 0.04, 0.023), 0.03); // muzzle, jaw
    d = smin(d, ell(x, y, z, [0.075, 0.05, 0.038 * Math.sign(z || 1)], [0.045, 0.024, 0.03]), 0.03);
    d = Math.min(d, smin(ear(x, y, z, 1), ear(x, y, z, -1), 0.01));
    d = smin(d, cap(x, y, z, [-0.07, -0.08, 0], [-0.115, -0.25, 0], 0.108, 0.125), 0.07);
    return d;
  };
  const fBody = (x, y, z) => {
    let d = cap(x, y, z, [-0.115, -0.24, 0], [-0.13, -0.62, 0], 0.148, 0.185);
    for (const s of [1, -1]) {
      d = smin(d, cap(x, y, z, [-0.11, -0.33, 0.15 * s], [0.05, -0.5, 0.235 * s], 0.066, 0.05), 0.05);
      d = smin(d, cap(x, y, z, [0.05, -0.5, 0.235 * s], [0.305, -0.375, 0.15 * s], 0.05, 0.036), 0.03);
      d = smin(d, ell(x, y, z, [0.325, -0.365, 0.145 * s], [0.045, 0.034, 0.036]), 0.02);
    }
    return d;
  };
  const C = h => new THREE.Color(h),
    dark = C('#2f2d2c'),
    mid = C('#6d6860'),
    pale = C('#c9bfae'),
    tan = C('#84694c'),
    blk = C('#26241f'),
    t = new THREE.Color();
  const paint = (geo, body) => {
    const p = geo.attributes.position,
      n = geo.attributes.normal,
      c = new Float32Array(p.count * 3),
      l = new Float32Array(p.count);
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i),
        y = p.getY(i),
        z = Math.abs(p.getZ(i)),
        ny = n.getY(i),
        sm = (a, b, v) => {
          v = Math.min(1, Math.max(0, (v - a) / (b - a)));
          return v * v * (3 - 2 * v);
        };
      t.copy(mid);
      t.lerp(dark, sm(0.1, 0.8, ny) * 0.85);
      t.lerp(tan, sm(0.02, 0.1, z) * sm(0.06, -0.02, y) * 0.5);
      let L = 1;
      if (!body) {
        t.lerp(pale, sm(0.02, -0.045, y) * sm(-0.1, 0.06, x));
        t.lerp(pale, sm(-0.03, -0.09, y) * sm(-0.13, -0.02, x) * 0.9);
        t.lerp(dark, sm(0.02, 0.0, z) * sm(-0.03, 0.03, y) * 0.8);
        t.lerp(pale, sm(0.045, 0.07, x) * sm(0.045, 0.02, Math.abs(y - 0.065)) * sm(0.02, 0.045, z) * 0.7);
        if (y > 0.11) {
          t.copy(dark).lerp(tan, 0.35);
          if (n.getX(i) > 0.25) t.lerp(pale, 0.55);
          L = 0.45;
        }
        L *= 1 - 0.86 * sm(0.03, 0.09, x) * sm(0.12, 0.06, Math.abs(y));
        if (y < -0.02 && x < 0.03) L = 1.55;
        if (x > 0.185 && y > -0.05) {
          t.copy(blk);
          L = 0;
        }
      } else {
        if (n.getX(i) > 0.2 && z < 0.12) t.lerp(pale, 0.65);
        L = x > 0.02 ? 0.5 : 1.25;
        if (x > 0.27) L = 0.2;
      }
      c.set([t.r, t.g, t.b], i * 3);
      l[i] = L;
    }
    geo.setAttribute('fur', new THREE.BufferAttribute(c, 3));
    geo.setAttribute('len', new THREE.BufferAttribute(l, 1));
    return geo;
  };
  // fur: the skin, then instanced shells pushed out along a combed-back direction, thinned to strands by cell noise
  const SH = 14,
    furry = (geo, L, comb) => {
      const skin = new THREE.MeshStandardNodeMaterial({ roughness: 1 }),
        col = attribute('fur', 'vec3');
      skin.colorNode = col.mul(0.8);
      const s = new THREE.Mesh(geo, skin);
      s.castShadow = s.receiveShadow = true;
      const ig = new THREE.InstancedBufferGeometry();
      ig.index = geo.index;
      for (const k in geo.attributes) ig.setAttribute(k, geo.attributes[k]);
      ig.instanceCount = SH;
      ig.setAttribute(
        'layer',
        new THREE.InstancedBufferAttribute(
          new Float32Array(SH).map((_, i) => (i + 1) / SH),
          1,
        ),
      );
      const m = new THREE.MeshStandardNodeMaterial({ roughness: 1, envMapIntensity: 0.7, alphaTest: 0.5, side: THREE.DoubleSide }),
        h = attribute('layer', 'float'),
        ln = attribute('len', 'float').mul(L);
      m.positionNode = positionGeometry.add(normalLocal.mul(h.mul(ln))).add(
        vec3(...comb)
          .mul(h.mul(h))
          .mul(ln)
          .mul(0.9),
      );
      const q = positionGeometry.mul(vec3(120, 150, 150)),
        strand = mx_worley_noise_float(q),
        tone = mx_noise_float(positionGeometry.mul(46)).mul(0.32).add(1);
      m.opacityNode = smoothstep(float(0.98).sub(h.mul(0.72)), float(0.86).sub(h.mul(0.72)), strand);
      m.colorNode = col.mul(tone).mul(mix(0.66, 1.12, h));
      const f = new THREE.Mesh(ig, m);
      f.frustumCulled = false;
      f.receiveShadow = true;
      const o = new THREE.Group();
      o.add(s, f);
      return o;
    };
  head.add(furry(paint(mesh(fHead, [-0.3, -0.3, -0.2], [0.25, 0.26, 0.2], 58)), 0.032, [-1, -0.45, 0]));
  g.add(furry(paint(mesh(fBody, [-0.36, -0.86, -0.34], [0.42, -0.1, 0.34], 46), true), 0.03, [-0.4, -1, 0]));
  const S = o => new THREE.MeshPhysicalNodeMaterial(o),
    put = (geo, mat, p, r = [0, 0, 0], to = head) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(...p);
      m.rotation.set(...r);
      m.castShadow = true;
      to.add(m);
      return m;
    };
  put(
    new THREE.SphereGeometry(0.021, 18, 12).scale(0.8, 0.72, 1.15),
    S({ color: '#0c0b0b', roughness: 0.28, clearcoat: 0.6 }),
    [0.226, -0.036, 0],
  );
  // gold aviators
  const gold = new THREE.MeshStandardNodeMaterial({ color: '#e3b95c', metalness: 1, roughness: 0.16 }),
    lens = S({ color: '#0d2b2a', roughness: 0.03, metalness: 0.55, clearcoat: 1 });
  const sh = new THREE.Shape();
  sh.moveTo(-0.034, 0.022);
  sh.bezierCurveTo(-0.01, 0.03, 0.018, 0.03, 0.036, 0.022);
  sh.bezierCurveTo(0.04, -0.006, 0.024, -0.036, -0.002, -0.038);
  sh.bezierCurveTo(-0.028, -0.036, -0.04, -0.006, -0.034, 0.022);
  for (const s of [1, -1]) {
    const o = new THREE.Group();
    o.position.set(0.143, 0.034, 0.044 * s);
    o.rotation.y = Math.PI / 2 - 0.3 * s;
    o.scale.x = -s;
    const l = new THREE.Mesh(new THREE.ShapeGeometry(sh, 18), lens);
    l.material.side = THREE.DoubleSide;
    o.add(l);
    o.add(
      new THREE.Mesh(
        new THREE.TubeGeometry(
          new THREE.CatmullRomCurve3(
            sh.getPoints(18).map(p => V(p.x, p.y, 0)),
            true,
          ),
          60,
          0.0022,
          6,
          true,
        ),
        gold,
      ),
    );
    head.add(o);
    head.add(
      new THREE.Mesh(
        new THREE.TubeGeometry(
          new THREE.CatmullRomCurve3([V(0.128, 0.05, 0.08 * s), V(0.05, 0.054, 0.128 * s), V(-0.05, 0.05, 0.14 * s)]),
          14,
          0.0022,
          5,
        ),
        gold,
      ),
    );
  }
  put(new THREE.CylinderGeometry(0.002, 0.002, 0.026, 6), gold, [0.15, 0.05, 0], [Math.PI / 2, 0, 0]);
  // red bandana, knotted at the back, tails in the wind
  const cloth = S({ color: '#b20d25', roughness: 0.82, side: THREE.DoubleSide }),
    wrap = new THREE.CylinderGeometry(0.176, 0.226, 0.095, 40, 5, true),
    wp = wrap.attributes.position;
  for (let i = 0; i < wp.count; i++) {
    const x = wp.getX(i),
      y = wp.getY(i),
      z = wp.getZ(i),
      a = Math.atan2(z, x),
      w = 1 + 0.045 * Math.sin(a * 9 + y * 60) + 0.03 * Math.sin(a * 17);
    wp.setXYZ(i, x * w, y - (x > 0 ? 0.15 * Math.pow(x / 0.2, 2) * (0.5 - y / 0.085) : 0), z * w);
  }
  wrap.computeVertexNormals();
  put(wrap, cloth, [-0.115, -0.225, 0], [0, 0, -0.12], g);
  const tail = (w, L, ph) => {
    const t_ = new THREE.PlaneGeometry(L, w, 18, 4).translate(-L / 2, 0, 0),
      m = S({ color: '#c2142d', roughness: 0.82, side: THREE.DoubleSide }),
      p = positionLocal,
      k = p.x.div(-L);
    m.positionNode = vec3(
      p.x,
      p.y
        .mul(float(1).sub(k.mul(0.55)))
        .add(k.mul(k).mul(-0.06))
        .add(
          uWind
            .mul(uTime.mul(7).add(p.x.mul(20)).add(ph).sin())
            .mul(k)
            .mul(0.022),
        ),
      p.z.add(
        uWind
          .mul(uTime.mul(5.2).add(p.x.mul(26)).add(ph).sin())
          .mul(k)
          .mul(0.04),
      ),
    );
    return m && new THREE.Mesh(t_, m);
  };
  const uWind = uniform(1),
    k1 = tail(0.075, 0.27, 0),
    k2 = tail(0.062, 0.22, 1.9);
  k1.position.set(-0.275, -0.205, 0.02);
  k2.position.set(-0.27, -0.225, -0.01);
  k2.rotation.z = 0.28;
  k1.castShadow = k2.castShadow = true;
  g.add(k1, k2);
  put(new THREE.SphereGeometry(0.026, 12, 10), cloth, [-0.275, -0.215, 0], [0, 0, 0], g);
  return { group: g, head, wind: uWind };
}

export function buildSparky() {
  const g = new THREE.Group(),
    S = o => new THREE.MeshPhysicalNodeMaterial(o),
    n = mx_noise_float(positionLocal.mul(vec3(14, 60, 14)))
      .mul(0.5)
      .add(0.5);
  const tin = S({ color: '#c3c8cc', metalness: 1, roughness: 0.3 });
  tin.roughnessNode = mix(0.18, 0.42, n);
  const red = S({ color: '#b3122a', metalness: 0.35, roughness: 0.32, clearcoat: 1 }),
    tq = S({ color: '#128a92', metalness: 0.35, roughness: 0.32, clearcoat: 1 }),
    dk = S({ color: '#0e1012', roughness: 0.35, clearcoat: 1 }),
    cr = S({ color: '#ebecee', metalness: 1, roughness: 0.07 }),
    rub = S({ color: '#1b1c1e', roughness: 0.8 });
  const eye = new THREE.MeshStandardNodeMaterial({ color: '#0b3b40', emissive: '#4ff2ff', emissiveIntensity: 1.6 }),
    bulb = new THREE.MeshStandardNodeMaterial({ color: '#7d0a18', emissive: '#ff2a3c', emissiveIntensity: 1.2, roughness: 0.15 });
  const put = (geo, mat, p, r = [0, 0, 0], to = g) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(...p);
      m.rotation.set(...r);
      m.castShadow = m.receiveShadow = true;
      to.add(m);
      return m;
    },
    cyl = (a, b, h, s = 28) => new THREE.CylinderGeometry(a, b, h, s),
    q = Math.PI / 2;
  // body: a pressed-tin barrel with a lithographed bolt
  put(new RoundedBoxGeometry(0.24, 0.34, 0.34, 6, 0.055), tin, [-0.02, 0.02, 0]);
  put(new RoundedBoxGeometry(0.03, 0.17, 0.22, 4, 0.012), red, [0.103, 0.05, 0]);
  const b = new THREE.Shape(
    [
      [0.018, 0.068],
      [-0.034, -0.008],
      [-0.004, -0.008],
      [-0.02, -0.07],
      [0.036, 0.012],
      [0.006, 0.012],
    ].map(p => new THREE.Vector2(...p)),
  );
  put(
    new THREE.ExtrudeGeometry(b, { depth: 0.006, bevelEnabled: false }),
    S({ color: '#ffd23c', metalness: 0.3, roughness: 0.3, clearcoat: 1 }),
    [0.118, 0.05, 0],
    [0, q, 0],
  );
  for (const z of [-0.06, 0, 0.06]) put(cyl(0.012, 0.012, 0.012, 16), [bulb, cr, eye][z / 0.06 + 1], [0.105, -0.075, z], [0, 0, q]);
  for (const y of [-0.12, 0.16]) for (const z of [-0.13, 0.13]) put(new THREE.SphereGeometry(0.009, 10, 8), cr, [0.098, y, z]);
  put(cyl(0.052, 0.06, 0.05), rub, [-0.02, 0.215, 0]);
  for (const y of [0.205, 0.218, 0.231]) put(new THREE.TorusGeometry(0.055, 0.006, 8, 28), cr, [-0.02, y, 0], [q, 0, 0]);
  // head, turned towards the road ahead
  const head = new THREE.Group();
  head.position.set(-0.02, 0.245, 0);
  g.add(head);
  const H = (geo, mat, p, r) => put(geo, mat, p, r, head);
  H(
    new THREE.LatheGeometry(
      [
        [0.0005, 0.245],
        [0.05, 0.241],
        [0.092, 0.222],
        [0.118, 0.185],
        [0.124, 0.14],
        [0.124, 0.02],
        [0.116, 0.004],
        [0.0005, 0],
      ].map(p => new THREE.Vector2(...p)),
      44,
    ),
    tin,
    [0, 0, 0],
  );
  H(new THREE.TorusGeometry(0.1245, 0.006, 8, 48), tq, [0, 0.175, 0], [q, 0, 0]);
  H(new THREE.TorusGeometry(0.1245, 0.006, 8, 48), red, [0, 0.018, 0], [q, 0, 0]);
  const visor = new THREE.CylinderGeometry(0.128, 0.128, 0.064, 40, 1, true, q - 1.02, 2.04);
  H(visor, dk, [0.0, 0.135, 0]).material.side = THREE.DoubleSide;
  for (const z of [-0.052, 0.052]) {
    const a = Math.asin(z / 0.128),
      x = Math.cos(a) * 0.129;
    H(cyl(0.0225, 0.0225, 0.01, 26), eye, [x, 0.135, z], [0, -a, q]);
    H(new THREE.TorusGeometry(0.0245, 0.0042, 8, 28), cr, [x + 0.004, 0.135, z], [0, q - a, 0]);
  }
  for (let i = 0; i < 6; i++) {
    const z = (i - 2.5) * 0.017,
      a = Math.asin(z / 0.124);
    H(new THREE.BoxGeometry(0.006, 0.036, 0.008), dk, [Math.cos(a) * 0.125, 0.06, z], [0, -a, 0]);
  }
  for (const s of [1, -1]) {
    H(cyl(0.03, 0.034, 0.026), red, [0, 0.125, 0.134 * s], [q, 0, 0]);
    H(cyl(0.013, 0.013, 0.03), cr, [0, 0.125, 0.15 * s], [q, 0, 0]);
  }
  const sp = [];
  for (let i = 0; i <= 90; i++) {
    const a = (i / 90) * Math.PI * 12;
    sp.push(V(Math.cos(a) * 0.011, 0.245 + (i / 90) * 0.1, Math.sin(a) * 0.011));
  }
  H(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(sp), 220, 0.0026, 5), cr, [0, 0, 0]);
  const ball = H(new THREE.SphereGeometry(0.02, 18, 14), bulb, [0, 0.362, 0]);
  // arms: one on the door, one waving
  const joint = (to, p) => put(new THREE.SphereGeometry(0.03, 18, 14), cr, p, [0, 0, 0], to),
    arm = (to, a, c) => {
      const A = V(...a),
        B = V(...c),
        m = put(cyl(0.019, 0.021, A.distanceTo(B)), tin, A.clone().add(B).multiplyScalar(0.5).toArray(), [0, 0, 0], to);
      m.quaternion.setFromUnitVectors(V(0, 1, 0), B.sub(A).normalize());
    };
  const claw = (to, p, r) => {
    const c = new THREE.Group();
    c.position.set(...p);
    c.rotation.set(...r);
    to.add(c);
    put(cyl(0.027, 0.023, 0.03), red, [0, 0, 0], [0, 0, 0], c);
    for (const s of [1, -1])
      put(new THREE.TorusGeometry(0.032, 0.0085, 8, 20, 2.3), cr, [s * 0.01, 0.04, 0], [0, 0, s > 0 ? -0.95 : 1.8], c);
  };
  joint(g, [-0.02, 0.1, -0.195]);
  arm(g, [-0.02, 0.1, -0.2], [0.1, -0.04, -0.235]);
  joint(g, [0.1, -0.04, -0.235]);
  arm(g, [0.1, -0.04, -0.235], [0.24, 0.02, -0.2]);
  claw(g, [0.25, 0.025, -0.2], [0, 0, -1.3]);
  const wave = new THREE.Group();
  wave.position.set(-0.02, 0.11, 0.195);
  g.add(wave);
  joint(wave, [0, 0, 0]);
  arm(wave, [0, 0, 0], [0.03, 0.1, 0.14]);
  joint(wave, [0.03, 0.1, 0.14]);
  const fore = new THREE.Group();
  fore.position.set(0.03, 0.1, 0.14);
  wave.add(fore);
  arm(fore, [0, 0, 0], [0.01, 0.2, 0.05]);
  claw(fore, [0.012, 0.215, 0.053], [0.2, 0, 0]);
  return { group: g, head, fore, eye, bulb, ball };
}
