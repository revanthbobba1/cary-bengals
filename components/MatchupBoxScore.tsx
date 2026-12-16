'use client'

import { useMemo } from 'react'
import { compareBench, compareStarters, isOnIR } from '@/lib/espn/lineupSort'
import IRBadge from '@/components/IRBadge'
import PlayerStatusBadge from '@/components/PlayerStatusBadge'
import { formatStatBreakdown } from '@/lib/espn/statDisplay'
import { useChangeFlash } from '@/lib/hooks/useChangeFlash'
import type { MatchupPlayerScore } from '@/lib/types/matchup'

interface Props {
  homeName: string
  awayName: string
  // A bye has no away side, ever -- away is permanently null there even though home's box score
  // is real, so that can't be treated as "not synced yet" like it is for a normal matchup.
  isBye?: boolean
  // True while the page is fetching another week's data.
  loading?: boolean
  home: MatchupPlayerScore[] | null
  away: MatchupPlayerScore[] | null
}

// What replaces the points number for a player with no stat line. IR renders nothing here: bench
// rows already show the IR pill, and an IR player can't be a starter.
function Availability({ player }: { player: MatchupPlayerScore }) {
  switch (player.availability) {
    case 'bye':
      return <span className="font-mono text-xs">BYE</span>
    case 'out':
      return <PlayerStatusBadge label="OUT" />
    case 'dnp':
      return <span className="font-mono text-xs">DNP</span>
    case 'pending':
      return <span className="font-mono">-</span>
    default:
      return null
  }
}

function PlayerLine({
  player,
  children,
}: {
  player: MatchupPlayerScore
  children: React.ReactNode
}) {
  const statLine = formatStatBreakdown(player.stat_breakdown)
  return (
    // A fixed row height with the name and the slot/points on the same first line: rows used to
    // grow with whatever was tallest in them (a status pill, a stat line), so the two rosters
    // drifted out of line with each other down the page.
    <li className="flex h-9 items-start justify-between gap-4">
      <span className="min-w-0">
        <span className="block truncate">{player.player_name}</span>
        {/* Always rendered, even with no stats, so every row reserves the same two-line
            height -- a player with a stat line (or an availability reason) otherwise sits
            taller than one without, making the list look misaligned down the column. */}
        <span className="block truncate text-xs text-gray-400 dark:text-gray-500">
          {statLine || ' '}
        </span>
      </span>
      {children}
    </li>
  )
}

function PlayerList({ players }: { players: MatchupPlayerScore[] }) {
  const starters = players.filter((p) => p.is_starter).sort(compareStarters)
  const bench = players.filter((p) => !p.is_starter).sort(compareBench)

  // Same live-poll-highlight pattern as MatchupList's team score, scoped to this one side's
  // players -- a refresh that bumps an individual player's points briefly highlights just that
  // player's number, not the whole box score.
  const pointsValues = useMemo(() => {
    const values: Record<string, number> = {}
    for (const p of players) values[p.id] = p.points
    return values
  }, [players])
  const flashingPlayerIds = useChangeFlash(pointsValues)

  const pointsClass = (id: string) =>
    `rounded px-1 font-mono tabular-nums transition-colors duration-1000 ${
      flashingPlayerIds.has(id) ? 'bg-yellow-100 dark:bg-yellow-900/30' : ''
    }`

  return (
    <>
      {starters.length > 0 && (
        <>
          <h5 className="mb-1 text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">
            Starters
          </h5>
          <ul className="mb-3 space-y-1 text-sm">
            {starters.map((p) => (
              <PlayerLine key={p.id} player={p}>
                <span className="flex h-5 shrink-0 items-center gap-2 whitespace-nowrap text-gray-500 dark:text-gray-400">
                  {p.lineup_slot} · {p.pro_team}
                  {p.availability ? (
                    <Availability player={p} />
                  ) : (
                    <span className={pointsClass(p.id)}>{p.points.toFixed(1)}</span>
                  )}
                </span>
              </PlayerLine>
            ))}
          </ul>
        </>
      )}

      {bench.length > 0 && (
        <>
          <h5 className="mb-1 text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">
            Bench
          </h5>
          <ul className="space-y-1 text-sm text-gray-600 dark:text-gray-400">
            {bench.map((p) => (
              <PlayerLine key={p.id} player={p}>
                <span className="flex h-5 shrink-0 items-center gap-2 whitespace-nowrap">
                  {p.position} · {p.pro_team}
                  {isOnIR(p.lineup_slot) && <IRBadge />}
                  {p.availability ? (
                    <Availability player={p} />
                  ) : (
                    <span className={pointsClass(p.id)}>{p.points.toFixed(1)}</span>
                  )}
                </span>
              </PlayerLine>
            ))}
          </ul>
        </>
      )}
    </>
  )
}

export default function MatchupBoxScore({
  homeName,
  awayName,
  isBye = false,
  loading = false,
  home,
  away,
}: Props) {
  // /schedule loads one week's players at a time, so right after switching weeks the new week's
  // rows are still on their way; say so instead of claiming there is no breakdown.
  if (loading && (home === null || (!isBye && away === null))) {
    return <p className="text-sm text-gray-600 dark:text-gray-400">Loading box score…</p>
  }
  if (isBye) {
    if (home === null) {
      return (
        <p className="text-sm text-gray-600 dark:text-gray-400">
          On bye this week. No player breakdown yet.
        </p>
      )
    }
    return (
      <div>
        <h4 className="mb-1 text-sm font-semibold text-ink dark:text-gray-100">{homeName}</h4>
        <p className="mb-2 text-xs text-gray-500 dark:text-gray-400">On bye this week</p>
        <PlayerList players={home} />
      </div>
    )
  }

  if (home === null || away === null) {
    return (
      <p className="text-sm text-gray-600 dark:text-gray-400">No player breakdown for this week.</p>
    )
  }

  return (
    <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
      <div>
        <h4 className="mb-2 text-sm font-semibold text-ink dark:text-gray-100">{homeName}</h4>
        <PlayerList players={home} />
      </div>
      <div>
        <h4 className="mb-2 text-sm font-semibold text-ink dark:text-gray-100">{awayName}</h4>
        <PlayerList players={away} />
      </div>
    </div>
  )
}
