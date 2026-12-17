import { createPublicClient } from './public'
import { SHAME_BUCKET, type LoserPunishment, type ShameMedia } from '@/lib/types/shame'

export interface ShameData {
  punishments: LoserPunishment[]
  media: (ShameMedia & { photoUrl: string | null })[]
}

// Null if either read fails (including before migration 059 is applied), so the page can still
// list the Losers.
export async function loadShameData(): Promise<ShameData | null> {
  const supabase = createPublicClient()
  const [punishments, media] = await Promise.all([
    supabase.from('loser_punishments').select('season_year, punishment'),
    supabase
      .from('shame_media')
      .select('id, season_year, storage_path, youtube_url, caption')
      .order('created_at'),
  ])
  if (punishments.error || media.error) {
    console.error('Failed to load the Hall of Shame:', punishments.error ?? media.error)
    return null
  }
  return {
    punishments: punishments.data ?? [],
    media: (media.data ?? []).map((item: ShameMedia) => ({
      ...item,
      photoUrl: item.storage_path
        ? supabase.storage.from(SHAME_BUCKET).getPublicUrl(item.storage_path).data.publicUrl
        : null,
    })),
  }
}
