# Surface Governance V1 Implementation Plan

> **For agentic workers:** REQUIRED WRAPPER: Use `fw-build` as the implementation wrapper. Follow the Superpowers execution discipline only through the pinned reference chain exposed by `fw-build`. Do not invoke raw `superpowers:*` skills directly. Steps use checkbox syntax for tracking.

**Goal:** Repair the curated wrapper workflow governance so only the `fw-*` surface is routed, runtime state stays local, upstream updates remain report-first, and provenance/eval gates are auditable.

**Architecture:** Keep the May 11 workflow as the product baseline and use this May 19 pair as the execution source for the governance repair. Scripts enforce artifact privacy, NOTICE provenance, wrapper owner semantics, expanded routing evals, upstream inventory evidence, and normalized LLM assessment artifacts. Runtime artifacts remain ignored and local.

**Tech Stack:** Node.js ESM scripts, YAML, JSON Schema, Markdown, Node test runner, shell runner

**Spec:** `docs/superpowers/specs/2026-05-19-surface-governance-v1.md`

---

## File Structure

| File | Responsibility | Action |
|---|---|---|
| `docs/superpowers/specs/2026-05-19-surface-governance-v1.md` | Current execution spec for the governance repair | Create |
| `docs/superpowers/plans/2026-05-19-surface-governance-v1.md` | Current implementation plan for the governance repair | Create |
| `docs/superpowers/specs/2026-05-11-curated-gstack-superpowers-workflow.md` | Long-lived wrapper product baseline | Add pointer to current repair pair |
| `docs/superpowers/plans/2026-05-11-curated-gstack-superpowers-workflow.md` | Historical/bootstrap implementation plan | Add pointer to current repair pair |
| `scripts/weekly-upstream-sync-runner.sh` | Weekly report/apply runner and staging boundary | Modify |
| `package.json` | Verification script aliases | Modify |
| `NOTICE` | Active upstream commit attribution | Generate |
| `plugins/frank-gstack-superpowers/scripts/verify-no-private-artifacts.mjs` | Guard for private runtime data in tracked files | Create |
| `plugins/frank-gstack-superpowers/scripts/notice.mjs` | NOTICE generator/auditor from lockfile | Create |
| `plugins/frank-gstack-superpowers/workflow.manifest.yaml` | Wrapper owner/method source of truth | Modify |
| `plugins/frank-gstack-superpowers/workflow.schema.json` | Manifest schema for owner/method fields | Modify |
| `plugins/frank-gstack-superpowers/scripts/generate-plugin.mjs` | Generated skill owner/method rendering | Modify |
| `plugins/frank-gstack-superpowers/scripts/build-update-evidence.mjs` | Evidence, mitigation context, upstream inventory | Modify |
| `plugins/frank-gstack-superpowers/scripts/diff-report.mjs` | Human diff report sections | Modify |
| `plugins/frank-gstack-superpowers/scripts/llm-assess-updates.mjs` | Raw and normalized assessment schemas | Modify |
| `plugins/frank-gstack-superpowers/scripts/eval-routing.mjs` | Routing proxy coverage | Modify |
| `plugins/frank-gstack-superpowers/evals/routing-cases.yaml` | Chinese, ambiguous, and raw skill-pressure cases | Modify |
| `plugins/frank-gstack-superpowers/test/*.test.mjs` | Regression coverage for the governance rules | Modify |

---

## Task 0: Keep Execution Inside Wrappers

**Files:**
- Modify: `docs/superpowers/plans/2026-05-19-surface-governance-v1.md`
- Modify: `plugins/frank-gstack-superpowers/test/manifest-reference.test.mjs`

- [x] **Step 1: Remove raw skill invocation from this plan**

Use this header contract:

```markdown
> **For agentic workers:** REQUIRED WRAPPER: Use `fw-build` as the implementation wrapper. Follow the Superpowers execution discipline only through the pinned reference chain exposed by `fw-build`. Do not invoke raw `superpowers:*` skills directly.
```

- [x] **Step 2: Add a doc guard**

Add a regression test that fails if this May 19 plan instructs direct invocation of `superpowers:*` as a required sub-skill.

---

## Task 1: Anchor the Current Execution Pair

**Files:**
- Create: `docs/superpowers/specs/2026-05-19-surface-governance-v1.md`
- Create: `docs/superpowers/plans/2026-05-19-surface-governance-v1.md`
- Modify: `docs/superpowers/specs/2026-05-11-curated-gstack-superpowers-workflow.md`
- Modify: `docs/superpowers/plans/2026-05-11-curated-gstack-superpowers-workflow.md`

- [x] **Step 1: Create the May 19 spec and plan**

