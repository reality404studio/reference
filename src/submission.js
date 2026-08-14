export function createModel(THREE) {
  const root = new THREE.Group();

  const yellow = new THREE.MeshStandardMaterial({
    color: 0xf6cf24,
    roughness: 0.78,
    metalness: 0,
  });
  const softYellow = new THREE.MeshStandardMaterial({
    color: 0xffdc35,
    roughness: 0.82,
    metalness: 0,
  });
  const black = new THREE.MeshStandardMaterial({
    color: 0x171513,
    roughness: 0.64,
    metalness: 0,
  });
  const red = new THREE.MeshStandardMaterial({
    color: 0xd94a47,
    roughness: 0.72,
    metalness: 0,
  });
  const brown = new THREE.MeshStandardMaterial({
    color: 0x89502c,
    roughness: 0.86,
    metalness: 0,
  });
  const white = new THREE.MeshStandardMaterial({
    color: 0xfff8dc,
    roughness: 0.55,
    metalness: 0,
  });

  function ellipsoid(name, position, scale, material, segments = 32) {
    const mesh = new THREE.Mesh(
      new THREE.SphereGeometry(1, segments, Math.max(16, segments / 2)),
      material,
    );
    mesh.name = name;
    mesh.position.set(...position);
    mesh.scale.set(...scale);
    root.add(mesh);
    return mesh;
  }

  function capsuleBetween(name, start, end, radius, material, radialSegments = 14) {
    const a = new THREE.Vector3(...start);
    const b = new THREE.Vector3(...end);
    const length = a.distanceTo(b);
    const mesh = new THREE.Mesh(
      new THREE.CapsuleGeometry(radius, Math.max(0.01, length - radius * 2), 5, radialSegments),
      material,
    );
    mesh.name = name;
    mesh.position.copy(a).add(b).multiplyScalar(0.5);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
    root.add(mesh);
    return mesh;
  }

  // A ring-built, slightly flattened tapered tube makes each ear broad from the
  // front while still giving it a convincing rounded volume from the side.
  function taperedEar(name, points, radii, blackFrom) {
    const sides = 16;
    const vertices = [];
    const indices = [];
    for (let i = 0; i < points.length; i += 1) {
      const p = points[i];
      const before = points[Math.max(0, i - 1)];
      const after = points[Math.min(points.length - 1, i + 1)];
      const dx = after[0] - before[0];
      const dy = after[1] - before[1];
      const length = Math.hypot(dx, dy) || 1;
      const px = -dy / length;
      const py = dx / length;
      for (let s = 0; s < sides; s += 1) {
        const angle = (s / sides) * Math.PI * 2;
        const c = Math.cos(angle);
        const sn = Math.sin(angle);
        vertices.push(
          p[0] + px * radii[i] * c,
          p[1] + py * radii[i] * c,
          p[2] + radii[i] * 0.62 * sn,
        );
      }
    }
    for (let i = 0; i < points.length - 1; i += 1) {
      for (let s = 0; s < sides; s += 1) {
        const n = (s + 1) % sides;
        const a = i * sides + s;
        const b = i * sides + n;
        const c = (i + 1) * sides + n;
        const d = (i + 1) * sides + s;
        indices.push(a, b, d, b, c, d);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    const trianglesPerSection = sides * 2;
    geometry.clearGroups();
    geometry.addGroup(0, blackFrom * trianglesPerSection * 3, 0);
    geometry.addGroup(
      blackFrom * trianglesPerSection * 3,
      (points.length - 1 - blackFrom) * trianglesPerSection * 3,
      1,
    );
    const ear = new THREE.Mesh(geometry, [yellow, black]);
    ear.name = name;
    root.add(ear);
    return ear;
  }

  function extrudedPolygon(name, points, depth, material, z, bevel = 0.025) {
    const shape = new THREE.Shape();
    shape.moveTo(points[0][0], points[0][1]);
    for (let i = 1; i < points.length; i += 1) shape.lineTo(points[i][0], points[i][1]);
    shape.closePath();
    const mesh = new THREE.Mesh(
      new THREE.ExtrudeGeometry(shape, {
        depth,
        steps: 1,
        bevelEnabled: bevel > 0,
        bevelThickness: bevel,
        bevelSize: bevel,
        bevelSegments: 2,
        curveSegments: 2,
      }),
      material,
    );
    mesh.name = name;
    mesh.position.z = z;
    root.add(mesh);
    return mesh;
  }

  // Tail first so it naturally sits behind the round body in the canonical view.
  extrudedPolygon('lightning tail', [
    [0.92, 1.28], [1.55, 1.39], [1.31, 1.76], [2.05, 2.12],
    [1.52, 2.63], [1.88, 3.05], [1.25, 3.48], [2.35, 4.26],
    [2.58, 4.35], [2.51, 3.78], [1.75, 3.43], [2.13, 3.03],
    [1.78, 2.60], [2.27, 2.17], [1.75, 1.68], [1.95, 1.35],
    [1.19, 1.02],
  ], 0.22, softYellow, -0.49, 0.035);
  extrudedPolygon('brown tail base', [
    [0.91, 1.08], [1.60, 1.21], [1.95, 1.35], [1.75, 1.68],
    [1.43, 1.84], [1.23, 1.58], [0.88, 1.48],
  ], 0.235, brown, -0.475, 0.025);

  // Ears are behind the head at their roots. Their asymmetry follows the drawing.
  taperedEar('left ear', [
    [-0.76, 3.62, -0.06], [-1.12, 4.05, -0.04], [-1.35, 4.62, -0.03],
    [-1.55, 5.28, -0.02], [-1.58, 5.42, -0.02],
  ], [0.38, 0.34, 0.25, 0.15, 0.025], 2);
  taperedEar('right ear', [
    [0.69, 3.67, -0.07], [1.08, 4.15, -0.04], [1.43, 4.72, -0.02],
    [1.73, 5.28, -0.01], [1.77, 5.43, -0.01],
  ], [0.39, 0.36, 0.27, 0.16, 0.025], 2);

  // One continuous lathed shell avoids an artificial neck seam and captures the
  // unusually plump, almost pear-shaped head and torso in the drawing.
  const bodyProfile = [
    [0, 0.29], [0.50, 0.30], [0.84, 0.42], [1.09, 0.72], [1.26, 1.22],
    [1.31, 1.78], [1.32, 2.28], [1.46, 2.72], [1.51, 3.17],
    [1.38, 3.63], [1.01, 3.96], [0.54, 4.08], [0.14, 4.10], [0, 4.11],
  ].map(([r, y]) => new THREE.Vector2(r, y));
  const body = new THREE.Mesh(new THREE.LatheGeometry(bodyProfile, 48), softYellow);
  body.name = 'seamless round body';
  body.scale.z = 0.70;
  body.rotation.y = 0.02;
  root.add(body);

  // Brown triangular back markings overlap the right contour, as in the reference.
  extrudedPolygon('upper back stripe', [
    [1.02, 2.85], [1.35, 2.54], [1.02, 2.20], [1.14, 2.57],
  ], 0.075, brown, 0.61, 0.015);
  extrudedPolygon('lower back stripe', [
    [1.09, 2.18], [1.34, 1.91], [1.01, 1.55], [1.13, 1.93],
  ], 0.075, brown, 0.59, 0.015);

  // Face: raised features prevent them from reading as a flat decal when orbited.
  ellipsoid('left eye', [-0.51, 3.25, 0.91], [0.225, 0.32, 0.105], black, 28);
  ellipsoid('right eye', [0.49, 3.26, 0.91], [0.225, 0.32, 0.105], black, 28);
  ellipsoid('left eye glint', [-0.58, 3.38, 1.005], [0.074, 0.095, 0.025], white, 20);
  ellipsoid('right eye glint', [0.42, 3.39, 1.005], [0.074, 0.095, 0.025], white, 20);
  ellipsoid('left cheek', [-1.06, 2.78, 0.75], [0.25, 0.29, 0.12], red, 28);
  ellipsoid('right cheek', [0.98, 2.79, 0.79], [0.27, 0.30, 0.12], red, 28);
  ellipsoid('nose', [-0.02, 2.93, 1.015], [0.095, 0.055, 0.045], black, 20);

  // The tiny W-shaped mouth is built as rounded tubes slightly above the muzzle.
  const mouthCurveL = new THREE.QuadraticBezierCurve3(
    new THREE.Vector3(-0.02, 2.86, 1.01),
    new THREE.Vector3(-0.20, 2.66, 1.025),
    new THREE.Vector3(-0.43, 2.78, 0.985),
  );
  const mouthCurveR = new THREE.QuadraticBezierCurve3(
    new THREE.Vector3(-0.02, 2.86, 1.01),
    new THREE.Vector3(0.17, 2.67, 1.03),
    new THREE.Vector3(0.40, 2.80, 0.99),
  );
  const mouthLeft = new THREE.Mesh(new THREE.TubeGeometry(mouthCurveL, 12, 0.026, 7, false), black);
  const mouthRight = new THREE.Mesh(new THREE.TubeGeometry(mouthCurveR, 12, 0.026, 7, false), black);
  mouthLeft.name = 'left smile';
  mouthRight.name = 'right smile';
  root.add(mouthLeft, mouthRight);

  // Short forearms angle toward the belly, ending in three soft pointed fingers.
  capsuleBetween('left arm', [-0.96, 2.28, 0.62], [-0.73, 1.74, 0.86], 0.16, softYellow);
  capsuleBetween('right arm', [0.92, 2.30, 0.64], [0.66, 1.72, 0.87], 0.17, softYellow);
  const fingerData = [
    [-0.82, 1.69, 0.88, -0.91, 1.55, 0.91],
    [-0.73, 1.67, 0.91, -0.75, 1.50, 0.95],
    [-0.63, 1.70, 0.89, -0.59, 1.55, 0.92],
    [0.56, 1.69, 0.89, 0.51, 1.54, 0.93],
    [0.66, 1.66, 0.92, 0.68, 1.49, 0.96],
    [0.76, 1.69, 0.89, 0.84, 1.55, 0.92],
  ];
  fingerData.forEach((f, i) => capsuleBetween(`finger ${i + 1}`, f.slice(0, 3), f.slice(3), 0.065, softYellow, 10));

  // Broad, splayed feet and three toes on each side complete the low, heavy stance.
  const leftFoot = ellipsoid('left foot', [-0.70, 0.35, 0.20], [0.56, 0.23, 0.42], softYellow, 28);
  leftFoot.rotation.z = 0.16;
  const rightFoot = ellipsoid('right foot', [0.70, 0.34, 0.20], [0.56, 0.23, 0.42], softYellow, 28);
  rightFoot.rotation.z = -0.16;
  const toes = [
    [-1.10, 0.27, 0.38, -1.25, 0.20, 0.51], [-0.92, 0.22, 0.49, -1.01, 0.12, 0.61],
    [-0.72, 0.21, 0.52, -0.73, 0.10, 0.64], [1.10, 0.27, 0.38, 1.25, 0.20, 0.51],
    [0.92, 0.22, 0.49, 1.01, 0.12, 0.61], [0.72, 0.21, 0.52, 0.73, 0.10, 0.64],
  ];
  toes.forEach((t, i) => capsuleBetween(`toe ${i + 1}`, t.slice(0, 3), t.slice(3), 0.075, softYellow, 10));

  return root;
}
