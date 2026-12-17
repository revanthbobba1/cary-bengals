-- RLS check for 059 (Hall of Shame). Run in the SQL editor after applying the migration;
-- everything is rolled back.

BEGIN;

-- A signed-in member without the commissioner role.
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"role":"authenticated","app_metadata":{"roles":["admin"]}}';

DO $$
BEGIN
  INSERT INTO public.loser_punishments (season_year, punishment) VALUES (1900, 'test');
  RAISE EXCEPTION 'FAIL: a member could add a punishment';
EXCEPTION WHEN insufficient_privilege THEN
  RAISE NOTICE 'PASS: member cannot add a punishment';
END $$;

DO $$
BEGIN
  INSERT INTO public.shame_media (season_year, youtube_url) VALUES (1900, 'https://youtu.be/x');
  RAISE EXCEPTION 'FAIL: a member could add media';
EXCEPTION WHEN insufficient_privilege THEN
  RAISE NOTICE 'PASS: member cannot add media';
END $$;

-- The commissioner can.
SET LOCAL "request.jwt.claims" =
  '{"role":"authenticated","app_metadata":{"roles":["admin","commissioner"]}}';

INSERT INTO public.loser_punishments (season_year, punishment) VALUES (1900, 'test');
INSERT INTO public.shame_media (season_year, youtube_url) VALUES (1900, 'https://youtu.be/x');

-- Anyone can read.
SET LOCAL ROLE anon;
SET LOCAL "request.jwt.claims" = '{"role":"anon"}';

SELECT
  (SELECT count(*) FROM public.loser_punishments WHERE season_year = 1900) AS punishments, -- 1
  (SELECT count(*) FROM public.shame_media WHERE season_year = 1900) AS media; -- 1

ROLLBACK;
