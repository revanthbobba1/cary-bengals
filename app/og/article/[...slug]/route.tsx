import { ogCard } from '@/lib/og/card'
import { getArticleBySlug } from '@/lib/supabase/articles'

export const dynamic = 'force-dynamic'

const MAX_MATCHUPS = 6

export async function GET(_request: Request, { params }: { params: { slug: string[] } }) {
  const article = await getArticleBySlug(params.slug.map(decodeURIComponent).join('/'))
  if (!article) return new Response('Not found', { status: 404 })

  return ogCard(
    `${article.season_year} · Week ${article.week_number} ${article.kind}`,
    article.title,
    article.matchups.slice(0, MAX_MATCHUPS).map((matchup) => {
      const scored = matchup.away_score !== null && matchup.home_score !== null
      // One line each: a wrapped name would push the last rows into the footer.
      const name = {
        display: 'block',
        width: 440,
        whiteSpace: 'nowrap',
        overflow: 'hidden',
        textOverflow: 'ellipsis',
      } as const
      return (
        <div key={matchup.id} style={{ display: 'flex', fontSize: 28, marginBottom: 6 }}>
          <div style={name}>{matchup.away_team_name}</div>
          <div style={{ display: 'flex', width: 192, justifyContent: 'center', color: '#f97316' }}>
            {scored ? `${matchup.away_score} – ${matchup.home_score}` : 'vs'}
          </div>
          <div style={name}>{matchup.home_team_name}</div>
        </div>
      )
    })
  )
}