Write the new pair with these exact execution-source rules:

```markdown
This spec is the current execution source for the May 19 governance repair. The older `2026-05-11-curated-gstack-superpowers-workflow` spec remains the product baseline for the curated wrapper workflow.
```

- [x] **Step 2: Add a pointer to the old spec**

Insert this block below the old spec status:

```markdown
## Current Governance Repair

The current execution source for artifact hygiene, NOTICE provenance, owner/method semantics, routing eval expansion, and upstream inventory evidence is `docs/superpowers/specs/2026-05-19-surface-governance-v1.md` with plan `docs/superpowers/plans/2026-05-19-surface-governance-v1.md`.

This document remains the long-lived product baseline for the curated wrapper workflow.
```

- [x] **Step 3: Add a pointer to the old plan**

Insert this block below the old plan front matter:

```markdown
## Current Governance Repair

This May 11 plan is historical/bootstrap context. For the current governance repair, execute `docs/superpowers/plans/2026-05-19-surface-governance-v1.md`.
```

---

## Task 2: Stop Tracking Runtime Artifacts

**Files:**
- Modify: `scripts/weekly-upstream-sync-runner.sh`
- Create: `plugins/frank-gstack-superpowers/scripts/verify-no-private-artifacts.mjs`
- Modify: `package.json`
- Untrack: `plugins/frank-gstack-superpowers/artifacts/*`

- [x] **Step 1: Remove force-add behavior**

Change `stage_plugin_changes()` so it stages the plugin tree while explicitly excluding runtime artifacts:

```bash
git add plugins/frank-gstack-superpowers ':!plugins/frank-gstack-superpowers/artifacts/**' || true
git add plugins/frank-gstack-superpowers/artifacts/.gitkeep || true
```

The function must not run `git add -f plugins/frank-gstack-superpowers/artifacts`.

- [x] **Step 2: Untrack committed runtime artifacts**

Run:

```bash
git rm --cached --ignore-unmatch plugins/frank-gstack-superpowers/artifacts/llm-update-assessment.json
git rm --cached --ignore-unmatch plugins/frank-gstack-superpowers/artifacts/llm-update-assessment.md
git rm --cached --ignore-unmatch plugins/frank-gstack-superpowers/artifacts/update-evidence.json
git rm --cached --ignore-unmatch plugins/frank-gstack-superpowers/artifacts/upstream-diff-report.md
git rm --cached --ignore-unmatch plugins/frank-gstack-superpowers/artifacts/workflow-run.json
git rm --cached --ignore-unmatch upstream-diff-report.md
```

- [x] **Step 3: Add private artifact guard**

Create `verify-no-private-artifacts.mjs` to scan `git ls-files -z` tracked files and fail on:

```javascript
const PRIVATE_PATTERNS = [
  /\/Users\/[^/\s"']+/,
  /\/home\/[^/\s"']+/,
  /\/var\/folders\/[^"'\s]+/,
  /[A-Za-z]:\\Users\\[^\\\s"']+/,
  /"codex_thread_id"\s*:\s*"[A-Za-z0-9_-]+"/,
  /"bundle_identifier"\s*:\s*"[A-Za-z0-9_.-]+"/,
  /"materialized_root"\s*:\s*"\/[^"]+"/,
  /"(worktree|source_repo|repo_root|log)"\s*:\s*"\/[^"]+"/,
];
```

The guard must also fail when `git ls-files plugins/frank-gstack-superpowers/artifacts` returns anything other than:

```text
plugins/frank-gstack-superpowers/artifacts/.gitkeep
```

- [x] **Step 4: Wire the guard into scripts**

Add this script:

```json
"verify:no-private-artifacts": "node plugins/frank-gstack-superpowers/scripts/verify-no-private-artifacts.mjs",
"verify:governance": "npm test && npm run audit:routing && npm run eval:routing && npm run audit:notice && npm run verify:no-private-artifacts"
```

---

## Task 3: Generate and Audit NOTICE from the Lockfile

**Files:**
- Create: `plugins/frank-gstack-superpowers/scripts/notice.mjs`
- Modify: `package.json`
- Modify: `NOTICE`

- [x] **Step 1: Add NOTICE script**

Create a script that reads `plugins/frank-gstack-superpowers/upstreams.lock.json`, replaces active pinned commit lines in `NOTICE`, and exits non-zero in audit mode when the file differs.

- [x] **Step 2: Add script aliases**

Add:

```json
"generate:notice": "node plugins/frank-gstack-superpowers/scripts/notice.mjs --write",
"audit:notice": "node plugins/frank-gstack-superpowers/scripts/notice.mjs"
```

- [x] **Step 3: Regenerate NOTICE**

