import type { NextRequest } from "next/server";
import { api, body, field, PracticeError, retries } from "@/lib/practice-api";
import { database, practice } from "@/lib/practice";

type Context = RouteContext<"/api/practice/[track]">;

export function GET(request: NextRequest, { params }: Context) {
  return api(request, async () => {
    const { tracks, sessions } = await practice((await params).track);
    return tracks[0] && { track: tracks[0], sessions };
  });
}

export function PATCH(request: NextRequest, { params }: Context) {
  return api(request, async () => {
    const data = await body(request, ["at", "note", "resource", "retry", "retry_add", "retry_remove"]);
    if (Object.keys(data).length < 2 || ("retry" in data &&
        (!Array.isArray(data.retry) || "retry_add" in data || "retry_remove" in data))) {
      throw new PracticeError("Provide changes and use only one retry mode");
    }
    const add = retries("retry_add" in data ? data.retry_add : []);
    const remove = retries("retry_remove" in data ? data.retry_remove : []);
    const sql = database();
    // Apply deltas inside the update so concurrent agents do not lose each other's retries.
    const retry = "retry" in data ? sql`${JSON.stringify(retries(data.retry))}::jsonb` : sql`(
      SELECT coalesce(jsonb_agg(item ORDER BY first_seen), '[]'::jsonb) FROM (
        SELECT item, min(ord) first_seen FROM
          jsonb_array_elements_text(retry || ${JSON.stringify(add)}::jsonb) WITH ORDINALITY AS r(item, ord)
        WHERE NOT (item = ANY(${remove}::text[])) GROUP BY item
      ) items
    )`;
    const [track] = await sql`UPDATE practice_tracks SET
      at = coalesce(${"at" in data ? field(data.at) : null}, at),
      note = coalesce(${"note" in data ? field(data.note) : null}, note),
      resource = coalesce(${"resource" in data ? field(data.resource, 4000) : null}, resource),
      retry = ${retry}, updated_by = ${data.source}, updated_at = now()
      WHERE slug = ${(await params).track} RETURNING *`;
    return track && { track };
  });
}

export function DELETE(request: NextRequest, { params }: Context) {
  return api(request, async () => {
    const { track } = await params;
    const force = request.nextUrl.searchParams.get("force") === "true";
    const sql = database();
    const [existing, , removed] = await sql.transaction([
      sql`SELECT slug FROM practice_tracks WHERE slug = ${track} FOR UPDATE`,
      sql`DELETE FROM practice_sessions WHERE track = ${track} AND ${force}`,
      sql`DELETE FROM practice_tracks WHERE slug = ${track}
        AND NOT EXISTS (SELECT 1 FROM practice_sessions WHERE track = ${track})
        RETURNING slug`,
    ]);
    if (existing.length && !removed.length) throw new PracticeError("Track has sessions", 409);
    return removed[0];
  });
}
