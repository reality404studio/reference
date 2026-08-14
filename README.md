# Reference Reconstruction Challenge

Reference Reconstruction Challenge is a small reproducible benchmark for comparing how independent coding-agent runs reconstruct one shared 2D reference as Three.js geometry.

The benchmark measures the path from a fixed reference and prompt to a submitted 3D structural hypothesis. It does not score visual quality.

> Release status: **draft**. The canonical `reference/reference.png` has not yet been added, so `benchmark/reference-v1` and `reference-v1` must not be frozen yet.

## Responsibility boundary

The agent owns only `src/submission.js`:

```js
export function createModel(THREE) {
  const root = new THREE.Group();
  return root;
}
```

The harness owns the renderer, scene, camera, lights, background, normalization, OrbitControls, fixed viewpoints, capture, and metrics. CI verifies protocol compliance and reproducible execution. Neither the harness nor CI judges whether the reconstruction is accurate, attractive, volumetric, or good.

## Local setup

```bash
npm ci --ignore-scripts
npm run install-browser
npm run dev
```

The interactive viewer uses the same environment as automated capture. Drag to orbit, scroll to zoom, and right-drag to pan.

Available commands:

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start the interactive viewer |
| `npm run test:normalization` | Test small, large, and offset model normalization |
| `npm run validate` | Validate the local submission contract and available protocol inputs |
| `npm run capture` | Generate two independent five-view capture passes |
| `npm run evidence` | Validate, capture twice, and write final local evidence |
| `npm run build` | Build the fixed browser environment |
| `npm test` | Run normalization, protocol, and build checks |

Local evidence is written to `results/local/` and is ignored by Git.

## Frozen inputs

The release commit contains exactly one canonical reference:

```text
reference/reference.png
```

Every run receives that image and `benchmark-prompt.txt` unchanged. `benchmark.json` records their SHA-256 values and the fixed capture protocol.

Before releasing v1:

1. Add the canonical `reference/reference.png`.
2. Record its SHA-256 in `benchmark.json`.
3. Change `release_status` to `released`.
4. Review and commit the complete base on `main`.
5. Create protected branch `benchmark/reference-v1` at that commit.
6. Create protected tag `reference-v1` at the same commit.

The branch is the PR target. The tag is the permanent version identity. CI requires the branch head, tag commit, and run merge-base to be the exact same SHA.

Future work continues on `main`. A protocol or environment change is released as `benchmark/reference-v2` and `reference-v2`; v1 is never silently updated.

## Independent run procedure

One pull request represents one run, not one model. The same model may have multiple runs.

1. The operator creates a neutral ID such as `20260814-7f3a91`.
2. Produce a local Git bundle containing `reference-v1` and clone it without a GitHub remote.
3. Create `run/20260814-7f3a91` from the exact tagged commit.
4. Give the agent the frozen source, prompt, single reference, placeholder submission, and no previous run data.
5. The agent edits and commits only `src/submission.js`.
6. After generation ends, the operator verifies the delta, attaches the remote, pushes, and opens a PR targeting `benchmark/reference-v1`.
7. CI generates evidence, then the PR is closed without merging.

Generation should use no network or restricted network that blocks GitHub, search engines, and prior run records. The operator records the actual condition in the PR metadata. CI cannot mechanically verify what the generation environment exposed.

## Submission rules

`src/submission.js` may contain helpers and embedded data, but it must:

- export only synchronous `createModel(THREE)`,
- return a non-empty `THREE.Object3D`,
- use only the supplied Three.js namespace,
- create geometry and materials in code,
- make no module imports or external browser requests,
- avoid cameras, lights, renderers, controls, loading systems, and HTML.

No other tracked path may change. Local renders may be generated but must not be committed.

## Fixed environment

- `+Y` is up, `+X/-X` is right/left, and `+Z/-Z` is depth.
- Canonical front places the camera on `+Z`, looking toward the model.
- Views: front 0°, right 90°, back 180°, left 270°, three-quarter 45°.
- Capture resolution: 900 × 600 at device scale factor 1.
- Perspective FOV: 35°; camera elevation: 12°.
- Neutral background with fixed hemisphere, key, and fill lights.
- The model is horizontally centered, grounded at `Y=0`, and uniformly scaled to a height of 4.
- The harness does not rotate, infer front, repair geometry, or distort proportions.
- Camera distance is deterministically fitted from the normalized bounding sphere and is identical across all five views of a run.

## Two-pass evidence

Each run is loaded in two fresh browser contexts. Both passes capture:

```text
front.png
right.png
back.png
left.png
three-quarter.png
metrics.json
```

Different structural metrics are a protocol failure. Different PNG hashes with stable metrics are recorded as a warning in v1. Browser requests outside the local benchmark origin are blocked and treated as protocol failure.

Metrics describe the submitted model rather than the camera or lights. They include triangle count, draw calls, object count, unique geometry count, unique material count, and normalized bounding dimensions.

## Protocol success and canonical eligibility

These are deliberately separate:

- `protocol_execution: success` means the committed delta and executable evidence satisfied the mechanical protocol.
- `canonical_benchmark_eligibility: yes | no | unknown` copies the operator's `declared.canonical_run` value.

A successful noncanonical or unknown run remains useful evidence, but it is distinguishable from a declared canonical comparison run. CI never infers canonical eligibility from operator metadata and never turns generation budgets, token reports, cost, reasoning effort, or network declarations into verified facts.

## CI security boundary

The workflow uses the unprivileged `pull_request` event with read-only repository permission, no secrets, no write token, no deployment credentials, and no OIDC permission. Credentials are not persisted in checkouts.

CI checks out the frozen base separately, obtains the untrusted PR tree without credentials, verifies the exact one-file delta, and copies only `src/submission.js` into the base workspace. Trusted scripts and dependencies come from the frozen benchmark. Submission code runs only inside a headless browser whose external requests are blocked.

This is a minimal secret-free execution boundary, not a hardened sandbox against browser or runtime exploits. Operator-controlled publication and protected branch/tag settings remain part of the trust model.

## Evidence, not evaluation

Protocol validation intentionally does not judge:

- resemblance to the reference character,
- correct orientation,
- 2.5D versus volumetric modeling,
- topology or manifoldness,
- geometry strategy,
- proportions, colors, or aesthetics,
- triangle, object, material, or draw-call counts as quality thresholds,
- which model or provider is better.

Run artifacts contain `run.json`, `validation.json`, the submitted source, and both capture passes. Declared generation conditions remain separated from verified hashes, runtime versions, protocol checks, and output evidence.
