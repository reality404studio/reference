/**
 * Reference reconstruction: the round, sitting electric mouse from the
 * provided watercolour reference.
 *
 * Everything is generated procedurally: one revolved body-and-head surface
 * carrying its own painted vertex colours (pale front, brown back stripes),
 * swept ears and arms, an extruded lightning-bolt tail, and small solid
 * features (eyes, cheeks, nose, mouth, toes).
 */

const PALETTE = {
  yellow: 0xf0c72b,
  yellowDeep: 0xcf9d18,
  yellowPale: 0xf7dd63,
  cream: 0xf9f0d6,
  white: 0xfdfaf2,
  black: 0x1a1715,
  red: 0xc8433d,
  brown: 0x93602e,
  brownDeep: 0x69411f,
  mouth: 0x3a2a1b,
};

/* Body-and-head silhouette: [radius, height] control points, bottom to top. */
const BODY_PROFILE = [
  [0.00, 0.00],
  [1.30, 0.16],
  [1.98, 0.48],
  [2.42, 0.95],
  [2.68, 1.50],
  [2.78, 2.05],
  [2.76, 2.58],
  [2.64, 3.08],
  [2.44, 3.52],
  [2.18, 3.90],
  [2.05, 4.24],
  [2.12, 4.56],
  [2.26, 4.98],
  [2.30, 5.36],
  [2.22, 5.76],
  [2.06, 6.16],
  [1.80, 6.56],
  [1.34, 6.92],
  [0.70, 7.12],
  [0.00, 7.24],
];

const EYE_Y = 6.00;
const CHEEK_Y = 5.10;
const NOSE_Y = 5.54;
const MOUTH_Y = 4.88;

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function gauss(x, sigma) {
  const q = x / sigma;
  return Math.exp(-q * q);
}

