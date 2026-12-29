import { httpRouter } from "convex/server";
import { httpAction } from "./_generated/server";
import { internal } from "./_generated/api";
import { hmacHex, timingSafeEqual } from "./automation";

const http = httpRouter();

const MAX_SKEW_MS = 5 * 60 * 1000;

function secret(): string {
  const value = process.env.N8N_SHARED_SECRET;
  if (!value) throw new Error("N8N_SHARED_SECRET is not configured");
  return value;
}

/**
 * Canonical JSON: keys sorted, no whitespace. Both sides sign this form, so a
 * gateway that re-serialises the body cannot break the signature.
 */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(",")}}`;
}

/** Accept a signature over the raw body or over its canonical form. */
async function signatureMatches(secret: string, timestamp: string, raw: string, provided: string) {
  const candidates = new Set<string>([raw]);
  try {
    const parsed = JSON.parse(raw);
    candidates.add(canonicalJson(parsed));
    if (typeof parsed === "string") {
      try {
        candidates.add(canonicalJson(JSON.parse(parsed)));
      } catch {
        /* not double-encoded */
      }
    }
  } catch {
    /* body is not JSON */
  }
  for (const candidate of candidates) {
    const expected = await hmacHex(secret, `${timestamp}.${candidate}`);
    if (timingSafeEqual(expected, provided)) return true;
  }
  return false;
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

/**
 * n8n calls this once a day with a signed request:
 *   x-lendloop-timestamp: <epoch ms>
 *   x-lendloop-signature: HMAC-SHA256(secret, `${timestamp}.GET./overdue`)
 */
http.route({
  path: "/overdue",
  method: "GET",
  handler: httpAction(async (ctx, request) => {
    const timestamp = request.headers.get("x-lendloop-timestamp") ?? "";
    const signature = request.headers.get("x-lendloop-signature") ?? "";
    if (!timestamp || !signature) return json({ error: "missing signature" }, 401);
    if (Math.abs(Date.now() - Number(timestamp)) > MAX_SKEW_MS) {
      return json({ error: "stale timestamp" }, 401);
    }
    const expected = await hmacHex(secret(), `${timestamp}.GET./overdue`);
    if (!timingSafeEqual(expected, signature)) return json({ error: "bad signature" }, 401);

    const today =
      new URL(request.url).searchParams.get("today") ?? new Date().toISOString().slice(0, 10);
    const loans = await ctx.runQuery(internal.requests.overdueInternal, { today });
    return json({ today, count: loans.length, loans });
  }),
});

/**
 * n8n reports back that a reminder went out.
 * Body: { loanId, idempotencyKey, sentAt }
 *   x-lendloop-timestamp: <epoch ms>
 *   x-lendloop-signature: HMAC-SHA256(secret, `${timestamp}.${rawBody}`)
 * Replaying the same body returns { recorded: false } and changes nothing.
 */
http.route({
  path: "/reminder-status",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const raw = await request.text();
    const timestamp = request.headers.get("x-lendloop-timestamp") ?? "";
    const signature = request.headers.get("x-lendloop-signature") ?? "";
    if (!timestamp || !signature) return json({ error: "missing signature" }, 401);
    if (Math.abs(Date.now() - Number(timestamp)) > MAX_SKEW_MS) {
      return json({ error: "stale timestamp" }, 401);
    }
    if (!(await signatureMatches(secret(), timestamp, raw, signature))) {
      return json({ error: "bad signature" }, 401);
    }

    let payload: { loanId?: string; idempotencyKey?: string };
    try {
      payload = JSON.parse(raw);
    } catch {
      return json({ error: "invalid json" }, 400);
    }
    if (!payload.loanId || !payload.idempotencyKey) {
      return json({ error: "loanId and idempotencyKey are required" }, 400);
    }

    try {
      const result = await ctx.runMutation(internal.requests.recordReminder, {
        loanId: payload.loanId as never,
        idempotencyKey: payload.idempotencyKey,
      });
      return json(result);
    } catch (error) {
      return json({ error: error instanceof Error ? error.message : "failed" }, 400);
    }
  }),
});

/**
 * n8n reports a notification it delivered (email/Slack/Discord/log).
 * Body: { loanId, kind, channel, message, idempotencyKey }
 * Signed the same way as /reminder-status. Replays are ignored.
 */
http.route({
  path: "/notification",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const raw = await request.text();
    const timestamp = request.headers.get("x-lendloop-timestamp") ?? "";
    const signature = request.headers.get("x-lendloop-signature") ?? "";
    if (!timestamp || !signature) return json({ error: "missing signature" }, 401);
    if (Math.abs(Date.now() - Number(timestamp)) > MAX_SKEW_MS) {
      return json({ error: "stale timestamp" }, 401);
    }
    if (!(await signatureMatches(secret(), timestamp, raw, signature))) {
      return json({ error: "bad signature" }, 401);
    }

    let payload: {
      loanId?: string;
      kind?: "request_update" | "overdue_reminder";
      channel?: string;
      message?: string;
      idempotencyKey?: string;
    };
    try {
      payload = JSON.parse(raw);
    } catch {
      return json({ error: "invalid json" }, 400);
    }
    if (!payload.loanId || !payload.kind || !payload.message || !payload.idempotencyKey) {
      return json({ error: "loanId, kind, message and idempotencyKey are required" }, 400);
    }

    try {
      const result = await ctx.runMutation(internal.requests.recordNotification, {
        loanId: payload.loanId as never,
        kind: payload.kind,
        channel: payload.channel ?? "log",
        message: payload.message,
        idempotencyKey: payload.idempotencyKey,
      });
      return json(result);
    } catch (error) {
      return json({ error: error instanceof Error ? error.message : "failed" }, 400);
    }
  }),
});

export default http;
