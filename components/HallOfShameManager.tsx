'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { useToast } from '@/lib/hooks/useToast'
import { focusRingClasses } from '@/lib/focusRing'
import { resizeToJpeg } from '@/lib/resizeImage'
import { getYoutubeVideoId } from '@/lib/youtube'
import { SHAME_BUCKET, type LoserPunishment, type ShameMedia } from '@/lib/types/shame'

interface Props {
  // Newest first.
  seasons: number[]
  punishments: LoserPunishment[]
  media: ShameMedia[]
}

const inputClasses =
  'w-full rounded-control border border-gray-200 bg-white p-2 text-gray-900 shadow-card focus:border-accent-500 focus:outline-none focus:ring-1 focus:ring-accent-500 dark:border-gray-700 dark:bg-gray-950 dark:text-gray-100'
const buttonClasses = `rounded-control bg-primary-500 px-4 py-2 text-sm font-semibold text-white hover:bg-primary-600 disabled:pointer-events-none disabled:opacity-50 ${focusRingClasses}`
const deleteClasses = `shrink-0 rounded text-sm font-medium text-red-500 hover:text-red-600 disabled:pointer-events-none disabled:opacity-50 ${focusRingClasses}`
const cardClasses =
  'space-y-4 rounded-card border border-gray-200 bg-white p-6 shadow-card dark:border-gray-800 dark:bg-gray-900 dark:shadow-card-dark'

