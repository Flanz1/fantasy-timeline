export const JOBS: string[];
export const SHARD: RegExp;
export const SHARD_STEP: string;
export function shardsPassed(jobs: { name: string; conclusion?: string | null; steps?: { name: string; conclusion?: string | null }[] }[]): boolean;
export function testedInPullRequest(api: (path: string) => Promise<unknown>, sha: string): Promise<{ tested: boolean; why: string }>;
