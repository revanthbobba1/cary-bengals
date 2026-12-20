import PageHeader from '@/components/PageHeader'
import { members } from '@/data/members'
import MemberLayout from '@/layouts/MemberLayout'
import { genPageMetadata } from 'app/seo'
import { createPublicClient } from '@/lib/supabase/public'
import siteMetadata from '@/data/siteMetadata'
import type { RosterPlayer } from '@/lib/types/roster'
import { normalizeName, teamLogoOrAvatar } from '@/lib/memberAvatar'
import { loadHistoryBase, summarizeOwners } from '@/lib/history/historyData'
import { rivalSlugs } from '@/lib/history/rivalry'

export const metadata = genPageMetadata({ title: 'League Members' })

// Rendered on every request, like /poll and /admin: rosters, team names, and records change when
// the commissioner runs an ESPN refresh, and a prerendered copy stayed stale on Netlify even after
// revalidatePath() ran. The two small Supabase queries per visit are cheap at this league's size.
export const dynamic = 'force-dynamic'

export default async function Page() {
  // Started up front so it runs alongside the team and roster queries below.
  const historyPromise = loadHistoryBase()
  const teamByOwner = new Map<string, { id: string; name: string; logo: string | null }>()
  const rosterByTeamId = new Map<string, RosterPlayer[]>()
  const currentSeason = siteMetadata.currentSeason

  if (
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
    !process.env.NEXT_PUBLIC_SUPABASE_URL.includes('your-project-ref')
  ) {
    const supabase = createPublicClient()
    const { data: teams, error } = await supabase
      .from('teams')
      .select('id, name, owner_name, espn_logo_url')
      .eq('season_year', currentSeason)

    if (error) {
      console.error('Failed to load teams for League Members:', error)
    } else {
      for (const team of teams ?? []) {
        const owner = normalizeName(team.owner_name)
        if (owner && !teamByOwner.has(owner)) {
          teamByOwner.set(owner, {
            id: team.id,
            name: team.name,
            logo: teamLogoOrAvatar(team.espn_logo_url, team.owner_name),
          })
        }
      }

      const teamIds = (teams ?? []).map((team) => team.id)
      if (teamIds.length > 0) {
        // Starters first within each team, matching the grouping RosterModal itself renders.
        // sort_order (not player_name) preserves ESPN's own roster-entry order, which
        // RosterModal needs as the tiebreaker for its own slot/position-based ordering.
        const { data: rosterRows, error: rosterError } = await supabase
          .from('team_rosters')
          .select('*')
          .in('team_id', teamIds)
          .order('is_starter', { ascending: false })
          .order('sort_order')

        if (rosterError) console.error('Failed to load rosters for League Members:', rosterError)

        for (const row of (rosterRows as RosterPlayer[] | null) ?? []) {
          const players = rosterByTeamId.get(row.team_id) ?? []
          players.push(row)
          rosterByTeamId.set(row.team_id, players)
        }
      }
    }
  }

  // Finals results come from the same inferred brackets as /history; a load failure just leaves
  // the cards without a trophy line.
  const history = await historyPromise
  const trophiesBySlug = new Map(
    (history ? summarizeOwners(history) : []).map((owner) => [owner.slug, owner])
  )

  const ownerPages = new Set(history ? Object.values(rivalSlugs(history)) : [])

  return (
    <>
      <PageHeader title="League Members" subtitle="Meet the owners" />
      <div className="grid grid-cols-1 gap-x-8 gap-y-12 sm:grid-cols-2 lg:grid-cols-3">
        {members.map((member) => {
          const teamInfo = teamByOwner.get(normalizeName(member.name.split(' ')[0]))
          return (
            <div key={member.slug} className="flex flex-col items-center">
              <MemberLayout
                content={member}
                team={teamInfo?.name}
                teamLogo={teamInfo?.logo}
                roster={teamInfo ? rosterByTeamId.get(teamInfo.id) : undefined}
                titles={trophiesBySlug.get(member.slug)?.titles}
                runnerUps={trophiesBySlug.get(member.slug)?.runnerUps}
                hasOwnerPage={ownerPages.has(member.slug)}
              />
            </div>
          )
        })}
      </div>
    </>
  )
}
