// Read path for season wrapped: one season's matchups (~110 rows) and executed transactions, both
// well under PostgREST's 1000-row cap, so neither needs paging.

import { createPublicClient } from '@/lib/supabase/public'
import { num, type HistoryBase } from '@/lib/history/historyData'
import { loadTeamWeeks } from '@/lib/history/reportCard'
import {
  buildWrapped,
  type Wrapped,
  type WrappedMatchup,
  type WrappedTransaction,
} from '@/lib/season/wrapped'

export async function loadWrapped(base: HistoryBase, season: number): Promise<Wrapped | null> {
  const supabase = createPublicClient()
  const [matchupsResult, transactionsResult, teamsResult] = await Promise.all([
    supabase
      .from('matchups')
      .select(
        'id, season_year, week_number, is_playoffs, is_bye, home_team_id, away_team_id, home_score, away_score, winner'
      )
      .eq('season_year', season),
    supabase
      .from('transactions')
      .select('kind, espn_team_id, bid_amount, items')
      .eq('season_year', season)
      .eq('status', 'EXECUTED'),
    supabase.from('teams').select('id, espn_team_id').eq('season_year', season),
  ])
  const failed = [matchupsResult, transactionsResult, teamsResult].find((r) => r.error)
  if (failed) {
    console.error('Failed to load season wrapped:', failed.error)
    return null
  }

  const matchups: WrappedMatchup[] = (matchupsResult.data ?? []).map((row) => ({
    ...row,
    home_score: num(row.home_score),
    away_score: num(row.away_score),
  }))
  const teamIdByEspn = new Map((teamsResult.data ?? []).map((t) => [t.espn_team_id, t.id]))
  const transactions = (transactionsResult.data ?? []).flatMap((row): WrappedTransaction[] => {
    const teamId = teamIdByEspn.get(row.espn_team_id)
    if (!teamId) return []
    const items = (Array.isArray(row.items) ? row.items : []) as {
      action: string
      player_name: string
      from_espn_team_id?: number | null
      to_espn_team_id?: number | null
    }[]
    const added = items.find((item) => item.action === 'ADD')
    const tradeTeamIds =
      row.kind === 'TRADE'
        ? items
            .flatMap((item) => [item.from_espn_team_id, item.to_espn_team_id])
            .flatMap((espnId) => {
              const id = espnId ? teamIdByEspn.get(espnId) : undefined
              return id ? [id] : []
            })
        : []
    return [
      {
        teamId,
        kind: row.kind,
        bid: num(row.bid_amount),
        playerName: added?.player_name ?? null,
        tradeTeamIds,
      },
    ]
  })
  // Box scores only feed the "worst benching" card; the recap still works without them.
  const weeks = ((await loadTeamWeeks(base.teamsById)) ?? []).filter((w) => w.season === season)
  return buildWrapped(season, matchups, transactions, base.teamsById, weeks)
}
