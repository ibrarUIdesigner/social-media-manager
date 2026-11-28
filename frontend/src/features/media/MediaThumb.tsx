import { Film } from 'lucide-react'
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
  return <img src={src} alt={alt} loading="lazy" className={cn('bg-surface-sunken object-cover', className)} />
}
