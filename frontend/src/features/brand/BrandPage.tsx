import { AnimatePresence, motion } from 'framer-motion'
import { BadgeCheck, CircleAlert, Save } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { Button } from '../../components/ui/Button'
import { Card } from '../../components/ui/Card'
import { Badge, ErrorState, Skeleton } from '../../components/ui/Feedback'
import { Input, Textarea } from '../../components/ui/Field'
import { TagInput } from '../../components/ui/TagInput'
import { useToast } from '../../components/ui/Toast'
import { ApiError, type BrandProfile } from '../../lib/api'
import { useProfile, useSaveProfile } from '../../lib/queries'
import { VisualIdentityFields } from '../studio/VisualIdentityFields'

type Draft = Omit<BrandProfile, 'is_confirmed' | 'updated_at'>
const toDraft = (p: BrandProfile): Draft => ({
  display_name: p.display_name, headline: p.headline, bio: p.bio, tone: p.tone, audience: p.audience,
  services: p.services, pillars: p.pillars, ctas: p.ctas, banned_topics: p.banned_topics, links: p.links,
  visual_style: p.visual_style ?? '', brand_colors: p.brand_colors ?? [],
})

export function BrandPage() {
  const q = useProfile()
  const save = useSaveProfile()
  const toast = useToast()
  const [d, setD] = useState<Draft | null>(null)

  useEffect(() => { if (q.data) setD(toDraft(q.data)) }, [q.data])

  if (q.isError) return <ErrorState message="Could not load the brand profile" error={q.error} onRetry={() => void q.refetch()} />
  if (!q.data || !d) return <div className="space-y-4"><Skeleton className="h-8 w-56" /><Skeleton className="h-96" /></div>

  const dirty = JSON.stringify(d) !== JSON.stringify(toDraft(q.data))
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD({ ...d, [k]: v })

  const submit = async (confirm: boolean) => {
    try {
      await save.mutateAsync({ ...d, confirm })
      toast.success(confirm ? 'Brand profile confirmed' : 'Draft saved')
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Could not save')
    }
  }

  const fields = [d.display_name, d.headline, d.bio, d.audience, d.tone, d.services, d.pillars, d.ctas, d.banned_topics, d.links]
  const filled = fields.filter((f) => (Array.isArray(f) ? f.length > 0 : f.trim().length > 0)).length
  const pct = Math.round((filled / fields.length) * 100)
  const R = 18, C = 2 * Math.PI * R

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <div className="relative grid size-14 shrink-0 place-items-center" role="img" aria-label={`Profile ${pct}% complete`}>
            <svg viewBox="0 0 44 44" className="absolute inset-0 -rotate-90">
              <circle cx="22" cy="22" r={R} fill="none" strokeWidth="3.5" className="stroke-line" />
              <motion.circle cx="22" cy="22" r={R} fill="none" strokeWidth="3.5" strokeLinecap="round" className="stroke-brand"
                strokeDasharray={C} initial={{ strokeDashoffset: C }} animate={{ strokeDashoffset: C * (1 - pct / 100) }} transition={{ duration: 0.6, ease: 'easeOut' }} />
            </svg>
            <span className="tabular text-caption font-semibold">{pct}%</span>
          </div>
          <div>
            <p className="eyebrow">Brand profile</p>
            <h1 className="mt-1 text-display-md">Teach the AI to sound like you</h1>
            <p className="mt-1 text-small text-ink-muted">Every AI prompt carries this profile. {filled} of {fields.length} fields filled.</p>
          </div>
        </div>
        {q.data.is_confirmed && !dirty
          ? <Badge tone="green" icon={<BadgeCheck className="size-3" />}>Confirmed</Badge>
          : <Badge tone="amber" icon={<CircleAlert className="size-3" />}>{q.data.is_confirmed ? 'Unsaved changes' : 'Not confirmed'}</Badge>}
      </header>

      <AnimatePresence>
        {!q.data.is_confirmed && (
          <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} className="overflow-hidden">
            <p className="rounded-card border border-warning/40 bg-warning-soft p-3.5 text-warning-ink">
              These are starter values prefilled from your headline. Review each field, then press <strong>Confirm profile</strong>.
            </p>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
        <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); void submit(true) }}>
          <Section n="01" title="Identity" blurb="Who you are, in your own words.">
            <Input label="Name" value={d.display_name} onChange={(e) => set('display_name', e.target.value)} maxLength={120} />
            <Textarea label="Headline" value={d.headline} onChange={(e) => set('headline', e.target.value)} maxLength={500} />
            <Textarea label="Bio" hint="Optional longer description." value={d.bio} onChange={(e) => set('bio', e.target.value)} maxLength={4000} />
          </Section>
          <Section n="02" title="Voice and audience" blurb="Who you talk to and how it should sound.">
            <Textarea label="Target audience" value={d.audience} onChange={(e) => set('audience', e.target.value)} maxLength={1000}
              placeholder="Who are you trying to reach and help?" />
            <Textarea label="Tone of voice" value={d.tone} onChange={(e) => set('tone', e.target.value)} maxLength={1000}
              placeholder="e.g. Direct, practical, no hype." />
          </Section>
          <Section n="03" title="Offer and guardrails" blurb="What you sell, what you post about, and what is off limits.">
            <TagInput label="Services" hint="Press Enter to add." values={d.services} onChange={(v) => set('services', v)} placeholder="Add a service" />
            <TagInput label="Content pillars" values={d.pillars} onChange={(v) => set('pillars', v)} placeholder="Add a pillar" />
            <TagInput label="Offers and calls to action" values={d.ctas} onChange={(v) => set('ctas', v)} placeholder="e.g. Book a 20-minute call" />
            <TagInput label="Banned topics" hint="AI will never write about these." values={d.banned_topics} onChange={(v) => set('banned_topics', v)} placeholder="Add a topic" />
            <TagInput label="Links" values={d.links} onChange={(v) => set('links', v)} placeholder="https://..." />
          </Section>
          <Section n="04" title="Visual identity" blurb="How your images should look. Used when the AI writes image prompts, so every image feels like your brand.">
            <VisualIdentityFields colors={d.brand_colors} onColors={(c) => set('brand_colors', c)} style={d.visual_style} onStyle={(v) => set('visual_style', v)} />
          </Section>
          <div className="sticky bottom-16 z-10 flex justify-end gap-2 rounded-card border border-line bg-surface/90 p-3 shadow-md backdrop-blur md:bottom-3">
            <Button type="button" variant="secondary" disabled={!dirty} onClick={() => setD(toDraft(q.data))}>Reset</Button>
            <Button type="button" variant="secondary" disabled={!dirty} loading={save.isPending} icon={<Save className="size-4" />} onClick={() => void submit(q.data.is_confirmed)}>
              Save draft
            </Button>
            <Button type="submit" loading={save.isPending} disabled={q.data.is_confirmed && !dirty}>Confirm profile</Button>
          </div>
        </form>

        <aside aria-label="Live preview">
          <div className="sticky top-4">
            <p className="eyebrow mb-2">Live preview · what the AI sees</p>
            <Card className="overflow-hidden">
              <div className="h-20" style={{ background: 'linear-gradient(120deg, var(--brand), color-mix(in srgb, var(--brand) 55%, var(--gold)))' }} aria-hidden />
              <div className="space-y-4 px-5 pb-5">
                <div className="-mt-8 flex items-end gap-3">
                  <span className="hairline-top grid size-16 shrink-0 place-items-center rounded-2xl border-4 border-surface bg-brand font-display text-2xl text-brand-on shadow-md">
                    {d.display_name[0]?.toUpperCase() ?? '?'}
                  </span>
                  <p className="min-w-0 truncate pb-1 font-display text-xl">{d.display_name || 'Your name'}</p>
                </div>
                <p className="text-ink-muted">{d.headline || 'Your headline appears here.'}</p>
                <div className="grid gap-4 border-t border-line pt-4">
                  <Preview title="Audience" text={d.audience} />
                  <Preview title="Tone" text={d.tone} />
                  <Chips title="Services" items={d.services} />
                  <Chips title="Pillars" items={d.pillars} />
                  <Chips title="Never discuss" items={d.banned_topics} tone="red" />
                </div>
              </div>
            </Card>
          </div>
        </aside>
      </div>
    </div>
  )
}

