-- Workstream 3.1 of docs/END_OF_SEASON_PLAN.md: the end-of-season awards ballot (MVP, Manager of
-- the Year, Best/Worst Trade, ...). One ballot per season, editable categories, one vote per voter
-- per category, results public only after the commissioner reveals them.
--
-- New tables only. No existing table gets a column or trigger, so there is nothing to collide with
-- (the lesson from 036/037). Worth confirming against the live project before applying anyway
-- (`SELECT tgname FROM pg_trigger WHERE tgrelid = 'public.teams'::regclass AND NOT tgisinternal`),
-- since the live database is the source of truth, not this folder.
--
-- Anonymity: a vote is a (voter, category, team) row, so anyone who can read vote rows can see who
-- voted for whom. Nobody gets to except the voter themself (to pre-fill the form). The commissioner
-- does NOT read votes either; they see tallies only through reveal_season_awards() and who has
-- voted (not for whom) through get_season_award_voter_status(). Self-votes are allowed.
--
-- The vote target is a team (a season's `teams` row), the same unit the weekly poll and
-- `award_results` use; its owner is whoever `teams.owner_name`/`espn_owner_id` says.

CREATE TABLE public.season_award_ballots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  season_year integer NOT NULL UNIQUE,
  opens_at timestamptz NOT NULL DEFAULT now(),
  closes_at timestamptz NOT NULL,
  results_revealed_at timestamptz,
  -- Same reminder mechanics as poll_weeks (054): the job claims the ballot by setting
  -- reminder_sent_at, and moving closes_at re-arms it.
  reminder_hours_before integer NOT NULL DEFAULT 24
    CONSTRAINT season_award_ballots_reminder_hours_before_check
    CHECK (reminder_hours_before BETWEEN 1 AND 168),
  reminder_sent_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT season_award_ballots_window_check CHECK (closes_at > opens_at)
);

CREATE TABLE public.season_award_categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ballot_id uuid NOT NULL REFERENCES public.season_award_ballots(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 80),
  description text CHECK (description IS NULL OR char_length(description) <= 300),
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (ballot_id, name)
);

CREATE INDEX idx_season_award_categories_ballot ON public.season_award_categories(ballot_id);

CREATE TABLE public.season_award_votes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  category_id uuid NOT NULL REFERENCES public.season_award_categories(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  team_id uuid NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (category_id, user_id)
);

CREATE INDEX idx_season_award_votes_user ON public.season_award_votes(user_id);

-- Winners, written only by reveal_season_awards(). Ties keep every tied team (one row each).
CREATE TABLE public.season_award_results (
  category_id uuid NOT NULL REFERENCES public.season_award_categories(id) ON DELETE CASCADE,
  team_id uuid NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  vote_count integer NOT NULL,
  PRIMARY KEY (category_id, team_id)
);

CREATE INDEX idx_season_award_results_team ON public.season_award_results(team_id);

-- A moved close time makes the previous reminder stale, so re-arm it (same as 054).
CREATE OR REPLACE FUNCTION public.reset_award_reminder_on_close_change()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF NEW.closes_at IS DISTINCT FROM OLD.closes_at THEN
    NEW.reminder_sent_at := NULL;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER season_award_ballots_reset_reminder_on_close_change
  BEFORE UPDATE OF closes_at ON public.season_award_ballots
  FOR EACH ROW
  EXECUTE FUNCTION public.reset_award_reminder_on_close_change();

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------

ALTER TABLE public.season_award_ballots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.season_award_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.season_award_votes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.season_award_results ENABLE ROW LEVEL SECURITY;

-- Ballots and categories are not secret: members need them to vote, and the home page can show
-- "voting is open". Public read, commissioner write.
CREATE POLICY "Public can view award ballots"
  ON public.season_award_ballots FOR SELECT
  TO anon, authenticated
  USING (true);

CREATE POLICY "Commissioner can manage award ballots"
  ON public.season_award_ballots FOR ALL
  TO authenticated
  USING (public.jwt_has_role('commissioner'))
  WITH CHECK (public.jwt_has_role('commissioner'));

CREATE POLICY "Public can view award categories"
  ON public.season_award_categories FOR SELECT
  TO anon, authenticated
  USING (true);

