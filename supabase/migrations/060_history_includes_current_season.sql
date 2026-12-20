-- League History counts every finished game, including the season in progress.
--
-- Until now (052, 053) the history views held completed seasons only. They now hold every finished
-- game, and the views with a season column say whether that season is complete, so the app can
-- keep champions, titles and playoff numbers to completed seasons.
--
-- Apply this when the code that reads `season_complete` is released: older code would treat the
-- season in progress as finished.
--
-- CREATE OR REPLACE keeps grants and dependants, and only allows new columns at the end.
-- `league_h2h` and `league_streaks` read `league_games`, so they pick this up unchanged.

BEGIN;

CREATE OR REPLACE VIEW public.league_games WITH (security_invoker = true) AS
WITH completed AS (
  SELECT season_year FROM public.league_completed_seasons
),
sides AS (
  SELECT m.id AS matchup_id, m.season_year, m.week_number, m.is_playoffs,
         m.home_team_id AS team_id, m.away_team_id AS opp_team_id,
         m.home_score AS pf, m.away_score AS pa,
         CASE m.winner WHEN 'HOME' THEN 'W' WHEN 'AWAY' THEN 'L' ELSE 'T' END AS result
  FROM public.matchups m
  WHERE NOT m.is_bye AND m.winner <> 'UNDECIDED'
  UNION ALL
  SELECT m.id, m.season_year, m.week_number, m.is_playoffs,
         m.away_team_id, m.home_team_id,
         m.away_score, m.home_score,
         CASE m.winner WHEN 'AWAY' THEN 'W' WHEN 'HOME' THEN 'L' ELSE 'T' END
  FROM public.matchups m
  WHERE NOT m.is_bye AND m.winner <> 'UNDECIDED'
)
SELECT s.matchup_id, s.season_year, s.week_number, s.is_playoffs,
       s.team_id, t.name AS team_name, t.owner_name, t.espn_owner_id AS owner_id,
       s.opp_team_id, o.name AS opp_team_name, o.owner_name AS opp_owner_name,
       o.espn_owner_id AS opp_owner_id,
       s.pf, s.pa, s.pf - s.pa AS margin, s.result,
       (c.season_year IS NOT NULL) AS season_complete
FROM sides s
LEFT JOIN completed c ON c.season_year = s.season_year
JOIN public.teams t ON t.id = s.team_id
JOIN public.teams o ON o.id = s.opp_team_id
WHERE t.espn_team_id IS NOT NULL AND o.espn_team_id IS NOT NULL;

CREATE OR REPLACE VIEW public.league_team_seasons WITH (security_invoker = true) AS
WITH reg AS (
  SELECT * FROM public.league_games WHERE NOT is_playoffs
),
totals AS (
  SELECT team_id, season_year, owner_id, owner_name, team_name, season_complete,
         count(*) FILTER (WHERE result = 'W') AS wins,
         count(*) FILTER (WHERE result = 'L') AS losses,
         count(*) FILTER (WHERE result = 'T') AS ties,
         sum(pf) AS points_for,
         sum(pa) AS points_against
  FROM reg
  GROUP BY team_id, season_year, owner_id, owner_name, team_name, season_complete
),
all_play AS (
  SELECT a.team_id,
         count(*) FILTER (WHERE a.pf > b.pf) AS all_play_wins,
         count(*) FILTER (WHERE a.pf < b.pf) AS all_play_losses,
         count(*) FILTER (WHERE a.pf = b.pf) AS all_play_ties
  FROM reg a
  JOIN reg b ON b.season_year = a.season_year
            AND b.week_number = a.week_number
            AND b.team_id <> a.team_id
  GROUP BY a.team_id
)
SELECT t.team_id, t.season_year, t.owner_id, t.owner_name, t.team_name,
       t.wins, t.losses, t.ties, t.points_for, t.points_against,
       p.all_play_wins, p.all_play_losses, p.all_play_ties,
       rank() OVER (
         PARTITION BY t.season_year
         ORDER BY (t.wins + 0.5 * t.ties) / NULLIF(t.wins + t.losses + t.ties, 0) DESC,
                  t.points_for DESC
       ) AS standings_rank,
       rank() OVER (PARTITION BY t.season_year ORDER BY t.points_for DESC) AS points_for_rank,
       t.season_complete
