import type { CSSProperties } from 'react'
import TeamLogo from '@/components/TeamLogo'
import type { BracketMatch, BracketSlot, BracketRound } from '@/lib/playoffs/bracketView'

interface Props {
  rounds: BracketRound[]
  teamNameById: Record<string, string>
  teamLogoById: Record<string, string | null>
  // The round for the week being viewed gets an accent so the bracket and the list agree.
  highlightWeek: number | null
}

type Names = Pick<Props, 'teamNameById' | 'teamLogoById'>

function Slot({ slot, teamNameById, teamLogoById }: { slot: BracketSlot } & Names) {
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
  'divide-y divide-gray-200 self-center rounded-card border border-gray-200 bg-white shadow-card dark:divide-gray-800 dark:border-gray-800 dark:bg-gray-900 dark:shadow-card-dark'

function Game({ match, style, ...names }: { match: BracketMatch; style: CSSProperties } & Names) {
  return (
    <div className={cardClasses} style={style}>
      <Slot slot={match.top} {...names} />
      <Slot slot={match.bottom} {...names} />
    </div>
  )
}

function Bye({ slot, style, ...names }: { slot: BracketSlot; style: CSSProperties } & Names) {
  return (
    <div className={cardClasses} style={style}>
      <Slot slot={slot} {...names} />
      <p className="px-3 py-1 text-xs text-gray-400 dark:text-gray-500">First-round bye</p>
    </div>
  )
}

// A standard six-team bracket on a 3-column, 4-row grid: the #1 seed's bye on top and the #2
// seed's on the bottom, the two quarterfinals between them, each semifinal centred beside the two
// cards that feed it, and the final centred on the whole thing. Scrolls sideways on a phone
// instead of squashing names. (Rows start at 2: row 1 holds the round headings.)
export default function PlayoffBracket({
  rounds,
  teamNameById,
  teamLogoById,
  highlightWeek,
}: Props) {
  const names = { teamNameById, teamLogoById }
  const [quarters, semis, final] = rounds
  const cell = (column: number, row: number, span = 1): CSSProperties => ({
    gridColumn: column,
    gridRow: `${row} / span ${span}`,
  })

  return (
    <div className="overflow-x-auto pb-2">
      <div className="grid min-w-[44rem] grid-cols-3 gap-x-6 gap-y-3">
        {rounds.map((round, i) => (
          <h3
            key={round.week}
            style={cell(i + 1, 1)}
            className={`text-xs font-semibold uppercase tracking-wide ${
              round.week === highlightWeek ? 'text-primary-500' : 'text-gray-500 dark:text-gray-400'
            }`}
          >
            {round.name} · Week {round.week}
          </h3>
        ))}
        <Bye slot={quarters.byeSlots[0]} style={cell(1, 2)} {...names} />
        <Game match={quarters.matches[0]} style={cell(1, 3)} {...names} />
        <Game match={quarters.matches[1]} style={cell(1, 4)} {...names} />
        <Bye slot={quarters.byeSlots[1]} style={cell(1, 5)} {...names} />
        <Game match={semis.matches[0]} style={cell(2, 2, 2)} {...names} />
        <Game match={semis.matches[1]} style={cell(2, 4, 2)} {...names} />
        <Game match={final.matches[0]} style={cell(3, 2, 4)} {...names} />
      </div>
    </div>
  )
}
