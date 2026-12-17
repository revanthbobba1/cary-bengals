// The playoff and consolation brackets for the /schedule page, built from a season's synced
// matchups. Pure functions, no I/O. Same league shape and same reasoning as
// lib/playoffs/currentBracket.ts (read its header first): 12 teams, and ESPN flags every
// playoff-week game (consolation included) as `is_playoffs`, so both brackets are rebuilt from the
// regular-season seeds instead of trusting that flag.
//
// Both brackets have the same six-team shape, one for seeds 1-6 and one for seeds 7-12:
//
//   Quarterfinals: the group's 3rd v 6th and 4th v 5th (its top two seeds are on a bye)
//   Semifinals:    each bye team plays a quarterfinal winner (the better seed gets the lower one)
//   Final:         the two semifinal winners
//
// The commissioner arranges the consolation matchups by hand in ESPN to follow this, so the data
// lines up from the second round on (checked 2021-2025). The one exception is week one: ESPN
// still lists a game between seeds 7 and 8, who are really on a bye, so that game is returned as
// `ignoredMatchupIds` and never counts.
//
// Rounds that haven't happened yet are placeholders ("Winner of QF", "Semifinal winner"); a
// placeholder is only replaced by real data once that week has started, because ESPN's pre-built
// future rows can't be trusted to hold the real pairings. Anything that doesn't fit the shape
// returns null and the page shows no bracket rather than a guess.

import { seedOrder } from '@/lib/playoffs/currentBracket'
import { BYE_TEAMS, PLAYOFF_TEAMS } from '@/lib/playoffs/odds'
import type { Matchup } from '@/lib/types/matchup'

export interface BracketSlot {
  teamId: string | null
  seed: number | null
  // Shown when there is no team yet ("Winner of QF").
  label: string
  // Null before the game starts.
  score: number | null
  won: boolean
}

export interface BracketMatch {
  key: string
  // Null for a placeholder, which has no game to open yet.
  matchupId: string | null
  top: BracketSlot
  bottom: BracketSlot
}

export interface BracketRound {
  name: string
  week: number
  matches: BracketMatch[]
  // Only the first round has byes.
  byeSlots: BracketSlot[]
}

// A playoff-week game that decides nothing: not in a bracket and not the third-place game.
export type OtherGame = BracketMatch & { week: number }

export interface BracketView {
  // Split by which half of the seeds is playing; consolation is empty when its bracket is null.
  otherGames: { playoff: OtherGame[]; consolation: OtherGame[] }
  rounds: BracketRound[]
  // The consolation bracket for seeds 7-12; null if its games don't fit the shape.
  consolationRounds: BracketRound[] | null
  // The semifinal losers' game, played the week of the final. A placeholder until then.
  thirdPlace: BracketMatch
  // Matchup ids of the real games in each bracket; the rest of a playoff week isn't in either.
  playoffMatchupIds: Set<string>
  consolationMatchupIds: Set<string>
  // ESPN's week-one game between seeds 7 and 8, who are on a bye.
  ignoredMatchupIds: Set<string>
  roundNameByWeek: Map<number, string>
  firstPlayoffWeek: number
  // Regular-season seed order, best first.
  seeds: string[]
}

const LEAGUE_TEAMS = 12

interface Built {
  rounds: BracketRound[]
  matchupIds: Set<string>
  thirdPlace: BracketMatch
}

// The fields of a game the brackets read (a full `Matchup` fits).
export type BracketGame = Pick<
  Matchup,
  | 'id'
  | 'week_number'
  | 'is_bye'
  | 'home_team_id'
  | 'away_team_id'
  | 'home_score'
  | 'away_score'
  | 'winner'
>

// `currentWeek` null means a finished past season (every week counts as started).
export function buildBracketView(
  matchups: (BracketGame & Pick<Matchup, 'is_playoffs'>)[],
  currentWeek: number | null
): BracketView | null {
  // Teams come from the games themselves, not the teams table: a season's table can hold extra
  // rows (2025 has 15 for a 12-team league).
  const teamIds = [
    ...new Set(
      matchups.flatMap((m) =>
        m.away_team_id ? [m.home_team_id, m.away_team_id] : [m.home_team_id]
      )
    ),
  ]
  if (teamIds.length !== LEAGUE_TEAMS) return null

  const regularWeeks = matchups.filter((m) => !m.is_playoffs).map((m) => m.week_number)
  if (regularWeeks.length === 0) return null
  const first = Math.max(...regularWeeks) + 1
  if (!matchups.some((m) => m.week_number === first)) return null
  if (currentWeek !== null && currentWeek < first) return null

  const seeds = seedOrder(
    teamIds,
    matchups
      .filter((m) => !m.is_playoffs && !m.is_bye && m.away_team_id !== null)
      .map((m) => ({
        homeTeamId: m.home_team_id,
        awayTeamId: m.away_team_id!,
        homeScore: m.home_score,
        awayScore: m.away_score!,
      }))
  )
  return buildBracketFromSeeds(seeds, matchups, first, currentWeek)
}

