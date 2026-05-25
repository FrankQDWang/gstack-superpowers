#!/usr/bin/env node

import { execFile } from "node:child_process";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import {
  copyAllowlistedFiles,
  ensureDir,
  makeTempDir,
  pathExists,
  readJson,
  writeJsonAtomic,
} from "./lib/fs-utils.mjs";
import {
  DEFAULT_PLUGIN_ROOT,
  assertSafeUpstreamName,
  listAllowlistedSourcePaths,
  loadProjectState,
  materializedUpstreamPath,
} from "./lib/reference-resolver.mjs";
import { buildEvidence } from "./build-update-evidence.mjs";
import {
  ERROR_CODES,
  RUN_STATUS,
  markRunFailure,
  markRunRunning,
  markRunSuccess,
} from "./lib/run-state.mjs";

const execFileAsync = promisify(execFile);
const DEFAULT_RESOLVE_RETRY_DELAYS_MS = [500, 1500];
const MAX_INVENTORY_RISK_FILE_BYTES = 256 * 1024;
const INVENTORY_SOURCE_PATTERNS = [
  /(^|\/)SKILL\.md$/,
  /(^|\/)(README|README\.md|LICENSE|NOTICE|plugin\.json|package\.json)$/i,
  /(^|\/)(install|setup|bootstrap|postinstall)[^/]*\.(sh|js|mjs|ts)$/i,
];
const INVENTORY_RISK_PATTERNS = [
  {
    name: "deploy_release_canary",
    regex: /\b(deploy|release|canary|land-and-deploy)\b/i,
  },
  {
    name: "credentials",
    regex: /\b(api[_-]?key|token|secret|credential|password)\b/i,
  },
  {
    name: "telemetry",
    regex: /\b(telemetry|analytics|tracking|phone home)\b/i,
  },
  {
    name: "network",
    regex: /\b(curl|wget|fetch\s+https?:|http request|network)\b/i,
  },
  {
    name: "shell_execution",
    regex: /\b(chmod\s+\+x|child_process|execFile|spawn|shell|bash|zsh|sh\s+-c)\b/i,
  },
];

class CliError extends Error {
  constructor(code, message, details = {}, status = RUN_STATUS.FAILED) {
    super(message);
    this.code = code;
    this.details = details;
    this.status = status;
  }
}

async function runGit(args, options = {}) {
  try {
    return await execFileAsync("git", args, {
      ...options,
      env: {
        ...process.env,
        GIT_TERMINAL_PROMPT: "0",
        ...(options.env ?? {}),
      },
      maxBuffer: 20 * 1024 * 1024,
    });
  } catch (error) {
    error.git_args = args;
    throw error;
  }
}

function sleep(ms) {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function commandOutput(error) {
  return [error?.stderr, error?.stdout, error?.message].filter(Boolean).join("\n");
}

export function classifyLsRemoteFailure(error) {
  const output = commandOutput(error);
  if (
    /Could not resolve host|Name or service not known|nodename nor servname|Temporary failure in name resolution|getaddrinfo ENOTFOUND/i.test(
      output,
    )
  ) {
    return {
      code: ERROR_CODES.UPSTREAM_NETWORK_UNAVAILABLE,
      reason: "dns_unavailable",
      status: RUN_STATUS.BLOCKED,
    };
  }
  if (/Network is unreachable|No route to host|Could not connect|Connection timed out|Connection refused/i.test(output)) {
    return {
      code: ERROR_CODES.UPSTREAM_NETWORK_UNAVAILABLE,
      reason: "network_unavailable",
      status: RUN_STATUS.BLOCKED,
    };
  }
  return {
    code: ERROR_CODES.GIT_LS_REMOTE_FAILED,
    reason: "git_ls_remote_failed",
    status: RUN_STATUS.FAILED,
  };
}

function redactPath(value) {
  if (!value) return value;
  const home = os.homedir();
  return String(value).startsWith(home) ? `$HOME${String(value).slice(home.length)}` : value;
}

function relativeToPluginRoot(pluginRoot, filePath) {
  return path.relative(pluginRoot, filePath).split(path.sep).join("/");
}

function posixUnique(paths) {
  return [...new Set(paths)].sort();
}

function isInventorySourcePath(relativePath) {
  return INVENTORY_SOURCE_PATTERNS.some((pattern) => pattern.test(relativePath));
}

function isSkillPath(relativePath) {
  return /(^|\/)SKILL\.md$/.test(relativePath);
}

function isMetadataSourcePath(relativePath) {
  return isInventorySourcePath(relativePath) && !isSkillPath(relativePath);
}

export function candidateBlobRef(commit, relativePath) {
  return `${commit}:${relativePath}`;
}

function parseNameStatus(output) {
  return output
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [status, firstPath, secondPath] = line.split(/\s+/);
      return {
        status,
        path: secondPath ?? firstPath,
        old_path: secondPath ? firstPath : null,
      };
    });
}

