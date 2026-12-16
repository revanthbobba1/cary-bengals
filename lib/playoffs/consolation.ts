// The consolation bracket and "the Loser" (the league's last-place punishment). Pure functions, no
// I/O.
//
// The six teams that miss the playoffs (seeds 7-12) play three weeks of games against three
// different opponents each (a partial round robin, not a ladder: the pairings don't depend on
// results). The consolation champion is the team with the most wins there, points for breaking a
// tie -- that tiebreak is an assumption, not something the league has confirmed.
//
// The Loser rule (from the commissioner): whoever finished last in the regular season is the
// Loser, unless they win the consolation bracket, in which case second-to-last is the Loser.

import type { BracketView } from '@/lib/playoffs/bracketView'
import type { Matchup } from '@/lib/types/matchup'

export interface ConsolationRow {
  teamId: string
  // Regular-season seed (7-12).
  seed: number
  wins: number
  losses: number
  ties: number
  pointsFor: number
}

export interface ConsolationView {
  // Best first.
  rows: ConsolationRow[]
  // Null until a consolation game has been decided.
  leaderId: string | null
  // True once every consolation game is decided; until then the Loser is "if it ended now".
  isFinal: boolean
  loserId: string
  // Last in the regular season; the Loser unless they win the consolation bracket.
  lastPlaceId: string
  // The last-place team is leading (or won) the consolation bracket, so second-to-last is the Loser.
  lastPlaceSpared: boolean
}

const decided = (m: Matchup) => m.winner === 'HOME' || m.winner === 'AWAY' || m.winner === 'TIE'

export function buildConsolationView(view: BracketView, matchups: Matchup[]): ConsolationView {
  const { seeds, firstPlayoffWeek } = view
  const bottom = new Set(seeds.slice(seeds.length - 6))
  const games = matchups.filter(
    (m) =>
      m.week_number >= firstPlayoffWeek &&
      m.week_number <= firstPlayoffWeek + 2 &&
      !m.is_bye &&
      m.away_team_id !== null &&
      bottom.has(m.home_team_id) &&
      bottom.has(m.away_team_id)
  )

  const rows = new Map<string, ConsolationRow>(
    [...bottom].map((teamId) => [
      teamId,
      { teamId, seed: seeds.indexOf(teamId) + 1, wins: 0, losses: 0, ties: 0, pointsFor: 0 },
    ])
  )
  let decidedGames = 0
  for (const m of games) {
    if (!decided(m)) continue
    decidedGames++
    const home = rows.get(m.home_team_id)!
    const away = rows.get(m.away_team_id!)!
    home.pointsFor += m.home_score
    away.pointsFor += m.away_score ?? 0
    if (m.winner === 'HOME') {
      home.wins++
      away.losses++
    } else if (m.winner === 'AWAY') {
      away.wins++
      home.losses++
    } else {
      home.ties++
      away.ties++
    }
  }

  const points = (r: ConsolationRow) => r.wins + r.ties / 2
  const sorted = [...rows.values()].sort(
    (a, b) => points(b) - points(a) || b.pointsFor - a.pointsFor || a.seed - b.seed
  )

  const lastPlaceId = seeds[seeds.length - 1]
  const secondLastId = seeds[seeds.length - 2]
  const leaderId = decidedGames > 0 ? sorted[0].teamId : null
  const lastPlaceSpared = leaderId === lastPlaceId

  return {
    rows: sorted,
    leaderId,
    // 3 games a week for 3 weeks.
    isFinal: decidedGames === 9,
    loserId: lastPlaceSpared ? secondLastId : lastPlaceId,
    lastPlaceId,
    lastPlaceSpared,
  }
}
