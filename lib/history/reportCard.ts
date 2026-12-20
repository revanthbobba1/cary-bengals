// Manager report card (issue #233): lineup efficiency (points scored against the best legal lineup
// available that week) and luck (actual wins against the all-play expectation).

import { createPublicClient } from '@/lib/supabase/public'
import { num, type TeamInfo } from '@/lib/history/historyData'

// The league's starting lineup, unchanged since 2019. IR players can't be started.
const SLOTS: Record<string, number> = { QB: 1, RB: 2, WR: 2, TE: 1, K: 1, 'D/ST': 1 }
const FLEX_POSITIONS = ['RB', 'WR', 'TE']

const PAGE_SIZE = 1000
// Box scores are ~25 requests to read, so each server instance keeps the result briefly.
const CACHE_MS = 10 * 60 * 1000

export interface LineupPlayer {
  position: string
  lineup_slot: string
  is_starter: boolean
  points: number
}

// One team's finished game.
export interface TeamWeek {
  season: number
  week: number
  isPlayoffs: boolean
  ownerId: string
  result: 'W' | 'L' | 'T'
  // Share of the other teams that week this score would have beaten; regular season only.
  expectedWin: number | null
  // Null when the week has no box score.
  actual: number | null
  best: number | null
}

export interface ReportLine {
  ownerId: string
  // Weeks with a box score; efficiency and the bench figures cover these.
  lineupWeeks: number
  actual: number
  best: number
  perfectWeeks: number
  // Regular season.
  wins: number
  losses: number
  ties: number
  expectedWins: number
}

export function bestLineupPoints(players: LineupPlayer[]): number {
  // A slot can be left empty, so a negative scorer is never worth starting.
  const pool = players
    .filter((p) => p.lineup_slot !== 'IR' && p.points > 0)
    .sort((a, b) => b.points - a.points)
  const open = { ...SLOTS }
  let flexOpen = 1
  let total = 0
  // Highest first: each player takes their own position's slot, then the FLEX.
  for (const player of pool) {
    if (open[player.position] > 0) open[player.position] -= 1
    else if (flexOpen > 0 && FLEX_POSITIONS.includes(player.position)) flexOpen -= 1
    else continue
    total += player.points
  }
  return total
}

export function summarizeReport(weeks: TeamWeek[]): ReportLine[] {
  const lines = new Map<string, ReportLine>()
  for (const week of weeks) {
    const line = lines.get(week.ownerId) ?? {
      ownerId: week.ownerId,
      lineupWeeks: 0,
      actual: 0,
      best: 0,
      perfectWeeks: 0,
      wins: 0,
      losses: 0,
      ties: 0,
      expectedWins: 0,
    }
    if (week.actual !== null && week.best !== null) {
      line.lineupWeeks += 1
      line.actual += week.actual
      line.best += week.best
      if (week.best - week.actual < 0.005) line.perfectWeeks += 1
    }
    if (week.expectedWin !== null) {
      line.expectedWins += week.expectedWin
      if (week.result === 'W') line.wins += 1
      else if (week.result === 'L') line.losses += 1
      else line.ties += 1
    }
    lines.set(week.ownerId, line)
  }
  return [...lines.values()]
}

export const efficiency = (actual: number, best: number) => (best > 0 ? actual / best : 0)

export const luck = (line: ReportLine) => line.wins + line.ties / 2 - line.expectedWins

interface MatchupRow {
  id: string
  season_year: number
  week_number: number
  is_playoffs: boolean
  is_bye: boolean
  home_team_id: string
  away_team_id: string | null
  home_score: unknown
  away_score: unknown
  winner: string
}

type PlayerRow = LineupPlayer & { matchup_id: string; team_side: 'home' | 'away' }

