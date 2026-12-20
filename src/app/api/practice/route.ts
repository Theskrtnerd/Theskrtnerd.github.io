import type { NextRequest } from "next/server";
import { api, body, field, PracticeError } from "@/lib/practice-api";
import { database, practice } from "@/lib/practice";

export function GET(request: NextRequest) {
  return api(request, async () => {
    const { tracks, stats, sessions } = await practice();
    return { tracks, stats, sessions };
  });
}

export function POST(request: NextRequest) {
  return api(request, async () => {
    const data = await body(request, ["slug", "name", "resource"], "web");
    const slug = field(data.slug, 80);
    const name = field(data.name, 100);
    const resource = field(data.resource, 4000);
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) ||
        ["login", "sessions", "sync"].includes(slug) || !name || !resource) {
      throw new PracticeError("Invalid or reserved slug, name or resource");
    }
    const sql = database();
    const [track] = await sql`INSERT INTO practice_tracks
      (slug, name, resource, position, at, note, updated_by)
      SELECT ${slug}, ${name}, ${resource}, coalesce(max(position), 0) + 1,
        'not started', 'not assessed yet', ${data.source} FROM practice_tracks
      ON CONFLICT (slug) DO NOTHING RETURNING *`;
    if (!track) throw new PracticeError("Track already exists", 409);
    return { track };
  });
}
