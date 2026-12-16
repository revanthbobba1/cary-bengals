// Shared read path for /schedule and /admin/poll's "last week's matchups" preview -- both need
// the same three things (current week, team names, all synced matchups), just sliced/grouped
// differently by the caller. Centralizing the Supabase reads here keeps fallback/error-logging
// behavior identical instead of hand-maintained copies drifting apart.
//
// /scoreboard existed as a separate current-week-only page through Phase 8c, then was folded
// into /schedule (current week pinned by default, with a week selector) once it became clear the
// two pages showed the same data at different granularity -- see docs/ESPN_INTEGRATION_PLAN.md's
// Phase 8c-data notes.

import { createPublicClient } from '@/lib/supabase/public'
import type { Matchup, MatchupPlayerScore } from '@/lib/types/matchup'
import { teamLogoOrAvatar } from '@/lib/memberAvatar'
import { FIRST_BACKFILLED_SEASON } from '@/lib/espn/firstSeason'

export interface ScheduleData {
  currentWeek: number | null
  // A plain object, not a Map: /schedule passes this across a Server-to-Client Component
  // boundary (for the week selector's instant client-side switching), and a Map doesn't survive
  // that serialization.
  teamNameById: Record<string, string>
  // The team's ESPN logo, else its owner's league-member photo; null only if neither exists.
  teamLogoById: Record<string, string | null>
  matchups: Matchup[]
}

// Seasons with synced matchups, newest first. One-row probes per season (not a select of every
// season_year, which would hit the API row cap) -- same approach as lib/espn/transactionData.ts.
export async function loadScheduleSeasons(currentSeason: number): Promise<number[]> {
  if (
    !process.env.NEXT_PUBLIC_SUPABASE_URL ||
    process.env.NEXT_PUBLIC_SUPABASE_URL.includes('your-project-ref')
  ) {
    return []
  }
  const supabase = createPublicClient()
  const probes = await Promise.all(
    Array.from({ length: currentSeason - FIRST_BACKFILLED_SEASON + 1 }, async (_, i) => {
      const year = currentSeason - i
      const { data } = await supabase
        .from('matchups')
        .select('season_year')
        .eq('season_year', year)
        .limit(1)
      return data?.length ? year : null
    })
  )
  return probes.filter((year): year is number => year !== null)
}

// `playerScoresForWeek` opts into box-score rows for ONE week (null = the week /schedule opens on
// by default: the current week, else the newest synced one). Omit it entirely when the caller
// doesn't render box scores. Not the whole season: Supabase caps a response at 1000 rows and a
// week alone is ~200, so a season-wide fetch silently dropped most players (and skewed the
// bench-based weekly awards) from about week 6 on.
export async function loadScheduleData(
  seasonYear: number,
  options?: { playerScoresForWeek: number | null }
): Promise<ScheduleData> {
  if (
    !process.env.NEXT_PUBLIC_SUPABASE_URL ||
    process.env.NEXT_PUBLIC_SUPABASE_URL.includes('your-project-ref')
  ) {
    return { currentWeek: null, teamNameById: {}, teamLogoById: {}, matchups: [] }
  }

  const supabase = createPublicClient()

  const [scheduleStateResult, teamsResult, matchupsResult] = await Promise.all([
    supabase
      .from('espn_schedule_state')
      .select('current_week')
      .eq('season_year', seasonYear)
      .maybeSingle(),
    supabase
      .from('teams')
      .select('id, name, owner_name, espn_logo_url')
      .eq('season_year', seasonYear),
    supabase
      .from('matchups')
      .select('*')
      .eq('season_year', seasonYear)
      .order('week_number')
      .order('espn_matchup_id'),
  ])

  if (scheduleStateResult.error) {
    console.error('Failed to load ESPN schedule state:', scheduleStateResult.error)
  }
  if (teamsResult.error) {
    console.error('Failed to load teams for schedule data:', teamsResult.error)
  }
  if (matchupsResult.error) {
    console.error('Failed to load matchups:', matchupsResult.error)
  }

  const teamNameById: Record<string, string> = {}
  const teamLogoById: Record<string, string | null> = {}
  for (const team of teamsResult.data ?? []) {
    teamNameById[team.id] = team.name
    teamLogoById[team.id] = teamLogoOrAvatar(team.espn_logo_url, team.owner_name)
  }

  type SyncedMatchup = Omit<Matchup, 'home_player_scores' | 'away_player_scores'>
  const matchups = (matchupsResult.data as SyncedMatchup[] | null) ?? []

  // A separate query, not a 4th parallel one -- it needs matchup ids, which only exist once the
  // query above has resolved. One week only (see the function's comment); the same default-week
  // rule as ScheduleWeekBrowser's `defaultWeek`, so the week it opens on always has its players.
  const currentWeek = scheduleStateResult.data?.current_week ?? null
  const syncedWeeks = [...new Set(matchups.map((m) => m.week_number))]
  const requestedWeek = options?.playerScoresForWeek ?? null
  const playerWeek =
    requestedWeek !== null && syncedWeeks.includes(requestedWeek)
      ? requestedWeek
      : currentWeek !== null && syncedWeeks.includes(currentWeek)
        ? currentWeek
        : (syncedWeeks.sort((a, b) => a - b).pop() ?? null)
  const weekMatchups =
    options && playerWeek !== null ? matchups.filter((m) => m.week_number === playerWeek) : []
  const playerScoresByMatchupAndSide = new Map<string, MatchupPlayerScore[]>()
  if (weekMatchups.length > 0) {
    const { data: playerScores, error: playerScoresError } = await supabase
      .from('matchup_player_scores')
      .select(
        'id, matchup_id, team_side, player_name, position, pro_team, lineup_slot, is_starter, points, sort_order, stat_breakdown, availability'
      )
      .in(
        'matchup_id',
        weekMatchups.map((matchup) => matchup.id)
      )
      .order('sort_order')

    if (playerScoresError) {
      console.error('Failed to load matchup player scores:', playerScoresError)
    } else {
      for (const row of playerScores ?? []) {
        const key = `${row.matchup_id}:${row.team_side}`
        const group = playerScoresByMatchupAndSide.get(key) ?? []
        group.push({
          id: row.id,
          player_name: row.player_name,
          position: row.position,
          pro_team: row.pro_team,
          lineup_slot: row.lineup_slot,
          is_starter: row.is_starter,
          points: row.points,
          stat_breakdown: row.stat_breakdown ?? {},
          availability: row.availability,
          sort_order: row.sort_order,
        })
        playerScoresByMatchupAndSide.set(key, group)
      }
    }
  }

  return {
    currentWeek,
    teamNameById,
    teamLogoById,
    matchups: matchups.map((matchup) => ({
      ...matchup,
      home_player_scores: playerScoresByMatchupAndSide.get(`${matchup.id}:home`) ?? null,
      away_player_scores: playerScoresByMatchupAndSide.get(`${matchup.id}:away`) ?? null,
    })),
  }
}
