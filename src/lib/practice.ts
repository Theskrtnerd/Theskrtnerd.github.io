import { neon } from "@neondatabase/serverless";

export type Track = {
  slug: string;
  name: string;
  resource: string;
  at: string;
  retry: string[];
  note: string;
  updated_by: string;
  updated_at: Date;
  today_minutes: number;
  week_minutes: number;
  total_minutes: number;
  last_day: string | null;
};
export type Session = {
  id: string;
  day: string;
  track: string;
  minutes: number;
  what: string;
  source: string;
};

export function database() {
  return neon((process.env.DATABASE_URL || process.env.POSTGRES_URL)!);
}

export function localDay(date = new Date()) {
  return date.toLocaleDateString("sv-SE", { timeZone: "Australia/Adelaide" });
}

export function shift(day: string, offset: number) {
  const date = new Date(day);
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

export async function practice(slug?: string) {
  const sql = database();
  const today = localDay();
  const monday = shift(today, -((new Date(today).getUTCDay() + 6) % 7));
  const [tracks, sessions, days] = await sql.transaction([
    sql`SELECT t.*, max(day)::text last_day,
        coalesce(sum(minutes) FILTER (WHERE day = ${today}), 0)::int today_minutes,
        coalesce(sum(minutes) FILTER (WHERE day >= ${monday}), 0)::int week_minutes,
        coalesce(sum(minutes), 0)::int total_minutes
      FROM practice_tracks t LEFT JOIN practice_sessions s ON s.track = t.slug
      WHERE ${slug ?? null}::text IS NULL OR slug = ${slug ?? null}
      GROUP BY t.slug ORDER BY t.position`,
    sql`SELECT id, day::text, track, minutes, what, source FROM practice_sessions
      WHERE ${slug ?? null}::text IS NULL OR track = ${slug ?? null}
      ORDER BY day DESC, created_at DESC LIMIT 10`,
    sql`SELECT day::text, sum(minutes)::int minutes FROM practice_sessions
      WHERE ${!slug} GROUP BY day ORDER BY day`,
  ]) as [Track[], Session[], { day: string; minutes: number }[]];

  const activity = Object.fromEntries(days.map(d => [d.day, d.minutes]));
  let streak = 0;
  const end = activity[today] ? today : shift(today, -1);
  while (activity[shift(end, -streak)]) streak++;
  const stats = {
    streak,
    week_minutes: tracks.reduce((n, t) => n + t.week_minutes, 0),
    retry_count: tracks.reduce((n, t) => n + t.retry.length, 0),
  };
  return { tracks, sessions, stats, today, monday, activity };
}

export async function daySessions(day: string) {
  const sql = database();
  return await sql`SELECT s.id, s.day::text, t.name track, s.minutes, s.what, s.source
    FROM practice_sessions s JOIN practice_tracks t ON t.slug = s.track
    WHERE s.day = ${day} ORDER BY t.position, s.created_at` as Session[];
}
