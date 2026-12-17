'use client'

import { useEffect, useRef, type CSSProperties } from 'react'
import TeamLogo from '@/components/TeamLogo'
import { focusRingClasses } from '@/lib/focusRing'
import type { BracketMatch, BracketSlot, BracketRound } from '@/lib/playoffs/bracketView'

interface Props {
  rounds: BracketRound[]
  // Drawn under the final; the consolation bracket doesn't pass one.
  thirdPlace?: BracketMatch
  teamNameById: Record<string, string>
  teamLogoById: Record<string, string | null>
  // The round for the week being viewed gets an accent so the bracket and the list agree.
  highlightWeek: number | null
  onSelectMatch: (matchupId: string, week: number) => void
}

type Names = Pick<Props, 'teamNameById' | 'teamLogoById'>

function Slot({ slot, teamNameById, teamLogoById }: { slot: BracketSlot } & Names) {
  const name = slot.teamId ? (teamNameById[slot.teamId] ?? 'Unknown team') : slot.label
  return (
    // Spans, not divs: a slot sits inside a button once its game can be opened.
    <span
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
    </span>
  )
}

const cardClasses =
  'divide-y divide-gray-200 self-center rounded-card border border-gray-200 bg-white shadow-card dark:divide-gray-800 dark:border-gray-800 dark:bg-gray-900 dark:shadow-card-dark'

function Game({
  match,
  week,
  style,
  onSelectMatch,
  ...names
}: {
  match: BracketMatch
  week: number
  style?: CSSProperties
  onSelectMatch: Props['onSelectMatch']
} & Names) {
  const slots = (
    <>
      <Slot slot={match.top} {...names} />
      <Slot slot={match.bottom} {...names} />
    </>
  )
  const { matchupId } = match
  if (matchupId === null) {
    return (
      <div className={cardClasses} style={style}>
        {slots}
      </div>
    )
  }
  return (
    <button
      type="button"
      title="See this matchup"
      onClick={() => onSelectMatch(matchupId, week)}
      className={`${cardClasses} flex w-full flex-col text-left transition-colors hover:border-primary-500 dark:hover:border-primary-500 ${focusRingClasses}`}
      style={style}
    >
      {slots}
    </button>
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
  thirdPlace,
  teamNameById,
  teamLogoById,
  highlightWeek,
  onSelectMatch,
}: Props) {
  const names = { teamNameById, teamLogoById }
  const [quarters, semis, final] = rounds
  const cell = (column: number, row: number, span = 1): CSSProperties => ({
    gridColumn: column,
    gridRow: `${row} / span ${span}`,
  })
  const game = (match: BracketMatch, round: BracketRound, style?: CSSProperties) => (
    <Game match={match} week={round.week} style={style} onSelectMatch={onSelectMatch} {...names} />
  )

  // On a narrow screen only one round fits, so start on the one being viewed. Not re-run by the
  // live poll, which would yank the bracket back while someone is scrolling it.
  const scrollerRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const scroller = scrollerRef.current
    const heading = scroller?.querySelector<HTMLElement>(`[data-week="${highlightWeek}"]`)
    if (scroller && heading) scroller.scrollLeft = heading.offsetLeft
  }, [highlightWeek])

  return (
    <>
      {/* Outside the scroller, so it wraps on a phone instead of running off the side. */}
      <p className="mb-3 text-xs text-gray-500 dark:text-gray-400">
        Reseeded after the quarterfinals: the top seed plays the lowest seed left.
      </p>
      <div ref={scrollerRef} className="relative overflow-x-auto pb-2">
        <div className="grid min-w-[44rem] grid-cols-3 gap-x-6 gap-y-3">
          {rounds.map((round, i) => (
            <h4
              key={round.week}
              data-week={round.week}
              style={cell(i + 1, 1)}
              className={`text-xs font-semibold uppercase tracking-wide ${
                round.week === highlightWeek
                  ? 'text-primary-500'
                  : 'text-gray-500 dark:text-gray-400'
              }`}
            >
              {round.name} · Week {round.week}
            </h4>
          ))}
          <Bye slot={quarters.byeSlots[0]} style={cell(1, 2)} {...names} />
          {game(quarters.matches[0], quarters, cell(1, 3))}
          {game(quarters.matches[1], quarters, cell(1, 4))}
          <Bye slot={quarters.byeSlots[1]} style={cell(1, 5)} {...names} />
          {game(semis.matches[0], semis, cell(2, 2, 2))}
          {game(semis.matches[1], semis, cell(2, 4, 2))}
          {game(final.matches[0], final, cell(3, 2, 4))}
          {thirdPlace && (
            <div style={cell(3, 6)}>
              <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">
                Third-place game
              </p>
              {game(thirdPlace, final)}
            </div>
          )}
        </div>
      </div>
    </>
  )
}
