export const SHAME_BUCKET = 'shame-photos'

export interface LoserPunishment {
  season_year: number
  punishment: string
}

// Exactly one of storage_path (a photo) and youtube_url (a video) is set.
export interface ShameMedia {
  id: string
  season_year: number
  storage_path: string | null
  youtube_url: string | null
  caption: string | null
}
