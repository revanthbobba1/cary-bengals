// Share preview images (issue #225). Satori, which draws them, only supports flexbox: every
// element with more than one child needs `display: 'flex'`.

import { ImageResponse } from 'next/server'
import siteMetadata from '@/data/siteMetadata'

export const OG_SIZE = { width: 1200, height: 630 }

const MAX_LOGO_BYTES = 1_000_000
const LOGO_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/svg+xml']

// ImageResponse defaults to caching for a year, which would freeze scores and records. An hour at
// the CDN keeps repeat unfurls from running the function again.
const CACHE_HEADERS = {
  // Lower case, or it is appended to the default instead of replacing it.
  'cache-control': 'public, max-age=3600',
  'Netlify-CDN-Cache-Control': 'public, durable, s-maxage=3600, stale-while-revalidate=86400',
}

export function ogImagePath(...segments: string[]): string {
  return `/og/${segments.map(encodeURIComponent).join('/')}`
}

// A logo as a data URL, or null. Fetched here so a broken or unsupported one (e.g. WebP) is left
// out instead of failing the whole image.
export async function loadLogo(src: string | null): Promise<string | null> {
  if (!src) return null
  const url = src.startsWith('/') ? `${siteMetadata.siteUrl}${src}` : src
  if (!url.startsWith('https://')) return null
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(2000) })
    const type = response.headers.get('content-type')?.split(';')[0] ?? ''
    if (!response.ok || !LOGO_TYPES.includes(type)) return null
    const bytes = await response.arrayBuffer()
    if (bytes.byteLength > MAX_LOGO_BYTES) return null
    return `data:${type};base64,${Buffer.from(bytes).toString('base64')}`
  } catch {
    return null
  }
}

export function Logo({ src, size }: { src: string | null; size: number }) {
  if (!src) return null
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt="" width={size} height={size} style={{ borderRadius: size / 2 }} />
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
          padding: 64,
          backgroundColor: '#030712',
          color: '#f3f4f6',
          borderTop: '16px solid #f97316',
        }}
      >
        <div style={{ display: 'flex', fontSize: 28, color: '#f97316' }}>{eyebrow}</div>
        <div style={{ display: 'flex', fontSize: title.length > 40 ? 48 : 64, marginTop: 8 }}>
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
