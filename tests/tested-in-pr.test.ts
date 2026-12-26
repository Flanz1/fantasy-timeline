// scripts/tested-in-pr.mjs decides whether a deploy may skip checks that a pull request already passed, so every way in
// which the two could differ has to answer "not tested".
import { describe, expect, it } from "vitest";
import ci from "../.github/workflows/ci.yml?raw";
import deploy from "../.github/workflows/deploy.yml?raw";
import e2e from "../.github/workflows/e2e.yml?raw";
import { JOBS, SHARD_STEP, shardsPassed, testedInPullRequest } from "../scripts/tested-in-pr.mjs";

const repo = { full_name: "o/r", owner: { login: "o" } };
const base = { repo, ref: "master" };
const CLOSED = "pulls?state=closed&sort=updated&direction=desc&per_page=100";
const shard = (n: number, over: object = {}) => ({ name: `e2e / e2e (${n}/4)`, conclusion: "success", steps: [{ name: SHARD_STEP, conclusion: "success" }], ...over });
const passed = [...JOBS.map((name) => ({ name, conclusion: "success" })), shard(1), shard(2), shard(3), shard(4)];
/** GitHub's answers for a squash merge `m` (parent `p`) of the up-to-date branch head `h`, tested by run 7. */
const good = (): Record<string, unknown> => ({
  [CLOSED]: [{ number: 5, merged_at: "2026-12-23T00:00:00Z", merge_commit_sha: "m", head: { sha: "h", ref: "fix/a", repo }, base }],
  "git/commits/m": { tree: { sha: "t" }, parents: [{ sha: "p" }] },
  "git/commits/h": { tree: { sha: "t" } },
  "compare/p...h?per_page=1": { behind_by: 0 },
  "issues/5/events?per_page=100": [{ event: "merged" }],
  "pulls?state=all&head=o%3Afix%2Fa&per_page=100": [{ number: 5, base }],
  "actions/workflows/ci.yml/runs?event=pull_request&status=success&head_sha=h&per_page=10": { workflow_runs: [{ id: 7, html_url: "run 7" }] },
  "actions/runs/7/jobs?per_page=100": { jobs: passed },
});
const ask = (over: Record<string, unknown> = {}) => {
  const answers = { ...good(), ...over };
  return testedInPullRequest((path) => (path in answers ? Promise.resolve(answers[path]) : Promise.reject(new Error(`unexpected ${path}`))), "m");
};
const pull = (over: object) => ({ [CLOSED]: [{ ...(good()[CLOSED] as object[])[0], ...over }] });

