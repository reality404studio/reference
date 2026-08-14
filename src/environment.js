import * as THREE from 'three';

export const VIEWPORT = Object.freeze({ width: 900, height: 600 });
export const TARGET_HEIGHT = 4;
export const GROUND_LEVEL = 0;
export const CAMERA_FOV = 35;
export const CAMERA_ELEVATION_DEGREES = 12;
export const CAMERA_TARGET = new THREE.Vector3(0, TARGET_HEIGHT / 2, 0);

export const CAPTURE_VIEWS = Object.freeze({
  front: 0,
  right: 90,
  back: 180,
  left: 270,
  'three-quarter': 45,
});

const EPSILON = 1e-7;

export function assertValidModel(model) {
  if (!(model instanceof THREE.Object3D)) {
    const received = model === null ? 'null' : typeof model;
    throw new TypeError(
      `createModel(THREE) must return a THREE.Object3D; received ${received}.`,
    );
  }
}

function assertUsableBox(box) {
  if (box.isEmpty()) {
    throw new Error('The submitted model has no measurable geometry (empty bounding box).');
  }

  const values = [...box.min.toArray(), ...box.max.toArray()];
  if (!values.every(Number.isFinite)) {
    throw new Error('The submitted model bounding box contains non-finite values.');
  }

  const height = box.max.y - box.min.y;
  if (height <= EPSILON) {
    throw new Error('The submitted model has zero height and cannot be normalized.');
  }
}

export function normalizeModel(model, targetHeight = TARGET_HEIGHT) {
  assertValidModel(model);
  model.updateWorldMatrix(true, true);

  const originalBox = new THREE.Box3().setFromObject(model, true);
  assertUsableBox(originalBox);

  const originalSize = originalBox.getSize(new THREE.Vector3());
  const originalCenter = originalBox.getCenter(new THREE.Vector3());
  const uniformScale = targetHeight / originalSize.y;

  const normalizedRoot = new THREE.Group();
  normalizedRoot.name = 'benchmark-normalized-model';
  normalizedRoot.scale.setScalar(uniformScale);
  normalizedRoot.position.set(
    -originalCenter.x * uniformScale,
    GROUND_LEVEL - originalBox.min.y * uniformScale,
    -originalCenter.z * uniformScale,
  );
  normalizedRoot.add(model);
  normalizedRoot.updateWorldMatrix(true, true);

  const normalizedBox = new THREE.Box3().setFromObject(normalizedRoot, true);
  assertUsableBox(normalizedBox);

  return {
    root: normalizedRoot,
    originalBox,
    normalizedBox,
    uniformScale,
  };
}

export function createEnvironment(container) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x171b1d);

  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    alpha: false,
    preserveDrawingBuffer: true,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(1);
  renderer.setSize(VIEWPORT.width, VIEWPORT.height, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.shadowMap.enabled = false;
  renderer.domElement.width = VIEWPORT.width;
  renderer.domElement.height = VIEWPORT.height;
  renderer.domElement.setAttribute('aria-label', 'Rendered submission');
  container.append(renderer.domElement);

  const camera = new THREE.PerspectiveCamera(
    CAMERA_FOV,
    VIEWPORT.width / VIEWPORT.height,
    0.01,
    1000,
  );

  const hemisphere = new THREE.HemisphereLight(0xe8f0f4, 0x4a4540, 1.45);
  const key = new THREE.DirectionalLight(0xffffff, 2.25);
  key.position.set(5, 8, 7);
  const fill = new THREE.DirectionalLight(0xb8d5ff, 0.85);
  fill.position.set(-6, 3, -5);
  scene.add(hemisphere, key, fill);

  return { scene, renderer, camera };
}

export function computeCameraDistance(normalizedBox, camera) {
  const sphere = normalizedBox.getBoundingSphere(new THREE.Sphere());
  if (!Number.isFinite(sphere.radius) || sphere.radius <= EPSILON) {
    throw new Error('The normalized model has an unusable bounding sphere.');
  }

  const verticalFov = THREE.MathUtils.degToRad(camera.fov);
  const horizontalFov = 2 * Math.atan(Math.tan(verticalFov / 2) * camera.aspect);
  const limitingFov = Math.min(verticalFov, horizontalFov);
  return (sphere.radius / Math.sin(limitingFov / 2)) * 1.12;
}

export function setCameraView(camera, azimuthDegrees, distance) {
  const azimuth = THREE.MathUtils.degToRad(azimuthDegrees);
  const elevation = THREE.MathUtils.degToRad(CAMERA_ELEVATION_DEGREES);
  const horizontalDistance = distance * Math.cos(elevation);

  camera.position.set(
    Math.sin(azimuth) * horizontalDistance,
    CAMERA_TARGET.y + Math.sin(elevation) * distance,
    Math.cos(azimuth) * horizontalDistance,
  );
  camera.near = Math.max(0.01, distance / 1000);
  camera.far = Math.max(100, distance * 10);
  camera.updateProjectionMatrix();
  camera.lookAt(CAMERA_TARGET);
  camera.updateMatrixWorld();
}

function triangleCountForGeometry(geometry) {
  if (!(geometry instanceof THREE.BufferGeometry)) return 0;
  if (geometry.index) return Math.floor(geometry.index.count / 3);
  const positions = geometry.getAttribute('position');
  return positions ? Math.floor(positions.count / 3) : 0;
}

export function collectModelMetrics(modelRoot, normalizedBox, drawCalls = 0) {
  const geometries = new Set();
  const materials = new Set();
  let objectCount = 0;
  let triangleCount = 0;

  modelRoot.traverse((object) => {
    objectCount += 1;
    if (object.geometry) geometries.add(object.geometry);

    if (object.material) {
      const objectMaterials = Array.isArray(object.material)
        ? object.material
        : [object.material];
      for (const material of objectMaterials) materials.add(material);
    }

    if (object.isMesh && object.geometry) {
      const instances = object.isInstancedMesh ? object.count : 1;
      triangleCount += triangleCountForGeometry(object.geometry) * instances;
    }
  });

  const size = normalizedBox.getSize(new THREE.Vector3());
  return {
    triangleCount,
    drawCallCount: drawCalls,
    objectCount,
    geometryCount: geometries.size,
    materialCount: materials.size,
    boundingBoxDimensions: {
      x: Number(size.x.toFixed(6)),
      y: Number(size.y.toFixed(6)),
      z: Number(size.z.toFixed(6)),
    },
  };
}
