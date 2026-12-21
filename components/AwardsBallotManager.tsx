'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { useToast } from '@/lib/hooks/useToast'
import { focusRingClasses } from '@/lib/focusRing'
import { formatDeadline } from '@/lib/formatDeadline'
import { getDisplayName } from '@/lib/displayName'
import { DEFAULT_AWARD_CATEGORIES, ballotPhase } from '@/lib/awards/ballot'
import type {
  SeasonAwardBallot,
  SeasonAwardCategory,
  SeasonAwardResult,
  SeasonAwardVoterStatus,
} from '@/lib/types/awards'

interface Props {
  // Newest first.
  seasons: number[]
  ballots: SeasonAwardBallot[]
  categories: SeasonAwardCategory[]
  // Voter status and results for the ballot of `statusSeason` only (the page loads one season).
  statusSeason: number
  voterStatus: SeasonAwardVoterStatus[] | null
  results: SeasonAwardResult[]
  teamNames: Record<string, string>
  // Server-rendered time, so the phase doesn't disagree between server and client render.
  now: string
}

const inputClasses =
  'w-full rounded-control border border-gray-200 bg-white p-2 text-gray-900 shadow-card focus:border-accent-500 focus:outline-none focus:ring-1 focus:ring-accent-500 dark:border-gray-700 dark:bg-gray-950 dark:text-gray-100'
const buttonClasses = `rounded-control bg-primary-500 px-4 py-2 text-sm font-semibold text-white hover:bg-primary-600 disabled:pointer-events-none disabled:opacity-50 ${focusRingClasses}`
const secondaryClasses = `rounded-control border border-gray-300 px-4 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50 disabled:pointer-events-none disabled:opacity-50 dark:border-gray-700 dark:text-gray-200 dark:hover:bg-gray-800 ${focusRingClasses}`
const deleteClasses = `shrink-0 rounded text-sm font-medium text-red-500 hover:text-red-600 disabled:pointer-events-none disabled:opacity-50 ${focusRingClasses}`
const cardClasses =
  'space-y-4 rounded-card border border-gray-200 bg-white p-6 shadow-card dark:border-gray-800 dark:bg-gray-900 dark:shadow-card-dark'

