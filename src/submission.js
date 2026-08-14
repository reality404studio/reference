export function createModel(THREE) {
  const root = new THREE.Group();
  root.name = 'pikachu';

  const mats = makeMaterials(THREE);
  const figure = new THREE.Group();
  figure.name = 'figure';
  figure.rotation.y = -0.2;
  root.add(figure);

  figure.add(buildCore(THREE, mats));
  figure.add(buildHead(THREE, mats));
  figure.add(buildArms(THREE, mats));
  figure.add(buildFeet(THREE, mats));
  figure.add(buildTail(THREE, mats));
  figure.add(buildBackStripes(THREE, mats));

  return root;
}

function makeMaterials(THREE) {
  const fur = (color, extra = {}) =>
    new THREE.MeshPhysicalMaterial({
      color,
      roughness: 0.8,
      metalness: 0,
      sheen: 0.4,
      sheenColor: 0xfff0a8,
      sheenRoughness: 0.68,
      ...extra,
    });

  return {
    yellow: fur(0xf3d44c),
    cream: fur(0xf4e89a, { roughness: 0.84, sheenColor: 0xfff4c0 }),
    creamSoft: fur(0xf7efb4, { roughness: 0.85 }),
    black: new THREE.MeshPhysicalMaterial({
      color: 0x171717,
      roughness: 0.28,
      metalness: 0.03,
      clearcoat: 0.35,
      clearcoatRoughness: 0.28,
    }),
    pink: new THREE.MeshPhysicalMaterial({
      color: 0xe45d70,
      roughness: 0.58,
      metalness: 0,
      sheen: 0.4,
      sheenColor: 0xff9aa6,
      sheenRoughness: 0.48,
      emissive: 0xc44558,
      emissiveIntensity: 0.1,
    }),
    brown: fur(0xb4682c, { roughness: 0.74, sheen: 0.12, sheenColor: 0xd48a42 }),
    brownDeep: fur(0x8a4a1e, { roughness: 0.78, sheen: 0.08 }),
    foot: fur(0xc48c3a, { roughness: 0.72, sheen: 0.1 }),
    white: new THREE.MeshPhysicalMaterial({
      color: 0xfbfaf6,
      roughness: 0.18,
      metalness: 0,
      clearcoat: 0.45,
      clearcoatRoughness: 0.18,
    }),
    mouth: new THREE.MeshStandardMaterial({
      color: 0x5a3824,
      roughness: 0.52,
      metalness: 0,
    }),
    nose: new THREE.MeshStandardMaterial({
      color: 0x7a4c22,
      roughness: 0.45,
      metalness: 0,
    }),
  };
}

function mesh(THREE, geo, mat, name) {
  const m = new THREE.Mesh(geo, mat);
  if (name) m.name = name;
  return m;
}

function place(obj, x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  obj.position.set(x, y, z);
  obj.rotation.set(rx, ry, rz);
  obj.scale.set(sx, sy, sz);
  return obj;
}

function lathe(THREE, pairs, segments = 36) {
  const pts = pairs.map(([x, y]) => new THREE.Vector2(x, y));
  return new THREE.LatheGeometry(pts, segments);
}

