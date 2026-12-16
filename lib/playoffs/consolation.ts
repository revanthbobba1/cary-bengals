// "The Loser": the league's last-place punishment. Pure functions, no I/O.
//
// The rule (from the commissioner): whoever finished last in the regular season is the Loser,
// unless they win the consolation bracket (the bracket for seeds 7-12, see bracketView.ts), in
// which case second-to-last is the Loser.

import type { BracketRound, BracketView } from '@/lib/playoffs/bracketView'

export interface LoserView {
  loserId: string
  // Last in the regular season; the Loser unless they win the consolation bracket.
  lastPlaceId: string
  // The last-place team won the consolation bracket, so second-to-last is the Loser.
  lastPlaceSpared: boolean
  // True once the answer can't change: the consolation final is decided, or last place has
  // already lost in the consolation bracket. Until then the Loser is "if it ended now".
  isFinal: boolean
  // Null until the consolation final is decided.
  championId: string | null
}

export function buildLoserView(view: BracketView): LoserView {
  const { seeds } = view
  const lastPlaceId = seeds[seeds.length - 1]
  const secondLastId = seeds[seeds.length - 2]
  const rounds: BracketRound[] = view.consolationRounds ?? []

  const finalMatch = rounds[rounds.length - 1]?.matches[0]
  const champion = [finalMatch?.top, finalMatch?.bottom].find((slot) => slot?.won)
  const championId = champion?.teamId ?? null

  // Out of the bracket once they've been on the losing side of a decided game.
  const lastPlaceEliminated = rounds.some((round) =>
    round.matches.some(
      (match) =>
        (match.top.won || match.bottom.won) &&
        [match.top, match.bottom].some((slot) => slot.teamId === lastPlaceId && !slot.won)
    )
  )

  const lastPlaceSpared = championId === lastPlaceId
  return {
    loserId: lastPlaceSpared ? secondLastId : lastPlaceId,
    lastPlaceId,
    lastPlaceSpared,
    isFinal: championId !== null || lastPlaceEliminated,
    championId,
  }
}
