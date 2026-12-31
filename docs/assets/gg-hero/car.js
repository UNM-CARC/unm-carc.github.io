// 1959 Eldorado Biarritz convertible, modelled in metres from the published dimensions:
// 225.0 in long, 80.2 in wide, 130 in wheelbase, 61 in track. x is forward, y is up, +z is the passenger side.
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const XF = 1.86,
  XR = -1.442,
  TIRE = 0.362,
  TRACK = 0.775;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x)),
  mixf = (a, b, t) => a + (b - a) * t;
const sstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

// smooth curve through [x, value] pairs (monotone cubic, so panels never ripple)
function curve(pts) {
  pts = pts.slice().sort((a, b) => a[0] - b[0]);
  const n = pts.length,
    d = [],
    m = [];
  for (let i = 0; i < n - 1; i++) d.push((pts[i + 1][1] - pts[i][1]) / (pts[i + 1][0] - pts[i][0]));
  for (let i = 0; i < n; i++)
    m.push(i === 0 ? d[0] : i === n - 1 ? d[n - 2] : d[i - 1] * d[i] <= 0 ? 0 : (2 * d[i - 1] * d[i]) / (d[i - 1] + d[i]));
  return x => {
    if (x <= pts[0][0]) return pts[0][1];
    if (x >= pts[n - 1][0]) return pts[n - 1][1];
    let i = 0;
    while (x > pts[i + 1][0]) i++;
    const h = pts[i + 1][0] - pts[i][0],
      t = (x - pts[i][0]) / h,
      t2 = t * t,
      t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * pts[i][1] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * pts[i + 1][1] + (t3 - t2) * h * m[i + 1];
  };
}
const ySh = curve([
  [-2.8, 0.735],
  [-2.3, 0.8],
  [-1.6, 0.868],
  [-0.9, 0.908],
  [0, 0.918],
  [1, 0.912],
  [1.9, 0.872],
  [2.45, 0.835],
  [2.68, 0.8],
]);
const zSh = curve([
  [-2.8, 0.895],
  [-2.5, 0.935],
  [-2, 0.962],
  [-1, 0.97],
  [0, 0.967],
  [0.6, 0.97],
  [1.5, 0.976],
  [2.2, 0.955],
  [2.5, 0.925],
  [2.68, 0.885],
]);
const yF = curve([
  [-2.8, 1.082],
  [-2.5, 1.062],
  [-2, 1.02],
  [-1.5, 0.975],
  [-1.1, 0.95],
  [-0.7, 0.948],
  [0, 0.95],
  [1, 0.95],
  [1.6, 0.932],
  [2.2, 0.898],
  [2.5, 0.868],
  [2.68, 0.826],
]);
const zF = curve([
  [-2.8, 0.872],
  [-2, 0.862],
  [-1.4, 0.862],
  [-0.8, 0.868],
  [0, 0.862],
  [0.7, 0.842],
  [1.05, 0.815],
  [1.6, 0.772],
  [2.3, 0.725],
  [2.68, 0.7],
]);
const yI = curve([
  [-2.8, 0.815],
  [-2.4, 0.868],
  [-2, 0.9],
  [-1.5, 0.928],
  [-1, 0.938],
  [0, 0.94],
  [1, 0.94],
  [1.6, 0.926],
  [2.2, 0.894],
  [2.5, 0.862],
  [2.68, 0.818],
]);
const zI = curve([
  [-2.8, 0.7],
  [-2, 0.705],
  [-1.5, 0.72],
  [-1.1, 0.752],
  [0, 0.762],
  [0.8, 0.748],
  [1.05, 0.715],
  [1.6, 0.665],
  [2.3, 0.612],
  [2.68, 0.585],
]);
const yC = curve([
  [-2.8, 0.795],
  [-2.55, 0.868],
  [-2.2, 0.918],
  [-1.72, 0.948],
  [-1, 0.95],
  [1, 0.972],
  [1.6, 0.957],
  [2.2, 0.917],
  [2.5, 0.875],
  [2.68, 0.818],
]);
const yBase = curve([
  [-2.8, 0.455],
  [-2.3, 0.372],
  [-1.9, 0.285],
  [-1.86, 0.27],
  [-1, 0.215],
  [1.36, 0.215],
  [1.4, 0.215],
  [2.24, 0.43],
  [2.3, 0.47],
  [2.68, 0.47],
]);
const arch = (x, xc, hf, hb, top, p, q) => {
  const u = Math.abs(x - xc) / (x > xc ? hf : hb);
  return u >= 1 ? 0 : 0.2 + (top - 0.2) * Math.pow(1 - Math.pow(u, p), 1 / q);
};
const yLow = x => Math.max(yBase(x), arch(x, XF, 0.43, 0.53, 0.752, 2.5, 2.1), arch(x, XR, 0.47, 0.45, 0.515, 3.6, 2.6));
const sideZ = (x, y) => {
  const s = clamp((y - 0.215) / (ySh(x) - 0.215), 0, 1);
  return (
    zSh(x) + 0.052 * Math.pow(Math.sin(Math.PI * Math.pow(s, 0.86)), 0.9) * (1 - 0.35 * sstep(-2.2, -2.8, x)) - 0.085 * Math.pow(1 - s, 3.2)
  );
};
// the fins lean back past the bumper pods at the tip and tuck forward above the tail lamps
const xEnd = curve([
  [0.5, 2.8],
  [0.74, 2.8],
  [0.86, 2.775],
  [0.95, 2.735],
  [1.0, 2.79],
  [1.09, 2.905],
]);
const nose = z => 2.7 - 0.13 * Math.pow(Math.abs(z) / 0.93, 2.2);
const lean = (x, y, z = 0) =>
  x > 2.3 ? 2.3 + ((x - 2.3) * (nose(z) + 0.022 - 2.3)) / 0.38 : x > -2.2 ? x : -2.2 + ((x + 2.2) * (xEnd(y) - 2.2)) / 0.6; // the nose curves back in plan

