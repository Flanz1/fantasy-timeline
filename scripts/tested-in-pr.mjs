// Whether a commit on master is, file for file, what a pull request's checks already passed on. deploy.yml (job
// `tested`) asks before it runs the same browser check and the same tests again: a merge of an up-to-date branch gives
// master the very tree that ci.yml tested.
//
//   node scripts/tested-in-pr.mjs <sha>   prints the answer; in GitHub Actions also writes tested=true|false to
//                                         $GITHUB_OUTPUT
//
// Needs GITHUB_REPOSITORY and GH_TOKEN (contents, pull requests, issues and actions: read), and no npm ci. It answers "true"
// only when everything below holds. Anything else, an API error included, is "false", which runs the checks:
//  - the commit is the merge of a pull request from a branch of this repository;
//  - that branch held everything master had before the merge, so what ci.yml tested (branch merged with master) was the
//    branch itself;
//  - the commit's tree is the branch's tree;
//  - the pull request was always against the same base, and its branch had none against another: ci.yml would have tested
//    the branch merged with that one, and a run doesn't say which (its pull_requests is empty once they are closed);
//  - a ci.yml run on the branch's last commit passed, with the jobs in JOBS run and not skipped (e2e is, for docs).

import { appendFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** The jobs of ci.yml that have to have passed, by the name the API gives them (e2e is a called workflow). */
export const JOBS = ["check", "e2e / e2e"];

/** `api(path)` reads one address under /repos/{owner}/{repo}/. Resolves to { tested, why }. */
export async function testedInPullRequest(api, sha) {
  const no = (why) => ({ tested: false, why });
  const pull = (await api("pulls?state=closed&sort=updated&direction=desc&per_page=100")).find((p) => p.merged_at && p.merge_commit_sha === sha);
  if (!pull) return no("it is not the merge of a pull request");
  if (!pull.head.repo || pull.head.repo.full_name !== pull.base.repo.full_name) return no(`#${pull.number} came from a fork`);
  const head = pull.head.sha;
  const commit = await api(`git/commits/${sha}`);
  const { behind_by: behind } = await api(`compare/${commit.parents[0].sha}...${head}?per_page=1`);
  if (behind !== 0) return no(`#${pull.number} was behind master when it was merged`);
  if ((await api(`git/commits/${head}`)).tree.sha !== commit.tree.sha) return no(`#${pull.number} and the commit differ`);
  const events = await api(`issues/${pull.number}/events?per_page=100`);
  if (events.length >= 100 || events.some((e) => /base/.test(e.event))) return no(`#${pull.number} may have been against another base`);
  const siblings = await api(`pulls?state=all&head=${encodeURIComponent(`${pull.head.repo.owner.login}:${pull.head.ref}`)}&per_page=100`);
  if (!siblings.some((p) => p.number === pull.number) || siblings.length >= 100 || siblings.some((p) => p.base.ref !== pull.base.ref)) return no(`the branch of #${pull.number} may have had a pull request against another base`);
  const { workflow_runs: runs } = await api(`actions/workflows/ci.yml/runs?event=pull_request&status=success&head_sha=${head}&per_page=10`);
  for (const run of runs) {
    const { jobs } = await api(`actions/runs/${run.id}/jobs?per_page=100`);
    if (JOBS.every((name) => jobs.some((j) => j.name === name && j.conclusion === "success"))) return { tested: true, why: `#${pull.number} passed on the same files: ${run.html_url}` };
  }
  return no(`no run of ci.yml on #${pull.number} passed with ${JOBS.join(" and ")}`);
}

async function main(sha) {
  const { GITHUB_REPOSITORY: repo, GH_TOKEN: token, GITHUB_OUTPUT: output } = process.env;
  const api = async (rel) => {
    const r = await fetch(`https://api.github.com/repos/${repo}/${rel}`, {
      headers: { accept: "application/vnd.github+json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
      signal: AbortSignal.timeout(20_000),
    });
    if (!r.ok) throw new Error(`${r.status} for ${rel}`);
    return r.json();
  };
  let answer;
  try {
    answer = await testedInPullRequest(api, sha);
  } catch (e) {
    answer = { tested: false, why: `GitHub could not say (${e.message})` };
  }
  console.log(answer.tested ? `Already tested: ${answer.why}` : `Not tested yet: ${answer.why}`);
  if (output) appendFileSync(output, `tested=${answer.tested}\n`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main(process.argv[2]);