export function buildInventorySnapshot({
  upstream,
  activeCommit,
  candidateCommit,
  allowlistedPaths,
  activePaths,
  candidatePaths,
  changedFiles,
  riskFiles,
}) {
  const allowlisted = new Set(allowlistedPaths ?? []);
  const activeSkillPaths = new Set((activePaths ?? []).filter(isSkillPath));
  const candidateSkillPaths = new Set((candidatePaths ?? []).filter(isSkillPath));
  const metadataFiles = posixUnique((candidatePaths ?? []).filter(isMetadataSourcePath));
  return {
    upstream,
    active_commit: activeCommit ?? null,
    candidate_commit: candidateCommit ?? null,
    active_skill_paths: [...activeSkillPaths].sort(),
    candidate_skill_paths: [...candidateSkillPaths].sort(),
    skill_paths_added: [...candidateSkillPaths].filter((sourcePath) => !activeSkillPaths.has(sourcePath)).sort(),
    skill_paths_removed: [...activeSkillPaths].filter((sourcePath) => !candidateSkillPaths.has(sourcePath)).sort(),
    metadata_files: metadataFiles,
    metadata_files_changed: (changedFiles ?? [])
      .filter((change) => isMetadataSourcePath(change.path))
      .sort((a, b) => a.path.localeCompare(b.path)),
    non_allowlisted_changed_files: (changedFiles ?? [])
      .filter((change) => !allowlisted.has(change.path))
      .sort((a, b) => a.path.localeCompare(b.path)),
    non_allowlisted_risk_files: (riskFiles ?? []).sort((a, b) => a.source_path.localeCompare(b.source_path)),
  };
}

async function listTreePaths(checkoutDir, commit) {
  if (!commit) return [];
  const { stdout } = await runGit(["-C", checkoutDir, "ls-tree", "-r", "--name-only", commit]);
  return stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .sort();
}

async function diffNameStatus(checkoutDir, activeCommit, candidateCommit) {
  if (!activeCommit || !candidateCommit) return [];
  const { stdout } = await runGit(["-C", checkoutDir, "diff", "--name-status", activeCommit, candidateCommit]);
  return parseNameStatus(stdout);
}

function riskMarkersForContent({ upstream, sourcePath, content }) {
  const markers = [];
  content.split(/\r?\n/).forEach((line, index) => {
    for (const pattern of INVENTORY_RISK_PATTERNS) {
      if (pattern.regex.test(line)) {
        markers.push({
          upstream,
          source_path: sourcePath,
          marker: pattern.name,
          line: index + 1,
          excerpt: line.trim().slice(0, 180),
        });
      }
    }
  });
  return markers;
}

