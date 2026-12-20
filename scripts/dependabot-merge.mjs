import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const bot = "dependabot[bot]";
const allowedFile = /^(?:(?:(?:apps|packages)\/[\w-]+\/)?package\.json|pnpm-lock\.yaml)$/;

export function allowedCommit({ author, commit }) {
  if (author?.login !== bot || !commit.verification.verified) return false;
  const metadata = commit.message.split("\n---\nupdated-dependencies:\n")[1]?.split("\n...")[0];
  if (!metadata) return false;
  const updates = metadata.split(/^- dependency-name: /m);
  return updates.shift() === "" && updates.length > 0 && updates.every(update =>
    /^  update-type: version-update:semver-(minor|patch)$/m.test(update) &&
    /^  dependency-group: npm-minor-patch$/m.test(update));
}

export async function evaluate(run, repo, api) {
  const [target] = run.pull_requests;
  const sha = run.head_sha;
  if (run.pull_requests.length !== 1 || target.base.ref !== "dev" || target.head.sha !== sha)
    return "No matching dev PR";
  const path = "pulls/" + target.number;
  const eligible = pr => pr.state === "open" && !pr.draft && pr.user.login === bot &&
    pr.head.repo?.full_name === repo && pr.head.ref.startsWith("dependabot/npm_and_yarn/dev/") &&
    pr.head.sha === sha && pr.base.ref === "dev" && pr.base.sha === target.base.sha &&
    pr.commits === 1 && pr.changed_files > 0 && pr.changed_files <= 100;
  const pr = await api(path);
  if (!eligible(pr)) return "Requires manual review";
  if (!allowedCommit(await api("commits/" + sha))) return "Unverified or out-of-policy update";
  const files = await api(path + "/files?per_page=100");
  if (files.length !== pr.changed_files || files.some(f => f.status !== "modified" || !allowedFile.test(f.filename)))
    return "Unexpected file changes";

  for (const workflow of ["ci.yml", "gitleaks.yml"]) {
    const { workflow_runs: runs } = await api(
      "actions/workflows/" + workflow + "/runs?event=pull_request&head_sha=" + sha);
    const latest = runs.find(r => r.pull_requests.some(p =>
      p.number === target.number && p.base.sha === target.base.sha && p.head.sha === sha));
    if (latest?.status !== "completed" || latest.conclusion !== "success")
      return "Waiting for " + workflow;
  }
  const reviews = await api(path + "/reviews?per_page=100");
  if (reviews.length >= 100 || reviews.some(r => r.state === "CHANGES_REQUESTED"))
    return "Review required";
  const current = await api(path);
  if (!eligible(current) || current.mergeable_state !== "clean") return "PR changed or blocked";
  const result = await api(path + "/merge", { sha, merge_method: "squash" });
  if (!result.merged) throw Error(result.message);
  return "Merged #" + target.number;
}

if (import.meta.main) {
  const repo = process.env.GITHUB_REPOSITORY;
  const { workflow_run } = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, "utf8"));
  console.log(await evaluate(workflow_run, repo, (path, body) => {
    const args = ["api", "repos/" + repo + "/" + path];
    if (body) args.push("--method", "PUT", "--input", "-");
    return JSON.parse(execFileSync("gh", args, { input: JSON.stringify(body), encoding: "utf8" }));
  }));
}
