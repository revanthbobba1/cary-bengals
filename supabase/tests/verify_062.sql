-- Verification for migration 062 (league_owner_transactions credits both sides of a trade).
-- Run after applying 062, e.g.:
--   supabase db query --linked --file supabase/tests/verify_062.sql
-- Wrapped in BEGIN/ROLLBACK -- safe against a real project. Fixtures use season 1999 with fake
-- ESPN team ids 9001-9003 and owners 'verify-062-*', so they can't collide with real rows.
-- Fails with an exception on the first wrong count.

BEGIN;

INSERT INTO public.teams (name, owner_name, season_year, espn_team_id, espn_owner_id) VALUES
  ('verify 062 A', 'Owner A', 1999, 9001, 'verify-062-a'),
  ('verify 062 B', 'Owner B', 1999, 9002, 'verify-062-b'),
  ('verify 062 C', 'Owner C', 1999, 9003, 'verify-062-c');

INSERT INTO public.transactions
  (season_year, espn_transaction_id, kind, status, espn_team_id, bid_amount, week_number, proposed_at, items)
VALUES
  -- A <-> B, stored under A: both must be credited.
  (1999, 'v062-t1', 'TRADE', 'EXECUTED', 9001, 0, 1, now(),
   '[{"action":"TRADE","from_espn_team_id":9001,"to_espn_team_id":9002},
     {"action":"TRADE","from_espn_team_id":9002,"to_espn_team_id":9001}]'),
  -- C <-> B, stored under C: B has now traded twice, A once, C once.
  (1999, 'v062-t2', 'TRADE', 'EXECUTED', 9003, 0, 2, now(),
   '[{"action":"TRADE","from_espn_team_id":9003,"to_espn_team_id":9002}]'),
  -- Items that name no team: only the stored team is credited.
  (1999, 'v062-t3', 'TRADE', 'EXECUTED', 9003, 0, 3, now(), '[]'),
  -- Waiver and free agent rows are unaffected.
  (1999, 'v062-w1', 'WAIVER', 'EXECUTED', 9001, 12, 1, now(), '[]'),
  (1999, 'v062-f1', 'FREEAGENT', 'EXECUTED', 9002, 0, 1, now(), '[]');

DO $check$
DECLARE
  v record;
BEGIN
  SELECT * INTO v FROM public.league_owner_transactions WHERE owner_id = 'verify-062-a';
  IF v.trades IS DISTINCT FROM 1 THEN
    RAISE EXCEPTION 'A trades: expected 1, got %', v.trades;
  END IF;
  IF v.claims_won IS DISTINCT FROM 1 OR v.faab_spent IS DISTINCT FROM 12 THEN
    RAISE EXCEPTION 'A waiver figures changed';
  END IF;

  SELECT * INTO v FROM public.league_owner_transactions WHERE owner_id = 'verify-062-b';
  IF v.trades IS DISTINCT FROM 2 THEN
    RAISE EXCEPTION 'B trades: expected 2, got %', v.trades;
  END IF;
  IF v.free_agent_pickups IS DISTINCT FROM 1 THEN
    RAISE EXCEPTION 'B free agent count changed';
  END IF;

  SELECT * INTO v FROM public.league_owner_transactions WHERE owner_id = 'verify-062-c';
  IF v.trades IS DISTINCT FROM 2 THEN
    RAISE EXCEPTION 'C trades: expected 2, got %', v.trades;
  END IF;

  RAISE NOTICE 'verify_062: ok';
END
$check$;

ROLLBACK;