export function buildTeamWeeks(
  matchups: MatchupRow[],
  players: PlayerRow[],
  teamsById: Record<string, TeamInfo>
): TeamWeek[] {
  const lineups = new Map<string, LineupPlayer[]>()
  for (const player of players) {
    const key = `${player.matchup_id}|${player.team_side}`
    const lineup = lineups.get(key) ?? []
    lineup.push({ ...player, points: num(player.points) })
    lineups.set(key, lineup)
  }

  const games = matchups.filter((m) => !m.is_bye && m.away_team_id && m.winner !== 'UNDECIDED')

  // Every regular-season score of a week, for the all-play comparison.
  const scores = new Map<string, number[]>()
  for (const game of games) {
    if (game.is_playoffs) continue
    const key = `${game.season_year}|${game.week_number}`
    scores.set(key, [...(scores.get(key) ?? []), num(game.home_score), num(game.away_score)])
  }

  return games.flatMap((game) =>
    (['home', 'away'] as const).flatMap((side): TeamWeek[] => {
      const teamId = side === 'home' ? game.home_team_id : (game.away_team_id as string)
      const ownerId = teamsById[teamId]?.owner_id
      if (!ownerId) return []
      const score = num(side === 'home' ? game.home_score : game.away_score)
      const field = scores.get(`${game.season_year}|${game.week_number}`)
      let expectedWin: number | null = null
      if (!game.is_playoffs && field && field.length > 1) {
        const beaten = field.filter((other) => other < score).length
        // Its own score is in the field once; any other equal score is a tie.
        const tied = field.filter((other) => other === score).length - 1
        expectedWin = (beaten + tied / 2) / (field.length - 1)
      }
      const lineup = lineups.get(`${game.id}|${side}`)
      const actual = lineup
        ? lineup.filter((p) => p.is_starter).reduce((sum, p) => sum + p.points, 0)
        : null
      return [
        {
          season: game.season_year,
          week: game.week_number,
          isPlayoffs: game.is_playoffs,
          ownerId,
          result: game.winner === 'TIE' ? 'T' : game.winner === side.toUpperCase() ? 'W' : 'L',
          expectedWin,
          actual,
          best: lineup ? Math.max(bestLineupPoints(lineup), actual as number) : null,
        },
      ]
    })
  )
}

// `orderBy` must be unique and survive a resync (box-score rows are deleted and reinserted with
// new ids), or rows can move between pages while they are being read.
async function loadAll<T>(table: string, columns: string, orderBy: string[]): Promise<T[]> {
  const supabase = createPublicClient()
  const page = (from: number) => {
    let query = supabase.from(table).select(columns, { count: 'exact' })
    for (const column of orderBy) query = query.order(column)
    return query.range(from, from + PAGE_SIZE - 1)
  }

  const first = await page(0)
  if (first.error) throw first.error
  const starts: number[] = []
  for (let from = PAGE_SIZE; from < (first.count ?? 0); from += PAGE_SIZE) starts.push(from)
  const rest = await Promise.all(starts.map(page))
  return [first, ...rest].flatMap((result) => {
    if (result.error) throw result.error
    return result.data as T[]
  })
}

let cached: { at: number; weeks: Promise<TeamWeek[]> } | null = null

export async function loadTeamWeeks(
  teamsById: Record<string, TeamInfo>
): Promise<TeamWeek[] | null> {
  if (!cached || Date.now() - cached.at > CACHE_MS) {
    cached = {
      at: Date.now(),
      weeks: Promise.all([
        loadAll<MatchupRow>(
          'matchups',
          'id, season_year, week_number, is_playoffs, is_bye, home_team_id, away_team_id, home_score, away_score, winner',
          ['id']
        ),
        loadAll<PlayerRow>(
          'matchup_player_scores',
          'matchup_id, team_side, position, lineup_slot, is_starter, points',
          ['matchup_id', 'team_side', 'sort_order']
        ),
      ]).then(([matchups, players]) => buildTeamWeeks(matchups, players, teamsById)),
    }
  }
  try {
    return await cached.weeks
  } catch (error) {
    cached = null
    console.error('Failed to load the report card:', error)
    return null
  }
}