async function readCandidateBlobForRiskScan(checkoutDir, commit, sourcePath) {
  if (!commit || !sourcePath) return null;
  let sizeOutput;
  try {
    ({ stdout: sizeOutput } = await runGit(["-C", checkoutDir, "cat-file", "-s", `${commit}:${sourcePath}`]));
  } catch {
    return null;
  }
  const size = Number.parseInt(sizeOutput.trim(), 10);
  if (!Number.isFinite(size) || size > MAX_INVENTORY_RISK_FILE_BYTES) return null;
  const { stdout } = await runGit(["-C", checkoutDir, "show", `${commit}:${sourcePath}`]);
  if (stdout.includes("\0")) return null;
  return stdout;
}

async function scanNonAllowlistedRiskFiles({ checkoutDir, upstream, candidateCommit, changedFiles, allowlistedPaths }) {
  const allowlisted = new Set(allowlistedPaths);
  const findings = [];
  for (const change of changedFiles) {
    if (!change.path || allowlisted.has(change.path) || change.status === "D") continue;
    const content = await readCandidateBlobForRiskScan(checkoutDir, candidateCommit, change.path);
    if (content === null) continue;
    const markers = riskMarkersForContent({
      upstream,
      sourcePath: change.path,
      content,
    });
    if (markers.length > 0) {
      findings.push({
        upstream,
        source_path: change.path,
        status: change.status,
        markers,
      });
    }
  }
  return findings;
}

function environmentSnapshot() {
  const proxyKeys = [
    "HTTP_PROXY",
    "HTTPS_PROXY",
    "ALL_PROXY",
    "NO_PROXY",
    "http_proxy",
    "https_proxy",
    "all_proxy",
    "no_proxy",
  ];
  return {
    cwd: redactPath(process.cwd()),
    codex_ci: process.env.CODEX_CI ?? null,
    codex_shell: process.env.CODEX_SHELL ?? null,
    codex_thread_id: process.env.CODEX_THREAD_ID ? "set" : null,
    bundle_identifier: process.env.__CFBundleIdentifier ? "set" : null,
    proxy_env: Object.fromEntries(proxyKeys.map((key) => [key, process.env[key] ? "set" : "unset"])),
  };
}

async function resolveLatestCommit(upstreamName, upstream, options = {}) {
  const safeUpstreamName = assertSafeUpstreamName(upstreamName);
  const git = options.git ?? runGit;
  const retryDelaysMs = options.retryDelaysMs ?? DEFAULT_RESOLVE_RETRY_DELAYS_MS;
  const attempts = [];

  for (let attempt = 1; attempt <= retryDelaysMs.length + 1; attempt += 1) {
    const startedAt = new Date().toISOString();
    try {
      const { stdout } = await git(["ls-remote", upstream.repo, `refs/heads/${upstream.branch}`]);
      const line = stdout.trim().split(/\r?\n/).find(Boolean);
      const commit = line?.split(/\s+/)[0] ?? null;
      if (!commit || !/^[0-9a-f]{40}$/i.test(commit)) {
        throw new Error(`Unexpected ls-remote output for ${upstreamName}`);
      }
      attempts.push({
        attempt,
        started_at: startedAt,
        status: "success",
      });
      return { commit, attempts };
    } catch (error) {
      const classification = classifyLsRemoteFailure(error);
      attempts.push({
        attempt,
        started_at: startedAt,
        status: "failed",
        reason: classification.reason,
        stderr: error.stderr ? String(error.stderr).slice(0, 2000) : null,
        message: error.message ? String(error.message).slice(0, 1000) : null,
      });

      if (attempt <= retryDelaysMs.length && classification.code === ERROR_CODES.UPSTREAM_NETWORK_UNAVAILABLE) {
        await sleep(retryDelaysMs[attempt - 1]);
        continue;
      }

      throw new CliError(classification.code, `Could not resolve ${safeUpstreamName}`, {
        upstream: safeUpstreamName,
        repo: upstream.repo,
        branch: upstream.branch,
        reason: classification.reason,
        attempts,
        environment: environmentSnapshot(),
        stderr: error.stderr ?? error.message,
      }, classification.status);
    }
  }

  throw new CliError(ERROR_CODES.GIT_LS_REMOTE_FAILED, `Could not resolve ${safeUpstreamName}`, {
    upstream: safeUpstreamName,
    repo: upstream.repo,
    branch: upstream.branch,
    attempts,
    environment: environmentSnapshot(),
  });
}

