// world-globe-embed tests/failure-issue.test.ts (at b0b6872, #360; wiki-theme.yml as at decdf66, #375), for deploy.yml,
// api.yml and wiki-theme.yml here, on master. The failure issue (review finding B6): one step, the same text in every
// workflow that reports, opens the issue when a run fails (or comments on the open one) and closes it when a later run
// goes through. The script runs through tests/fake-gh.mjs instead of node: imports, because this repository's tests
// have no Node types.
import { describe, expect, it } from "vitest";
import api from "../.github/workflows/api.yml?raw";
import deploy from "../.github/workflows/deploy.yml?raw";
import wikiTheme from "../.github/workflows/wiki-theme.yml?raw";
import { runWithFakeGh } from "./fake-gh.mjs";

const STEP = "      - name: Open, comment on or close the failure issue\n";

/** The step's text, from its name to the end of the file (it is the last step of the last job). */
const stepOf = (workflow: string): string => {
  const at = workflow.indexOf(STEP);
  expect(at).toBeGreaterThan(0);
  return workflow.slice(at);
};
/** The report job, from its key to the end of the file. */
const reportOf = (workflow: string): string => workflow.slice(workflow.indexOf("\n  report:\n"));
/** The step's shell script, unindented. */
const scriptOf = (workflow: string): string =>
  stepOf(workflow)
    .split("run: |\n")[1]
    .split("\n")
    .map((l) => l.replace(/^ {10}/, ""))
    .join("\n");

describe("the failure issue step", () => {
  it("is the same in deploy.yml, api.yml and wiki-theme.yml", () => {
    expect(stepOf(api)).toBe(stepOf(deploy));
    expect(stepOf(wikiTheme)).toBe(stepOf(deploy));
  });

  it("reports every wiki theme sync that wasn't cancelled, except on pull requests", () => {
    const job = reportOf(wikiTheme);
    expect(job).toContain("    if: ${{ !cancelled() && github.event_name != 'pull_request'");
    expect(job).toContain('      TITLE: "Wiki theme sync failed"\n');
    expect(job).toContain("      PASSED: ${{ needs.sync.result == 'success' && needs.pr.result != 'failure' }}\n");
    expect(job).toContain("      issues: write\n");
    expect(job).not.toMatch(/actions\/checkout|npm |npx /);
  });

  it("runs on every master run that wasn't cancelled, and each workflow says what passing means", () => {
    for (const [wf, title, passed] of [
      [deploy, '"Deploy failed"', "${{ needs.deploy.result == 'success' }}"],
      [api, '"Timeline API deploy failed"', "${{ needs.deploy.result == 'success' && needs.deploy.outputs.deployed == 'true' }}"],
    ]) {
      const job = reportOf(wf);
      expect(job).toContain("    if: ${{ !cancelled() && github.ref == 'refs/heads/master' }}\n");
      expect(job).toContain(`      TITLE: ${title}\n`);
      expect(job).toContain(`      PASSED: ${passed}\n`);
      expect(job).toContain("      issues: write\n");
      // No checkout or npm next to the token that writes issues.
      expect(job).not.toMatch(/actions\/checkout|npm |npx /);
    }
  });

  // bash is on the CI runners; Windows has no plain bash.
  const run = (env: Record<string, string>, openIssue: string): string[] =>
    runWithFakeGh(scriptOf(deploy), { TITLE: "Deploy failed", SHA: "abc1234", RUN_URL: "https://example.test/run/1", ...env }, openIssue);

  it.skipIf(navigator.platform.startsWith("Win"))("opens, comments on and closes the issue", () => {
    expect(run({ FAILED: "true", PASSED: "false" }, "")).toEqual(["issue create --title Deploy failed --body-file body.md"]);
    expect(run({ FAILED: "true", PASSED: "false" }, "12")).toEqual(["issue comment 12 --body-file body.md"]);
    expect(run({ FAILED: "false", PASSED: "true" }, "12")).toEqual(["issue close 12 --comment Fixed: the [latest run](https://example.test/run/1) for `abc1234` went through."]);
    // Went through with no issue open, or neither failed nor passed (a deploy skipped on purpose): nothing to do.
    expect(run({ FAILED: "false", PASSED: "true" }, "")).toEqual([]);
    expect(run({ FAILED: "false", PASSED: "false" }, "12")).toEqual([]);
  });
});
