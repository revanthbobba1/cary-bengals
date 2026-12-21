import { genPageMetadata } from 'app/seo'
import HistoryTabs, { HISTORY_TABS, type HistoryTab } from '@/components/history/HistoryTabs'
import SeasonSelect from '@/components/history/SeasonSelect'
import SeasonView from '@/components/history/SeasonView'
import OwnersTable from '@/components/history/OwnersTable'
import HeadToHeadTable from '@/components/history/HeadToHeadTable'
import RecordsView from '@/components/history/RecordsView'
import PageHeader from '@/components/PageHeader'
import ReportCard from '@/components/history/ReportCard'
import { rivalSlugs } from '@/lib/history/rivalry'
import TransactionStatsView from '@/components/history/TransactionStatsView'
import { loadHistoryBase, summarizeOwners } from '@/lib/history/historyData'
import { loadHeadToHead, loadRecords, loadTransactionStats } from '@/lib/history/recordsData'
import HallOfShame from '@/components/history/HallOfShame'
import { loadShameData } from '@/lib/supabase/shame'
import { loadDecidedLoserId } from '@/lib/playoffs/currentLoser'
import siteMetadata from '@/data/siteMetadata'
import { loadWrapped } from '@/lib/season/wrappedData'

export const metadata = genPageMetadata({ title: 'League History' })

// Same force-dynamic reasoning as /schedule -- see docs/NETLIFY_DEPLOYMENT.md, "Page Caching and
// Freshness". The Supabase reads are the reason this page must never be cached.
export const dynamic = 'force-dynamic'

function first(value: string | string[] | undefined): string {
  return typeof value === 'string' ? value : ''
}

export default async function Page({
  searchParams,
}: {
  searchParams: { tab?: string | string[]; season?: string | string[] }
}) {
  const requestedTab = first(searchParams.tab)
  const tab: HistoryTab = HISTORY_TABS.find((t) => t.key === requestedTab)?.key ?? 'seasons'

  const base = await loadHistoryBase()

  return (
    <div className="container pb-12">
      <PageHeader
        title="League History"
        subtitle="Past champions, standings and records for the league. Titles are added once a season finishes."
      />
      <HistoryTabs active={tab} />
      {!base || base.seasons.length === 0 ? (
        <p className="text-gray-600 dark:text-gray-400">No completed seasons to display.</p>
      ) : (
        await renderTab(tab, base, Number(first(searchParams.season)))
      )}
    </div>
  )
}

async function renderTab(
  tab: HistoryTab,
  base: NonNullable<Awaited<ReturnType<typeof loadHistoryBase>>>,
  requestedSeason: number
) {
  if (tab === 'owners') {
    // Titles and playoff appearances need an inferred bracket; say so if a season has none.
    const headToHead = await loadHeadToHead()
    const missing = base.seasons.filter((year) => !base.results[year]?.bracket)
    return (
      <div className="space-y-4">
        {missing.length > 0 && (
          <p className="rounded border border-yellow-500/40 bg-yellow-500/10 p-3 text-sm text-gray-700 dark:text-gray-300">
            The playoff bracket could not be determined for {missing.join(', ')}, so{' '}
            {missing.length > 1 ? 'those seasons are' : 'that season is'} not included in titles or
            playoff appearances.
          </p>
        )}
        <OwnersTable
          owners={summarizeOwners(base).filter((o) => !base.formerOwnerIds.includes(o.ownerId))}
        />
        {headToHead ? (
          <HeadToHeadTable
            slugByOwnerId={rivalSlugs(base)}
            headToHead={headToHead.filter(
              (row) =>
                !base.formerOwnerIds.includes(row.owner_id) &&
                !base.formerOwnerIds.includes(row.opp_owner_id)
            )}
          />
        ) : (
          <p>Head-to-head records could not be loaded.</p>
        )}
      </div>
    )
  }

  if (tab === 'shame') {
    // Unfinished seasons: the current one, plus any earlier one never marked complete.
    const unfinished = [
      ...new Set([
        siteMetadata.currentSeason,
        ...base.inProgressTeamSeasons.map((row) => row.season_year),
      ]),
    ].filter((season) => !base.seasons.includes(season))
    const [shame, ...loserIds] = await Promise.all([
      loadShameData(),
      ...unfinished.map(loadDecidedLoserId),
    ])
    const decided = unfinished.flatMap((season, i) => {
      const loserId = loserIds[i]
      return loserId ? [{ season, loserId }] : []
    })
    return <HallOfShame base={base} shame={shame} unfinished={decided} />
  }

  if (tab === 'report') {
    return <ReportCard base={base} requested={requestedSeason} />
  }

  if (tab === 'records') {
    const data = await loadRecords(base.formerOwnerIds)
    return data ? <RecordsView data={data} /> : <p>Records could not be loaded.</p>
  }

  if (tab === 'transactions') {
    const stats = await loadTransactionStats(
      [...new Set([siteMetadata.currentSeason, ...base.seasons])],
      base.formerOwnerIds
    )
    return stats ? (
      <TransactionStatsView stats={stats} />
    ) : (
      <p>Transaction stats could not be loaded.</p>
    )
  }

  // The season in progress is offered too; the latest champion stays the default.
  // The newest one, if an earlier season was also never completed.
  const current = base.inProgressTeamSeasons.length
    ? Math.max(...base.inProgressTeamSeasons.map((row) => row.season_year))
    : undefined
  const options = current ? [current, ...base.seasons] : base.seasons
  const season = options.includes(requestedSeason) ? requestedSeason : base.seasons[0]
  const inProgress = season === current
  // Null until the final is decided, so the season in progress only gets it after the title game.
  const wrapped = await loadWrapped(base, season)
  return (
    <div className="space-y-6">
      {options.length > 1 && <SeasonSelect seasons={options} season={season} />}
      <SeasonView
        base={inProgress ? { ...base, teamSeasons: base.inProgressTeamSeasons } : base}
        season={season}
        inProgress={inProgress}
        wrapped={wrapped}
      />
    </div>
  )
}
