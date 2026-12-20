import { genPageMetadata } from 'app/seo'
import siteMetadata from '@/data/siteMetadata'
import { loadScheduleData, loadScheduleSeasons } from '@/lib/espn/scheduleData'
import ScheduleWeekBrowser from '@/components/ScheduleWeekBrowser'
import PageHeader from '@/components/PageHeader'
import { loadHistoryBase, ownerSlug } from '@/lib/history/historyData'
import { rivalryHref } from '@/lib/history/rivalry'

export const metadata = genPageMetadata({ title: 'Schedule' })

// Same force-dynamic reasoning as /league-members -- see docs/NETLIFY_DEPLOYMENT.md, "Page
// Caching and Freshness". Reading `searchParams` below would opt this route into dynamic
// rendering on its own anyway (same as /articles), but this is kept explicit since the Supabase
// reads are the actual reason this page must never be cached.
export const dynamic = 'force-dynamic'

export default async function Page({
  searchParams,
}: {
  // A repeated param (`?week=3&week=5`) arrives as an array, so the type can't be just `string`.
  // Similar in shape to /articles' `season` param, but the two pages' default-resolution logic
  // isn't identical -- /articles always falls back to the newest season present; /schedule
  // prefers the current week specifically, only falling further back if that week turns out to
  // have no synced matchups (see ScheduleWeekBrowser's own comment).
  searchParams: { week?: string | string[]; season?: string | string[] }
}) {
  const currentSeason = siteMetadata.currentSeason
  // The current season is always an option, even before its first matchup sync (a rollover), so
  // the dropdown matches the season the page falls back to.
  const syncedSeasons = await loadScheduleSeasons(currentSeason)
  const seasons = syncedSeasons.includes(currentSeason)
    ? syncedSeasons
    : [currentSeason, ...syncedSeasons]
  const rawSeason =
    typeof searchParams.season === 'string' ? Number(searchParams.season) : Number.NaN
  const season = seasons.includes(rawSeason) ? rawSeason : currentSeason

  // An explicit empty value (`?week=`) must not silently become week 0 -- `Number('')` is `0`,
  // not `NaN`, so it would otherwise pass straight through as if week 0 had been requested.
  const rawWeek = typeof searchParams.week === 'string' ? searchParams.week : ''
  const parsedWeek = rawWeek !== '' ? Number(rawWeek) : Number.NaN
  const initialWeek = Number.isFinite(parsedWeek) ? parsedWeek : null

  // Box-score rows are loaded for the viewed week only; picking another week re-runs this.
  const { currentWeek, teamNameById, teamLogoById, matchups } = await loadScheduleData(season, {
    playerScoresForWeek: initialWeek,
  })

  // Matchup id -> rivalry page, for games between two owners still in the league.
  const rivalryHrefById: Record<string, string> = {}
  const history = await loadHistoryBase()
  if (history) {
    const slugOf = (teamId: string | null) => {
      const team = teamId ? history.teamsById[teamId] : undefined
      return team && !history.formerOwnerIds.includes(team.owner_id)
        ? ownerSlug(team.owner_name)
        : null
    }
    for (const matchup of matchups) {
      const home = slugOf(matchup.home_team_id)
      const away = slugOf(matchup.away_team_id)
      if (home && away) rivalryHrefById[matchup.id] = rivalryHref(home, away)
    }
  }

  return (
    <div className="container pb-12">
      <PageHeader title="Schedule" subtitle="Weekly matchups and box scores" />
      <ScheduleWeekBrowser
        matchups={matchups}
        teamNameById={teamNameById}
        teamLogoById={teamLogoById}
        // A past season has no live week: no highlight, no polling, lands on its final week.
        currentWeek={season === currentSeason ? currentWeek : null}
        initialWeek={initialWeek}
        seasons={seasons}
        season={season}
        currentSeason={currentSeason}
        rivalryHrefById={rivalryHrefById}
      />
    </div>
  )
}
