import TeamLogo from '@/components/TeamLogo'
import type { ConsolationView } from '@/lib/playoffs/consolation'

interface Props {
  view: ConsolationView
  teamNameById: Record<string, string>
  teamLogoById: Record<string, string | null>
}

// The six non-playoff teams' consolation record, plus the call-out for who is "the Loser".
export default function ConsolationStandings({ view, teamNameById, teamLogoById }: Props) {
  const name = (id: string) => teamNameById[id] ?? 'Unknown team'
  const lastSeed = view.rows.find((r) => r.teamId === view.lastPlaceId)?.seed ?? 12
  const loserSeed = view.rows.find((r) => r.teamId === view.loserId)?.seed ?? lastSeed

  return (
    <div className="space-y-3">
      <div className="rounded-card border border-red-300 bg-red-50 px-4 py-3 text-sm dark:border-red-900 dark:bg-red-950/30">
        <p className="text-xs font-semibold uppercase tracking-wide text-red-700 dark:text-red-400">
          {view.isFinal ? 'The Loser' : 'The Loser, if it ended now'}
        </p>
        <p className="flex items-center gap-1.5 text-base font-semibold text-ink dark:text-gray-100">
          <TeamLogo src={teamLogoById[view.loserId] ?? null} />
          {name(view.loserId)}
        </p>
        <p className="text-xs text-gray-600 dark:text-gray-400">
          {view.lastPlaceSpared
            ? `${name(view.lastPlaceId)} finished last in the regular season but ${
                view.isFinal ? 'won' : 'is leading'
              } the consolation bracket, so ${loserSeed}th place takes the loss.`
            : `Finished last in the regular season and ${
                view.isFinal ? "didn't win" : "isn't leading"
              } the consolation bracket.`}
        </p>
      </div>
      <div className="overflow-x-auto rounded-card border border-gray-200 bg-white shadow-card dark:border-gray-800 dark:bg-gray-900 dark:shadow-card-dark">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-gray-200 text-left text-xs uppercase tracking-wide text-gray-500 dark:border-gray-800 dark:text-gray-400">
              <th className="px-3 py-2 font-medium">Team</th>
              <th className="px-3 py-2 text-right font-medium">Seed</th>
              <th className="px-3 py-2 text-right font-medium">Record</th>
              <th className="px-3 py-2 text-right font-medium">PF</th>
            </tr>
          </thead>
          <tbody>
            {view.rows.map((row) => (
              <tr
                key={row.teamId}
                className="border-b border-gray-100 last:border-0 dark:border-gray-800"
              >
                <td className="px-3 py-2">
                  <span className="flex items-center gap-1.5 text-ink dark:text-gray-100">
                    <TeamLogo src={teamLogoById[row.teamId] ?? null} />
                    <span className="truncate">{name(row.teamId)}</span>
                    {row.teamId === view.leaderId && (
                      <span className="rounded-full bg-primary-500 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                        {view.isFinal ? 'Champion' : 'Leader'}
                      </span>
                    )}
                    {row.teamId === view.loserId && (
                      <span className="rounded-full bg-red-600 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                        Loser
                      </span>
                    )}
                  </span>
                </td>
                <td className="px-3 py-2 text-right tabular-nums text-gray-500 dark:text-gray-400">
                  {row.seed}
                </td>
                <td className="px-3 py-2 text-right font-mono tabular-nums text-ink dark:text-gray-100">
                  {row.wins}-{row.losses}
                  {row.ties > 0 ? `-${row.ties}` : ''}
                </td>
                <td className="px-3 py-2 text-right font-mono tabular-nums text-gray-500 dark:text-gray-400">
                  {row.pointsFor.toFixed(2)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
