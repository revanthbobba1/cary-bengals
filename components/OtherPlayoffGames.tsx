import { focusRingClasses } from '@/lib/focusRing'
import type { BracketSlot, OtherGame } from '@/lib/playoffs/bracketView'

interface Props {
  games: OtherGame[]
  teamNameById: Record<string, string>
  onSelectMatch: (matchupId: string, week: number) => void
}

// A plain list under a bracket: these games don't decide anything, so they get no bracket of
// their own.
export default function OtherPlayoffGames({ games, teamNameById, onSelectMatch }: Props) {
  if (games.length === 0) return null

  const name = (slot: BracketSlot) => (slot.teamId && teamNameById[slot.teamId]) || 'Unknown team'
  const nameClasses = (slot: BracketSlot) =>
    `min-w-0 flex-1 truncate ${slot.won ? 'font-semibold text-ink dark:text-gray-100' : ''}`

  return (
    <div className="mt-4">
      <h4 className="mb-1 text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">
        Other games
      </h4>
      <ul className="text-sm text-gray-600 dark:text-gray-400">
        {games.map((game) => (
          <li key={game.key}>
            <button
              type="button"
              title="See this matchup"
              onClick={() => onSelectMatch(game.key, game.week)}
              className={`flex w-full items-center gap-2 rounded py-1 text-left hover:text-primary-500 ${focusRingClasses}`}
            >
              <span className="w-10 shrink-0 text-xs text-gray-400 dark:text-gray-500">
                Wk {game.week}
              </span>
              <span className={`${nameClasses(game.top)} text-right`}>{name(game.top)}</span>
              <span className="shrink-0 font-mono text-xs tabular-nums">
                {game.top.score?.toFixed(2)} – {game.bottom.score?.toFixed(2)}
              </span>
              <span className={nameClasses(game.bottom)}>{name(game.bottom)}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}
