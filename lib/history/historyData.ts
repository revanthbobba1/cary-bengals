// Read path for /history (issue #194). The aggregation lives in SQL views (migration 052) because
// Supabase's API returns at most 1000 rows per request and silently drops the rest; everything
// loaded here is either one row per team-season, or a `limit`ed slice of a view.
//
// Playoff placement is the exception: matchups carry no winners-bracket flag, so champions are
// inferred per season in lib/history/bracket.ts from that season's 19 playoff rows.

import siteMetadata from '@/data/siteMetadata'
import { createPublicClient } from '@/lib/supabase/public'
import { teamLogoOrAvatar, normalizeName } from '@/lib/memberAvatar'
import { inferBracket, type Bracket, type PlayoffRow } from '@/lib/history/bracket'
import { buildBracketFromSeeds } from '@/lib/playoffs/bracketView'
import { buildLoserView, type LoserView } from '@/lib/playoffs/consolation'

// PostgREST's default max rows per response. Hitting it exactly means rows were probably cut off.
const MAX_ROWS = 1000

export interface TeamSeason {
  team_id: string
  season_year: number
  owner_id: string
  owner_name: string
  team_name: string
  wins: number
  losses: number
  ties: number
  points_for: number
  points_against: number
  all_play_wins: number
  all_play_losses: number
  all_play_ties: number
  standings_rank: number
  points_for_rank: number
  // Missing until migration 060 is applied, when the view only holds completed seasons.
  season_complete?: boolean
}

export interface TeamInfo {
  id: string
  season_year: number
  name: string
  owner_id: string
  owner_name: string
  logo: string | null
}

export interface SeasonResult {
  season: number
  bracket: Bracket | null
  // Who took the last-place punishment; null when the season's shape doesn't allow working it out.
  loser: LoserView | null
}

export interface HistoryBase {
  // Completed seasons, newest first.
  seasons: number[]
  teamSeasons: TeamSeason[]
  // Standings so far for the season in progress. Kept apart from `teamSeasons` because nothing
  // about that season is decided yet.
  inProgressTeamSeasons: TeamSeason[]
  teamsById: Record<string, TeamInfo>
  results: Record<number, SeasonResult>
  // Owners with no team this season. Their games still count for everyone else; the all-time,
  // records and transaction lists just don't list them.
  formerOwnerIds: string[]
}

export interface OwnerSummary {
  ownerId: string
  // Lowercased first name -- the same key the league-members page and avatars use.
  slug: string
  name: string
  seasons: number
  wins: number
  losses: number
  ties: number
  winPct: number
  pointsFor: number
  pointsAgainst: number
  titles: number[]
  runnerUps: number[]
  // Seasons they took the last-place punishment ("the Loser").
  losers: number[]
  playoffAppearances: number
  // Winners'-bracket games, third place included; consolation games don't count.
  playoffWins: number
  playoffLosses: number
  // Regular-season standings rank across seasons.
  bestRank: number
  worstRank: number
}

function isFixtureEnv(): boolean {
  return (
    !process.env.NEXT_PUBLIC_SUPABASE_URL ||
    process.env.NEXT_PUBLIC_SUPABASE_URL.includes('your-project-ref')
  )
}

export function ownerSlug(ownerName: string): string {
  return normalizeName(ownerName)
}

function winPct(wins: number, losses: number, ties: number): number {
  const games = wins + losses + ties
  return games === 0 ? 0 : (wins + ties / 2) / games
}

// PostgREST returns NUMERIC columns as JSON numbers, but sums over them as strings in some
// versions, so normalise anything that comes out of an aggregate.
export function num(value: unknown): number {
  return typeof value === 'number' ? value : Number(value ?? 0)
}

