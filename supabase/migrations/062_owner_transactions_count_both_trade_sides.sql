-- Issue #274: credit every team in a trade, not only the one the row is stored under.
--
-- The sync stores a completed trade as ONE `transactions` row under ONE team (`espn_team_id`), with
-- both sides in `items` (`from_espn_team_id` / `to_espn_team_id`). `league_owner_transactions` (052,
-- redefined in 060) counted trades per row, so the other team got no credit and the "Trades" column
-- on /history?tab=transactions was wrong.
--
-- Now each trade counts once for every distinct team it involves: the row's own team plus any
-- from/to team in its items. Waivers and free agents are unchanged (one team per row). A team id in
-- `items` with no matching `teams` row is dropped by the join, as before. Same columns in the same
-- order, so CREATE OR REPLACE keeps grants.
--
-- Test: supabase/tests/verify_062.sql.

BEGIN;

CREATE OR REPLACE VIEW public.league_owner_transactions WITH (security_invoker = true) AS
WITH credited AS (
  SELECT x.id, x.season_year, x.espn_team_id, x.kind, x.status, x.bid_amount
  FROM public.transactions x
  WHERE x.kind <> 'TRADE'
  UNION ALL
  -- UNION (not UNION ALL) inside the lateral: a team that appears on several items counts once.
  SELECT x.id, x.season_year, side.team_id, x.kind, x.status, x.bid_amount
  FROM public.transactions x
  CROSS JOIN LATERAL (
    SELECT x.espn_team_id AS team_id
    UNION
    SELECT (i ->> 'from_espn_team_id')::integer FROM jsonb_array_elements(x.items) i
    UNION
    SELECT (i ->> 'to_espn_team_id')::integer FROM jsonb_array_elements(x.items) i
  ) side
  WHERE x.kind = 'TRADE' AND side.team_id IS NOT NULL
)
SELECT t.espn_owner_id AS owner_id,
       max(t.owner_name) AS owner_name,
       count(*) FILTER (WHERE x.kind = 'WAIVER') AS waiver_claims,
       count(*) FILTER (WHERE x.kind = 'WAIVER' AND x.status = 'EXECUTED') AS claims_won,
       count(*) FILTER (WHERE x.kind = 'WAIVER' AND x.status = 'FAILED_INVALIDPLAYERSOURCE') AS claims_lost,
       coalesce(sum(x.bid_amount) FILTER (WHERE x.kind = 'WAIVER' AND x.status = 'EXECUTED'), 0) AS faab_spent,
       count(*) FILTER (WHERE x.kind = 'FREEAGENT') AS free_agent_pickups,
       count(*) FILTER (WHERE x.kind = 'TRADE') AS trades
FROM credited x
JOIN public.teams t ON t.season_year = x.season_year AND t.espn_team_id = x.espn_team_id
GROUP BY t.espn_owner_id;

COMMIT;
