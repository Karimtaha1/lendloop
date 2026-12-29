import { internalMutation, internalQuery, mutation, query } from "./_generated/server";
import { v } from "convex/values";
import { getActor, isIsoDate } from "./lib";
import { internal } from "./_generated/api";
import { Doc, Id } from "./_generated/dataModel";

function assertRange(startDate: string, endDate: string) {
  if (!isIsoDate(startDate) || !isIsoDate(endDate)) throw new Error("Dates must be YYYY-MM-DD");
  if (endDate < startDate) throw new Error("The end date is before the start date");
}

export const getInternal = internalQuery({
  args: { loanId: v.id("requests") },
  handler: async (ctx, args) => {
    const loan = await ctx.db.get(args.loanId);
    if (!loan) return null;
    return {
      id: loan._id as Id<"requests">,
      toolName: loan.toolName,
      status: loan.status,
      version: loan.version,
      borrowerId: loan.borrowerId,
      borrowerName: loan.borrowerName,
      ownerId: loan.ownerId,
      startDate: loan.startDate,
      endDate: loan.endDate,
    };
  },
});

export const create = mutation({
  args: {
    toolId: v.id("tools"),
    startDate: v.string(),
    endDate: v.string(),
  },
  handler: async (ctx, args) => {
    const actor = await getActor(ctx);
    assertRange(args.startDate, args.endDate);

    const tool = await ctx.db.get(args.toolId);
    if (!tool || tool.status === "removed") throw new Error("Tool not found");
    if (tool.status !== "available") throw new Error("This tool is not available");
    if (tool.ownerId === actor.clerkId) throw new Error("You cannot borrow your own tool");

    const existing = await ctx.db
      .query("requests")
      .withIndex("by_tool", (q) => q.eq("toolId", args.toolId))
      .collect();
    const overlap = existing.filter(
      (request) =>
        (request.status === "pending" || request.status === "approved") &&
        request.startDate <= args.endDate &&
        args.startDate <= request.endDate,
    );
    if (overlap.length > 0) throw new Error("Those dates are already taken");

    const now = Date.now();
    const loanId = await ctx.db.insert("requests", {
      toolId: args.toolId,
      toolName: tool.name,
      ownerId: tool.ownerId,
      borrowerId: actor.clerkId,
      borrowerName: actor.name,
      startDate: args.startDate,
      endDate: args.endDate,
      status: "pending",
      version: 1,
      createdAt: now,
      updatedAt: now,
    });

    await ctx.scheduler.runAfter(0, internal.automation.notifyRequestChange, { loanId });
    return loanId;
  },
});

export const mine = query({
  args: {},
  handler: async (ctx) => {
    const actor = await getActor(ctx);
    const loans = await ctx.db
      .query("requests")
      .withIndex("by_borrower", (q) => q.eq("borrowerId", actor.clerkId))
      .collect();
    return loans
      .map((loan) => ({
        id: loan._id,
        toolName: loan.toolName,
        startDate: loan.startDate,
        endDate: loan.endDate,
        status: loan.status,
      }))
      .sort((a, b) => b.endDate.localeCompare(a.endDate));
  },
});

export const incoming = query({
  args: {},
  handler: async (ctx) => {
    const actor = await getActor(ctx);
    const loans = await ctx.db
      .query("requests")
      .withIndex("by_owner", (q) => q.eq("ownerId", actor.clerkId))
      .collect();
    return loans
      .map((loan) => ({
        id: loan._id,
        toolName: loan.toolName,
        borrowerName: loan.borrowerName,
        startDate: loan.startDate,
        endDate: loan.endDate,
        status: loan.status,
      }))
      .sort((a, b) => b.endDate.localeCompare(a.endDate));
  },
});

export const decide = mutation({
  args: {
    loanId: v.id("requests"),
    decision: v.union(v.literal("approved"), v.literal("declined")),
  },
  handler: async (ctx, args) => {
    const actor = await getActor(ctx);
    const loan = await ctx.db.get(args.loanId);
    if (!loan) throw new Error("Request not found");
    // Only the owner of the tool may decide, enforced server-side.
    if (loan.ownerId !== actor.clerkId) throw new Error("Only the lender can answer this request");
    if (loan.status !== "pending") throw new Error("This request was already answered");

    await ctx.db.patch(args.loanId, {
      status: args.decision,
      version: loan.version + 1,
      updatedAt: Date.now(),
    });

    if (args.decision === "approved") {
      await ctx.db.patch(loan.toolId, { status: "lent" });
    }

    await ctx.scheduler.runAfter(0, internal.automation.notifyRequestChange, {
      loanId: args.loanId,
    });
    return true;
  },
});