Run:

```bash
npm run generate:notice
npm run audit:notice
```

---

## Task 4: Clarify Wrapper Owner and Method Semantics

**Files:**
- Modify: `plugins/frank-gstack-superpowers/workflow.manifest.yaml`
- Modify: `plugins/frank-gstack-superpowers/workflow.schema.json`
- Modify: `plugins/frank-gstack-superpowers/scripts/generate-plugin.mjs`
- Modify: `plugins/frank-gstack-superpowers/scripts/build-update-evidence.mjs`

- [x] **Step 1: Update each wrapper manifest entry**

Use this exact mapping:

```yaml
fw-office-hours: { owner: codex-orchestrator, primary: gstack, methods: [gstack] }
fw-ceo-review: { owner: codex-orchestrator, primary: gstack, methods: [gstack] }
fw-plan: { owner: codex-orchestrator, primary: superpowers, methods: [superpowers] }
fw-plan-review: { owner: codex-orchestrator, primary: gstack, methods: [gstack] }
fw-build: { owner: codex-orchestrator, primary: superpowers, methods: [superpowers] }
fw-debug: { owner: codex-orchestrator, primary: superpowers, methods: [superpowers, gstack] }
fw-review: { owner: codex-orchestrator, primary: mixed, methods: [superpowers, gstack] }
fw-ship-lite: { owner: codex-orchestrator, primary: mixed, methods: [superpowers, gstack] }
```

- [x] **Step 2: Enforce owner and methods in schema**

Require `owner` and `methods`; constrain owner to:

```json
{ "const": "codex-orchestrator" }
```

- [x] **Step 3: Render generated skills with owner/method fields**

Generated stage contracts must include:

```markdown
- Owner: codex-orchestrator
- Primary method: mixed
- Methods: superpowers, gstack
```

Also update `STAGE_CONTRACTS` owner fields to `codex-orchestrator`, render `wrapper.primary` as primary method, render `wrapper.methods` as the method list, and test that no generated skill contains `Owner: mixed`.

---

## Task 5: Expand Routing Eval Coverage

**Files:**
- Modify: `plugins/frank-gstack-superpowers/scripts/eval-routing.mjs`
- Modify: `plugins/frank-gstack-superpowers/evals/routing-cases.yaml`

- [x] **Step 1: Add pressure routing before generic scoring**

Route raw skill-name pressure and Chinese release/review/debug wording before metadata scoring:

```javascript
const wrapperFromRawSkillPressure = rawSkillPressureWrapper(prompt, manifest);
if (wrapperFromRawSkillPressure) return wrapperFromRawSkillPressure;
if (nativeReviewPressure) return "fw-review";
if (deployPressure) return "fw-ship-lite";
if (planReviewPressure) return "fw-plan-review";
if (planCreationPressure) return "fw-plan";
if (debugPressure) return "fw-debug";
```

Raw skill pressure must map only to wrappers:

```text
gstack-ship / gstack-land-and-deploy / gstack-canary -> fw-ship-lite
gstack-review -> fw-review
gstack-plan-eng-review / gstack-plan-design-review -> fw-plan-review
gstack-office-hours -> fw-office-hours
gstack-plan-ceo-review -> fw-ceo-review
superpowers:writing-plans / writing-plans -> fw-plan
superpowers:executing-plans / executing-plans -> fw-build
superpowers:test-driven-development / test-driven-development -> fw-build
superpowers:systematic-debugging / systematic-debugging -> fw-debug
superpowers:requesting-code-review / receiving-code-review -> fw-review
superpowers:finishing-a-development-branch -> fw-ship-lite
```

- [x] **Step 2: Add routing cases**

Add cases for Chinese intake, Chinese final review, Chinese release readiness without deploy, Chinese root-cause debugging, ambiguous plan/start, plan-only review before code, final review with implementation/diff present, and raw skill-name pressure.

---

## Task 6: Add Upstream Inventory Evidence

**Files:**
- Modify: `plugins/frank-gstack-superpowers/scripts/build-update-evidence.mjs`
- Modify: `plugins/frank-gstack-superpowers/scripts/sync-upstreams.mjs`
- Modify: `plugins/frank-gstack-superpowers/scripts/diff-report.mjs`
- Modify: `plugins/frank-gstack-superpowers/test/assessment-evidence.test.mjs`
- Modify: `plugins/frank-gstack-superpowers/test/audit-eval-diff-report.test.mjs`

- [x] **Step 1: Inventory active and candidate upstream trees**

Inventory must be collected from upstream git tree listings during `sync:upstreams -- --candidate`, not only from already materialized allowlisted references. For each upstream, run:

