import Link from 'next/link'
import { formatRecord } from '@/components/history/OwnersTable'
import { efficiency, luck, type ReportLine } from '@/lib/history/reportCard'

export const formatEfficiency = (actual: number, best: number) =>
  best > 0 ? `${(efficiency(actual, best) * 100).toFixed(1)}%` : '–'

export function Luck({ value }: { value: number }) {
  // Round first so a float remainder can't show as "-0.0"; `|| 0` also turns -0 into 0.
  const rounded = Math.round(value * 10) / 10 || 0
  const tone =
    rounded > 0
      ? 'text-green-600 dark:text-green-400'
      : rounded < 0
        ? 'text-red-600 dark:text-red-400'
        : ''
  return (
    <span className={tone}>
      {rounded > 0 ? '+' : ''}
      {rounded.toFixed(1)}
    </span>
  )
}

export interface ReportRow extends ReportLine {
  key: string
  label: string
  href: string
}

export default function ReportCardTable({ rows, heading }: { rows: ReportRow[]; heading: string }) {
  return (
    <div className="space-y-2">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] text-left text-sm">
          <thead className="text-xs uppercase text-gray-500">
            <tr>
              <th className="py-2 pr-2">{heading}</th>
              <th className="py-2 pr-2 text-right">Efficiency</th>
              <th className="py-2 pr-2 text-right">Left on bench / week</th>
              <th className="py-2 pr-2 text-right">Perfect weeks</th>
              <th className="py-2 pr-2 text-right">Record</th>
              <th className="py-2 pr-2 text-right">Expected wins</th>
              <th className="py-2 text-right">Luck</th>
            </tr>
          </thead>
          <tbody className="tabular-nums">
            {rows.map((row) => (
              <tr key={row.key} className="border-t border-gray-200 dark:border-gray-800">
                <td className="py-2 pr-2">
                  <Link href={row.href} className="hover:underline">
                    {row.label}
                  </Link>
                </td>
                <td className="py-2 pr-2 text-right font-semibold">
                  {formatEfficiency(row.actual, row.best)}
                </td>
                <td className="py-2 pr-2 text-right">
                  {row.lineupWeeks > 0
                    ? ((row.best - row.actual) / row.lineupWeeks).toFixed(1)
                    : '–'}
                </td>
                <td className="py-2 pr-2 text-right">{row.perfectWeeks}</td>
                <td className="py-2 pr-2 text-right">
                  {formatRecord(row.wins, row.losses, row.ties)}
                </td>
                <td className="py-2 pr-2 text-right">{row.expectedWins.toFixed(1)}</td>
                <td className="py-2 text-right">
                  <Luck value={luck(row)} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-sm text-gray-500">
        Includes this season&apos;s finished games. Efficiency is starters&apos; points as a share
        of the best lineup that could have been started. Expected wins is the record a team would
        have had playing everyone every week; luck is actual wins minus that. Records and luck are
        regular season only. The 2019 and 2020 playoff rounds have no box scores. Owners no longer
        in the league, or yet to finish a season, aren&apos;t shown.
      </p>
    </div>
  )
}
