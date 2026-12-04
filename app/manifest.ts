import { MetadataRoute } from 'next'
import siteMetadata from '@/data/siteMetadata'

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: siteMetadata.title,
    short_name: 'Cary Bengals',
    description: siteMetadata.description,
    start_url: '/',
    display: 'standalone',
    background_color: '#141233',
    theme_color: '#141233',
    icons: [
      { src: '/static/favicons/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/static/favicons/icon-512.png', sizes: '512x512', type: 'image/png' },
      // The artwork is padded inside Android's safe zone, so the same file can be masked.
      {
        src: '/static/favicons/icon-512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
    ],
  }
}
