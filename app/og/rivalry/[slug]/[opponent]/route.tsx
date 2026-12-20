import { formatRecord } from '@/components/history/OwnersTable'
import { members } from '@/data/members'
import { loadHistoryBase, summarizeOwners } from '@/lib/history/historyData'
import { loadMeetings, rivalSlugs, summarizeRivalry } from '@/lib/history/rivalry'
import { loadLogo, Logo, ogCard } from '@/lib/og/card'

export const dynamic = 'force-dynamic'

export async function GET(
  _request: Request,
  { params }: { params: { slug: string; opponent: string } }
) {
  const base = await loadHistoryBase()
  if (!base) return new Response('Not found', { status: 404 })
  const slugs = rivalSlugs(base)
  const owners = summarizeOwners(base).filter((o) => slugs[o.ownerId])
  const owner = owners.find((o) => o.slug === params.slug)
  const opponent = owners.find((o) => o.slug === params.opponent)
  if (!owner || !opponent || owner === opponent) return new Response('Not found', { status: 404 })

  const meetings = await loadMeetings(owner.ownerId, opponent.ownerId)
  if (!meetings) return new Response('Unavailable', { status: 503 })
  const { wins, losses, ties } = summarizeRivalry(meetings)

  const sides = await Promise.all(
    [owner, opponent].map(async (side) => {
      const latest = base.teamSeasons
        .filter((row) => row.owner_id === side.ownerId)
        .sort((a, b) => b.season_year - a.season_year)[0]
      return {
        name: members.find((m) => m.slug === side.slug)?.name ?? side.name,
        logo: await loadLogo(base.teamsById[latest.team_id]?.logo ?? null),
      }
    })
  )

  return ogCard(
    'Rivalry',
    `${sides[0].name} vs ${sides[1].name}`,
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', flex: 1 }}>
      <Logo src={sides[0].logo} size={180} />
      <div
        style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', margin: '0 80px' }}
      >
        <div style={{ display: 'flex', fontSize: 120 }}>{formatRecord(wins, losses, ties)}</div>
        <div style={{ display: 'flex', fontSize: 28, color: '#9ca3af' }}>
          {meetings.length} meetings
        </div>
      </div>
      <Logo src={sides[1].logo} size={180} />
    </div>
  )
}