export const markReturned = mutation({
  args: { loanId: v.id("requests") },
  handler: async (ctx, args) => {
    const actor = await getActor(ctx);
    const loan = await ctx.db.get(args.loanId);
    if (!loan) throw new Error("Request not found");
    if (loan.ownerId !== actor.clerkId && loan.borrowerId !== actor.clerkId) {
      throw new Error("Not your loan");
    }
    if (loan.status !== "approved") throw new Error("Only an approved loan can be returned");

    await ctx.db.patch(args.loanId, {
      status: "returned",
      version: loan.version + 1,
      updatedAt: Date.now(),
    });
    const tool = await ctx.db.get(loan.toolId);
    if (tool && tool.status === "lent") {
      await ctx.db.patch(loan.toolId, { status: "available" });
    }

    await ctx.scheduler.runAfter(0, internal.automation.notifyRequestChange, {
      loanId: args.loanId,
    });
    return true;
  },
});

/**
 * Called by the n8n overdue workflow after it sends a reminder.
 * Idempotent: replaying the same reminder does not change anything.
 */
export const recordReminder = internalMutation({
  args: { loanId: v.id("requests"), idempotencyKey: v.string() },
  handler: async (ctx, args) => {
    const loan: Doc<"requests"> | null = await ctx.db.get(args.loanId);
    if (!loan) throw new Error("Request not found");

    const existing = await ctx.db
      .query("automationEvents")
      .withIndex("by_key", (q) => q.eq("idempotencyKey", args.idempotencyKey))
      .unique();
    if (existing) return { recorded: false, reason: "already recorded" as const };

    await ctx.db.insert("automationEvents", {
      idempotencyKey: args.idempotencyKey,
      kind: "overdue_reminder",
      loanId: args.loanId,
      payload: JSON.stringify({ loanId: args.loanId, endDate: loan.endDate }),
      createdAt: Date.now(),
    });

    if (!loan.reminderSentAt) {
      await ctx.db.patch(args.loanId, { reminderSentAt: Date.now() });
    }
    return { recorded: true as const };
  },
});

/** Overdue approved loans that have not been reminded yet. HTTP-only, secret-guarded. */
export const overdueInternal = internalQuery({
  args: { today: v.string() },
  handler: async (ctx, args) => {
    if (!isIsoDate(args.today)) throw new Error("today must be YYYY-MM-DD");
    const approved = await ctx.db
      .query("requests")
      .withIndex("by_status", (q) => q.eq("status", "approved"))
      .collect();
    return approved
      .filter((loan) => loan.endDate < args.today && !loan.reminderSentAt)
      .map((loan) => ({
        loanId: loan._id,
        toolName: loan.toolName,
        borrowerName: loan.borrowerName,
        ownerId: loan.ownerId,
        borrowerId: loan.borrowerId,
        endDate: loan.endDate,
      }));
  },
});

/** n8n reports a delivered notification; replaying the same key is a no-op. */
export const recordNotification = internalMutation({
  args: {
    loanId: v.id("requests"),
    kind: v.union(v.literal("request_update"), v.literal("overdue_reminder")),
    channel: v.string(),
    message: v.string(),
    idempotencyKey: v.string(),
  },
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("notifications")
      .withIndex("by_key", (q) => q.eq("idempotencyKey", args.idempotencyKey))
      .unique();
    if (existing) return { recorded: false as const, reason: "duplicate" };

    const loan = await ctx.db.get(args.loanId);
    if (!loan) throw new Error("Request not found");

    await ctx.db.insert("notifications", {
      loanId: args.loanId,
      kind: args.kind,
      channel: args.channel,
      message: args.message,
      idempotencyKey: args.idempotencyKey,
      createdAt: Date.now(),
    });

    if (args.kind === "overdue_reminder" && !loan.reminderSentAt) {
      await ctx.db.patch(args.loanId, { reminderSentAt: Date.now() });
    }
    return { recorded: true as const };
  },
});

/** Recent automation activity for the signed-in user's own loans (bonus view). */
export const activity = query({
  args: {},
  handler: async (ctx) => {
    const actor = await getActor(ctx);
    const loans = await ctx.db.query("requests").collect();
    const mine = new Set(
      loans
        .filter((loan) => loan.ownerId === actor.clerkId || loan.borrowerId === actor.clerkId)
        .map((loan) => loan._id as string),
    );
    const notifications = await ctx.db.query("notifications").collect();
    return notifications
      .filter((note) => mine.has(note.loanId as string))
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, 10)
      .map((note) => ({
        id: note._id,
        loanId: note.loanId,
        kind: note.kind,
        channel: note.channel,
        message: note.message,
        createdAt: note.createdAt,
      }));
  },
});