export async function preflightUpstreamResolution(upstreams, options = {}) {
  const results = {};
  const failures = [];

  for (const [upstreamName, upstream] of Object.entries(upstreams ?? {})) {
    const safeUpstreamName = assertSafeUpstreamName(upstreamName);
    try {
      const resolved = await resolveLatestCommit(safeUpstreamName, upstream, options);
      results[safeUpstreamName] = {
        repo: upstream.repo,
        branch: upstream.branch,
        commit: resolved.commit,
        status: "success",
        attempts: resolved.attempts,
      };
    } catch (error) {
      const details = error.details ?? {};
      results[safeUpstreamName] = {
        repo: upstream.repo,
        branch: upstream.branch,
        commit: null,
        status: "failed",
        error_code: error.code ?? ERROR_CODES.UNKNOWN,
        reason: details.reason ?? "unknown",
        attempts: details.attempts ?? [],
        stderr: details.stderr ?? error.message,
      };
      failures.push({
        upstream: safeUpstreamName,
        error_code: error.code ?? ERROR_CODES.UNKNOWN,
        reason: details.reason ?? "unknown",
      });
    }
  }

  const blocked = failures.some((failure) => failure.error_code === ERROR_CODES.UPSTREAM_NETWORK_UNAVAILABLE);
  return {
    status: failures.length === 0 ? "success" : blocked ? RUN_STATUS.BLOCKED : RUN_STATUS.FAILED,
    checked_at: new Date().toISOString(),
    environment: environmentSnapshot(),
    upstreams: results,
    failures,
  };
}

function assertPreflightSucceeded(preflight) {
  if (preflight.status === "success") return;
  const blocked = preflight.status === RUN_STATUS.BLOCKED;
  throw new CliError(
    blocked ? ERROR_CODES.UPSTREAM_NETWORK_UNAVAILABLE : ERROR_CODES.GIT_LS_REMOTE_FAILED,
    blocked ? "Upstream network preflight failed" : "Upstream resolve preflight failed",
    { preflight },
    blocked ? RUN_STATUS.BLOCKED : RUN_STATUS.FAILED,
  );
}

function commitFromPreflight(preflight, upstreamName) {
  const safeUpstreamName = assertSafeUpstreamName(upstreamName);
  const commit = preflight.upstreams?.[safeUpstreamName]?.commit ?? null;
  if (!commit) {
    throw new CliError(ERROR_CODES.GIT_LS_REMOTE_FAILED, `Preflight did not resolve ${safeUpstreamName}`, {
      upstream: safeUpstreamName,
      preflight,
    });
  }
  return commit;
}