const stations = (a, b, step = 0.035) => {
  const s = new Set([a, b]);
  for (let x = a; x < b; x += step) s.add(+x.toFixed(4));
  for (const [xc, hf, hb] of [
    [XF, 0.43, 0.53],
    [XR, 0.47, 0.45],
  ])
    for (let k = 0; k <= 18; k++) {
      const e = 1 - Math.pow(k / 18, 2.4);
      s.add(+(xc + hf * e).toFixed(4));
      s.add(+(xc - hb * e).toFixed(4));
    }
  return [...s].filter(x => x >= a && x <= b).sort((p, q) => p - q);
};
function grid(us, vs, f, flip) {
  const pos = [],
    uv = [],
    idx = [],
    n = vs.length;
  us.forEach((u, i) =>
    vs.forEach((v, j) => {
      const p = f(u, v);
      pos.push(p[0], p[1], p[2]);
      uv.push(u, v);
      if (i && j) {
        const a = (i - 1) * n + j - 1,
          b = a + 1,
          c = i * n + j - 1,
          d = c + 1;
        flip ? idx.push(a, b, c, b, d, c) : idx.push(a, c, b, b, c, d);
      }
    }),
  );
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
const mirror = g => {
  const m = g.clone(),
    p = m.attributes.position,
    n = m.attributes.normal;
  for (let i = 0; i < p.count; i++) {
    p.setZ(i, -p.getZ(i));
    n.setZ(i, -n.getZ(i));
  }
  if (m.index) {
    const a = m.index.array;
    for (let i = 0; i < a.length; i += 3) {
      const t = a[i];
      a[i] = a[i + 1];
      a[i + 1] = t;
    }
  } else
    for (const k in m.attributes) {
      const at = m.attributes[k],
        a = at.array,
        w = at.itemSize;
      for (let i = 0; i < at.count; i += 3)
        for (let c = 0; c < w; c++) {
          const t = a[i * w + c];
          a[i * w + c] = a[(i + 1) * w + c];
          a[(i + 1) * w + c] = t;
        }
    }
  return m;
};
const lin = n => Array.from({ length: n + 1 }, (_, i) => i / n);
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const M4 = (p, r = [0, 0, 0], s = [1, 1, 1]) =>
  new THREE.Matrix4().compose(V(...p), new THREE.Quaternion().setFromEuler(new THREE.Euler(...r)), V(...s));
// a bar with a rounded section swept along a path in plan; h is height, d is depth
function bar(path, h, d, seg = 40, round = 0.5) {
  const c = new THREE.CatmullRomCurve3(
      path.map(p => V(...p)),
      false,
      'centripetal',
    ),
    pts = c.getSpacedPoints(seg),
    tan = pts.map((_, i) => c.getTangentAt(i / seg));
  return grid(
    lin(seg).map((_, i) => i),
    lin(18),
    (i, v) => {
      const a = v * Math.PI * 2,
        t = tan[i],
        n = V(t.z, 0, -t.x).normalize(),
        e = 2 * round,
        cx = Math.sign(Math.cos(a)) * Math.pow(Math.abs(Math.cos(a)), e),
        cy = Math.sign(Math.sin(a)) * Math.pow(Math.abs(Math.sin(a)), e),
        p = pts[i];
      return [p.x + (n.x * cx * d) / 2, p.y + (cy * h) / 2, p.z + (n.z * cx * d) / 2];
    },
    true,
  );
}
const tube = (pts, r, seg = 60, rs = 6) =>
  new THREE.TubeGeometry(
    new THREE.CatmullRomCurve3(
      pts.map(p => V(...p)),
      false,
      'centripetal',
    ),
    seg,
    r,
    rs,
  );
const lathe = (pr, seg = 40, a0 = 0, al = Math.PI * 2) =>
  new THREE.LatheGeometry(
    pr.map(p => new THREE.Vector2(p[0], p[1])),
    seg,
    a0,
    al,
  ); // spins about y
const alongX = (g, x, y, z, back = false) => g.applyMatrix4(M4([x, y, z], [0, 0, back ? Math.PI / 2 : -Math.PI / 2]));

export function buildCar(plateTex) {
  const parts = {},
    add = (k, g, both = false) => {
      g = g.index ? g.toNonIndexed() : g;
      for (const n of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(n)) g.deleteAttribute(n);
      (parts[k] ||= []).push(g);
      if (both) parts[k].push(mirror(g));
    };
  const box = (k, w, h, d, p, r, both) => add(k, new THREE.BoxGeometry(w, h, d).applyMatrix4(M4(p, r)), both);

  // body sides: painted above the full-length sill moulding, stainless below it
  const S = stations(-2.8, 2.68),
    trimY = x => (x > 1.36 || x < -2.78 ? 0 : x > XR ? 0.335 : yBase(x) + mixf(0.062, 0.11, sstep(-2.6, -1.9, x)));
  const yT = x => {
    const l = yLow(x);
    return x > 1.36 ? l : Math.max(l, trimY(x));
  };
  add(
    'paint',
    grid(
      S,
      lin(18),
      (x, v) => {
        const y = mixf(yT(x), ySh(x), v),
          z = sideZ(x, y);
        return [x > 2.3 ? lean(x, y, z) : x, y, z];
      },
      true,
    ),
    true,
  );
  add(
    'paint',
    grid(lin(10), lin(5), (u, v) => {
      const y = mixf(0.47, 0.8, u),
        z0 = sideZ(2.68, y),
        a = (v * Math.PI) / 2;
      return [lean(2.68, y, z0) - 0.05 * (1 - Math.cos(a)) + 0.012 * Math.sin(a * 2), y, z0 - 0.042 * Math.sin(a)];
    }),
    true,
  );
  add(
    'steel',
    grid(
      S.filter(x => x <= 1.36),
      lin(3),
      (x, v) => {
        const l = yLow(x),
          y = mixf(l, Math.max(l, trimY(x)), v);
        return [x, y, sideZ(x, y) + 0.006 * Math.sin(Math.PI * clamp(v, 0, 1))];
      },
      true,
    ),
    true,
  );
  // wheel-arch returns
  for (const [a, b] of [
    [XF - 0.53, XF + 0.43],
    [XR - 0.45, XR + 0.47],
  ])
    add(
      'dark',
      grid(
        S.filter(x => x >= a && x <= b),
        [0, 1],
        (x, v) => {
          const y = yLow(x);
          return [x, y - 0.002, sideZ(x, y) - v * 0.16];
        },
      ),
      true,
    );
  // shoulder up to the crest of the front fender, the door top and the fin
  const B = (x, v) => {
    const y0 = ySh(x),
      z0 = sideZ(x, y0),
      y2 = yF(x),
      z2 = zF(x) + 0.005,
      k = sstep(-0.9, -1.7, x);
    const y1 = mixf(y0 + (y2 - y0) * 0.74, y0 + 0.036, k),
      z1 = mixf(z0 - (z0 - z2) * 0.3, z0 - 0.066, k),
      a = (1 - v) * (1 - v),
      b = 2 * v * (1 - v),
      c = v * v;
    const Y1 = mixf(y1 + 0.01, y1 + (y1 - (y0 + y2) / 2) * 0.9, k),
      Z1 = mixf(z1 + 0.02, z1 + (z1 - (z0 + z2) / 2) * 0.9, k),
      y = a * y0 + b * Y1 + c * y2,
      z = a * z0 + b * Z1 + c * z2;
    return [lean(x, y, z), y, z];
  };
  add('paint', grid(S, lin(12), B, true), true);
  add(
    'paint',
    grid(
      S,
      lin(1),
      (x, v) => {
        const y = yF(x);
        return [lean(x, y, zF(x)), y, zF(x) + mixf(0.005, -0.006, v)];
      },
      true,
    ),
    true,
  );
  // inner face of the fin, falling to the deck; on the front fender it is the shallow valley beside the hood
  const Cc = (x, v) => {
    const y0 = yF(x),
      z0 = zF(x) - 0.006,
      y2 = yI(x),
      z2 = zI(x),
      k = sstep(-1, -1.9, x),
      Y1 = mixf((y0 + y2) / 2, y2 + (y0 - y2) * 0.1, k),
      Z1 = mixf((z0 + z2) / 2, z0 - 0.03, k),
      a = (1 - v) ** 2,
      b = 2 * v * (1 - v),
      c = v * v,
      y = a * y0 + b * Y1 + c * y2,
      z = a * z0 + b * Z1 + c * z2;
    return [lean(x, y, z), y, z];
  };
  add('paint', grid(S, lin(9), Cc, true), true);
  // hood with its raised centre, and the long flat deck
  const top = (x, v) => {
    const z = zI(x) * (1 - v),
      k = 1 - v,
      front = x > 0,
      rise = front ? 0.012 * (1 - sstep(0.0, 0.3, z)) * sstep(2.68, 2.3, x) : 0;
    return [front ? lean(x, 0, z) : x, yI(x) + (yC(x) - yI(x)) * (1 - k * k) + rise, z];
  };
  add(
    'paint',
    grid(
      S.filter(x => x >= 1.0),
      lin(16),
      top,
      true,
    ),
    true,
  );
  add(
    'paint',
    grid(
      S.filter(x => x <= -1.7),
      lin(16),
      top,
      true,
    ),
    true,
  );
  // cowl under the windshield and the inner nose lip
  add(
    'paint',
    grid(
      lin(6),
      lin(12),
      (u, v) => {
        const x = mixf(0.7, 1.02, u),
          z = mixf(0.75, 0, v);
        return [x, mixf(0.935, yI(x) + (yC(x) - yI(x)) * (1 - (z / zI(x)) ** 2), 0.85) - 0.004, z];
      },
      true,
    ),
    true,
  );
  // shut lines
  const cut = (pts, w = 0.0045) => add('gap', tube(pts, w, 40, 4), true);
  const onSide = (x, y, o = 0.0) => [x, y, sideZ(x, y) + o];
  cut(lin(12).map(t => onSide(0.7 - 0.05 * t, mixf(0.9, 0.345, t))));
  cut(lin(12).map(t => onSide(-0.8 - 0.07 * t * t, mixf(0.9, 0.345, t))));
  cut(
    [
      ...lin(5).map(t => onSide(-1.93 + 0.02 * t, mixf(0.315, 0.425, t))),
      ...lin(8).map(t => onSide(mixf(-1.89, -1.0, t), 0.432)),
      ...lin(3).map(t => onSide(-0.985, mixf(0.42, 0.345, t))),
    ],
    0.003,
  );
  cut(S.filter(x => x >= 1.05 && x < 2.66).map(x => [lean(x, 0, zI(x)), yI(x) + 0.001, zI(x)]));
  cut(S.filter(x => x <= -1.76 && x > -2.78).map(x => [x, yI(x) + 0.001, zI(x) - 0.012]));
  cut([
    [-1.76, yI(-1.76), zI(-1.76)],
    [-1.755, yC(-1.755) - 0.002, 0.35],
    [-1.75, yC(-1.75), 0],
  ]);

  // bright mouldings: fender blades, belt line, and the band that sweeps back under the fin
  add(
    'chrome',
    bar(
      lin(20).map(t => {
        const x = mixf(2.665, 1.03, t);
        return [lean(x, 0, zF(x)), yF(x) + 0.004, zF(x)];
      }),
      0.016,
      0.02,
    ),
    true,
  );
  add(
    'chrome',
    tube(
      lin(24).map(t => {
        const x = mixf(0.98, -1.15, t);
        return [x, yF(x) + 0.004, zF(x) + 0.002];
      }),
      0.0085,
    ),
    true,
  );
  add(
    'steel',
    grid(
      S.filter(x => x <= -0.95 && x >= -2.78),
      lin(4),
      (x, v) => {
        const w = mixf(0.02, 0.44, sstep(-0.95, -2.5, x)),
          q = B(x, 0.02 + v * w);
        return [q[0], q[1] + 0.003, q[2] + 0.004];
      },
      true,
    ),
    true,
  );
  add(
    'chrome',
    tube(
      lin(20).map(t => {
        const x = mixf(-0.95, -2.77, t),
          y = ySh(x);
        return [x, y, sideZ(x, y) + 0.003];
      }),
      0.006,
    ),
    true,
  );
  add(
    'chrome',
    tube(
      lin(24).map(t => {
        const x = mixf(1.34, -2.76, t),
          y = Math.max(trimY(x), yLow(x));
        return [x, y, sideZ(x, y) + 0.005];
      }),
      0.0055,
      160,
    ),
    true,
  );
  for (const [a, b] of [
    [XF - 0.53, XF + 0.43],
    [XR - 0.45, XR + 0.47],
  ])
    add(
      'chrome',
      tube(
        S.filter(x => x >= a && x <= b).map(x => {
          const y = yLow(x);
          return [x, y, sideZ(x, y) + 0.002];
        }),
        0.0052,
        90,
        5,
      ),
      true,
    );
  box('chrome', 0.17, 0.018, 0.022, [-0.62, 0.848, sideZ(-0.62, 0.848) + 0.02], [0, 0, 0], true);
  add(
    'chrome',
    new THREE.CylinderGeometry(0.016, 0.016, 0.02, 14).applyMatrix4(M4([-0.73, 0.815, sideZ(-0.73, 0.815) + 0.008], [Math.PI / 2, 0, 0])),
    true,
  );

  // front end: quad lamps, two-tier grille, twin-pod bumper
  add(
    'dark',
    grid(lin(1), lin(24), (u, v) => {
      const z = mixf(-0.93, 0.93, v);
      return [nose(z) - 0.085, mixf(0.44, 0.815, u), z];
    }),
    false,
  );
  add(
    'paint',
    grid(
      lin(3),
      lin(8),
      (u, v) => {
        const z = mixf(0.475, 0.905, v);
        return [nose(z) - 0.035 - 0.02 * u, mixf(0.8, 0.625, u), z];
      },
      true,
    ),
    true,
  );
  const studG = new THREE.ConeGeometry(0.0115, 0.026, 6).applyMatrix4(M4([0, 0, 0], [0, 0, -Math.PI / 2])).toNonIndexed(),
    studs = [];
  const rows = (ys, z1, step, off, X) => {
    ys.forEach((y, r) => {
      for (let z = -z1; z <= z1 + 1e-6; z += step) studs.push([X(z) - off, y, z]);
    });
  };
  rows([0.65, 0.69, 0.73, 0.77], 0.455, 0.0435, 0.045, nose);
  rows([0.468, 0.507, 0.546, 0.585], 0.885, 0.0435, 0.045, nose);
  for (const y of [0.67, 0.71, 0.75])
    add(
      'chrome',
      bar(
        [
          [nose(0.47) - 0.055, y, -0.47],
          [nose(0) - 0.055, y, 0],
          [nose(0.47) - 0.055, y, 0.47],
        ],
        0.007,
        0.018,
        16,
      ),
      false,
    );
  for (const y of [0.487, 0.526, 0.565])
    add(
      'chrome',
      bar(
        [-0.9, -0.5, 0, 0.5, 0.9].map(z => [nose(z) - 0.055, y, z]),
        0.007,
        0.018,
        24,
      ),
      false,
    );
  for (let z = -0.88; z <= 0.881; z += 0.0435) {
    box('chrome', 0.014, 0.135, 0.0042, [nose(z) - 0.058, 0.527, z]);
    if (Math.abs(z) < 0.46) box('chrome', 0.014, 0.14, 0.0042, [nose(z) - 0.058, 0.71, z]);
  }
  add(
    'chrome',
    bar(
      [
        [2.3, 0.612, -1.0],
        [2.5, 0.612, -0.985],
        [2.645, 0.612, -0.88],
        [2.715, 0.612, -0.55],
        [2.735, 0.612, 0],
        [2.715, 0.612, 0.55],
        [2.645, 0.612, 0.88],
        [2.5, 0.612, 0.985],
        [2.3, 0.612, 1.0],
      ],
      0.034,
      0.056,
      70,
    ),
    false,
  );
  add(
    'chrome',
    bar(
      [
        [nose(0.47) - 0.01, 0.797, -0.47],
        [nose(0) - 0.005, 0.802, 0],
        [nose(0.47) - 0.01, 0.797, 0.47],
      ],
      0.022,
      0.036,
      24,
    ),
    false,
  );
  const lampAt = (y, z, r, x, lens) => {
    add(
      'chrome',
      alongX(
        lathe(
          [
            [r * 0.96, -0.06],
            [r * 1.24, -0.05],
            [r * 1.27, -0.012],
            [r * 1.16, 0.012],
            [r * 1.03, 0.01],
            [r * 0.99, -0.012],
          ],
          36,
        ),
        x,
        y,
        z,
      ),
      true,
    );
    add(
      lens,
      alongX(
        lathe(
          [
            [0.0005, 0.013],
            [r * 0.45, 0.01],
            [r * 0.8, 0.002],
            [r, -0.01],
          ],
          32,
        ),
        x,
        y,
        z,
      ),
      true,
    );
  };
  lampAt(0.712, 0.575, 0.072, nose(0.575) + 0.004, 'lens');
  lampAt(0.712, 0.775, 0.072, nose(0.775) + 0.004, 'lens');
  add(
    'chrome',
    bar(
      [
        [2.26, 0.35, -1.005],
        [2.46, 0.35, -1.0],
        [2.63, 0.35, -0.95],
        [2.755, 0.345, -0.78],
        [2.8, 0.342, -0.45],
        [2.81, 0.342, 0],
        [2.8, 0.342, 0.45],
        [2.755, 0.345, 0.78],
        [2.63, 0.35, 0.95],
        [2.46, 0.35, 1.0],
        [2.26, 0.35, 1.005],
      ],
      0.155,
      0.11,
      90,
      0.36,
    ),
    false,
  );
  for (const [z, r] of [
    [0.6, 0.08],
    [0.8, 0.086],
  ]) {
    const x = 2.8 - (z > 0.7 ? 0.045 : 0.01);
    add(
      'chrome',
      alongX(
        lathe(
          [
            [r * 1.5, -0.16],
            [r * 1.42, -0.05],
            [r * 1.24, 0.012],
            [r * 1.05, 0.02],
            [r * 0.98, 0.004],
          ],
          36,
        ),
        x,
        0.402,
        z,
      ),
      true,
    );
    add(
      'amber',
      alongX(
        lathe(
          [
            [0.0005, 0.016],
            [r * 0.6, 0.01],
            [r * 0.98, 0.0],
          ],
          28,
        ),
        x,
        0.402,
        z,
      ),
      true,
    );
  }
  add(
    'gold',
    bar(
      [
        [2.6, 0.868, -0.2],
        [2.655, 0.845, 0],
        [2.6, 0.868, 0.2],
      ].map(p => [p[0], p[1] + 0.012, p[2]]),
      0.012,
      0.012,
      16,
    ),
    false,
  ); // hood V

  // tail: rocket pods, jewelled rear grille, slab bumper, fins with side-by-side bullets
  add(
    'chrome',
    alongX(
      lathe(
        [
          [0.15, -0.42],
          [0.172, -0.3],
          [0.176, -0.12],
          [0.17, -0.02],
          [0.156, 0.045],
          [0.134, 0.062],
          [0.122, 0.052],
          [0.116, 0.015],
        ],
        44,
      ),
      -2.845,
      0.592,
      0.806,
      true,
    ),
    true,
  );
  add(
    'dark',
    alongX(
      lathe(
        [
          [0.0005, 0.006],
          [0.118, 0.008],
        ],
        30,
      ),
      -2.845,
      0.592,
      0.806,
      true,
    ),
    true,
  );
  add(
    'chrome',
    alongX(
      lathe(
        [
          [0.0005, 0.066],
          [0.02, 0.06],
          [0.034, 0.04],
          [0.062, 0.034],
          [0.079, 0.02],
          [0.084, 0.0],
        ],
        32,
      ),
      -2.845,
      0.592,
      0.806,
      true,
    ),
    true,
  );
  add(
    'back',
    alongX(
      lathe(
        [
          [0.04, 0.047],
          [0.056, 0.043],
          [0.073, 0.03],
        ],
        32,
      ),
      -2.845,
      0.592,
      0.806,
      true,
    ),
    true,
  );
  for (let k = 0; k < 4; k++)
    add(
      'chrome',
      new THREE.BoxGeometry(0.008, 0.012, 0.17).applyMatrix4(
        new THREE.Matrix4().multiplyMatrices(M4([-2.888, 0.592, 0.806]), M4([0, 0, 0], [(k * Math.PI) / 4, 0, 0])),
      ),
      true,
    );
  add(
    'dark',
    grid([0, 1], lin(8), (u, v) => [-2.8, mixf(0.6, 0.8, u), mixf(-0.7, 0.7, v)], true),
    false,
  );
  for (const y of [0.632, 0.672, 0.712, 0.752]) for (let z = -0.63; z <= 0.631; z += 0.042) studs.push([-2.822, y, z, 1]);
  for (const y of [0.652, 0.692, 0.732]) box('chrome', 0.016, 0.006, 1.3, [-2.815, y, 0]);
  add(
    'chrome',
    bar(
      [
        [-2.8, 0.79, -0.69],
        [-2.835, 0.79, -0.35],
        [-2.845, 0.79, 0],
        [-2.835, 0.79, 0.35],
        [-2.8, 0.79, 0.69],
      ],
      0.034,
      0.05,
      24,
      0.4,
    ),
    false,
  );
  add(
    'chrome',
    bar(
      [
        [-2.83, 0.475, -0.72],
        [-2.895, 0.475, -0.4],
        [-2.905, 0.475, 0],
        [-2.895, 0.475, 0.4],
        [-2.83, 0.475, 0.72],
      ],
      0.225,
      0.075,
      30,
      0.22,
    ),
    false,
  );
  add(
    'chrome',
    bar(
      [
        [-2.3, 0.43, 1.0],
        [-2.55, 0.45, 0.985],
        [-2.75, 0.47, 0.93],
        [-2.86, 0.475, 0.8],
      ],
      0.055,
      0.05,
      24,
    ),
    true,
  );
  for (const s of [-1, 1]) {
    const fz = 0.866 + s * 0.036;
    add(
      'paint',
      alongX(
        lathe(
          [
            [0.0005, -0.66],
            [0.013, -0.52],
            [0.026, -0.34],
            [0.0365, -0.15],
            [0.04, -0.02],
            [0.0395, 0.0],
          ],
          24,
        ),
        -2.735,
        0.95,
        fz,
        true,
      ),
      true,
    );
    add(
      'chrome',
      alongX(
        lathe(
          [
            [0.0385, -0.004],
            [0.0425, 0.004],
            [0.0415, 0.02],
            [0.036, 0.024],
          ],
          24,
        ),
        -2.735,
        0.95,
        fz,
        true,
      ),
      true,
    );
    add(
      'tail',
      alongX(
        lathe(
          [
            [0.0005, 0.148],
            [0.01, 0.143],
            [0.02, 0.12],
            [0.029, 0.082],
            [0.0345, 0.045],
            [0.036, 0.02],
          ],
          24,
        ),
        -2.735,
        0.95,
        fz,
        true,
      ),
      true,
    );
  }
  add(
    'chrome',
    bar(
      [
        [-2.74, 0.925, 0.868],
        [-2.752, 0.86, 0.862],
        [-2.8, 0.78, 0.842],
        [-2.855, 0.755, 0.815],
      ],
      0.052,
      0.03,
      18,
    ),
    true,
  );
  add(
    'chrome',
    tube(
      [
        [-2.902, 1.084, 0.872],
        [-2.85, 1.045, 0.87],
        [-2.79, 1.0, 0.868],
        [-2.742, 0.965, 0.867],
      ],
      0.0075,
      16,
    ),
    true,
  );

  // windshield: panoramic wrap with a stainless header
  const wb = u => [1.02 - 0.43 * Math.pow(Math.abs(u), 2.7), 0.952 - 0.012 * u * u, 0.8 * u],
    wt = u => [0.4 - 0.19 * Math.pow(Math.abs(u), 2.4), 1.352 - 0.022 * u * u, 0.668 * u];
  const U = lin(30).map(t => t * 2 - 1);
  add(
    'glass',
    grid(U, lin(8), (u, v) => {
      const a = wb(u),
        b = wt(u),
        k = Math.sin(v * Math.PI) * 0.018;
      return [mixf(a[0], b[0], v) + k, mixf(a[1], b[1], v), mixf(a[2], b[2], v) + k * 0.3 * u];
    }),
    false,
  );
  add('chrome', tube(U.map(wt), 0.0155, 60, 8), false);
  add('chrome', tube(U.map(wb), 0.0085, 60, 6), false);
  for (const s of [-1, 1])
    add(
      'chrome',
      tube(
        lin(6).map(v => {
          const a = wb(s),
            b = wt(s);
          return [mixf(a[0], b[0], v), mixf(a[1], b[1], v), mixf(a[2], b[2], v)];
        }),
        0.0165,
        14,
        8,
      ),
      false,
    );
  const vent = [
    [0.555, 0.952, 0.806],
    [0.2, 0.952, 0.815],
    [0.265, 1.305, 0.69],
  ];
  add(
    'glass',
    grid([0, 1], [0, 1], (u, v) => (v ? vent[2] : vent[u])),
    true,
  );
  add('chrome', tube([vent[1], vent[1].map((c, i) => mixf(c, vent[2][i], 0.5)), vent[2]], 0.0085, 12), true);
  add(
    'chrome',
    bar(
      [
        [0.47, 1.3, -0.12],
        [0.47, 1.3, 0.12],
      ],
      0.055,
      0.018,
      8,
    ),
    false,
  );
  box('dark', 0.01, 0.06, 0.012, [0.445, 1.335, 0]);
  for (const z of [-0.42, 0.22])
    add(
      'chrome',
      tube(
        [
          [1.0, 0.965, z],
          [0.96, 0.985, z + 0.14],
          [0.93, 0.995, z + 0.34],
        ],
        0.0045,
        10,
        4,
      ),
      false,
    );
  // cabin: white leather, turquoise pads
  const rim = (x, v) => {
    const z = zI(x);
    return [x, mixf(yI(x), 0.36, v), z - 0.055 * sstep(0, 0.25, v)];
  };
  add(
    'leather',
    grid(
      S.filter(x => x > -1.72 && x < 0.8),
      lin(8),
      rim,
      true,
    ),
    true,
  );
  add(
    'chrome',
    tube(
      lin(20).map(t => {
        const x = mixf(0.74, -1.2, t);
        return [x, 0.8, zI(x) - 0.052];
      }),
      0.006,
      30,
    ),
    true,
  );
  box('carpet', 2.5, 0.02, 1.5, [-0.5, 0.345, 0]);
  const cushion = (x0, x1, y0, y1, zw, k, tilt = 0) =>
    add(
      k,
      grid(
        lin(24),
        lin(40),
        (u, v) => {
          // puffy box with sewn pleats
          const a = u * Math.PI * 2,
            e = 0.34,
            cx = Math.sign(Math.cos(a)) * Math.pow(Math.abs(Math.cos(a)), e),
            cy = Math.sign(Math.sin(a)) * Math.pow(Math.abs(Math.sin(a)), e),
            z = mixf(-zw, zw, v),
            end = Math.pow(1 - Math.pow(Math.abs(v * 2 - 1), 14), 0.35),
            pl = 1 - 0.035 * Math.pow(Math.abs(Math.cos(v * Math.PI * 14)), 8);
          const X = (x0 + x1) / 2 + ((cx * (x1 - x0)) / 2) * end * pl,
            Y = (y0 + y1) / 2 + ((cy * (y1 - y0)) / 2) * end * pl;
          return [X - (Y - y0) * tilt, Y, z];
        },
        true,
      ),
      false,
    );
  cushion(-0.42, 0.16, 0.4, 0.6, 0.7, 'leather');
  cushion(-0.5, -0.31, 0.52, 1.0, 0.7, 'leather', 0.22);
  cushion(-1.25, -0.88, 0.42, 0.62, 0.64, 'leather');
  cushion(-1.42, -1.24, 0.55, 0.985, 0.66, 'leather', 0.2);
  add(
    'chrome',
    bar(
      [
        [-0.605, 0.8, -0.71],
        [-0.605, 0.8, 0.71],
      ],
      0.03,
      0.018,
      6,
    ),
    false,
  );
  add(
    'pad',
    grid(
      lin(16),
      lin(30),
      (u, v) => {
        const a = u * Math.PI * 2,
          z = mixf(-0.76, 0.76, v);
        return [0.7 + Math.cos(a) * 0.135 - 0.25 * Math.pow(Math.abs(z) / 0.8, 2.6) * 0.55, 0.845 + Math.sin(a) * 0.085, z];
      },
      true,
    ),
    false,
  );
  add(
    'chrome',
    bar(
      [
        [0.545, 0.835, -0.66],
        [0.575, 0.835, 0],
        [0.545, 0.835, 0.66],
      ],
      0.045,
      0.012,
      16,
    ),
    false,
  );
  add(
    'leather',
    new THREE.TorusGeometry(0.212, 0.0115, 10, 44).applyMatrix4(
      M4([0.305, 0.915, -0.38], [0, Math.PI / 2 - 0.0, 0]).premultiply(new THREE.Matrix4()),
    ),
    false,
  );
  add('chrome', new THREE.TorusGeometry(0.135, 0.005, 6, 32, Math.PI).applyMatrix4(M4([0.318, 0.905, -0.38], [0, Math.PI / 2, 0])), false);
  box('leather', 0.02, 0.018, 0.4, [0.312, 0.912, -0.38]);
  add(
    'leather',
    new THREE.CylinderGeometry(0.022, 0.03, 0.3, 12).applyMatrix4(M4([0.45, 0.872, -0.38], [0, 0, Math.PI / 2 + 0.28])),
    false,
  );
  add('gold', new THREE.SphereGeometry(0.028, 14, 10).applyMatrix4(M4([0.302, 0.913, -0.38], [0, 0, 0], [0.5, 1, 1])), false);
  // folded top under its snap-on boot
  add(
    'vinyl',
    grid(
      lin(40),
      lin(16),
      (u, v) => {
        const z = mixf(-0.755, 0.755, u),
          a = v * Math.PI,
          k = Math.pow(1 - Math.pow(Math.abs(u * 2 - 1), 7), 0.5),
          wr = 1 + 0.03 * Math.sin(u * 37) * Math.sin(v * 9) + 0.02 * Math.sin(u * 71 + 2);
        return [-1.565 + Math.cos(a) * 0.215 + 0.1 * Math.pow(Math.abs(u * 2 - 1), 3), 0.935 + Math.sin(a) * 0.098 * k * wr, z];
      },
      false,
    ),
    false,
  );
  add(
    'chrome',
    tube(
      lin(20).map(t => {
        const z = mixf(-0.75, 0.75, t);
        return [-1.785 + 0.1 * Math.pow(Math.abs(t * 2 - 1), 3), 0.945, z];
      }),
      0.006,
      40,
    ),
    false,
  );
  // mirror, aerial
  add(
    'chrome',
    lathe(
      [
        [0.0005, -0.012],
        [0.045, -0.01],
        [0.052, 0],
        [0.05, 0.01],
        [0.044, 0.012],
        [0.0005, 0.01],
      ],
      24,
    ).applyMatrix4(M4([0.5, 1.065, -0.925], [0, 0, -Math.PI / 2])),
    false,
  );
  add(
    'chrome',
    tube(
      [
        [0.5, 0.945, -0.875],
        [0.5, 1.0, -0.905],
        [0.5, 1.05, -0.925],
      ],
      0.008,
      8,
    ),
    false,
  );
  add('chrome', new THREE.CylinderGeometry(0.0016, 0.003, 0.72, 6).applyMatrix4(M4([1.22, 1.29, 0.8], [0, 0, 0.14])), false);
  // underside
  box('dark', 4.1, 0.16, 1.22, [0.3, 0.36, 0]);
  box('dark', 0.95, 0.12, 1.3, [-2.18, 0.52, 0]);
  box('dark', 1.12, 0.02, 1.72, [1.83, 0.775, 0]);
  box('dark', 1.05, 0.02, 1.72, [-1.44, 0.69, 0]);
  for (const x of [1.3, 2.36, -0.98, -1.93]) box('dark', 0.015, 0.4, 1.72, [x, 0.56, 0]);

  // plates
  const plate = (x, y, ry) => {
    const g = new THREE.PlaneGeometry(0.305, 0.152).applyMatrix4(M4([x, y, 0], [0, ry, 0]));
    add('plate', g);
    box('chrome', 0.008, 0.168, 0.322, [x - Math.sign(x) * 0.006, y, 0]);
  };
  plate(2.878, 0.352, Math.PI / 2);
  plate(-2.952, 0.482, -Math.PI / 2);

  const P = o => new THREE.MeshPhysicalNodeMaterial(o),
    St = o => new THREE.MeshStandardNodeMaterial(o),
    D = THREE.DoubleSide;
  const mats = {
    paint: P({ color: '#0f7f89', metalness: 0.46, roughness: 0.27, clearcoat: 1, clearcoatRoughness: 0.035, side: D }), // Vegas Turquoise Metallic, code 29
    chrome: St({ color: '#e8eaec', metalness: 1, roughness: 0.055, side: D }),
    steel: St({ color: '#d5d8da', metalness: 1, roughness: 0.17, side: D }),
    gold: St({ color: '#e0b45a', metalness: 1, roughness: 0.18 }),
    dark: St({ color: '#08090a', metalness: 0, roughness: 0.9, side: D }),
    gap: St({ color: '#062427', metalness: 0, roughness: 0.8 }),
    glass: P({
      color: '#dff1ee',
      metalness: 0,
      roughness: 0.02,
      transparent: true,
      opacity: 0.07,
      side: D,
      depthWrite: false,
      envMapIntensity: 1.6,
    }),
    lens: P({ color: '#eef3f4', metalness: 0.55, roughness: 0.1, clearcoat: 1, emissive: '#ffe2ae', emissiveIntensity: 0, side: D }),
    amber: P({ color: '#e9e2d2', metalness: 0.35, roughness: 0.16, clearcoat: 1, emissive: '#ffb765', emissiveIntensity: 0, side: D }),
    tail: P({ color: '#a4060d', metalness: 0.1, roughness: 0.1, clearcoat: 1, emissive: '#ff1208', emissiveIntensity: 0, side: D }),
    back: P({ color: '#e6e6e2', metalness: 0.3, roughness: 0.15, clearcoat: 1, side: D }),
    leather: P({ color: '#e9e2d3', roughness: 0.48, clearcoat: 0.25, clearcoatRoughness: 0.5, side: D }),
    vinyl: P({ color: '#e8e1d0', roughness: 0.58, side: D }),
    pad: P({ color: '#127983', roughness: 0.5, side: D }),
    carpet: St({ color: '#0d4a52', roughness: 1 }),
    plate: P({ map: plateTex, roughness: 0.35, metalness: 0.1, clearcoat: 0.4, side: D }),
  };
  const car = new THREE.Group();
  for (const k in parts) {
    const m = new THREE.Mesh(mergeGeometries(parts[k]), mats[k]);
    m.castShadow = k !== 'glass' && k !== 'gap';
    m.receiveShadow = k !== 'glass';
    if (k === 'glass') m.renderOrder = 3;
    car.add(m);
  }
  const st = new THREE.InstancedMesh(studG, mats.chrome, studs.length),
    mt = new THREE.Matrix4(),
    flip = M4([0, 0, 0], [0, Math.PI, 0]);
  studs.forEach((s, i) => {
    mt.makeTranslation(s[0], s[1], s[2]);
    if (s[3]) mt.multiply(flip);
    st.setMatrixAt(i, mt);
  });
  car.add(st);

  // 8.20-15 wide whitewalls and turbine-vane discs
  const wheel = () => {
    const g = new THREE.Group(),
      W = 0.105,
      spin = (pr, mat, seg = 56) => {
        const m = new THREE.Mesh(lathe(pr, seg).rotateX(Math.PI / 2), mat);
        m.castShadow = m.receiveShadow = true;
        g.add(m);
      };
    const rubber = St({ color: '#17181a', roughness: 0.82, side: D }),
      white = St({ color: '#ebe6d8', roughness: 0.6, side: D });
    spin(
      [
        [0.205, -W * 0.7],
        [0.225, -W * 0.92],
        [0.262, -W * 1.05],
        [0.305, -W * 1.05],
        [0.34, -W * 0.9],
        [0.355, -W * 0.72],
        [0.362, -W * 0.4],
        [0.3625, 0],
        [0.362, W * 0.4],
        [0.355, W * 0.72],
        [0.34, W * 0.9],
        [0.318, W * 1.02],
        [0.306, W * 1.045],
      ],
      rubber,
    );
    for (const y of [-0.055, -0.02, 0.02, 0.055]) {
      const m = new THREE.Mesh(new THREE.TorusGeometry(0.3625, 0.0035, 5, 64), mats.dark);
      m.position.z = y;
      g.add(m);
    }
    spin(
      [
        [0.306, W * 1.045],
        [0.3, W * 1.06],
        [0.268, W * 1.075],
        [0.236, W * 1.0],
        [0.226, W * 0.94],
      ],
      white,
    );
    spin(
      [
        [0.226, W * 0.94],
        [0.216, W * 0.88],
        [0.205, W * 0.7],
      ],
      rubber,
    );
    spin(
      [
        [0.206, W * 0.72],
        [0.204, W * 0.96],
        [0.196, W * 1.03],
        [0.186, W * 0.98],
        [0.176, W * 0.78],
        [0.12, W * 0.74],
        [0.1, W * 0.86],
        [0.096, W * 1.1],
        [0.078, W * 1.24],
        [0.045, W * 1.33],
        [0.0005, W * 1.36],
      ],
      mats.chrome,
    );
    const vane = new THREE.InstancedMesh(new THREE.BoxGeometry(0.07, 0.0042, 0.022), mats.chrome, 30);
    for (let i = 0; i < 30; i++) {
      const a = (i / 30) * Math.PI * 2;
      mt.compose(
        V(Math.cos(a) * 0.146, Math.sin(a) * 0.146, W * 0.87),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(0.55, 0, a, 'ZXY')),
        V(1, 1, 1),
      );
      vane.setMatrixAt(i, mt);
    }
    g.add(vane);
    return g;
  };
  const wheels = [
    [XF, 1],
    [XF, -1],
    [XR, 1],
    [XR, -1],
  ].map(([x, s]) => {
    const hub = new THREE.Group(),
      w = wheel();
    hub.position.set(x, TIRE, s * TRACK);
    if (s < 0) hub.rotation.y = Math.PI;
    hub.add(w);
    car.add(hub);
    hub.userData = { spin: w, side: s, front: x > 0 };
    return hub;
  });
  return { group: car, mats, wheels, tireRadius: TIRE, seat: { driver: [-0.2, 0.6, -0.38], passenger: [-0.2, 0.6, 0.36] } };
}