function wrapAngle(a) {
  return ((a + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
}

/* ------------------------------------------------------------------ */
/* Body surface                                                        */
/* ------------------------------------------------------------------ */

function makeProfile(THREE, points) {
  const curve = new THREE.CatmullRomCurve3(
    points.map((p) => new THREE.Vector3(p[0], p[1], 0)),
    false,
    'centripetal',
    0.5,
  );
  const samples = 720;
  const radii = new Float64Array(samples + 1);
  const heights = new Float64Array(samples + 1);
  const scratch = new THREE.Vector3();
  for (let i = 0; i <= samples; i += 1) {
    curve.getPointAt(i / samples, scratch);
    radii[i] = Math.max(0, scratch.x);
    heights[i] = i === 0 ? scratch.y : Math.max(heights[i - 1] + 1e-6, scratch.y);
  }
  return { samples, radii, heights };
}

function profileAt(profile, t) {
  const f = clamp(t, 0, 1) * profile.samples;
  const i = Math.min(profile.samples - 1, Math.floor(f));
  const k = f - i;
  return {
    r: profile.radii[i] * (1 - k) + profile.radii[i + 1] * k,
    y: profile.heights[i] * (1 - k) + profile.heights[i + 1] * k,
  };
}

function radiusAtHeight(profile, y) {
  const { heights, radii, samples } = profile;
  if (y <= heights[0]) return radii[0];
  if (y >= heights[samples]) return radii[samples];
  let lo = 0;
  let hi = samples;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (heights[mid] <= y) lo = mid;
    else hi = mid;
  }
  const span = heights[hi] - heights[lo];
  const k = span > 1e-9 ? (y - heights[lo]) / span : 0;
  return radii[lo] * (1 - k) + radii[hi] * k;
}

/* Turns a (radius, height, azimuth) triple into the deformed surface point:
 * the head is slightly narrower front-to-back, carries a soft muzzle bulge
 * and leans a touch forward over the belly. */
function shapePoint(r, y, theta, out) {
  const s = Math.sin(theta);
  const c = Math.cos(theta);
  const depthScale = 1.0 - 0.12 * smoothstep(3.5, 5.4, y);
  const x = r * s;
  let z = r * c * depthScale;
  const front = Math.max(0, c);
  z += 0.20 * front * front * gauss(y - 5.05, 1.0) * gauss(x, 1.35);
  z += 0.09 * smoothstep(4.0, 6.3, y);
  return out.set(x, y, z);
}

function surfaceAt(THREE, profile, theta, y, out) {
  return shapePoint(radiusAtHeight(profile, y), y, theta, out || new THREE.Vector3());
}

function surfaceNormal(THREE, profile, theta, y, out) {
  const e = 0.005;
  const a = surfaceAt(THREE, profile, theta - e, y);
  const b = surfaceAt(THREE, profile, theta + e, y);
  const c = surfaceAt(THREE, profile, theta, y - e);
  const d = surfaceAt(THREE, profile, theta, y + e);
  return (out || new THREE.Vector3()).crossVectors(b.sub(a), d.sub(c)).normalize();
}

/* Azimuth on the surface whose x coordinate matches the requested value. */
function azimuthForX(profile, x, y) {
  const r = radiusAtHeight(profile, y);
  if (r < 1e-6) return 0;
  return Math.asin(clamp(x / r, -1, 1));
}

/* ------------------------------------------------------------------ */
/* Mesh construction helpers                                           */
/* ------------------------------------------------------------------ */

function finishGeometry(THREE, positions, colors, indices) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

/* Closed surface of revolution with poles at both ends. */
function buildRevolved(THREE, profile, radialSegments, rings, colorFn) {
  const positions = [];
  const colors = [];
  const indices = [];
  const p = new THREE.Vector3();
  const color = new THREE.Color();

  const push = (theta, t) => {
    const s = profileAt(profile, t);
    shapePoint(s.r, s.y, theta, p);
    positions.push(p.x, p.y, p.z);
    colorFn(color, p, theta, t);
    colors.push(color.r, color.g, color.b);
  };

  push(0, 0);
  for (let j = 1; j < rings; j += 1) {
    for (let i = 0; i < radialSegments; i += 1) {
      push((i / radialSegments) * Math.PI * 2, j / rings);
    }
  }
  push(0, 1);

  const top = 1 + (rings - 1) * radialSegments;
  for (let i = 0; i < radialSegments; i += 1) {
    indices.push(0, 1 + ((i + 1) % radialSegments), 1 + i);
  }
  for (let j = 0; j < rings - 2; j += 1) {
    for (let i = 0; i < radialSegments; i += 1) {
      const a = 1 + j * radialSegments + i;
      const b = 1 + j * radialSegments + ((i + 1) % radialSegments);
      indices.push(a, b, b + radialSegments, a, b + radialSegments, a + radialSegments);
    }
  }
  const lastRing = 1 + (rings - 2) * radialSegments;
  for (let i = 0; i < radialSegments; i += 1) {
    indices.push(lastRing + i, lastRing + ((i + 1) % radialSegments), top);
  }
  return finishGeometry(THREE, positions, colors, indices);
}

/* Tapered tube swept along a curve, flattened by an elliptical section. */
function buildSweep(THREE, curve, lengthSegments, radialSegments, sectionFn, colorFn, reference) {
  const positions = [];
  const colors = [];
  const indices = [];
  const center = new THREE.Vector3();
  const tangent = new THREE.Vector3();
  const wide = new THREE.Vector3();
  const deep = new THREE.Vector3();
  const p = new THREE.Vector3();
  const color = new THREE.Color();
  const section = { width: 1, depth: 1 };

  const start = curve.getPointAt(0, new THREE.Vector3());
  positions.push(start.x, start.y, start.z);
  colorFn(color, 0, -Math.PI / 2);
  colors.push(color.r, color.g, color.b);

  for (let j = 0; j < lengthSegments; j += 1) {
    const t = j / lengthSegments;
    curve.getPointAt(t, center);
    curve.getTangentAt(t, tangent).normalize();
    wide.crossVectors(tangent, reference).normalize();
    deep.crossVectors(wide, tangent).normalize();
    sectionFn(t, section);
    for (let i = 0; i < radialSegments; i += 1) {
      const phi = (i / radialSegments) * Math.PI * 2;
      p.copy(center)
        .addScaledVector(wide, Math.cos(phi) * section.width)
        .addScaledVector(deep, Math.sin(phi) * section.depth);
      positions.push(p.x, p.y, p.z);
      colorFn(color, t, phi);
      colors.push(color.r, color.g, color.b);
    }
  }

  const tip = curve.getPointAt(1, new THREE.Vector3());
  positions.push(tip.x, tip.y, tip.z);
  colorFn(color, 1, 0);
  colors.push(color.r, color.g, color.b);

  const tipIndex = 1 + lengthSegments * radialSegments;
  for (let i = 0; i < radialSegments; i += 1) {
    indices.push(0, 1 + i, 1 + ((i + 1) % radialSegments));
  }
  for (let j = 0; j < lengthSegments - 1; j += 1) {
    for (let i = 0; i < radialSegments; i += 1) {
      const a = 1 + j * radialSegments + i;
      const b = 1 + j * radialSegments + ((i + 1) % radialSegments);
      indices.push(a, b, b + radialSegments, a, b + radialSegments, a + radialSegments);
    }
  }
  const last = 1 + (lengthSegments - 1) * radialSegments;
  for (let i = 0; i < radialSegments; i += 1) {
    indices.push(last + i, last + ((i + 1) % radialSegments), tipIndex);
  }
  return finishGeometry(THREE, positions, colors, indices);
}

function paintSolid(THREE, geometry, hex) {
  const color = new THREE.Color(hex);
  const count = geometry.getAttribute('position').count;
  const values = new Float32Array(count * 3);
  for (let i = 0; i < count; i += 1) {
    values[i * 3] = color.r;
    values[i * 3 + 1] = color.g;
    values[i * 3 + 2] = color.b;
  }
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(values, 3));
  return geometry;
}

