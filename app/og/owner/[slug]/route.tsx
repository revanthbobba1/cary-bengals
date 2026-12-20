import { formatRecord } from '@/components/history/OwnersTable'
import { members } from '@/data/members'
import { loadHistoryBase, summarizeOwners } from '@/lib/history/historyData'
import { latestLogo, loadLogo, Logo, ogCard } from '@/lib/og/card'

export const dynamic = 'force-dynamic'

export async function GET(_request: Request, { params }: { params: { slug: string } }) {
  const base = await loadHistoryBase()
  // Null means the database read failed, not that the owner is missing.
  if (!base) return new Response('Unavailable', { status: 503 })
  const owner = summarizeOwners(base).find((o) => o.slug === params.slug)
  if (!owner || base.formerOwnerIds.includes(owner.ownerId)) {
    return new Response('Not found', { status: 404 })
  }
  const logo = await loadLogo(latestLogo(base.teamsById, owner.ownerId))
  const stats = [
    ['Record', formatRecord(owner.wins, owner.losses, owner.ties)],
    ['Win rate', `${(owner.winPct * 100).toFixed(1)}%`],
    ['Titles', String(owner.titles.length)],
    ['Playoffs', `${owner.playoffAppearances} of ${owner.seasons}`],
  ]

  return ogCard(
    'All-time record',
    members.find((m) => m.slug === owner.slug)?.name ?? owner.name,
    <div style={{ display: 'flex', alignItems: 'center', flex: 1 }}>
      <Logo src={logo} size={180} />
      {stats.map(([label, value]) => (
        <div key={label} style={{ display: 'flex', flexDirection: 'column', marginLeft: 48 }}>
          <div style={{ display: 'flex', fontSize: 26, color: '#9ca3af' }}>{label}</div>
          <div style={{ display: 'flex', fontSize: 56 }}>{value}</div>
        </div>
      ))}
    </div>
  )
}
