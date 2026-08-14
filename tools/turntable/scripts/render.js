#!/usr/bin/env node
/**
 * 360 turntable renderer for the Reference Reconstruction benchmark runs.
 *
 * Design constraints:
 *   - The benchmark run directories are read-only inputs. Nothing is written to
 *     them; their environment.js / submission.js are imported over Vite's /@fs/
 *     bridge and everything produced lands under this project's outputs/.
 *   - Every run is rendered with identical conditions. The one quantity the
 *     harness derives per-model (camera distance) is measured for ALL runs on
 *     every invocation and collapsed to a single shared value, so rendering a
 *     subset can never drift from rendering the full set.
 *   - Where the run directories live is an input, not an assumption. They are
 *     resolved against a runs root (--runs-root / $TURNTABLE_RUNS_ROOT /
 *     config), never against this utility's own location. See scripts/runs-root.js.
 */

import { mkdir, readFile, writeFile, rm, readdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { chromium } from 'playwright';
import {
  assertRunDir,
  describeRunDir,
  describeRunsRoot,
  isRunDir,
  resolveRuns,
  RunsRootError,
} from './runs-root.js';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outputsRoot = path.join(projectRoot, 'outputs');
const tmpRoot = path.join(projectRoot, '.tmp');
const port = Number(process.env.TURNTABLE_PORT || 4319);
const baseUrl = `http://127.0.0.1:${port}`;

// --------------------------------------------------------------------------
// CLI
// --------------------------------------------------------------------------

function parseArgs(argv) {
  const options = {
    targets: [],
    all: false,
    measureOnly: false,
    skipEncode: false,
    distance: null,
    fps: null,
    frames: null,
    runsRoot: null,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--all') options.all = true;
    else if (arg === '--measure-only') options.measureOnly = true;
    else if (arg === '--skip-encode') options.skipEncode = true;
    else if (arg === '--runs-root') options.runsRoot = argv[++i];
    else if (arg === '--distance') options.distance = Number(argv[++i]);
    else if (arg === '--fps') options.fps = Number(argv[++i]);
    else if (arg === '--frames') options.frames = Number(argv[++i]);
    else if (arg.startsWith('--')) throw new Error(`Unknown flag: ${arg}`);
    else options.targets.push(arg);
  }

  if (options.runsRoot === undefined) throw new Error('--runs-root needs a directory.');

  if (!options.all && options.targets.length === 0) options.all = true;
  return options;
}

// --------------------------------------------------------------------------
// Config
// --------------------------------------------------------------------------

async function loadConfig(options) {
  const config = JSON.parse(
    await readFile(path.join(projectRoot, 'turntable.config.json'), 'utf8'),
  );

  const resolution = resolveRuns(config, {
    cliRunsRoot: options.runsRoot,
    configDir: projectRoot,
  });

  config.runs = resolution.runs;
  config.runsRoot = resolution.runsRoot;
  config.runsRootSource = resolution.source;
  config.runsProblem = resolution.problem;
  return config;
}

/**
 * Resolve positional CLI arguments to runs.
 *
 * A configured id ("a01"), a directory name, or an explicit path all work. An
 * explicit path to a run directory that is not in the config is accepted too,
 * so a one-off run outside the configured set can still be rendered.
 */
function resolveTargets(config, options) {
  if (options.all) {
    if (config.runs.length === 0) throw new RunsRootError(config.runsProblem);
    return config.runs;
  }

  return options.targets.map((target) => {
    const resolved = path.resolve(process.cwd(), target);
    const match = config.runs.find(
      (run) => run.dir === resolved || run.id === target || path.basename(run.dir) === target,
    );
    if (match) return match;

    if (target.includes('/') || target.includes(path.sep) || isRunDir(resolved)) {
      assertRunDir(resolved, `"${target}"`);
      return { id: path.basename(resolved), dir: resolved, adhoc: true };
    }

    const known = config.runs.map((run) => run.id).join(', ');
    throw new RunsRootError(
      `"${target}" is neither a configured run id nor a path to a run directory.\n` +
      (known
        ? `  Known run ids: ${known}`
        : `  No configured run resolved — ${config.runsProblem}`),
    );
  });
}

/** Runs to measure: the configured set (for a stable camera) plus any ad-hoc target. */
function measurementSet(config, targets) {
  const runs = [...config.runs];
  for (const target of targets) {
    if (!runs.some((run) => run.dir === target.dir)) runs.push(target);
  }
  return runs;
}

// --------------------------------------------------------------------------
// Vite dev server
// --------------------------------------------------------------------------

async function waitForServer(processHandle) {
  const deadline = Date.now() + 45_000;
  while (Date.now() < deadline) {
    if (processHandle.exitCode !== null) {
      throw new Error(`Vite exited before becoming ready (code ${processHandle.exitCode}).`);
    }
    try {
      const response = await fetch(baseUrl);
      if (response.ok) return;
    } catch {
      // still starting
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error('Timed out waiting for the turntable server.');
}

/**
 * @param {string[]} allowDirs run directories the dev server may read over /@fs/.
 *   Passed through the environment because vite.config.js is evaluated in the
 *   spawned process; exactly these directories are opened, not their parent.
 */
function startServer(allowDirs) {
  const viteBin = path.join(
    projectRoot,
    'node_modules',
    '.bin',
    process.platform === 'win32' ? 'vite.cmd' : 'vite',
  );
  return spawn(viteBin, ['--host', '127.0.0.1', '--port', String(port), '--strictPort'], {
    cwd: projectRoot,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, TURNTABLE_FS_ALLOW: allowDirs.join(path.delimiter) },
  });
}

// --------------------------------------------------------------------------
// Page helpers
// --------------------------------------------------------------------------

async function openRunPage(context, run) {
  const page = await context.newPage();
  await page.goto(`${baseUrl}/?run=${encodeURIComponent(run.dir)}`, {
    waitUntil: 'domcontentloaded',
  });
  await page.waitForFunction(
    () => window.__TURNTABLE_READY__ === true || Boolean(window.__TURNTABLE_ERROR__),
    null,
    { timeout: 60_000 },
  );
  const pageError = await page.evaluate(() => window.__TURNTABLE_ERROR__);
  if (pageError) {
    await page.close();
    throw new Error(`[${run.id}] failed in the browser: ${pageError}`);
  }
  return page;
}

function sha256(buffer) {
  return createHash('sha256').update(buffer).digest('hex');
}

// --------------------------------------------------------------------------
// Encoding
// --------------------------------------------------------------------------

function runCommand(command, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stderr = '';
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`${command} exited with ${code}\n${stderr.slice(-4000)}`));
    });
  });
}

