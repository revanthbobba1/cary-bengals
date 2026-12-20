// All-time head-to-head between two owners (issue #232): completed seasons plus this season's
// finished games. The head-to-head table adds the same games, so the two agree.

import { createPublicClient } from '@/lib/supabase/public'
import { normalizeName } from '@/lib/memberAvatar'
import {
  loadHistoryBase,
  num,
  summarizeOwners,
  type HistoryBase,
  type TeamInfo,
} from '@/lib/history/historyData'
import { SINGLE_WEEK_PLAYOFFS_FROM, type HeadToHead } from '@/lib/history/recordsData'
import siteMetadata from '@/data/siteMetadata'

export interface Meeting {
  season_year: number
  week_number: number
  is_playoffs: boolean
  team_id: string
  opp_team_id: string
  team_name: string
  opp_team_name: string
  // From the first owner's point of view.
  pf: number
  pa: number
  result: 'W' | 'L' | 'T'
}

export interface Streak {
  result: 'W' | 'L'
  length: number
}

export interface RivalrySummary {
  wins: number
  losses: number
  ties: number
  // Points and margins cover single-week games only: the two-week playoff rounds of 2019-2020
  // have totals that aren't comparable.
  singleWeekGames: number
  pointsFor: number
  pointsAgainst: number
  // The run of identical results ending at the latest meeting; null when that was a tie.
  currentStreak: Streak | null
  longestWinStreak: number
  longestLossStreak: number
  // The latest meeting that had a winner.
  lastDecided: Meeting | null
  biggestWin: Meeting | null
  biggestLoss: Meeting | null
  closest: Meeting | null
}

export interface RivalryArticle {
  slug: string
  title: string
  season_year: number
  week_number: number
}

const PAGE_SIZE = 1000

const margin = (game: Meeting) => Math.abs(game.pf - game.pa)

// `meetings` must be in chronological order.
export function summarizeRivalry(meetings: Meeting[]): RivalrySummary {
  const summary: RivalrySummary = {
    wins: 0,
    losses: 0,
    ties: 0,
    singleWeekGames: 0,
    pointsFor: 0,
    pointsAgainst: 0,
    currentStreak: null,
    longestWinStreak: 0,
    longestLossStreak: 0,
    lastDecided: null,
    biggestWin: null,
    biggestLoss: null,
    closest: null,
  }
  for (const game of meetings) {
    if (game.result === 'T') {
      summary.ties += 1
      summary.currentStreak = null
    } else {
      if (game.result === 'W') summary.wins += 1
      else summary.losses += 1
      summary.lastDecided = game
      const running = summary.currentStreak
      const length = running?.result === game.result ? running.length + 1 : 1
      summary.currentStreak = { result: game.result, length }
      if (game.result === 'W') {
        summary.longestWinStreak = Math.max(summary.longestWinStreak, length)
      } else {
        summary.longestLossStreak = Math.max(summary.longestLossStreak, length)
      }
    }

    if (game.is_playoffs && game.season_year < SINGLE_WEEK_PLAYOFFS_FROM) continue
    summary.singleWeekGames += 1
    summary.pointsFor += game.pf
    summary.pointsAgainst += game.pa
    if (!summary.closest || margin(game) < margin(summary.closest)) summary.closest = game
    if (game.result === 'W') {
      if (!summary.biggestWin || margin(game) > margin(summary.biggestWin)) {
        summary.biggestWin = game
      }
    } else if (game.result === 'L') {
      if (!summary.biggestLoss || margin(game) > margin(summary.biggestLoss)) {
        summary.biggestLoss = game
      }
    }
  }
  return summary
}

type OwnerGame = Meeting & { owner_id: string; opp_owner_id: string }

// The `league_games` view only holds completed seasons, so this season's finished games are read
// from `matchups`, one entry per side. Empty once the view has the season.
export async function loadCurrentSeasonGames(base: HistoryBase): Promise<OwnerGame[] | null> {
  const season = siteMetadata.currentSeason
  if (base.seasons.includes(season)) return []
  const { data, error } = await createPublicClient()
    .from('matchups')
    .select('week_number, is_playoffs, home_team_id, away_team_id, home_score, away_score, winner')
    .eq('season_year', season)
    .eq('is_bye', false)
    .neq('winner', 'UNDECIDED')
    .order('week_number')
  if (error) {
    console.error('Failed to load this season’s games:', error)
    return null
  }
  return data.flatMap((row) =>
    (['HOME', 'AWAY'] as const).flatMap((side): OwnerGame[] => {
      const home = side === 'HOME'
      const team = base.teamsById[home ? row.home_team_id : row.away_team_id]
      const opp = base.teamsById[home ? row.away_team_id : row.home_team_id]
      if (!team || !opp) return []
      return [
        {
          season_year: season,
          week_number: row.week_number,
          is_playoffs: row.is_playoffs,
          owner_id: team.owner_id,
          opp_owner_id: opp.owner_id,
          team_id: team.id,
          opp_team_id: opp.id,
          team_name: team.name,
          opp_team_name: opp.name,
          pf: num(home ? row.home_score : row.away_score),
          pa: num(home ? row.away_score : row.home_score),
          result: row.winner === 'TIE' ? 'T' : row.winner === side ? 'W' : 'L',
        },
      ]
    })
  )
}

