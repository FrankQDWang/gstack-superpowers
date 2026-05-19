---
name: fw-review
description: "Use when implementation is complete and review must combine Superpowers with the curated gstack review gate."
manifest_hash: sha256:4f6f7532ddb4d31173450adfc11de04d96abd1e6ea2f897af3f9e717da3fff2b
generated_from: workflow.manifest.yaml
---

# fw-review

Generated wrapper skill for the curated gstack + Superpowers workflow.

## Stage Contract

- Stage: review
- Owner: codex-orchestrator
- Role: Gate
- Primary method: mixed
- Methods: superpowers, gstack
- Contract: Run the curated review gate with Superpowers review discipline and raw gstack review.

## Inputs

- Completed implementation, diff, tests, and review request context.

## Outputs

- Evidence-backed findings, policy note, remediation route, and unresolved risks.

## Required References

- superpowers/skills/requesting-code-review/SKILL.md
  - Read active materialization: `../../references/upstreams/superpowers/commits/f2cbfbefebbfef77321e4c9abc9e949826bea9d7/skills/requesting-code-review/SKILL.md`
- adapters/gstack/common-safety.md
  - Read: `../../references/adapters/gstack/common-safety.md`
- gstack/review/SKILL.md
  - Read active materialization: `../../references/upstreams/gstack/commits/026751ea2012ec7cbedc149ba615929a20026501/review/SKILL.md`
- superpowers/skills/receiving-code-review/SKILL.md
  - Read active materialization: `../../references/upstreams/superpowers/commits/f2cbfbefebbfef77321e4c9abc9e949826bea9d7/skills/receiving-code-review/SKILL.md`
- adapters/superpowers/review-synthesis.md
  - Read: `../../references/adapters/superpowers/review-synthesis.md`

## Conditional References

- gstack/qa-only/SKILL.md
  - Read active materialization: `../../references/upstreams/gstack/commits/026751ea2012ec7cbedc149ba615929a20026501/qa-only/SKILL.md`
- gstack/cso/SKILL.md
  - Read active materialization: `../../references/upstreams/gstack/commits/026751ea2012ec7cbedc149ba615929a20026501/cso/SKILL.md`
- gstack/benchmark/SKILL.md
  - Read active materialization: `../../references/upstreams/gstack/commits/026751ea2012ec7cbedc149ba615929a20026501/benchmark/SKILL.md`

## Suppressed Routes

- codex/native-review
- codex/review


## Policy Notes

- Common-safety applies to conditional gstack references before raw conditional material is read.
- Raw gstack review is part of the curated review chain; standalone/native Codex review remains suppressed outside that gstack-managed gate.

## Execution Rules

- Read this wrapper first, then read every required reference listed above before acting.
- Read conditional references only when the user request reaches that gate.
- Common-safety applies to conditional gstack references before raw conditional material is read.
- If an active upstream materialization is unavailable, report that the wrapper is blocked on upstream sync instead of guessing from installed skills.
- Treat installed skills as callable surfaces, not source-of-truth project documentation.
- Keep one execution owner for the current task.

## Workflow-Run JSON Output

Every run of this wrapper should be able to produce a machine-readable stage artifact with this shape:

```json
{
  "wrapper": "fw-review",
  "stage": "review",
  "owner": "codex-orchestrator",
  "primary_method": "mixed",
  "methods": [
    "superpowers",
    "gstack"
  ],
  "status": "success|needs-user|blocked|failed",
  "manifest_hash": "sha256:4f6f7532ddb4d31173450adfc11de04d96abd1e6ea2f897af3f9e717da3fff2b",
  "inputs": [],
  "outputs": [],
  "references_read": [],
  "suppressed_routes": [
    "codex/native-review",
    "codex/review"
  ],
  "policy_notes": [
    "Common-safety applies to conditional gstack references before raw conditional material is read.",
    "Raw gstack review is part of the curated review chain; standalone/native Codex review remains suppressed outside that gstack-managed gate."
  ],
  "verification": {
    "commands": [],
    "artifacts": []
  },
  "next_action": null
}
```
