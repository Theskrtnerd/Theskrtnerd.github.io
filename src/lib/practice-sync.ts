import { database, localDay, shift } from "./practice";

type Submission = { title: string; titleSlug: string; timestamp: string };
type Count = { difficulty: string; count: number };
type Game = { end_time: number; time_control: string };

class SourceError extends Error {}

async function read(url: string, options: RequestInit) {
  const response = await fetch(url, {
    ...options, cache: "no-store", signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new SourceError(`source returned HTTP ${response.status}`);
  return response.json();
}

function progress(sql: ReturnType<typeof database>, slug: string, at: string) {
  return sql`UPDATE practice_tracks SET at = ${at}, updated_by = 'sync', updated_at = now()
    WHERE slug = ${slug} RETURNING slug`;
}

async function leetcode(username: string) {
  const { data, errors } = await read("https://leetcode.com/graphql", {
    method: "POST",
    headers: { "Content-Type": "application/json", Referer: "https://leetcode.com" },
    body: JSON.stringify({
      query: `query Practice($username: String!) {
        matchedUser(username: $username) { submitStatsGlobal { acSubmissionNum { difficulty count } } }
        recentAcSubmissionList(username: $username, limit: 20) { title titleSlug timestamp }
      }`,
      variables: { username },
    }),
  });
  if (errors?.length || !data?.matchedUser) throw new SourceError("profile unavailable");
  const counts: Count[] = data.matchedUser.submitStatsGlobal.acSubmissionNum;
  const [total, easy, medium, hard] = ["All", "Easy", "Medium", "Hard"].map(level => {
    const item = counts.find(c => c.difficulty === level);
    if (!item || !Number.isInteger(item.count)) throw new Error("Missing count");
    return item.count;
  });
  const at = `${total} solved (${easy} easy, ${medium} medium, ${hard} hard)`;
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
  // Lock the track first. Merge by slug because the oldest day in the last 20 can be partial.
  const [updated] = await sql.transaction([
    progress(sql, "leetcode", at),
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
  return { days: days.size, at };
}

async function chess(username: string) {
  const base = `https://api.chess.com/pub/player/${encodeURIComponent(username)}`;
  const get = (path: string) => read(base + path, {
    headers: { "User-Agent": "PracticeTracker/1.0 (https://theskrtnerd.vercel.app)" },
  });
  const stats = await get("/stats");
  const ratings = ["rapid", "blitz", "bullet", "daily"].flatMap(mode => {
    const rating = stats[`chess_${mode}`]?.last?.rating;
    return Number.isInteger(rating) ? [`${mode} ${rating}`] : [];
  });
  const at = ratings.join(", ") || "unrated";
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
    progress(sql, "chess", at),
    ...Array.from(days, ([day, { games, seconds }]) =>
      sql`INSERT INTO practice_sessions (day, track, minutes, what, source)
        VALUES (${day}, 'chess', ${Math.max(1, Math.round(seconds / 60))},
          ${games + (games === 1 ? " game" : " games") + " on chess.com"}, 'sync')
        ON CONFLICT (day, track) WHERE source = 'sync'
        DO UPDATE SET minutes = excluded.minutes, what = excluded.what`),
  ]);
  if (!updated.length) throw new SourceError("track missing");
  return { days: days.size, at };
}

async function sync(username: string | undefined, run: typeof leetcode) {
  if (!username) return { skipped: true };
  try {
    return await run(username);
  } catch (error) {
    return { error: error instanceof SourceError ? error.message : "sync failed" };
  }
}

export async function syncPractice() {
  const [lc, games] = await Promise.all([
    sync(process.env.LEETCODE_USERNAME, leetcode),
    sync(process.env.CHESSCOM_USERNAME, chess),
  ]);
  return { leetcode: lc, chess: games };
}
