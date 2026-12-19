import type { NextRequest } from "next/server";
import { api, PracticeError } from "@/lib/practice-api";
import { database, localDay } from "@/lib/practice";

type Game = { end_time: number; time_control: string };

export function POST(request: NextRequest) {
  return api(request, async () => {
    const username = process.env.CHESSCOM_USERNAME;
    if (!username) throw new PracticeError("Sync not configured", 404);
    const days = new Map<string, { games: number; seconds: number }>();
    const now = new Date();
    // Include the previous UTC month so Adelaide's first day is complete.
    for (const offset of [-1, 0]) {
      const date = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + offset));
      const month = date.toISOString().slice(0, 7).replace("-", "/");
      const url = `https://api.chess.com/pub/player/${encodeURIComponent(username)}/games/${month}`;
      const response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(10000) });
      if (!response.ok) throw new PracticeError("Chess.com unavailable", 502);
      const { games }: { games: Game[] } = await response.json();
      for (const game of games) {
        // Live games only. Estimate one player's clock with 40 moves of increment.
        const clock = /^(\d+)(?:\+(\d+))?$/.exec(game.time_control);
        if (!clock) continue;
        const day = localDay(new Date(game.end_time * 1000));
        if (day.slice(0, 7) !== localDay(now).slice(0, 7)) continue;
        const entry = days.get(day) ?? { games: 0, seconds: 0 };
        entry.games++;
        entry.seconds += Number(clock[1]) + 40 * Number(clock[2] ?? 0);
        days.set(day, entry);
      }
    }
    const sql = database();
    if (days.size) await sql.transaction(Array.from(days, ([day, { games, seconds }]) =>
      sql`INSERT INTO practice_sessions (day, track, minutes, what, source)
        VALUES (${day}, 'chess', ${Math.max(1, Math.round(seconds / 60))},
          ${games + (games === 1 ? " game" : " games") + " on chess.com"}, 'sync')
        ON CONFLICT (day, track) WHERE source = 'sync'
        DO UPDATE SET minutes = excluded.minutes, what = excluded.what`
    ));
    return { days: days.size };
  });
}
