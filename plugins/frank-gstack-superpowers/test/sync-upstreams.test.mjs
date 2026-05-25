import assert from "node:assert/strict";
import test from "node:test";

import {
  buildInventorySnapshot,
  candidateBlobRef,
  classifyLsRemoteFailure,
  preflightUpstreamResolution,
} from "../scripts/sync-upstreams.mjs";
import { ERROR_CODES, RUN_STATUS } from "../scripts/lib/run-state.mjs";

const UPSTREAMS = {
  gstack: {
    repo: "https://github.com/garrytan/gstack.git",
    branch: "main",
  },
  superpowers: {
    repo: "https://github.com/obra/superpowers.git",
    branch: "main",
  },
};

test("ls-remote DNS failures are classified as blocked network preflight failures", () => {
  const classification = classifyLsRemoteFailure({
    stderr: "fatal: unable to access 'https://github.com/garrytan/gstack.git/': Could not resolve host: github.com",
  });

  assert.equal(classification.code, ERROR_CODES.UPSTREAM_NETWORK_UNAVAILABLE);
  assert.equal(classification.reason, "dns_unavailable");
  assert.equal(classification.status, RUN_STATUS.BLOCKED);
});

test("upstream preflight resolves all commits before candidate materialization", async () => {
  const calls = [];
  const git = async (args) => {
    calls.push(args);
    const repo = args[1];
    if (repo.includes("garrytan/gstack")) {
      return {
        stdout: "026751ea2012ec7cbedc149ba615929a20026501\trefs/heads/main\n",
      };
    }
    return {
      stdout: "f2cbfbefebbfef77321e4c9abc9e949826bea9d7\trefs/heads/main\n",
    };
  };

  const preflight = await preflightUpstreamResolution(UPSTREAMS, { git, retryDelaysMs: [] });

  assert.equal(preflight.status, "success");
  assert.equal(preflight.upstreams.gstack.commit, "026751ea2012ec7cbedc149ba615929a20026501");
  assert.equal(preflight.upstreams.superpowers.commit, "f2cbfbefebbfef77321e4c9abc9e949826bea9d7");
  assert.deepEqual(preflight.failures, []);
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[0], ["ls-remote", UPSTREAMS.gstack.repo, "refs/heads/main"]);
});

test("upstream preflight retries transient DNS failures and records attempts", async () => {
  let callCount = 0;
  const git = async () => {
    callCount += 1;
    if (callCount === 1) {
      throw Object.assign(new Error("git failed"), {
        stderr: "fatal: unable to access 'https://github.com/garrytan/gstack.git/': Could not resolve host: github.com",
      });
    }
    return {
      stdout: "026751ea2012ec7cbedc149ba615929a20026501\trefs/heads/main\n",
    };
  };

  const preflight = await preflightUpstreamResolution({ gstack: UPSTREAMS.gstack }, { git, retryDelaysMs: [0] });

  assert.equal(preflight.status, "success");
  assert.equal(preflight.upstreams.gstack.commit, "026751ea2012ec7cbedc149ba615929a20026501");
  assert.equal(preflight.upstreams.gstack.attempts.length, 2);
  assert.equal(preflight.upstreams.gstack.attempts[0].reason, "dns_unavailable");
  assert.equal(preflight.upstreams.gstack.attempts[1].status, "success");
});

test("upstream preflight reports blocked when DNS remains unavailable", async () => {
  const git = async () => {
    throw Object.assign(new Error("git failed"), {
      stderr: "fatal: unable to access 'https://github.com/garrytan/gstack.git/': Could not resolve host: github.com",
    });
  };

  const preflight = await preflightUpstreamResolution({ gstack: UPSTREAMS.gstack }, { git, retryDelaysMs: [0] });

  assert.equal(preflight.status, RUN_STATUS.BLOCKED);
  assert.equal(preflight.failures[0].error_code, ERROR_CODES.UPSTREAM_NETWORK_UNAVAILABLE);
  assert.equal(preflight.upstreams.gstack.error_code, ERROR_CODES.UPSTREAM_NETWORK_UNAVAILABLE);
  assert.equal(preflight.upstreams.gstack.reason, "dns_unavailable");
  assert.equal(preflight.upstreams.gstack.attempts.length, 2);
  assert.ok(preflight.environment);
});

test("upstream inventory snapshot reports added skills and non-allowlisted risk files", () => {
  const snapshot = buildInventorySnapshot({
    upstream: "gstack",
    activeCommit: "active",
    candidateCommit: "candidate",
    allowlistedPaths: ["office-hours/SKILL.md"],
    activePaths: ["office-hours/SKILL.md", "README.md"],
    candidatePaths: ["office-hours/SKILL.md", "new-skill/SKILL.md", "README.md", "scripts/install.sh"],
    changedFiles: [
      { status: "A", path: "new-skill/SKILL.md" },
      { status: "M", path: "README.md" },
      { status: "A", path: "scripts/install.sh" },
    ],
    riskFiles: [
      {
        upstream: "gstack",
        source_path: "scripts/install.sh",
        markers: [{ marker: "network", line: 1 }],
      },
    ],
  });

  assert.deepEqual(snapshot.skill_paths_added, ["new-skill/SKILL.md"]);
  assert.deepEqual(snapshot.skill_paths_removed, []);
  assert.deepEqual(snapshot.metadata_files, ["README.md", "scripts/install.sh"]);
  assert.deepEqual(snapshot.metadata_files_changed, [
    { status: "M", path: "README.md" },
    { status: "A", path: "scripts/install.sh" },
  ]);
  assert.deepEqual(snapshot.non_allowlisted_changed_files, [
    { status: "A", path: "new-skill/SKILL.md" },
    { status: "M", path: "README.md" },
    { status: "A", path: "scripts/install.sh" },
  ]);
  assert.equal(snapshot.non_allowlisted_risk_files.length, 1);
});

test("candidate materialization reads blobs from the candidate commit, not FETCH_HEAD", () => {
  const commit = "920a13a17f463c28a3db75cc27482affb13a4fee";

  assert.equal(candidateBlobRef(commit, "ios-clean/SKILL.md"), `${commit}:ios-clean/SKILL.md`);
});