// A native datetime-local input reads and writes the browser's own zone (see PollWeekManager).
function toDatetimeLocal(iso: string) {
  const d = new Date(iso)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

const PHASE_LABEL = {
  upcoming: 'Not open yet',
  open: 'Voting open',
  closed: 'Voting closed, results not revealed',
  revealed: 'Results revealed',
} as const

export default function AwardsBallotManager({
  seasons,
  ballots,
  categories,
  statusSeason,
  voterStatus,
  results,
  teamNames,
  now,
}: Props) {
  const router = useRouter()
  const supabase = createClient()
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])

  const season = statusSeason
  const ballot = ballots.find((b) => b.season_year === season)
  const ballotCategories = categories
    .filter((c) => c.ballot_id === ballot?.id)
    .sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name))
  const phase = ballot ? ballotPhase(ballot, new Date(now)) : null

  // Defaults for the "open ballot" form. A week out, per the plan.
  const [newCloses, setNewCloses] = useState(() =>
    toDatetimeLocal(new Date(Date.parse(now) + 7 * 86_400_000).toISOString())
  )
  // Opens right away unless the commissioner picks a later time (e.g. after week 17 completes).
  const [newOpens, setNewOpens] = useState(() => toDatetimeLocal(now))
  const [customName, setCustomName] = useState('')
  // Null until edited, so the field shows the saved value.
  const [opensDraft, setOpensDraft] = useState<string | null>(null)
  const [closesDraft, setClosesDraft] = useState<string | null>(null)
  const [hoursDraft, setHoursDraft] = useState<string | null>(null)
  const [newCategory, setNewCategory] = useState('')

  const run = async (work: () => Promise<void>, success: string) => {
    setBusy(true)
    try {
      await work()
      router.refresh()
      toast.success(success)
    } catch (err) {
      const message = (err as { message?: string } | null)?.message
      toast.error(message || 'Something went wrong.')
    } finally {
      setBusy(false)
    }
  }

  const openBallot = (e: React.FormEvent) => {
    e.preventDefault()
    const opens = new Date(newOpens)
    const closes = new Date(newCloses)
    if (!newCloses || Number.isNaN(closes.getTime()) || closes <= new Date()) {
      toast.error('Pick a close time in the future.')
      return
    }
    if (!newOpens || Number.isNaN(opens.getTime()) || closes <= opens) {
      toast.error('Voting has to open before it closes.')
      return
    }
    run(async () => {
      const { data, error } = await supabase
        .from('season_award_ballots')
        .insert({
          season_year: season,
          opens_at: opens.toISOString(),
          closes_at: closes.toISOString(),
        })
        .select('id')
        .single()
      if (error) throw error
      // A custom name that repeats a default (any case) would break UNIQUE(ballot_id, name).
      const custom = customName.trim()
      const names: string[] = [...DEFAULT_AWARD_CATEGORIES]
      if (custom && !names.some((n) => n.toLowerCase() === custom.toLowerCase())) names.push(custom)
      const { error: catError } = await supabase
        .from('season_award_categories')
        .insert(names.map((name, i) => ({ ballot_id: data.id, name, sort_order: i })))
      if (catError) {
        // Don't leave a ballot with no categories behind (the form would disappear).
        await supabase.from('season_award_ballots').delete().eq('id', data.id)
        throw catError
      }
      setCustomName('')
    }, `${season} ballot opened.`)
  }

  const updateBallot = (patch: Partial<SeasonAwardBallot>, success: string) => {
    if (!ballot) return
    run(async () => {
      const { error } = await supabase
        .from('season_award_ballots')
        .update(patch)
        .eq('id', ballot.id)
      if (error) throw error
      setOpensDraft(null)
      setClosesDraft(null)
      setHoursDraft(null)
    }, success)
  }

  const saveWindow = (e: React.FormEvent) => {
    e.preventDefault()
    if (!ballot || (closesDraft === null && opensDraft === null)) return
    const opens = new Date(opensDraft ?? toDatetimeLocal(ballot.opens_at))
    const closes = new Date(closesDraft ?? toDatetimeLocal(ballot.closes_at))
    if (Number.isNaN(opens.getTime()) || Number.isNaN(closes.getTime())) {
      toast.error('Enter a valid open and close time.')
      return
    }
    if (closes <= opens) {
      toast.error('Voting has to open before it closes.')
      return
    }
    if (
      closes <= new Date() &&
      !window.confirm('That time is in the past, so voting closes immediately. Continue?')
    ) {
      return
    }
    updateBallot(
      { opens_at: opens.toISOString(), closes_at: closes.toISOString() },
      'Voting window saved.'
    )
  }

  const saveReminder = (e: React.FormEvent) => {
    e.preventDefault()
    const hours = Number(hoursDraft)
    if (!Number.isInteger(hours) || hours < 1 || hours > 168) {
      toast.error('Reminder hours must be a whole number from 1 to 168.')
      return
    }
    updateBallot({ reminder_hours_before: hours }, 'Reminder time saved.')
  }

  const addCategory = (e: React.FormEvent) => {
    e.preventDefault()
    const name = newCategory.trim()
    if (!ballot || !name) return
    run(async () => {
      const { error } = await supabase.from('season_award_categories').insert({
        ballot_id: ballot.id,
        name,
        sort_order: Math.max(-1, ...ballotCategories.map((c) => c.sort_order)) + 1,
      })
      if (error) throw error
      setNewCategory('')
    }, 'Category added.')
  }

  const renameCategory = (category: SeasonAwardCategory) => {
    const name = window.prompt('Category name', category.name)?.trim()
    if (!name || name === category.name) return
    run(async () => {
      const { error } = await supabase
        .from('season_award_categories')
        .update({ name })
        .eq('id', category.id)
      if (error) throw error
    }, 'Category renamed.')
  }

  const removeCategory = (category: SeasonAwardCategory) => {
    if (
      !window.confirm(`Delete "${category.name}"? Any votes already cast for it are deleted too.`)
    )
      return
    run(async () => {
      const { error } = await supabase
        .from('season_award_categories')
        .delete()
        .eq('id', category.id)
      if (error) throw error
    }, 'Category deleted.')
  }

  const reveal = () => {
    if (!ballot) return
    if (
      !window.confirm(
        'Reveal the results? Winners become public for everyone. Re-running it later recounts from the votes.'
      )
    )
      return
    run(async () => {
      const { error } = await supabase.rpc('reveal_season_awards', { p_ballot_id: ballot.id })
      if (error) throw error
    }, 'Results revealed.')
  }

  const voted = (voterStatus ?? []).filter(
    (v) => v.category_count > 0 && v.votes_cast >= v.category_count
  ).length

  // The datetime inputs show times in the browser's zone, which the server (UTC) can't know, so
  // render only after mount rather than hydrate a mismatch. This is an admin page, not SEO.
  if (!mounted) return null

  return (
    <div className="space-y-6">
      <label className="flex items-center gap-2 text-sm">
        Season
        <select
          value={season}
          onChange={(e) =>
            router.push(`/admin/commissioner?section=awards&season=${e.target.value}`)
          }
          className={`${inputClasses} !w-auto`}
        >
          {seasons.map((year) => (
            <option key={year} value={year}>
              {year}
            </option>
          ))}
        </select>
      </label>

      {!ballot && (
        <form onSubmit={openBallot} className={cardClasses}>
          <h2 className="text-xl font-semibold text-ink dark:text-gray-100">
            Open the {season} ballot
          </h2>
          <p className="text-sm text-gray-600 dark:text-gray-400">
            Starts with {DEFAULT_AWARD_CATEGORIES.join(', ')}. Votes are anonymous and members may
            vote for themselves. You can edit the categories and the voting window afterwards. To
            open after week 17 completes, set the open time to the end of that week.
          </p>
          <label className="block text-sm font-medium">
            Voting opens
            <input
              type="datetime-local"
              value={newOpens}
              onChange={(e) => setNewOpens(e.target.value)}
              className={`${inputClasses} mt-1`}
            />
          </label>
          <label className="block text-sm font-medium">
            Voting closes
            <input
              type="datetime-local"
              value={newCloses}
              onChange={(e) => setNewCloses(e.target.value)}
              className={`${inputClasses} mt-1`}
            />
          </label>
          <label className="block text-sm font-medium">
            Custom category (optional)
            <input
              type="text"
              maxLength={80}
              value={customName}
              onChange={(e) => setCustomName(e.target.value)}
              className={`${inputClasses} mt-1`}
            />
          </label>
          <button type="submit" disabled={busy} className={buttonClasses}>
            Open ballot
          </button>
        </form>
      )}

      {ballot && phase && (
        <>
          <div className={cardClasses}>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-xl font-semibold text-ink dark:text-gray-100">{season} ballot</h2>
              <span className="text-sm font-medium text-gray-600 dark:text-gray-400">
                {PHASE_LABEL[phase]}
              </span>
            </div>
            <p className="text-sm text-gray-600 dark:text-gray-400">
              Opens {formatDeadline(ballot.opens_at)} · Closes {formatDeadline(ballot.closes_at)}
              {ballot.reminder_sent_at ? ' · reminder sent' : ''}
            </p>
            {phase !== 'revealed' && (
              <>
                <form onSubmit={saveWindow} className="flex flex-col gap-2 sm:flex-row">
                  <input
                    type="datetime-local"
                    aria-label="Voting open time"
                    value={opensDraft ?? toDatetimeLocal(ballot.opens_at)}
                    onChange={(e) => setOpensDraft(e.target.value)}
                    className={inputClasses}
                  />
                  <input
                    type="datetime-local"
                    aria-label="Voting close time"
                    value={closesDraft ?? toDatetimeLocal(ballot.closes_at)}
                    onChange={(e) => setClosesDraft(e.target.value)}
                    className={inputClasses}
                  />
                  <button
                    type="submit"
                    disabled={busy || (closesDraft === null && opensDraft === null)}
                    className={`${buttonClasses} shrink-0`}
                  >
                    Save window
                  </button>
                  {phase === 'open' && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        window.confirm('Close voting now?') &&
                        updateBallot({ closes_at: new Date().toISOString() }, 'Voting closed.')
                      }
                      className={`${secondaryClasses} shrink-0`}
                    >
                      Close now
                    </button>
                  )}
                </form>
                <form onSubmit={saveReminder} className="flex items-center gap-2 text-sm">
                  <label className="flex items-center gap-2">
                    Remind non-voters
                    <input
                      type="number"
                      min={1}
                      max={168}
                      value={hoursDraft ?? ballot.reminder_hours_before}
                      onChange={(e) => setHoursDraft(e.target.value)}
                      className={`${inputClasses} !w-20`}
                    />
                    hours before close
                  </label>
                  <button
                    type="submit"
                    disabled={busy || hoursDraft === null}
                    className={secondaryClasses}
                  >
                    Save
                  </button>
                </form>
              </>
            )}
            {phase === 'closed' && (
              <button type="button" disabled={busy} onClick={reveal} className={buttonClasses}>
                Reveal results
              </button>
            )}
            {phase === 'revealed' && (
              <button type="button" disabled={busy} onClick={reveal} className={secondaryClasses}>
                Recount results
              </button>
            )}
          </div>

          <div className={cardClasses}>
            <h2 className="text-xl font-semibold text-ink dark:text-gray-100">Categories</h2>
            <ul className="divide-y divide-gray-100 text-sm dark:divide-gray-800">
              {ballotCategories.map((c) => (
                <li key={c.id} className="flex items-center justify-between gap-4 py-2">
                  <span className="truncate">{c.name}</span>
                  <span className={`shrink-0 gap-4 ${phase === 'revealed' ? 'hidden' : 'flex'}`}>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => renameCategory(c)}
                      className={`text-sm font-medium text-gray-600 hover:text-ink disabled:opacity-50 dark:text-gray-400 ${focusRingClasses}`}
                    >
                      Rename
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => removeCategory(c)}
                      className={deleteClasses}
                    >
                      Delete
                    </button>
                  </span>
                </li>
              ))}
              {ballotCategories.length === 0 && (
                <li className="py-2 text-gray-500 dark:text-gray-400">No categories yet.</li>
              )}
            </ul>
            {phase === 'revealed' && (
              <p className="text-sm text-gray-600 dark:text-gray-400">
                Categories are locked once results are revealed, so winners and votes are kept.
              </p>
            )}
            <form
              onSubmit={addCategory}
              className={`flex-col gap-2 sm:flex-row ${phase === 'revealed' ? 'hidden' : 'flex'}`}
            >
              <input
                type="text"
                aria-label="New category"
                placeholder="New category"
                maxLength={80}
                value={newCategory}
                onChange={(e) => setNewCategory(e.target.value)}
                className={inputClasses}
              />
              <button type="submit" disabled={busy} className={`${buttonClasses} shrink-0`}>
                Add category
              </button>
            </form>
          </div>

          <div className={cardClasses}>
            <h2 className="text-xl font-semibold text-ink dark:text-gray-100">
              Who has voted{voterStatus ? ` (${voted}/${voterStatus.length})` : ''}
            </h2>
            <p className="text-sm text-gray-600 dark:text-gray-400">
              Shows whether someone has voted in every category, never what they chose.
            </p>
            {voterStatus ? (
              <ul className="divide-y divide-gray-100 text-sm dark:divide-gray-800">
                {voterStatus.map((v) => (
                  <li key={v.user_id} className="flex justify-between gap-4 py-2">
                    <span className="truncate">
                      {getDisplayName(v.full_name, v.email, 'Unknown voter')}
                    </span>
                    <span className="shrink-0 text-gray-500 dark:text-gray-400">
                      {v.votes_cast}/{v.category_count}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-red-600 dark:text-red-400">
                Couldn&apos;t load voter status. Try refreshing the page.
              </p>
            )}
          </div>

          {phase === 'revealed' && (
            <div className={cardClasses}>
              <h2 className="text-xl font-semibold text-ink dark:text-gray-100">Winners</h2>
              <ul className="space-y-1 text-sm">
                {ballotCategories.map((c) => {
                  const winners = results.filter((r) => r.category_id === c.id)
                  return (
                    <li key={c.id}>
                      <span className="font-medium">{c.name}:</span>{' '}
                      {winners.length === 0
                        ? 'no votes'
                        : winners
                            .map(
                              (w) =>
                                `${teamNames[w.team_id] ?? 'Unknown team'} (${w.vote_count} ${
                                  w.vote_count === 1 ? 'vote' : 'votes'
                                })`
                            )
                            .join(' · ')}
                    </li>
                  )
                })}
              </ul>
            </div>
          )}
        </>
      )}
    </div>
  )
}
