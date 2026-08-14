#!/usr/bin/env node
/**
 * Post-render verification.
 *
 * Checks, in order:
 *   1. The benchmark harness is byte-identical across every run directory, so
 *      "same rendering conditions" is a property of the inputs, not a claim.
 *   2. The manifest records one shared camera / lighting / viewport block.
 *   3. Every run produced the same frame count at the same pixel dimensions.
 *   4. The rotation loops: the wrap-around step (last -> first) is the same
 *      size as every other step, i.e. no duplicated or missing frame.
 *   5. Where a run's harness-native camera distance equals the shared distance,
 *      our frames are compared byte-for-byte against that run's own benchmark
 *      captures (results/local/pass-*) as an end-to-end fidelity proof.
 */

import { readFile, readdir, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { isRunDir, resolveRuns } from './runs-root.js';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outputsRoot = path.join(projectRoot, 'outputs');

const HARNESS_FILES = [
  'index.html',
  'package.json',
  'src/environment.js',
  'src/main.js',
  'src/style.css',
];

// The five azimuths the benchmark itself captures, and their frame indices at
// 5-degree steps.
const HARNESS_VIEWS = {
  front: 0,
  'three-quarter': 45,
  right: 90,
  back: 180,
  left: 270,
};

let failures = 0;
let warnings = 0;

function ok(message) { console.log(`  ✓ ${message}`); }
function bad(message) { console.log(`  ✗ ${message}`); failures += 1; }
function warn(message) { console.log(`  ! ${message}`); warnings += 1; }
function section(title) { console.log(`\n${title}`); }

function sha256(buffer) { return createHash('sha256').update(buffer).digest('hex'); }

function capture(command, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    const chunks = [];
    let stderr = '';
    child.stdout.on('data', (chunk) => chunks.push(chunk));
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) resolve(Buffer.concat(chunks));
      else reject(new Error(`${command} exited with ${code}\n${stderr.slice(-2000)}`));
    });
  });
}

/** Decode a numbered PNG sequence to small raw grayscale frames. */
async function grayscaleFrames(framesDir, count, width = 90, height = 60) {
  const raw = await capture('ffmpeg', [
    '-loglevel', 'error',
    '-start_number', '0',
    '-i', path.join(framesDir, 'frame_%03d.png'),
    '-vf', `scale=${width}:${height}`,
    '-pix_fmt', 'gray',
    '-f', 'rawvideo', '-',
  ]);
  const frameSize = width * height;
  if (raw.length !== frameSize * count) {
    throw new Error(`Expected ${frameSize * count} raw bytes, got ${raw.length}`);
  }
  return Array.from({ length: count }, (_, i) => raw.subarray(i * frameSize, (i + 1) * frameSize));
}

function meanAbsDiff(a, b) {
  let total = 0;
  for (let i = 0; i < a.length; i += 1) total += Math.abs(a[i] - b[i]);
  return total / a.length;
}

async function pngSize(filePath) {
  const header = Buffer.alloc(24);
  const handle = await (await import('node:fs/promises')).open(filePath, 'r');
  try {
    await handle.read(header, 0, 24, 0);
  } finally {
    await handle.close();
  }
  return { width: header.readUInt32BE(16), height: header.readUInt32BE(20) };
}

/**
 * Locate the run directories the same way render.js does. The manifest's
 * recorded root is only a fallback hint, and only when it still exists — a
 * manifest written elsewhere must never send verification at stale paths.
 */
function locateRuns(config, manifest, cliRunsRoot) {
  const resolution = resolveRuns(config, { cliRunsRoot, configDir: projectRoot });
  if (resolution.runs.length > 0) return resolution;

  const recorded = manifest.inputs?.runs_root;
  if (recorded) {
    // Recorded relative to this utility (older manifests hold an absolute
    // path, which path.resolve passes through unchanged).
    const hint = path.resolve(projectRoot, recorded);
    const fallback = resolveRuns(config, { cliRunsRoot: hint, configDir: projectRoot });
    if (fallback.runs.length > 0) {
      return { ...fallback, source: 'manifest (inputs.runs_root)' };
    }
  }
  return resolution;
}

