import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import test from "node:test";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "../../..");
const runnerPath = path.join(repoRoot, "scripts/weekly-upstream-sync-runner.sh");

async function readRunner() {
  return fs.readFile(runnerPath, "utf8");
}

test("weekly upstream sync runner defaults to report mode and requires explicit apply for promotion", async () => {
  const source = await readRunner();

  assert.match(source, /MODE="\$\{WEEKLY_SYNC_MODE:-report\}"/);
  assert.match(source, /--apply\)/);
  assert.match(source, /--report\)/);
  assert.match(source, /Branch policy: `main-only`/);
  assert.match(source, /ensure_source_repo_ready/);
  assert.doesNotMatch(source, /BRANCH="\$\{BRANCH:-/);
  assert.doesNotMatch(source, /worktree add/);
  assert.doesNotMatch(source, /git switch -c/);

  const reportGate = source.indexOf('if [ "$MODE" = "report" ]; then');
  const promote = source.indexOf("npm run sync:upstreams -- --promote-candidate");
  assert.ok(reportGate > -1, "runner should stop in report mode before apply-only steps");
  assert.ok(promote > -1, "runner should retain explicit apply promotion support");
  assert.ok(reportGate < promote, "report stop must happen before candidate promotion");
});

test("weekly upstream sync apply updates local main and does not push or open PRs", async () => {
  const source = await readRunner();

  assert.match(source, /ensure_source_repo_ready/);
  assert.match(source, /git commit -m "\$COMMIT_TITLE"/);
  assert.match(source, /Weekly upstream sync was committed directly on local main/);
  assert.match(source, /push、PR、release、deploy 需要单独明确批准/);
  assert.doesNotMatch(source, /merge --ff-only "\$BRANCH"/);
  assert.doesNotMatch(source, /git push/);
  assert.doesNotMatch(source, /gh -R/);
  assert.doesNotMatch(source, /pr create/);
  assert.doesNotMatch(source, /PR_URL/);
});

test("weekly upstream sync runner installs missing dependencies before npm scripts", async () => {
  const source = await readRunner();

  assert.match(source, /node_modules\/ajv/);
  assert.match(source, /npm install/);

  const dependencyCheck = source.indexOf('node_modules/ajv');
  const candidate = source.indexOf("npm run sync:upstreams -- --candidate");
  assert.ok(dependencyCheck > -1);
  assert.ok(candidate > -1);
  assert.ok(dependencyCheck < candidate, "dependencies should be present before npm scripts run");
});

test("weekly upstream sync runner does not force-add ignored runtime artifacts", async () => {
  const source = await readRunner();

  assert.doesNotMatch(source, /git add plugins\/frank-gstack-superpowers upstream-diff-report\.md/);
  assert.doesNotMatch(source, /git add -f/);
  assert.match(source, /git add plugins\/frank-gstack-superpowers ':!plugins\/frank-gstack-superpowers\/artifacts\/\*\*'/);
  assert.match(source, /git add plugins\/frank-gstack-superpowers\/artifacts\/\.gitkeep \|\| true/);
  assert.match(source, /git add NOTICE \|\| true/);
});

test("weekly upstream sync runner uses governance verification gates before report and apply commits", async () => {
  const source = await readRunner();

  assert.match(source, /npm run verify:no-private-artifacts/);
  assert.match(source, /npm run generate:notice/);
  assert.match(source, /npm run verify:governance/);

  const reportMode = source.indexOf('if [ "$MODE" = "report" ]; then');
  const reportGuard = source.indexOf("npm run verify:no-private-artifacts", reportMode);
  const reportFinish = source.indexOf("Review report is ready in the automation summary", reportMode);
  assert.ok(reportMode > -1);
  assert.ok(reportGuard > reportMode);
  assert.ok(reportFinish > reportGuard);
  assert.doesNotMatch(source, /chore: prepare weekly upstream sync report/);

  const promote = source.indexOf("npm run sync:upstreams -- --promote-candidate");
  const generateNotice = source.indexOf("npm run generate:notice", promote);
  const verifyGovernance = source.indexOf("npm run verify:governance", generateNotice);
  const applyCommit = source.indexOf("git commit -m \"$COMMIT_TITLE\"", verifyGovernance);
  assert.ok(promote > -1);
  assert.ok(generateNotice > promote);
  assert.ok(verifyGovernance > generateNotice);
  assert.ok(applyCommit > verifyGovernance);
});

test("weekly upstream sync runner avoids zsh readonly status variable", async () => {
  const source = await readRunner();

  assert.doesNotMatch(source, /local status=/);
  assert.match(source, /local run_status=/);
});

test("weekly upstream sync runner writes a concise Chinese brief instead of a report file", async () => {
  const source = await readRunner();

  assert.match(source, /build_review_summary/);
  assert.match(source, /REVIEW_SUMMARY/);
  assert.match(source, /- Brief: %s/);
  assert.match(source, /建议 .*wrapper/);
  assert.match(source, /gstack 候选/);
  assert.doesNotMatch(source, /REPORT_FILE=/);
  assert.doesNotMatch(source, /## 原始 Diff Report/);
});

test("weekly upstream sync runner cleans old local report state without branch cleanup", async () => {
  const source = await readRunner();

  assert.match(source, /cleanup_old_runner_state/);
  assert.match(source, /LOG_RETENTION_DAYS="\$\{LOG_RETENTION_DAYS:-30\}"/);
  assert.doesNotMatch(source, /REPORT_BRANCH_KEEP/);
  assert.doesNotMatch(source, /branch -D/);
  assert.doesNotMatch(source, /worktree prune/);
});

test("weekly upstream sync report mode restores temporary candidate changes", async () => {
  const source = await readRunner();

  assert.match(source, /restore_report_tracked_changes/);
  assert.match(source, /git restore --staged --worktree --/);
  assert.match(source, /plugins\/frank-gstack-superpowers\/upstreams\.lock\.json/);
  assert.match(source, /git clean -fd -- plugins\/frank-gstack-superpowers\/references\/upstreams/);
  assert.match(source, /no main changes were kept/);
});
