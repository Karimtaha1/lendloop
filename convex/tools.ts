import { mutation, query } from "./_generated/server";
import { v } from "convex/values";
import { getActor, requireAdmin, isIsoDate } from "./lib";

export const CATEGORIES = ["power tools", "garden", "kitchen", "camping", "other"] as const;

/** Public, unauthenticated list: name and category only, never owner details. */
export const listPublic = query({
  args: {},
  handler: async (ctx) => {
    const tools = await ctx.db
      .query("tools")
      .withIndex("by_status", (q) => q.eq("status", "available"))
      .collect();
    return tools
      .map((tool) => ({ id: tool._id, name: tool.name, category: tool.category }))
      .sort((a, b) => a.name.localeCompare(b.name));
  },
});

/** Signed-in list: availability + owner display name, filterable by category. */
export const listForMembers = query({
  args: { category: v.optional(v.string()) },
  handler: async (ctx, args) => {
    await getActor(ctx);
    const all = await ctx.db.query("tools").collect();
    const visible = all.filter((tool) => tool.status !== "removed");
    const filtered = args.category
      ? visible.filter((tool) => tool.category === args.category)
      : visible;
    return filtered
      .map((tool) => ({
        id: tool._id,
        name: tool.name,
        category: tool.category,
        condition: tool.condition,
        description: tool.description,
        status: tool.status,
        ownerName: tool.ownerName,
        trustedLender: tool.trustedLender,
        isMine: false,
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
  },
});

export const myListings = query({
  args: {},
  handler: async (ctx) => {
    const actor = await getActor(ctx);
    const tools = await ctx.db
      .query("tools")
      .withIndex("by_owner", (q) => q.eq("ownerId", actor.clerkId))
      .collect();
    return tools
      .filter((tool) => tool.status !== "removed")
      .map((tool) => ({
        id: tool._id,
        name: tool.name,
        category: tool.category,
        condition: tool.condition,
        description: tool.description,
        status: tool.status,
      }));
  },
});

export const create = mutation({
  args: {
    name: v.string(),
    category: v.string(),
    condition: v.string(),
    description: v.string(),
  },
  handler: async (ctx, args) => {
    const actor = await getActor(ctx);
    const name = args.name.trim();
    const description = args.description.trim();
    const condition = args.condition.trim();
    if (name.length < 2) throw new Error("Give the tool a name");
    if (description.length < 3) throw new Error("Add a short description");
    if (!CATEGORIES.includes(args.category as (typeof CATEGORIES)[number])) {
      throw new Error("Unknown category");
    }
    return await ctx.db.insert("tools", {
      ownerId: actor.clerkId,
      ownerName: actor.name,
      name,
      category: args.category,
      condition: condition || "good",
      description,
      status: "available",
      trustedLender: false,
      createdAt: Date.now(),
    });
  },
});

export const update = mutation({
  args: {
    toolId: v.id("tools"),
    name: v.optional(v.string()),
    category: v.optional(v.string()),
    condition: v.optional(v.string()),
    description: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const actor = await getActor(ctx);
    const tool = await ctx.db.get(args.toolId);
    if (!tool) throw new Error("Tool not found");
    // Ownership is enforced here, not in the UI.
    if (tool.ownerId !== actor.clerkId && actor.role !== "admin") {
      throw new Error("You can only edit your own listings");
    }
    if (tool.status === "lent" && args.category && args.category !== tool.category) {
      throw new Error("A tool on loan cannot change category");
    }
    const patch: Record<string, string> = {};
    if (args.name !== undefined) patch.name = args.name.trim();
    if (args.condition !== undefined) patch.condition = args.condition.trim();
    if (args.description !== undefined) patch.description = args.description.trim();
    if (args.category !== undefined) {
      if (!CATEGORIES.includes(args.category as (typeof CATEGORIES)[number])) {
        throw new Error("Unknown category");
      }
      patch.category = args.category;
    }
    await ctx.db.patch(args.toolId, patch);
    return true;
  },
});

export const remove = mutation({
  args: { toolId: v.id("tools") },
  handler: async (ctx, args) => {
    const actor = await getActor(ctx);
    const tool = await ctx.db.get(args.toolId);
    if (!tool) throw new Error("Tool not found");
    if (tool.ownerId !== actor.clerkId && actor.role !== "admin") {
      throw new Error("You can only remove your own listings");
    }
    const openRequests = await ctx.db
      .query("requests")
      .withIndex("by_tool", (q) => q.eq("toolId", args.toolId))
      .collect();
    const blocking = openRequests.filter(
      (request) => request.status === "pending" || request.status === "approved",
    );
    if (blocking.length > 0 && actor.role !== "admin") {
      throw new Error("Resolve the open requests on this tool first");
    }
    await ctx.db.patch(args.toolId, { status: "removed" });
    return true;
  },
});

/** Admin only: mark a lender as trusted. */
export const setTrustedLender = mutation({
  args: { toolId: v.id("tools"), trusted: v.boolean() },
  handler: async (ctx, args) => {
    await requireAdmin(ctx);
    const tool = await ctx.db.get(args.toolId);
    if (!tool) throw new Error("Tool not found");
    await ctx.db.patch(args.toolId, { trustedLender: args.trusted });
    return true;
  },
});

/** Admin only: every loan in the system. */
export const allLoans = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const requests = await ctx.db.query("requests").collect();
    return requests
      .map((request) => ({
        id: request._id,
        toolName: request.toolName,
        borrowerName: request.borrowerName,
        startDate: request.startDate,
        endDate: request.endDate,
        status: request.status,
      }))
      .sort((a, b) => b.endDate.localeCompare(a.endDate));
  },
});