export async function loadHistoryBase(): Promise<HistoryBase | null> {
  if (isFixtureEnv()) return null
  const supabase = createPublicClient()

  const [teamSeasonsResult, teamsResult, playoffsResult] = await Promise.all([
    supabase.from('league_team_seasons').select('*').limit(MAX_ROWS),
    supabase
      .from('teams')
      .select('id, season_year, name, owner_name, espn_owner_id, espn_team_id, espn_logo_url')
      .limit(MAX_ROWS),
    supabase
      .from('matchups')
      .select(
        'id, season_year, week_number, is_bye, home_team_id, away_team_id, home_score, away_score, winner'
      )
      .eq('is_playoffs', true)
      .limit(MAX_ROWS),
  ])
  if (teamSeasonsResult.error || teamsResult.error || playoffsResult.error) {
    console.error(
      'Failed to load league history:',
      teamSeasonsResult.error ?? teamsResult.error ?? playoffsResult.error
    )
    return null
  }
  if (
    (teamsResult.data?.length ?? 0) >= MAX_ROWS ||
    (playoffsResult.data?.length ?? 0) >= MAX_ROWS
  ) {
    console.error('League history hit the row cap; older seasons may be missing.')
  }

  const allTeamSeasons: TeamSeason[] = (teamSeasonsResult.data ?? []).map((row) => ({
    ...row,
    wins: num(row.wins),
    losses: num(row.losses),
    ties: num(row.ties),
    points_for: num(row.points_for),
    points_against: num(row.points_against),
    all_play_wins: num(row.all_play_wins),
    all_play_losses: num(row.all_play_losses),
    all_play_ties: num(row.all_play_ties),
    standings_rank: num(row.standings_rank),
    points_for_rank: num(row.points_for_rank),
  }))

  const teamSeasons = allTeamSeasons.filter((row) => row.season_complete !== false)
  const inProgressTeamSeasons = allTeamSeasons.filter((row) => row.season_complete === false)

  const teamsById: Record<string, TeamInfo> = {}
  // Teams not linked to ESPN have no owner id and no games.
  for (const team of (teamsResult.data ?? []).filter((t) => t.espn_team_id !== null)) {
    teamsById[team.id] = {
      id: team.id,
      season_year: team.season_year,
      name: team.name,
      owner_id: team.espn_owner_id as string,
      owner_name: team.owner_name,
      logo: teamLogoOrAvatar(team.espn_logo_url, team.owner_name),
    }
  }

  const seasons = [...new Set(teamSeasons.map((row) => row.season_year))].sort((a, b) => b - a)
  const results: Record<number, SeasonResult> = {}

  // The season's "Loser": last in the regular season unless they won the consolation bracket (see
  // lib/playoffs/consolation.ts). Seeds are the regular-season standings; null for a season whose
  // playoffs don't have the 12-team shape (2019-2020).
  const findLoser = (season: number): LoserView | null => {
    const games = (playoffsResult.data ?? [])
      .filter((row) => row.season_year === season)
      .map((row) => ({
        id: row.id,
        week_number: row.week_number,
        is_bye: row.is_bye,
        home_team_id: row.home_team_id,
        away_team_id: row.away_team_id,
        home_score: num(row.home_score),
        away_score: row.away_team_id === null ? null : num(row.away_score),
        winner: row.winner,
      }))
    if (games.length === 0) return null
    const seeds = teamSeasons
      .filter((row) => row.season_year === season)
      .sort((a, b) => a.standings_rank - b.standings_rank)
      .map((row) => row.team_id)
    const view = buildBracketFromSeeds(
      seeds,
      games,
      Math.min(...games.map((g) => g.week_number)),
      null
    )
    return view ? buildLoserView(view) : null
  }
  for (const season of seasons) {
    const rows = (playoffsResult.data ?? [])
      .filter((row) => row.season_year === season)
      .map(
        (row): PlayoffRow => ({
          week_number: row.week_number,
          is_bye: row.is_bye,
          home_team_id: row.home_team_id,
          away_team_id: row.away_team_id,
          home_score: num(row.home_score),
          away_score: num(row.away_score),
          winner: row.winner,
        })
      )
    results[season] = { season, bracket: inferBracket(rows), loser: findLoser(season) }
  }

  // Until this season's teams are linked to ESPN, former owners can't be told apart from ones not
  // linked yet, so nobody is hidden. Linked means every team, or as many as played the last
  // completed season (2025 has leftover rows that will never be linked).
  const currentRows = (teamsResult.data ?? []).filter(
    (team) => team.season_year === siteMetadata.currentSeason
  )
  const linkedRows = currentRows.filter((team) => team.espn_team_id !== null)
  const lastSeasonSize = teamSeasons.filter((row) => row.season_year === seasons[0]).length
  const allLinked =
    linkedRows.length > 0 &&
    (linkedRows.length === currentRows.length || linkedRows.length >= lastSeasonSize)
  const currentOwnerIds = new Set(linkedRows.map((team) => team.espn_owner_id as string))
  const formerOwnerIds = allLinked
    ? [...new Set(teamSeasons.map((row) => row.owner_id))].filter((id) => !currentOwnerIds.has(id))
    : []

  return { seasons, teamSeasons, inProgressTeamSeasons, teamsById, results, formerOwnerIds }
}

