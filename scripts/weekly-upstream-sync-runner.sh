#!/usr/bin/env zsh
set -uo pipefail

AUTOMATION_ID="weekly-curated-workflow-upstream-sync"
SCRIPT_PATH="${0:A}"
SCRIPT_DIR="${SCRIPT_PATH:h}"
SOURCE_REPO="${SOURCE_REPO:-${SCRIPT_DIR:h}}"
AUTOMATION_DIR="${AUTOMATION_DIR:-$HOME/.codex/automations/$AUTOMATION_ID}"
MEMORY_FILE="$AUTOMATION_DIR/memory.md"
LOG_DIR="$AUTOMATION_DIR/logs"
BASE_BRANCH="${BASE_BRANCH:-main}"
RUN_TS="$(date '+%Y-%m-%d-%H%M%S')"
MODE="${WEEKLY_SYNC_MODE:-report}"
case "${1:-}" in
  --apply)
    MODE="apply"
    shift
    ;;
  --report)
    MODE="report"
    shift
    ;;
  "")
    ;;
  *)
    printf 'Usage: %s [--report|--apply]\n' "$0" >&2
    exit 64
    ;;
esac
if [ "$MODE" != "report" ] && [ "$MODE" != "apply" ]; then
  printf 'WEEKLY_SYNC_MODE must be report or apply; got %s\n' "$MODE" >&2
  exit 64
fi

COMMIT_TITLE="chore: sync curated workflow upstreams"
LOCK_DIR="$AUTOMATION_DIR/run.lock"
LOG_RETENTION_DAYS="${LOG_RETENTION_DAYS:-30}"

export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin:$HOME/.npm-global/bin:$HOME/.bun/bin:$PATH"
export GIT_TERMINAL_PROMPT=0

mkdir -p "$AUTOMATION_DIR" "$LOG_DIR"
LOG_FILE="$LOG_DIR/$RUN_TS.log"
SUMMARY_FILE="$AUTOMATION_DIR/last-run-summary.md"
REVIEW_SUMMARY=""

log() {
  printf '[%s] %s\n' "$(date '+%Y-%m-%d %H:%M:%S %Z')" "$*" | tee -a "$LOG_FILE"
}

append_memory() {
  {
    printf '\n## %s\n\n' "$(date '+%Y-%m-%d %H:%M:%S %Z')"
    cat "$SUMMARY_FILE"
  } >> "$MEMORY_FILE"
}

cleanup_old_runner_state() {
  find "$LOG_DIR" -type f -name '*.log' -mtime +"$LOG_RETENTION_DAYS" -delete 2>/dev/null || true
  rm -f "$AUTOMATION_DIR/last-review-report.md"
}

run() {
  log "+ (cd $SOURCE_REPO && $*)"
  (cd "$SOURCE_REPO" && "$@") >> "$LOG_FILE" 2>&1
}

restore_report_tracked_changes() {
  if [ "$MODE" != "report" ]; then
    return
  fi
  if [ ! -d "$SOURCE_REPO/.git" ]; then
    return
  fi

  run git restore --staged --worktree -- \
    plugins/frank-gstack-superpowers/upstreams.lock.json \
    plugins/frank-gstack-superpowers/references/upstreams \
    2>/dev/null || true
  run git clean -fd -- plugins/frank-gstack-superpowers/references/upstreams 2>/dev/null || true
}

finish() {
  local run_status="$1"
  local message="$2"
  restore_report_tracked_changes
  {
    printf -- '- Runner status: `%s`.\n' "$run_status"
    printf -- '- Message: %s\n' "$message"
    printf -- '- Source repo: `%s`.\n' "$SOURCE_REPO"
    printf -- '- Branch policy: `main-only`; no report/apply branches or worktrees are created.\n'
    printf -- '- Branch: `%s`.\n' "$BASE_BRANCH"
    printf -- '- Mode: `%s`.\n' "$MODE"
    if [ -n "$REVIEW_SUMMARY" ]; then
      printf -- '- Brief: %s\n' "$REVIEW_SUMMARY"
    fi
    printf -- '- Log: `%s`.\n' "$LOG_FILE"
  } > "$SUMMARY_FILE"
  append_memory
  cleanup_old_runner_state
  log "$message"
  rmdir "$LOCK_DIR" 2>/dev/null || true
}

