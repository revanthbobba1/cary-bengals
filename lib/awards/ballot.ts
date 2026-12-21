import type { SeasonAwardBallot } from '@/lib/types/awards'

// What a new ballot starts with (agreed in docs/END_OF_SEASON_PLAN.md). Rows, not constants the
// app depends on: the commissioner edits them freely once the ballot exists.
export const DEFAULT_AWARD_CATEGORIES = [
  'MVP',
  'Manager of the Year',
  'Best Trade',
  'Worst Trade',
  'Best Waiver Pickup',
  'Biggest Heartbreak',
] as const

export type BallotPhase = 'upcoming' | 'open' | 'closed' | 'revealed'

export function ballotPhase(
  ballot: Pick<SeasonAwardBallot, 'opens_at' | 'closes_at' | 'results_revealed_at'>,
  now: Date
): BallotPhase {
  if (ballot.results_revealed_at) return 'revealed'
  if (new Date(ballot.opens_at) > now) return 'upcoming'
  if (new Date(ballot.closes_at) > now) return 'open'
  return 'closed'
}
