export function createModel(THREE) {
  const root = new THREE.Group();

  // ==========================================
  // COLOR PALETTE (Ken Sugimori 1996 Watercolor)
  // ==========================================
  const COLORS = {
    bodyYellow: new THREE.Color(0xfcd638),      // Warm golden Pikachu yellow
    bodyBrightYellow: new THREE.Color(0xffeb5c),// Bright watercolor yellow
    bodyShadow: new THREE.Color(0xd49616),      // Warm amber-gold watercolor shadow
    bellyCream: new THREE.Color(0xfffbe6),      // Soft cream/white belly & chest wash
    foreheadWhite: new THREE.Color(0xfffef6),   // Forehead watercolor highlight
    cheekRed: new THREE.Color(0xdc241c),        // Saturated cherry/crimson cheek red
    earBlack: new THREE.Color(0x141316),        // Deep charcoal ear tip
    eyeBlack: new THREE.Color(0x0c0c0f),        // Glossy black eye
    eyeHighlight: new THREE.Color(0xffffff),    // Pure white catchlight
    noseBlack: new THREE.Color(0x141316),       // Nose black
    mouthDark: new THREE.Color(0x26140f),       // Mouth line dark brown
    stripeBrown: new THREE.Color(0x6e2f0e),     // Warm chocolate back stripe
    tailBrown: new THREE.Color(0x6e2f0e),       // Tail base brown
    tailHighlight: new THREE.Color(0xfffcf0),   // Tail tip watercolor white
    clawWhite: new THREE.Color(0xfffbf0),       // Tiny claw tips
  };

  // Materials
  const bodyMaterial = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.58,
    metalness: 0.02,
  });

  const cheekMaterial = new THREE.MeshStandardMaterial({
    color: COLORS.cheekRed,
    roughness: 0.48,
    metalness: 0.02,
  });

  const eyeMaterial = new THREE.MeshStandardMaterial({
    color: COLORS.eyeBlack,
    roughness: 0.06,
    metalness: 0.05,
  });

  const eyeHighlightMaterial = new THREE.MeshBasicMaterial({
    color: COLORS.eyeHighlight,
  });

  const noseMaterial = new THREE.MeshStandardMaterial({
    color: COLORS.noseBlack,
    roughness: 0.40,
    metalness: 0.05,
  });

  const mouthMaterial = new THREE.MeshStandardMaterial({
    color: COLORS.mouthDark,
    roughness: 0.70,
    metalness: 0.02,
  });

  const limbMaterial = new THREE.MeshStandardMaterial({
    color: COLORS.bodyYellow,
    roughness: 0.58,
    metalness: 0.02,
  });

  const clawMaterial = new THREE.MeshStandardMaterial({
    color: COLORS.clawWhite,
    roughness: 0.40,
    metalness: 0.02,
  });

  const tailMaterial = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.58,
    metalness: 0.02,
    side: THREE.DoubleSide,
  });

  // ==========================================
  // 1. CHUBBY BODY & HEAD (Smooth Spline Mesh)
  // ==========================================
  const profileKnots = [
    { v: 0.00, r: 0.75 }, // Grounded sitting base
    { v: 0.15, r: 1.10 }, // Lower hips
    { v: 0.38, r: 1.25 }, // Maximum hip & belly width
    { v: 0.60, r: 1.10 }, // Waist / chest (plump, no pinch)
    { v: 0.76, r: 1.00 }, // Mid-face / cheeks
    { v: 0.90, r: 0.72 }, // Upper forehead
    { v: 0.98, r: 0.35 }, // Skull top dome
    { v: 1.00, r: 0.00 }, // Crown pole
  ];

  function evaluateProfileRadius(v) {
    if (v <= profileKnots[0].v) return profileKnots[0].r;
    if (v >= profileKnots[profileKnots.length - 1].v) return profileKnots[profileKnots.length - 1].r;

    let idx = 0;
    while (idx < profileKnots.length - 1 && profileKnots[idx + 1].v < v) {
      idx++;
    }

    const p0 = profileKnots[Math.max(0, idx - 1)];
    const p1 = profileKnots[idx];
    const p2 = profileKnots[idx + 1];
    const p3 = profileKnots[Math.min(profileKnots.length - 1, idx + 2)];

    const t = (v - p1.v) / (p2.v - p1.v);
    const t2 = t * t;
    const t3 = t2 * t;

    const r = 0.5 * (
      (2 * p1.r) +
      (-p0.r + p2.r) * t +
      (2 * p0.r - 5 * p1.r + 4 * p2.r - p3.r) * t2 +
      (-p0.r + 3 * p1.r - 3 * p2.r + p3.r) * t3
    );

    return Math.max(0, r);
  }

  const bodyRings = 96;
  const bodySlices = 96;
  const totalVertices = (bodyRings + 1) * (bodySlices + 1);
  const positions = new Float32Array(totalVertices * 3);
  const colors = new Float32Array(totalVertices * 3);
  const indices = [];

  const bodyTotalHeight = 2.65;

  let vIdx = 0;
  for (let ring = 0; ring <= bodyRings; ring++) {
    const v = ring / bodyRings; // 0 at bottom, 1 at top
    const y = v * bodyTotalHeight;
    const baseR = evaluateProfileRadius(v);

    // Spine posture S-curve
    const spineZ = Math.sin(v * Math.PI * 1.5) * 0.05 - v * 0.03;

    for (let slice = 0; slice <= bodySlices; slice++) {
      const u = slice / bodySlices;
      const theta = u * Math.PI * 2;

      const cosT = Math.cos(theta); // +1 at front, -1 at back
      const sinT = Math.sin(theta); // +1 at left, -1 at right

      let radX = baseR;
      let radZ = baseR;

      // 1. Belly forward bulge (+Z, v between 0.12 and 0.60)
      if (cosT > 0 && v >= 0.12 && v <= 0.60) {
        const bellyV = Math.sin(((v - 0.12) / 0.48) * Math.PI);
        const bellyAng = Math.pow(cosT, 1.4);
        radZ += bellyV * bellyAng * 0.24;
      }

      // 2. Chubby Cheeks lateral bulge on lower head (v between 0.62 and 0.88)
      if (v >= 0.62 && v <= 0.88) {
        const cheekV = Math.sin(((v - 0.62) / 0.26) * Math.PI);
        const cheekAng = Math.pow(Math.abs(sinT), 1.2) * Math.max(0, cosT + 0.35);
        radX += cheekV * cheekAng * 0.20;
        radZ += cheekV * Math.max(0, cosT) * 0.06;
      }

      // 3. Wide hips on lower body
      if (v >= 0.08 && v <= 0.45) {
        const hipV = Math.sin(((v - 0.08) / 0.37) * Math.PI);
        radX += hipV * Math.pow(Math.abs(sinT), 1.3) * 0.10;
      }

      let vx = sinT * radX;
      let vz = spineZ + cosT * radZ;
      let vy = y;

      // Flatten sitting bottom slightly
      if (vy < 0.10) {
        vy = 0.10 * Math.pow(vy / 0.10, 1.6);
      }

      positions[vIdx * 3] = vx;
      positions[vIdx * 3 + 1] = vy;
      positions[vIdx * 3 + 2] = vz;

      // ==========================================
      // VERTEX COLORS (Sugimori Watercolor Shading)
      // ==========================================
      const vCol = COLORS.bodyYellow.clone();

      // 1. Pale cream wash on belly, chest & chin (+Z front, v in [0.14, 0.82])
      if (cosT > 0.05 && v >= 0.14 && v <= 0.82) {
        const normX = Math.abs(vx) / 0.90;
        const normY = Math.abs(v - 0.44) / 0.32;
        const bellyDist = Math.sqrt(normX * normX + normY * normY);
        if (bellyDist < 1.0) {
          const creamStrength = Math.pow(1.0 - bellyDist, 1.2) * cosT;
          vCol.lerp(COLORS.bellyCream, Math.min(1.0, creamStrength * 0.88));
        }
      }

      // 2. Forehead watercolor highlight (v in [0.80, 0.98], cosT > 0.2)
      if (cosT > 0.2 && v >= 0.80 && v <= 0.98) {
        const headHl = ((v - 0.80) / 0.18) * cosT;
        vCol.lerp(COLORS.foreheadWhite, Math.min(0.55, headHl * 0.65));
      }

      // 3. Two Chocolate Back Stripes (ONLY on -Z back side, wrapping onto flanks)
      if (cosT < -0.05 && v >= 0.36 && v <= 0.82) {
        const backAngle = Math.abs(Math.atan2(vx, -vz)); // 0 at spine center
        if (backAngle < 1.55) {
          const stripeFade = Math.cos((backAngle / 1.55) * (Math.PI * 0.5));

          // Upper stripe: center v ~ 0.70 (Y ~ 1.85)
          const s1Dist = Math.abs(v - 0.70) / 0.040;
          if (s1Dist < 1.0) {
            const s1Strength = Math.pow(1.0 - s1Dist, 1.2) * stripeFade;
            vCol.lerp(COLORS.stripeBrown, Math.min(1.0, s1Strength * 1.9));
          }

          // Lower stripe: center v ~ 0.50 (Y ~ 1.32)
          const s2Dist = Math.abs(v - 0.50) / 0.040;
          if (s2Dist < 1.0) {
            const s2Strength = Math.pow(1.0 - s2Dist, 1.2) * stripeFade;
            vCol.lerp(COLORS.stripeBrown, Math.min(1.0, s2Strength * 1.9));
          }
        }
      }

      // 4. Underbody warm shadow
      if (v < 0.18) {
        vCol.lerp(COLORS.bodyShadow, ((0.18 - v) / 0.18) * 0.50);
      }

      colors[vIdx * 3] = vCol.r;
      colors[vIdx * 3 + 1] = vCol.g;
      colors[vIdx * 3 + 2] = vCol.b;

      vIdx++;
    }
  }

  // Grid indices (Counter-Clockwise / Outward Facing)
  for (let ring = 0; ring < bodyRings; ring++) {
    for (let slice = 0; slice < bodySlices; slice++) {
      const a = ring * (bodySlices + 1) + slice;
      const b = (ring + 1) * (bodySlices + 1) + slice;
      const c = (ring + 1) * (bodySlices + 1) + (slice + 1);
      const d = ring * (bodySlices + 1) + (slice + 1);

      indices.push(a, d, c);
      indices.push(a, c, b);
    }
  }

  const bodyGeo = new THREE.BufferGeometry();
  bodyGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  bodyGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  bodyGeo.setIndex(indices);
  bodyGeo.computeVertexNormals();

  const bodyMesh = new THREE.Mesh(bodyGeo, bodyMaterial);
  root.add(bodyMesh);

  // ==========================================
  // 2. EARS (Pointed Ears with Black Tips)
  // ==========================================
  function createEar(isRight) {
    const earGroup = new THREE.Group();
    const sign = isRight ? -1 : 1;

    const earLength = 1.55;
    const earGeo = new THREE.CylinderGeometry(0.015, 0.22, earLength, 32, 36);
    earGeo.translate(0, earLength / 2, 0);

    const pos = earGeo.attributes.position;
    const colors = new Float32Array(pos.count * 3);

    for (let i = 0; i < pos.count; i++) {
      let ex = pos.getX(i);
      let ey = pos.getY(i);
      let ez = pos.getZ(i);

      const t = ey / earLength; // 0 at base, 1 at tip

      // Flatten depth for leaf-like ear cross-section
      ez *= 0.60;

      // Chubby middle bulge (t ~ 0.35)
      const bulge = Math.sin(t * Math.PI) * 0.40;
      ex *= (1.0 + bulge);
      ez *= (1.0 + bulge);

      // Graceful curve: bends outward and slightly back
      ex += sign * (t * t * 0.20);
      ez -= (t * t * 0.14);

      pos.setXYZ(i, ex, ey, ez);

      // Vertex color: Yellow base, black tip on outer 35%
      const c = COLORS.bodyYellow.clone();
      if (t > 0.63) {
        const blackFactor = Math.min(1.0, (t - 0.63) / 0.09);
        c.lerp(COLORS.earBlack, Math.pow(blackFactor, 1.2));
      }
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;
    }

    earGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    earGeo.computeVertexNormals();

    const earMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.58,
      metalness: 0.02,
    });

    const earMesh = new THREE.Mesh(earGeo, earMat);
    earGroup.add(earMesh);

    // Position on upper skull
    earGroup.position.set(sign * 0.46, 2.38, 0.02);

    if (isRight) {
      // Right ear (viewer's left): angles outwards to the right and back
      earGroup.rotation.z = 0.74;
      earGroup.rotation.x = -0.32;
      earGroup.rotation.y = 0.16;
    } else {
      // Left ear (viewer's right): angles outwards to the left and back
      earGroup.rotation.z = -0.72;
      earGroup.rotation.x = -0.48;
      earGroup.rotation.y = -0.16;
    }

    return earGroup;
  }

  root.add(createEar(true));  // Right ear
  root.add(createEar(false)); // Left ear

  // ==========================================
  // 3. CHEEK POUCHES (Iconic Crimson Circles)
  // ==========================================
  function createCheek(isRight) {
    const cheekGroup = new THREE.Group();
    const sign = isRight ? -1 : 1;

    // Curved circular disc/dome
    const cheekGeo = new THREE.SphereGeometry(0.26, 32, 16);
    cheekGeo.scale(0.95, 1.05, 0.40);
    const cheekMesh = new THREE.Mesh(cheekGeo, cheekMaterial);
    cheekGroup.add(cheekMesh);

    // Positioned right on the chubby cheek swell
    cheekGroup.position.set(sign * 0.88, 1.65, 0.72);
    cheekGroup.rotation.y = sign * 0.78;
    cheekGroup.rotation.x = -0.08;
    cheekGroup.rotation.z = sign * -0.10;

    return cheekGroup;
  }

  root.add(createCheek(true));
  root.add(createCheek(false));

  // ==========================================
  // 4. EYES & CATCHLIGHTS (Large expressive eyes)
  // ==========================================
  function createEye(isRight) {
    const eyeGroup = new THREE.Group();
    const sign = isRight ? -1 : 1;

    // Oval glossy black eye conforming to face curvature
    const eyeGeo = new THREE.SphereGeometry(0.21, 32, 24);
    eyeGeo.scale(0.86, 1.12, 0.46);
    const eyeMesh = new THREE.Mesh(eyeGeo, eyeMaterial);
    eyeGroup.add(eyeMesh);

    // Pure white glossy catchlight highlight on upper-inner quadrant
    const hlGeo = new THREE.SphereGeometry(0.078, 20, 16);
    hlGeo.scale(0.85, 0.85, 0.30);
    const hlMesh = new THREE.Mesh(hlGeo, eyeHighlightMaterial);

    // In Sugimori art, highlights are on the upper-left of each eye
    hlMesh.position.set(-0.048, 0.068, 0.085);
    eyeGroup.add(hlMesh);

    // Position on face (large, expressive, spaced apart)
    eyeGroup.position.set(sign * 0.46, 1.90, 0.95);
    eyeGroup.rotation.y = sign * 0.38;
    eyeGroup.rotation.x = -0.06;
    eyeGroup.rotation.z = sign * -0.06;

    return eyeGroup;
  }

  root.add(createEye(true));
  root.add(createEye(false));

  // ==========================================
  // 5. NOSE
  // ==========================================
  const noseGeo = new THREE.ConeGeometry(0.038, 0.048, 16);
  noseGeo.rotateX(Math.PI); // Inverted triangle
  noseGeo.scale(1.1, 0.7, 0.5);
  const noseMesh = new THREE.Mesh(noseGeo, noseMaterial);
  noseMesh.position.set(0, 1.76, 1.08);
  noseMesh.rotation.x = 0.28;
  root.add(noseMesh);

  // ==========================================
  // 6. MOUTH (Cat-like Wavy Smile)
  // ==========================================
  const mouthCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.18, 1.66, 1.04),
    new THREE.Vector3(-0.09, 1.59, 1.12),
    new THREE.Vector3(0.00, 1.61, 1.14),
    new THREE.Vector3(0.09, 1.59, 1.12),
    new THREE.Vector3(0.18, 1.66, 1.04),
  ]);
  const mouthGeo = new THREE.TubeGeometry(mouthCurve, 32, 0.018, 8, false);
  const mouthMesh = new THREE.Mesh(mouthGeo, mouthMaterial);
  root.add(mouthMesh);

  // ==========================================
  // 7. ARMS & TINY CLAWS
  // ==========================================
  function createArm(isRight) {
    const armGroup = new THREE.Group();
    const sign = isRight ? -1 : 1;

    // Shoulder to paw curve across belly
    const shoulder = new THREE.Vector3(sign * 0.58, 1.45, 1.08);
    const elbow = new THREE.Vector3(sign * 0.44, 1.30, 1.35);
    const pawPos = new THREE.Vector3(sign * 0.22, 1.15, 1.48);

    const armCurve = new THREE.CatmullRomCurve3([shoulder, elbow, pawPos]);
    const armGeo = new THREE.TubeGeometry(armCurve, 20, 0.12, 16, false);
    const armMesh = new THREE.Mesh(armGeo, limbMaterial);
    armGroup.add(armMesh);

    // Rounded paw cap
    const pawGeo = new THREE.SphereGeometry(0.12, 16, 12);
    pawGeo.scale(1.0, 0.85, 1.1);
    const pawMesh = new THREE.Mesh(pawGeo, limbMaterial);
    pawMesh.position.copy(pawPos);
    armGroup.add(pawMesh);

    // 3 Tiny pointed claws/fingers
    const clawGeo = new THREE.ConeGeometry(0.024, 0.065, 8);
    clawGeo.rotateX(Math.PI / 2);

    for (let c = -1; c <= 1; c++) {
      const claw = new THREE.Mesh(clawGeo, clawMaterial);
      claw.position.set(pawPos.x + c * 0.038, pawPos.y - 0.01, pawPos.z + 0.10);
      claw.rotation.y = c * 0.22 + (sign * -0.15);
      claw.rotation.x = 0.35;
      armGroup.add(claw);
    }

    return armGroup;
  }

  root.add(createArm(true));  // Right arm
  root.add(createArm(false)); // Left arm

  // ==========================================
  // 8. FEET & POINTED TOES
  // ==========================================
  function createFoot(isRight) {
    const footGroup = new THREE.Group();
    const sign = isRight ? -1 : 1;

    // Foot base: grounded oval
    const footGeo = new THREE.SphereGeometry(0.35, 28, 18);
    footGeo.scale(0.68, 0.35, 1.35);
    const footMesh = new THREE.Mesh(footGeo, limbMaterial);
    footMesh.position.set(0, 0.10, 0);
    footGroup.add(footMesh);

    // 3 distinct pointed little toes/claws on the ground
    const toeGeo = new THREE.ConeGeometry(0.048, 0.14, 12);
    toeGeo.rotateX(Math.PI / 2);

    for (let t = -1; t <= 1; t++) {
      const toe = new THREE.Mesh(toeGeo, limbMaterial);
      toe.position.set(t * 0.085, 0.055, 0.46);
      toe.rotation.y = t * 0.25;
      toe.rotation.x = 0.10;
      footGroup.add(toe);
    }

    // Position on ground at base of hips
    footGroup.position.set(sign * 0.68, 0.0, 0.55);
    footGroup.rotation.y = sign * 0.36; // splay outward
    footGroup.rotation.z = sign * 0.04;

    return footGroup;
  }

  root.add(createFoot(true));
  root.add(createFoot(false));

  // ==========================================
  // 9. TAIL (Ken Sugimori Lightning Bolt)
  // ==========================================
  function createLightningTail() {
    const tailGroup = new THREE.Group();

    // Polygon path accurately matching classic Gen 1 Pikachu lightning bolt
    const shape = new THREE.Shape();

    // Start at bottom attachment base (narrow)
    shape.moveTo(0.00, 0.00);
    shape.lineTo(0.18, 0.00);
    shape.lineTo(0.24, 0.42);
    shape.lineTo(0.55, 0.40);  // Step 1: Zag right
    shape.lineTo(0.18, 1.05);  // Step 2: Zig left
    shape.lineTo(0.52, 1.00);  // Step 2: Zag right
    shape.lineTo(0.08, 1.82);  // Step 3: Zig left
    shape.lineTo(0.48, 1.76);  // Step 3: Zag right into paddle

    // Top paddle blade (large, wide, notched lightning blade)
    shape.lineTo(1.15, 2.75);  // Top right outer corner
    shape.lineTo(0.35, 2.82);  // Top edge
    shape.lineTo(-0.48, 2.32); // Top left tip
    shape.lineTo(-0.12, 1.62); // Inner notch 3
    shape.lineTo(-0.42, 1.65);
    shape.lineTo(-0.08, 0.95); // Inner notch 2
    shape.lineTo(-0.32, 0.98);
    shape.lineTo(-0.05, 0.38); // Inner notch 1
    shape.lineTo(-0.20, 0.38);
    shape.closePath();

    const extrudeSettings = {
      depth: 0.07,
      bevelEnabled: true,
      bevelSegments: 3,
      steps: 1,
      bevelSize: 0.025,
      bevelThickness: 0.025,
    };

    const tailGeo = new THREE.ExtrudeGeometry(shape, extrudeSettings);
    // Move origin to attachment base
    tailGeo.translate(0, 0, -0.035);

    // Vertex colors: Chocolate brown base transitioning to bright yellow and white highlight tip
    const tPos = tailGeo.attributes.position;
    const tColors = new Float32Array(tPos.count * 3);
    const maxY = 2.82;

    for (let i = 0; i < tPos.count; i++) {
      const ty = tPos.getY(i);
      const normY = ty / maxY; // 0 at base, 1 at tip

      const col = COLORS.bodyYellow.clone();

      if (normY < 0.28) {
        // Brown base section
        const brownFactor = Math.max(0, 1.0 - normY / 0.28);
        col.lerp(COLORS.tailBrown, Math.pow(brownFactor, 0.85));
      } else if (normY > 0.78) {
        // Watercolor white highlight on top paddle tip (Sugimori style)
        const hlFactor = (normY - 0.78) / 0.22;
        col.lerp(COLORS.tailHighlight, hlFactor * 0.75);
      }

      tColors[i * 3] = col.r;
      tColors[i * 3 + 1] = col.g;
      tColors[i * 3 + 2] = col.b;
    }

    tailGeo.setAttribute('color', new THREE.BufferAttribute(tColors, 3));
    tailGeo.computeVertexNormals();

    const tailMesh = new THREE.Mesh(tailGeo, tailMaterial);
    tailGroup.add(tailMesh);

    // Position tail attached to lower back (-Z) and angled up & towards Pikachu's left (+X)
    tailGroup.position.set(0.12, 0.65, -0.80);
    tailGroup.rotation.y = 0.65;  // fan out to the right (+X side)
    tailGroup.rotation.z = -0.30; // angle upwards-right
    tailGroup.rotation.x = 0.15;  // tilt backward

    return tailGroup;
  }

  root.add(createLightningTail());

  return root;
}