// The head-to-head view's records with this season's games added. Only owners who have a rivalry
// page are added, so every record in the grid can be opened.
export async function addCurrentSeason(
  base: HistoryBase,
  records: HeadToHead[]
): Promise<HeadToHead[] | null> {
  const games = await loadCurrentSeasonGames(base)
  if (!games) return null
  const slugs = rivalSlugs(base)
  const names = new Map(summarizeOwners(base).map((o) => [o.ownerId, o.name]))
  const byPair = new Map(records.map((row) => [`${row.owner_id}|${row.opp_owner_id}`, { ...row }]))
  for (const game of games) {
    if (!slugs[game.owner_id] || !slugs[game.opp_owner_id]) continue
    const key = `${game.owner_id}|${game.opp_owner_id}`
    const row = byPair.get(key) ?? {
      owner_id: game.owner_id,
      opp_owner_id: game.opp_owner_id,
      owner_name: names.get(game.owner_id) as string,
      opp_owner_name: names.get(game.opp_owner_id) as string,
      wins: 0,
      losses: 0,
      ties: 0,
    }
    if (game.result === 'W') row.wins += 1
    else if (game.result === 'L') row.losses += 1
    else row.ties += 1
    byPair.set(key, row)
  }
  return [...byPair.values()]
}

// Every finished meeting, oldest first.
export async function loadMeetings(
  base: HistoryBase,
  ownerId: string,
  oppOwnerId: string
): Promise<Meeting[] | null> {
  const current = await loadCurrentSeasonGames(base)
  if (!current) return null
  const { data, error } = await createPublicClient()
    .from('league_games')
    .select(
      'season_year, week_number, is_playoffs, team_id, opp_team_id, team_name, opp_team_name, pf, pa, result'
    )
    .eq('owner_id', ownerId)
    .eq('opp_owner_id', oppOwnerId)
    .order('season_year')
    .order('week_number')
  if (error) {
    console.error('Failed to load rivalry games:', error)
    return null
  }
  const past = (data as Record<string, unknown>[]).map((row) => ({
    ...(row as unknown as Meeting),
    pf: num(row.pf),
    pa: num(row.pa),
  }))
  return [
    ...past,
    ...current.filter((g) => g.owner_id === ownerId && g.opp_owner_id === oppOwnerId),
  ]
}

interface ArticleRow {
  away_team_id: string | null
  home_team_id: string | null
  away_team_name: string
  home_team_name: string
  articles: {
    slug: string
    title: string
    season_year: number
    week_number: number
    status: string
  } | null
}

// Published previews and recaps with a matchup between the two owners. Older articles may carry
// only team names, so a side matches on either the team id or that season's team name.
export async function loadRivalryArticles(
  teamsById: Record<string, TeamInfo>,
  ownerId: string,
  oppOwnerId: string
): Promise<RivalryArticle[]> {
  // Paged: the API silently stops at 1000 rows.
  const data: unknown[] = []
  const supabase = createPublicClient()
  for (let from = 0; ; from += PAGE_SIZE) {
    const page = await supabase
      .from('article_matchups')
      .select(
        'away_team_id, home_team_id, away_team_name, home_team_name, articles!inner(slug, title, season_year, week_number, status)'
      )
      .eq('articles.status', 'published')
      .order('id')
      .range(from, from + PAGE_SIZE - 1)
    if (page.error) {
      console.error('Failed to load rivalry articles:', page.error)
      return []
    }
    data.push(...page.data)
    if (page.data.length < PAGE_SIZE) break
  }

  const teams = Object.values(teamsById)
  const ownerOf = (teamId: string | null, name: string, season: number) =>
    (teamId ? teamsById[teamId]?.owner_id : undefined) ??
    teams.find((t) => t.season_year === season && normalizeName(t.name) === normalizeName(name))
      ?.owner_id

  const found = new Map<string, RivalryArticle>()
  for (const row of data as ArticleRow[]) {
    const article = row.articles
    if (!article) continue
    const away = ownerOf(row.away_team_id, row.away_team_name, article.season_year)
    const home = ownerOf(row.home_team_id, row.home_team_name, article.season_year)
    if ((away === ownerId && home === oppOwnerId) || (away === oppOwnerId && home === ownerId)) {
      found.set(article.slug, article)
    }
  }
  return [...found.values()].sort(
    (a, b) => b.season_year - a.season_year || b.week_number - a.week_number
  )
}

// The owners who have a rivalry page (still in the league, with a completed season), as owner id
// -> slug. Links must come from here: a team's own owner_name can differ between seasons.
export function rivalSlugs(base: HistoryBase): Record<string, string> {
  return Object.fromEntries(
    summarizeOwners(base)
      .filter((o) => !base.formerOwnerIds.includes(o.ownerId))
      .map((o) => [o.ownerId, o.slug])
  )
}

const TEAM_SLUG_CACHE_MS = 10 * 60 * 1000
let teamSlugCache: { at: number; slugs: Record<string, string> } | null = null

// Team id -> rivalry slug, for /schedule. That page refreshes every minute during games, and who
// owns which team doesn't change mid-game, so each server instance keeps the answer briefly
// instead of reloading the league history every time.
export async function loadRivalSlugsByTeamId(): Promise<Record<string, string>> {
  if (teamSlugCache && Date.now() - teamSlugCache.at < TEAM_SLUG_CACHE_MS) {
    return teamSlugCache.slugs
  }
  const base = await loadHistoryBase()
  // A failed load isn't kept, so the next request tries again.
  if (!base) return {}
  const byOwner = rivalSlugs(base)
  const slugs = Object.fromEntries(
    Object.values(base.teamsById)
      .filter((team) => byOwner[team.owner_id])
      .map((team) => [team.id, byOwner[team.owner_id]])
  )
  teamSlugCache = { at: Date.now(), slugs }
  return slugs
}

export function rivalryHref(slug: string, oppSlug: string): string {
  return `/history/rivalry/${slug}/${oppSlug}`
}
