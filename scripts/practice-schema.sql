CREATE TABLE IF NOT EXISTS practice_tracks (
  slug text PRIMARY KEY,
  name text NOT NULL,
  position int NOT NULL,
  resource text NOT NULL,
  at text NOT NULL,
  retry jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(retry) = 'array'),
  note text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text NOT NULL CHECK (updated_by IN ('claude', 'codex', 'web', 'sync'))
);

CREATE TABLE IF NOT EXISTS practice_sessions (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  day date NOT NULL,
  track text NOT NULL REFERENCES practice_tracks(slug),
  minutes int NOT NULL CHECK (minutes > 0),
  what text NOT NULL,
  source text NOT NULL CHECK (source IN ('claude', 'codex', 'web', 'sync')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS practice_daily_sync
  ON practice_sessions(day, track) WHERE source = 'sync';

INSERT INTO practice_tracks (slug, name, position, resource, at, note, updated_by)
SELECT slug, name, position, resource, 'not started', 'not assessed yet', 'sync'
FROM (VALUES
  ('probability', 'Probability', 1, '[Stat 110](https://projects.iq.harvard.edu/stat110) lectures and strategic practice; [Brainstellar](https://brainstellar.com)'),
  ('maths', 'Maths', 2, '[Mathematics for Machine Learning](https://mml-book.github.io/); [3Blue1Brown](https://www.youtube.com/@3blue1brown) for intuition'),
  ('quant', 'Quant', 3, '[QuantGuide](https://www.quantguide.io); [Zetamac](https://arithmetic.zetamac.com) for mental maths'),
  ('market-making', 'Market making', 4, 'not chosen yet'),
  ('leetcode', 'LeetCode', 5, '[NeetCode 150](https://neetcode.io/roadmap)'),
  ('ai-ml', 'AI/ML', 6, '[Karpathy: Zero to Hero](https://karpathy.ai/zero-to-hero.html); [TensorTonic](https://www.tensortonic.com) for problems'),
  ('system-design', 'System design', 7, '[Hello Interview](https://www.youtube.com/@hello_interview)'),
  ('chess', 'Chess', 8, 'chess.com games; [Lichess](https://lichess.org) puzzles'),
  ('poker', 'Poker', 9, '[GTO Wizard](https://gtowizard.com) free tier'),
  ('logic', 'Logic', 10, '[Simon Tatham''s puzzles](https://www.chiark.greenend.org.uk/~sgtatham/puzzles/); [Jane Street puzzles](https://www.janestreet.com/puzzles/)')
) AS seed(slug, name, position, resource)
ON CONFLICT (slug) DO NOTHING;
