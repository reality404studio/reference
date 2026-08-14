# Reference Reconstruction Challenge run

This pull request represents one independent run and must target `benchmark/reference-v1`. It will be closed without merging after CI produces evidence.

The only tracked change must be `src/submission.js`.

Complete the operator-declared metadata below. Keep unavailable provider fields as `null`. These values are observations, not mechanically verified facts.

<!-- reference-run-metadata
{
  "declared": {
    "run_id": "replace-with-neutral-run-id",
    "generation_mode": "agentic",
    "canonical_run": "unknown",
    "model": {
      "provider": null,
      "name": null,
      "exact_model_version": null
    },
    "interface_or_tool": null,
    "time_budget_minutes": null,
    "network_access": {
      "mode": "unknown",
      "notes": null
    },
    "starting_context": null,
    "reference_image_count": 1,
    "reasoning_effort": null,
    "reported_input_tokens": null,
    "reported_output_tokens": null,
    "reported_cost": {
      "amount": null,
      "currency": null
    },
    "notes": null
  }
}
-->

## Operator checklist

- [ ] Run started from the exact `reference-v1` commit.
- [ ] Generation workspace had no GitHub remote or previous run data.
- [ ] Only `src/submission.js` changed.
- [ ] `canonical_run` is declared as `yes`, `no`, or `unknown`.
- [ ] PR targets `benchmark/reference-v1` and will not be merged.