function buildCore(THREE, mats) {
  const g = new THREE.Group();
  g.name = 'core';

  const bodyGeo = lathe(THREE, [
    [0.00, 0.00],
    [0.45, 0.04],
    [1.05, 0.18],
    [1.70, 0.55],
    [2.15, 1.15],
    [2.32, 1.85],
    [2.28, 2.55],
    [2.05, 3.20],
    [1.78, 3.55],
    [1.62, 4.05],
    [1.48, 4.45],
  ]);
  const body = mesh(THREE, bodyGeo, mats.yellow, 'body');
  place(body, 0, 0.12, 0.06, 0, 0, 0, 1.0, 1.0, 0.96);
  g.add(body);

  const hip = mesh(
    THREE,
    new THREE.SphereGeometry(1.55, 32, 24),
    mats.yellow,
    'hip',
  );
  place(hip, 0, 1.35, 0.12, 0, 0, 0, 1.32, 0.95, 1.18);
  g.add(hip);

  const collar = mesh(
    THREE,
    new THREE.SphereGeometry(1.42, 28, 20),
    mats.yellow,
    'collar',
  );
  place(collar, 0, 3.2, 0.04, 0, 0, 0, 1.32, 1.18, 1.16);

  const neckBack = mesh(
    THREE,
    new THREE.SphereGeometry(1.05, 22, 16),
    mats.yellow,
    'neckBack',
  );
  place(neckBack, 0, 3.35, -0.75, 0, 0, 0, 1.25, 0.72, 0.9);
  g.add(neckBack);
  g.add(collar);

  const bellyGeo = new THREE.SphereGeometry(1.7, 32, 16, 0, Math.PI * 2, 0, Math.PI * 0.48);
  const belly = mesh(THREE, bellyGeo, mats.cream, 'belly');
  place(belly, 0.02, 1.55, 1.52, Math.PI / 2, 0, 0, 0.9, 0.38, 0.84);
  g.add(belly);

  const chest = mesh(
    THREE,
    new THREE.SphereGeometry(0.48, 16, 12),
    mats.creamSoft,
    'chest',
  );
  place(chest, -0.12, 2.72, 1.78, 0.4, 0.08, 0, 1.15, 0.7, 0.28);
  g.add(chest);

  return g;
}

function buildHead(THREE, mats) {
  const g = new THREE.Group();
  g.name = 'head';
  g.position.set(0.04, 3.58, 0.28);
  g.rotation.y = 0.1;

  const skull = mesh(
    THREE,
    new THREE.SphereGeometry(1.72, 40, 30),
    mats.yellow,
    'skull',
  );
  place(skull, 0, 0.15, 0, 0, 0, 0, 1.1, 1.02, 1.04);
  g.add(skull);

  const nape = mesh(
    THREE,
    new THREE.SphereGeometry(1.15, 24, 18),
    mats.yellow,
    'nape',
  );
  place(nape, 0, -1.2, -0.22, 0, 0, 0, 1.5, 0.95, 1.22);
  g.add(nape);

  const chin = mesh(
    THREE,
    new THREE.SphereGeometry(1.05, 24, 18),
    mats.yellow,
    'chin',
  );
  place(chin, 0, -0.85, 0.35, 0.25, 0, 0, 1.25, 0.72, 0.9);
  g.add(chin);

  const faceCream = mesh(
    THREE,
    new THREE.SphereGeometry(0.38, 14, 12),
    mats.cream,
    'faceCream',
  );
  place(faceCream, -1.05, 0.1, 1.15, 0.2, 0.4, 0, 0.9, 0.62, 0.22);
  g.add(faceCream);

  addEar(THREE, mats, g, -1.12, 1.18, -0.12, 0.1, 0.1, 0.48, 1.02, -1);
  addEar(THREE, mats, g, 1.08, 1.08, 0.0, 0.14, -0.08, -0.62, 1.0, 1);

  addEye(THREE, mats, g, -0.52, 0.02, 1.52, 0.1);
  addEye(THREE, mats, g, 0.56, 0.06, 1.5, -0.08);

  const cheekL = mesh(
    THREE,
    new THREE.SphereGeometry(0.42, 20, 16),
    mats.pink,
    'cheekL',
  );
  place(cheekL, -1.32, -0.32, 1.12, 0.1, 0.4, 0, 1.08, 1.0, 0.55);
  g.add(cheekL);

  const cheekR = mesh(
    THREE,
    new THREE.SphereGeometry(0.42, 20, 16),
    mats.pink,
    'cheekR',
  );
  place(cheekR, 1.34, -0.28, 1.08, 0.1, -0.4, 0, 1.08, 1.0, 0.55);
  g.add(cheekR);

  const nose = mesh(
    THREE,
    new THREE.SphereGeometry(0.075, 10, 8),
    mats.nose,
    'nose',
  );
  place(nose, 0.02, -0.26, 1.74, 0, 0, 0, 1.15, 0.7, 0.75);
  g.add(nose);

  const mouthCurve = new THREE.CubicBezierCurve3(
    new THREE.Vector3(-0.36, -0.5, 1.7),
    new THREE.Vector3(-0.1, -0.6, 1.76),
    new THREE.Vector3(0.12, -0.62, 1.76),
    new THREE.Vector3(0.38, -0.5, 1.7),
  );
  g.add(mesh(THREE, new THREE.TubeGeometry(mouthCurve, 20, 0.026, 7, false), mats.mouth, 'mouth'));

  return g;
}