// The owner's name on their newest team. An owner's name can change between seasons, and their
// page address comes from it, so it can't depend on which season's row happens to be read first.
export function latestOwnerName(
  teamsById: Record<string, TeamInfo>,
  ownerId: string
): string | undefined {
  let newest: TeamInfo | undefined
  for (const team of Object.values(teamsById)) {
    if (team.owner_id === ownerId && (!newest || team.season_year > newest.season_year)) {
      newest = team
    }
  }
  return newest?.owner_name
}

// All-time rows per owner, from the team-season rows plus the inferred brackets. Computed here
// rather than read from `league_owner_totals` because titles and playoff appearances need the
// brackets anyway; the view stays as the SQL-side cross-check for the regular-season numbers.
export function summarizeOwners(base: HistoryBase): OwnerSummary[] {
  const byOwner = new Map<string, OwnerSummary>()
  for (const row of base.teamSeasons) {
    const existing = byOwner.get(row.owner_id)
    const name = latestOwnerName(base.teamsById, row.owner_id) ?? row.owner_name
    const summary: OwnerSummary = existing ?? {
      ownerId: row.owner_id,
      slug: ownerSlug(name),
      name,
      seasons: 0,
      wins: 0,
      losses: 0,
      ties: 0,
      winPct: 0,
      pointsFor: 0,
      pointsAgainst: 0,
      titles: [],
      runnerUps: [],
      losers: [],
      playoffAppearances: 0,
      playoffWins: 0,
      playoffLosses: 0,
      bestRank: Number.POSITIVE_INFINITY,
      worstRank: 0,
    }
    summary.seasons += 1
    summary.wins += row.wins
    summary.losses += row.losses
    summary.ties += row.ties
    summary.pointsFor += row.points_for
    summary.pointsAgainst += row.points_against
    summary.bestRank = Math.min(summary.bestRank, row.standings_rank)
    summary.worstRank = Math.max(summary.worstRank, row.standings_rank)

    if (base.results[row.season_year]?.loser?.loserId === row.team_id) {
      summary.losers.push(row.season_year)
    }
    const bracket = base.results[row.season_year]?.bracket
    if (bracket) {
      if (bracket.playoffTeamIds.includes(row.team_id)) summary.playoffAppearances += 1
      if (bracket.championId === row.team_id) summary.titles.push(row.season_year)
      if (bracket.runnerUpId === row.team_id) summary.runnerUps.push(row.season_year)
      const games = [
        ...bracket.quarterfinals,
        ...bracket.semifinals,
        bracket.final,
        bracket.thirdPlace,
      ]
      for (const game of games) {
        if (game.homeTeamId !== row.team_id && game.awayTeamId !== row.team_id) continue
        if (game.winnerTeamId === row.team_id) summary.playoffWins += 1
        else summary.playoffLosses += 1
      }
    }
    byOwner.set(row.owner_id, summary)
  }
  // The season in progress adds to records and points only. Seasons played, ranks, titles and
  // playoff numbers wait until it is complete.
  for (const row of base.inProgressTeamSeasons) {
    const summary = byOwner.get(row.owner_id)
    if (!summary) continue
    summary.wins += row.wins
    summary.losses += row.losses
    summary.ties += row.ties
    summary.pointsFor += row.points_for
    summary.pointsAgainst += row.points_against
  }
  return [...byOwner.values()]
    .map((summary) => ({ ...summary, winPct: winPct(summary.wins, summary.losses, summary.ties) }))
    .sort((a, b) => b.winPct - a.winPct || b.pointsFor - a.pointsFor)
}