FROM totals t
JOIN all_play p ON p.team_id = t.team_id;

-- Counts seasons and best/worst finishes, so it stays on completed seasons.
CREATE OR REPLACE VIEW public.league_owner_totals WITH (security_invoker = true) AS
SELECT owner_id,
       max(owner_name) AS owner_name,
       count(*) AS seasons,
       sum(wins) AS wins,
       sum(losses) AS losses,
       sum(ties) AS ties,
       sum(points_for) AS points_for,
       sum(points_against) AS points_against,
       min(standings_rank) AS best_rank,
       max(standings_rank) AS worst_rank
FROM public.league_team_seasons
WHERE season_complete
GROUP BY owner_id;

-- Lineups count once their game is decided. A completed season keeps every lineup, byes included.
CREATE OR REPLACE VIEW public.league_player_games WITH (security_invoker = true) AS
SELECT p.id, m.season_year, m.week_number, m.is_playoffs,
       p.player_name, p.position, p.pro_team, p.lineup_slot, p.is_starter, p.points,
       t.name AS team_name, t.owner_name, t.espn_owner_id AS owner_id
FROM public.matchup_player_scores p
JOIN public.matchups m ON m.id = p.matchup_id
LEFT JOIN public.league_completed_seasons c ON c.season_year = m.season_year
JOIN public.teams t ON t.id = CASE p.team_side WHEN 'home' THEN m.home_team_id ELSE m.away_team_id END
WHERE t.espn_team_id IS NOT NULL AND (c.season_year IS NOT NULL OR m.winner <> 'UNDECIDED');

CREATE OR REPLACE VIEW public.league_bench_weeks WITH (security_invoker = true) AS
SELECT m.season_year, m.week_number,
       t.name AS team_name, t.owner_name, t.espn_owner_id AS owner_id,
       sum(p.points) AS bench_points
FROM public.matchup_player_scores p
JOIN public.matchups m ON m.id = p.matchup_id
LEFT JOIN public.league_completed_seasons c ON c.season_year = m.season_year
JOIN public.teams t ON t.id = CASE p.team_side WHEN 'home' THEN m.home_team_id ELSE m.away_team_id END
WHERE p.lineup_slot = 'Bench' AND t.espn_team_id IS NOT NULL
  AND (c.season_year IS NOT NULL OR m.winner <> 'UNDECIDED')
GROUP BY m.id, p.team_side, m.season_year, m.week_number, t.name, t.owner_name, t.espn_owner_id;

CREATE OR REPLACE VIEW public.league_owner_transactions WITH (security_invoker = true) AS
SELECT t.espn_owner_id AS owner_id,
       max(t.owner_name) AS owner_name,
       count(*) FILTER (WHERE x.kind = 'WAIVER') AS waiver_claims,
       count(*) FILTER (WHERE x.kind = 'WAIVER' AND x.status = 'EXECUTED') AS claims_won,
       count(*) FILTER (WHERE x.kind = 'WAIVER' AND x.status = 'FAILED_INVALIDPLAYERSOURCE') AS claims_lost,
       coalesce(sum(x.bid_amount) FILTER (WHERE x.kind = 'WAIVER' AND x.status = 'EXECUTED'), 0) AS faab_spent,
       count(*) FILTER (WHERE x.kind = 'FREEAGENT') AS free_agent_pickups,
       count(*) FILTER (WHERE x.kind = 'TRADE') AS trades
FROM public.transactions x
JOIN public.teams t ON t.season_year = x.season_year AND t.espn_team_id = x.espn_team_id
GROUP BY t.espn_owner_id;

COMMIT;