function addEar(THREE, mats, parent, x, y, z, rx, ry, rz, lengthScale, side) {
  const ear = new THREE.Group();
  ear.name = side < 0 ? 'earR' : 'earL';

  const profile = [
    [0.02, 0.00],
    [0.95, 0.12],
    [0.74, 0.55],
    [0.44, 1.12],
    [0.2, 1.52],
    [0.02, 1.58],
  ];
  const yellow = mesh(THREE, lathe(THREE, profile, 16), mats.yellow, 'earYellow');
  yellow.scale.set(1.22, 1, 0.32);
  ear.add(yellow);

  const tip = mesh(
    THREE,
    lathe(THREE, [
      [0.01, 0.00],
      [0.26, 0.05],
      [0.18, 0.42],
      [0.08, 0.78],
      [0.02, 1.05],
    ], 14),
    mats.black,
    'earTip',
  );
  place(tip, 0, 1.48, 0, 0, 0, 0, 1.22, 1, 0.34);
  ear.add(tip);

  const inner = mesh(
    THREE,
    new THREE.SphereGeometry(0.32, 12, 10),
    mats.cream,
    'earInner',
  );
  place(inner, 0.02 * side, 0.85, 0.16, 0.2, 0, 0, 0.45, 1.45, 0.18);
  ear.add(inner);

  const base = mesh(
    THREE,
    new THREE.SphereGeometry(0.42, 14, 10),
    mats.yellow,
    'earBase',
  );
  place(base, 0, 0.08, 0, 0, 0, 0, 1.05, 0.55, 0.5);
  ear.add(base);

  ear.scale.setScalar(lengthScale);
  place(ear, x, y, z, rx, ry, rz);
  parent.add(ear);
}

function addEye(THREE, mats, parent, x, y, z, tilt) {
  const eye = new THREE.Group();
  eye.name = 'eye';

  const ball = mesh(THREE, new THREE.SphereGeometry(0.5, 24, 18), mats.black, 'eyeBall');
  ball.scale.set(0.84, 1.22, 0.52);
  eye.add(ball);

  const shine = mesh(THREE, new THREE.SphereGeometry(0.17, 14, 12), mats.white, 'eyeShine');
  place(shine, -0.14, 0.16, 0.2);
  eye.add(shine);

  const shine2 = mesh(THREE, new THREE.SphereGeometry(0.055, 10, 8), mats.white, 'eyeShine2');
  place(shine2, 0.12, -0.12, 0.2);
  eye.add(shine2);

  place(eye, x, y, z, -0.08, 0, tilt);
  parent.add(eye);
}

function buildArms(THREE, mats) {
  const g = new THREE.Group();
  g.name = 'arms';

  addArm(THREE, mats, g, -1.55, 2.15, 1.72, 1.05, 0.35, 0.55, true);
  addArm(THREE, mats, g, 1.48, 2.02, 1.78, 0.95, -0.4, -0.35, false);
  return g;
}

function addArm(THREE, mats, parent, x, y, z, rx, ry, rz, isRight) {
  const arm = new THREE.Group();
  arm.name = isRight ? 'armR' : 'armL';

  const limb = mesh(THREE, new THREE.CapsuleGeometry(0.46, 0.55, 6, 14), mats.yellow, 'arm');
  limb.rotation.x = 0.2;
  arm.add(limb);

  const paw = mesh(THREE, new THREE.SphereGeometry(0.42, 16, 12), mats.yellow, 'paw');
  place(paw, 0, -0.62, 0.12, 0, 0, 0, 1.12, 0.72, 1.0);
  arm.add(paw);

  const pad = mesh(THREE, new THREE.SphereGeometry(0.24, 12, 10), mats.cream, 'pad');
  place(pad, 0, -0.64, 0.28, 0, 0, 0, 1.15, 0.65, 0.45);
  arm.add(pad);

  place(arm, x, y, z, rx, ry, rz);
  parent.add(arm);
}

