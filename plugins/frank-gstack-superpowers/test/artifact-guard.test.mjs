import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promises as fs } from "node:fs";
import os from "node:os";
import test from "node:test";
import path from "node:path";
import { promisify } from "node:util";

import {
  findPrivateTrackedContent,
  findTrackedArtifactViolations,
} from "../scripts/verify-no-private-artifacts.mjs";

const execFileAsync = promisify(execFile);

async function initRepo() {
  const repoRoot = await fs.mkdtemp(path.join(os.tmpdir(), "artifact-guard-"));
  await execFileAsync("git", ["init", "-b", "main"], { cwd: repoRoot });
  await execFileAsync("git", ["config", "user.email", "test@example.com"], { cwd: repoRoot });
  await execFileAsync("git", ["config", "user.name", "Test"], { cwd: repoRoot });
  return repoRoot;
}

async function writeFile(repoRoot, relativePath, content) {
  const filePath = path.join(repoRoot, relativePath);
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, content, "utf8");
}

test("artifact guard allows only the artifacts .gitkeep file to be tracked", async () => {
  const repoRoot = await initRepo();
  try {
    await writeFile(repoRoot, "plugins/frank-gstack-superpowers/artifacts/.gitkeep", "\n");
    await writeFile(repoRoot, "plugins/frank-gstack-superpowers/artifacts/update-evidence.json", "{}\n");
    await execFileAsync("git", ["add", "."], { cwd: repoRoot });

    const violations = await findTrackedArtifactViolations(repoRoot);

    assert.deepEqual(violations, [
      {
        path: "plugins/frank-gstack-superpowers/artifacts/update-evidence.json",
        pattern: "tracked_runtime_artifact",
        line: 1,
        match: "tracked runtime artifact",
      },
    ]);
  } finally {
    await fs.rm(repoRoot, { recursive: true, force: true });
  }
});

test("artifact guard detects private runtime path markers in tracked text files", async () => {
  const repoRoot = await initRepo();
  try {
    await writeFile(repoRoot, "README.md", "safe docs\n");
    const userPath = "/" + "Users/frank/tmp/worktree";
    await writeFile(repoRoot, "state.json", `${JSON.stringify({ worktree: userPath })}\n`);
    await execFileAsync("git", ["add", "."], { cwd: repoRoot });

    const findings = await findPrivateTrackedContent(repoRoot);

    assert.ok(findings.some((finding) => finding.pattern === "absolute_user_path"));
    assert.ok(findings.some((finding) => finding.pattern === "absolute_runtime_key"));
  } finally {
    await fs.rm(repoRoot, { recursive: true, force: true });
  }
});

test("artifact guard ignores absolute-path examples inside raw upstream references", async () => {
  const repoRoot = await initRepo();
  try {
    const upstreamExamplePath = "/" + "Users/bob/secret/config";
    const localRuntimePath = "/" + "Users/frank/tmp/worktree";
    await writeFile(
      repoRoot,
      "plugins/frank-gstack-superpowers/references/upstreams/gstack/commits/example/_inventory.json",
      JSON.stringify({ excerpt: `scan("${upstreamExamplePath}")` }) + "\n",
    );
    await writeFile(
      repoRoot,
      "plugins/frank-gstack-superpowers/references/adapters/gstack/common-safety.md",
      `local path ${localRuntimePath}\n`,
    );
    await execFileAsync("git", ["add", "."], { cwd: repoRoot });

    const findings = await findPrivateTrackedContent(repoRoot);

    assert.ok(
      !findings.some((finding) => finding.path.includes("references/upstreams")),
      "raw upstream mirrors are untrusted reference material and may contain non-local example paths",
    );
    assert.ok(findings.some((finding) => finding.path.includes("references/adapters")));
  } finally {
    await fs.rm(repoRoot, { recursive: true, force: true });
  }
});
