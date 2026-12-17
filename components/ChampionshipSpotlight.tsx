import TeamLogo from '@/components/TeamLogo'
import { focusRingClasses } from '@/lib/focusRing'
import type { BracketRound } from '@/lib/playoffs/bracketView'

interface Props {
  // Quarterfinals, semifinals, final.
  rounds: BracketRound[]
  teamNameById: Record<string, string>
  teamLogoById: Record<string, string | null>
  onSelectMatch: (matchupId: string, week: number) => void
}

// The final, once both teams are known, with how each one got there.
export default function ChampionshipSpotlight({
  rounds,
  teamNameById,
  teamLogoById,
  onSelectMatch,
}: Props) {
  const finalRound = rounds[rounds.length - 1]
  const final = finalRound.matches[0]
  const sides = [final.top, final.bottom]
  if (sides.some((side) => !side.teamId)) return null

  const name = (id: string) => teamNameById[id] ?? 'Unknown team'
  const champion = sides.find((side) => side.won)

  // One line per earlier round: who they beat and by what score, or their bye.
  const road = (teamId: string) =>
    rounds.slice(0, -1).map((round) => {
      const match = round.matches.find((m) => [m.top.teamId, m.bottom.teamId].includes(teamId))
      if (!match) return { round: round.name, text: 'First-round bye' }
      const [own, other] =
        match.top.teamId === teamId ? [match.top, match.bottom] : [match.bottom, match.top]
      return {
        round: round.name,
        text: `Beat ${name(other.teamId!)} ${own.score?.toFixed(2)}–${other.score?.toFixed(2)}`,
      }
    })

  const { matchupId } = final

  return (
    <div className="mb-8 rounded-card border border-primary-500/50 bg-white p-5 shadow-card dark:bg-gray-900 dark:shadow-card-dark">
      <p className="text-center text-xs font-semibold uppercase tracking-wide text-primary-500">
        🏆 {champion ? 'Championship result' : 'Championship game'} · Week {finalRound.week}
      </p>
      <div className="mt-4 grid grid-cols-1 gap-6 sm:grid-cols-2">
        {sides.map((side) => (
          <div key={side.teamId} className="min-w-0 text-center">
            <p className="flex items-center justify-center gap-2 text-xl font-bold text-ink dark:text-gray-100">
              <TeamLogo src={teamLogoById[side.teamId!] ?? null} />
              <span className="truncate">{name(side.teamId!)}</span>
            </p>
            <p className="text-xs text-gray-500 dark:text-gray-400">
              Seed {side.seed}
              {side.won && ' · Champion'}
            </p>
            {side.score !== null && (
              <p className="mt-1 font-mono text-3xl tabular-nums text-ink dark:text-gray-100">
                {side.score.toFixed(2)}
              </p>
            )}
            <ul className="mt-3 space-y-1 text-sm text-gray-600 dark:text-gray-400">
              {road(side.teamId!).map((step) => (
                <li key={step.round}>
                  <span className="font-medium">{step.round}:</span> {step.text}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      {matchupId && (
        <p className="mt-4 text-center">
          <button
            type="button"
            onClick={() => onSelectMatch(matchupId, finalRound.week)}
            className={`rounded text-sm font-medium text-primary-500 hover:text-primary-600 ${focusRingClasses}`}
          >
            See the matchup →
          </button>
        </p>
      )}
    </div>
  )
}