function solidMesh(THREE, geometry, hex, material) {
  return new THREE.Mesh(paintSolid(THREE, geometry, hex), material);
}

/* ------------------------------------------------------------------ */
/* Body colouring                                                      */
/* ------------------------------------------------------------------ */

function makeBodyColorFn(THREE) {
  const yellow = new THREE.Color(PALETTE.yellow);
  const deep = new THREE.Color(PALETTE.yellowDeep);
  const pale = new THREE.Color(PALETTE.yellowPale);
  const cream = new THREE.Color(PALETTE.cream);
  const brown = new THREE.Color(PALETTE.brown);

  /* Two tapered stripes wrapped across the upper back. */
  const stripe = (theta, y, centerY, halfY, halfSpan) => {
    const a = wrapAngle(theta - Math.PI) / halfSpan;
    if (Math.abs(a) >= 1) return 0;
    const taper = Math.pow(1 - a * a, 0.34);
    if (taper < 1e-4) return 0;
    const b = (y - (centerY - 0.24 * a * a)) / (halfY * taper);
    return 1 - smoothstep(0.88, 1.0, Math.abs(b));
  };

  return (color, point, theta) => {
    const y = point.y;
    const c = Math.cos(theta);

    color.copy(yellow);

    /* Shaded flanks and underside keep the volume readable. */
    color.lerp(deep, 0.16 * smoothstep(0.1, -0.85, c) + 0.14 * smoothstep(1.3, 0.15, y));

    /* Pale chest fading into the cream face. */
    const belly = smoothstep(0.00, 0.62, c)
      * smoothstep(0.40, 1.70, y)
      * smoothstep(4.95, 3.20, y);
    color.lerp(pale, 0.90 * belly);

    const face = smoothstep(0.05, 0.72, c) * gauss(y - 4.95, 1.05);
    color.lerp(cream, 0.96 * face);

    /* Brown back markings and the darker patch under the tail. */
    const marks = Math.max(
      stripe(theta, y, 4.10, 0.26, 0.92),
      stripe(theta, y, 3.24, 0.31, 1.06),
    );
    const root = smoothstep(0.95, 0.20, Math.hypot(
      wrapAngle(theta - Math.PI) * 1.55,
      (y - 2.15) * 0.90,
    ));
    color.lerp(brown, 0.95 * Math.max(marks, root));
    return color;
  };
}