function buildFeet(THREE, mats) {
  const g = new THREE.Group();
  g.name = 'feet';
  const left = mesh(THREE, new THREE.SphereGeometry(0.55, 18, 14), mats.foot, 'footL');
  place(left, -0.7, 0.28, 0.72, 0.2, 0.18, 0.08, 1.2, 0.48, 1.55);
  g.add(left);
  const right = mesh(THREE, new THREE.SphereGeometry(0.55, 18, 14), mats.foot, 'footR');
  place(right, 0.62, 0.26, 0.78, 0.18, -0.22, -0.06, 1.2, 0.48, 1.55);
  g.add(right);
  return g;
}

function buildBackStripes(THREE, mats) {
  const g = new THREE.Group();
  g.name = 'stripes';
  g.add(wrapStripe(THREE, mats, 2.68, 2.18, 0.14, 0.2, 1.45));
  g.add(wrapStripe(THREE, mats, 1.82, 2.28, 0.15, 0.25, 1.5));
  return g;
}

function wrapStripe(THREE, mats, y, radius, tube, start, end) {
  const pts = [];
  for (let i = 0; i <= 20; i += 1) {
    const t = start + (end - start) * (i / 20);
    pts.push(new THREE.Vector3(
      Math.sin(t) * radius,
      y - t * 0.22,
      -Math.cos(t) * radius,
    ));
  }
  return mesh(
    THREE,
    new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, tube, 8, false),
    mats.brown,
    'stripe',
  );
}

function buildTail(THREE, mats) {
  const g = new THREE.Group();
  g.name = 'tail';
  g.position.set(1.95, 1.45, -0.62);
  g.rotation.set(0.05, 0.48, -0.62);
  g.scale.setScalar(1.08);

  const yellow = mesh(THREE, extrude(THREE, boltOutline(), 0.28), mats.yellow, 'tailYellow');
  g.add(yellow);

  const brown = mesh(THREE, extrude(THREE, baseOutline(), 0.3), mats.brown, 'tailBrown');
  g.add(brown);

  const cream = mesh(THREE, extrude(THREE, tipOutline(), 0.26), mats.creamSoft, 'tailCream');
  g.add(cream);

  const joint = mesh(THREE, new THREE.SphereGeometry(0.34, 14, 12), mats.brownDeep, 'tailJoint');
  place(joint, 0.18, 0.02, 0, 0, 0, 0, 1.25, 0.7, 0.75);
  g.add(joint);

  return g;
}

function extrude(THREE, outline, depth) {
  const shape = new THREE.Shape();
  shape.moveTo(outline[0][0], outline[0][1]);
  for (let i = 1; i < outline.length; i += 1) {
    shape.lineTo(outline[i][0], outline[i][1]);
  }
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.05,
    bevelSize: 0.04,
    bevelSegments: 2,
    curveSegments: 1,
  });
  geo.translate(0, 0, -depth / 2);
  return geo;
}

function boltOutline() {
  return [
    [0.00, 0.08],
    [0.62, 0.00],
    [0.82, 1.05],
    [1.72, 1.22],
    [1.08, 1.82],
    [2.08, 2.12],
    [1.22, 2.92],
    [1.85, 3.62],
    [1.22, 4.28],
    [0.52, 3.42],
    [0.92, 2.72],
    [0.18, 2.28],
    [0.72, 1.58],
    [0.06, 1.22],
  ];
}

function baseOutline() {
  return [
    [-0.06, -0.08],
    [0.70, -0.10],
    [0.82, 1.12],
    [0.08, 1.28],
    [-0.04, 0.62],
  ];
}

function tipOutline() {
  return [
    [1.12, 3.28],
    [1.72, 3.52],
    [1.22, 4.36],
    [0.72, 3.48],
  ];
}
