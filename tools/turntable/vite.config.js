import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));

// `three` is aliased to this project's own copy so that the benchmark's
// environment.js (served from a read-only run directory through /@fs/) and this
// project's turntable.js share ONE THREE instance. Without this the harness
// `instanceof THREE.Object3D` guard in normalizeModel() would reject the model.
const threeModule = path.join(root, 'node_modules', 'three', 'build', 'three.module.js');

// Run directories are wherever the runs root says they are, so the set of
// readable paths cannot be hardcoded here. scripts/render.js resolves them and
// passes exactly those directories through TURNTABLE_FS_ALLOW. Running `vite`
// by hand without that variable serves this directory only.
const allowedRunDirs = (process.env.TURNTABLE_FS_ALLOW ?? '')
  .split(path.delimiter)
  .filter(Boolean)
  .map((entry) => path.resolve(entry));

export default {
  root,
  appType: 'mpa',
  resolve: {
    alias: [{ find: /^three$/, replacement: threeModule }],
    dedupe: ['three'],
  },
  server: {
    fs: {
      strict: true,
      // Read-only access to the resolved benchmark run directories.
      allow: [root, ...allowedRunDirs],
    },
  },
};
