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

ALTER TABLE practice_sessions ADD COLUMN IF NOT EXISTS problems jsonb;
ALTER TABLE practice_tracks ADD COLUMN IF NOT EXISTS sync_state jsonb;

CREATE UNIQUE INDEX IF NOT EXISTS practice_daily_sync
  ON practice_sessions(day, track) WHERE source = 'sync';

INSERT INTO practice_tracks (slug, name, position, resource, at, note, updated_by)
SELECT slug, name, position, resource, 'not started', 'not assessed yet', 'sync'
FROM (VALUES
  ('leetcode', 'LeetCode', 1, '[NeetCode 150](https://neetcode.io/roadmap) on [LeetCode](https://leetcode.com/u/Theskrtnerd/)'),
  ('chess', 'Chess', 2, '[chess.com](https://www.chess.com/member/bachtran2005) games'),
  ('ai-ml', 'TensorTonic', 3, '[TensorTonic](https://www.tensortonic.com)'),
  ('system-design', 'Hello Interview', 4, '[Hello Interview](https://www.youtube.com/@hello_interview) system design'),
  ('deep-ml', 'Deep-ML', 5, '[Deep-ML](https://www.deep-ml.com/profile/6h0NZuxSTYduD3mBAPkvxd7NG7z2)')
) AS seed(slug, name, position, resource)
ON CONFLICT (slug) DO NOTHING;
