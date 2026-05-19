#!/usr/bin/env node

import { promises as fs } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { DEFAULT_PLUGIN_ROOT, loadLockfile, repoRootFromPluginRoot } from "./lib/reference-resolver.mjs";
import { writeTextAtomic } from "./lib/fs-utils.mjs";

function replacePinnedCommit(source, upstreamName, commit) {
  const label = upstreamName === "gstack" ? "gstack" : "Superpowers";
  const pattern = new RegExp(`(- ${label}: [\\s\\S]*?Active pinned commit: )[^\\n]+`);
  if (!pattern.test(source)) {
    throw new Error(`NOTICE is missing an Active pinned commit line for ${label}`);
  }
  return source.replace(pattern, `$1${commit}`);
}

export async function expectedNotice(pluginRoot = DEFAULT_PLUGIN_ROOT) {
  const repoRoot = repoRootFromPluginRoot(pluginRoot);
  const noticePath = path.join(repoRoot, "NOTICE");
  const source = await fs.readFile(noticePath, "utf8");
  const { lockfile } = await loadLockfile(pluginRoot);
  const gstackCommit = lockfile.upstreams?.gstack?.active_commit;
  const superpowersCommit = lockfile.upstreams?.superpowers?.active_commit;
  if (!gstackCommit || !superpowersCommit) {
    throw new Error("upstreams.lock.json must have active commits for gstack and superpowers");
  }
  return replacePinnedCommit(replacePinnedCommit(source, "gstack", gstackCommit), "superpowers", superpowersCommit);
}

export async function main() {
  const write = process.argv.includes("--write");
  const repoRoot = repoRootFromPluginRoot(DEFAULT_PLUGIN_ROOT);
  const noticePath = path.join(repoRoot, "NOTICE");
  const expected = await expectedNotice(DEFAULT_PLUGIN_ROOT);
  const current = await fs.readFile(noticePath, "utf8");

  if (write) {
    await writeTextAtomic(noticePath, expected);
    console.log(JSON.stringify({ status: "success", wrote: "NOTICE" }, null, 2));
    return;
  }

  if (current !== expected) {
    console.error(JSON.stringify({ status: "failed", reason: "NOTICE pinned commits do not match upstreams.lock.json" }, null, 2));
    process.exitCode = 1;
    return;
  }
  console.log(JSON.stringify({ status: "success" }, null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
