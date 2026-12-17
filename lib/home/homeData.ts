// Read path for the home page's league snapshot. Each section loads independently and degrades to
// null/empty on failure, so one broken query never blanks the whole page. Deliberately lighter than
// lib/espn/scheduleData.ts: the home page needs scores and records, not per-player box scores.

import { createPublicClient } from '@/lib/supabase/public'
import { getPublishedArticles, type PublishedArticleSummary } from '@/lib/supabase/articles'
import { getPressConferences } from '@/lib/supabase/pressConferences'
import { teamLogoOrAvatar } from '@/lib/memberAvatar'
import siteMetadata from '@/data/siteMetadata'
import { computeWeeklyAwards, type Award } from '@/lib/awards/weeklyAwards'
import { loadAwardMatchups } from '@/lib/awards/loadWeek'
import type { PressConference } from '@/lib/types/pressConference'
import type { TransactionItem } from '@/lib/types/transaction'
import { computePlayoffOdds, type OddsGame, type TeamOdds } from '@/lib/playoffs/odds'
import {
  buildPlayoffPicture,
  pairKey,
  seedOrder,
  type TeamPlayoffStatus,
} from '@/lib/playoffs/currentBracket'
import { buildBracketView } from '@/lib/playoffs/bracketView'
import { buildLoserView } from '@/lib/playoffs/consolation'
import { SINGLE_WEEK_PLAYOFFS_FROM } from '@/lib/history/recordsData'
import {
  buildHistoryMoments,
  pickHistoryMoment,
  type HistoryGameRow,
  type HistoryMoment,
} from '@/lib/home/historyMoment'

const MIN_STREAK = 3

export interface StandingsRow {
  id: string
  name: string
  logo: string | null
  wins: number
  losses: number
  ties: number
  // Current run of at least MIN_STREAK consecutive wins or losses; absent otherwise.
  streak?: { kind: 'W' | 'L'; length: number }
  // Playoff picture from the remaining regular-season schedule; absent before the schedule syncs.
  odds?: Omit<TeamOdds, 'teamId'>
  // Once the playoffs start: where the team stands in the bracket. Absent before then.
  playoff?: TeamPlayoffStatus
}

export interface SnapshotMatchup {
  id: string
  homeName: string
  awayName: string | null
  homeLogo: string | null
  awayLogo: string | null
  homeScore: number
  awayScore: number | null
  homeProjected: number | null
  awayProjected: number | null
  isBye: boolean
  // A playoff game between two teams still in the bracket (the rest of the week is consolation).
  isPlayoffGame: boolean
  isThirdPlaceGame: boolean
  // ESPN's week-one game between seeds 7 and 8, who are on a bye in the consolation bracket.
  isConsolationBye: boolean
}

export interface SnapshotChampion {
  season: number
  // The championship week, for the banner's link to that week on /schedule.
  finalWeek: number
  name: string
  logo: string | null
  score: number | null
  runnerUpName: string
  runnerUpScore: number | null
}

export interface SnapshotLoser {
  season: number
  name: string
  logo: string | null
}

export interface PollRow {
  team_id: string
  team_name: string
  final_rank: number
  // Positive = moved up this many spots since last week, negative = moved down, 0 = no change.
  trend: number
}

export interface LatestPoll {
  seasonYear: number
  weekNumber: number
  rows: PollRow[]
  // Biggest riser(s) and faller(s) of the whole poll, not just the top 5.
  movers: { team_name: string; delta: number }[]
}

export interface WeekAwards {
  weekNumber: number
  awards: Award[]
  teamLogoById: Record<string, string | null>
}

export interface SnapshotTransaction {
  id: string
  teamName: string
  teamLogo: string | null
  weekNumber: number
  // Already-rendered one-liner, e.g. "Added Puka Nacua, dropped Joe Flacco ($12)".
  summary: string
}

export interface HomeSnapshot {
  latestTransactions: SnapshotTransaction[]
  // A highlight from the same week in a past season; null when there's no history for this week.
  historyMoment: HistoryMoment | null
  latestArticle: PublishedArticleSummary | null
  recentArticles: PublishedArticleSummary[]
  latestConference: PressConference | null
  latestPoll: LatestPoll | null
  standings: StandingsRow[]
  week: number | null
  matchups: SnapshotMatchup[]
  // Awards for the last completed week (current week - 1); null early in the season.
  awards: WeekAwards | null
  // Current playoff round ("Quarterfinals"); null outside the playoffs.
  roundLabel: string | null
  // Set once the final is decided; the home page banner shows until the season rollover.
  champion: SnapshotChampion | null
  // Set once the consolation bracket can no longer change who it is.
  loser: SnapshotLoser | null
}

function hasSupabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  return Boolean(url) && !url!.includes('your-project-ref')
}

async function settle<T>(label: string, promise: Promise<T>, fallback: T): Promise<T> {
  try {
    return await promise
  } catch (error) {
    console.error(`Failed to load ${label} for the home page:`, error)
    return fallback
  }
}

async function loadLatestPoll(): Promise<LatestPoll | null> {
  if (!hasSupabase()) return null
  const supabase = createPublicClient()
  // Same rule as /poll: only a locked week is public, and a locked week with no results is skipped.
  const { data, error } = await supabase
    .from('poll_weeks')
    .select('season_year, week_number, poll_results!inner(id)')
    .eq('is_locked', true)
    .order('season_year', { ascending: false })
    .order('week_number', { ascending: false })
    .limit(1)
  if (error) throw error
  const latest = data?.[0]
  if (!latest) return null
  const { data: results, error: resultsError } = await supabase
    .from('poll_results')
    .select(
      'team_id, final_rank, trend, team:teams(name), poll_week:poll_weeks!inner(season_year, week_number)'
    )
    .eq('poll_week.season_year', latest.season_year)
    .eq('poll_week.week_number', latest.week_number)
    .order('final_rank')
  if (resultsError) throw resultsError

  const all = (results ?? []).map((r) => ({
    team_id: r.team_id,
    team_name: (r.team as unknown as { name: string } | null)?.name ?? 'Unknown Team',
    final_rank: r.final_rank,
    // Stored as '↑3' / '↓2' / '-' (see the recalculate function in migration 041).
    trend: parseTrend(r.trend),
  }))
  // The whole poll, not just a top 5: it sits beside the standings card, which lists every team.
  const rows: PollRow[] = all
  const risers = all.filter((r) => r.trend > 0).sort((a, b) => b.trend - a.trend)
  const fallers = all.filter((r) => r.trend < 0).sort((a, b) => a.trend - b.trend)
  // Ties for biggest move all show: "who moved most" is a fact, not a pick of one of them.
  const movers = [
    ...risers.filter((r) => r.trend === risers[0].trend),
    ...fallers.filter((r) => r.trend === fallers[0].trend),
  ].map((r) => ({ team_name: r.team_name, delta: r.trend }))
  return { seasonYear: latest.season_year, weekNumber: latest.week_number, rows, movers }
}

// '↑3' -> 3, '↓2' -> -2, '-' or null -> 0.
function parseTrend(trend: string | null): number {
  const match = trend?.match(/^([↑↓])(\d+)$/)
  if (!match) return 0
  return (match[1] === '↑' ? 1 : -1) * Number(match[2])
}

// Awards for one finished week, from that week's matchups and box scores (see
// lib/awards/loadWeek.ts) rather than widening the every-completed-week query the streaks use.
async function loadLastWeekAwards(
  supabase: ReturnType<typeof createPublicClient>,
  season: number,
  weekNumber: number,
  nameById: Map<string, string>,
  logoById: Map<string, string | null>
): Promise<WeekAwards | null> {
  if (weekNumber < 1) return null
  const matchups = await loadAwardMatchups(supabase, season, weekNumber)
  const awards = computeWeeklyAwards(matchups, Object.fromEntries(nameById))
  if (awards.length === 0) return null
  return { weekNumber, awards, teamLogoById: Object.fromEntries(logoById) }
}

