'use client'

import { useEffect, useMemo, useState, useTransition } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import MatchupList from './MatchupList'
import PlayoffBracket from './PlayoffBracket'
import OtherPlayoffGames from './OtherPlayoffGames'
import ChampionshipSpotlight from './ChampionshipSpotlight'
import WeeklyAwards from './WeeklyAwards'
import LoserCallout from './LoserCallout'
import { buildBracketView } from '@/lib/playoffs/bracketView'
import { buildLoserView } from '@/lib/playoffs/consolation'
import { computeWeeklyAwards } from '@/lib/awards/weeklyAwards'
import { focusRingClasses } from '@/lib/focusRing'
import type { Matchup } from '@/lib/types/matchup'

// Scores only actually change via the ~10-minute live-game cron sync (see
// docs/ESPN_INTEGRATION_PLAN.md's Phase 8c-cron notes), so polling faster than that can't surface
// anything newer -- this cadence is about not making someone sit on a stale page for minutes
// without any prompt, not about matching the sync's own frequency.
const POLL_INTERVAL_MS = 60_000

const bracketSummaryClasses = `mb-3 cursor-pointer rounded text-xl font-semibold text-ink dark:text-gray-100 ${focusRingClasses}`

interface Props {
  matchups: Matchup[]
  teamNameById: Record<string, string>
  teamLogoById: Record<string, string | null>
  currentWeek: number | null
  // Already-validated from the page's `?week=` searchParam (null if absent/invalid) -- lets the
  // very first server-rendered HTML land on the right week with no flash, same as ArticlesList's
  // `season` prop.
  initialWeek: number | null
  // Seasons with synced matchups, newest first; the dropdown is hidden with only one.
  seasons: number[]
  season: number
  currentSeason: number
  rivalryHrefById: Record<string, string>
}

