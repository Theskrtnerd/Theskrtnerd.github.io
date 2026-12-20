import { database, localDay, shift } from "./practice";

type Submission = { title: string; titleSlug: string; timestamp: string };
type LichessGame = { createdAt: number; lastMoveAt: number };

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

// Blitz games from Lichess, grouped by Adelaide day. Minutes are real game
// durations (first to last move).
async function chess(username: string) {
  const today = localDay();
  // Fetch from a day earlier than we keep, so the oldest kept day is complete.
  const first = shift(today, -2);
  const since = new Date(shift(first, -1) + "T00:00:00Z").getTime();
  const url = `https://lichess.org/api/games/user/${encodeURIComponent(username)}` +
    `?perfType=blitz&moves=false&since=${since}`;
  const response = await fetch(url, {
    headers: { Accept: "application/x-ndjson", "User-Agent": "PracticeTracker/1.0 (https://theskrtnerd.vercel.app)" },
    cache: "no-store", signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new SourceError(`source returned HTTP ${response.status}`);
  const days = new Map<string, { games: number; ms: number }>();
  for (const line of (await response.text()).split("\n")) {
    if (!line.trim()) continue;
    const game: LichessGame = JSON.parse(line);
    const day = localDay(new Date(game.createdAt));
    if (day < first) continue;
    const entry = days.get(day) ?? { games: 0, ms: 0 };
    entry.games++;
    entry.ms += Math.max(0, game.lastMoveAt - game.createdAt);
    days.set(day, entry);
  }
  const sql = database();
  const [updated] = await sql.transaction([
    lock(sql, "chess"),
    ...Array.from(days, ([day, { games, ms }]) =>
      sql`INSERT INTO practice_sessions (day, track, minutes, what, source)
        VALUES (${day}, 'chess', ${Math.max(1, Math.round(ms / 60000))},
          ${games + (games === 1 ? " blitz game" : " blitz games") + " on lichess"}, 'sync')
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
  // problemsSolved can lag behind; per-category counts update right away.
  const categories = Array.isArray(user?.categoryFlame) ? user.categoryFlame : [];
  const byCategory = categories.reduce((n: number, c: { count?: unknown }) =>
    n + (Number.isInteger(c?.count) ? Number(c.count) : 0), 0);
  if (!Number.isInteger(user?.problemsSolved)) throw new SourceError("profile unavailable");
  const total = Math.max(user.problemsSolved, byCategory);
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
    sync(process.env.LICHESS_USERNAME, chess),
    sync(process.env.TENSORTONIC_USER_ID, tensortonic),
    sync(process.env.DEEPML_USER_ID, deepml),
  ]);
  return { leetcode: lc, chess: games, tensortonic: tt, deepml: dm };
}