async function loadStandingsAndMatchups(season: number): Promise<{
  standings: StandingsRow[]
  week: number | null
  matchups: SnapshotMatchup[]
  awards: WeekAwards | null
  // "Quarterfinals" etc. while the playoffs are on and the bracket could be worked out; else null.
  roundLabel: string | null
  champion: SnapshotChampion | null
  loser: SnapshotLoser | null
}> {
  if (!hasSupabase()) {
    return {
      standings: [],
      week: null,
      matchups: [],
      awards: null,
      roundLabel: null,
      champion: null,
      loser: null,
    }
  }
  const supabase = createPublicClient()

  const [teamsResult, stateResult, scheduleResult] = await Promise.all([
    supabase
      .from('teams')
      .select('id, name, owner_name, espn_logo_url, wins, losses, ties')
      .eq('season_year', season),
    supabase
      .from('espn_schedule_state')
      .select('current_week')
      .eq('season_year', season)
      .maybeSingle(),
    // The whole regular season (~84 rows): finished games give points for, the rest are what the
    // playoff odds simulate.
    supabase
      .from('matchups')
      .select('week_number, home_team_id, away_team_id, home_score, away_score, winner')
      .eq('season_year', season)
      .eq('is_playoffs', false)
      .eq('is_bye', false),
  ])
  if (teamsResult.error) throw teamsResult.error
  if (stateResult.error) throw stateResult.error
  // Odds are an extra: if this read fails the standings still render without them.
  if (scheduleResult.error)
    console.error('Failed to load the season schedule:', scheduleResult.error)

  const teams = teamsResult.data ?? []
  const logoById = new Map(
    teams.map((t) => [t.id, teamLogoOrAvatar(t.espn_logo_url, t.owner_name)])
  )
  const nameById = new Map(teams.map((t) => [t.id, t.name]))

  const winPct = (t: { wins: number; losses: number; ties: number }) => {
    const games = t.wins + t.losses + t.ties
    return games === 0 ? 0 : (t.wins + t.ties / 2) / games
  }
  // A 0-0 row is a game that was never scored/synced, so it stays unplayed.
  const games: OddsGame[] = (scheduleResult.data ?? []).flatMap((m) =>
    m.away_team_id === null || m.away_score === null
      ? []
      : [
          {
            homeTeamId: m.home_team_id,
            awayTeamId: m.away_team_id,
            isFinal: m.winner !== 'UNDECIDED' && !(m.home_score === 0 && m.away_score === 0),
            homeScore: Number(m.home_score),
            awayScore: Number(m.away_score),
          },
        ]
  )
  const pointsFor = new Map<string, number>()
  for (const g of games) {
    if (!g.isFinal) continue
    pointsFor.set(g.homeTeamId, (pointsFor.get(g.homeTeamId) ?? 0) + g.homeScore)
    pointsFor.set(g.awayTeamId, (pointsFor.get(g.awayTeamId) ?? 0) + g.awayScore)
  }
  const oddsById = new Map(
    games.length
      ? computePlayoffOdds(
          teams.map((t) => t.id),
          games
        ).map(({ teamId, ...odds }) => [teamId, odds])
      : []
  )
  // Win % then points for, the same order as the League History standings.
  const standings: StandingsRow[] = teams
    .map((t) => ({
      id: t.id,
      name: t.name,
      logo: logoById.get(t.id) ?? null,
      wins: t.wins,
      losses: t.losses,
      ties: t.ties,
      odds: oddsById.get(t.id),
    }))
    .sort(
      (a, b) =>
        winPct(b) - winPct(a) ||
        (pointsFor.get(b.id) ?? 0) - (pointsFor.get(a.id) ?? 0) ||
        a.name.localeCompare(b.name)
    )

  const week = stateResult.data?.current_week ?? null
  if (week === null) {
    const empty = { matchups: [], awards: null, roundLabel: null, champion: null, loser: null }
    return { standings, week, ...empty }
  }

  const [matchupResult, pastResult] = await Promise.all([
    supabase
      .from('matchups')
      .select(
        'id, home_team_id, away_team_id, home_score, away_score, home_projected_score, away_projected_score, is_bye'
      )
      .eq('season_year', season)
      .eq('week_number', week)
      .order('espn_matchup_id'),
    // Every completed week (all final) feeds the week's high/low score and the win/loss streaks.
    // ~6 rows per week, far under the API row cap.
    week > 1
      ? supabase
          .from('matchups')
          .select('week_number, home_team_id, away_team_id, home_score, away_score')
          .eq('season_year', season)
          .lt('week_number', week)
          .eq('is_bye', false)
          .order('week_number')
      : Promise.resolve({ data: [], error: null }),
  ])
  if (matchupResult.error) throw matchupResult.error
  const matchupRows = matchupResult.data
  // A failure here shouldn't take the matchups down with it; just skip the cards that need it.
  if (pastResult.error) console.error('Failed to load completed matchups:', pastResult.error)

  // A 0-0 row is a game that was never scored/synced, not a real tie, so it must neither end a
  // streak nor show up as a "0 low score".
  const past = (pastResult.data ?? []).filter(
    (m): m is typeof m & { away_team_id: string; away_score: number } =>
      m.away_team_id !== null &&
      m.away_score !== null &&
      !(m.home_score === 0 && m.away_score === 0)
  )

  const awards = await loadLastWeekAwards(supabase, season, week - 1, nameById, logoById).catch(
    (error) => {
      console.error('Failed to load weekly awards for the home page:', error)
      return null
    }
  )

  // Current streak per team: walk its games newest-first until the result changes. A tie ends
  // the streak (and isn't one itself).
  const resultsByTeam = new Map<string, ('W' | 'L' | 'T')[]>()
  for (const m of past) {
    const home = m.home_score > m.away_score ? 'W' : m.home_score < m.away_score ? 'L' : 'T'
    const away = home === 'W' ? 'L' : home === 'L' ? 'W' : 'T'
    resultsByTeam.set(m.home_team_id, [...(resultsByTeam.get(m.home_team_id) ?? []), home])
    resultsByTeam.set(m.away_team_id, [...(resultsByTeam.get(m.away_team_id) ?? []), away])
  }
  const standingsWithStreaks = standings.map((team) => {
    const results = resultsByTeam.get(team.id) ?? []
    const last = results[results.length - 1]
    if (!last || last === 'T') return team
    let length = 0
    for (let i = results.length - 1; i >= 0 && results[i] === last; i--) length++
    // Shorter runs are noise on a snapshot, so they're not surfaced at all.
    return length >= MIN_STREAK ? { ...team, streak: { kind: last, length } } : team
  })

  // Playoffs: the first playoff week is the one after the last regular-season week. Seeds come
  // from regular-season games only, so playoff results can't reshuffle them.
  const firstPlayoffWeek = Math.max(0, ...(scheduleResult.data ?? []).map((m) => m.week_number)) + 1
  const seeds = seedOrder(
    teams.map((t) => t.id),
    games.filter((g) => g.isFinal)
  )
  const picture =
    scheduleResult.error || week < firstPlayoffWeek
      ? null
      : buildPlayoffPicture(
          seeds,
          [
            // Earlier playoff weeks (byes are already excluded from this query).
            ...(pastResult.data ?? [])
              .filter((m) => m.week_number >= firstPlayoffWeek)
              .map((m) => ({ ...m, week: m.week_number, isBye: false })),
            ...(matchupRows ?? []).map((m) => ({ ...m, week, isBye: m.is_bye })),
          ].map((m) => ({
            week: m.week,
            isBye: m.isBye,
            homeTeamId: m.home_team_id,
            awayTeamId: m.away_team_id,
            homeScore: Number(m.home_score),
            awayScore: m.away_score === null ? null : Number(m.away_score),
          })),
          firstPlayoffWeek,
          week
        )

  const matchups = (matchupRows ?? []).map((m) => ({
    id: m.id,
    homeName: nameById.get(m.home_team_id) ?? 'Unknown Team',
    awayName: m.away_team_id ? (nameById.get(m.away_team_id) ?? 'Unknown Team') : null,
    homeLogo: logoById.get(m.home_team_id) ?? null,
    awayLogo: m.away_team_id ? (logoById.get(m.away_team_id) ?? null) : null,
    homeScore: m.home_score,
    awayScore: m.away_score,
    homeProjected: m.home_projected_score,
    awayProjected: m.away_projected_score,
    isBye: m.is_bye,
    isPlayoffGame:
      !!picture &&
      !!m.away_team_id &&
      picture.playoffPairs.has(pairKey(m.home_team_id, m.away_team_id)),
    isThirdPlaceGame:
      !!m.away_team_id && picture?.thirdPlacePair === pairKey(m.home_team_id, m.away_team_id),
    // ESPN's week-one game between seeds 7 and 8, who are on a bye in the consolation bracket.
    isConsolationBye:
      !!picture &&
      week === firstPlayoffWeek &&
      !!m.away_team_id &&
      seeds.length >= 8 &&
      pairKey(m.home_team_id, m.away_team_id) === pairKey(seeds[6], seeds[7]),
  }))
  // Gated on the playoff weeks, not on `picture`, so the banner doesn't hinge on the current
  // week's bracket shape staying intact all offseason.
  const { champion, loser } =
    week >= firstPlayoffWeek
      ? await loadSeasonResults(supabase, season, nameById, logoById)
      : { champion: null, loser: null }
  return {
    standings: standingsWithStreaks.map((t) => ({
      ...t,
      playoff: picture?.statusByTeam.get(t.id),
    })),
    week,
    matchups,
    awards,
    roundLabel: picture?.roundLabel ?? null,
    champion,
    loser,
  }
}

