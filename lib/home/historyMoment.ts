// "This Week in League History": a highlight from the same league week in past seasons. Pure
// logic, no I/O, so loadHistoryMoment in homeData.ts only has to fetch rows.

export interface HistoryGameRow {
  matchup_id: string
  season_year: number
  week_number: number
  is_playoffs: boolean
  team_name: string
  opp_team_name: string
  pf: number
  pa: number
  margin: number
  result: 'W' | 'L' | 'T'
}

export interface HistoryMoment {
  // Identifies the game, so one game is never listed as two highlights.
  matchupId: string
  seasonYear: number
  weekNumber: number
  // "3 years ago this week" / "Last season this week"
  when: string
  // One-line description of the game, e.g. "Team X scored 180.4 against Team Y".
  headline: string
  // Why it stands out, e.g. "the highest Week 5 score of any past season".
  detail: string
}

// Scoring uses two decimals, so rounding further could show a close game as a tie.
const formatScore = (n: number) => (Math.round(n * 100) / 100).toString()

function whenLabel(currentSeason: number, seasonYear: number): string {
  const years = currentSeason - seasonYear
  return years === 1 ? 'Last season this week' : `${years} years ago this week`
}

// Each game appears once per side in league_games. Candidates are the extremes across past
// seasons for this week number, so "highest" is true of every past season, not just that one.
export function buildHistoryMoments(
  rows: HistoryGameRow[],
  currentSeason: number
): HistoryMoment[] {
  const past = rows.filter((r) => r.season_year < currentSeason)
  if (past.length === 0) return []
  const week = past[0].week_number

  const make = (row: HistoryGameRow, headline: string, detail: string): HistoryMoment => ({
    matchupId: row.matchup_id,
    seasonYear: row.season_year,
    weekNumber: row.week_number,
    when: whenLabel(currentSeason, row.season_year),
    headline,
    detail,
  })

  const best = (pick: (r: HistoryGameRow) => number, rowsToUse: HistoryGameRow[], max: boolean) =>
    rowsToUse.reduce<HistoryGameRow | null>((acc, r) => {
      if (!acc) return r
      const better = max ? pick(r) > pick(acc) : pick(r) < pick(acc)
      // Ties go to the more recent season, which readers are likelier to remember.
      return better || (pick(r) === pick(acc) && r.season_year > acc.season_year) ? r : acc
    }, null)

  const moments: HistoryMoment[] = []
  const high = best((r) => r.pf, past, true)
  if (high)
    moments.push(
      make(
        high,
        `${high.team_name} scored ${formatScore(high.pf)} against ${high.opp_team_name}`,
        `The highest Week ${week} score of any past season.`
      )
    )
  const low = best((r) => r.pf, past, false)
  if (low)
    moments.push(
      make(
        low,
        `${low.team_name} managed just ${formatScore(low.pf)} against ${low.opp_team_name}`,
        `The lowest Week ${week} score of any past season.`
      )
    )

  const wins = past.filter((r) => r.result === 'W')
  const blowout = best((r) => r.margin, wins, true)
  if (blowout)
    moments.push(
      make(
        blowout,
        `${blowout.team_name} beat ${blowout.opp_team_name} ${formatScore(blowout.pf)}-${formatScore(blowout.pa)}`,
        `A ${formatScore(blowout.margin)}-point blowout, the biggest Week ${week} margin of any past season.`
      )
    )
  const close = best((r) => r.margin, wins, false)
  if (close)
    moments.push(
      make(
        close,
        `${close.team_name} edged ${close.opp_team_name} ${formatScore(close.pf)}-${formatScore(close.pa)}`,
        `Decided by ${formatScore(close.margin)}, the closest Week ${week} game of any past season.`
      )
    )

  // The same game can be both the blowout and the high score; show it once (the first listed).
  const seen = new Set<string>()
  return moments.filter((m) => {
    if (seen.has(m.matchupId)) return false
    seen.add(m.matchupId)
    return true
  })
}

// Rotates through the highlights one per UTC day, so the home page changes during the week
// without any state to store.
export function pickHistoryMoment(moments: HistoryMoment[], now: Date): HistoryMoment | null {
  if (moments.length === 0) return null
  const day = Math.floor(now.getTime() / 86_400_000)
  return moments[day % moments.length]
}
