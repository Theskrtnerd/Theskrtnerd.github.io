import type { NextRequest } from "next/server";
import { api, body, field, PracticeError } from "@/lib/practice-api";
import { database, localDay } from "@/lib/practice";

export function POST(request: NextRequest) {
  return api(request, async () => {
    const data = await body(request, ["track", "minutes", "what", "day", "at", "note"]);
    const track = field(data.track, 80);
    const what = field(data.what);
    const minutes = data.minutes;
    const today = localDay();
    const day = "day" in data ? field(data.day, 10) : today;
    if (!what || !track || typeof minutes !== "number" || !Number.isInteger(minutes) ||
        minutes < 1 || minutes > 1440 || !/^\d{4}-\d\d-\d\d$/.test(day) ||
        day > today || day < "0001-01-01" || !Number.isFinite(Date.parse(day)) ||
        new Date(day).toISOString().slice(0, 10) !== day) {
      throw new PracticeError("Invalid session");
    }
    const sql = database();
    const [session] = await sql`WITH target AS (
      UPDATE practice_tracks SET
        at = coalesce(${"at" in data ? field(data.at) : null}, at),
        note = coalesce(${"note" in data ? field(data.note) : null}, note),
        updated_at = now(), updated_by = ${data.source}
      WHERE slug = ${track} RETURNING slug
    ) INSERT INTO practice_sessions (day, track, minutes, what, source)
      SELECT ${day}::date, slug, ${minutes}, ${what}, ${data.source} FROM target
      ON CONFLICT (day, track) WHERE source = 'sync'
      DO UPDATE SET what = excluded.what, minutes = excluded.minutes
      RETURNING id, day::text, track, minutes, what, source`;
    return session && { session };
  });
}
