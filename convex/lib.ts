import { QueryCtx, MutationCtx } from "./_generated/server";

export type Actor = {
  clerkId: string;
  name: string;
  email: string;
  role: "admin" | "user";
};

/**
 * Resolve the caller from the Clerk-issued JWT.
 * Role comes from the users table (source of truth), never from the client.
 */
export async function getActor(ctx: QueryCtx | MutationCtx): Promise<Actor> {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) throw new Error("Not signed in");

  const record = await ctx.db
    .query("users")
    .withIndex("by_clerk_id", (q) => q.eq("clerkId", identity.subject))
    .unique();

  if (record) {
    return { clerkId: record.clerkId, name: record.name, email: record.email, role: record.role };
  }

  // First sign-in: create the profile. Admin is granted only by the
  // server-side allowlist in convex/users.ts, never by the client.
  const displayName =
    identity.name?.trim() ||
    [identity.givenName, identity.familyName].filter(Boolean).join(" ").trim() ||
    (identity.email ? identity.email.split("@")[0] : "") ||
    "Member";

  return {
    clerkId: identity.subject,
    name: displayName,
    email: identity.email ?? "",
    role: "user",
  };
}

export async function requireAdmin(ctx: QueryCtx | MutationCtx): Promise<Actor> {
  const actor = await getActor(ctx);
  if (actor.role !== "admin") throw new Error("Admins only");
  return actor;
}

export function badRequest(message: string): never {
  throw new Error(message);
}

/** ISO date (YYYY-MM-DD) sanity check, used by both tools and requests. */
export function isIsoDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value));
}