async function hasFfmpeg() {
  try {
    await runCommand('ffmpeg', ['-version']);
    return true;
  } catch {
    return false;
  }
}

async function encodeMp4(framesDir, outputPath, { fps, crf, preset }) {
  await runCommand('ffmpeg', [
    '-y', '-loglevel', 'error',
    '-framerate', String(fps),
    '-start_number', '0',
    '-i', path.join(framesDir, 'frame_%03d.png'),
    '-c:v', 'libx264',
    '-preset', preset,
    '-crf', String(crf),
    '-pix_fmt', 'yuv420p',
    '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709',
    '-movflags', '+faststart',
    outputPath,
  ]);
}

async function encodeGif(framesDir, outputPath, { fps, width, tmpDir }) {
  await mkdir(tmpDir, { recursive: true });
  const palette = path.join(tmpDir, 'palette.png');
  const scale = `scale=${width}:-2:flags=lanczos`;

  // stats_mode=full (not diff): every pixel moves in a turntable, so a
  // difference-weighted palette would starve the background and edges.
  await runCommand('ffmpeg', [
    '-y', '-loglevel', 'error',
    '-framerate', String(fps), '-start_number', '0',
    '-i', path.join(framesDir, 'frame_%03d.png'),
    '-vf', `${scale},palettegen=max_colors=256:stats_mode=full`,
    palette,
  ]);

  await runCommand('ffmpeg', [
    '-y', '-loglevel', 'error',
    '-framerate', String(fps), '-start_number', '0',
    '-i', path.join(framesDir, 'frame_%03d.png'),
    '-i', palette,
    '-lavfi', `${scale}[x];[x][1:v]paletteuse=dither=sierra2_4a`,
    '-loop', '0',
    outputPath,
  ]);

  await rm(palette, { force: true });
}