export default function ScheduleWeekBrowser({
  rivalryHrefById,
  matchups,
  teamNameById,
  teamLogoById,
  currentWeek,
  initialWeek,
  seasons,
  season,
  currentSeason,
}: Props) {
  const router = useRouter()
  const pathname = usePathname()
  const [isPending, startTransition] = useTransition()
  const [pendingWeek, setPendingWeek] = useState<number | null>(null)
  // The matchup last picked from a bracket. A new object every click, so picking the same one
  // again scrolls back to it.
  const [focusedMatchup, setFocusedMatchup] = useState<{ id: string } | null>(null)

  const matchupsByWeek = useMemo(() => {
    const byWeek = new Map<number, Matchup[]>()
    for (const matchup of matchups) {
      const group = byWeek.get(matchup.week_number) ?? []
      group.push(matchup)
      byWeek.set(matchup.week_number, group)
    }
    return byWeek
  }, [matchups])

  const weeks = useMemo(
    () => Array.from(matchupsByWeek.keys()).sort((a, b) => a - b),
    [matchupsByWeek]
  )

  // The default week when nothing specific is requested: the current week, but only if it
  // actually has synced matchups. espn_schedule_state.current_week is deliberately persisted even
  // when that week's own matchup payload came back empty (e.g. every matchup that week referenced
  // an unpaired team -- see lib/espn/matchupSync.ts), so trusting it blindly here could land on an
  // empty page while real data for an earlier week sits one click away.
  const defaultWeek =
    currentWeek !== null && weeks.includes(currentWeek)
      ? currentWeek
      : (weeks[weeks.length - 1] ?? null)

  const resolvedWeek =
    initialWeek !== null && weeks.includes(initialWeek) ? initialWeek : defaultWeek

  // Same optimistic-render reasoning as ArticlesList's season pills: every week's matchups for the
  // season are already on the client (at most ~84 rows), so a pill click can render instantly
  // instead of waiting out a force-dynamic server round trip. See that component's own comment for
  // why the gate is `isPending`, not `pendingWeek !== resolvedWeek`.
  const selectedWeek = isPending && pendingWeek !== null ? pendingWeek : resolvedWeek

  const selectWeek = (week: number) => {
    setPendingWeek(week)
    const params = new URLSearchParams()
    if (season !== currentSeason) params.set('season', String(season))
    if (week !== defaultWeek) params.set('week', String(week))
    const query = params.toString()
    startTransition(() => {
      router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false })
    })
  }

  const openMatchup = (matchupId: string, week: number) => {
    if (week !== selectedWeek) selectWeek(week)
    setFocusedMatchup({ id: matchupId })
  }

  // A season change drops the week (each season has its own weeks) and needs the server's data.
  const selectSeason = (nextSeason: number) => {
    setPendingWeek(null)
    startTransition(() => {
      router.replace(nextSeason === currentSeason ? pathname : `${pathname}?season=${nextSeason}`, {
        scroll: false,
      })
    })
  }

  const seasonSelect = seasons.length > 1 && (
    <label className="mb-6 flex items-center gap-2 text-sm text-gray-600 dark:text-gray-400">
      Season
      <select
        value={season}
        onChange={(e) => selectSeason(Number(e.target.value))}
        className={`rounded-md border border-gray-300 bg-white px-2 py-1 text-sm text-ink dark:border-gray-700 dark:bg-gray-900 dark:text-gray-100 ${focusRingClasses}`}
      >
        {seasons.map((year) => (
          <option key={year} value={year}>
            {year}
          </option>
        ))}
      </select>
    </label>
  )

  // Polls only while viewing the live week -- a past (final) or future (not yet started) week's
  // data can't change, so polling it would just be wasted reads. Also refreshes immediately when
  // the tab regains focus/visibility, not just on the next interval tick, so returning to an idle
  // tab doesn't leave someone looking at scores that are already up to a minute stale.
  useEffect(() => {
    if (selectedWeek === null || selectedWeek !== currentWeek) return

    const refreshIfVisible = () => {
      if (document.visibilityState === 'visible') router.refresh()
    }

    const interval = setInterval(refreshIfVisible, POLL_INTERVAL_MS)
    document.addEventListener('visibilitychange', refreshIfVisible)
    return () => {
      clearInterval(interval)
      document.removeEventListener('visibilitychange', refreshIfVisible)
    }
  }, [selectedWeek, currentWeek, router])

  // Null outside a recognizable playoff shape (and for the 10-team 2019-2020 seasons).
  const bracket = useMemo(() => buildBracketView(matchups, currentWeek), [matchups, currentWeek])
  const isPlayoffWeek =
    bracket !== null && selectedWeek !== null && selectedWeek >= bracket.firstPlayoffWeek

  const loser = useMemo(() => (bracket ? buildLoserView(bracket) : null), [bracket])

  const awards = useMemo(
    () =>
      // Not while another week is loading: its box-score rows haven't arrived, so the
      // bench-based awards would flash up missing or wrong and then change.
      selectedWeek === null || isPending
        ? []
        : computeWeeklyAwards(matchupsByWeek.get(selectedWeek) ?? [], teamNameById),
    [selectedWeek, isPending, matchupsByWeek, teamNameById]
  )

  if (weeks.length === 0 || selectedWeek === null) {
    return (
      <p className="text-sm text-gray-600 dark:text-gray-400">
        No matchups synced yet — a commissioner needs to run an ESPN refresh first.
      </p>
    )
  }

  return (
    <>
      {seasonSelect}
      <nav className="mb-6 flex flex-wrap gap-2" aria-label="Select week">
        {weeks.map((week) => {
          const isSelected = week === selectedWeek
          const isCurrent = week === currentWeek
          return (
            <button
              key={week}
              type="button"
              onClick={() => selectWeek(week)}
              className={`rounded-full px-3 py-1 text-sm font-medium transition-colors ${focusRingClasses} ${
                isSelected
                  ? 'bg-primary-500 text-white'
                  : 'bg-gray-100 text-gray-600 hover:bg-gray-200 dark:bg-gray-800 dark:text-gray-400 dark:hover:bg-gray-700'
              } ${isCurrent && !isSelected ? 'ring-2 ring-inset ring-primary-500' : ''}`}
            >
              {week}
            </button>
          )
        })}
      </nav>
      {isPlayoffWeek && bracket && (
        // A tinted panel, visibly apart from the week's own matchups below: the bracket spans the
        // whole playoffs, the list is one week, and the two are easy to mix up side by side.
        <section className="mb-12 rounded-card border border-primary-500/30 bg-primary-500/[0.03] p-5 dark:bg-primary-500/[0.05]">
          <h2 className="mb-5 text-3xl font-bold text-ink dark:text-gray-100">Playoff picture</h2>
          <ChampionshipSpotlight
            rounds={bracket.rounds}
            teamNameById={teamNameById}
            teamLogoById={teamLogoById}
            onSelectMatch={openMatchup}
          />
          {/* Open by default. Native <details>, so a live-poll refresh leaves it as the reader
              left it. */}
          <details open>
            <summary className={bracketSummaryClasses}>Playoff bracket</summary>
            <PlayoffBracket
              rounds={bracket.rounds}
              thirdPlace={bracket.thirdPlace}
              teamNameById={teamNameById}
              teamLogoById={teamLogoById}
              highlightWeek={selectedWeek}
              onSelectMatch={openMatchup}
            />
            <OtherPlayoffGames
              games={bracket.otherGames.playoff}
              teamNameById={teamNameById}
              onSelectMatch={openMatchup}
            />
          </details>
          <details open className="mt-8">
            <summary className={bracketSummaryClasses}>Consolation bracket</summary>
            {loser && (
              <LoserCallout view={loser} teamNameById={teamNameById} teamLogoById={teamLogoById} />
            )}
            {bracket.consolationRounds ? (
              <PlayoffBracket
                rounds={bracket.consolationRounds}
                teamNameById={teamNameById}
                teamLogoById={teamLogoById}
                highlightWeek={selectedWeek}
                onSelectMatch={openMatchup}
              />
            ) : (
              <p className="text-sm text-gray-600 dark:text-gray-400">
                The consolation games don&apos;t match the usual bracket shape, so no bracket is
                drawn.
              </p>
            )}
            <OtherPlayoffGames
              games={bracket.otherGames.consolation}
              teamNameById={teamNameById}
              onSelectMatch={openMatchup}
            />
          </details>
        </section>
      )}
      <section>
        <h2 className="mb-3 flex items-center gap-2 border-b border-gray-200 pb-2 text-xl font-semibold text-ink dark:border-gray-800 dark:text-gray-100">
          Week {selectedWeek}
          {isPlayoffWeek && bracket?.roundNameByWeek.get(selectedWeek) && (
            <span className="text-base font-normal text-gray-500 dark:text-gray-400">
              · {bracket.roundNameByWeek.get(selectedWeek)}
            </span>
          )}
          {selectedWeek === currentWeek && (
            <span className="rounded-full bg-primary-500 px-2 py-0.5 text-[10px] font-semibold text-white">
              Current
            </span>
          )}
        </h2>
        <MatchupList
          matchups={matchupsByWeek.get(selectedWeek) ?? []}
          teamNameById={teamNameById}
          teamLogoById={teamLogoById}
          playoffTags={
            isPlayoffWeek
              ? {
                  playoffIds: bracket.playoffMatchupIds,
                  consolationIds: bracket.consolationMatchupIds,
                  ignoredIds: bracket.ignoredMatchupIds,
                  thirdPlaceId: bracket.thirdPlace.matchupId,
                }
              : undefined
          }
          focusedMatchup={focusedMatchup}
          loading={isPending}
          rivalryHrefById={rivalryHrefById}
          allowExpand
        />
      </section>
      {/* Only a finished week: the live week's "awards" would shift with every score update. */}
      {selectedWeek !== currentWeek && awards.length > 0 && (
        <section className="mt-10">
          <h2 className="mb-3 text-xl font-semibold text-ink dark:text-gray-100">
            Week {selectedWeek} Awards
          </h2>
          <WeeklyAwards awards={awards} teamLogoById={teamLogoById} />
        </section>
      )}
    </>
  )
}
