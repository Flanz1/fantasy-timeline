export const JOBS: string[];
export function testedInPullRequest(api: (path: string) => Promise<unknown>, sha: string): Promise<{ tested: boolean; why: string }>;
