import ReportCardTable, { formatEfficiency } from '@/components/history/ReportCardTable'
import { loadTeamWeeks, summarizeReport } from '@/lib/history/reportCard'
import type { TeamInfo } from '@/lib/history/historyData'

// One owner's report card by season, with each season's weeks underneath.
export default async function OwnerReportCard({
  ownerId,
  teamsById,
}: {
  ownerId: string
  teamsById: Record<string, TeamInfo>
}) {
  const all = await loadTeamWeeks(teamsById)
  const weeks = all?.filter((week) => week.ownerId === ownerId) ?? []
  if (weeks.length === 0) return null

  const seasons = [...new Set(weeks.map((week) => week.season))].sort((a, b) => b - a)
  const rows = seasons.map((season) => ({
    ...summarizeReport(weeks.filter((week) => week.season === season))[0],
    key: String(season),
    label: String(season),
    href: `/history?tab=report&season=${season}`,
  }))

  return (
    <section>
      <h2 className="pb-3 text-xl font-bold text-ink dark:text-gray-100">Report card</h2>
      <ReportCardTable rows={rows} heading="Season" />
      <div className="mt-4 space-y-2">
        {seasons.map((season) => (
          <details key={season} className="text-sm">
            <summary className="cursor-pointer text-primary-500">{season} week by week</summary>
            <ul className="mt-2 space-y-1 tabular-nums">
              {weeks
                .filter((week) => week.season === season && week.actual !== null)
                .sort((a, b) => a.week - b.week)
                .map((week) => (
                  <li key={week.week}>
                    Week {week.week}
                    {week.isPlayoffs ? ' (postseason)' : ''}:{' '}
                    <span className="font-semibold">
                      {formatEfficiency(week.actual as number, week.best as number)}
                    </span>{' '}
                    <span className="text-gray-500">
                      {(week.actual as number).toFixed(2)} of {(week.best as number).toFixed(2)}
                    </span>
                  </li>
                ))}
            </ul>
          </details>
        ))}
      </div>
    </section>
  )
}
