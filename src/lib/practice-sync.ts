import { database, localDay, shift } from "./practice";

type Submission = { title: string; titleSlug: string; timestamp: string };
type Game = { end_time: number; time_control: string };

class SourceError extends Error {}

async function read(url: string, options: RequestInit) {
  const response = await fetch(url, {
    ...options, cache: "no-store", signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new SourceError(`source returned HTTP ${response.status}`);
  return response.json();
}

// Lock the track row so concurrent syncs merge sessions one at a time.
function lock(sql: ReturnType<typeof database>, slug: string) {
  return sql`SELECT slug FROM practice_tracks WHERE slug = ${slug} FOR UPDATE`;
}

async function leetcode(username: string) {
  const { data, errors } = await read("https://leetcode.com/graphql", {
    method: "POST",
    headers: { "Content-Type": "application/json", Referer: "https://leetcode.com" },
    body: JSON.stringify({
      query: `query Practice($username: String!) {
        matchedUser(username: $username) { username }
        recentAcSubmissionList(username: $username, limit: 20) { title titleSlug timestamp }
      }`,
      variables: { username },
    }),
  });
  if (errors?.length || !data?.matchedUser) throw new SourceError("profile unavailable");
  const days = new Map<string, Map<string, string>>();
  const submissions: Submission[] = data.recentAcSubmissionList;
  for (const { timestamp, title, titleSlug } of submissions) {
    if (!title || !titleSlug || !Number.isFinite(+timestamp)) throw new Error("Invalid submission");
    const day = localDay(new Date(+timestamp * 1000));
    const problems = days.get(day) ?? new Map();
    problems.set(titleSlug, title);
    days.set(day, problems);
  }

  const sql = database();
  // Merge by slug because the oldest day in the last 20 can be partial.
  const [updated] = await sql.transaction([
    lock(sql, "leetcode"),
    ...Array.from(days, ([day, problems]) => sql`
      WITH merged AS (
        SELECT coalesce((SELECT problems FROM practice_sessions
          WHERE day = ${day} AND track = 'leetcode' AND source = 'sync'), '{}'::jsonb)
          || ${JSON.stringify(Object.fromEntries(problems))}::jsonb AS items
      )
      INSERT INTO practice_sessions (day, track, minutes, what, source, problems)
      SELECT ${day}, 'leetcode', 25 * count(*),
        'solved ' || count(*) || ': ' || string_agg(value, ', ' ORDER BY key), 'sync', items
      FROM merged, jsonb_each_text(items) GROUP BY items
      ON CONFLICT (day, track) WHERE source = 'sync'
      DO UPDATE SET minutes = excluded.minutes, what = excluded.what, problems = excluded.problems`),
  ]);
  if (!updated.length) throw new SourceError("track missing");
  return { days: days.size };
}

async function chess(username: string) {
  const base = `https://api.chess.com/pub/player/${encodeURIComponent(username)}`;
  const get = (path: string) => read(base + path, {
    headers: { "User-Agent": "PracticeTracker/1.0 (https://theskrtnerd.vercel.app)" },
  });
  const days = new Map<string, { games: number; seconds: number }>();
  const now = new Date();
  const today = localDay(now);
  // Include yesterday at the month boundary, even when UTC is still a month behind.
  const start = [today.slice(0, 8) + "01", shift(today, -1)].sort()[0];
  for (const offset of [-1, 0]) {
    const date = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + offset));
    const month = date.toISOString().slice(0, 7).replace("-", "/");
    const { games }: { games: Game[] } = await get("/games/" + month);
    for (const game of games) {
      const clock = /^(\d+)(?:\+(\d+))?$/.exec(game.time_control);
      if (!clock) continue;
      const day = localDay(new Date(game.end_time * 1000));
      if (day < start || day > today) continue;
      const entry = days.get(day) ?? { games: 0, seconds: 0 };
      entry.games++;
      // Estimate one player's clock with 40 moves of increment.
      entry.seconds += Number(clock[1]) + 40 * Number(clock[2] ?? 0);
      days.set(day, entry);
    }
  }
  const sql = database();
  const [updated] = await sql.transaction([
    lock(sql, "chess"),
    ...Array.from(days, ([day, { games, seconds }]) =>
      sql`INSERT INTO practice_sessions (day, track, minutes, what, source)
        VALUES (${day}, 'chess', ${Math.max(1, Math.round(seconds / 60))},
          ${games + (games === 1 ? " game" : " games") + " on chess.com"}, 'sync')
        ON CONFLICT (day, track) WHERE source = 'sync'
        DO UPDATE SET minutes = excluded.minutes, what = excluded.what`),
  ]);
  if (!updated.length) throw new SourceError("track missing");
  return { days: days.size };
}

