import { createPublicClient } from '@/lib/supabase/public'
import { buildBracketView } from '@/lib/playoffs/bracketView'
import { buildLoserView } from '@/lib/playoffs/consolation'

// The team id of a season's Loser once that can't change, else null. For the season in progress:
// finished seasons get theirs from loadHistoryBase, which doesn't cover an unfinished one, while
// the Loser can be settled weeks before the season ends.
export async function loadDecidedLoserId(season: number): Promise<string | null> {
  const { data, error } = await createPublicClient()
    .from('matchups')
    .select(
      'id, week_number, is_playoffs, is_bye, home_team_id, away_team_id, home_score, away_score, winner'
    )
    .eq('season_year', season)
  if (error || !data) {
    if (error) console.error('Failed to load matchups for the current Loser:', error)
    return null
  }
  const view = buildBracketView(data, null)
  const loser = view && buildLoserView(view)
  return loser?.isFinal ? loser.loserId : null
}