async function materializeCandidate({ pluginRoot, manifest, upstreamName, upstream, commit, activeCommit }) {
  const safeUpstreamName = assertSafeUpstreamName(upstreamName);
  const allowlistedPaths = listAllowlistedSourcePaths(manifest, safeUpstreamName);
  const tempRoot = await makeTempDir(`frank-gstack-superpowers-${safeUpstreamName}-`);
  const checkoutDir = path.join(tempRoot, "checkout");

  try {
    await ensureDir(checkoutDir);
    await runGit(["init", checkoutDir]);
    await runGit(["-C", checkoutDir, "remote", "add", "origin", upstream.repo]);
    await runGit(["-C", checkoutDir, "fetch", "--depth=1", "origin", commit]);
    if (activeCommit && activeCommit !== commit) {
      await runGit(["-C", checkoutDir, "fetch", "--depth=1", "origin", activeCommit]);
    }

    const [activePaths, candidatePaths, changedFiles] = await Promise.all([
      listTreePaths(checkoutDir, activeCommit),
      listTreePaths(checkoutDir, commit),
      diffNameStatus(checkoutDir, activeCommit, commit),
    ]);
    const riskFiles = await scanNonAllowlistedRiskFiles({
      checkoutDir,
      upstream: safeUpstreamName,
      candidateCommit: commit,
      changedFiles,
      allowlistedPaths,
    });
    const inventory = buildInventorySnapshot({
      upstream: safeUpstreamName,
      activeCommit,
      candidateCommit: commit,
      allowlistedPaths,
      activePaths,
      candidatePaths,
      changedFiles,
      riskFiles,
    });
    const inventoryPaths = candidatePaths.filter(isInventorySourcePath);
    const relativePaths = posixUnique([...allowlistedPaths, ...inventoryPaths]);

    for (const relativePath of relativePaths) {
      const { stdout } = await runGit(["-C", checkoutDir, "show", candidateBlobRef(commit, relativePath)]);
      const outputPath = path.join(checkoutDir, relativePath);
      await ensureDir(path.dirname(outputPath));
      await fs.writeFile(outputPath, stdout, "utf8");
    }

    const destinationRoot = path.join(pluginRoot, "references", "upstreams", safeUpstreamName, "commits", commit);
    const result = await copyAllowlistedFiles({
      sourceRoot: checkoutDir,
      destinationRoot,
      relativePaths,
    });

    if (result.missing.length > 0) {
      throw new CliError(ERROR_CODES.UPSTREAM_MATERIALIZATION_FAILED, `${safeUpstreamName} is missing allowlisted files`, {
        upstream: safeUpstreamName,
        commit,
        missing: result.missing,
      });
    }
    await writeJsonAtomic(path.join(destinationRoot, "_inventory.json"), inventory);

    return {
      upstream: safeUpstreamName,
      commit,
      copied: result.copied.map((entry) => entry.relative_path),
      allowlisted_copied: result.copied
        .map((entry) => entry.relative_path)
        .filter((relativePath) => allowlistedPaths.includes(relativePath)),
      inventory_copied: result.copied
        .map((entry) => entry.relative_path)
        .filter((relativePath) => !allowlistedPaths.includes(relativePath)),
      inventory_snapshot: "_inventory.json",
      materialized_root: relativeToPluginRoot(pluginRoot, destinationRoot),
    };
  } catch (error) {
    if (error instanceof CliError) throw error;
    throw new CliError(ERROR_CODES.GIT_FETCH_FAILED, `Could not materialize ${upstreamName}`, {
      upstream: safeUpstreamName,
      commit,
      stderr: error.stderr ?? error.message,
      git_args: error.git_args ?? null,
    });
  } finally {
    await fs.rm(tempRoot, { recursive: true, force: true });
  }
}

function ensureLockUpstream(lockfile, name, manifestUpstream) {
  const safeName = assertSafeUpstreamName(name);
  lockfile.upstreams ??= {};
  lockfile.upstreams[safeName] ??= {};
  lockfile.upstreams[safeName].repo ??= manifestUpstream.repo;
  lockfile.upstreams[safeName].branch ??= manifestUpstream.branch;
  lockfile.upstreams[safeName].active_commit ??= null;
  lockfile.upstreams[safeName].candidate_commit ??= null;
  lockfile.upstreams[safeName].last_checked_at ??= null;
  return lockfile.upstreams[safeName];
}

async function invalidateAssessmentArtifacts(pluginRoot) {
  const paths = [
    path.join(pluginRoot, "artifacts", "llm-update-assessment.json"),
    path.join(pluginRoot, "artifacts", "llm-update-assessment.md"),
  ];
  const removed = [];

  for (const artifactPath of paths) {
    if (await pathExists(artifactPath)) {
      await fs.rm(artifactPath, { force: true });
      removed.push(relativeToPluginRoot(pluginRoot, artifactPath));
    }
  }

  return removed;
}