// The champion once the final is decided and the Loser once that can't change; each is null before
// then (and if the bracket can't be worked out). The banners built from these live until the season
// rollover bumps `currentSeason`, which makes this function look at a new season.
async function loadSeasonResults(
  supabase: ReturnType<typeof createPublicClient>,
  season: number,
  nameById: Map<string, string>,
  logoById: Map<string, string | null>
): Promise<{ champion: SnapshotChampion | null; loser: SnapshotLoser | null }> {
  // The whole season (~110 rows): seeds need the regular season, the final needs the playoffs.
  const { data, error } = await supabase
    .from('matchups')
    .select(
      'id, week_number, is_playoffs, is_bye, home_team_id, away_team_id, home_score, away_score, winner'
    )
    .eq('season_year', season)
  if (error || !data) {
    if (error) console.error('Failed to load matchups for the season banners:', error)
    return { champion: null, loser: null }
  }
  // `null` for the current week: only decided games count, whatever week ESPN reports now.
  const view = buildBracketView(data, null)
  if (!view) return { champion: null, loser: null }

  const loserView = buildLoserView(view)
  const loser = loserView.isFinal
    ? {
        season,
        name: nameById.get(loserView.loserId) ?? 'Unknown Team',
        logo: logoById.get(loserView.loserId) ?? null,
      }
    : null

  const finalRound = view.rounds[2]
  const final = finalRound.matches[0]
  const winner = [final.top, final.bottom].find((slot) => slot.won)
  const runnerUp = [final.top, final.bottom].find((slot) => !slot.won)
  if (!winner?.teamId || !runnerUp?.teamId) return { champion: null, loser }
  return {
    loser,
    champion: {
      season,
      finalWeek: finalRound.week,
      name: nameById.get(winner.teamId) ?? 'Unknown Team',
      logo: logoById.get(winner.teamId) ?? null,
      score: winner.score,
      runnerUpName: nameById.get(runnerUp.teamId) ?? 'Unknown Team',
      runnerUpScore: runnerUp.score,
    },
  }
}

