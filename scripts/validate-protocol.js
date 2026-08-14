import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import * as THREE from 'three';
import { collectModelMetrics, normalizeModel } from '../src/environment.js';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function parseArguments(argv) {
  const options = { capture: null, event: process.env.GITHUB_EVENT_PATH || null, strictRelease: false };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === '--capture') options.capture = argv[++index];
    else if (argument === '--event') options.event = argv[++index];
    else if (argument === '--strict-release') options.strictRelease = true;
    else throw new Error(`Unknown argument: ${argument}`);
  }
  return options;
}

function sha256(buffer) {
  return createHash('sha256').update(buffer).digest('hex');
}

async function hashPath(filePath) {
  return sha256(await readFile(filePath));
}

function git(worktree, ...args) {
  return execFileSync('git', ['-C', worktree, ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

function parseDeclaredMetadata(body, strict, failures, warnings) {
  const marker = /<!--\s*reference-run-metadata\s*([\s\S]*?)-->/i.exec(body || '');
  let declared;

  if (marker) {
    try {
      const parsed = JSON.parse(marker[1].trim());
      declared = parsed.declared ?? parsed;
    } catch (error) {
      failures.push({
        code: 'INVALID_DECLARED_METADATA',
        message: `Run metadata is not valid JSON: ${error.message}`,
      });
    }
  } else if (process.env.RUN_METADATA_JSON) {
    try {
      const parsed = JSON.parse(process.env.RUN_METADATA_JSON);
      declared = parsed.declared ?? parsed;
    } catch (error) {
      failures.push({
        code: 'INVALID_DECLARED_METADATA',
        message: `RUN_METADATA_JSON is not valid JSON: ${error.message}`,
      });
    }
  }

  if (!declared && !strict) {
    declared = {
      run_id: process.env.RUN_ID || 'local',
      generation_mode: 'local_validation',
      canonical_run: 'unknown',
    };
  }

  if (!declared) {
    failures.push({
      code: 'MISSING_DECLARED_METADATA',
      message: 'The PR body must contain the reference-run-metadata JSON block.',
    });
    declared = { canonical_run: 'unknown' };
  }

  if (!declared.run_id) {
    failures.push({ code: 'MISSING_RUN_ID', message: 'declared.run_id is required.' });
  }
  if (!declared.generation_mode) {
    failures.push({
      code: 'MISSING_GENERATION_MODE',
      message: 'declared.generation_mode is required.',
    });
  }

  const canonicalValues = new Set(['yes', 'no', 'unknown']);
  if (!canonicalValues.has(declared.canonical_run)) {
    failures.push({
      code: 'INVALID_CANONICAL_RUN_DECLARATION',
      message: 'declared.canonical_run must be yes, no, or unknown.',
    });
    declared.canonical_run = 'unknown';
  }

  if (declared.canonical_run !== 'yes') {
    warnings.push({
      code: 'NONCANONICAL_OR_UNKNOWN_RUN',
      message: `The operator declared canonical_run=${declared.canonical_run}. Protocol evidence remains valid but is not marked as a canonical comparison run.`,
    });
  }

  return declared;
}

function assertFiniteMetrics(value, propertyPath = 'metrics') {
  if (typeof value === 'number' && !Number.isFinite(value)) {
    throw new Error(`${propertyPath} contains a non-finite number.`);
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => assertFiniteMetrics(item, `${propertyPath}[${index}]`));
  } else if (value && typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) {
      assertFiniteMetrics(item, `${propertyPath}.${key}`);
    }
  }
}

async function pngDimensions(filePath) {
  const buffer = await readFile(filePath);
  const signature = buffer.subarray(0, 8).toString('hex');
  if (signature !== '89504e470d0a1a0a' || buffer.length < 24) {
    throw new Error(`${filePath} is not a valid PNG.`);
  }
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

async function readJson(filePath) {
  return JSON.parse(await readFile(filePath, 'utf8'));
}

async function validateCapture(captureDir, benchmark, failures, warnings, checks) {
  const capturePath = path.resolve(projectRoot, captureDir);
  let capture;
  try {
    capture = await readJson(path.join(capturePath, 'capture.json'));
  } catch (error) {
    failures.push({ code: 'MISSING_CAPTURE_EVIDENCE', message: error.message });
    return null;
  }

  const expectedViews = benchmark.capture.views;
  if (capture.passes?.length !== benchmark.capture.passes) {
    failures.push({
      code: 'CAPTURE_PASS_COUNT',
      message: `Expected ${benchmark.capture.passes} capture passes.`,
    });
  }

  for (let pass = 1; pass <= benchmark.capture.passes; pass += 1) {
    const passDir = path.join(capturePath, `pass-${pass}`);
    try {
      const metrics = await readJson(path.join(passDir, 'metrics.json'));
      assertFiniteMetrics(metrics);
      for (const view of expectedViews) {
        const dimensions = await pngDimensions(path.join(passDir, `${view}.png`));
        if (
          dimensions.width !== benchmark.capture.width
          || dimensions.height !== benchmark.capture.height
        ) {
          throw new Error(
            `${view}.png is ${dimensions.width}x${dimensions.height}; expected ${benchmark.capture.width}x${benchmark.capture.height}.`,
          );
        }
      }
      checks.push({ id: `capture_pass_${pass}`, status: 'pass' });
    } catch (error) {
      failures.push({
        code: 'INVALID_CAPTURE_PASS',
        message: `Pass ${pass}: ${error.message}`,
      });
    }
  }

  if (capture.comparison?.structural_metrics_equal !== true) {
    failures.push({
      code: 'STRUCTURAL_NONDETERMINISM',
      message: 'Capture evidence reports different structural metrics between passes.',
    });
  } else {
    checks.push({ id: 'structural_determinism', status: 'pass' });
  }

  if ((capture.comparison?.external_requests || []).length > 0) {
    failures.push({
      code: 'EXTERNAL_NETWORK_REQUEST',
      message: 'Capture evidence contains blocked external browser requests.',
      urls: capture.comparison.external_requests,
    });
  } else {
    checks.push({ id: 'browser_network_isolation', status: 'pass' });
  }

  if (capture.comparison?.png_hashes_equal === false) {
    warnings.push({
      code: 'PNG_HASH_MISMATCH',
      message: 'PNG hashes differ between passes. This is warning-only in protocol v1.',
      views: capture.comparison.differing_image_views || [],
    });
  } else {
    checks.push({ id: 'png_hash_observation', status: 'pass' });
  }

  return capture;
}

async function main() {
  const options = parseArguments(process.argv.slice(2));
  const strict = options.strictRelease || process.env.GITHUB_ACTIONS === 'true';
  const benchmark = await readJson(path.join(projectRoot, 'benchmark.json'));
  const failures = [];
  const warnings = [];
  const checks = [];

  const event = options.event ? await readJson(options.event) : null;
  const declared = parseDeclaredMetadata(
    event?.pull_request?.body || '',
    strict,
    failures,
    warnings,
  );

  const expectedBranch = benchmark.benchmark_branch;
  if (event?.pull_request) {
    if (event.pull_request.base.ref !== expectedBranch) {
      failures.push({
        code: 'WRONG_PR_BASE',
        message: `Run PRs must target ${expectedBranch}.`,
      });
    } else {
      checks.push({ id: 'pr_base_branch', status: 'pass' });
    }
    const expectedRunBranch = declared.run_id ? `run/${declared.run_id}` : null;
    if (expectedRunBranch && event.pull_request.head.ref !== expectedRunBranch) {
      failures.push({
        code: 'RUN_ID_BRANCH_MISMATCH',
        message: `PR head must be ${expectedRunBranch}.`,
      });
    } else if (expectedRunBranch) {
      checks.push({ id: 'neutral_run_id', status: 'pass', run_id: declared.run_id });
    }
  } else if (strict) {
    failures.push({ code: 'MISSING_PR_EVENT', message: 'Strict validation requires a PR event.' });
  } else {
    warnings.push({
      code: 'PR_CONTEXT_NOT_CHECKED',
      message: 'PR target and declared PR metadata were not mechanically checked locally.',
    });
  }

  const branchSha = process.env.BENCHMARK_BRANCH_SHA;
  const tagSha = process.env.BENCHMARK_TAG_SHA;
  const baseSha = process.env.BENCHMARK_BASE_SHA;
  const headSha = process.env.BENCHMARK_HEAD_SHA;
  const gitWorktree = process.env.BENCHMARK_GIT_WORKTREE;

  if (branchSha && tagSha && baseSha && headSha && gitWorktree) {
    if (!(branchSha === tagSha && tagSha === baseSha)) {
      failures.push({
        code: 'FROZEN_BASE_MISMATCH',
        message: 'benchmark branch, protected tag, and expected base SHA do not agree.',
      });
    } else {
      checks.push({ id: 'frozen_base_identity', status: 'pass', sha: baseSha });
    }

    try {
      const mergeBase = git(gitWorktree, 'merge-base', baseSha, headSha);
      if (mergeBase !== baseSha) {
        throw new Error(`merge-base ${mergeBase} does not equal frozen base ${baseSha}`);
      }
      checks.push({ id: 'exact_run_ancestry', status: 'pass' });

      const changedFiles = git(
        gitWorktree,
        'diff',
        '--name-only',
        '--no-renames',
        `${baseSha}...${headSha}`,
      ).split('\n').filter(Boolean).sort();
      const allowedFiles = [...benchmark.allowed_changed_files].sort();
      if (JSON.stringify(changedFiles) !== JSON.stringify(allowedFiles)) {
        throw new Error(`changed files: ${changedFiles.join(', ') || '(none)'}`);
      }
      checks.push({ id: 'one_file_delta', status: 'pass', files: changedFiles });

      const treeEntry = git(gitWorktree, 'ls-tree', headSha, 'src/submission.js');
      if (!/^100644 blob [0-9a-f]+\tsrc\/submission\.js$/.test(treeEntry)) {
        throw new Error('src/submission.js must be a regular non-executable file.');
      }
      checks.push({ id: 'submission_file_mode', status: 'pass' });
    } catch (error) {
      failures.push({ code: 'INVALID_GIT_DELTA', message: error.message });
    }
  } else if (strict) {
    failures.push({
      code: 'MISSING_FROZEN_BASE_CONTEXT',
      message: 'Strict validation requires branch, tag, base, head, and Git worktree context.',
    });
  } else {
    warnings.push({
      code: 'GIT_DELTA_NOT_CHECKED',
      message: 'Frozen-base ancestry and one-file Git delta were not checked locally.',
    });
  }

  const promptPath = path.join(projectRoot, benchmark.prompt.path);
  const promptHash = await hashPath(promptPath);
  if (promptHash !== benchmark.prompt.sha256) {
    failures.push({ code: 'PROMPT_HASH_MISMATCH', message: 'Canonical prompt hash does not match.' });
  } else {
    checks.push({ id: 'prompt_hash', status: 'pass', sha256: promptHash });
  }

  const referencePath = path.join(projectRoot, benchmark.reference.path);
  let referenceHash = null;
  try {
    referenceHash = await hashPath(referencePath);
  } catch {
    // Reported below as an unreleased reference.
  }
  const referenceReleased = benchmark.release_status === 'released'
    && typeof benchmark.reference.sha256 === 'string'
    && referenceHash === benchmark.reference.sha256;
  if (!referenceReleased) {
    const issue = {
      code: 'CANONICAL_REFERENCE_NOT_RELEASED',
      message: `reference/reference.png and its frozen SHA-256 are required before ${benchmark.benchmark_branch} can be released.`,
    };
    if (strict) failures.push(issue);
    else warnings.push(issue);
  } else {
    checks.push({ id: 'reference_hash', status: 'pass', sha256: referenceHash });
  }

  const submissionPath = path.join(projectRoot, 'src', 'submission.js');
  const submissionBuffer = await readFile(submissionPath);
  const submissionSource = submissionBuffer.toString('utf8');
  const submissionHash = sha256(submissionBuffer);
  if (submissionSource.includes('\u0000') || submissionSource.includes('\ufffd')) {
    failures.push({ code: 'INVALID_SUBMISSION_ENCODING', message: 'Submission must be UTF-8 text.' });
  }
  if (/(?:^|\n)\s*import\s|\bimport\s*\(/m.test(submissionSource)) {
    failures.push({
      code: 'SUBMISSION_IMPORT',
      message: 'Submission imports are prohibited; use only the provided THREE argument.',
    });
  }

  let contractMetrics = null;
  try {
    const submissionUrl = `${pathToFileURL(submissionPath).href}?validation=${Date.now()}`;
    const module = await import(submissionUrl);
    const exportNames = Object.keys(module).sort();
    if (JSON.stringify(exportNames) !== JSON.stringify(['createModel'])) {
      throw new Error(`Expected only createModel export; received ${exportNames.join(', ') || '(none)'}.`);
    }
    if (typeof module.createModel !== 'function') {
      throw new Error('createModel is not a function.');
    }
    const model = module.createModel(THREE);
    if (model && typeof model.then === 'function') {
      throw new Error('createModel must be synchronous and must not return a Promise.');
    }
    const normalization = normalizeModel(model);
    contractMetrics = collectModelMetrics(model, normalization.normalizedBox, 0);
    checks.push({ id: 'submission_contract', status: 'pass' });
    checks.push({ id: 'normalization', status: 'pass' });
  } catch (error) {
    failures.push({ code: 'SUBMISSION_CONTRACT', message: error.message });
  }

  const capture = options.capture
    ? await validateCapture(options.capture, benchmark, failures, warnings, checks)
    : null;

  const protocolExecution = failures.length === 0 ? 'success' : 'failure';
  const status = failures.length > 0
    ? 'fail'
    : warnings.length > 0
      ? 'pass_with_warnings'
      : 'pass';
  const canonicalEligibility = declared.canonical_run || 'unknown';
  const outputDir = path.resolve(projectRoot, options.capture || path.join('results', 'local'));
  await mkdir(outputDir, { recursive: true });

  const validation = {
    protocol_version: benchmark.protocol_version,
    protocol_execution: protocolExecution,
    canonical_benchmark_eligibility: canonicalEligibility,
    status,
    failures,
    warnings,
    checks,
  };
  const run = {
    declared,
    classification: {
      protocol_execution: protocolExecution,
      canonical_benchmark_eligibility: canonicalEligibility,
      canonical_eligibility_source: 'operator_declared',
    },
    verified: {
      protocol_version: benchmark.protocol_version,
      benchmark_branch: benchmark.benchmark_branch,
      benchmark_tag: benchmark.benchmark_tag,
      benchmark_base_sha: baseSha || null,
      head_sha: headSha || null,
      submission_sha256: submissionHash,
      reference_sha256: referenceHash,
      prompt_sha256: promptHash,
      protocol_execution: protocolExecution,
      pr_number: event?.number || null,
      head_ref: event?.pull_request?.head?.ref || null,
      evidence_run_id: process.env.RUN_ID || 'local',
      contract_metrics: contractMetrics,
      runtime_versions: capture?.runtime || { node: process.version },
      protocol_checks: checks,
      capture: capture
        ? {
            structural_metrics_equal: capture.comparison.structural_metrics_equal,
            png_hashes_equal: capture.comparison.png_hashes_equal,
            passes: capture.passes,
          }
        : null,
    },
  };

  await writeFile(
    path.join(outputDir, 'validation.json'),
    `${JSON.stringify(validation, null, 2)}\n`,
    'utf8',
  );
  await writeFile(
    path.join(outputDir, 'run.json'),
    `${JSON.stringify(run, null, 2)}\n`,
    'utf8',
  );

  console.log(`Protocol execution: ${protocolExecution}`);
  console.log(`Canonical benchmark eligibility (declared): ${canonicalEligibility}`);
  console.log(`Validation status: ${status}`);
  for (const warning of warnings) console.warn(`warning ${warning.code}: ${warning.message}`);
  for (const failure of failures) console.error(`failure ${failure.code}: ${failure.message}`);

  if (protocolExecution !== 'success') process.exitCode = 1;
}

main().catch((error) => {
  console.error(error.stack || error.message);
  process.exitCode = 1;
});
