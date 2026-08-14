import * as THREE from 'three';

/**
 * Turntable capture surface.
 *
 * This module deliberately owns as little rendering policy as possible. The
 * renderer, scene background, lights, camera, FOV, elevation, normalization and
 * camera-distance formula all come from the benchmark run's own
 * `src/environment.js`, loaded read-only over Vite's /@fs/ bridge. The only
 * thing added here is the azimuth sweep, and the ability to override the camera
 * distance with a single value shared by every run.
 */

const params = new URLSearchParams(window.location.search);
const runDir = params.get('run');

window.__TURNTABLE_READY__ = false;
window.__TURNTABLE_ERROR__ = null;

function fail(error) {
  const message = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  window.__TURNTABLE_ERROR__ = message;
  console.error(error);
}

async function boot() {
  if (!runDir || !runDir.startsWith('/')) {
    throw new Error('Missing ?run=<absolute run directory> query parameter.');
  }

  // Read-only imports straight out of the benchmark run directory.
  const environment = await import(/* @vite-ignore */ `/@fs${runDir}/src/environment.js`);
  const submission = await import(/* @vite-ignore */ `/@fs${runDir}/src/submission.js`);

  const {
    CAMERA_ELEVATION_DEGREES,
    CAMERA_FOV,
    CAMERA_TARGET,
    CAPTURE_VIEWS,
    TARGET_HEIGHT,
    VIEWPORT,
    collectModelMetrics,
    computeCameraDistance,
    createEnvironment,
    normalizeModel,
    setCameraView,
  } = environment;

  const container = document.querySelector('#viewport');
  const { scene, renderer, camera } = createEnvironment(container);

  const model = submission.createModel(THREE);
  const normalization = normalizeModel(model);
  scene.add(normalization.root);

  // The harness' own per-model framing distance. Kept for reporting; the actual
  // render distance is set by the driver to one value shared across all runs.
  const autoDistance = computeCameraDistance(normalization.normalizedBox, camera);
  const sphere = normalization.normalizedBox.getBoundingSphere(new THREE.Sphere());

  let distance = autoDistance;

  function renderAzimuth(azimuthDegrees) {
    setCameraView(camera, azimuthDegrees, distance);
    renderer.info.reset();
    renderer.render(scene, camera);
  }

  window.__TURNTABLE__ = {
    /** Everything the driver needs to pick and audit a shared camera. */
    measurements() {
      const box = normalization.normalizedBox;
      return {
        autoDistance,
        boundingSphere: {
          center: sphere.center.toArray(),
          radius: sphere.radius,
        },
        normalizedBox: {
          min: box.min.toArray(),
          max: box.max.toArray(),
          size: box.getSize(new THREE.Vector3()).toArray(),
        },
        uniformScale: normalization.uniformScale,
        environment: {
          viewport: { width: VIEWPORT.width, height: VIEWPORT.height },
          cameraFov: CAMERA_FOV,
          cameraElevationDegrees: CAMERA_ELEVATION_DEGREES,
          cameraTarget: CAMERA_TARGET.toArray(),
          targetHeight: TARGET_HEIGHT,
          captureViews: { ...CAPTURE_VIEWS },
          background: `#${scene.background.getHexString()}`,
          toneMapping: renderer.toneMapping,
          outputColorSpace: renderer.outputColorSpace,
          pixelRatio: renderer.getPixelRatio(),
          lights: scene.children
            .filter((child) => child.isLight)
            .map((light) => ({
              type: light.type,
              color: `#${light.color.getHexString()}`,
              groundColor: light.groundColor ? `#${light.groundColor.getHexString()}` : null,
              intensity: light.intensity,
              position: light.position.toArray(),
            })),
        },
        drawingBuffer: {
          width: renderer.domElement.width,
          height: renderer.domElement.height,
        },
      };
    },

    setDistance(value) {
      if (!Number.isFinite(value) || value <= 0) {
        throw new Error(`Invalid shared camera distance: ${value}`);
      }
      distance = value;
    },

    renderAzimuth,

    metrics() {
      return collectModelMetrics(
        model,
        normalization.normalizedBox,
        renderer.info.render.calls,
      );
    },
  };

  renderAzimuth(0);
  window.__TURNTABLE_READY__ = true;
  document.body.dataset.ready = 'true';
}

boot().catch(fail);