function Section({ n, title, blurb, children }: { n: string; title: string; blurb: string; children: ReactNode }) {
  return (
    <Card className="grid gap-5 p-5 md:grid-cols-[180px_minmax(0,1fr)] md:gap-8 md:p-6">
      <div>
        <span className="font-display text-2xl text-brand/60">{n}</span>
        <h2 className="text-h2">{title}</h2>
        <p className="mt-1 text-small text-ink-muted">{blurb}</p>
      </div>
      <div className="space-y-4">{children}</div>
    </Card>
  )
}

function Preview({ title, text }: { title: string; text: string }) {
  return (
    <div><p className="eyebrow mb-1">{title}</p><p>{text || <span className="text-ink-muted">Not set</span>}</p></div>
  )
}
function Chips({ title, items, tone = 'indigo' }: { title: string; items: string[]; tone?: 'indigo' | 'red' }) {
  return (
    <div>
      <p className="eyebrow mb-1.5">{title}</p>
      <div className="flex flex-wrap gap-1.5">
        <AnimatePresence initial={false}>
          {items.length === 0 && <span className="text-ink-muted">Not set</span>}
          {items.map((i) => <motion.span key={i} layout initial={{ opacity: 0, scale: 0.8 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }}><Badge tone={tone}>{i}</Badge></motion.span>)}
        </AnimatePresence>
      </div>
    </div>
  )
}
