import Link from 'next/link'
import ReportCardTable from '@/components/history/ReportCardTable'
import SeasonSelect from '@/components/history/SeasonSelect'
import { members } from '@/data/members'
import type { HistoryBase } from '@/lib/history/historyData'
import { efficiency, loadTeamWeeks, summarizeReport } from '@/lib/history/reportCard'
import { rivalSlugs } from '@/lib/history/rivalry'

const WORST_WEEKS = 5

// The History "Report card" tab. `requested` is the ?season= value; anything else means all time.
export default async function ReportCard({
  base,
  requested,
}: {
  base: HistoryBase
  requested: number
}) {
  const all = await loadTeamWeeks(base.teamsById)
  if (!all) return <p>The report card could not be loaded.</p>

  // Same owners as the other lists: former owners and first-season owners have no page yet.
  const slugs = rivalSlugs(base)
  const listed = all.filter((week) => slugs[week.ownerId])
  const seasons = [...new Set(listed.map((week) => week.season))].sort((a, b) => b - a)
  const season = seasons.includes(requested) ? requested : null
  const weeks = season ? listed.filter((week) => week.season === season) : listed

  const nameOf = (ownerId: string) =>
    members.find((m) => m.slug === slugs[ownerId])?.name ?? slugs[ownerId]
  const rows = summarizeReport(weeks)
    .sort((a, b) => efficiency(b.actual, b.best) - efficiency(a.actual, a.best))
    .map((line) => ({
      ...line,
      key: line.ownerId,
      label: nameOf(line.ownerId),
      href: `/history/owner/${slugs[line.ownerId]}`,
    }))
  const worst = weeks
    .flatMap((week) =>
      week.actual !== null && week.best !== null
        ? [{ ...week, left: week.best - week.actual, actual: week.actual, best: week.best }]
        : []
    )
    .sort((a, b) => b.left - a.left)
    .slice(0, WORST_WEEKS)

  return (
    <div className="space-y-8">
      <SeasonSelect tab="report" allLabel="All time" seasons={seasons} season={season} />
      <ReportCardTable rows={rows} heading="Owner" />
      <section>
        <h2 className="pb-3 text-xl font-bold text-ink dark:text-gray-100">
          Most points left on the bench
        </h2>
        <ul className="space-y-1 text-sm">
          {worst.map((week) => (
            <li key={`${week.ownerId}-${week.season}-${week.week}`}>
              <span className="font-semibold tabular-nums">{week.left.toFixed(2)}</span> ·{' '}
              {nameOf(week.ownerId)},{' '}
              <Link
                href={`/schedule?season=${week.season}&week=${week.week}`}
                className="hover:underline"
              >
                {week.season} week {week.week}
              </Link>{' '}
              <span className="text-gray-500">
                (scored {week.actual.toFixed(2)} of {week.best.toFixed(2)})
              </span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}