const TRANSACTION_LIMIT = 5

// Newest executed moves only -- failed claims are noise on a snapshot. /transactions has the full
// wire including failures.
async function loadLatestTransactions(season: number): Promise<SnapshotTransaction[]> {
  if (!hasSupabase()) return []
  const supabase = createPublicClient()
  const columns =
    'id, kind, espn_team_id, bid_amount, week_number, processed_at, proposed_at, items'
  // Free-agent pickups have no processed_at (only waivers and trades do), so neither column
  // orders every kind on its own. /transactions sorts by `processed_at ?? proposed_at`; to match
  // that, take the newest few of each group and merge. A sort on one column would hide the newest
  // free-agent moves behind older waivers.
  const [teamsResult, processedResult, unprocessedResult] = await Promise.all([
    supabase
      .from('teams')
      .select('espn_team_id, name, owner_name, espn_logo_url')
      .eq('season_year', season)
      .not('espn_team_id', 'is', null),
    supabase
      .from('transactions')
      .select(columns)
      .eq('season_year', season)
      .eq('status', 'EXECUTED')
      .not('processed_at', 'is', null)
      .order('processed_at', { ascending: false })
      .limit(TRANSACTION_LIMIT),
    supabase
      .from('transactions')
      .select(columns)
      .eq('season_year', season)
      .eq('status', 'EXECUTED')
      .is('processed_at', null)
      .order('proposed_at', { ascending: false })
      .limit(TRANSACTION_LIMIT),
  ])
  if (teamsResult.error) throw teamsResult.error
  if (processedResult.error) throw processedResult.error
  if (unprocessedResult.error) throw unprocessedResult.error

  const happenedAt = (txn: { processed_at: string | null; proposed_at: string }) =>
    Date.parse(txn.processed_at ?? txn.proposed_at)
  const txnResult = {
    data: [...(processedResult.data ?? []), ...(unprocessedResult.data ?? [])]
      .sort((a, b) => happenedAt(b) - happenedAt(a))
      .slice(0, TRANSACTION_LIMIT),
  }

  const teamById = new Map(
    (teamsResult.data ?? []).map((t) => [
      t.espn_team_id as number,
      { name: t.name, logo: teamLogoOrAvatar(t.espn_logo_url, t.owner_name) },
    ])
  )
  const nameOf = (id: number) => teamById.get(id)?.name ?? `Team ${id}`

  return (txnResult.data ?? []).map((txn) => {
    const items = (txn.items ?? []) as TransactionItem[]
    let summary: string
    if (txn.kind === 'TRADE') {
      const partners = [
        ...new Set(
          items
            .flatMap((i) => [i.from_espn_team_id, i.to_espn_team_id])
            .filter((id) => id !== 0 && id !== txn.espn_team_id)
        ),
      ].map(nameOf)
      const players = items.filter((i) => i.action === 'TRADE').map((i) => i.player_name)
      summary = `Traded with ${partners.join(' & ') || 'another team'}${
        players.length ? `: ${players.join(', ')}` : ''
      }`
    } else {
      const added = items.filter((i) => i.action === 'ADD').map((i) => i.player_name)
      const dropped = items.filter((i) => i.action === 'DROP').map((i) => i.player_name)
      const bid =
        txn.kind === 'WAIVER' && Number(txn.bid_amount) > 0 ? ` ($${Number(txn.bid_amount)})` : ''
      summary =
        [
          added.length ? `Added ${added.join(', ')}${bid}` : '',
          dropped.length ? `dropped ${dropped.join(', ')}` : '',
        ]
          .filter(Boolean)
          .join(', ') || 'Roster move'
    }
    return {
      id: txn.id,
      teamName: nameOf(txn.espn_team_id),
      teamLogo: teamById.get(txn.espn_team_id)?.logo ?? null,
      weekNumber: txn.week_number,
      summary,
    }
  })
}

