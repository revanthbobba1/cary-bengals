-- Hall of Shame (issue #236): each season's last-place punishment, plus photos and videos of it.
--
-- Who the Loser was is not stored: /history works it out from the matchups (see
-- lib/playoffs/consolation.ts). Only what can't be derived lives here.
--
-- Same RLS shape as press_conferences (049): public read, commissioner write.

CREATE TABLE public.loser_punishments (
  season_year INTEGER PRIMARY KEY,
  punishment  TEXT NOT NULL CHECK (char_length(btrim(punishment)) BETWEEN 1 AND 500),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Reuses the trigger function 028 created for articles/article_matchups.
CREATE TRIGGER loser_punishments_set_updated_at
  BEFORE UPDATE ON public.loser_punishments
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- One row per photo or video. A photo is a file in the shame-photos bucket below; a video is a
-- YouTube link, so no video is ever stored here.
CREATE TABLE public.shame_media (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  season_year  INTEGER NOT NULL,
  storage_path TEXT UNIQUE,
  youtube_url  TEXT,
  caption      TEXT CHECK (char_length(caption) <= 200),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (num_nonnulls(storage_path, youtube_url) = 1)
);

CREATE INDEX idx_shame_media_season ON public.shame_media (season_year DESC, created_at);

ALTER TABLE public.loser_punishments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shame_media ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Public can view loser punishments"
  ON public.loser_punishments FOR SELECT
  TO anon, authenticated
  USING (true);

CREATE POLICY "Commissioner can manage loser punishments"
  ON public.loser_punishments FOR ALL
  TO authenticated
  USING (public.jwt_has_role('commissioner'))
  WITH CHECK (public.jwt_has_role('commissioner'));

CREATE POLICY "Public can view shame media"
  ON public.shame_media FOR SELECT
  TO anon, authenticated
  USING (true);

CREATE POLICY "Commissioner can manage shame media"
  ON public.shame_media FOR ALL
  TO authenticated
  USING (public.jwt_has_role('commissioner'))
  WITH CHECK (public.jwt_has_role('commissioner'));

-- ---------------------------------------------------------------------------
-- Storage
-- ---------------------------------------------------------------------------

-- A public bucket: files are served by URL without a policy check. The size and type limits keep
-- uploads within Supabase's free storage (the browser also resizes before uploading).
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('shame-photos', 'shame-photos', true, 1048576, ARRAY['image/jpeg']);

-- SELECT is needed as well as DELETE: Storage looks a file up before removing it.
CREATE POLICY "Commissioner can manage shame photos"
  ON storage.objects FOR ALL
  TO authenticated
  USING (bucket_id = 'shame-photos' AND public.jwt_has_role('commissioner'))
  WITH CHECK (bucket_id = 'shame-photos' AND public.jwt_has_role('commissioner'));
