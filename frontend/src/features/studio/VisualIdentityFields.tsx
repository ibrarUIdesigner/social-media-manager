import { Plus, X } from 'lucide-react'
import { useState } from 'react'
import { Textarea } from '../../components/ui/Field'
import { controlCls } from '../../components/ui/Controls'
import { cn } from '../../lib/cn'

const HEX = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/

/** Brand colours and a few words on the look, so generated images match the brand. Used for the brand and for each page. */
export function VisualIdentityFields({ colors, onColors, style, onStyle, inheritedHint }: {
  colors: string[]; onColors: (c: string[]) => void; style: string; onStyle: (s: string) => void; inheritedHint?: string
}) {
  const [draft, setDraft] = useState('#0F766E')
  const valid = HEX.test(draft.trim())
  const add = () => {
    if (!valid || colors.length >= 8) return
    const c = draft.trim().toUpperCase()
    if (!colors.includes(c)) onColors([...colors, c])
  }
  return (
    <div className="space-y-4">
      <div>
        <p className="mb-1.5 text-small font-medium">Brand colours</p>
        <div className="flex flex-wrap items-center gap-2">
          {colors.map((c) => (
            <span key={c} className="inline-flex items-center gap-1.5 rounded-full border border-line py-0.5 pl-1 pr-1.5 text-caption">
              <span className="size-4 rounded-full ring-1 ring-black/10" style={{ background: c }} aria-hidden />{c}
              <button type="button" aria-label={`Remove ${c}`} onClick={() => onColors(colors.filter((x) => x !== c))} className="text-ink-muted hover:text-ink"><X className="size-3" /></button>
            </span>
          ))}
          {colors.length === 0 && <span className="text-caption text-ink-muted">{inheritedHint ?? 'None yet. Images will use a palette the AI picks from your tone.'}</span>}
        </div>
        <div className="mt-2 flex items-center gap-2">
          <input type="color" aria-label="Pick a colour" value={valid && draft.length === 7 ? draft : '#0F766E'} onChange={(e) => setDraft(e.target.value.toUpperCase())} className="size-9 cursor-pointer rounded-input border border-line bg-transparent p-0.5" />
          <input aria-label="Hex colour" value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={7} placeholder="#0F766E"
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add() } }}
            className={cn(controlCls, 'w-28 font-mono', draft && !valid && 'border-danger')} />
          <button type="button" onClick={add} disabled={!valid || colors.length >= 8} className="inline-flex h-9 items-center gap-1 rounded-input border border-line px-3 text-small hover:bg-surface-sunken disabled:opacity-50"><Plus className="size-3.5" />Add</button>
        </div>
        <p className="mt-1 text-caption text-ink-muted">Up to 8. Order them background first, then accent, then text.</p>
      </div>
      <Textarea label="Visual style" value={style} onChange={(e) => onStyle(e.target.value)} maxLength={2000} className="min-h-20"
        placeholder="e.g. Flat vector, lots of white space, rounded shapes, bold sans-serif headlines, no stock photos." hint="Mood, illustration or photo style, typography, what to avoid." />
    </div>
  )
}
