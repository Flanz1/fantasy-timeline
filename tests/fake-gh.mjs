// Runs a workflow step's bash script against a stand-in `gh` that records its calls, for tests/failure-issue.test.ts.
// Plain JavaScript because this repository's TypeScript has no Node types (tests/fake-gh.d.mts types it).
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/**
 * Runs `script` with `bash -e -o pipefail`, as GitHub Actions does, in a temp folder holding `body.md`. `gh issue list`
 * prints `openIssue`; every other call is only recorded. Returns the calls after the first (the lookup).
 */
export function runWithFakeGh(script, env, openIssue) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ft-issue-"));
  try {
    const log = path.join(dir, "calls");
    fs.writeFileSync(path.join(dir, "gh"), `#!/bin/sh\necho "$*" >> "${log}"\nif [ "$1 $2" = "issue list" ]; then echo "${openIssue}"; fi\n`, { mode: 0o755 });
    fs.writeFileSync(path.join(dir, "body.md"), "body\n");
    execFileSync("bash", ["--noprofile", "--norc", "-e", "-o", "pipefail", "-c", script], { cwd: dir, env: { PATH: `${dir}:${process.env.PATH}`, ...env } });
    return fs.existsSync(log) ? fs.readFileSync(log, "utf8").trim().split("\n").slice(1) : [];
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