/* ------------------------------------------------------------------ */
/* Parts                                                               */
/* ------------------------------------------------------------------ */

function buildEar(THREE, material, side) {
  const curve = new THREE.QuadraticBezierCurve3(
    new THREE.Vector3(side * 0.80, 5.85, -0.05),
    new THREE.Vector3(side * 1.66, 8.15, -0.34),
    new THREE.Vector3(side * 3.05, 9.55, -0.95),
  );
  const yellow = new THREE.Color(PALETTE.yellow);
  const deep = new THREE.Color(PALETTE.yellowDeep);
  const cream = new THREE.Color(PALETTE.cream);
  const black = new THREE.Color(PALETTE.black);

  const geometry = buildSweep(
    THREE,
    curve,
    52,
    20,
    (t, section) => {
      const taper = Math.pow(clamp(1 - Math.pow(t, 1.9), 0, 1), 0.60);
      section.width = 0.03 + 0.66 * taper;
      section.depth = 0.03 + 0.27 * taper;
    },
    (color, t, phi) => {
      const outer = Math.cos(phi) * side;
      const facing = Math.sin(phi);
      color.copy(yellow);
      color.lerp(deep, 0.24 * smoothstep(0.2, -0.9, facing));
      color.lerp(cream, 0.72 * smoothstep(0.10, 0.85, facing) * smoothstep(0.66, 0.24, t));
      color.lerp(black, smoothstep(0.645, 0.750, t + 0.080 * outer));
    },
    new THREE.Vector3(0, 0, 1),
  );
  return new THREE.Mesh(geometry, material);
}

function buildArm(THREE, material, side) {
  const curve = new THREE.CubicBezierCurve3(
    new THREE.Vector3(side * 1.60, 3.60, 0.80),
    new THREE.Vector3(side * 2.75, 3.32, 1.55),
    new THREE.Vector3(side * 3.08, 2.68, 2.15),
    new THREE.Vector3(side * 2.74, 2.02, 2.38),
  );
  const yellow = new THREE.Color(PALETTE.yellow);
  const deep = new THREE.Color(PALETTE.yellowDeep);
  const cream = new THREE.Color(PALETTE.cream);

  const geometry = buildSweep(
    THREE,
    curve,
    30,
    18,
    (t, section) => {
      const r = 0.50 - 0.17 * smoothstep(0.05, 0.78, t) + 0.11 * gauss(t - 0.93, 0.19);
      section.width = r;
      section.depth = r * (1 - 0.22 * smoothstep(0.4, 1, t));
    },
    (color, t, phi) => {
      color.copy(yellow);
      color.lerp(deep, 0.22 * smoothstep(0.3, -0.9, Math.sin(phi)));
      color.lerp(cream, 0.62 * smoothstep(0.60, 0.94, t));
    },
    new THREE.Vector3(0, 1, 0),
  );

  const arm = new THREE.Group();
  arm.add(new THREE.Mesh(geometry, material));

  /* Three short claws fanned out from the paw. */
  const hand = curve.getPointAt(0.985, new THREE.Vector3());
  const dir = curve.getTangentAt(1, new THREE.Vector3()).normalize();
  const acrossRaw = new THREE.Vector3().crossVectors(dir, new THREE.Vector3(0, 0, 1));
  const across = acrossRaw.lengthSq() > 1e-6
    ? acrossRaw.normalize()
    : new THREE.Vector3(1, 0, 0);
  const quat = new THREE.Quaternion();
  for (let i = -1; i <= 1; i += 1) {
    const claw = solidMesh(
      THREE,
      new THREE.ConeGeometry(0.095, 0.30, 10, 1),
      PALETTE.yellowPale,
      material,
    );
    const axis = dir.clone().addScaledVector(across, i * 0.60).normalize();
    quat.setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis);
    claw.quaternion.copy(quat);
    claw.position.copy(hand).addScaledVector(axis, 0.15);
    arm.add(claw);
  }
  return arm;
}

