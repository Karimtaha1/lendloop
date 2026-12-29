import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export default defineSchema({
  users: defineTable({
    clerkId: v.string(),
    name: v.string(),
    email: v.string(),
    role: v.union(v.literal("admin"), v.literal("user")),
  }).index("by_clerk_id", ["clerkId"]),

  tools: defineTable({
    ownerId: v.string(),
    ownerName: v.string(),
    name: v.string(),
    category: v.string(),
    condition: v.string(),
    description: v.string(),
    status: v.union(v.literal("available"), v.literal("lent"), v.literal("removed")),
    trustedLender: v.boolean(),
    createdAt: v.number(),
  })
    .index("by_status", ["status"])
    .index("by_owner", ["ownerId"])
    .index("by_category", ["category"]),

  requests: defineTable({
    toolId: v.id("tools"),
    toolName: v.string(),
    ownerId: v.string(),
    borrowerId: v.string(),
    borrowerName: v.string(),
    startDate: v.string(),
    endDate: v.string(),
    status: v.union(
      v.literal("pending"),
      v.literal("approved"),
      v.literal("declined"),
      v.literal("returned"),
    ),
    version: v.number(),
    reminderSentAt: v.optional(v.number()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_tool", ["toolId"])
    .index("by_owner", ["ownerId"])
    .index("by_borrower", ["borrowerId"])
    .index("by_status", ["status"]),

  // What n8n reported back. The app shows these so the automation is visible.
  notifications: defineTable({
    loanId: v.id("requests"),
    kind: v.union(v.literal("request_update"), v.literal("overdue_reminder")),
    channel: v.string(),
    message: v.string(),
    idempotencyKey: v.string(),
    createdAt: v.number(),
  })
    .index("by_loan", ["loanId"])
    .index("by_key", ["idempotencyKey"]),

  // Every automation side effect is recorded here first.
  // The unique idempotency key is what stops a replayed event from
  // producing a second notification or a second reminder.
  automationEvents: defineTable({
    idempotencyKey: v.string(),
    kind: v.union(v.literal("request_notification"), v.literal("overdue_reminder")),
    loanId: v.optional(v.id("requests")),
    payload: v.string(),
    createdAt: v.number(),
  }).index("by_key", ["idempotencyKey"]),
});
