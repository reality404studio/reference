export function createModel(THREE) {
  const root = new THREE.Group();
  const geometry = new THREE.BoxGeometry(2, 3, 1.5);
  const material = new THREE.MeshStandardMaterial({
    color: 0x7fa4a8,
    roughness: 0.72,
    metalness: 0.05,
  });
  const cube = new THREE.Mesh(geometry, material);

  // Deliberately offset: the harness will center and ground it.
  cube.position.set(12, -4, 7);
  root.add(cube);

  return root;
}
