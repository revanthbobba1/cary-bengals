/* eslint-disable @next/next/no-img-element -- Supabase and YouTube images, shown as they are. */
import Link from '@/components/Link'
import TeamLogo from '@/components/TeamLogo'
import { focusRingClasses } from '@/lib/focusRing'
import { getYoutubeThumbnailUrl, getYoutubeVideoId } from '@/lib/youtube'
import type { HistoryBase } from '@/lib/history/historyData'
import type { ShameData } from '@/lib/supabase/shame'

// Every season that has a Loser or something recorded about one, newest first.
export default function HallOfShame({
  base,
  shame,
  unfinished,
}: {
  base: HistoryBase
  shame: ShameData | null
  // Unfinished seasons whose Loser is already settled (base only covers finished seasons).
  unfinished: { season: number; loserId: string }[]
}) {
  const loserIdFor = (season: number) =>
    unfinished.find((u) => u.season === season)?.loserId ?? base.results[season]?.loser?.loserId
  const seasons = [
    ...new Set([
      ...unfinished.map((u) => u.season),
      ...base.seasons.filter((year) => base.results[year]?.loser),
      ...(shame?.punishments.map((p) => p.season_year) ?? []),
      ...(shame?.media.map((m) => m.season_year) ?? []),
    ]),
  ].sort((a, b) => b - a)

  return (
    <div className="space-y-4">
      {!shame && (
        <p className="text-sm text-gray-600 dark:text-gray-400">
          Punishments and photos couldn&apos;t be loaded right now.
        </p>
      )}
      {seasons.map((season) => {
        const loserId = loserIdFor(season)
        const team = loserId ? base.teamsById[loserId] : undefined
        const punishment = shame?.punishments.find((p) => p.season_year === season)?.punishment
        const media = shame?.media.filter((m) => m.season_year === season) ?? []
        return (
          <section
            key={season}
            className="rounded-card border border-gray-200 bg-white p-5 shadow-card dark:border-gray-800 dark:bg-gray-900 dark:shadow-card-dark"
          >
            <p className="text-xs font-semibold uppercase tracking-wide text-red-700 dark:text-red-400">
              {season} Loser
            </p>
            {team ? (
              <p className="flex items-center gap-2 text-lg font-semibold text-ink dark:text-gray-100">
                <TeamLogo src={team.logo} />
                {team.owner_name}
                <span className="text-sm font-normal text-gray-500 dark:text-gray-400">
                  {team.name}
                </span>
              </p>
            ) : (
              <p className="text-sm text-gray-500 dark:text-gray-400">Loser not recorded.</p>
            )}
            {punishment && <p className="mt-2 text-ink dark:text-gray-100">{punishment}</p>}
            {media.length > 0 && (
              <ul className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
                {media.map((item) => {
                  const videoId = getYoutubeVideoId(item.youtube_url)
                  const href = item.photoUrl ?? item.youtube_url!
                  const thumbnail =
                    item.photoUrl ?? (videoId ? getYoutubeThumbnailUrl(videoId) : null)
                  const label = item.caption ?? `${season} ${item.photoUrl ? 'photo' : 'video'}`
                  return (
                    <li key={item.id}>
                      <a
                        href={href}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={`block rounded ${focusRingClasses}`}
                      >
                        {thumbnail && (
                          <img
                            src={thumbnail}
                            alt={label}
                            loading="lazy"
                            className="aspect-square w-full rounded object-cover"
                          />
                        )}
                        <span className="mt-1 block text-xs text-gray-600 dark:text-gray-400">
                          {!item.photoUrl && '▶ '}
                          {label}
                        </span>
                      </a>
                    </li>
                  )
                })}
              </ul>
            )}
            {loserId && (
              <Link
                href={`/schedule?season=${season}&week=15`}
                className={`mt-3 inline-block rounded text-sm font-medium text-primary-500 hover:text-primary-600 ${focusRingClasses}`}
              >
                See the consolation bracket →
              </Link>
            )}
          </section>
        )
      })}
    </div>
  )
}
