import type { SeasonAwardBallot } from '@/lib/types/awards'

// What a new ballot starts with (agreed in docs/END_OF_SEASON_PLAN.md). Rows, not constants the
// app depends on: the commissioner edits them freely once the ballot exists.
//
// Every category is a vote for a team. The description (shown under the name on the vote form) says
// who to pick, which matters for the ones about a game or a pair of teams.
export const DEFAULT_AWARD_CATEGORIES: ReadonlyArray<{ name: string; description?: string }> = [
  { name: 'MVP' },
  { name: 'Manager of the Year' },
  { name: 'Best Trade', description: 'Vote for the team that came out ahead.' },
  { name: 'Worst Trade', description: 'Vote for the team that got fleeced.' },
  { name: 'Best Waiver Pickup' },
  { name: 'Biggest Heartbreak' },
  { name: 'Biggest Bust', description: 'The pick or acquisition that did the least.' },
  { name: 'Worst Lineup Decision', description: 'The benched player who went off.' },
  { name: 'Best Team Name' },
  { name: 'Most Unhinged Trade Offer', description: 'Vote for the team that sent it.' },
  { name: 'Most Likely to Have Set Their Lineup Drunk' },
  { name: 'Comeback of the Year / Most Improved' },
  { name: 'Luckiest Team' },
  { name: 'Unluckiest Team' },
  { name: 'Best Draft' },
  { name: 'Game of the Year', description: 'Vote for the team that won it.' },
  { name: 'Rivalry of the Year', description: 'Vote for either team in the rivalry.' },
]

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
