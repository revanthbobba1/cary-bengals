import Link from 'next/link'
import TeamLogo from '@/components/TeamLogo'
import type { HistoryBase } from '@/lib/history/historyData'
import OwnerRecap from '@/components/history/OwnerRecap'
import type { Wrapped } from '@/lib/season/wrapped'

interface Tile {
  label: string
  teams: string[]
  detail: string
  href?: string
}

function Team({ id, teams }: { id: string; teams: HistoryBase['teamsById'] }) {
  const team = teams[id]
  if (!team) return <span>Unknown team</span>
  return (
    <span className="inline-flex items-center gap-2">
      <TeamLogo src={team.logo} />
      <span>{team.name}</span>
    </span>
  )
}

export default function SeasonWrapped({
  wrapped,
  teams,
}: {
  wrapped: Wrapped
  teams: HistoryBase['teamsById']
}) {
  const { season } = wrapped
  const name = (id: string) => teams[id]?.name ?? 'Unknown team'
  const gameHref = (week: number) => `/schedule?season=${season}&week=${week}`
  const tiles: Tile[] = []

  if (wrapped.highScore) {
    const s = wrapped.highScore
    tiles.push({
      label: 'Highest score',
      teams: [s.teamId],
      detail: `${s.score.toFixed(2)} against ${name(s.oppId)}, week ${s.week}`,
      href: gameHref(s.week),
    })
  }
  if (wrapped.lowScore) {
    const s = wrapped.lowScore
    tiles.push({
      label: 'Lowest score',
      teams: [s.teamId],
      detail: `${s.score.toFixed(2)} against ${name(s.oppId)}, week ${s.week}`,
      href: gameHref(s.week),
    })
  }
  if (wrapped.blowout) {
    const g = wrapped.blowout
    tiles.push({
      label: 'Biggest blowout',
      teams: [g.winnerId],
      detail: `Beat ${name(g.loserId)} ${g.winnerScore.toFixed(2)} to ${g.loserScore.toFixed(2)}, week ${g.week}`,
      href: gameHref(g.week),
    })
  }
  if (wrapped.closest) {
    const g = wrapped.closest
    tiles.push({
      label: 'Closest game',
      teams: [g.winnerId],
      detail: `Beat ${name(g.loserId)} ${g.winnerScore.toFixed(2)} to ${g.loserScore.toFixed(2)}, week ${g.week}`,
      href: gameHref(g.week),
    })
  }
  if (wrapped.luckiest) {
    tiles.push({
      label: 'Luckiest',
      teams: [wrapped.luckiest.teamId],
      detail: `${Math.abs(wrapped.luckiest.luck).toFixed(1)} ${
        wrapped.luckiest.luck < 0 ? 'fewer' : 'more'
      } wins than their scores earned`,
    })
  }
  if (wrapped.unluckiest) {
    tiles.push({
      label: 'Unluckiest',
      teams: [wrapped.unluckiest.teamId],
      detail: `${Math.abs(wrapped.unluckiest.luck).toFixed(1)} ${
        wrapped.unluckiest.luck < 0 ? 'fewer' : 'more'
      } wins than their scores earned`,
    })
  }
  if (wrapped.biggestBid) {
    const b = wrapped.biggestBid
    tiles.push({
      label: 'Biggest waiver bid',
      teams: [b.teamId],
      detail: `$${b.bid} on ${b.playerName ?? 'a player'}`,
    })
  }
  if (wrapped.mostTrades) {
    tiles.push({
      label: 'Most active trader',
      teams: wrapped.mostTrades.teamIds,
      detail: `${wrapped.mostTrades.trades} ${wrapped.mostTrades.trades === 1 ? 'trade' : 'trades'}`,
    })
  }

  const { final, championId, runnerUpId } = wrapped.bracket
  const winnerScore = final.winnerTeamId === final.homeTeamId ? final.homeScore : final.awayScore
  const loserScore = final.winnerTeamId === final.homeTeamId ? final.awayScore : final.homeScore

  return (
    <section className="space-y-4">
      <h2 className="text-xl font-bold text-ink dark:text-gray-100">{season} wrapped</h2>
      <p className="text-gray-600 dark:text-gray-400">
        <span className="font-semibold text-ink dark:text-gray-100">
          <Team id={championId} teams={teams} />
        </span>{' '}
        won the title, beating {name(runnerUpId)} {winnerScore.toFixed(2)} to{' '}
        {loserScore.toFixed(2)}.
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        {tiles.map((tile) => (
          <div
            key={tile.label}
            className="rounded border border-gray-200 p-3 text-sm dark:border-gray-700"
          >
            <p className="pb-1 text-xs uppercase tracking-wide text-gray-500">{tile.label}</p>
            <p className="font-semibold text-ink dark:text-gray-100">
              {tile.teams.map((id, i) => (
                <span key={id}>
                  {i > 0 && ', '}
                  <Team id={id} teams={teams} />
                </span>
              ))}
            </p>
            <p className="text-gray-600 dark:text-gray-400">
              {tile.href ? (
                <Link href={tile.href} className="hover:underline">
                  {tile.detail}
                </Link>
              ) : (
                tile.detail
              )}
            </p>
          </div>
        ))}
      </div>
      {wrapped.recaps.length > 0 && (
        <OwnerRecap
          season={season}
          teamNames={Object.fromEntries(Object.values(teams).map((t) => [t.id, t.name]))}
          views={wrapped.recaps.map((recap) => ({
            recap,
            teamName: teams[recap.teamId]?.name ?? 'Unknown team',
            ownerName: teams[recap.teamId]?.owner_name ?? '',
            logo: teams[recap.teamId]?.logo ?? null,
          }))}
        />
      )}
      <p className="text-xs text-gray-500">
        Luck compares each team&apos;s regular-season wins with the wins its scores would have
        earned against every other team each week.
        {season < 2021 && ' Playoff games are left out of the score highlights for this season.'}
      </p>
    </section>
  )
}
