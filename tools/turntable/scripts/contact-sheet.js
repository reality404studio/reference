#!/usr/bin/env node
/**
 * Builds inspection contact sheets: one grid per run showing the canonical
 * review angles, plus a cross-run grid per angle for side-by-side condition
 * checks. Output lands in outputs/_inspection/.
 */

import { mkdir, readFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outputsRoot = path.join(projectRoot, 'outputs');
const inspectionDir = path.join(outputsRoot, '_inspection');

const ANGLES = [0, 45, 90, 180, 270, 315];

function run(command, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.on('error', reject);
    child.on('close', (code) => (code === 0 ? resolve() : reject(new Error(stderr.slice(-2000)))));
  });
}

/** ffmpeg xstack layout for a 3-column grid. */
function layout(count, columns) {
  return Array.from({ length: count }, (_, i) => {
    const col = i % columns;
    const row = Math.floor(i / columns);
    const x = col === 0 ? '0' : Array.from({ length: col }, (_, k) => `w${k}`).join('+');
    const y = row === 0 ? '0' : `h${0}`;
    return `${x}_${y}`;
  }).join('|');
}

async function stack(inputs, outputPath, columns, width) {
  const args = ['-y', '-loglevel', 'error'];
  for (const input of inputs) args.push('-i', input);
  args.push(
    '-filter_complex',
    `${inputs.map((_, i) => `[${i}]`).join('')}xstack=inputs=${inputs.length}:` +
      `layout=${layout(inputs.length, columns)},scale=${width}:-2`,
    outputPath,
  );
  await run('ffmpeg', args);
}

async function main() {
  const manifest = JSON.parse(await readFile(path.join(outputsRoot, 'manifest.json'), 'utf8'));
  const step = manifest.shared.step_degrees;
  const runIds = Object.keys(manifest.runs).sort();
  await mkdir(inspectionDir, { recursive: true });

  const frameFor = (id, degrees) => path.join(
    outputsRoot, id, 'frames',
    `frame_${String(Math.round(degrees / step)).padStart(3, '0')}.png`,
  );

  for (const id of runIds) {
    const target = path.join(inspectionDir, `${id}-angles.png`);
    await stack(ANGLES.map((deg) => frameFor(id, deg)), target, 3, 1350);
    console.log(`  ${path.relative(projectRoot, target)}  (${ANGLES.map((d) => `${d}°`).join(' ')})`);
  }

  for (const degrees of ANGLES) {
    const target = path.join(inspectionDir, `all-${String(degrees).padStart(3, '0')}deg.png`);
    await stack(runIds.map((id) => frameFor(id, degrees)), target, 2, 1200);
    console.log(`  ${path.relative(projectRoot, target)}  (${runIds.join(' ')} @ ${degrees}°)`);
  }
}

main().catch((error) => {
  console.error(error.stack || error.message);
  process.exitCode = 1;
});