// --------------------------------------------------------------------------
// Main
// --------------------------------------------------------------------------

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const config = await loadConfig(options);
  const targets = resolveTargets(config, options);
  const measuredRuns = measurementSet(config, targets);

  if (config.runsRoot) {
    console.log(`Runs root: ${config.runsRoot}  [${config.runsRootSource}]`);
  } else {
    console.warn(`! ${config.runsProblem}`);
    console.warn(
      '! Rendering explicit paths only — the shared camera is derived from ' +
      'those alone and may not match a full --runs-root render.',
    );
  }

  const frameCount = options.frames ?? config.frameCount;
  const fps = options.fps ?? config.fps;
  if (!Number.isInteger(frameCount) || frameCount < 2) {
    throw new Error(`frameCount must be an integer >= 2 (got ${frameCount}).`);
  }
  const stepDegrees = 360 / frameCount;
  const digits = Math.max(3, String(frameCount - 1).length);

  const server = startServer(measuredRuns.map((run) => run.dir));
  let serverOutput = '';
  server.stdout.on('data', (chunk) => { serverOutput += chunk; });
  server.stderr.on('data', (chunk) => { serverOutput += chunk; });

  let browser;
  try {
    try {
      await waitForServer(server);
    } catch (error) {
      throw new Error(`${error.message}\n${serverOutput.trim()}`.trim());
    }

    browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({
      viewport: { width: 1000, height: 700 },
      deviceScaleFactor: 1,
      serviceWorkers: 'block',
    });

    // ---- Pass 1: measure every configured run, always ----------------------
    console.log(`Measuring ${measuredRuns.length} run(s) for a shared camera...`);
    const measurements = {};
    let environmentFingerprint = null;
    for (const run of measuredRuns) {
      const page = await openRunPage(context, run);
      const measurement = await page.evaluate(() => window.__TURNTABLE__.measurements());
      const metrics = await page.evaluate(() => window.__TURNTABLE__.metrics());
      await page.close();

      measurements[run.id] = { ...measurement, metrics };
      const fingerprint = JSON.stringify(measurement.environment);
      if (environmentFingerprint === null) environmentFingerprint = fingerprint;
      else if (environmentFingerprint !== fingerprint) {
        throw new Error(
          `[${run.id}] reports different environment constants than the other runs. ` +
          'Identical rendering conditions cannot be guaranteed.',
        );
      }

      console.log(
        `  ${run.id}: sphere r=${measurement.boundingSphere.radius.toFixed(4)} ` +
        `harness distance=${measurement.autoDistance.toFixed(4)}`,
      );
    }

    const autoDistances = Object.values(measurements).map((m) => m.autoDistance);
    const sharedDistance = options.distance
      ?? config.cameraDistance
      ?? Math.max(...autoDistances);

    console.log(
      `Shared camera distance: ${sharedDistance.toFixed(6)} ` +
      `(source: ${options.distance ? '--distance' : config.cameraDistance ? 'config.cameraDistance' : 'max of harness per-run distances'})`,
    );

    // An ad-hoc target outside the configured set can widen the shared camera.
    // That is legitimate for a one-off, but it is not the configured set's
    // camera, so say so rather than letting the frames look comparable.
    const configuredDistances = config.runs.map((run) => measurements[run.id].autoDistance);
    if (configuredDistances.length > 0 && sharedDistance > Math.max(...configuredDistances) + 1e-9) {
      console.warn(
        `  ! shared distance exceeds the configured set's ${Math.max(...configuredDistances).toFixed(6)} ` +
        '— these frames are not directly comparable with a plain `npm run render:all`.',
      );
    }

    // Every model's bounding sphere is centred on the camera target, so a
    // distance that frames the largest sphere frames all of them at every
    // azimuth. Verify rather than assume.
    for (const [id, measurement] of Object.entries(measurements)) {
      const [, cy] = measurement.boundingSphere.center;
      const [tx, ty, tz] = measurement.environment.cameraTarget;
      const center = measurement.boundingSphere.center;
      const offset = Math.hypot(center[0] - tx, cy - ty, center[2] - tz);
      if (offset > 1e-6) {
        console.warn(
          `  ! ${id}: bounding sphere is offset ${offset.toFixed(6)} from the camera target; ` +
          'framing may vary slightly with azimuth.',
        );
      }
      if (sharedDistance < measurement.autoDistance - 1e-9) {
        throw new Error(
          `Shared distance ${sharedDistance} is closer than ${id} requires (${measurement.autoDistance}).`,
        );
      }
    }

    const summary = {
      generated_at: new Date().toISOString(),
      // Resolved at run time, then recorded relative to this utility so the
      // committed manifest stays machine-independent. Read it as a record of
      // what this render actually consumed, never as configuration.
      inputs: {
        runs_root: describeRunsRoot(config.runsRoot, projectRoot),
        runs_root_source: config.runsRootSource,
        measured_runs: measuredRuns.map((run) => run.id),
      },
      shared: {
        frame_count: frameCount,
        step_degrees: stepDegrees,
        start_azimuth_degrees: config.startAzimuthDegrees,
        rotation: config.rotationDirection,
        camera_distance: sharedDistance,
        camera_distance_source: options.distance
          ? 'cli'
          : config.cameraDistance
            ? 'config'
            : 'max-of-harness-per-run',
        harness_per_run_distances: Object.fromEntries(
          Object.entries(measurements).map(([id, m]) => [id, m.autoDistance]),
        ),
        environment: measurements[measuredRuns[0].id].environment,
        fps,
        gif_width: config.gifWidth,
      },
      runtime: {
        node: process.version,
        chromium: browser.version(),
      },
      runs: {},
    };

    if (options.measureOnly) {
      await mkdir(outputsRoot, { recursive: true });
      await writeFile(
        path.join(outputsRoot, 'manifest.json'),
        `${JSON.stringify({ ...summary, measurements }, null, 2)}\n`,
        'utf8',
      );
      console.log('Measure-only run complete; wrote outputs/manifest.json');
      return;
    }

    const ffmpegAvailable = options.skipEncode ? false : await hasFfmpeg();
    if (!options.skipEncode && !ffmpegAvailable) {
      console.warn('ffmpeg not found on PATH — frames will be written but MP4/GIF skipped.');
      console.warn('Install with:  brew install ffmpeg');
    }

    // ---- Pass 2: render ----------------------------------------------------
    for (const run of targets) {
      const runOutput = path.join(outputsRoot, run.id);
      const framesDir = path.join(runOutput, 'frames');
      await rm(framesDir, { recursive: true, force: true });
      await mkdir(framesDir, { recursive: true });

      const page = await openRunPage(context, run);
      await page.evaluate((distance) => window.__TURNTABLE__.setDistance(distance), sharedDistance);
      const canvas = page.locator('#viewport canvas');

      const frames = [];
      for (let index = 0; index < frameCount; index += 1) {
        const azimuth = config.startAzimuthDegrees + index * stepDegrees;
        await page.evaluate((deg) => window.__TURNTABLE__.renderAzimuth(deg), azimuth);
        const fileName = `frame_${String(index).padStart(digits, '0')}.png`;
        const filePath = path.join(framesDir, fileName);
        const buffer = await canvas.screenshot({ path: filePath });
        frames.push({ index, azimuth, file: fileName, sha256: sha256(buffer) });
      }

      // Determinism self-check: re-render the first azimuth after a full sweep
      // and confirm it is byte-identical to the frame captured at the start.
      await page.evaluate(
        (deg) => window.__TURNTABLE__.renderAzimuth(deg),
        config.startAzimuthDegrees,
      );
      const recheck = sha256(await canvas.screenshot());
      const deterministic = recheck === frames[0].sha256;

      const metrics = await page.evaluate(() => window.__TURNTABLE__.metrics());
      await page.close();

      const uniqueFrames = new Set(frames.map((frame) => frame.sha256)).size;

      let mp4 = null;
      let gif = null;
      if (ffmpegAvailable) {
        mp4 = path.join(runOutput, 'turntable.mp4');
        gif = path.join(runOutput, 'turntable.gif');
        await encodeMp4(framesDir, mp4, {
          fps,
          crf: config.mp4Crf,
          preset: config.mp4Preset,
        });
        await encodeGif(framesDir, gif, {
          fps,
          width: config.gifWidth,
          tmpDir: path.join(tmpRoot, run.id),
        });
      }

      summary.runs[run.id] = {
        // Relative to the runs root (inputs.runs_root), so the manifest stays
        // readable wherever this utility is checked out and commits no
        // machine-specific absolute path.
        source_dir: describeRunDir(run.dir, config.runsRoot),
        submission_sha256: sha256(await readFile(path.join(run.dir, 'src', 'submission.js'))),
        environment_sha256: sha256(await readFile(path.join(run.dir, 'src', 'environment.js'))),
        metrics,
        harness_camera_distance: measurements[run.id].autoDistance,
        bounding_sphere_radius: measurements[run.id].boundingSphere.radius,
        normalized_box_size: measurements[run.id].normalizedBox.size,
        frame_count: frames.length,
        unique_frame_hashes: uniqueFrames,
        deterministic_replay: deterministic,
        frames,
        outputs: {
          frames: path.relative(projectRoot, framesDir),
          mp4: mp4 ? path.relative(projectRoot, mp4) : null,
          gif: gif ? path.relative(projectRoot, gif) : null,
        },
      };

      console.log(
        `  ${run.id}: ${frames.length} frames, ${uniqueFrames} unique, ` +
        `replay ${deterministic ? 'stable' : 'UNSTABLE'}${ffmpegAvailable ? ', mp4+gif encoded' : ''}`,
      );
    }

    await context.close();
    await mkdir(outputsRoot, { recursive: true });

    // Preserve entries for runs that were not re-rendered this invocation.
    const manifestPath = path.join(outputsRoot, 'manifest.json');
    if (existsSync(manifestPath)) {
      try {
        const previous = JSON.parse(await readFile(manifestPath, 'utf8'));
        for (const [id, entry] of Object.entries(previous.runs ?? {})) {
          if (!(id in summary.runs)) summary.runs[id] = { ...entry, stale: true };
        }
      } catch {
        // Unreadable manifest is simply replaced.
      }
    }

    await writeFile(manifestPath, `${JSON.stringify(summary, null, 2)}\n`, 'utf8');
    await rm(tmpRoot, { recursive: true, force: true });

    console.log(`\nDone. Manifest: ${path.relative(projectRoot, manifestPath)}`);
  } finally {
    if (browser) await browser.close();
    if (server.exitCode === null) server.kill('SIGTERM');
  }
}

main().catch((error) => {
  console.error(error instanceof RunsRootError ? error.message : error.stack || error.message);
  process.exitCode = 1;
});
