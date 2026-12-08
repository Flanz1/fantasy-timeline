// Who may do what on the timeline site. The timeline API (worker/) enforces these rules on every request; the page
// uses the same functions only to hide or disable what someone cannot do. No DOM, like the rest of src/core.

/** TypeScript mirror of schema/access.schema.json. Keep the two in step. */
export const PERMISSIONS = ["edit", "delete", "users"] as const;
export type Permission = (typeof PERMISSIONS)[number];

export interface AccessUser {
  id: number;
  login: string;
  permissions: Permission[];
  added?: string;
  addedBy?: string;
}

export interface AccessFile {
  $schema?: string;
  users: AccessUser[];
}

export interface Actor {
  id: number;
  login: string;
  /** The repository owner: every permission, always. */
  owner: boolean;
  permissions: Set<Permission>;
}

export const ACCESS_PATH = "content/access.json";
export const TIMELINES_DIR = "content/timelines";
export const MAX_USERS = 200;

/** The same pattern as `slug` in schema/timeline.schema.json. */
export const SLUG = /^[a-z0-9][a-z0-9-]{0,63}$/;

/** Where a timeline is kept in the repository. */
export const timelinePath = (id: string) => `${TIMELINES_DIR}/${id}.timeline.json`;

/** The timeline id a file in content/timelines/ holds, or null for any other file. */
export function timelineIdOf(fileName: string): string | null {
  const m = /^(.+)\.timeline\.json$/.exec(fileName);
  return m && SLUG.test(m[1]) ? m[1] : null;
}

const isPermission = (p: unknown): p is Permission => (PERMISSIONS as readonly unknown[]).includes(p);

/** What account `id` may do, or null when they are not on the list (the owner always is). */
export function permissionsOf(access: AccessFile | null, id: number, ownerId: number): Set<Permission> | null {
  if (id === ownerId) return new Set(PERMISSIONS);
  const user = access?.users.find((u) => u.id === id);
  return user ? new Set((Array.isArray(user.permissions) ? user.permissions : []).filter(isPermission)) : null;
}

export const can = (actor: Pick<Actor, "owner" | "permissions">, p: Permission): boolean => actor.owner || actor.permissions.has(p);

/** One entry of a requested change to the list: who, and what they may do from now on. */
export interface AccessRequest {
  id: number;
  permissions: Permission[];
}

const sameSet = (a: readonly Permission[], b: readonly Permission[]) => a.length === b.length && a.every((p) => b.includes(p));

/**
 * Why `actor` may not change the people list from `before` to `next`, or null when they may.
 * Someone with "users" adds, changes and removes people, but only with permissions they hold themselves, and never
 * their own entry or the owner's. The owner may do anything.
 */
export function checkAccessChange(before: AccessFile | null, next: readonly AccessRequest[], actor: Actor, ownerId: number): string | null {
  if (!can(actor, "users")) return "You don't have permission to manage people.";
  if (next.length > MAX_USERS) return `The list holds at most ${MAX_USERS} people.`;
  const seen = new Set<number>();
  for (const u of next) {
    if (!Number.isSafeInteger(u.id) || u.id < 1) return "Every person needs a GitHub account id.";
    if (seen.has(u.id)) return "The same person is listed twice.";
    seen.add(u.id);
    if (!Array.isArray(u.permissions) || !u.permissions.every(isPermission) || new Set(u.permissions).size !== u.permissions.length) return "That isn't a permission.";
  }
  if (actor.owner) return null;
  const old = new Map((before?.users ?? []).map((u) => [u.id, u.permissions.filter(isPermission)]));
  const now = new Map(next.map((u) => [u.id, u.permissions]));
  for (const id of new Set([...old.keys(), ...now.keys()])) {
    const a = old.get(id);
    const b = now.get(id);
    if (a && b && sameSet(a, b)) continue;
    if (id === ownerId) return "Only the owner can change the owner's entry.";
    if (id === actor.id) return "You can't change your own entry. Ask someone else who manages people.";
    for (const p of [...(a ?? []), ...(b ?? [])]) {
      if (!actor.permissions.has(p)) return `You can only add, change or remove people with permissions you hold yourself (not "${p}").`;
    }
  }
  return null;
}
