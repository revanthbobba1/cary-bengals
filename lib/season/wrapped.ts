// Season wrapped (END_OF_SEASON_PLAN.md, 3.2): the highlights of one finished season. Pure
// functions over rows the caller already loaded; lib/season/wrappedData.ts does the reading.
// Luck comes from the report card (lib/history/reportCard.ts) so the two always agree.

import { inferBracket, type Bracket, type PlayoffRow } from '@/lib/history/bracket'
import { SINGLE_WEEK_PLAYOFFS_FROM } from '@/lib/history/recordsData'
import { buildTeamWeeks, luck, summarizeReport, type TeamWeek } from '@/lib/history/reportCard'
import type { TeamInfo } from '@/lib/history/historyData'

export interface WrappedMatchup {
  id: string
  season_year: number
  week_number: number
  is_playoffs: boolean
  is_bye: boolean
  home_team_id: string
  away_team_id: string | null
  home_score: number
  away_score: number
  winner: string
}

// One executed transaction, already tied to a team.
export interface WrappedTransaction {
  teamId: string
  kind: 'WAIVER' | 'FREEAGENT' | 'TRADE'
  bid: number
  playerName: string | null
  // Every team a trade involves. A trade is stored once, under one team, with both sides in its items.
  tradeTeamIds: string[]
}

export interface WrappedGame {
  week: number
  isPlayoffs: boolean
  winnerId: string
  loserId: string
  winnerScore: number
  loserScore: number
}

export interface WrappedScore {
  teamId: string
  oppId: string
  score: number
  week: number
  isPlayoffs: boolean
}

// One owner's season, for the swipeable recap (issue #231).
export interface OwnerRecap {
  teamId: string
  luck: number | null
  bestWeek: WrappedScore | null
  // The week with the most points left on the bench; null without box scores.
  worstBench: { week: number; left: number; actual: number; best: number } | null
  // The opponent who beat them most often (ties broken by total margin); null if never beaten.
  nemesis: { oppId: string; losses: number } | null
}

export interface Wrapped {
  season: number
  recaps: OwnerRecap[]
  bracket: Bracket
  highScore: WrappedScore | null
  lowScore: WrappedScore | null
  blowout: WrappedGame | null
  closest: WrappedGame | null
  // Actual wins minus the wins an all-play schedule would have given, regular season only.
  luckiest: { teamId: string; luck: number } | null
  unluckiest: { teamId: string; luck: number } | null
  // The biggest executed waiver bid; the data has no points-after-pickup to rank pickups by value.
  biggestBid: { teamId: string; bid: number; playerName: string | null } | null
  // Everyone tied for the most trades, empty when nobody traded.
  mostTrades: { teamIds: string[]; trades: number } | null
}

// The champion exists only once the final is decided: inferBracket returns null until then.
export function seasonBracket(matchups: WrappedMatchup[]): Bracket | null {
  const rows = matchups.filter((m) => m.is_playoffs)
  if (rows.length === 0) return null
  return inferBracket(
    rows.map(
      (m): PlayoffRow => ({
        week_number: m.week_number,
        is_bye: m.is_bye,
        home_team_id: m.home_team_id,
        away_team_id: m.away_team_id,
        home_score: m.home_score,
        away_score: m.away_score,
        winner: m.winner,
      })
    )
  )
}