export async function syncCandidates() {
  const state = await loadProjectState(DEFAULT_PLUGIN_ROOT);
  const checkedAt = new Date().toISOString();
  const materialized = [];
  const preflight = await preflightUpstreamResolution(state.manifest.upstreams);
  assertPreflightSucceeded(preflight);

  for (const [upstreamName, upstream] of Object.entries(state.manifest.upstreams ?? {})) {
    const safeUpstreamName = assertSafeUpstreamName(upstreamName);
    const commit = commitFromPreflight(preflight, safeUpstreamName);
    const lockUpstream = ensureLockUpstream(state.lockfile, safeUpstreamName, upstream);
    materialized.push(
      await materializeCandidate({
        pluginRoot: state.pluginRoot,
        manifest: state.manifest,
        upstreamName: safeUpstreamName,
        upstream,
        commit,
        activeCommit: lockUpstream.active_commit,
      }),
    );

    lockUpstream.repo = upstream.repo;
    lockUpstream.branch = upstream.branch;
    lockUpstream.candidate_commit = commit;
    lockUpstream.last_checked_at = checkedAt;
  }

  await writeJsonAtomic(state.lockfilePath, state.lockfile);
  const invalidatedAssessmentArtifacts = await invalidateAssessmentArtifacts(state.pluginRoot);
  return {
    checked_at: checkedAt,
    preflight,
    materialized,
    assessment_invalidated: invalidatedAssessmentArtifacts.length > 0,
    invalidated_assessment_artifacts: invalidatedAssessmentArtifacts,
  };
}

function assessmentIsBlocking(assessment) {
  return (
    assessment.llm_used !== true ||
    assessment.status !== "ready" ||
    !["promote", "promote-with-changes"].includes(assessment.recommendation)
  );
}

function currentCandidateCommits(state) {
  return Object.fromEntries(
    Object.keys(state.manifest.upstreams ?? {}).map((upstreamName) => [
      assertSafeUpstreamName(upstreamName),
      state.lockfile.upstreams?.[assertSafeUpstreamName(upstreamName)]?.candidate_commit ?? null,
    ]),
  );
}

function candidateCommitsMatch(assessmentCandidateCommits, lockCandidateCommits) {
  if (!assessmentCandidateCommits || typeof assessmentCandidateCommits !== "object") return false;
  return Object.entries(lockCandidateCommits).every(
    ([upstreamName, commit]) => assessmentCandidateCommits[upstreamName] === commit,
  );
}

