// The Googie sign: sheet-metal cans with weathered enamel, real glass tubing, a chasing-bulb arrow, a neon atom and a starburst.
import * as THREE from 'three/webgpu';
import {
  attribute,
  uniform,
  texture,
  uv,
  vec2,
  vec3,
  float,
  mix,
  step,
  abs,
  fract,
  floor,
  mod,
  pow,
  saturate,
  normalView,
  positionViewDirection,
  positionLocal,
  mx_noise_float,
  instanceIndex,
  select,
} from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
// ramps may run either way here; the built-in is undefined when its edges are reversed
const smoothstep = (a, b, x) => {
  a = float(a);
  b = float(b);
  const t = float(x).sub(a).div(b.sub(a)).clamp(0, 1);
  return t.mul(t).mul(float(3).sub(t.mul(2)));
};

const V = (x, y, z) => new THREE.Vector3(x, y, z);
export function buildSign(data, tex, uTime, uNight) {
  const g = new THREE.Group(),
    [X0, X1, Y0, Y1] = data.box,
    COL = {};
  for (const k in data.colors) COL[k] = new THREE.Color(data.colors[k]);
  const u = { gain: uniform(3), glow: uniform(1), flickCan: uniform(-1), flick: uniform(1), words: [uniform(1), uniform(0), uniform(0)] };
  const Std = o => new THREE.MeshStandardNodeMaterial(o),
    Phy = o => new THREE.MeshPhysicalNodeMaterial(o),
    D = THREE.DoubleSide;
  const steel = Std({ color: '#c9ccce', metalness: 1, roughness: 0.28 }),
    put = (geo, mat, p = [0, 0, 0], r = [0, 0, 0], to = g) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(...p);
      m.rotation.set(...r);
      m.castShadow = m.receiveShadow = true;
      to.add(m);
      return m;
    };
  const canFlick = id => mix(float(1), u.flick, step(abs(float(id).sub(u.flickCan)), 0.5));
  const hot = pow(saturate(normalView.dot(positionViewDirection)), 2.2); // a lit tube is whitest where you look straight into it

  // cans
  const wb = data.wordBox;
  data.cans.forEach((c, i) => {
    const id = i + 1,
      s = new THREE.Shape(c.p.map(p => new THREE.Vector2(...p))),
      geo = new THREE.ExtrudeGeometry(s, { depth: c.d, bevelEnabled: false, curveSegments: 1 });
    const face = Phy({ roughness: 0.42, clearcoat: 0.55, clearcoatRoughness: 0.28 }),
      fuv = vec2(positionLocal.x.sub(X0).div(X1 - X0), positionLocal.y.sub(Y0).div(Y1 - Y0));
    const alb = texture(tex.face, fuv).rgb;
    face.colorNode = alb.mul(mix(1, 0.3, uNight));
    let e = texture(tex.glow, fuv).rgb.mul(canFlick(id));
    if (c.n === 'open') {
      const w = texture(
          tex.words,
          vec2(positionLocal.x.sub(wb[0]).div(wb[1] - wb[0]), positionLocal.y.sub(wb[2]).div(wb[3] - wb[2])),
        ).rgb.mul(step(wb[0], positionLocal.x).mul(step(positionLocal.x, wb[1]))),
        q = w.mul(w),
        v = k => vec3(COL[k].r, COL[k].g, COL[k].b);
      e = e.add(
        q.x
          .mul(u.words[0])
          .mul(v('red'))
          .add(q.y.mul(u.words[1]).mul(v('gold')))
          .add(q.z.mul(u.words[2]).mul(v('pink')))
          .mul(0.55),
      );
    }
    face.emissiveNode = e.mul(alb.add(0.012)).mul(u.glow);
    const side = Std({ color: new THREE.Color(c.c).multiplyScalar(0.75), roughness: 0.5, metalness: 0.25 }),
      m = new THREE.Mesh(geo, [face, side]);
    m.position.z = c.z;
    m.castShadow = m.receiveShadow = true;
    g.add(m);
    const ring = new THREE.TubeGeometry(
      new THREE.CatmullRomCurve3(
        c.p.map(p => V(p[0], p[1], 0)),
        true,
        'catmullrom',
        0.2,
      ),
      c.p.length * 2,
      0.02,
      6,
      true,
    );
    put(ring, steel, [0, 0, c.z + c.d]);
  });
  const faceZ = n => {
    const c = data.cans[n - 1];
    return c.z + c.d + 0.072;
  };

  // glass tubing, one mesh for the steady circuits and one for each alternating word
  const T = {};
  for (const t of data.tubes) {
    const z = faceZ(t.n) + t.z,
      p = t.p.map(q => V(q[0], q[1], z)),
      cl = p.length > 3 && p[0].distanceTo(p[p.length - 1]) < 1e-6;
    if (cl) p.pop();
    if (p.length < 2) continue;
    const geo = new THREE.TubeGeometry(
        new THREE.CatmullRomCurve3(p, cl, 'centripetal'),
        Math.max(6, Math.round(p.length * 1.9)),
        t.n === 6 && !cl ? 0.0225 : 0.0195,
        7,
        cl,
      ),
      n = geo.attributes.position.count,
      c = COL[t.c],
      a = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b, t.n], i * 4);
    geo.setAttribute('neon', new THREE.BufferAttribute(a, 4));
    (T[t.k] ||= []).push(geo);
    if (!cl)
      for (const e of [p[0], p[p.length - 1]])
        (T.boots ||= []).push(new THREE.CylinderGeometry(0.021, 0.024, 0.075, 8).rotateX(Math.PI / 2).translate(e.x, e.y, e.z - 0.034));
  }
  const n4 = attribute('neon', 'vec4');
  const neon = lit => {
    const m = Phy({ roughness: 0.06, clearcoat: 1, metalness: 0 });
    m.colorNode = mix(vec3(0.8, 0.8, 0.77), n4.xyz, 0.3).mul(mix(1, 0.25, uNight));
    const c = pow(n4.xyz, vec3(1.25)),
      L = lit.mul(u.gain);
    m.emissiveNode = mix(c, mix(c, vec3(1), 0.3), hot)
      .mul(L)
      .mul(mix(0.75, 1.25, hot));
    return m;
  };
  const steady = neon(mix(float(1), u.flick, step(abs(n4.w.sub(u.flickCan)), 0.5))),
    add = (geo, m) => {
      const o = new THREE.Mesh(geo, m);
      o.castShadow = false;
      g.add(o);
      return o;
    };
  add(mergeGeometries(T[0]), steady);
  const words = [1, 2, 3].map(k => add(mergeGeometries(T[k]), neon(u.words[k - 1])));
  add(mergeGeometries(T.boots), Std({ color: '#141516', roughness: 0.6 }));

  // chasing lamps along the arrow
  const nB = data.bulbs.length,
    arrowZ = data.cans[0].z + data.cans[0].d,
    lamp = Phy({ color: '#fff3d6', roughness: 0.08, clearcoat: 1 }),
    ph = fract(float(instanceIndex).sub(uTime.mul(7)).div(4)),
    on = pow(float(1).sub(ph), 2.6);
  lamp.emissiveNode = mix(vec3(1, 0.46, 0.12), vec3(1, 0.8, 0.48), hot)
    .mul(on.mul(0.94).add(0.05))
    .mul(u.gain.mul(1.5));
  const B = new THREE.InstancedMesh(new THREE.SphereGeometry(0.052, 14, 10).scale(1, 1, 1.25), lamp, nB),
    m4 = new THREE.Matrix4();
  data.bulbs.forEach((b, i) => B.setMatrixAt(i, m4.makeTranslation(b[0], b[1], arrowZ + 0.065)));
  g.add(B);

  // structure: a tapered blade punched with holes, a steel pipe, braces, and a concrete footing
  const cherry = Phy({ roughness: 0.4, metalness: 0.1, clearcoat: 0.5 }),
    nz = mx_noise_float(positionLocal.mul(vec3(3.2, 0.8, 3.2)))
      .mul(0.5)
      .add(0.5),
    worn = c => mix(vec3(...c), vec3(0.16, 0.075, 0.035), smoothstep(0.7, 0.86, nz.add(smoothstep(1.2, 0, positionLocal.y).mul(0.22))));
  cherry.colorNode = worn(new THREE.Color('#b5122f').toArray());
  const teal = Phy({ roughness: 0.4, metalness: 0.1, clearcoat: 0.5 });
  teal.colorNode = worn(new THREE.Color('#e9dfc8').toArray());
  const bl = new THREE.Shape(
    [
      [-0.36, 0],
      [0.36, 0],
      [0.19, 11.0],
      [-0.1, 11.0],
    ].map(p => new THREE.Vector2(...p)),
  );
  for (let y = 1.0; y < 10.6; y += 0.78) {
    const r = 0.155 - y * 0.0065,
      h = new THREE.Path();
    h.absarc(y * 0.0045, y, r, 0, Math.PI * 2, true);
    bl.holes.push(h);
  }
  put(
    new THREE.ExtrudeGeometry(bl, {
      depth: 0.2,
      bevelEnabled: true,
      bevelSize: 0.018,
      bevelThickness: 0.018,
      bevelSegments: 2,
      curveSegments: 20,
    }),
    cherry,
    [-1.86, 0, -0.42],
  );
  put(new THREE.CylinderGeometry(0.1, 0.135, 11.2, 24), teal, [1.72, 5.6, -0.34]);
  for (const y of [4.28, 6.1, 7.9, 9.6]) put(new THREE.BoxGeometry(y > 9 ? 3.8 : 5.6, 0.09, 0.07), steel, [0, y, -0.24]);
  const conc = Std({ color: '#a8a197', roughness: 0.95 });
  put(new THREE.BoxGeometry(1.15, 0.34, 0.95), conc, [-1.86, 0.1, -0.32]);
  put(new THREE.BoxGeometry(0.72, 0.3, 0.72), conc, [1.72, 0.08, -0.34]);
  put(new THREE.BoxGeometry(0.34, 0.52, 0.2), Std({ color: '#7d8587', roughness: 0.55, metalness: 0.6 }), [1.72, 1.45, -0.14]);
  put(new THREE.CylinderGeometry(0.018, 0.018, 2.6, 8), steel, [1.72, 2.95, -0.16]);

  // neon atom on the blade
  const atom = new THREE.Group();
  atom.position.set(-1.8, 11.52, -0.3);
  g.add(atom);
  const el = [],
    tubeMat = (c, k = 1) => {
      const m = Phy({ color: new THREE.Color('#d6d6d0').lerp(new THREE.Color(c), 0.3), roughness: 0.06, clearcoat: 1 }),
        q = new THREE.Color(c);
      m.emissiveNode = mix(vec3(q.r, q.g, q.b), vec3(1), hot.mul(0.3))
        .mul(u.gain)
        .mul(k);
      return m;
    };
  ['#ff2f1a', '#1fe5dc', '#ffae1f'].forEach((c, i) => {
    const o = new THREE.Group();
    o.rotation.set(0, 0, (i * Math.PI) / 3 + 0.26);
    atom.add(o);
    const pts = [];
    for (let k = 0; k < 64; k++) {
      const a = (k / 64) * Math.PI * 2;
      pts.push(V(Math.cos(a) * 0.98, Math.sin(a) * 0.34, Math.sin(a) * 0.16));
    }
    o.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), 110, 0.021, 7, true), tubeMat(c)));
    const e = new THREE.Mesh(new THREE.SphereGeometry(0.068, 16, 12), tubeMat(c, 1.25));
    o.add(e);
    el.push(e);
  });
  put(
    new THREE.SphereGeometry(0.165, 28, 20),
    (() => {
      const m = Phy({ color: '#fbf4e6', roughness: 0.12, clearcoat: 1 });
      m.emissiveNode = vec3(1, 0.86, 0.62)
        .mul(u.gain.mul(0.72))
        .mul(mix(0.55, 1, hot));
      return m;
    })(),
    [0, 0, 0],
    [0, 0, 0],
    atom,
  );
  put(new THREE.CylinderGeometry(0.03, 0.05, 0.62, 12), steel, [0, -0.34, -0.04], [0, 0, 0], atom);
  // starburst on the pipe
  const star = new THREE.Group();
  star.position.set(1.72, 11.42, -0.3);
  g.add(star);
  put(new THREE.SphereGeometry(0.13, 24, 16), steel, [0, 0, 0], [0, 0, 0], star);
  const sc = ['#ff3f92', '#ffae1f', '#1fe5dc'];
  const rayM = sc.map(c => tubeMat(c, 0.95));
  for (let i = 0; i < 30; i++) {
    const y = 1 - (i + 0.5) / 15,
      r = Math.sqrt(1 - y * y),
      a = i * 2.39996,
      d = V(Math.cos(a) * r, y, Math.sin(a) * r),
      L = 0.42 + (0.3 * ((i * 7) % 3)) / 2;
    const ray = new THREE.Mesh(new THREE.CylinderGeometry(0.0115, 0.0115, L, 6), rayM[i % 3]);
    ray.position.copy(d).multiplyScalar(0.12 + L / 2);
    ray.quaternion.setFromUnitVectors(V(0, 1, 0), d);
    star.add(ray);
    const b = new THREE.Mesh(new THREE.SphereGeometry(0.036, 12, 8), rayM[(i + 1) % 3]);
    b.position.copy(d).multiplyScalar(0.14 + L);
    star.add(b);
  }

  return {
    group: g,
    u,
    update(t) {
      atom.rotation.y = Math.sin(t * 0.35) * 0.55;
      el.forEach((e, i) => {
        const a = t * (1.5 + i * 0.3) + i * 2.1;
        e.position.set(Math.cos(a) * 0.98, Math.sin(a) * 0.34, Math.sin(a) * 0.16);
      });
      star.rotation.y = t * 0.22;
      const w = Math.floor(t / 3) % 3;
      u.words.forEach((x, i) => {
        const f = t % 3;
        x.value = i === w ? (f < 0.1 ? 0.5 : f < 0.16 ? 0.1 : 1) : 0;
        words[i].visible = i === w;
      });
      const f = t % 11;
      u.flickCan.value = 3;
      u.flick.value = f > 6.1 && f < 6.9 && Math.sin(f * 61) > -0.1 ? 0.22 : 1; // the gold A has a tired transformer
    },
  };
}
