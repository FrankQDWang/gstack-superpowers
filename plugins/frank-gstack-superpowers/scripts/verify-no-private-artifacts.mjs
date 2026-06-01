#!/usr/bin/env node

import { execFile } from "node:child_process";
import { promises as fs } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, "..", "..", "..");

const PRIVATE_PATTERNS = Object.freeze([
  {
    name: "absolute_user_path",
    regex: /\/Users\/[A-Za-z0-9._-]+(?:\/[^\s"'`)>,\]]*)?/g,
  },
  {
    name: "absolute_home_path",
    regex: /\/home\/[A-Za-z0-9._-]+(?:\/[^\s"'`)>,\]]*)?/g,
  },
  {
    name: "absolute_var_folders_path",
    regex: /\/var\/folders\/[^\s"'`)>,\]]+/g,
  },
  {
    name: "windows_user_path",
    regex: /[A-Za-z]:\\Users\\[^\\\s"']+(?:\\[^"'\s]*)?/g,
  },
  {
    name: "runtime_codex_thread_id",
    regex: /"codex_thread_id"\s*:\s*"[0-9a-f-]{20,}"/g,
  },
  {
    name: "runtime_bundle_identifier",
    regex: /"bundle_identifier"\s*:\s*"[A-Za-z0-9._-]+"/g,
  },
  {
    name: "absolute_materialized_root",
    regex: /"materialized_root"\s*:\s*"\//g,
  },
  {
    name: "absolute_runtime_key",
    regex: /"(?:worktree|source_repo|repo_root|log)"\s*:\s*"\/[^"]+"/g,
  },
]);

const ALLOWED_TRACKED_ARTIFACTS = new Set(["plugins/frank-gstack-superpowers/artifacts/.gitkeep"]);
const RAW_UPSTREAM_REFERENCE_PREFIX = "plugins/frank-gstack-superpowers/references/upstreams/";

function lineForOffset(source, offset) {
  return source.slice(0, offset).split(/\r?\n/).length;
}

async function trackedFiles(repoRoot = REPO_ROOT) {
  const { stdout } = await execFileAsync("git", ["ls-files", "-z"], {
    cwd: repoRoot,
    maxBuffer: 20 * 1024 * 1024,
  });
  return stdout.split("\0").filter(Boolean);
}

async function readTextIfText(repoRoot, relativePath) {
  const filePath = path.join(repoRoot, relativePath);
  const buffer = await fs.readFile(filePath);
  if (buffer.includes(0)) return null;
  return buffer.toString("utf8");
}

export async function findPrivateTrackedContent(repoRoot = REPO_ROOT) {
  const findings = [];
  for (const relativePath of await trackedFiles(repoRoot)) {
    if (relativePath.startsWith(RAW_UPSTREAM_REFERENCE_PREFIX)) continue;
    const source = await readTextIfText(repoRoot, relativePath);
    if (source === null) continue;
    for (const pattern of PRIVATE_PATTERNS) {
      pattern.regex.lastIndex = 0;
      for (const match of source.matchAll(pattern.regex)) {
        findings.push({
          path: relativePath,
          line: lineForOffset(source, match.index ?? 0),
          pattern: pattern.name,
          match: match[0].slice(0, 160),
        });
      }
    }
  }
  return findings;
}

export async function findTrackedArtifactViolations(repoRoot = REPO_ROOT) {
  const findings = [];
  for (const relativePath of await trackedFiles(repoRoot)) {
    if (!relativePath.startsWith("plugins/frank-gstack-superpowers/artifacts/")) continue;
    if (ALLOWED_TRACKED_ARTIFACTS.has(relativePath)) continue;
    findings.push({
      path: relativePath,
      line: 1,
      pattern: "tracked_runtime_artifact",
      match: "tracked runtime artifact",
    });
  }
  return findings;
}

export async function main() {
  const findings = [
    ...(await findTrackedArtifactViolations(REPO_ROOT)),
    ...(await findPrivateTrackedContent(REPO_ROOT)),
  ];
  if (findings.length > 0) {
    console.error(JSON.stringify({ status: "failed", findings }, null, 2));
    process.exitCode = 1;
    return;
  }
  console.log(JSON.stringify({ status: "success", findings: [] }, null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