const solved = (n: number, site: string) => `solved ${n} on ${site}`;

function upsertDay(sql: ReturnType<typeof database>, track: string, day: string, n: number, site: string) {
  // About 25 minutes per problem: these sites do not report time spent.
  return sql`INSERT INTO practice_sessions (day, track, minutes, what, source)
    VALUES (${day}, ${track}, ${25 * n}, ${solved(n, site)}, 'sync')
    ON CONFLICT (day, track) WHERE source = 'sync'
    DO UPDATE SET minutes = excluded.minutes, what = excluded.what`;
}

// TensorTonic exposes a public daily heatmap. Accept a list of {date, count}
// style entries or a {date: count} map, since the format is undocumented.
async function tensortonic(userId: string) {
  const { data } = await read(`https://api.tensortonic.com/api/user/${encodeURIComponent(userId)}/heatmap`, {
    headers: { "User-Agent": "PracticeTracker/1.0" },
  });
  const entries: [string, number][] = Array.isArray(data)
    ? data.map((e: Record<string, unknown>) => [
        String(e.date ?? e.day ?? ""), Number(e.count ?? e.value ?? e.solved ?? 0),
      ])
    : Object.entries(data ?? {}).map(([d, c]) => [d, Number(c)]);
  const days = new Map<string, number>();
  for (const [date, count] of entries) {
    const day = /^\d{4}-\d{2}-\d{2}/.test(date) ? date.slice(0, 10) : "";
    if (!day || !Number.isFinite(count)) throw new SourceError("unknown heatmap format");
    if (count > 0) days.set(day, (days.get(day) ?? 0) + count);
  }
  const sql = database();
  const [updated] = await sql.transaction([
    lock(sql, "ai-ml"),
    ...Array.from(days, ([day, n]) => upsertDay(sql, "ai-ml", day, n, "TensorTonic")),
  ]);
  if (!updated.length) throw new SourceError("track missing");
  return { days: days.size };
}

// Deep-ML only exposes a total solved count. Remember the total at the start
// of each local day and log today's increase.
async function deepml(userId: string) {
  const user = await read(`https://api.deep-ml.com/user/${encodeURIComponent(userId)}`, {
    headers: { "User-Agent": "PracticeTracker/1.0" },
  });
  const total = user?.problemsSolved;
  if (!Number.isInteger(total)) throw new SourceError("profile unavailable");
  const sql = database();
  const today = localDay(new Date());
  const [row] = await sql`SELECT sync_state FROM practice_tracks WHERE slug = 'deep-ml'`;
  if (!row) throw new SourceError("track missing");
  const state = row.sync_state as { day: string; start: number; total: number } | null;
  const start = !state ? total : state.day === today ? state.start : state.total;
  const next = { day: today, start, total };
  const n = total - start;
  await sql.transaction([
    sql`UPDATE practice_tracks SET sync_state = ${JSON.stringify(next)}::jsonb WHERE slug = 'deep-ml'`,
    ...(n > 0 ? [upsertDay(sql, "deep-ml", today, n, "Deep-ML")] : []),
  ]);
  return { days: n > 0 ? 1 : 0 };
}

async function sync(username: string | undefined, run: (id: string) => Promise<{ days: number }>) {
  if (!username) return { skipped: true };
  try {
    return await run(username);
  } catch (error) {
    return { error: error instanceof SourceError ? error.message : "sync failed" };
  }
}

export async function syncPractice() {
  const [lc, games, tt, dm] = await Promise.all([
    sync(process.env.LEETCODE_USERNAME, leetcode),
    sync(process.env.CHESSCOM_USERNAME, chess),
    sync(process.env.TENSORTONIC_USER_ID, tensortonic),
    sync(process.env.DEEPML_USER_ID, deepml),
  ]);
  return { leetcode: lc, chess: games, tensortonic: tt, deepml: dm };
}
