/**
 * Runs-root resolution.
 *
 * This utility lives inside the benchmark repository (tools/turntable) and must
 * not assume anything about where the run directories are relative to itself.
 * A "runs root" is simply a directory that contains the configured run
 * directories. It is resolved, in order, from:
 *
 *   1. --runs-root <path>                  (relative to the invoking cwd)
 *   2. $TURNTABLE_RUNS_ROOT                (relative to the invoking cwd)
 *   3. "runsRoot" in turntable.config.json (relative to the config file)
 *   4. an upward search from the invoking cwd and from the utility directory,
 *      for an ancestor that contains *every* configured run
 *
 * Step 4 is convenience only, and it is deliberately all-or-nothing: a
 * candidate is accepted only if every configured run is present under it, so a
 * partial match can never silently change which models get rendered. The
 * resolved root and how it was found are reported by the callers and recorded
 * in outputs/manifest.json, so a render is never ambiguous about its inputs.
 */

import { existsSync } from 'node:fs';
import path from 'node:path';

/** A misconfigured runs root is user error, so callers print it without a stack. */
export class RunsRootError extends Error {
  constructor(message) {
    super(message);
    this.name = 'RunsRootError';
  }
}

/** Files that make a directory recognisably a benchmark run directory. */
export const RUN_MARKERS = [
  path.join('src', 'environment.js'),
  path.join('src', 'submission.js'),
];

export function isRunDir(dir) {
  return RUN_MARKERS.every((marker) => existsSync(path.join(dir, marker)));
}

/** Throws with the specific missing marker, which is a better error than "not found". */
export function assertRunDir(dir, label) {
  for (const marker of RUN_MARKERS) {
    if (!existsSync(path.join(dir, marker))) {
      throw new RunsRootError(`${label} is not a benchmark run directory (no ${marker}): ${dir}`);
    }
  }
}

function ancestors(startDir) {
  const chain = [];
  let current = path.resolve(startDir);
  for (;;) {
    chain.push(current);
    const parent = path.dirname(current);
    if (parent === current) return chain;
    current = parent;
  }
}

/** A root is usable only if every configured run resolves under it. */
function rootHoldsAllRuns(root, runs) {
  return runs.length > 0 && runs.every((run) => isRunDir(path.resolve(root, run.dir)));
}

/**
 * Resolve the runs root and the absolute directory of every configured run.
 *
 * Never throws for an unresolvable root: callers may still have explicit run
 * paths to work with, so the failure is returned rather than raised.
 *
 * @returns {{runsRoot: string|null, source: string|null, runs: Array, problem: string|null}}
 */
export function resolveRuns(config, { cliRunsRoot, configDir, cwd = process.cwd(), env = process.env }) {
  const configured = config.runs ?? [];
  const candidates = [];

  if (cliRunsRoot) {
    candidates.push({ root: path.resolve(cwd, cliRunsRoot), source: 'cli (--runs-root)' });
  }
  if (env.TURNTABLE_RUNS_ROOT) {
    candidates.push({
      root: path.resolve(cwd, env.TURNTABLE_RUNS_ROOT),
      source: 'env (TURNTABLE_RUNS_ROOT)',
    });
  }
  if (config.runsRoot) {
    candidates.push({
      root: path.resolve(configDir, config.runsRoot),
      source: 'config (turntable.config.json runsRoot)',
    });
  }

  // An explicitly supplied root is authoritative: if it is wrong, say so rather
  // than quietly searching elsewhere and rendering a different set of models.
  for (const candidate of candidates) {
    if (rootHoldsAllRuns(candidate.root, configured)) {
      return { ...withResolvedDirs(candidate, configured), problem: null };
    }
    const missing = configured
      .filter((run) => !isRunDir(path.resolve(candidate.root, run.dir)))
      .map((run) => run.dir);
    return {
      runsRoot: null,
      source: null,
      runs: [],
      problem:
        `Runs root from ${candidate.source} does not contain every configured run.\n` +
        `  root:    ${candidate.root}\n` +
        `  missing: ${missing.join(', ')}`,
    };
  }

  const searched = new Set();
  for (const start of [cwd, configDir]) {
    for (const dir of ancestors(start)) {
      if (searched.has(dir)) continue;
      searched.add(dir);
      if (rootHoldsAllRuns(dir, configured)) {
        return {
          ...withResolvedDirs({ root: dir, source: 'search (nearest ancestor holding every run)' }, configured),
          problem: null,
        };
      }
    }
  }

  return {
    runsRoot: null,
    source: null,
    runs: [],
    problem:
      'Could not locate the benchmark run directories.\n' +
      `  looking for: ${configured.map((run) => run.dir).join(', ')}\n` +
      '  Pass the directory that contains them explicitly, e.g.\n' +
      '    npm run render:all -- --runs-root ../../..',
  };
}

function withResolvedDirs({ root, source }, configured) {
  return {
    runsRoot: root,
    source,
    runs: configured.map((run) => ({ ...run, dir: path.resolve(root, run.dir) })),
  };
}

/**
 * Path for the manifest / logs: relative to the runs root when the run sits
 * under it, absolute otherwise. Never relative to this utility — that is the
 * assumption this whole module exists to remove.
 */
export function describeRunDir(dir, runsRoot) {
  if (!runsRoot) return dir;
  const relative = path.relative(runsRoot, dir);
  return relative && !relative.startsWith('..') && !path.isAbsolute(relative) ? relative : dir;
}

/**
 * Manifest form of the runs root: relative to this utility's directory, with
 * POSIX separators, so a committed manifest carries no machine-specific
 * absolute path. `..` segments are expected and fine here — the runs normally
 * live above the repository. null when the root cannot be expressed relatively
 * at all (a different Windows volume); an absolute path is never worth
 * committing, and readers already treat this field as a hint.
 */
export function describeRunsRoot(runsRoot, fromDir) {
  if (!runsRoot) return null;
  const relative = path.relative(fromDir, runsRoot);
  if (!relative) return '.';
  if (path.isAbsolute(relative)) return null;
  return relative.split(path.sep).join('/');
}
