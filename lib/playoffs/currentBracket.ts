// The current season's playoff picture for the home page. Pure functions, no I/O.
//
// `matchups` has no flag separating playoff games from consolation games: every team plays in
// every playoff week and ESPN marks all of them `is_playoffs` (see lib/history/bracket.ts). The
// bracket is rebuilt from the shape instead: the top 6 seeds (same win %, then points-for order as
// the standings) are in, the top 2 get the first-week bye, and a team stays alive by winning each
// game against another live team. Anything that doesn't fit (the first week doesn't have exactly
// 2 games among the 4 non-bye seeds) returns null, and the home page simply shows no playoff
// labels rather than guessing.

import { BYE_TEAMS, PLAYOFF_TEAMS } from '@/lib/playoffs/odds'

export interface SeedGame {
  homeTeamId: string
  awayTeamId: string
  homeScore: number
  awayScore: number
}

export interface PlayoffGame {
  week: number
  isBye: boolean
  homeTeamId: string
  awayTeamId: string | null
  homeScore: number
  awayScore: number | null
}

export type TeamPlayoffStatus = 'bye' | 'in' | 'knockedOut' | 'missed'

export interface PlayoffPicture {
  // "Quarterfinals", "Semifinals", "Final" for the current week.
  roundLabel: string
  statusByTeam: Map<string, TeamPlayoffStatus>
  // Team-pair keys (see pairKey) of the current week's games between two live teams.
  playoffPairs: Set<string>
  // The semifinal losers, in the week of the final; null otherwise.
  thirdPlacePair: string | null
}

export const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`)

// Win % then points for, from final regular-season games only (so playoff results can't move seeds).
export function seedOrder(teamIds: string[], games: SeedGame[]): string[] {
  const wins = new Map<string, number>()
  const played = new Map<string, number>()
  const pf = new Map<string, number>()
  const add = (map: Map<string, number>, id: string, n: number) =>
    map.set(id, (map.get(id) ?? 0) + n)
  for (const g of games) {
    add(played, g.homeTeamId, 1)
    add(played, g.awayTeamId, 1)
    add(pf, g.homeTeamId, g.homeScore)
    add(pf, g.awayTeamId, g.awayScore)
    if (g.homeScore > g.awayScore) add(wins, g.homeTeamId, 1)
    else if (g.homeScore < g.awayScore) add(wins, g.awayTeamId, 1)
    else {
      add(wins, g.homeTeamId, 0.5)
      add(wins, g.awayTeamId, 0.5)
    }
  }
  const pct = (id: string) => (played.get(id) ? (wins.get(id) ?? 0) / played.get(id)! : 0)
  return [...teamIds].sort((a, b) => pct(b) - pct(a) || (pf.get(b) ?? 0) - (pf.get(a) ?? 0))
}

function roundLabel(liveTeams: number, round: number): string {
  if (liveTeams <= 2) return 'Final'
  if (liveTeams <= 4) return 'Semifinals'
  if (liveTeams <= 6) return 'Quarterfinals'
  return `Round ${round}`
}

// `games` are the playoff-period games from firstPlayoffWeek through currentWeek (earlier weeks
// must be final, the current week may be in progress).
export function buildPlayoffPicture(
  seeds: string[],
  games: PlayoffGame[],
  firstPlayoffWeek: number,
  currentWeek: number
): PlayoffPicture | null {
  if (seeds.length < PLAYOFF_TEAMS || currentWeek < firstPlayoffWeek) return null

  const live = new Set(seeds.slice(0, PLAYOFF_TEAMS))
  const byes = new Set(seeds.slice(0, BYE_TEAMS))
  const eliminated = new Set<string>()
  let playoffPairs = new Set<string>()
  let label = ''
  const semifinalLosers: string[] = []

  for (let week = firstPlayoffWeek; week <= currentWeek; week++) {
    const weekGames = games.filter((g) => g.week === week && !g.isBye && g.awayTeamId !== null)
    const liveGames = weekGames.filter((g) => live.has(g.homeTeamId) && live.has(g.awayTeamId!))
    // Week one: 6 live teams minus the 2 byes is exactly 2 games. Anything else isn't this shape.
    if (week === firstPlayoffWeek && liveGames.length !== (PLAYOFF_TEAMS - BYE_TEAMS) / 2) {
      return null
    }
    label = roundLabel(live.size, week - firstPlayoffWeek + 1)
    playoffPairs = new Set(liveGames.map((g) => pairKey(g.homeTeamId, g.awayTeamId!)))
    if (week === currentWeek) break
    // A finished week: each live game's loser is out. A tie is left alone rather than guessed at.
    for (const g of liveGames) {
      if (g.homeScore === g.awayScore) continue
      const loser = g.homeScore < (g.awayScore ?? 0) ? g.homeTeamId : g.awayTeamId!
      live.delete(loser)
      eliminated.add(loser)
      if (label === 'Semifinals') semifinalLosers.push(loser)
    }
  }

  const statusByTeam = new Map<string, TeamPlayoffStatus>()
  for (const id of seeds) {
    statusByTeam.set(
      id,
      eliminated.has(id)
        ? 'knockedOut'
        : live.has(id)
          ? byes.has(id) && currentWeek === firstPlayoffWeek
            ? 'bye'
            : 'in'
          : 'missed'
    )
  }
  const thirdPlacePair =
    label === 'Final' && semifinalLosers.length === 2
      ? pairKey(semifinalLosers[0], semifinalLosers[1])
      : null
  return { roundLabel: label, statusByTeam, playoffPairs, thirdPlacePair }
}