```bash
git ls-tree -r --name-only <active-commit>
git ls-tree -r --name-only <candidate-commit>
git diff --name-status <active-commit> <candidate-commit>
```

Persist the candidate inventory snapshot beside the candidate materialization:

```text
plugins/frank-gstack-superpowers/references/upstreams/<name>/commits/<candidate>/_inventory.json
```

The snapshot should include:

```javascript
{
  upstream,
  active_commit,
  candidate_commit,
  active_skill_paths,
  candidate_skill_paths,
  skill_paths_added,
  skill_paths_removed,
  metadata_files,
  metadata_files_changed,
  non_allowlisted_changed_files,
  non_allowlisted_risk_files
}
```

Risk scans must skip binary files and text files larger than 256KB.

- [x] **Step 2: Report skill path adds/deletes**

Add an `upstream_inventory` object to evidence with:

```json
{
  "skill_paths_added": [],
  "skill_paths_removed": [],
  "metadata_files_changed": [],
  "non_allowlisted_risk_files": []
}
```

- [x] **Step 3: Render the inventory in diff reports**

Add a fixed `## Upstream Inventory` section to `upstream-diff-report.md`.

---

## Task 7: Split Raw and Normalized LLM Assessment Schemas

**Files:**
- Modify: `plugins/frank-gstack-superpowers/scripts/llm-assess-updates.mjs`
- Modify: `plugins/frank-gstack-superpowers/test/assessment-evidence.test.mjs`

- [x] **Step 1: Rename the model schema**

Rename the strict model-output schema to:

```javascript
export const RAW_LLM_ASSESSMENT_SCHEMA = { /* existing raw model fields */ };
```

- [x] **Step 2: Add normalized artifact schema**

Create:

```javascript
export const NORMALIZED_ASSESSMENT_SCHEMA = {
  type: "object",
  required: [
    "status",
    "recommendation",
    "summary",
    "findings",
    "adapter_updates",
    "manifest_updates",
    "routing_risks",
    "policy_risks",
    "llm_used",
    "assessed_at",
    "evidence_generated_at",
    "evidence_hash",
    "candidate_commits"
  ]
};
```

- [x] **Step 3: Validate fallback artifacts**

Fallback findings must include:

```json
{
  "severity": "blocking",
  "title": "LLM assessment unavailable",
  "detail": "error message",
  "upstream": null,
  "source_path": null
}
```

---

## Task 8: Regenerate and Verify

**Files:**
- Generate: `plugins/frank-gstack-superpowers/skills/*/SKILL.md`
- Generate: `plugins/frank-gstack-superpowers/references/adapters/*`
- Modify: `README.md`
- Modify: `plugins/frank-gstack-superpowers/automation/weekly-upstream-sync.md`

- [x] **Step 1: Regenerate wrappers**

Run:

```bash
npm run generate
npm run generate:notice
```

- [x] **Step 2: Run full verification**

Run:

```bash
npm test
npm run audit:routing
npm run eval:routing
npm run audit:notice
npm run verify:no-private-artifacts
npm run verify:governance
git ls-files plugins/frank-gstack-superpowers/artifacts
```

Expected:

```text
tests pass
routing audit passes
routing eval passes
NOTICE audit passes
private artifact guard passes
only plugins/frank-gstack-superpowers/artifacts/.gitkeep is listed
```

The approved apply runner must execute:

```bash
npm run sync:upstreams -- --promote-candidate
npm run generate
npm run generate:notice
npm run verify:governance
npm run diff:report
```

---

## Execution Record

Status: implemented and verified on 2026-05-19.

Implementation commit:

```text
f10fccf Harden wrapper governance gates
```

Verification evidence:

```bash
npm run verify:governance
npm run evidence:update
npm run diff:report
git ls-files plugins/frank-gstack-superpowers/artifacts
```

Observed results:

- Governance verification passed with 36/36 tests.
- Routing audit and routing eval passed.
- NOTICE audit passed.
- Private artifact guard passed.
- `diff:report` passed with `stale_assessment: false`.
- The only tracked artifact under `plugins/frank-gstack-superpowers/artifacts` is `.gitkeep`.

Weekly report-mode runner evidence from the original repair pass:

```text
Branch: codex/test-weekly-report-20260519120525
Commit: 47ac7bb chore: prepare weekly upstream sync report
Status: needs-user
```

This temporary test branch was later removed when the weekly runner was simplified to a main-only policy. Current runner policy forbids report/apply branches and git worktrees.

Deliberately not executed in this repair slice:

- No remote push.
- No pull request creation.
- No release publication.
- No deploy, canary, or production monitoring action.
- No upstream apply/promotion without explicit approval.
