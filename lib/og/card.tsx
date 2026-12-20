// Share preview images (issue #225). Satori, which draws them, only supports flexbox: every
// element with more than one child needs `display: 'flex'`.

import { ImageResponse } from 'next/server'
import siteMetadata from '@/data/siteMetadata'
import type { TeamInfo } from '@/lib/history/historyData'

export const OG_SIZE = { width: 1200, height: 630 }

const MAX_LOGO_BYTES = 1_000_000
const LOGO_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/svg+xml']

// ImageResponse defaults to caching for a year, which would freeze scores and records. An hour at
// the CDN keeps repeat unfurls from running the function again.
const CACHE_HEADERS = {
  // Lower case, or it is appended to the default instead of replacing it.
  'cache-control': 'public, max-age=3600',
  'Netlify-CDN-Cache-Control': 'public, durable, s-maxage=3600',
}

export function ogImagePath(...segments: string[]): string {
  return `/og/${segments.map(encodeURIComponent).join('/')}`
}

function isSizedSvg(svg: string): boolean {
  const root = svg.match(/<svg\b[^>]*>/)?.[0] ?? ''
  const plainNumber = (name: string) => new RegExp(`\\s${name}=["'][\\d.]+["']`).test(root)
  return /\sviewBox=/.test(root) || (plainNumber('width') && plainNumber('height'))
}

const SIGNATURES: [string, string][] = [
  ['image/png', '89504e47'],
  ['image/jpeg', 'ffd8ff'],
  ['image/gif', '47494638'],
]

function sniffRasterType(bytes: Buffer): string | null {
  const start = bytes.subarray(0, 4).toString('hex')
  return SIGNATURES.find(([, signature]) => start.startsWith(signature))?.[0] ?? null
}

// The owner's newest team, including this season's, so a changed logo shows right away.
export function latestLogo(teamsById: Record<string, TeamInfo>, ownerId: string): string | null {
  const teams = Object.values(teamsById)
    .filter((team) => team.owner_id === ownerId)
    .sort((a, b) => b.season_year - a.season_year)
  return teams[0]?.logo ?? null
}

// A logo as a data URL, or null. Fetched here so a broken or unsupported one (e.g. WebP) is left
// out instead of failing the whole image.
export async function loadLogo(src: string | null): Promise<string | null> {
  if (!src) return null
  const url = src.startsWith('/') ? `${siteMetadata.siteUrl}${src}` : src
  if (!url.startsWith('https://')) return null
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(2000) })
    if (!response.ok) return null
    const bytes = await response.arrayBuffer()
    if (bytes.byteLength > MAX_LOGO_BYTES) return null
    const header = response.headers.get('content-type')?.split(';')[0] ?? ''
    // Go by the file's own first bytes where possible: a JPEG saved as .png draws as blank space
    // if it's labelled with the served type.
    const type = sniffRasterType(Buffer.from(bytes)) ?? header
    if (!LOGO_TYPES.includes(type)) return null
    // Satori throws while drawing an SVG it can't size, which would blank the whole card.
    if (type === 'image/svg+xml' && !isSizedSvg(Buffer.from(bytes).toString('utf8'))) return null
    return `data:${type};base64,${Buffer.from(bytes).toString('base64')}`
  } catch {
    return null
  }
}

export function Logo({ src, size }: { src: string | null; size: number }) {
  if (!src) return null
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt=""
      width={size}
      height={size}
      // Photos aren't square; crop rather than stretch.
      style={{ borderRadius: size / 2, objectFit: 'cover' }}
    />
  )
}

export function ogCard(eyebrow: string, title: string, children: React.ReactNode) {
  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          padding: '48px 64px 44px',
          backgroundColor: '#030712',
          color: '#f3f4f6',
          borderTop: '16px solid #f97316',
        }}
      >
        <div style={{ display: 'flex', fontSize: 28, color: '#f97316' }}>{eyebrow}</div>
        {/* Two lines at most, or a long title pushes the content into the footer. */}
        <div
          style={{
            display: 'block',
            lineClamp: 2,
            fontSize: title.length > 40 ? 44 : 64,
            marginTop: 8,
          }}
        >
          {title}
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', flex: 1, marginTop: 24 }}>
          {children}
        </div>
        <div style={{ display: 'flex', fontSize: 24, color: '#9ca3af' }}>{siteMetadata.title}</div>
      </div>
    ),
    { ...OG_SIZE, headers: CACHE_HEADERS }
  )
}
