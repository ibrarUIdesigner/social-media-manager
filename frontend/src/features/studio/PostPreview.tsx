import { motion } from 'framer-motion'
import { ImageIcon, MessageCircle, Repeat2, Share2, ThumbsUp } from 'lucide-react'
import { useState } from 'react'
import type { Platform } from '../../lib/api'
import { cn } from '../../lib/cn'

interface Props {
  platform: Platform
  name: string
  headline: string
  body: string
  hashtags: string[]
  cta: string
  mediaSuggestion: string
}

function Avatar({ name }: { name: string }) {
  return (
    <span className="grid size-10 shrink-0 place-items-center rounded-full bg-accent text-sm font-semibold text-brand-ink-fg" aria-hidden>
      {name[0]?.toUpperCase() ?? '?'}
    </span>
  )
}

const Tags = ({ tags, className }: { tags: string[]; className: string }) =>
  tags.length ? <p className={cn('mt-2 break-words', className)}>{tags.map((t) => `#${t}`).join(' ')}</p> : null

/** Approximate rendering of how a post reads on each platform. Not pixel-exact. */
export function PostPreview({ platform, name, headline, body, hashtags, cta, mediaSuggestion }: Props) {
  const [expanded, setExpanded] = useState(false)
  const empty = !body.trim()
  const text = empty ? <span className="text-ink-muted">Your post preview appears here.</span> : null

  return (
    <motion.figure key={platform} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.2 }}
      className="overflow-hidden rounded-card border border-line bg-surface shadow-xs" aria-label={`${platform} preview`}>
      {platform === 'linkedin' && (
        <div className="p-4">
          <div className="flex gap-3">
            <Avatar name={name} />
            <div className="min-w-0"><p className="truncate font-semibold">{name}</p><p className="line-clamp-2 text-xs text-ink-muted">{headline}</p></div>
          </div>
          <div className="mt-3 whitespace-pre-wrap break-words text-[14px] leading-relaxed">
            {text ?? (expanded || body.length <= 210 ? body : (
              <>{body.slice(0, 210).trimEnd()}… <button className="text-ink-muted hover:text-brand-ink" onClick={() => setExpanded(true)}>see more</button></>
            ))}
          </div>
          {(expanded || body.length <= 210) && <Tags tags={hashtags} className="text-brand-ink" />}
          <div className="mt-3 flex gap-4 border-t border-line pt-2 text-xs text-ink-muted" aria-hidden>
            <span className="inline-flex items-center gap-1"><ThumbsUp className="size-3.5" />Like</span>
            <span className="inline-flex items-center gap-1"><MessageCircle className="size-3.5" />Comment</span>
            <span className="inline-flex items-center gap-1"><Repeat2 className="size-3.5" />Repost</span>
          </div>
        </div>
      )}

      {platform === 'x' && (
        <div className="divide-y divide-border">
          {(empty ? [''] : body.split('\n---\n')).map((part, i, all) => (
            <div key={i} className="flex gap-3 p-4">
              <div className="flex flex-col items-center"><Avatar name={name} />{i < all.length - 1 && <span className="mt-1 w-0.5 flex-1 bg-border" aria-hidden />}</div>
              <div className="min-w-0 flex-1">
                <p><span className="font-semibold">{name}</span> <span className="text-ink-muted">@{name.toLowerCase().replace(/\s+/g, '')}</span></p>
                <p className="whitespace-pre-wrap break-words">{part || text}</p>
                {i === all.length - 1 && <Tags tags={hashtags} className="text-brand-ink" />}
                <p className={cn('mt-1 text-xs', part.length > 280 ? 'text-danger' : 'text-ink-muted')}>{part.length}/280{all.length > 1 ? ` · ${i + 1}/${all.length}` : ''}</p>
              </div>
            </div>
          ))}
        </div>
      )}

      {platform === 'facebook' && (
        <div className="p-4">
          <div className="flex gap-3"><Avatar name={name} /><div><p className="font-semibold">{name}</p><p className="text-xs text-ink-muted">Just now · Public</p></div></div>
          <p className="mt-3 whitespace-pre-wrap break-words">{text ?? body}</p>
          <Tags tags={hashtags} className="text-brand-ink" />
          <div className="mt-3 flex justify-around border-t border-line pt-2 text-xs text-ink-muted" aria-hidden>
            <span className="inline-flex items-center gap-1"><ThumbsUp className="size-3.5" />Like</span>
            <span className="inline-flex items-center gap-1"><MessageCircle className="size-3.5" />Comment</span>
            <span className="inline-flex items-center gap-1"><Share2 className="size-3.5" />Share</span>
          </div>
        </div>
      )}

      {platform === 'instagram' && (
        <div>
          <div className="flex items-center gap-3 p-3"><Avatar name={name} /><p className="font-semibold">{name.toLowerCase().replace(/\s+/g, '')}</p></div>
          <div className="grid aspect-square place-items-center border-y border-dashed border-line bg-surface-sunken p-6 text-center text-ink-muted">
            <div><ImageIcon className="mx-auto mb-2 size-6" aria-hidden />
              <p className="text-xs font-medium">Media required</p>
              <p className="mt-1 text-xs">{mediaSuggestion || 'Attach an image, carousel or Reel (media library comes next).'}</p></div>
          </div>
          <div className="p-3">
            <p className="whitespace-pre-wrap break-words"><span className="font-semibold">{name.toLowerCase().replace(/\s+/g, '')}</span> {text ?? body}</p>
            <Tags tags={hashtags} className="text-brand-ink" />
          </div>
        </div>
      )}
      {cta && <figcaption className="border-t border-line bg-surface-sunken px-4 py-2 text-xs text-ink-muted">CTA used: {cta}</figcaption>}
    </motion.figure>
  )
}

/** Circular counter that turns amber near the limit and red over it. */
export function CharRing({ used, max }: { used: number; max: number }) {
  const pct = Math.min(1, used / max), r = 9, c = 2 * Math.PI * r
  const over = used > max, near = !over && pct > 0.9
  return (
    <span className="inline-flex items-center gap-2 text-xs" role="status" aria-label={`${used} of ${max} characters${over ? ', over the limit' : ''}`}>
      <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden>
        <circle cx="12" cy="12" r={r} fill="none" stroke="var(--border)" strokeWidth="3" />
        <motion.circle cx="12" cy="12" r={r} fill="none" strokeWidth="3" strokeLinecap="round" strokeDasharray={c}
          animate={{ strokeDashoffset: c * (1 - pct), stroke: over ? 'var(--danger)' : near ? 'var(--warning)' : 'var(--brand)' }}
          transition={{ duration: 0.2 }} transform="rotate(-90 12 12)" />
      </svg>
      <span className={over ? 'text-danger' : 'text-ink-muted'}>{used.toLocaleString()} / {max.toLocaleString()}</span>
    </span>
  )
}
