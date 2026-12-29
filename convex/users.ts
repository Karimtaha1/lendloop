import { mutation, query } from "./_generated/server";
import { v } from "convex/values";

/**
 * Called by the client once per session so the profile row exists.
 * Admin rights are decided here, on the server, from an env allowlist.
 */
export const sync = mutation({
  args: {},
  returns: v.union(v.literal("admin"), v.literal("user")),
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new Error("Not signed in");

    const allowlist = (process.env.ADMIN_EMAILS ?? "")
      .split(",")
      .map((entry) => entry.trim().toLowerCase())
      .filter(Boolean);
    const email = (identity.email ?? "").toLowerCase();
    const role: "admin" | "user" = allowlist.includes(email) ? "admin" : "user";

    const existing = await ctx.db
      .query("users")
      .withIndex("by_clerk_id", (q) => q.eq("clerkId", identity.subject))
      .unique();

    if (existing) {
      if (existing.role !== role) await ctx.db.patch(existing._id, { role });
      return role;
    }

    const displayName =
      identity.name?.trim() ||
      [identity.givenName, identity.familyName].filter(Boolean).join(" ").trim() ||
      (email ? email.split("@")[0] : "") ||
      "Member";

    await ctx.db.insert("users", {
      clerkId: identity.subject,
      name: displayName,
      email,
      role,
    });
    return role;
  },
});

export const me = query({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return null;
    const record = await ctx.db
      .query("users")
      .withIndex("by_clerk_id", (q) => q.eq("clerkId", identity.subject))
      .unique();
    return record
      ? { name: record.name, email: record.email, role: record.role }
      : { name: identity.name ?? "", email: identity.email ?? "", role: "user" as const };
  },
});
