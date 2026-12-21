export interface SeasonAwardBallot {
  id: string
  season_year: number
  opens_at: string
  closes_at: string
  results_revealed_at: string | null
  reminder_hours_before: number
  reminder_sent_at: string | null
}

export interface SeasonAwardCategory {
  id: string
  ballot_id: string
  name: string
  description: string | null
  sort_order: number
}

// One row per winning team; a tie leaves several rows for the same category.
export interface SeasonAwardResult {
  category_id: string
  team_id: string
  vote_count: number
}

// From get_season_award_voter_status: who has voted, never for whom.
export interface SeasonAwardVoterStatus {
  user_id: string
  email: string
  full_name: string | null
  votes_cast: number
  category_count: number
}