ensure_dependencies() {
  if [ ! -d "$SOURCE_REPO/node_modules/ajv" ]; then
    run npm install || {
      finish failed "Could not install npm dependencies in source repo."
      exit 1
    }
  fi
}

ensure_source_repo_ready() {
  local current_branch
  current_branch="$(git -C "$SOURCE_REPO" branch --show-current)"
  if [ "$current_branch" != "$BASE_BRANCH" ]; then
    finish blocked "Weekly sync is main-only; source repo must be on $BASE_BRANCH, currently on $current_branch."
    exit 2
  fi
  if [ -n "$(git -C "$SOURCE_REPO" status --porcelain --untracked-files=all)" ]; then
    finish blocked "Weekly sync requires a clean $BASE_BRANCH checkout before it can run."
    exit 2
  fi
}

build_review_summary() {
  local evidence_json="$SOURCE_REPO/plugins/frank-gstack-superpowers/artifacts/update-evidence.json"
  local assessment_json="$SOURCE_REPO/plugins/frank-gstack-superpowers/artifacts/llm-update-assessment.json"

  node --input-type=module - "$evidence_json" "$assessment_json" "$MODE" <<'NODE'
import { existsSync, readFileSync } from "node:fs";

const [evidencePath, assessmentPath, mode] = process.argv.slice(2);
const readJson = (file) => (existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : null);
const evidence = readJson(evidencePath);
const assessment = readJson(assessmentPath);
const commits = evidence?.commits ?? {};
const policyViolations = evidence?.policy_violations ?? [];
const changedFiles = evidence?.changed_allowlisted_files ?? [];
const riskMarkers = evidence?.risk_markers ?? [];
const recommendation = assessment?.recommendation ?? "unknown";
const status = assessment?.status ?? "unknown";
const canApply = assessment?.llm_used === true && status === "ready" && ["promote", "promote-with-changes"].includes(recommendation);
const changedByUpstream = changedFiles.reduce((groups, change) => {
  const upstream = change.upstream ?? "unknown";
  groups[upstream] ??= [];
  groups[upstream].push(change);
  return groups;
}, {});
const shortName = (change) => String(change.source_path ?? change.skill_id ?? "unknown").replace(/^skills\//, "").replace(/\/SKILL\.md$/, "");
const adapterRequired = changedFiles.filter((change) => change.adapter_required === true);
const normalWrapperChanges = changedFiles.filter((change) => change.adapter_required !== true);
const gstack = commits.gstack ?? {};
const superpowers = commits.superpowers ?? {};
const gstackChanged = changedByUpstream.gstack?.length ?? 0;
const superpowersChanged = changedByUpstream.superpowers?.length ?? 0;
const readOnly = adapterRequired.map(shortName).join("、") || "无";
const action = canApply
  ? (mode === "apply" ? "已在本地 main 执行 apply" : "建议批准后在 main 上执行 apply")
  : "建议暂缓 apply";
const wrapperAdvice = normalWrapperChanges.length > 0
  ? "wrapper 不新增，只刷新现有引用和校验值，并保持阶段边界"
  : "wrapper 暂不需要变化";
console.log(
  `${action}：gstack 候选从 ${gstack.active_commit ?? "null"} 到 ${gstack.candidate_commit ?? "null"}，有 ${gstackChanged} 个跟踪文件变化；superpowers 候选 ${superpowers.candidate_commit ?? "null"}，变化 ${superpowersChanged} 个。建议 ${wrapperAdvice}；${readOnly} 继续只读，不暴露成可调用 wrapper。评估为 ${status}/${recommendation}，policy violations ${policyViolations.length}，风险线索 ${riskMarkers.length}。${mode === "apply" ? "本次只更新本地 main；push、PR、release、deploy 需要单独明确批准。" : "本次不建分支、不建 worktree、不提交；如同意，请回复批准后再运行本地 apply。"}`,
);
NODE
}

stage_plugin_changes() {
  run git add plugins/frank-gstack-superpowers ':!plugins/frank-gstack-superpowers/artifacts/**' || true
  run git add plugins/frank-gstack-superpowers/artifacts/.gitkeep || true
  run git add NOTICE || true
}

if ! mkdir "$LOCK_DIR" 2>/dev/null; then
  {
    printf -- '- Runner status: `blocked`.\n'
    printf -- '- Message: Another weekly upstream sync runner is already active.\n'
    printf -- '- Lock dir: `%s`.\n' "$LOCK_DIR"
    printf -- '- Log: `%s`.\n' "$LOG_FILE"
  } > "$SUMMARY_FILE"
  append_memory
  exit 75
fi

trap 'finish failed "Runner interrupted before completion."; exit 130' INT TERM

if [ ! -d "$SOURCE_REPO/.git" ]; then
  finish failed "Source repo is not a Git checkout."
  exit 1
fi

log "Starting main-only weekly curated workflow upstream sync runner."
log "Source repo: $SOURCE_REPO"
log "Branch: $BASE_BRANCH"
log "Mode: $MODE"

ensure_source_repo_ready
ensure_dependencies

run npm run sync:upstreams -- --candidate || {
  finish blocked "Candidate upstream sync failed; promotion was not attempted."
  exit 2
}

run npm run evidence:update || {
  finish blocked "Deterministic update evidence failed; promotion was not attempted."
  exit 2
}

run npm run llm:assess-updates || {
  finish blocked "LLM update assessment failed or was unavailable; promotion was not attempted."
  exit 2
}

ASSESSMENT_JSON="$SOURCE_REPO/plugins/frank-gstack-superpowers/artifacts/llm-update-assessment.json"
ALLOW_PROMOTION="$(node -e 'const fs=require("fs"); const p=process.argv[1]; const a=JSON.parse(fs.readFileSync(p,"utf8")); process.stdout.write(a.llm_used===true && a.status==="ready" && ["promote","promote-with-changes"].includes(a.recommendation) ? "yes" : "no");' "$ASSESSMENT_JSON")"

if [ "$ALLOW_PROMOTION" != "yes" ]; then
  run npm run diff:report || true
  REVIEW_SUMMARY="$(build_review_summary)" || {
    finish failed "Could not build review summary."
    exit 1
  }
  finish blocked "LLM assessment did not allow promotion; no main changes were kept."
  exit 2
fi

run npm run diff:report || {
  finish failed "Diff report generation failed."
  exit 1
}
REVIEW_SUMMARY="$(build_review_summary)" || {
  finish failed "Could not build review summary."
  exit 1
}

if [ "$MODE" = "report" ]; then
  run npm run verify:no-private-artifacts || {
    finish failed "Private artifact guard failed before report summary."
    exit 1
  }
  finish needs-user "Review report is ready in the automation summary; approval is required before local apply."
  exit 0
fi

run npm run sync:upstreams -- --promote-candidate || {
  finish blocked "Candidate promotion was blocked after LLM assessment."
  exit 2
}
run npm run generate || {
  finish failed "Wrapper regeneration failed."
  exit 1
}
run npm run generate:notice || {
  finish failed "NOTICE generation failed after promotion."
  exit 1
}
run npm run verify:governance || {
  finish failed "Governance verification failed after promotion."
  exit 1
}
run npm run diff:report || {
  finish failed "Diff report generation failed."
  exit 1
}
REVIEW_SUMMARY="$(build_review_summary)" || {
  finish failed "Could not build review summary."
  exit 1
}

stage_plugin_changes

if git -C "$SOURCE_REPO" diff --cached --quiet; then
  finish success "No upstream sync changes to apply locally."
  exit 0
fi

run git commit -m "$COMMIT_TITLE" || {
  finish failed "Could not commit weekly sync changes on local main."
  exit 1
}

finish success "Weekly upstream sync was committed directly on local main."