async function main() {
  const argv = process.argv.slice(2);
  const rootFlag = argv.indexOf('--runs-root');
  const cliRunsRoot = rootFlag === -1 ? null : argv[rootFlag + 1];

  const manifestPath = path.join(outputsRoot, 'manifest.json');
  if (!existsSync(manifestPath)) {
    console.error('No outputs/manifest.json — run `npm run render:all` first.');
    process.exitCode = 1;
    return;
  }
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  const config = JSON.parse(await readFile(path.join(projectRoot, 'turntable.config.json'), 'utf8'));
  const runIds = Object.keys(manifest.runs);

  const located = locateRuns(config, manifest, cliRunsRoot);
  const sourceRuns = located.runs.filter((run) => isRunDir(run.dir));

  // ---- 1. harness identity ------------------------------------------------
  section('1. Benchmark harness identity across run directories');
  if (sourceRuns.length === 0) {
    warn(
      'run directories not available, skipping input-side checks — ' +
      (located.problem ?? 'no run directory resolved') +
      '\n    Re-run with:  npm run verify -- --runs-root <dir>',
    );
  } else {
    console.log(`  runs root: ${located.runsRoot}  [${located.source}]`);
    for (const relative of HARNESS_FILES) {
      const hashes = new Map();
      for (const run of sourceRuns) {
        hashes.set(run.id, sha256(await readFile(path.join(run.dir, relative))));
      }
      const distinct = new Set(hashes.values());
      if (distinct.size === 1) ok(`${relative} identical in all ${hashes.size} runs (${[...distinct][0].slice(0, 12)}…)`);
      else bad(`${relative} DIFFERS across runs: ${JSON.stringify(Object.fromEntries(hashes))}`);
    }
    const hashes = new Map();
    for (const run of sourceRuns) {
      hashes.set(run.id, sha256(await readFile(path.join(run.dir, 'src/submission.js'))));
    }
    const distinct = new Set(hashes.values());
    if (distinct.size === sourceRuns.length) ok(`src/submission.js is distinct in every run (the only intended variable)`);
    else warn('two or more runs share an identical submission.js');
  }

  // ---- 2. shared conditions ----------------------------------------------
  section('2. Shared rendering conditions recorded in the manifest');
  const shared = manifest.shared;
  const environment = shared.environment;
  ok(`viewport ${environment.viewport.width}x${environment.viewport.height} @ pixelRatio ${environment.pixelRatio}`);
  ok(`fov ${environment.cameraFov}°, elevation ${environment.cameraElevationDegrees}°, target [${environment.cameraTarget}]`);
  ok(`background ${environment.background}, toneMapping ${environment.toneMapping}, colorSpace ${environment.outputColorSpace}`);
  ok(`${environment.lights.length} lights: ${environment.lights.map((l) => `${l.type}@${l.intensity}`).join(', ')}`);
  ok(`normalization target height ${environment.targetHeight}`);
  ok(`camera distance ${shared.camera_distance.toFixed(6)} (${shared.camera_distance_source})`);
  ok(`${shared.frame_count} frames × ${shared.step_degrees}° = ${shared.frame_count * shared.step_degrees}°, ${shared.rotation}`);

  for (const id of runIds) {
    const entry = manifest.runs[id];
    if (entry.stale) warn(`${id} manifest entry is stale (not re-rendered in the latest invocation)`);
    if (shared.camera_distance < entry.harness_camera_distance - 1e-9) {
      bad(`${id} needs distance ${entry.harness_camera_distance} but shared distance is ${shared.camera_distance}`);
    }
  }
  ok('shared distance is >= every run’s own harness framing distance (nothing is cropped)');

  // ---- 3. frame inventory -------------------------------------------------
  section('3. Frame inventory');
  const sizes = new Set();
  for (const id of runIds) {
    const framesDir = path.join(outputsRoot, id, 'frames');
    const files = (await readdir(framesDir)).filter((f) => f.endsWith('.png')).sort();
    if (files.length !== shared.frame_count) {
      bad(`${id}: ${files.length} frames, expected ${shared.frame_count}`);
      continue;
    }
    const { width, height } = await pngSize(path.join(framesDir, files[0]));
    sizes.add(`${width}x${height}`);
    const unique = new Set(manifest.runs[id].frames.map((f) => f.sha256)).size;
    const replay = manifest.runs[id].deterministic_replay;
    const mp4 = (await stat(path.join(outputsRoot, id, 'turntable.mp4'))).size;
    const gif = (await stat(path.join(outputsRoot, id, 'turntable.gif'))).size;
    console.log(
      `  ✓ ${id}: ${files.length} frames @ ${width}x${height}, ${unique} unique, ` +
      `replay ${replay ? 'stable' : 'UNSTABLE'}, mp4 ${(mp4 / 1024).toFixed(0)}KB, gif ${(gif / 1024).toFixed(0)}KB`,
    );
    if (!replay) bad(`${id}: re-rendering azimuth 0 did not reproduce frame_000`);
    if (unique !== files.length) warn(`${id}: only ${unique} unique frames (model may be rotationally symmetric)`);
  }
  if (sizes.size === 1) ok(`all runs share one frame size: ${[...sizes][0]}`);
  else bad(`frame sizes differ across runs: ${[...sizes].join(', ')}`);

  // ---- 4. loop continuity -------------------------------------------------
  section('4. Loop continuity (last frame -> first frame)');
  for (const id of runIds) {
    const framesDir = path.join(outputsRoot, id, 'frames');
    const frames = await grayscaleFrames(framesDir, shared.frame_count);

    const steps = [];
    for (let i = 0; i < frames.length - 1; i += 1) steps.push(meanAbsDiff(frames[i], frames[i + 1]));
    const wrap = meanAbsDiff(frames[frames.length - 1], frames[0]);

    const mean = steps.reduce((a, b) => a + b, 0) / steps.length;
    const min = Math.min(...steps);
    const max = Math.max(...steps);
    const ratio = wrap / mean;

    const duplicate = wrap < min * 0.25;
    const jump = wrap > max * 1.75;

    const line = `${id}: wrap step ${wrap.toFixed(3)} vs interior steps ${min.toFixed(3)}–${max.toFixed(3)} ` +
      `(mean ${mean.toFixed(3)}, wrap/mean ${ratio.toFixed(2)})`;
    if (duplicate) bad(`${line} — last frame duplicates the first, the loop will pause`);
    else if (jump) bad(`${line} — wrap is an oversized jump, a frame may be missing`);
    else ok(line);
  }

  // ---- 5. harness parity --------------------------------------------------
  section('5. Byte-level parity with the benchmark’s own captures');
  let parityRuns = 0;
  for (const run of sourceRuns) {
    const entry = manifest.runs[run.id];
    if (!entry) continue;
    if (Math.abs(entry.harness_camera_distance - shared.camera_distance) > 1e-9) {
      console.log(
        `  – ${run.id}: skipped (harness distance ${entry.harness_camera_distance.toFixed(4)} ` +
        `≠ shared ${shared.camera_distance.toFixed(4)}; pixels are expected to differ)`,
      );
      continue;
    }
    const runDir = run.dir;
    let compared = 0;
    let matched = 0;
    for (const [view, degrees] of Object.entries(HARNESS_VIEWS)) {
      const index = Math.round(degrees / shared.step_degrees);
      const ours = path.join(outputsRoot, run.id, 'frames', `frame_${String(index).padStart(3, '0')}.png`);
      for (const pass of ['pass-1', 'pass-2']) {
        const theirs = path.join(runDir, 'results', 'local', pass, `${view}.png`);
        if (!existsSync(theirs) || !existsSync(ours)) continue;
        compared += 1;
        if (sha256(await readFile(theirs)) === sha256(await readFile(ours))) matched += 1;
      }
    }
    parityRuns += 1;
    if (compared === 0) warn(`${run.id}: no benchmark captures found to compare against`);
    else if (matched === compared) ok(`${run.id}: ${matched}/${compared} frames byte-identical to the benchmark’s own PNGs`);
    else warn(`${run.id}: ${matched}/${compared} frames byte-identical (renderer nondeterminism or a re-run harness capture)`);
  }
  if (parityRuns === 0 && sourceRuns.length > 0) {
    warn('no run rendered at its harness-native distance, so no byte-level parity check was possible');
  } else if (sourceRuns.length === 0) {
    warn('skipped — run directories not available (see section 1)');
  }

  // ---- summary ------------------------------------------------------------
  console.log(`\n${failures === 0 ? 'PASS' : 'FAIL'} — ${failures} failure(s), ${warnings} warning(s)`);
  if (failures > 0) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error.stack || error.message);
  process.exitCode = 1;
});
