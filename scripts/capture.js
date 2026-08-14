import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { chromium } from 'playwright';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.env.BENCHMARK_PORT || 4173);
const baseUrl = `http://127.0.0.1:${port}`;
const runId = process.env.RUN_ID || 'local';
const outputDir = path.resolve(
  projectRoot,
  process.env.BENCHMARK_OUTPUT_DIR || path.join('results', 'local'),
);
const viewNames = ['front', 'right', 'back', 'left', 'three-quarter'];

function scrubEnvironment(environment) {
  const blocked = /(TOKEN|SECRET|PASSWORD|CREDENTIAL|PRIVATE_KEY|ACCESS_KEY)/i;
  return Object.fromEntries(
    Object.entries(environment).filter(([key]) => !blocked.test(key)),
  );
}

function sha256(buffer) {
  return createHash('sha256').update(buffer).digest('hex');
}

async function hashFile(filePath) {
  return sha256(await readFile(filePath));
}

async function readPackageVersion(relativePath) {
  try {
    const packageData = JSON.parse(await readFile(path.join(projectRoot, relativePath), 'utf8'));
    return packageData.version ?? null;
  } catch {
    return null;
  }
}

async function waitForServer(processHandle) {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    if (processHandle.exitCode !== null) {
      throw new Error(`Vite exited before becoming ready (code ${processHandle.exitCode}).`);
    }
    try {
      const response = await fetch(baseUrl);
      if (response.ok) return;
    } catch {
      // The local server is still starting.
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error('Timed out waiting for the benchmark server.');
}

async function launchBrowser() {
  const environment = scrubEnvironment(process.env);
  try {
    return await chromium.launch({ headless: true, env: environment });
  } catch (bundledError) {
    try {
      return await chromium.launch({ headless: true, channel: 'chrome', env: environment });
    } catch {
      throw new Error(
        `Could not launch Chromium. Run \"npm run install-browser\" and retry.\n${bundledError.message}`,
      );
    }
  }
}

function isAllowedBrowserUrl(urlString) {
  try {
    const url = new URL(urlString);
    const benchmarkUrl = new URL(baseUrl);
    const isLocalBenchmarkConnection = url.hostname === benchmarkUrl.hostname
      && url.port === benchmarkUrl.port
      && ['http:', 'https:', 'ws:', 'wss:'].includes(url.protocol);
    return isLocalBenchmarkConnection || url.protocol === 'data:' || url.protocol === 'blob:';
  } catch {
    return false;
  }
}

async function capturePass(browser, passNumber) {
  const passDir = path.join(outputDir, `pass-${passNumber}`);
  await mkdir(passDir, { recursive: true });

  const externalRequests = new Set();
  const context = await browser.newContext({
    viewport: { width: 1000, height: 700 },
    deviceScaleFactor: 1,
    serviceWorkers: 'block',
  });

  await context.route('**/*', async (route) => {
    const requestUrl = route.request().url();
    if (!isAllowedBrowserUrl(requestUrl)) {
      externalRequests.add(requestUrl);
      await route.abort('blockedbyclient');
      return;
    }
    await route.continue();
  });

  const page = await context.newPage();
  page.on('websocket', (socket) => {
    if (!isAllowedBrowserUrl(socket.url())) externalRequests.add(socket.url());
  });

  try {
    await page.goto(`${baseUrl}/?capture=1&pass=${passNumber}`, {
      waitUntil: 'domcontentloaded',
    });
    await page.waitForFunction(
      () => window.__BENCHMARK_READY__ === true || Boolean(window.__BENCHMARK_ERROR__),
      null,
      { timeout: 30_000 },
    );

    const pageError = await page.evaluate(() => window.__BENCHMARK_ERROR__);
    if (pageError) throw new Error(`Submission failed in the browser: ${pageError}`);

    const canvas = page.locator('#viewport canvas');
    const imageHashes = {};
    for (const viewName of viewNames) {
      await page.evaluate((name) => window.__BENCHMARK__.setView(name), viewName);
      const imagePath = path.join(passDir, `${viewName}.png`);
      await canvas.screenshot({ path: imagePath });
      imageHashes[viewName] = await hashFile(imagePath);
    }

    const metrics = await page.evaluate(() => window.__BENCHMARK__.metrics());
    await writeFile(
      path.join(passDir, 'metrics.json'),
      `${JSON.stringify(metrics, null, 2)}\n`,
      'utf8',
    );

    return {
      pass: passNumber,
      metrics,
      image_hashes: imageHashes,
      external_requests: [...externalRequests].sort(),
    };
  } finally {
    await context.close();
  }
}

function comparePasses(first, second) {
  const structuralMetricsEqual = JSON.stringify(first.metrics) === JSON.stringify(second.metrics);
  const differingImages = viewNames.filter(
    (viewName) => first.image_hashes[viewName] !== second.image_hashes[viewName],
  );
  const externalRequests = [
    ...new Set([...first.external_requests, ...second.external_requests]),
  ].sort();

  const failures = [];
  const warnings = [];
  if (!structuralMetricsEqual) {
    failures.push({
      code: 'STRUCTURAL_NONDETERMINISM',
      message: 'Structural/render metrics differ between independent capture passes.',
    });
  }
  if (externalRequests.length > 0) {
    failures.push({
      code: 'EXTERNAL_NETWORK_REQUEST',
      message: 'The submission attempted a browser request outside the local benchmark origin.',
      urls: externalRequests,
    });
  }
  if (differingImages.length > 0) {
    warnings.push({
      code: 'PNG_HASH_MISMATCH',
      message: 'PNG hashes differ while image equality remains warning-only in protocol v1.',
      views: differingImages,
    });
  }

  return {
    protocol_execution: failures.length === 0 ? 'success' : 'failure',
    status: failures.length > 0
      ? 'fail'
      : warnings.length > 0
        ? 'pass_with_warnings'
        : 'pass',
    structural_metrics_equal: structuralMetricsEqual,
    png_hashes_equal: differingImages.length === 0,
    differing_image_views: differingImages,
    external_requests: externalRequests,
    failures,
    warnings,
  };
}

async function main() {
  await mkdir(outputDir, { recursive: true });
  await copyFile(
    path.join(projectRoot, 'src', 'submission.js'),
    path.join(outputDir, 'submission.js'),
  );

  const viteBin = path.join(
    projectRoot,
    'node_modules',
    '.bin',
    process.platform === 'win32' ? 'vite.cmd' : 'vite',
  );
  const serverEnvironment = {
    ...scrubEnvironment(process.env),
    VITE_RUN_ID: runId,
  };
  const server = spawn(
    viteBin,
    ['--host', '127.0.0.1', '--port', String(port), '--strictPort'],
    {
      cwd: projectRoot,
      env: serverEnvironment,
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );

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

    browser = await launchBrowser();
    const firstPass = await capturePass(browser, 1);
    const secondPass = await capturePass(browser, 2);
    const comparison = comparePasses(firstPass, secondPass);
    const captureEvidence = {
      protocol_version: 'v1',
      run_id: runId,
      generated_at: new Date().toISOString(),
      viewport: { width: 900, height: 600, device_scale_factor: 1 },
      views: viewNames,
      runtime: {
        node: process.version,
        chromium: browser.version(),
        three: await readPackageVersion('node_modules/three/package.json'),
        vite: await readPackageVersion('node_modules/vite/package.json'),
        playwright: await readPackageVersion('node_modules/playwright/package.json'),
      },
      comparison,
      passes: [firstPass, secondPass],
    };

    await writeFile(
      path.join(outputDir, 'capture.json'),
      `${JSON.stringify(captureEvidence, null, 2)}\n`,
      'utf8',
    );

    if (comparison.protocol_execution !== 'success') {
      throw new Error('Capture protocol failed. See capture.json for evidence.');
    }

    const warningSuffix = comparison.warnings.length > 0
      ? ` with ${comparison.warnings.length} warning(s)`
      : '';
    console.log(`Captured two independent five-view passes in ${path.relative(projectRoot, outputDir)}/${warningSuffix}`);
  } finally {
    if (browser) await browser.close();
    if (server.exitCode === null) server.kill('SIGTERM');
  }
}

main().catch((error) => {
  console.error(error.stack || error.message);
  process.exitCode = 1;
});
