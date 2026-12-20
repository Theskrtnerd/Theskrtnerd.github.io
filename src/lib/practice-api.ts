import { createHash, timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";
import { atlasCookie, validSession } from "./atlas-auth";

export class PracticeError extends Error {
  constructor(message: string, readonly status = 400) { super(message); }
}

function validBearer(request: NextRequest, token?: string) {
  const bearer = request.headers.get("authorization")?.match(/^Bearer (\S+)$/i)?.[1];
  const digest = (s: string) => createHash("sha256").update(s).digest();
  return !!token && !!bearer && timingSafeEqual(digest(token), digest(bearer));
}

function authorized(request: NextRequest) {
  if (validBearer(request, process.env.PRACTICE_API_TOKEN)) return true;
  const origin = request.headers.get("origin");
  return (!origin || origin === request.nextUrl.origin) &&
    validSession(request.cookies.get(atlasCookie)?.value);
}

export async function api(request: NextRequest, run: () => Promise<unknown>, auth: "practice" | "cron" = "practice") {
  const headers = { "Cache-Control": "private, no-store" };
  try {
    const allowed = auth === "cron" ? validBearer(request, process.env.CRON_SECRET) : authorized(request);
    if (!allowed) throw new PracticeError("Unauthorized", 401);
    const result = await run();
    if (!result) throw new PracticeError("Track not found", 404);
    return Response.json(result, { headers });
  } catch (error) {
    const e = error instanceof PracticeError ? error : new PracticeError("Practice unavailable", 503);
    return Response.json({ error: e.message }, { status: e.status, headers });
  }
}

export async function body(request: NextRequest, fields: string[], defaultSource?: string) {
  const value = await request.json().catch(() => null);
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      Object.keys(value).some(k => k !== "source" && !fields.includes(k))) {
    throw new PracticeError("Invalid request");
  }
  if (!("source" in value)) value.source = defaultSource;
  if (!["claude", "codex", "web", "sync"].includes(value.source)) {
    throw new PracticeError("Invalid source");
  }
  return value as Record<string, unknown>;
}

export function field(value: unknown, limit = 500) {
  if (typeof value !== "string" || value.length > limit || value.includes("\0")) {
    throw new PracticeError("Invalid text field");
  }
  return value.trim();
}

export function retries(value: unknown) {
  const list = typeof value === "string" ? [value] : value;
  if (!Array.isArray(list) || list.length > 100) throw new PracticeError("Invalid retry list");
  const items = list.map(item => field(item, 300));
  if (items.includes("")) throw new PracticeError("Empty retry");
  return [...new Set(items)];
}