describe("testedInPullRequest", () => {
  it("is true for the merge of an up-to-date branch whose checks passed", async () => {
    expect(await ask()).toEqual({ tested: true, why: "#5 passed on the same files: run 7" });
  });

  it("is false for a commit pushed to master, and for one that a pull request only contains", async () => {
    expect((await ask({ [CLOSED]: [] })).tested).toBe(false);
    expect((await ask(pull({ merge_commit_sha: "other" }))).tested).toBe(false);
    expect((await ask(pull({ merged_at: null }))).tested).toBe(false);
  });

  it("is false for a fork, a branch behind master and a tree that differs", async () => {
    expect((await ask(pull({ head: { sha: "h", repo: { full_name: "x/r" } } }))).tested).toBe(false);
    expect((await ask(pull({ head: { sha: "h", repo: null } }))).tested).toBe(false);
    expect((await ask({ "compare/p...h?per_page=1": { behind_by: 1 } })).tested).toBe(false);
    expect((await ask({ "git/commits/h": { tree: { sha: "other" } } })).tested).toBe(false);
  });

  it("is false when the checks may have run against another base", async () => {
    const siblings = "pulls?state=all&head=o%3Afix%2Fa&per_page=100";
    expect((await ask({ "issues/5/events?per_page=100": [{ event: "base_ref_changed" }] })).tested).toBe(false);
    expect((await ask({ "issues/5/events?per_page=100": [{ event: "automatic_base_change_succeeded" }] })).tested).toBe(false);
    expect((await ask({ [siblings]: [{ number: 5, base }, { number: 4, base: { repo, ref: "stack/one" } }] })).tested).toBe(false);
    expect((await ask({ [siblings]: [] })).tested).toBe(false);
  });

  it("is false when no run passed, or the browser check was skipped or missing", async () => {
    const runs = "actions/workflows/ci.yml/runs?event=pull_request&status=success&head_sha=h&per_page=10";
    const jobs = "actions/runs/7/jobs?per_page=100";
    expect((await ask({ [runs]: { workflow_runs: [] } })).tested).toBe(false);
    expect((await ask({ [jobs]: { jobs: [passed[0], { name: "e2e", conclusion: "skipped" }] } })).tested).toBe(false);
    expect((await ask({ [jobs]: { jobs: [passed[0]] } })).tested).toBe(false);
    expect((await ask({ [jobs]: { jobs: passed.filter((j) => j.name !== "check") } })).tested).toBe(false);
  });

  it("is false unless every shard of the browser check ran its tests and passed", () => {
    const shards = [shard(1), shard(2), shard(3), shard(4)];
    expect(shardsPassed(shards)).toBe(true);
    expect(shardsPassed([])).toBe(false);
    expect(shardsPassed(shards.slice(0, 3))).toBe(false);
    expect(shardsPassed([...shards.slice(0, 3), shard(3)])).toBe(false);
    expect(shardsPassed([...shards.slice(0, 3), shard(4, { conclusion: "failure" })])).toBe(false);
    expect(shardsPassed([...shards.slice(0, 3), shard(4, { conclusion: "skipped" })])).toBe(false);
    // The shards of a docs-only pull request end successfully without running the browser.
    expect(shardsPassed([...shards.slice(0, 3), shard(4, { steps: [{ name: SHARD_STEP, conclusion: "skipped" }] })])).toBe(false);
    expect(shardsPassed([...shards.slice(0, 3), shard(4, { steps: undefined })])).toBe(false);
    expect(shardsPassed([...shards.slice(0, 3), { ...shard(4), name: "e2e / e2e (4/5)" }])).toBe(false);
  });

  it("names jobs that ci.yml has", () => {
    expect(JOBS).toEqual(["check"]);
    expect(ci).toMatch(/^ {2}check:$/m);
    expect(ci).toMatch(/^ {2}e2e:$/m);
    // The matrix job "e2e (${{ matrix.shard }})" of e2e.yml, called by ci.yml's job e2e, with the shard list and the step
    // that shardsPassed looks at.
    expect(e2e).toMatch(/^ {2}e2e:$/m);
    expect(e2e).toContain("    name: e2e (${{ matrix.shard }})\n");
    expect(e2e).toContain(`        shard: ["1/4", "2/4", "3/4", "4/4"]\n`);
    expect(e2e).toContain(`      - name: ${SHARD_STEP}\n`);
    // One weight per shard (Playwright refuses to run otherwise).
    expect(e2e.match(/PWTEST_SHARD_WEIGHTS: "([\d:]+)"/)?.[1].split(":")).toHaveLength(4);
  });
});

describe("deploy.yml", () => {
  const job = (name: string): string => deploy.split(`\n  ${name}:\n`)[1].split(/\n {2}[a-z0-9]+:\n/)[0];

  it("runs the browser check unless the commit was tested, also when that could not be found out", () => {
    expect(job("e2e")).toContain("    if: ${{ !cancelled() && needs.tested.outputs.tested != 'true' }}\n");
  });

  it("runs the tests unless the commit was tested, also when that could not be found out", () => {
    expect(job("test")).toContain("    if: ${{ !cancelled() && needs.tested.outputs.tested != 'true' }}\n");
  });

  it("builds at once, and publishes only after a browser check and tests that passed, here or on the pull request", () => {
    expect(job("build")).not.toMatch(/^ {4}needs:/m);
    const deployJob = job("deploy");
    expect(deployJob).toContain("    needs: [tested, e2e, test, build]\n");
    expect(deployJob).toContain("needs.build.result == 'success'");
    expect(deployJob).toContain("github.ref == 'refs/heads/master'");
    expect(deployJob).toContain("(needs.e2e.result == 'success' && needs.test.result == 'success')");
    expect(deployJob).toContain("(needs.e2e.result == 'skipped' && needs.test.result == 'skipped' && needs.tested.outputs.tested == 'true')");
  });
});
