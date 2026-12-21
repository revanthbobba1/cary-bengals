'use client'

import { useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import TeamLogo from '@/components/TeamLogo'
import { focusRingClasses } from '@/lib/focusRing'
import type { OwnerRecap as Recap } from '@/lib/season/wrapped'

// Plain data only: this is a client component, so the server passes names instead of team rows.
export interface RecapView {
  recap: Recap
  teamName: string
  ownerName: string
  logo: string | null
}

interface Card {
  title: string
  big: string
  note: string
}

const SWIPE_PX = 60

function cardsFor(recap: Recap, oppName: (id: string) => string): Card[] {
  const cards: Card[] = []
  if (recap.bestWeek) {
    const w = recap.bestWeek
    cards.push({
      title: 'Best week',
      big: w.score.toFixed(2),
      note: `Week ${w.week} against ${oppName(w.oppId)}`,
    })
  }
  if (recap.worstBench) {
    const w = recap.worstBench
    cards.push({
      title: 'Worst benching',
      big: `${w.left.toFixed(2)} left on the bench`,
      note: `Week ${w.week}: scored ${w.actual.toFixed(2)} of a possible ${w.best.toFixed(2)}`,
    })
  }
  cards.push(
    recap.nemesis
      ? {
          title: 'Nemesis',
          big: oppName(recap.nemesis.oppId),
          note: `Beat you ${recap.nemesis.losses} ${recap.nemesis.losses === 1 ? 'time' : 'times'} this season`,
        }
      : { title: 'Nemesis', big: 'None', note: 'Nobody beat you more than once' }
  )
  if (recap.luck !== null) {
    cards.push({
      title: 'Luck rating',
      big: `${recap.luck > 0 ? '+' : ''}${recap.luck.toFixed(1)} wins`,
      note:
        recap.luck > 0.5
          ? 'More wins than your scores earned'
          : recap.luck < -0.5
            ? 'Fewer wins than your scores earned'
            : 'Right about what your scores earned',
    })
  }
  return cards
}

export default function OwnerRecap({
  season,
  views,
  teamNames,
}: {
  season: number
  views: RecapView[]
  // Team id -> name, for opponents.
  teamNames: Record<string, string>
}) {
  const [index, setIndex] = useState(0)
  const [card, setCard] = useState(0)
  const [direction, setDirection] = useState(1)
  const view = views[index] ?? views[0]
  if (!view) return null
  const cards = cardsFor(view.recap, (id) => teamNames[id] ?? 'Unknown team')

  const go = (delta: number) => {
    const next = card + delta
    if (next < 0 || next >= cards.length) return
    setDirection(delta)
    setCard(next)
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-lg font-semibold text-ink dark:text-gray-100">Your {season} recap</h3>
        <label className="flex items-center gap-2 text-sm text-gray-600 dark:text-gray-400">
          Owner
          <select
            value={index}
            onChange={(e) => {
              setIndex(Number(e.target.value))
              setCard(0)
            }}
            className={`rounded border border-gray-300 bg-white px-2 py-1 text-ink dark:border-gray-700 dark:bg-gray-900 dark:text-gray-100 ${focusRingClasses}`}
          >
            {views.map((v, i) => (
              <option key={v.recap.teamId} value={i}>
                {v.ownerName}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="overflow-hidden rounded-lg border border-primary-500/40 bg-primary-500/5">
        <AnimatePresence mode="wait" initial={false} custom={direction}>
          <motion.div
            key={`${view.recap.teamId}-${card}`}
            custom={direction}
            initial={{ opacity: 0, x: direction * 60 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: direction * -60 }}
            transition={{ duration: 0.15 }}
            drag="x"
            dragConstraints={{ left: 0, right: 0 }}
            dragElastic={0.4}
            onDragEnd={(_, info) => {
              if (info.offset.x < -SWIPE_PX) go(1)
              else if (info.offset.x > SWIPE_PX) go(-1)
            }}
            className="min-h-[11rem] cursor-grab touch-pan-y space-y-2 p-5 active:cursor-grabbing"
          >
            <p className="flex items-center gap-2 text-sm text-gray-500">
              <TeamLogo src={view.logo} />
              <span>
                {view.teamName} · {view.ownerName}
              </span>
            </p>
            <p className="text-xs font-semibold uppercase tracking-wide text-primary-600 dark:text-primary-400">
              {cards[card].title}
            </p>
            <p className="text-3xl font-extrabold text-ink dark:text-gray-100">{cards[card].big}</p>
            <p className="text-gray-600 dark:text-gray-400">{cards[card].note}</p>
          </motion.div>
        </AnimatePresence>
      </div>

      <div className="flex items-center justify-between text-sm">
        <button
          type="button"
          onClick={() => go(-1)}
          disabled={card === 0}
          className={`rounded px-2 py-1 text-primary-600 disabled:opacity-40 dark:text-primary-400 ${focusRingClasses}`}
        >
          ← Previous
        </button>
        <span className="text-gray-500" aria-live="polite">
          {card + 1} of {cards.length}
        </span>
        <button
          type="button"
          onClick={() => go(1)}
          disabled={card === cards.length - 1}
          className={`rounded px-2 py-1 text-primary-600 disabled:opacity-40 dark:text-primary-400 ${focusRingClasses}`}
        >
          Next →
        </button>
      </div>
    </div>
  )
}