// A highlight from the same league week in past seasons (matched on week number, not calendar date).
async function loadHistoryMoment(week: number | null): Promise<HistoryMoment | null> {
  if (!hasSupabase() || week === null) return null
  const season = siteMetadata.currentSeason
  const { data, error } = await createPublicClient()
    .from('league_games')
    .select(
      'matchup_id, season_year, week_number, is_playoffs, team_name, opp_team_name, pf, pa, margin, result'
    )
    .eq('week_number', week)
    .lt('season_year', season)
    // 2019-2020 playoff rounds were two-week matchups, so their scores aren't single-week scores.
    .or(`is_playoffs.eq.false,season_year.gte.${SINGLE_WEEK_PLAYOFFS_FROM}`)
  if (error) throw error
  const rows = (data ?? []).map((r) => ({
    ...r,
    pf: Number(r.pf),
    pa: Number(r.pa),
    margin: Number(r.margin),
  })) as HistoryGameRow[]
  return pickHistoryMoment(buildHistoryMoments(rows, season), new Date())
}

export async function loadHomeSnapshot(): Promise<HomeSnapshot> {
  const [articles, conferences, latestPoll, league, latestTransactions] = await Promise.all([
    settle('articles', getPublishedArticles(), [] as PublishedArticleSummary[]),
    settle(
      'press conferences',
      hasSupabase() ? getPressConferences() : Promise.resolve([] as PressConference[]),
      [] as PressConference[]
    ),
    settle('poll', loadLatestPoll(), null),
    settle('standings and matchups', loadStandingsAndMatchups(siteMetadata.currentSeason), {
      standings: [] as StandingsRow[],
      week: null,
      matchups: [] as SnapshotMatchup[],
      awards: null as WeekAwards | null,
      roundLabel: null as string | null,
      champion: null as SnapshotChampion | null,
      loser: null as SnapshotLoser | null,
    }),
    settle(
      'transactions',
      loadLatestTransactions(siteMetadata.currentSeason),
      [] as SnapshotTransaction[]
    ),
  ])

  // Needs the current week, so it runs after the snapshot's own week lookup.
  const historyMoment = await settle('league history', loadHistoryMoment(league.week), null)

  return {
    latestTransactions,
    historyMoment,
    latestArticle: articles[0] ?? null,
    recentArticles: articles.slice(1, 4),
    latestConference: conferences[0] ?? null,
    latestPoll,
    ...league,
  }
}
