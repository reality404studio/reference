import * as THREE from 'three';
import { normalizeModel, TARGET_HEIGHT } from '../src/environment.js';

const cases = [
  { name: 'very small', size: [0.002, 0.004, 0.003], offset: [0, 0, 0] },
  { name: 'very large', size: [20_000, 40_000, 30_000], offset: [0, 0, 0] },
  { name: 'offset', size: [2, 8, 3], offset: [10_000, -700, 42] },
];

for (const testCase of cases) {
  const model = new THREE.Group();
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(...testCase.size));
  mesh.position.set(...testCase.offset);
  model.add(mesh);

  const { normalizedBox } = normalizeModel(model);
  const size = normalizedBox.getSize(new THREE.Vector3());
  const center = normalizedBox.getCenter(new THREE.Vector3());
  const tolerance = 1e-5;

  if (Math.abs(size.y - TARGET_HEIGHT) > tolerance) {
    throw new Error(`${testCase.name}: expected height ${TARGET_HEIGHT}, got ${size.y}`);
  }
  if (Math.abs(center.x) > tolerance || Math.abs(center.z) > tolerance) {
    throw new Error(`${testCase.name}: model was not horizontally centered`);
  }
  if (Math.abs(normalizedBox.min.y) > tolerance) {
    throw new Error(`${testCase.name}: model bottom was not placed on the ground`);
  }
  console.log(`✓ ${testCase.name}`);
}
