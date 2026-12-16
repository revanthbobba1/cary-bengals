import TeamLogo from '@/components/TeamLogo'
import type { BracketSlot, BracketView } from '@/lib/playoffs/bracketView'

interface Props {
  view: BracketView
  teamNameById: Record<string, string>
  teamLogoById: Record<string, string | null>
  // The round for the week being viewed gets an accent so the bracket and the list agree.
  highlightWeek: number | null
}

function Slot({
  slot,
  teamNameById,
  teamLogoById,
}: {
  slot: BracketSlot
  teamNameById: Props['teamNameById']
  teamLogoById: Props['teamLogoById']
}) {
  const name = slot.teamId ? (teamNameById[slot.teamId] ?? 'Unknown team') : slot.label
  return (
    <div
      className={`flex items-center justify-between gap-2 px-3 py-1.5 text-sm ${
        slot.won ? 'font-semibold text-ink dark:text-gray-100' : 'text-gray-600 dark:text-gray-400'
      }`}
    >
      <span className="flex min-w-0 items-center gap-1.5">
        <span className="w-3 shrink-0 text-xs text-gray-400 dark:text-gray-500">{slot.seed}</span>
        {slot.teamId && <TeamLogo src={teamLogoById[slot.teamId] ?? null} />}
        <span
          className={`truncate ${slot.teamId ? '' : 'italic text-gray-400 dark:text-gray-500'}`}
        >
          {name}
        </span>
      </span>
      {slot.score !== null && (
        <span className="font-mono tabular-nums text-ink dark:text-gray-100">
          {slot.score.toFixed(2)}
        </span>
      )}
    </div>
  )
}

const cardClasses =
  'divide-y divide-gray-200 rounded-card border border-gray-200 bg-white shadow-card dark:divide-gray-800 dark:border-gray-800 dark:bg-gray-900 dark:shadow-card-dark'

// Three columns in a scrollable row (a phone scrolls sideways instead of squashing names).
export default function PlayoffBracket({ view, teamNameById, teamLogoById, highlightWeek }: Props) {
  return (
    <div className="overflow-x-auto pb-2">
      <div className="grid min-w-[44rem] grid-cols-3 gap-4">
        {view.rounds.map((round) => (
          <div key={round.week} className="flex flex-col gap-3">
            <h3
              className={`text-xs font-semibold uppercase tracking-wide ${
                round.week === highlightWeek
                  ? 'text-primary-500'
                  : 'text-gray-500 dark:text-gray-400'
              }`}
            >
              {round.name} · Week {round.week}
            </h3>
            {/* Games sit centered under a fixed header, so later rounds line up between the
                earlier games that feed them. */}
            <div className="flex flex-1 flex-col justify-around gap-3">
              {round.matches.map((match) => (
                <div key={match.key} className={cardClasses}>
                  <Slot slot={match.top} teamNameById={teamNameById} teamLogoById={teamLogoById} />
                  <Slot
                    slot={match.bottom}
                    teamNameById={teamNameById}
                    teamLogoById={teamLogoById}
                  />
                </div>
              ))}
              {round.byeSlots.map((slot) => (
                <div key={slot.teamId} className={cardClasses}>
                  <Slot slot={slot} teamNameById={teamNameById} teamLogoById={teamLogoById} />
                  <p className="px-3 py-1 text-xs text-gray-400 dark:text-gray-500">
                    First-round bye
                  </p>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