CREATE POLICY "Commissioner can manage award categories"
  ON public.season_award_categories FOR ALL
  TO authenticated
  USING (public.jwt_has_role('commissioner'))
  WITH CHECK (public.jwt_has_role('commissioner'));

-- Votes: a voter sees and changes only their own row, and only while the ballot is open (opened,
-- not past closes_at, not revealed) and the team belongs to that ballot's season. There is
-- deliberately no commissioner policy here (see the anonymity note at the top).
CREATE POLICY "Voters can view own award votes"
  ON public.season_award_votes FOR SELECT
  TO authenticated
  USING (user_id = auth.uid());

CREATE POLICY "Voters can cast own award votes while open"
  ON public.season_award_votes FOR INSERT
  TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    AND public.jwt_has_role('admin')
    AND EXISTS (
      SELECT 1
      FROM public.season_award_categories c
      JOIN public.season_award_ballots b ON b.id = c.ballot_id
      JOIN public.teams t ON t.id = season_award_votes.team_id
      WHERE c.id = season_award_votes.category_id
        AND t.season_year = b.season_year
        AND b.opens_at <= now()
        AND b.closes_at > now()
        AND b.results_revealed_at IS NULL
    )
  );

CREATE POLICY "Voters can change own award votes while open"
  ON public.season_award_votes FOR UPDATE
  TO authenticated
  USING (
    user_id = auth.uid()
    AND EXISTS (
      SELECT 1
      FROM public.season_award_categories c
      JOIN public.season_award_ballots b ON b.id = c.ballot_id
      WHERE c.id = season_award_votes.category_id
        AND b.opens_at <= now()
        AND b.closes_at > now()
        AND b.results_revealed_at IS NULL
    )
  )
  WITH CHECK (
    user_id = auth.uid()
    AND EXISTS (
      SELECT 1
      FROM public.season_award_categories c
      JOIN public.season_award_ballots b ON b.id = c.ballot_id
      JOIN public.teams t ON t.id = season_award_votes.team_id
      WHERE c.id = season_award_votes.category_id
        AND t.season_year = b.season_year
        AND b.opens_at <= now()
        AND b.closes_at > now()
        AND b.results_revealed_at IS NULL
    )
  );

CREATE POLICY "Voters can withdraw own award votes while open"
  ON public.season_award_votes FOR DELETE
  TO authenticated
  USING (
    user_id = auth.uid()
    AND EXISTS (
      SELECT 1
      FROM public.season_award_categories c
      JOIN public.season_award_ballots b ON b.id = c.ballot_id
      WHERE c.id = season_award_votes.category_id
        AND b.opens_at <= now()
        AND b.closes_at > now()
        AND b.results_revealed_at IS NULL
    )
  );

-- Results are public only once the ballot is revealed. No write policy: only the SECURITY DEFINER
-- reveal function (below) writes this table.
CREATE POLICY "Public can view revealed award results"
  ON public.season_award_results FOR SELECT
  TO anon, authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.season_award_categories c
      JOIN public.season_award_ballots b ON b.id = c.ballot_id
      WHERE c.id = season_award_results.category_id
        AND b.results_revealed_at IS NOT NULL
    )
  );

-- ---------------------------------------------------------------------------
-- Functions
-- ---------------------------------------------------------------------------

