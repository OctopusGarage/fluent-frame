import test from "node:test";
import assert from "node:assert/strict";
import { evaluate } from "../dependabot-merge.mjs";

function fixture() {
  const repo = "OctopusGarage/fluent-frame";
  const target = { number: 91, base: { ref: "dev", sha: "base" }, head: { sha: "candidate" } };
  const run = { head_sha: "candidate", pull_requests: [target], status: "completed", conclusion: "success" };
  const bot = { login: "dependabot[bot]" };
  const pr = { state: "open", user: bot, commits: 1, changed_files: 1, mergeable_state: "clean",
    head: { sha: run.head_sha, ref: "dependabot/npm_and_yarn/dev/npm-minor-patch-abc", repo: { full_name: repo } },
    base: { ...target.base } };
  const item = "  update-type: version-update:semver-minor\n  dependency-group: npm-minor-patch";
  const commit = { verification: { verified: true },
    message: "Bump\n---\nupdated-dependencies:\n- dependency-name: a\n" + item +
      "\n- dependency-name: b\n" + item.replace("minor\n", "patch\n") + "\n..." };
  const data = {
    "pulls/91": pr,
    "pulls/91/files?per_page=100": [{ filename: "pnpm-lock.yaml", status: "modified" }],
    "pulls/91/reviews?per_page=100": [],
    "commits/candidate": { author: bot, commit },
    "actions/workflows/ci.yml/runs?event=pull_request&head_sha=candidate": { workflow_runs: [structuredClone(run)] },
    "actions/workflows/gitleaks.yml/runs?event=pull_request&head_sha=candidate": { workflow_runs: [structuredClone(run)] },
  };
  const writes = [];
  let reads = 0;
  const state = { run, pr, commit, data, writes, latest: pr, evaluate: () => evaluate(run, repo, (path, body) => {
    if (body) { writes.push([path, body]); return { merged: true }; }
    if (path === "pulls/91" && ++reads > 1) return state.latest;
    return data[path];
  }) };
  return state;
}

test("squash only the verified head after both workflows pass", async () => {
  const f = fixture();
  await f.evaluate();
  assert.deepEqual(f.writes, [["pulls/91/merge", { sha: "candidate", merge_method: "squash" }]]);
});

for (const [name, mutate] of Object.entries({
  draft: f => f.pr.draft = true,
  main: f => f.pr.base.ref = "main",
  fork: f => f.pr.head.repo.full_name = "other/repo",
  human: f => f.pr.user = { login: "someone" },
  extraCommit: f => f.pr.commits++,
  unsigned: f => f.commit.verification.verified = false,
  missingMetadata: f => f.commit.message = "No metadata",
  mixedMajor: f => f.commit.message = f.commit.message.replace("semver-patch", "semver-major"),
  workflowEdit: f => f.data["pulls/91/files?per_page=100"][0].filename = ".github/workflows/ci.yml",
  blocked: f => f.pr.mergeable_state = "blocked",
  review: f => f.data["pulls/91/reviews?per_page=100"].push({ state: "CHANGES_REQUESTED" }),
  forcePush: f => f.latest = { ...f.pr, head: { ...f.pr.head, sha: "new" } },
  baseMoved: f => f.latest = { ...f.pr, base: { ref: "dev", sha: "new" } },
  failedCI: f => f.data["actions/workflows/ci.yml/runs?event=pull_request&head_sha=candidate"].workflow_runs[0].conclusion = "failure",
  missingScan: f => f.data["actions/workflows/gitleaks.yml/runs?event=pull_request&head_sha=candidate"].workflow_runs = [],
})) test("no merge: " + name, async () => {
  const f = fixture();
  mutate(f);
  await f.evaluate();
  assert.deepEqual(f.writes, []);
});
