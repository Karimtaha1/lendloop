import { internalAction, internalMutation } from "./_generated/server";
import { v } from "convex/values";
import { internal } from "./_generated/api";

const encoder = new TextEncoder();

export async function hmacHex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(message));
  return [...new Uint8Array(signature)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/**
 * Claim an idempotency key. Returns false when this event was already handled,
 * which is what makes a replay harmless.
 */
export const claimEvent = internalMutation({
  args: {
    idempotencyKey: v.string(),
    kind: v.union(v.literal("request_notification"), v.literal("overdue_reminder")),
    loanId: v.optional(v.id("requests")),
    payload: v.string(),
  },
  returns: v.boolean(),
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("automationEvents")
      .withIndex("by_key", (q) => q.eq("idempotencyKey", args.idempotencyKey))
      .unique();
    if (existing) return false;
    await ctx.db.insert("automationEvents", {
      idempotencyKey: args.idempotencyKey,
      kind: args.kind,
      loanId: args.loanId,
      payload: args.payload,
      createdAt: Date.now(),
    });
    return true;
  },
});

/**
 * Send a signed request/status event to n8n.
 * The payload is signed with HMAC-SHA256 over `${timestamp}.${body}`;
 * n8n verifies the same string before it does anything.
 */
export const notifyRequestChange = internalAction({
  args: { loanId: v.id("requests") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const secret = process.env.N8N_SHARED_SECRET;
    const url = process.env.N8N_WEBHOOK_URL;
    if (!secret || !url) {
      console.warn("automation skipped: N8N_SHARED_SECRET or N8N_WEBHOOK_URL is not set");
      return null;
    }

    const loan = await ctx.runQuery(internal.requests.getInternal, { loanId: args.loanId });
    if (!loan) return null;

    const body = JSON.stringify({
      event: "request.changed",
      loanId: loan.id,
      toolName: loan.toolName,
      status: loan.status,
      version: loan.version,
      borrowerId: loan.borrowerId,
      borrowerName: loan.borrowerName,
      ownerId: loan.ownerId,
      startDate: loan.startDate,
      endDate: loan.endDate,
    });

    const idempotencyKey = `${loan.id}:${loan.status}:v${loan.version}`;
    const claimed = await ctx.runMutation(internal.automation.claimEvent, {
      idempotencyKey,
      kind: "request_notification",
      loanId: args.loanId,
      payload: body,
    });
    if (!claimed) return null;

    const timestamp = Date.now().toString();
    const signature = await hmacHex(secret, `${timestamp}.${body}`);

    try {
      const response = await fetch(url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-lendloop-timestamp": timestamp,
          "x-lendloop-signature": signature,
          "x-lendloop-idempotency-key": idempotencyKey,
        },
        body,
      });
      if (!response.ok) {
        console.error(`n8n webhook responded ${response.status}`);
      }
    } catch (error) {
      console.error("n8n webhook request failed", error);
    }
    return null;
  },
});
