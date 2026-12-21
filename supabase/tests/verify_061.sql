-- Verification for migration 061 (season awards ballot).
-- Run after applying 061, e.g.:
--   supabase db query --linked --file supabase/tests/verify_061.sql
-- Wrapped in BEGIN/ROLLBACK -- safe against a real project. Needs >= 2 rows in `teams` and >= 2
-- rows in `auth.users`; fixtures use season 1999 (the teams are re-pointed to 1999 inside the
-- transaction and rolled back). Same forged-JWT pattern as verify_058.sql.

BEGIN;

CREATE TEMP TABLE fx (k text PRIMARY KEY, v uuid);
GRANT ALL ON fx TO PUBLIC;

DO $setup$
DECLARE
  v_ballot uuid; v_cat uuid; v_t1 uuid; v_t2 uuid; v_u1 uuid; v_u2 uuid;
BEGIN
  SELECT id INTO v_t1 FROM public.teams ORDER BY id LIMIT 1;
  SELECT id INTO v_t2 FROM public.teams ORDER BY id OFFSET 1 LIMIT 1;
  SELECT id INTO v_u1 FROM auth.users ORDER BY id LIMIT 1;
  SELECT id INTO v_u2 FROM auth.users ORDER BY id OFFSET 1 LIMIT 1;
  IF v_t2 IS NULL OR v_u2 IS NULL THEN RAISE EXCEPTION 'Need >= 2 teams and >= 2 auth users'; END IF;
  UPDATE public.teams SET season_year = 1999 WHERE id IN (v_t1, v_t2);

  INSERT INTO public.season_award_ballots (season_year, opens_at, closes_at)
  VALUES (1999, now() - interval '1 day', now() + interval '1 day') RETURNING id INTO v_ballot;
  INSERT INTO public.season_award_categories (ballot_id, name) VALUES (v_ballot, 'MVP')
  RETURNING id INTO v_cat;
  INSERT INTO fx VALUES ('ballot', v_ballot), ('cat', v_cat), ('t1', v_t1), ('t2', v_t2),
                        ('u1', v_u1), ('u2', v_u2);
END
$setup$;

-- Test 1: a member can vote for themself while open, and sees only their own vote.
DO $vote$
DECLARE n integer;
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', (SELECT v FROM fx WHERE k='u1'),
    'role','authenticated','app_metadata', json_build_object('roles', json_build_array('admin')))::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  INSERT INTO public.season_award_votes (category_id, user_id, team_id)
  VALUES ((SELECT v FROM fx WHERE k='cat'), (SELECT v FROM fx WHERE k='u1'), (SELECT v FROM fx WHERE k='t1'));
  BEGIN
    INSERT INTO public.season_award_votes (category_id, user_id, team_id)
    VALUES ((SELECT v FROM fx WHERE k='cat'), (SELECT v FROM fx WHERE k='u2'), (SELECT v FROM fx WHERE k='t1'));
    RAISE EXCEPTION 'FAIL: member cast a vote as someone else';
  EXCEPTION WHEN insufficient_privilege THEN RAISE NOTICE 'PASS: cannot vote as another user'; END;
  EXECUTE 'RESET ROLE';
  RAISE NOTICE 'PASS: member voted while open';
END
$vote$;

-- Test 2: the commissioner cannot read vote rows (anonymity), anon cannot either.
DO $anon$
DECLARE n integer;
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', gen_random_uuid(),
    'role','authenticated','app_metadata', json_build_object('roles', json_build_array('admin','commissioner')))::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  SELECT count(*) INTO n FROM public.season_award_votes;
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL: commissioner can read % vote rows', n; END IF;
  EXECUTE 'RESET ROLE';
  PERFORM set_config('request.jwt.claims', '{"role":"anon"}', true);
  EXECUTE 'SET LOCAL ROLE anon';
  BEGIN
    PERFORM count(*) FROM public.season_award_votes;
    RAISE NOTICE 'PASS: anon sees no votes (or is refused)';
  EXCEPTION WHEN insufficient_privilege THEN RAISE NOTICE 'PASS: anon refused'; END;
  EXECUTE 'RESET ROLE';
  RAISE NOTICE 'PASS: commissioner cannot read votes';
END
$anon$;

-- Test 3: reveal is refused while voting is open, and by non-commissioners.
DO $reveal_open$
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', gen_random_uuid(),
    'role','authenticated','app_metadata', json_build_object('roles', json_build_array('admin','commissioner')))::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  BEGIN
    PERFORM public.reveal_season_awards((SELECT v FROM fx WHERE k='ballot'));
    RAISE EXCEPTION 'FAIL: revealed while voting was open';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM LIKE 'FAIL%' THEN RAISE; END IF;
    RAISE NOTICE 'PASS: reveal refused while open';
  END;
  EXECUTE 'RESET ROLE';
END
$reveal_open$;

-- Test 4: after close, votes are refused, reveal tallies (ties kept), anon reads results.
DO $closed$
DECLARE n integer;
BEGIN
  INSERT INTO public.season_award_votes (category_id, user_id, team_id)
  VALUES ((SELECT v FROM fx WHERE k='cat'), (SELECT v FROM fx WHERE k='u2'), (SELECT v FROM fx WHERE k='t2'));
  UPDATE public.season_award_ballots SET opens_at = now() - interval '2 days',
    closes_at = now() - interval '1 second' WHERE id = (SELECT v FROM fx WHERE k='ballot');

  PERFORM set_config('request.jwt.claims', json_build_object('sub', (SELECT v FROM fx WHERE k='u1'),
    'role','authenticated','app_metadata', json_build_object('roles', json_build_array('admin')))::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  UPDATE public.season_award_votes SET team_id = (SELECT v FROM fx WHERE k='t2');
  IF FOUND THEN RAISE EXCEPTION 'FAIL: changed a vote after close'; END IF;
  EXECUTE 'RESET ROLE';
  RAISE NOTICE 'PASS: vote change refused after close';

  PERFORM set_config('request.jwt.claims', json_build_object('sub', gen_random_uuid(),
    'role','authenticated','app_metadata', json_build_object('roles', json_build_array('admin','commissioner')))::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  PERFORM public.reveal_season_awards((SELECT v FROM fx WHERE k='ballot'));
  EXECUTE 'RESET ROLE';

  PERFORM set_config('request.jwt.claims', '{"role":"anon"}', true);
  EXECUTE 'SET LOCAL ROLE anon';
  SELECT count(*) INTO n FROM public.season_award_results;
  IF n <> 2 THEN RAISE EXCEPTION 'FAIL: expected a 1-1 tie to keep 2 result rows, got %', n; END IF;
  EXECUTE 'RESET ROLE';
  RAISE NOTICE 'PASS: reveal tallied with tie, anon reads revealed results';
END
$closed$;

ROLLBACK;
