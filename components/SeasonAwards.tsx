import { createClient } from '@/lib/supabase/server'
import { isAdmin } from '@/lib/supabase/roles'
import siteMetadata from '@/data/siteMetadata'
import { formatDeadline } from '@/lib/formatDeadline'
import { ballotPhase } from '@/lib/awards/ballot'
import AwardsVoteForm from '@/components/AwardsVoteForm'
import type { SeasonAwardBallot, SeasonAwardCategory } from '@/lib/types/awards'

const cardClasses =
  'space-y-4 rounded-card border border-gray-200 bg-white p-6 shadow-card dark:border-gray-800 dark:bg-gray-900 dark:shadow-card-dark'

function Card({ children }: { children: React.ReactNode }) {
  return (
    <section aria-labelledby="season-awards-heading" className={`mb-8 ${cardClasses}`}>
      <h2
        id="season-awards-heading"
        className="text-xl font-bold tracking-tight text-ink dark:text-gray-100"
      >
        {siteMetadata.currentSeason} Season Awards
      </h2>
      {children}
    </section>
  )
}

/**
 * The end-of-season awards on /poll: the voting form for league members while the ballot is open,
 * the winners (public) once the commissioner reveals them, and nothing at all when there is no
 * ballot. Members already come here, so this avoids a new route (docs/END_OF_SEASON_PLAN.md 3.1).
 */
export default async function SeasonAwards() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  if (!url || url.includes('your-project-ref')) return null

  const supabase = createClient()
  const season = siteMetadata.currentSeason
  const { data: ballotRow } = await supabase
    .from('season_award_ballots')
    .select('*')
    .eq('season_year', season)
    .maybeSingle()
  const ballot = ballotRow as SeasonAwardBallot | null
  if (!ballot) return null

  const phase = ballotPhase(ballot, new Date())
  if (phase === 'upcoming') return null

  const { data: categoryRows } = await supabase
    .from('season_award_categories')
    .select('*')
    .eq('ballot_id', ballot.id)
  const categories = ((categoryRows ?? []) as SeasonAwardCategory[]).sort(
    (a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name)
  )
  if (categories.length === 0) return null

  const { data: teamRows } = await supabase
    .from('teams')
    .select('id, name, owner_name')
    .eq('season_year', season)
    .order('name')
  const teams = teamRows ?? []

  if (phase === 'revealed') {
    const { data: resultRows } = await supabase
      .from('season_award_results')
      .select('category_id, team_id, vote_count')
      .in(
        'category_id',
        categories.map((c) => c.id)
      )
    const results = resultRows ?? []
    const teamById = new Map(teams.map((t) => [t.id, t]))
    return (
      <Card>
        <dl className="grid gap-4 sm:grid-cols-2">
          {categories.map((c) => {
            const winners = results.filter((r) => r.category_id === c.id)
            return (
              <div key={c.id}>
                <dt className="text-sm font-medium text-gray-500 dark:text-gray-400">{c.name}</dt>
                <dd className="font-semibold text-ink dark:text-gray-100">
                  {winners.length === 0
                    ? 'No votes'
                    : winners
                        .map((w) => teamById.get(w.team_id)?.name ?? 'Unknown team')
                        .join(' · ')}
                </dd>
              </div>
            )
          })}
        </dl>
      </Card>
    )
  }

  if (phase === 'closed') {
    return (
      <Card>
        <p className="text-sm text-gray-600 dark:text-gray-400">
          Voting closed {formatDeadline(ballot.closes_at)}. The commissioner will reveal the winners
          soon.
        </p>
      </Card>
    )
  }

  // Open: only league members can vote (RLS enforces it too).
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user || !isAdmin(user)) {
    return (
      <Card>
        <p className="text-sm text-gray-600 dark:text-gray-400">
          Voting is open until {formatDeadline(ballot.closes_at)}. League members can{' '}
          <a href={`/login?redirectTo=/poll`} className="font-medium text-primary-500 underline">
            log in
          </a>{' '}
          to vote.
        </p>
      </Card>
    )
  }

  const { data: voteRows } = await supabase
    .from('season_award_votes')
    .select('category_id, team_id')
    .eq('user_id', user.id)
  const savedVotes = Object.fromEntries((voteRows ?? []).map((v) => [v.category_id, v.team_id]))

  return (
    <Card>
      <AwardsVoteForm
        userId={user.id}
        closesAt={ballot.closes_at}
        categories={categories.map((c) => ({
          id: c.id,
          name: c.name,
          description: c.description,
        }))}
        teams={teams}
        savedVotes={savedVotes}
      />
    </Card>
  )
}
