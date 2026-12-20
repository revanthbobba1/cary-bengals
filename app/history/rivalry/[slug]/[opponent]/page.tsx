import Link from 'next/link'
import { notFound } from 'next/navigation'
import { genPageMetadata } from 'app/seo'
import TeamLogo from '@/components/TeamLogo'
import { formatRecord } from '@/components/history/OwnersTable'
import { members } from '@/data/members'
import { loadHistoryBase, summarizeOwners } from '@/lib/history/historyData'
import {
  loadMeetings,
  loadRivalryArticles,
  rivalryHref,
  summarizeRivalry,
  type Meeting,
} from '@/lib/history/rivalry'
import { ogImagePath } from '@/lib/og/card'

export const dynamic = 'force-dynamic'

interface Params {
  slug: string
  opponent: string
}

const displayName = (slug: string, fallback: string) =>
  members.find((m) => m.slug === slug)?.name ?? fallback

export function generateMetadata({ params }: { params: Params }) {
  const name = (slug: string) => displayName(slug, slug)
  return genPageMetadata({
    title: `${name(params.slug)} vs ${name(params.opponent)}`,
    image: ogImagePath('rivalry', params.slug, params.opponent),
  })
}

export default async function Page({ params }: { params: Params }) {
  const base = await loadHistoryBase()
  if (!base) notFound()
  const owners = summarizeOwners(base).filter((o) => !base.formerOwnerIds.includes(o.ownerId))
  const owner = owners.find((o) => o.slug === params.slug)
  const opponent = owners.find((o) => o.slug === params.opponent)
  if (!owner || !opponent || owner.ownerId === opponent.ownerId) notFound()

  const [meetings, articles] = await Promise.all([
    loadMeetings(base, owner.ownerId, opponent.ownerId),
    loadRivalryArticles(base.teamsById, owner.ownerId, opponent.ownerId),
  ])
  const name = displayName(owner.slug, owner.name)
  const oppName = displayName(opponent.slug, opponent.name)

  const summary = summarizeRivalry(meetings ?? [])
  const { wins, losses, ties } = summary
  const leader = wins > losses ? name : losses > wins ? oppName : null
  const holder = summary.lastDecided ? (summary.lastDecided.result === 'W' ? name : oppName) : null
  const streak = summary.currentStreak
  const postseason = (meetings ?? []).filter((game) => game.is_playoffs)

  return (
    <div className="container space-y-10 py-12">
      <div className="space-y-2">
        <Link href="/history?tab=owners" className="text-sm text-gray-500 hover:underline">
          ← All-time
        </Link>
        <h1 className="text-3xl font-extrabold tracking-tight text-ink dark:text-gray-100 sm:text-4xl md:text-5xl">
          {name} vs {oppName}
        </h1>
        <p className="text-gray-600 dark:text-gray-400">
          Every meeting, including this season&apos;s finished games.{' '}
          <Link href={rivalryHref(opponent.slug, owner.slug)} className="hover:underline">
            View from {oppName}&apos;s side
          </Link>
        </p>
      </div>

      {meetings === null ? (
        <p>The rivalry could not be loaded.</p>
      ) : meetings.length === 0 ? (
        <p className="text-gray-600 dark:text-gray-400">These two haven&apos;t met yet.</p>
      ) : (
        <>
          <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Stat
              label="Series"
              value={formatRecord(wins, losses, ties)}
              detail={leader ? `${leader} leads` : 'All square'}
            />
            <Stat
              label="Bragging rights"
              value={holder ?? 'Nobody'}
              detail={
                summary.lastDecided
                  ? `Won in ${summary.lastDecided.season_year}, week ${summary.lastDecided.week_number}`
                  : 'No winner yet'
              }
            />
            <Stat
              label="Current streak"
              value={streak ? `${streak.length} in a row` : 'None'}
              detail={
                streak
                  ? `${streak.result === 'W' ? name : oppName} · longest: ${name} ${summary.longestWinStreak}, ${oppName} ${summary.longestLossStreak}`
                  : 'The last meeting was a tie'
              }
            />
            <Stat
              label="Average score"
              value={
                summary.singleWeekGames > 0
                  ? `${(summary.pointsFor / summary.singleWeekGames).toFixed(1)} – ${(summary.pointsAgainst / summary.singleWeekGames).toFixed(1)}`
                  : '–'
              }
              detail={`${meetings.length} ${meetings.length === 1 ? 'meeting' : 'meetings'}, ${postseason.length} in the postseason`}
            />
          </dl>

          <section>
            <h2 className="pb-3 text-xl font-bold text-ink dark:text-gray-100">Highlights</h2>
            <dl className="grid gap-3 sm:grid-cols-3">
              <Highlight label={`${name}'s biggest win`} game={summary.biggestWin} />
              <Highlight label={`${oppName}'s biggest win`} game={summary.biggestLoss} />
              <Highlight label="Closest game" game={summary.closest} />
            </dl>
          </section>

          <section>
            <h2 className="pb-3 text-xl font-bold text-ink dark:text-gray-100">All meetings</h2>
            <p className="pb-3 text-sm text-gray-500">
              Scores are listed {name} first. Postseason games include consolation games.
            </p>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[560px] text-left text-sm">
                <thead className="text-xs uppercase text-gray-500">
                  <tr>
                    <th className="py-2 pr-2">Week</th>
                    <th className="py-2 pr-2">{name}</th>
                    <th className="py-2 pr-2 text-center">Score</th>
                    <th className="py-2">{oppName}</th>
                  </tr>
                </thead>
                <tbody>
                  {[...meetings].reverse().map((game) => (
                    <tr
                      key={`${game.season_year}-${game.week_number}`}
                      className="border-t border-gray-200 dark:border-gray-800"
                    >
                      <td className="py-2 pr-2 tabular-nums">
                        <Link
                          href={`/schedule?season=${game.season_year}&week=${game.week_number}`}
                          className="hover:underline"
                        >
                          {game.season_year} · {game.week_number}
                        </Link>
                        {game.is_playoffs && (
                          <span className="ml-2 text-xs text-primary-500">Postseason</span>
                        )}
                      </td>
                      <td className={`py-2 pr-2 ${game.result === 'W' ? 'font-semibold' : ''}`}>
                        <span className="inline-flex items-center gap-2">
                          <TeamLogo src={base.teamsById[game.team_id]?.logo ?? null} />
                          {game.team_name}
                        </span>
                      </td>
                      <td className="py-2 pr-2 text-center tabular-nums">
                        {game.pf.toFixed(2)} – {game.pa.toFixed(2)}
                      </td>
                      <td className={`py-2 ${game.result === 'L' ? 'font-semibold' : ''}`}>
                        <span className="inline-flex items-center gap-2">
                          <TeamLogo src={base.teamsById[game.opp_team_id]?.logo ?? null} />
                          {game.opp_team_name}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}

      {articles.length > 0 && (
        <section>
          <h2 className="pb-3 text-xl font-bold text-ink dark:text-gray-100">In the articles</h2>
          <ul className="space-y-1 text-sm">
            {articles.map((article) => (
              <li key={article.slug}>
                <Link href={`/articles/${article.slug}`} className="hover:underline">
                  {article.title}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}

function Stat({ label, value, detail }: { label: string; value: string; detail: string }) {
  return (
    <div className="rounded-card border border-gray-200 bg-white p-4 shadow-card dark:border-gray-800 dark:bg-gray-900 dark:shadow-card-dark">
      <dt className="text-xs font-semibold uppercase tracking-wide text-gray-500">{label}</dt>
      <dd className="text-2xl font-bold tabular-nums text-ink dark:text-gray-100">{value}</dd>
      <dd className="text-sm text-gray-500">{detail}</dd>
    </div>
  )
}

function Highlight({ label, game }: { label: string; game: Meeting | null }) {
  return (
    <Stat
      label={label}
      value={game ? `${game.pf.toFixed(2)} – ${game.pa.toFixed(2)}` : '–'}
      detail={
        game ? `${game.season_year}, week ${game.week_number}` : 'No single-week game to show'
      }
    />
  )
}
