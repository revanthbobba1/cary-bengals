'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { useToast } from '@/lib/hooks/useToast'
import { focusRingClasses } from '@/lib/focusRing'
import { formatDeadline } from '@/lib/formatDeadline'

interface Props {
  userId: string
  closesAt: string
  categories: Array<{ id: string; name: string; description: string | null }>
  teams: Array<{ id: string; name: string; owner_name: string }>
  // category_id -> team_id, from the voter's own saved votes.
  savedVotes: Record<string, string>
}

const selectClasses =
  'w-full rounded-control border border-gray-200 bg-white p-2 text-gray-900 shadow-card focus:border-accent-500 focus:outline-none focus:ring-1 focus:ring-accent-500 dark:border-gray-700 dark:bg-gray-950 dark:text-gray-100'

export default function AwardsVoteForm({ userId, closesAt, categories, teams, savedVotes }: Props) {
  const router = useRouter()
  const supabase = createClient()
  const toast = useToast()
  const [choices, setChoices] = useState<Record<string, string>>(savedVotes)
  const [saving, setSaving] = useState(false)

  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    setSaving(true)
    try {
      const picked = categories.filter((c) => choices[c.id])
      const cleared = categories.filter((c) => !choices[c.id] && savedVotes[c.id])
      if (picked.length > 0) {
        const { error } = await supabase.from('season_award_votes').upsert(
          picked.map((c) => ({ category_id: c.id, user_id: userId, team_id: choices[c.id] })),
          { onConflict: 'category_id,user_id' }
        )
        if (error) throw error
      }
      if (cleared.length > 0) {
        const { error } = await supabase
          .from('season_award_votes')
          .delete()
          .eq('user_id', userId)
          .in(
            'category_id',
            cleared.map((c) => c.id)
          )
        if (error) throw error
      }
      router.refresh()
      toast.success('Your votes are saved. You can change them until voting closes.')
    } catch (err) {
      const message = (err as { message?: string } | null)?.message
      toast.error(message || 'Could not save your votes. Voting may have closed.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={save} className="space-y-4">
      <p className="text-sm text-gray-600 dark:text-gray-400">
        Voting closes {formatDeadline(closesAt)}. Votes are anonymous and you may vote for yourself.
        Skip any category you don&apos;t want to vote in.
      </p>
      <div className="grid gap-4 sm:grid-cols-2">
        {categories.map((c) => (
          <label key={c.id} className="block text-sm font-medium">
            {c.name}
            {c.description && (
              <span className="block text-xs font-normal text-gray-500 dark:text-gray-400">
                {c.description}
              </span>
            )}
            <select
              value={choices[c.id] ?? ''}
              onChange={(e) => setChoices((prev) => ({ ...prev, [c.id]: e.target.value }))}
              className={`${selectClasses} mt-1`}
            >
              <option value="">No vote</option>
              {teams.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} ({t.owner_name})
                </option>
              ))}
            </select>
          </label>
        ))}
      </div>
      <button
        type="submit"
        disabled={saving}
        className={`rounded-control bg-primary-500 px-4 py-2 text-sm font-semibold text-white hover:bg-primary-600 disabled:pointer-events-none disabled:opacity-50 ${focusRingClasses}`}
      >
        {saving ? 'Saving…' : 'Save votes'}
      </button>
    </form>
  )
}
