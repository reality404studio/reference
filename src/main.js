import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { createModel } from './submission.js';
import {
  CAMERA_TARGET,
  CAPTURE_VIEWS,
  collectModelMetrics,
  computeCameraDistance,
  createEnvironment,
  normalizeModel,
  setCameraView,
} from './environment.js';
import './style.css';

const isCaptureMode = new URLSearchParams(window.location.search).get('capture') === '1';
const submissionName = import.meta.env.VITE_RUN_ID || 'local';

if (isCaptureMode) document.body.classList.add('capture-mode');

window.__BENCHMARK_READY__ = false;
window.__BENCHMARK_ERROR__ = null;

function formatNumber(value) {
  return new Intl.NumberFormat('en-US').format(value);
}

function updateMetrics(metrics) {
  const dimensions = metrics.boundingBoxDimensions;
  document.querySelector('#submission-name').textContent = submissionName;
  document.querySelector('#bounds').textContent =
    `${dimensions.x.toFixed(2)} × ${dimensions.y.toFixed(2)} × ${dimensions.z.toFixed(2)}`;
  document.querySelector('#triangles').textContent = formatNumber(metrics.triangleCount);
  document.querySelector('#draw-calls').textContent = formatNumber(metrics.drawCallCount);
  document.querySelector('#objects').textContent = formatNumber(metrics.objectCount);
}

function showError(error) {
  const message = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  const panel = document.querySelector('#error');
  panel.textContent = message;
  panel.hidden = false;
  document.querySelector('#viewport').classList.add('has-error');
  window.__BENCHMARK_ERROR__ = message;
  console.error(error);
}

try {
  const container = document.querySelector('#viewport');
  const { scene, renderer, camera } = createEnvironment(container);
  const submittedModel = createModel(THREE);
  const normalization = normalizeModel(submittedModel);
  scene.add(normalization.root);

  const cameraDistance = computeCameraDistance(normalization.normalizedBox, camera);
  setCameraView(camera, CAPTURE_VIEWS.front, cameraDistance);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.copy(CAMERA_TARGET);
  controls.enableDamping = !isCaptureMode;
  controls.enabled = !isCaptureMode;
  controls.update();

  const render = () => {
    renderer.info.reset();
    renderer.render(scene, camera);
  };

  render();
  let metrics = collectModelMetrics(
    submittedModel,
    normalization.normalizedBox,
    renderer.info.render.calls,
  );
  updateMetrics(metrics);

  async function setView(name) {
    if (!(name in CAPTURE_VIEWS)) {
      throw new Error(`Unknown capture view: ${name}`);
    }
    setCameraView(camera, CAPTURE_VIEWS[name], cameraDistance);
    controls.target.copy(CAMERA_TARGET);
    controls.update();
    render();
    metrics = collectModelMetrics(
      submittedModel,
      normalization.normalizedBox,
      renderer.info.render.calls,
    );
    updateMetrics(metrics);
    await new Promise((resolve) => requestAnimationFrame(resolve));
    return metrics;
  }

  window.__BENCHMARK__ = {
    submissionName,
    metrics: () => ({ ...metrics }),
    setView,
    viewNames: Object.keys(CAPTURE_VIEWS),
  };

  if (!isCaptureMode) {
    const animate = () => {
      controls.update();
      renderer.render(scene, camera);
      requestAnimationFrame(animate);
    };
    requestAnimationFrame(animate);
  }

  requestAnimationFrame(() => {
    window.__BENCHMARK_READY__ = true;
    document.body.dataset.ready = 'true';
  });
} catch (error) {
  showError(error);
}