function buildFoot(THREE, material, side) {
  const foot = new THREE.Group();
  foot.position.set(side * 1.40, 0.34, 1.86);
  foot.rotation.y = side * -0.34;

  const sole = solidMesh(THREE, new THREE.SphereGeometry(1, 28, 20), PALETTE.yellowPale, material);
  sole.scale.set(0.80, 0.36, 1.08);
  foot.add(sole);

  const ankle = solidMesh(THREE, new THREE.SphereGeometry(1, 22, 16), PALETTE.yellow, material);
  ankle.scale.set(0.86, 0.74, 0.82);
  ankle.position.set(side * -0.12, 0.28, -0.76);
  foot.add(ankle);

  for (let i = -1; i <= 1; i += 1) {
    const toe = solidMesh(THREE, new THREE.ConeGeometry(0.215, 0.74, 12, 1), PALETTE.yellowPale, material);
    toe.position.set(i * 0.44, -0.03, 0.80 - Math.abs(i) * 0.14);
    toe.rotation.x = Math.PI / 2 - 0.08;
    toe.rotation.z = -i * 0.40;
    toe.scale.set(1, 1, 0.66);
    foot.add(toe);
  }
  return foot;
}

/* The lightning bolt, traced from the reference silhouette. */
function buildTail(THREE, material) {
  const outline = [
    [0.00, 0.00], [-0.10, 0.55], [0.50, 1.35], [-0.25, 1.90], [0.65, 3.10],
    [-0.90, 4.50], [1.35, 6.20], [3.15, 6.95], [2.40, 5.20], [0.50, 4.25],
    [1.55, 3.30], [0.70, 1.85], [1.65, 1.30], [0.35, 0.45], [0.72, 0.00],
  ];
  const shape = new THREE.Shape();
  shape.moveTo(outline[0][0], outline[0][1]);
  for (let i = 1; i < outline.length; i += 1) shape.lineTo(outline[i][0], outline[i][1]);
  shape.closePath();

  const depth = 0.40;
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.075,
    bevelSize: 0.075,
    bevelOffset: 0,
    bevelSegments: 2,
    curveSegments: 1,
  });
  geometry.translate(0, 0, -(depth + 0.15) / 2);

  const yellow = new THREE.Color(PALETTE.yellow);
  const pale = new THREE.Color(PALETTE.yellowPale);
  const white = new THREE.Color(PALETTE.white);
  const brown = new THREE.Color(PALETTE.brown);
  const brownDeep = new THREE.Color(PALETTE.brownDeep);

  const position = geometry.getAttribute('position');
  const colors = new Float32Array(position.count * 3);
  const color = new THREE.Color();
  for (let i = 0; i < position.count; i += 1) {
    const u = position.getX(i);
    const v = position.getY(i);
    color.copy(yellow);
    color.lerp(pale, 0.75 * smoothstep(3.4, 5.6, v));
    color.lerp(white, 0.22 * smoothstep(5.6, 6.8, v));
    color.lerp(brown, smoothstep(2.35, 1.20, v));
    color.lerp(brownDeep, 0.6 * smoothstep(1.10, 0.10, v) * smoothstep(-0.25, 0.55, u));
    colors[i * 3] = color.r;
    colors[i * 3 + 1] = color.g;
    colors[i * 3 + 2] = color.b;
  }
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));

  const bolt = new THREE.Mesh(geometry, material);
  bolt.rotation.y = Math.PI / 2;
  bolt.scale.setScalar(0.90);

  const tail = new THREE.Group();
  tail.position.set(0, 1.92, -2.46);
  tail.rotation.y = -0.36;
  tail.rotation.x = -0.48;
  tail.add(bolt);
  return tail;
}

