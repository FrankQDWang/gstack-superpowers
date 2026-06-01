---
name: fw-review
description: "Use when implementation is complete and review must combine Superpowers with the curated gstack review gate."
manifest_hash: sha256:722da5510ff9f23540666bbe6ae6ff5d44ab68a6a9e2a744847a699ef10f5b15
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
  - Read active materialization: `../../references/upstreams/superpowers/commits/6fd4507659784c351abbd2bc264c7162cfd386dc/skills/requesting-code-review/SKILL.md`
- adapters/gstack/common-safety.md
  - Read: `../../references/adapters/gstack/common-safety.md`
- gstack/review/SKILL.md
  - Read active materialization: `../../references/upstreams/gstack/commits/3bef43bc5ad85a3e46ce54db5ae6d0f7f181fef3/review/SKILL.md`
- superpowers/skills/receiving-code-review/SKILL.md
  - Read active materialization: `../../references/upstreams/superpowers/commits/6fd4507659784c351abbd2bc264c7162cfd386dc/skills/receiving-code-review/SKILL.md`
- adapters/superpowers/review-synthesis.md
  - Read: `../../references/adapters/superpowers/review-synthesis.md`

## Conditional References

- gstack/qa-only/SKILL.md
  - Read active materialization: `../../references/upstreams/gstack/commits/3bef43bc5ad85a3e46ce54db5ae6d0f7f181fef3/qa-only/SKILL.md`
- gstack/cso/SKILL.md
  - Read active materialization: `../../references/upstreams/gstack/commits/3bef43bc5ad85a3e46ce54db5ae6d0f7f181fef3/cso/SKILL.md`
- gstack/benchmark/SKILL.md
  - Read active materialization: `../../references/upstreams/gstack/commits/3bef43bc5ad85a3e46ce54db5ae6d0f7f181fef3/benchmark/SKILL.md`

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
  "manifest_hash": "sha256:722da5510ff9f23540666bbe6ae6ff5d44ab68a6a9e2a744847a699ef10f5b15",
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
