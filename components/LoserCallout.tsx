import TeamLogo from '@/components/TeamLogo'
import type { LoserView } from '@/lib/playoffs/consolation'

interface Props {
  view: LoserView
  teamNameById: Record<string, string>
  teamLogoById: Record<string, string | null>
}

// Who "the Loser" is (or would be if the season ended now), and why.
export default function LoserCallout({ view, teamNameById, teamLogoById }: Props) {
  const name = (id: string) => teamNameById[id] ?? 'Unknown team'
  const lastPlace = name(view.lastPlaceId)

  const reason = view.lastPlaceSpared
    ? `${lastPlace} finished last in the regular season but won the consolation bracket, so second-to-last takes the loss.`
    : view.isFinal
      ? `${lastPlace} finished last in the regular season and is out of the consolation bracket.`
      : `${lastPlace} finished last in the regular season and takes the loss unless they win the consolation bracket.`

  return (
    <div className="mb-4 rounded-card border border-red-300 bg-red-50 px-4 py-3 text-sm dark:border-red-900 dark:bg-red-950/30">
      <p className="text-xs font-semibold uppercase tracking-wide text-red-700 dark:text-red-400">
        {view.isFinal ? 'The Loser' : 'The Loser, if it ended now'}
      </p>
      <p className="flex items-center gap-1.5 text-base font-semibold text-ink dark:text-gray-100">
        <TeamLogo src={teamLogoById[view.loserId] ?? null} />
        {name(view.loserId)}
      </p>
      <p className="text-xs text-gray-600 dark:text-gray-400">{reason}</p>
    </div>
  )
}