export default function HallOfShameManager({ seasons, punishments, media }: Props) {
  const router = useRouter()
  const supabase = createClient()
  const toast = useToast()

  const [season, setSeason] = useState(seasons[0])
  const saved = punishments.find((p) => p.season_year === season)?.punishment ?? ''
  // Null until edited, so switching season shows that season's saved text.
  const [draft, setDraft] = useState<string | null>(null)
  const [caption, setCaption] = useState('')
  const [youtubeUrl, setYoutubeUrl] = useState('')
  const [busy, setBusy] = useState(false)

  const seasonMedia = media.filter((m) => m.season_year === season)

  // Every write goes through here: one at a time, then re-read the page's data.
  const run = async (work: () => Promise<void>, success: string) => {
    setBusy(true)
    try {
      await work()
      router.refresh()
      toast.success(success)
    } catch (err) {
      // Supabase query errors are plain objects with a message, not Error instances.
      const message = (err as { message?: string } | null)?.message
      toast.error(message || 'Something went wrong.')
    } finally {
      setBusy(false)
    }
  }

  const savePunishment = (e: React.FormEvent) => {
    e.preventDefault()
    const text = (draft ?? saved).trim()
    run(async () => {
      // Clearing the box removes the punishment.
      const { error } = text
        ? await supabase.from('loser_punishments').upsert({ season_year: season, punishment: text })
        : await supabase.from('loser_punishments').delete().eq('season_year', season)
      if (error) throw error
      // The draft stays: clearing it would show the old text until the refresh arrives.
    }, `${season} punishment saved.`)
  }

  const addPhoto = (e: React.ChangeEvent<HTMLInputElement>) => {
    const input = e.target
    const file = input.files?.[0]
    if (!file) return
    run(async () => {
      let photo: Blob
      try {
        photo = await resizeToJpeg(file)
      } catch {
        throw new Error('That image format is not supported here. Try a JPEG or PNG.')
      }
      const path = `${season}/${crypto.randomUUID()}.jpg`
      const bucket = supabase.storage.from(SHAME_BUCKET)
      const { error: uploadError } = await bucket.upload(path, photo, {
        contentType: 'image/jpeg',
      })
      if (uploadError) throw uploadError
      const { error } = await supabase
        .from('shame_media')
        .insert({ season_year: season, storage_path: path, caption: caption.trim() || null })
      if (error) {
        // Don't leave a file that nothing points at.
        await bucket.remove([path])
        throw error
      }
      setCaption('')
    }, 'Photo added.').finally(() => {
      input.value = ''
    })
  }

  const addVideo = (e: React.FormEvent) => {
    e.preventDefault()
    const url = youtubeUrl.trim()
    // The link is shown publicly as typed, so require https as well as a video ID.
    if (!url.startsWith('https://') || !getYoutubeVideoId(url)) {
      toast.error('Enter a YouTube video link.')
      return
    }
    run(async () => {
      const { error } = await supabase
        .from('shame_media')
        .insert({ season_year: season, youtube_url: url, caption: caption.trim() || null })
      if (error) throw error
      setCaption('')
      setYoutubeUrl('')
    }, 'Video added.')
  }

  const remove = (item: ShameMedia) => {
    const kind = item.storage_path ? 'photo' : 'video'
    if (!window.confirm(`Delete this ${kind}? This cannot be undone.`)) return
    run(async () => {
      // File first: if the row went first and this failed, the file would stay public with
      // nothing left in the list to delete it from.
      if (item.storage_path) {
        const { error } = await supabase.storage.from(SHAME_BUCKET).remove([item.storage_path])
        if (error) throw error
      }
      const { error } = await supabase.from('shame_media').delete().eq('id', item.id)
      if (error) throw error
    }, `The ${kind} was deleted.`)
  }

  return (
    <div className="space-y-6">
      <label className="flex items-center gap-2 text-sm">
        Season
        <select
          value={season}
          onChange={(e) => {
            setSeason(Number(e.target.value))
            setDraft(null)
          }}
          className={`${inputClasses} !w-auto`}
        >
          {seasons.map((year) => (
            <option key={year} value={year}>
              {year}
            </option>
          ))}
        </select>
      </label>

      <form onSubmit={savePunishment} className={cardClasses}>
        <h2 className="text-xl font-semibold text-ink dark:text-gray-100">Punishment</h2>
        <textarea
          aria-label={`${season} punishment`}
          rows={3}
          maxLength={500}
          value={draft ?? saved}
          onChange={(e) => setDraft(e.target.value)}
          className={inputClasses}
        />
        <button type="submit" disabled={busy} className={buttonClasses}>
          Save punishment
        </button>
      </form>

      <div className={cardClasses}>
        <h2 className="text-xl font-semibold text-ink dark:text-gray-100">Photos and videos</h2>
        <p className="text-sm text-gray-600 dark:text-gray-400">
          These are public. Check that the people in them agree before adding them.
        </p>
        <label className="block text-sm font-medium">
          Caption (optional)
          <input
            type="text"
            maxLength={200}
            value={caption}
            onChange={(e) => setCaption(e.target.value)}
            className={`${inputClasses} mt-1`}
          />
        </label>
        <label className="block text-sm font-medium">
          Add a photo
          <input
            type="file"
            accept="image/*"
            disabled={busy}
            onChange={addPhoto}
            className="mt-1 block text-sm"
          />
        </label>
        <form onSubmit={addVideo} className="flex flex-col gap-2 sm:flex-row">
          <input
            type="url"
            aria-label="YouTube link"
            placeholder="https://youtube.com/watch?v=..."
            value={youtubeUrl}
            onChange={(e) => setYoutubeUrl(e.target.value)}
            className={inputClasses}
          />
          <button type="submit" disabled={busy} className={`${buttonClasses} shrink-0`}>
            Add video
          </button>
        </form>
        <ul className="divide-y divide-gray-100 text-sm dark:divide-gray-800">
          {seasonMedia.map((item) => (
            <li key={item.id} className="flex items-center justify-between gap-4 py-2">
              <span className="truncate">
                {item.storage_path ? 'Photo' : 'Video'}
                {item.caption ? ` · ${item.caption}` : ''}
              </span>
              <button
                type="button"
                disabled={busy}
                onClick={() => remove(item)}
                className={deleteClasses}
              >
                Delete
              </button>
            </li>
          ))}
          {seasonMedia.length === 0 && (
            <li className="py-2 text-gray-500 dark:text-gray-400">Nothing for {season} yet.</li>
          )}
        </ul>
      </div>
    </div>
  )
}
