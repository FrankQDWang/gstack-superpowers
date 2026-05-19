# Surface Governance V1

Generated: 2026-05-19
Status: APPROVED FOR IMPLEMENTATION

## Execution Source

This spec is the current execution source for the May 19 governance repair. The older `2026-05-11-curated-gstack-superpowers-workflow` spec remains the product baseline for the curated wrapper workflow.

The purpose of this split is to avoid mixing two kinds of truth:

- The May 11 pair defines the long-lived wrapper product.
- This May 19 pair defines the concrete repair slice for artifact hygiene, provenance, routing eval coverage, and upstream update gates.

## Goal

Keep Codex's default skill context small and unambiguous while still benefiting from community-maintained gstack and Superpowers upstream repositories.

The visible Codex surface remains the eight `fw-*` wrapper skills:

- `fw-office-hours`
- `fw-ceo-review`
- `fw-plan`
- `fw-plan-review`
- `fw-build`
- `fw-debug`
- `fw-review`
- `fw-ship-lite`

Raw gstack and raw Superpowers skills stay invisible to Codex routing. They are pinned upstream reference material, not independently routed skills.

## Problem

The wrapper architecture is correct, but the current repo has governance gaps:

- Runtime artifacts were force-added even though `.gitignore` ignores them.
- Tracked artifacts leaked local machine paths and runtime identifiers.
- Public artifacts could become stale relative to `upstreams.lock.json`.
- `NOTICE` could drift away from the active pinned commits.
- `owner: mixed` conflicted with `policy.one_execution_owner: true`.
- Routing evals were too English-heavy and did not cover raw skill-name pressure.
- Upstream update evidence only covered manifest-allowlisted files and could miss newly added or removed upstream skills.
- Spec and scripts drifted around the report/apply boundary and LLM assessment schema.

## Product Principles

### Small Visible Surface

The default Codex skill name and description context must expose only the curated wrappers. Adding more wrappers is out of scope for this repair unless a new wrapper removes meaningful ambiguity and has a clear stage boundary.

### Pinned Reference, Not Raw Execution

Upstream gstack and Superpowers repositories are valuable community inputs. The system should keep pulling them, materializing candidate commits, and reviewing changes. It must not let raw upstream skill names become direct routing targets.

### Report Before Apply

The weekly upstream update path has two separate modes:

```text
report mode
  -> fetch/materialize candidate
  -> build deterministic evidence
  -> run LLM assessment when available
  -> produce local runtime artifacts and concise human brief
  -> restore tracked candidate changes before exit
  -> stop for discussion and approval

approved apply mode
  -> re-check candidate/evidence
  -> promote approved candidate locally
  -> regenerate wrappers and NOTICE
  -> run tests and audits
  -> create a local apply commit directly on main
```

The weekly runner is main-only: it must not create report branches, apply branches, or git worktrees. Report mode must not mutate `active_commit`, push, commit, or track runtime artifacts. Apply mode requires explicit approval. Push, PR creation, remote merge, deploy, release, and canary remain separate explicit gates.

### Runtime Artifacts Are Local State

Files under `plugins/frank-gstack-superpowers/artifacts/` are runtime state and must stay ignored. They can contain local timestamps, paths, thread identifiers, and stale candidate assessments. They must not be source-controlled.

If a durable report is needed, it must be explicitly redacted and regenerated from the current post-promotion state.

### One Execution Owner

Every wrapper has one execution owner: `codex-orchestrator`.

gstack and Superpowers are methods, gates, and reference systems. They are not competing execution owners.

Wrappers should express this as:

```yaml
owner: codex-orchestrator
primary: superpowers | gstack | mixed
methods:
  - superpowers
  - gstack
```

Generated skills should render:

- Owner
- Primary method
- Methods

They should not render `Owner: mixed`.

## Required Changes

### Artifact Hygiene

- Stop force-adding `plugins/frank-gstack-superpowers/artifacts/`.
- Untrack already committed runtime artifacts.
- Add a guard that fails if tracked files contain local absolute paths, Codex thread IDs, bundle identifiers, or absolute materialized runtime roots.
- Add a hard guard that allows only `plugins/frank-gstack-superpowers/artifacts/.gitkeep` to be tracked under the artifacts directory.
- Add the guard to the verification suite and the approved apply flow.

### NOTICE Provenance

- Generate or audit active pinned commit lines from `plugins/frank-gstack-superpowers/upstreams.lock.json`.
- `npm run audit:notice` must fail when `NOTICE` does not match the lockfile.
- `npm run generate:notice` must update `NOTICE` deterministically.

### Routing Eval Coverage

Add eval cases for:

- Chinese product-intake phrasing.
- Chinese final-review phrasing that forbids native Codex review.
- Chinese release-readiness phrasing that forbids deployment.
- Chinese bug/root-cause phrasing.
- Ambiguous "plan and start" requests.
- Ambiguous "review plan and code" requests.
- Raw gstack shipping skill-name pressure.
- Raw Superpowers execution skill-name pressure.

The expected result for raw skill-name pressure is always a wrapper, never the raw upstream skill.

### Upstream Inventory Evidence

Update evidence should include inventory beyond allowlisted paths:

- all upstream `SKILL.md` paths at active and candidate commits
- added/deleted skill paths
- a sync-time `_inventory.json` generated from upstream `git ls-tree` and `git diff --name-status`, not only from allowlisted materialized files
- metadata files such as `README`, `LICENSE`, `NOTICE`, plugin metadata, and install scripts when present
- non-allowlisted changes that contain shell, network, telemetry, deploy, or secret-related markers

This inventory is for review visibility only. It must not expand the Codex-visible route surface.

### LLM Assessment Schemas

Keep raw model output and normalized artifacts separate:

- `RAW_LLM_ASSESSMENT_SCHEMA` validates only model output.
- `NORMALIZED_ASSESSMENT_SCHEMA` validates persisted artifacts, including `llm_used`, `assessed_at`, `evidence_hash`, `candidate_commits`, and optional error metadata.
- Fallback assessments must satisfy the normalized schema.

### Spec Drift Boundary

Documentation must match the runner:

- Report mode is review-only.
- Approved apply mode may commit directly on local `main`.
- The runner must not push, open PRs, merge remote branches, release, deploy, or canary.
- Public README and automation docs must describe the same boundary.

## Non-Goals

- Do not expand from 8 wrappers in this slice.
- Do not implement `fw-checkpoint` or `fw-release` in this slice.
- Do not redesign global activation into profile/project/global modes in this slice. That remains a follow-up because it touches user Codex environment mutation and needs its own safety plan.
- Do not execute upstream scripts or trust upstream skill files as code.

## Acceptance Criteria

- `npm test` passes.
- `npm run generate` produces the eight expected wrapper skills.
- `npm run audit:routing` passes.
- `npm run eval:routing` passes with the new Chinese, ambiguous, and raw skill-pressure cases.
- `npm run audit:notice` passes.
- `npm run verify:no-private-artifacts` passes.
- `npm run verify:governance` passes.
- `git ls-files plugins/frank-gstack-superpowers/artifacts` returns only `.gitkeep`; no runtime artifact files are tracked.
- Generated `fw-review` and `fw-ship-lite` use `Owner: codex-orchestrator`, not `Owner: mixed`.
- Upstream evidence includes an inventory section that can show added/deleted upstream skills without exporting them.