export function buildWrapped(
  season: number,
  matchups: WrappedMatchup[],
  transactions: WrappedTransaction[],
  teamsById: Record<string, TeamInfo>,
  // This season's weeks with box scores, when they could be loaded.
  teamWeeks: TeamWeek[] = []
): Wrapped | null {
  const bracket = seasonBracket(matchups)
  if (!bracket) return null

  // 2019-2020 playoff rounds were two-week totals, which aren't comparable to a single week.
  const comparable = matchups.filter(
    (m) =>
      !m.is_bye &&
      m.away_team_id !== null &&
      m.winner !== 'UNDECIDED' &&
      (!m.is_playoffs || season >= SINGLE_WEEK_PLAYOFFS_FROM)
  )

  const scores: WrappedScore[] = comparable.flatMap((m) => [
    {
      teamId: m.home_team_id,
      oppId: m.away_team_id as string,
      score: m.home_score,
      week: m.week_number,
      isPlayoffs: m.is_playoffs,
    },
    {
      teamId: m.away_team_id as string,
      oppId: m.home_team_id,
      score: m.away_score,
      week: m.week_number,
      isPlayoffs: m.is_playoffs,
    },
  ])
  const highScore = scores.reduce<WrappedScore | null>(
    (best, s) => (!best || s.score > best.score ? s : best),
    null
  )
  const lowScore = scores.reduce<WrappedScore | null>(
    (best, s) => (!best || s.score < best.score ? s : best),
    null
  )

  const games: WrappedGame[] = comparable
    .filter((m) => m.winner === 'HOME' || m.winner === 'AWAY')
    .map((m) => {
      const homeWon = m.winner === 'HOME'
      return {
        week: m.week_number,
        isPlayoffs: m.is_playoffs,
        winnerId: homeWon ? m.home_team_id : (m.away_team_id as string),
        loserId: homeWon ? (m.away_team_id as string) : m.home_team_id,
        winnerScore: homeWon ? m.home_score : m.away_score,
        loserScore: homeWon ? m.away_score : m.home_score,
      }
    })
  const margin = (g: WrappedGame) => g.winnerScore - g.loserScore
  const blowout = games.reduce<WrappedGame | null>(
    (best, g) => (!best || margin(g) > margin(best) ? g : best),
    null
  )
  const closest = games.reduce<WrappedGame | null>(
    (best, g) => (!best || margin(g) < margin(best) ? g : best),
    null
  )

  // Luck is per owner; point it back at the season's team.
  const teamByOwner = new Map<string, string>()
  for (const m of matchups) {
    for (const id of [m.home_team_id, m.away_team_id]) {
      const team = id ? teamsById[id] : undefined
      if (team) teamByOwner.set(team.owner_id, team.id)
    }
  }
  const lines = summarizeReport(buildTeamWeeks(matchups, [], teamsById))
    .filter((line) => teamByOwner.has(line.ownerId))
    .map((line) => ({ teamId: teamByOwner.get(line.ownerId) as string, luck: luck(line) }))
    .sort((a, b) => b.luck - a.luck)
  const luckiest = lines[0] ?? null
  const unluckiest = lines.length > 1 ? lines[lines.length - 1] : null

  const luckByTeam = new Map(lines.map((l) => [l.teamId, l.luck]))
  const lossesBy = new Map<string, Map<string, { n: number; margin: number }>>()
  for (const g of games) {
    const byOpp = lossesBy.get(g.loserId) ?? new Map()
    const prev = byOpp.get(g.winnerId) ?? { n: 0, margin: 0 }
    byOpp.set(g.winnerId, { n: prev.n + 1, margin: prev.margin + margin(g) })
    lossesBy.set(g.loserId, byOpp)
  }
  const recaps: OwnerRecap[] = [...teamByOwner]
    .map(([ownerId, teamId]): OwnerRecap => {
      const nemesis = [...(lossesBy.get(teamId) ?? [])].sort(
        (a, b) => b[1].n - a[1].n || b[1].margin - a[1].margin
      )[0]
      const worst = teamWeeks
        .filter((w) => w.ownerId === ownerId && w.actual !== null && w.best !== null)
        .map((w) => ({
          week: w.week,
          actual: w.actual as number,
          best: w.best as number,
          left: (w.best as number) - (w.actual as number),
        }))
        .sort((a, b) => b.left - a.left)[0]
      return {
        teamId,
        luck: luckByTeam.get(teamId) ?? null,
        bestWeek:
          scores.filter((s) => s.teamId === teamId).sort((a, b) => b.score - a.score)[0] ?? null,
        worstBench: worst ?? null,
        nemesis: nemesis ? { oppId: nemesis[0], losses: nemesis[1].n } : null,
      }
    })
    .sort((a, b) =>
      (teamsById[a.teamId]?.owner_name ?? '').localeCompare(teamsById[b.teamId]?.owner_name ?? '')
    )

  const bids = transactions
    .filter((t) => t.kind === 'WAIVER' && t.bid > 0)
    .sort((a, b) => b.bid - a.bid)
  const biggestBid = bids[0]
    ? { teamId: bids[0].teamId, bid: bids[0].bid, playerName: bids[0].playerName }
    : null

  const tradeCounts = new Map<string, number>()
  for (const t of transactions) {
    if (t.kind !== 'TRADE') continue
    for (const id of new Set([t.teamId, ...t.tradeTeamIds])) {
      tradeCounts.set(id, (tradeCounts.get(id) ?? 0) + 1)
    }
  }
  const mostTradeCount = Math.max(0, ...tradeCounts.values())
  const mostTrades =
    mostTradeCount > 0
      ? {
          teamIds: [...tradeCounts].filter(([, n]) => n === mostTradeCount).map(([id]) => id),
          trades: mostTradeCount,
        }
      : null

  return {
    season,
    recaps,
    bracket,
    highScore,
    lowScore,
    blowout,
    closest,
    luckiest,
    unluckiest,
    biggestBid,
    mostTrades,
  }
}
