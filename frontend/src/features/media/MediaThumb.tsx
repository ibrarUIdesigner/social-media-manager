import { Film, ImageOff } from 'lucide-react'
import { useState } from 'react'
import { cn } from '../../lib/cn'

export const CATEGORY_LABEL: Record<string, string> = {
  brand_graphics: 'Personal brand graphics',
  agency_graphics: 'Agency graphics',
  portfolio_screenshots: 'Portfolio screenshots',
  project_videos: 'Project videos',
  carousels: 'Carousels',
  infographics: 'Infographics',
  logos: 'Logos',
  templates: 'Templates',
  generated: 'Generated assets',
  uploaded: 'Uploaded assets',
}

/** Preview of a stored asset. Files are served by the authenticated /api/media/:id/file route. */
export function MediaThumb({ id, mime, alt, className, controls }: {
  id: string; mime: string; alt: string; className?: string; controls?: boolean
}) {
  const src = `/api/media/${id}/file`
  if (mime.startsWith('video/')) {
    return controls
      ? <video src={src} controls preload="metadata" className={cn('bg-black object-contain', className)} aria-label={alt || 'Video'} />
      : (
        <div className={cn('relative grid place-items-center bg-surface-sunken', className)}>
          <video src={src} preload="metadata" muted className="absolute inset-0 size-full object-cover" aria-hidden />
          <span className="relative grid size-9 place-items-center rounded-full bg-black/55 text-white"><Film className="size-4" aria-hidden /></span>
        </div>
      )
  }
  return <ProgressiveImage src={src} alt={alt} className={className} />
}

/** Shimmer placeholder until the image decodes, then a soft fade-in; broken files get a labelled fallback. */
function ProgressiveImage({ src, alt, className }: { src: string; alt: string; className?: string }) {
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading')
  return (
    <div className={cn('relative overflow-hidden bg-surface-sunken', className)}>
      {state === 'loading' && <div className="skeleton absolute inset-0" aria-hidden />}
      {state === 'failed' ? (
        <div className="absolute inset-0 grid place-items-center p-2 text-center text-caption text-ink-muted">
          <span><ImageOff className="mx-auto mb-1 size-5" aria-hidden />Preview unavailable</span>
        </div>
      ) : (
        <img src={src} alt={alt} loading="lazy" onLoad={() => setState('ready')} onError={() => setState('failed')}
          className={cn('size-full transition-[opacity,filter] duration-500', className?.includes('object-contain') ? 'max-h-72 object-contain' : 'object-cover', state === 'ready' ? 'opacity-100 blur-0' : 'opacity-0 blur-md')} />
      )}
    </div>
  )
}
