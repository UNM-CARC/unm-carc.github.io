// Roadside plants: pre-rendered cards facing the road, each with its own silhouette laid on the ground as a shadow.
import * as THREE from 'three/webgpu';
import { attribute, uniform, texture, vec2, vec3, float, mix, positionLocal, sin } from 'three/tsl';
// ramps may run either way here; the built-in is undefined when its edges are reversed
const smoothstep = (a, b, x) => {
  a = float(a);
  b = float(b);
  const t = float(x).sub(a).div(b.sub(a)).clamp(0, 1);
  return t.mul(t).mul(float(3).sub(t.mul(2)));
};

// atlas cells: 0 grama, 1 grama, 2 bluestem, 3 saltbush, 4 sage, 5 chamisa in bloom, 6 chamisa, 7 globemallow, 8-9 juniper, 10-11 cholla, 12 yucca, 13 sunflower, 14 tumbleweed, 15 green grama
export const SIZE = [0.82, 0.74, 1.25, 1.85, 1.55, 2.05, 2.05, 0.8, 3.75, 3.55, 1.75, 1.5, 1.25, 1.45, 0.85, 1.2];
const pick = (r, a) => a[Math.floor(r * a.length)];
// which cell each kind of plant shows in winter, spring, summer, fall (-1 = not up yet)
const KIND = {
  grass: r => {
    const d = r < 0.45 ? 0 : r < 0.82 ? 1 : 2;
    return [d, r < 0.3 ? 15 : d, r < 0.72 ? 15 : d, d];
  },
  brush: r => {
    const c = r < 0.55 ? 3 : 4;
    return [c, c, c, c];
  },
  chamisa: () => [6, 6, 6, 5],
  juniper: r => {
    const c = r < 0.55 ? 8 : 9;
    return [c, c, c, c];
  },
  cholla: r => {
    const c = r < 0.5 ? 10 : 11;
    return [c, c, c, c];
  },
  yucca: () => [12, 12, 12, 12],
  tumble: () => [14, 14, 14, 14],
  mallow: () => [-1, 7, -1, -1],
  sunflower: () => [-1, -1, 13, -1],
};
export function buildPlants(atlas, height, roadX, keep, U, uTime) {
  let s = 20591;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647,
    list = [];
  const sow = (kind, n, near, far, k0, k1, pow = 1.7, gap = 4.7) => {
    let c = 0,
      t = 0;
    while (c < n && t++ < n * 30) {
      const r = near + (far - near) * Math.pow(rnd(), pow),
        a = (rnd() * 2 - 1) * 0.98,
        x = Math.sin(a) * r,
        z = -Math.cos(a) * r;
      if (Math.abs(x - roadX(-z)) < gap + rnd() * 0.5 || keep(x, z, kind)) continue;
      list.push({ x, z, r, k: k0 + (k1 - k0) * rnd(), f: rnd() < 0.5, c: KIND[kind](rnd()), ph: rnd() * 6 });
      c++;
    }
  };
  sow('grass', 3000, 3.2, 92, 0.5, 1.05, 1.25, 4.15);
  sow('brush', 330, 7, 96, 0.55, 1.15, 1.1);
  sow('chamisa', 120, 8, 92, 0.6, 1.1, 1.1, 4.9);
  sow('juniper', 34, 30, 94, 0.7, 1.2, 0.8, 8);
  sow('cholla', 46, 9, 80, 0.7, 1.2, 1.1, 5.4);
  sow('yucca', 44, 7, 70, 0.7, 1.1, 1.1, 5);
  sow('tumble', 9, 9, 60, 0.7, 1, 1, 4.6);
  sow('mallow', 330, 4, 60, 0.7, 1.15, 1.2, 4.2);
  sow('sunflower', 190, 6, 66, 0.65, 1.1, 1.2, 4.3);
  list.sort((a, b) => b.r - a.r);
  const N = list.length,
    mk = shadow => {
      const base = new Float32Array(N * 12),
        q = new Float32Array(N * 16),
        idx = [];
      list.forEach((p, i) => {
        const y = height(p.x, p.z),
          rx = -p.z / p.r,
          rz = p.x / p.r;
        for (let c = 0; c < 4; c++) {
          const cx = c % 2 ? 0.5 : -0.5,
            cy = c > 1 ? 1 : 0,
            o = i * 4 + c;
          base.set(shadow ? [p.x, y + 0.012, p.z] : [p.x, y - 0.012, p.z], o * 3);
          q.set([cx, cy, p.k, p.ph], o * 4);
        }
        const o = i * 4;
        idx.push(o, o + 1, o + 2, o + 1, o + 3, o + 2);
      });
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(base, 3));
      g.setAttribute('q', new THREE.BufferAttribute(q, 4));
      g.setAttribute('cell', new THREE.BufferAttribute(new Float32Array(N * 16), 4));
      g.setIndex(idx);
      g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, -40), 200);
      return g;
    };
  const card = mk(false),
    shade = mk(true);
  const setSeason = se => {
    for (const g of [card, shade]) {
      const a = g.attributes.cell.array;
      list.forEach((p, i) => {
        const c = p.c[se],
          sz = c < 0 ? 0 : SIZE[c],
          u0 = (c & 3) / 4,
          v0 = 1 - ((c >> 2) + 1) / 4,
          e = 0.0008;
        for (let k = 0; k < 4; k++) {
          const cx = (k % 2) ^ p.f,
            cy = k > 1;
          a.set([c < 0 ? 0 : u0 + (cx ? 0.25 - e : e), c < 0 ? 0 : v0 + (cy ? 0.25 - e : e), sz, 0], (i * 4 + k) * 4);
        }
      });
      g.attributes.cell.needsUpdate = true;
    }
  };
  const q = attribute('q', 'vec4'),
    cell = attribute('cell', 'vec4'),
    tn = texture(atlas.dry, cell.xy),
    ts = texture(atlas.snow, cell.xy),
    T = mix(tn, ts, U.snow);
  const dir = positionLocal.xz.normalize(),
    W = q.z.mul(cell.z);
  const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, alphaTest: 0.42 });
  m.alphaToCoverage = true;
  const sway = sin(uTime.mul(1.7).add(q.w).add(positionLocal.x.mul(0.35)))
    .mul(0.018)
    .add(sin(uTime.mul(3.9).add(q.w.mul(3))).mul(0.006))
    .mul(q.y.mul(q.y))
    .mul(W)
    .mul(U.wind);
  m.positionNode = vec3(
    positionLocal.x.add(dir.y.negate().mul(q.x.mul(W).add(sway))),
    positionLocal.y.add(q.y.mul(1.02).sub(0.055).mul(W)),
    positionLocal.z.add(dir.x.mul(q.x.mul(W).add(sway))),
  );
  const toSign = positionLocal.xz.sub(vec2(U.sign.x, U.sign.z)).length();
  m.colorNode = T.rgb.mul(U.tint.add(U.neon.mul(float(30).div(toSign.mul(toSign).add(26)))));
  m.opacityNode = T.a;
  const M = new THREE.Mesh(card, m);
  M.frustumCulled = false;
  const sm = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  sm.positionNode = vec3(
    positionLocal.x.add(dir.y.negate().mul(q.x.mul(W)).mul(0.92)).add(U.shDir.x.mul(q.y).mul(W)),
    positionLocal.y,
    positionLocal.z.add(dir.x.mul(q.x.mul(W)).mul(0.92)).add(U.shDir.y.mul(q.y).mul(W)),
  );
  sm.colorNode = vec3(0.02, 0.022, 0.03);
  sm.opacityNode = texture(atlas.dry, cell.xy)
    .a.mul(U.shAmt)
    .mul(float(1).sub(q.y.mul(0.45)));
  const S = new THREE.Mesh(shade, sm);
  S.frustumCulled = false;
  S.renderOrder = 1;
  return {
    group: new THREE.Group().add(S, M),
    setSeason,
    setSnow(v) {
      ts.value = v;
    },
  };
}