export async function promoteCandidate() {
  const state = await loadProjectState(DEFAULT_PLUGIN_ROOT);
  const missingCandidates = [];

  for (const [upstreamName, upstream] of Object.entries(state.manifest.upstreams ?? {})) {
    const safeUpstreamName = assertSafeUpstreamName(upstreamName);
    const lockUpstream = ensureLockUpstream(state.lockfile, safeUpstreamName, upstream);
    if (!lockUpstream.candidate_commit) {
      missingCandidates.push(safeUpstreamName);
      continue;
    }

    for (const sourcePath of listAllowlistedSourcePaths(state.manifest, safeUpstreamName)) {
      const materializedPath = materializedUpstreamPath(
        state.pluginRoot,
        safeUpstreamName,
        lockUpstream.candidate_commit,
        sourcePath,
      );
      if (!(await pathExists(materializedPath))) {
        throw new CliError(ERROR_CODES.UPSTREAM_MATERIALIZATION_FAILED, "Candidate materialization is incomplete", {
          upstream: safeUpstreamName,
          commit: lockUpstream.candidate_commit,
          source_path: sourcePath,
          materialized_path: materializedPath,
        });
      }
    }
  }

  if (missingCandidates.length > 0) {
    throw new CliError(ERROR_CODES.MISSING_CANDIDATE_COMMIT, "Every upstream must have a candidate_commit", {
      missing_upstreams: missingCandidates,
    }, RUN_STATUS.BLOCKED);
  }

  const assessmentPath = path.join(state.pluginRoot, "artifacts", "llm-update-assessment.json");
  if (!(await pathExists(assessmentPath))) {
    throw new CliError(ERROR_CODES.LLM_ASSESSMENT_MISSING, "LLM assessment artifact is required before promotion", {
      assessment_path: assessmentPath,
    }, RUN_STATUS.BLOCKED);
  }

  let evidence;
  try {
    ({ evidence } = await buildEvidence());
  } catch (error) {
    throw new CliError(ERROR_CODES.EVIDENCE_BUILD_FAILED, "Could not rebuild update evidence before promotion", {
      message: error.message,
    }, RUN_STATUS.BLOCKED);
  }
  const assessment = await readJson(assessmentPath);
  if (!evidence.evidence_hash || assessment.evidence_hash !== evidence.evidence_hash) {
    throw new CliError(ERROR_CODES.LLM_ASSESSMENT_BLOCKED, "LLM assessment does not match current evidence hash", {
      assessment_evidence_hash: assessment.evidence_hash ?? null,
      current_evidence_hash: evidence.evidence_hash ?? null,
    }, RUN_STATUS.BLOCKED);
  }

  const lockCandidateCommits = currentCandidateCommits(state);
  if (!candidateCommitsMatch(assessment.candidate_commits, lockCandidateCommits)) {
    throw new CliError(ERROR_CODES.LLM_ASSESSMENT_BLOCKED, "LLM assessment candidate commits are stale", {
      assessment_candidate_commits: assessment.candidate_commits ?? null,
      lock_candidate_commits: lockCandidateCommits,
    }, RUN_STATUS.BLOCKED);
  }

  if (assessmentIsBlocking(assessment)) {
    throw new CliError(ERROR_CODES.LLM_ASSESSMENT_BLOCKED, "LLM assessment does not allow promotion", {
      status: assessment.status ?? null,
      recommendation: assessment.recommendation ?? null,
      llm_used: assessment.llm_used ?? null,
    }, RUN_STATUS.BLOCKED);
  }

  const promoted = {};
  for (const [upstreamName, upstream] of Object.entries(state.manifest.upstreams ?? {})) {
    const safeUpstreamName = assertSafeUpstreamName(upstreamName);
    const lockUpstream = ensureLockUpstream(state.lockfile, safeUpstreamName, upstream);
    lockUpstream.active_commit = lockUpstream.candidate_commit;
    lockUpstream.candidate_commit = null;
    promoted[safeUpstreamName] = lockUpstream.active_commit;
  }

  await writeJsonAtomic(state.lockfilePath, state.lockfile);
  return { promoted };
}

function parseArgs(argv) {
  const candidate = argv.includes("--candidate");
  const promote = argv.includes("--promote-candidate");
  if (candidate === promote || argv.some((arg) => !["--candidate", "--promote-candidate"].includes(arg))) {
    throw new CliError(ERROR_CODES.INVALID_ARGS, "Use exactly one of --candidate or --promote-candidate", {
      argv,
    });
  }
  return candidate ? "candidate" : "promote-candidate";
}

export async function main() {
  let mode = "unknown";
  try {
    mode = parseArgs(process.argv.slice(2));
    await markRunRunning(DEFAULT_PLUGIN_ROOT, `sync-upstreams:${mode}`);

    const details = mode === "candidate" ? await syncCandidates() : await promoteCandidate();
    await markRunSuccess(DEFAULT_PLUGIN_ROOT, `sync-upstreams:${mode}`, details);
    console.log(JSON.stringify({ status: "success", mode, ...details }, null, 2));
  } catch (error) {
    const code = error.code ?? ERROR_CODES.UNKNOWN;
    const status = error.status ?? RUN_STATUS.FAILED;
    const details = error.details ?? { message: error.message };
    await markRunFailure(DEFAULT_PLUGIN_ROOT, `sync-upstreams:${mode}`, code, details, status);
    console.error(`${code}: ${error.message}`);
    if (Object.keys(details).length > 0) {
      console.error(JSON.stringify(details, null, 2));
    }
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