-- Tally the votes and publish the winners. Commissioner only, and only once voting has closed
-- (close early by moving closes_at to now). Safe to re-run: it recomputes from scratch, so it also
-- repairs the results if a category was edited after a first reveal.
CREATE OR REPLACE FUNCTION public.reveal_season_awards(p_ballot_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_closes_at timestamptz;
BEGIN
  IF NOT public.jwt_has_role('commissioner') THEN
    RAISE EXCEPTION 'Commissioner access required';
  END IF;

  SELECT closes_at INTO v_closes_at
  FROM public.season_award_ballots WHERE id = p_ballot_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Ballot % not found', p_ballot_id;
  END IF;
  IF v_closes_at > now() THEN
    RAISE EXCEPTION 'Voting is still open; close it first by moving the close time to now';
  END IF;

  DELETE FROM public.season_award_results r
  USING public.season_award_categories c
  WHERE r.category_id = c.id AND c.ballot_id = p_ballot_id;

  INSERT INTO public.season_award_results (category_id, team_id, vote_count)
  SELECT category_id, team_id, vote_count
  FROM (
    SELECT v.category_id,
           v.team_id,
           count(*)::integer AS vote_count,
           max(count(*)) OVER (PARTITION BY v.category_id) AS top_count
    FROM public.season_award_votes v
    JOIN public.season_award_categories c ON c.id = v.category_id
    WHERE c.ballot_id = p_ballot_id
    GROUP BY v.category_id, v.team_id
  ) tallied
  WHERE vote_count = top_count;

  UPDATE public.season_award_ballots
  SET results_revealed_at = COALESCE(results_revealed_at, now())
  WHERE id = p_ballot_id;
END;
$$;

REVOKE ALL ON FUNCTION public.reveal_season_awards(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.reveal_season_awards(uuid) TO authenticated;

-- Who has voted, never for whom. A voter "has voted" once they have a vote in every category.
CREATE OR REPLACE FUNCTION public.get_season_award_voter_status(p_ballot_id uuid)
RETURNS TABLE (
  user_id uuid,
  email text,
  full_name text,
  votes_cast integer,
  category_count integer
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_category_count integer;
BEGIN
  IF NOT public.jwt_has_role('commissioner') THEN
    RAISE EXCEPTION 'Commissioner access required';
  END IF;

  SELECT count(*)::integer INTO v_category_count
  FROM public.season_award_categories WHERE ballot_id = p_ballot_id;

  RETURN QUERY
  SELECT
    u.id,
    u.email::text,
    (u.raw_user_meta_data->>'full_name')::text,
    count(v.id)::integer,
    v_category_count
  FROM auth.users u
  LEFT JOIN public.season_award_votes v
    ON v.user_id = u.id
   AND v.category_id IN (SELECT id FROM public.season_award_categories WHERE ballot_id = p_ballot_id)
  WHERE (u.raw_app_meta_data->'roles')::jsonb ? 'admin'
  GROUP BY u.id, u.email, u.raw_user_meta_data
  ORDER BY u.email;
END;
$$;

REVOKE ALL ON FUNCTION public.get_season_award_voter_status(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_season_award_voter_status(uuid) TO authenticated;

-- Voters still owing a full ballot, for the reminder job. Service role only, like 054's
-- get_unsubmitted_voters (the commissioner function above needs a commissioner JWT, which the
-- scheduled job does not have).
CREATE OR REPLACE FUNCTION public.get_unvoted_award_voters(p_ballot_id uuid)
RETURNS TABLE (
  user_id uuid,
  email text,
  full_name text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_category_count integer;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Service role access required';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.season_award_ballots WHERE id = p_ballot_id) THEN
    RAISE EXCEPTION 'Ballot % not found', p_ballot_id;
  END IF;
  SELECT count(*)::integer INTO v_category_count
  FROM public.season_award_categories WHERE ballot_id = p_ballot_id;

  RETURN QUERY
  SELECT u.id, u.email::text, (u.raw_user_meta_data->>'full_name')::text
  FROM auth.users u
  LEFT JOIN public.season_award_votes v
    ON v.user_id = u.id
   AND v.category_id IN (SELECT id FROM public.season_award_categories WHERE ballot_id = p_ballot_id)
  WHERE (u.raw_app_meta_data->'roles')::jsonb ? 'admin'
    AND u.email IS NOT NULL
  GROUP BY u.id, u.email, u.raw_user_meta_data
  HAVING count(v.id) < GREATEST(v_category_count, 1)
  ORDER BY u.email;
END;
$$;

REVOKE ALL ON FUNCTION public.get_unvoted_award_voters(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_unvoted_award_voters(uuid) TO service_role;

-- Winners per owner for the trophy case, grouped by `teams.espn_owner_id` like
-- league_owner_awards (058). Only revealed ballots have result rows, so this needs no extra check.
CREATE VIEW public.league_owner_season_awards WITH (security_invoker = true) AS
SELECT t.espn_owner_id AS owner_id,
       b.season_year,
       c.name AS category_name,
       r.vote_count
FROM public.season_award_results r
JOIN public.season_award_categories c ON c.id = r.category_id
JOIN public.season_award_ballots b ON b.id = c.ballot_id
JOIN public.teams t ON t.id = r.team_id
WHERE t.espn_team_id IS NOT NULL;