// The brackets for a known regular-season seed order (best first) and the season's games. History
// calls this directly with the standings order, since it has no regular-season games to seed from.
export function buildBracketFromSeeds(
  seeds: string[],
  matchups: BracketGame[],
  first: number,
  currentWeek: number | null
): BracketView | null {
  if (seeds.length !== LEAGUE_TEAMS) return null

  const started = (week: number) => currentWeek === null || week <= currentWeek
  const playable = (week: number) =>
    matchups.filter((m) => m.week_number === week && !m.is_bye && m.away_team_id !== null)

  const seedOf = (id: string) => seeds.indexOf(id) + 1
  const involves = (m: BracketGame, id: string) => m.home_team_id === id || m.away_team_id === id

  const teamSlot = (teamId: string, score: number | null, won: boolean): BracketSlot => ({
    teamId,
    seed: seedOf(teamId),
    label: '',
    score,
    won,
  })
  const emptySlot = (label: string): BracketSlot => ({
    teamId: null,
    seed: null,
    label,
    score: null,
    won: false,
  })
  const toMatch = (m: BracketGame): BracketMatch => {
    const showScores = started(m.week_number)
    return {
      key: m.id,
      matchupId: m.id,
      top: teamSlot(m.home_team_id, showScores ? m.home_score : null, m.winner === 'HOME'),
      bottom: teamSlot(m.away_team_id!, showScores ? m.away_score : null, m.winner === 'AWAY'),
    }
  }
  const winnerId = (m: BracketGame) =>
    m.winner === 'HOME' ? m.home_team_id : m.winner === 'AWAY' ? m.away_team_id : null
  const loserId = (m: BracketGame) =>
    m.winner === 'HOME' ? m.away_team_id : m.winner === 'AWAY' ? m.home_team_id : null
  // A game between two teams that are decided by an earlier round, before it has started.
  const pendingMatch = (key: string, ids: (string | null)[], label: string): BracketMatch => {
    const slot = (id: string | null | undefined) =>
      id ? teamSlot(id, null, false) : emptySlot(label)
    return { key, matchupId: null, top: slot(ids[0]), bottom: slot(ids[1]) }
  }

  // One six-team bracket over `group` (best seed first); null if week one doesn't have its shape.
  const buildGroup = (group: string[], strictPairs: boolean): Built | null => {
    const byeIds = group.slice(0, BYE_TEAMS)
    const playingIds = new Set(group.slice(BYE_TEAMS))

    // Quarterfinals: exactly two games, both sides among the four non-bye seeds.
    const quarterGames = playable(first).filter(
      (m) => playingIds.has(m.home_team_id) && playingIds.has(m.away_team_id!)
    )
    if (quarterGames.length !== (PLAYOFF_TEAMS - BYE_TEAMS) / 2) return null
    // The consolation games are arranged by hand, so until they are, ESPN's defaults (say 9v10 and
    // 11v12) would be drawn as the real quarterfinals. Require the actual pairings, 3rd v 6th and
    // 4th v 5th of the group. The playoff games come straight from ESPN, so they stay tolerant of a
    // seed order that differs from ESPN's.
    if (strictPairs) {
      const pairs = [
        [group[2], group[5]],
        [group[3], group[4]],
      ]
      const matched = pairs.every(([a, b]) =>
        quarterGames.some(
          (m) =>
            (m.home_team_id === a && m.away_team_id === b) ||
            (m.home_team_id === b && m.away_team_id === a)
        )
      )
      if (!matched) return null
    }

    // A semifinal is a bye team against a quarterfinal winner. Checking that (not just "a bye team
    // plays someone in the group") keeps ESPN's default pairings, before the commissioner has
    // arranged them, from being drawn as if they were the real bracket.
    const quarterWinners = new Set(quarterGames.map(winnerId))
    const isSemi = (m: BracketGame) => {
      const [home, away] = [m.home_team_id, m.away_team_id!]
      return (
        (byeIds.includes(home) && quarterWinners.has(away)) ||
        (byeIds.includes(away) && quarterWinners.has(home))
      )
    }
    const semiWeek = first + 1
    const semiGames = started(semiWeek) ? playable(semiWeek).filter(isSemi) : []
    const semisKnown = semiGames.length === BYE_TEAMS

    // Draw order: the top seed's semifinal first, and the quarterfinal feeding it on that side,
    // so the bracket reads top to bottom like any other (best seed on top, second on the bottom,
    // the rest between).
    if (semisKnown) {
      semiGames.sort((a, b) => +involves(b, byeIds[0]) - +involves(a, byeIds[0]))
      const topSemi = semiGames[0]
      const opponent =
        topSemi.home_team_id === byeIds[0] ? topSemi.away_team_id! : topSemi.home_team_id
      quarterGames.sort((a, b) => +involves(b, opponent) - +involves(a, opponent))
    }

    const finalWeek = first + 2
    const semiWinners = semiGames.map(winnerId)
    const finalGame =
      semisKnown && started(finalWeek)
        ? playable(finalWeek).find(
            (m) => semiWinners.includes(m.home_team_id) && semiWinners.includes(m.away_team_id!)
          )
        : undefined

    const semiMatches: BracketMatch[] = semisKnown
      ? semiGames.map(toMatch)
      : byeIds.map((id, i) => ({
          key: `semi-${id}`,
          matchupId: null,
          top: teamSlot(id, null, false),
          // Reseeded: the top seed draws the worse of the two quarterfinal winners.
          bottom: emptySlot(i === 0 ? 'Lowest seed left' : 'Other QF winner'),
        }))
    const finalMatches: BracketMatch[] = finalGame
      ? [toMatch(finalGame)]
      : [pendingMatch(`final-${byeIds[0]}`, semiWinners, 'Semifinal winner')]

    const semiLosers = semiGames.map(loserId)
    const thirdPlaceGame =
      semisKnown && started(finalWeek)
        ? playable(finalWeek).find(
            (m) => semiLosers.includes(m.home_team_id) && semiLosers.includes(m.away_team_id!)
          )
        : undefined

    return {
      thirdPlace: thirdPlaceGame
        ? toMatch(thirdPlaceGame)
        : pendingMatch(`third-${byeIds[0]}`, semiLosers, 'Semifinal loser'),
      rounds: [
        {
          name: 'Quarterfinals',
          week: first,
          matches: quarterGames.map(toMatch),
          byeSlots: byeIds.map((id) => teamSlot(id, null, false)),
        },
        { name: 'Semifinals', week: semiWeek, matches: semiMatches, byeSlots: [] },
        { name: 'Final', week: finalWeek, matches: finalMatches, byeSlots: [] },
      ],
      matchupIds: new Set(
        [...quarterGames, ...(semisKnown ? semiGames : []), ...(finalGame ? [finalGame] : [])].map(
          (m) => m.id
        )
      ),
    }
  }

  const winners = buildGroup(seeds.slice(0, PLAYOFF_TEAMS), false)
  if (!winners) return null
  const consolation = buildGroup(seeds.slice(PLAYOFF_TEAMS), true)

  // ESPN's week-one game between the two consolation byes.
  const consolationByes = seeds.slice(PLAYOFF_TEAMS, PLAYOFF_TEAMS + BYE_TEAMS)
  const ignoredMatchupIds = new Set(
    playable(first)
      .filter(
        (m) => consolationByes.includes(m.home_team_id) && consolationByes.includes(m.away_team_id!)
      )
      .map((m) => m.id)
  )

  const counted = new Set([
    ...winners.matchupIds,
    ...(consolation?.matchupIds ?? []),
    ...ignoredMatchupIds,
    winners.thirdPlace.matchupId,
  ])
  const otherGames = (group: string[]): OtherGame[] =>
    winners.rounds
      .filter((round) => started(round.week))
      .flatMap((round) =>
        playable(round.week)
          .filter(
            (m) =>
              !counted.has(m.id) &&
              group.includes(m.home_team_id) &&
              group.includes(m.away_team_id!)
          )
          .map((m) => ({ ...toMatch(m), week: round.week }))
      )

  return {
    otherGames: {
      playoff: otherGames(seeds.slice(0, PLAYOFF_TEAMS)),
      consolation: consolation ? otherGames(seeds.slice(PLAYOFF_TEAMS)) : [],
    },
    rounds: winners.rounds,
    consolationRounds: consolation?.rounds ?? null,
    thirdPlace: winners.thirdPlace,
    playoffMatchupIds: winners.matchupIds,
    consolationMatchupIds: consolation?.matchupIds ?? new Set(),
    ignoredMatchupIds,
    roundNameByWeek: new Map(winners.rounds.map((r) => [r.week, r.name])),
    firstPlayoffWeek: first,
    seeds,
  }
}