function buildFace(THREE, profile, material, glossy) {
  const face = new THREE.Group();
  const pos = new THREE.Vector3();
  const normal = new THREE.Vector3();
  const right = new THREE.Vector3();
  const up = new THREE.Vector3();
  const basis = new THREE.Matrix4();

  const place = (object, theta, y, lift) => {
    surfaceAt(THREE, profile, theta, y, pos);
    surfaceNormal(THREE, profile, theta, y, normal);
    right.set(0, 1, 0).cross(normal);
    if (right.lengthSq() < 1e-8) right.set(1, 0, 0);
    right.normalize();
    up.crossVectors(normal, right).normalize();
    basis.makeBasis(right, up, normal);
    object.quaternion.setFromRotationMatrix(basis);
    object.position.copy(pos).addScaledVector(normal, lift);
    return object;
  };

  for (let side = -1; side <= 1; side += 2) {
    const theta = azimuthForX(profile, side * 1.22, EYE_Y);

    const eye = solidMesh(THREE, new THREE.SphereGeometry(1, 32, 24), PALETTE.black, glossy);
    eye.scale.set(0.455, 0.545, 0.27);
    place(eye, theta, EYE_Y, -0.075);
    face.add(eye);

    /* Highlights sit high and to the same side on both eyes, as drawn. */
    const spark = solidMesh(THREE, new THREE.SphereGeometry(1, 18, 14), PALETTE.white, glossy);
    spark.scale.set(0.140, 0.160, 0.10);
    place(spark, theta - 0.090, EYE_Y + 0.205, 0.080);
    face.add(spark);

    const cheekTheta = azimuthForX(profile, side * 1.94, CHEEK_Y);
    const cheek = solidMesh(THREE, new THREE.SphereGeometry(1, 28, 20), PALETTE.red, material);
    cheek.scale.set(0.52, 0.52, 0.22);
    place(cheek, cheekTheta, CHEEK_Y, -0.055);
    face.add(cheek);
  }

  const noseGeometry = new THREE.ConeGeometry(0.125, 0.17, 3, 1);
  noseGeometry.rotateX(Math.PI);
  const nose = solidMesh(THREE, noseGeometry, PALETTE.mouth, glossy);
  nose.scale.set(1, 1, 0.5);
  place(nose, 0, NOSE_Y, 0.0);
  face.add(nose);

  /* Closed, slightly wavy mouth. */
  const xs = [-0.86, -0.65, -0.42, -0.21, 0, 0.21, 0.42, 0.65, 0.86];
  const dys = [0.16, 0.01, -0.11, -0.15, -0.05, -0.15, -0.11, 0.01, 0.16];
  const mouthPoints = xs.map((x, i) => {
    const y = MOUTH_Y + dys[i];
    const theta = azimuthForX(profile, x, y);
    const p = surfaceAt(THREE, profile, theta, y);
    const n = surfaceNormal(THREE, profile, theta, y);
    return p.addScaledVector(n, 0.030);
  });
  const mouthCurve = new THREE.CatmullRomCurve3(mouthPoints, false, 'centripetal', 0.5);
  const mouth = solidMesh(
    THREE,
    new THREE.TubeGeometry(mouthCurve, 56, 0.052, 6, false),
    PALETTE.mouth,
    glossy,
  );
  face.add(mouth);

  return face;
}

/* ------------------------------------------------------------------ */

export function createModel(THREE) {
  const root = new THREE.Group();
  root.name = 'reference-character';

  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.66,
    metalness: 0.0,
  });
  const glossy = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.22,
    metalness: 0.0,
  });

  const profile = makeProfile(THREE, BODY_PROFILE);

  root.add(new THREE.Mesh(
    buildRevolved(THREE, profile, 132, 116, makeBodyColorFn(THREE)),
    material,
  ));

  root.add(buildEar(THREE, material, -1));
  root.add(buildEar(THREE, material, 1));
  root.add(buildArm(THREE, material, -1));
  root.add(buildArm(THREE, material, 1));
  root.add(buildFoot(THREE, material, -1));
  root.add(buildFoot(THREE, material, 1));
  root.add(buildTail(THREE, material));
  root.add(buildFace(THREE, profile, material, glossy));

  return root;
}
