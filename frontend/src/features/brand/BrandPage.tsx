import { AnimatePresence, motion } from 'framer-motion'
import { BadgeCheck, CircleAlert, Save } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Button } from '../../components/ui/Button'
import { Card, PageHeader } from '../../components/ui/Card'
import { Badge, ErrorState, Skeleton } from '../../components/ui/Feedback'
import { Input, Textarea } from '../../components/ui/Field'
import { TagInput } from '../../components/ui/TagInput'
import { useToast } from '../../components/ui/Toast'
import { ApiError, type BrandProfile } from '../../lib/api'
import { useProfile, useSaveProfile } from '../../lib/queries'

type Draft = Omit<BrandProfile, 'is_confirmed' | 'updated_at'>
const toDraft = (p: BrandProfile): Draft => ({
  display_name: p.display_name, headline: p.headline, bio: p.bio, tone: p.tone, audience: p.audience,
  services: p.services, pillars: p.pillars, ctas: p.ctas, banned_topics: p.banned_topics, links: p.links,
})

export function BrandPage() {
  const q = useProfile()
  const save = useSaveProfile()
  const toast = useToast()
  const [d, setD] = useState<Draft | null>(null)

  useEffect(() => { if (q.data) setD(toDraft(q.data)) }, [q.data])

  if (q.isError) return <ErrorState message="Could not load the brand profile" onRetry={() => void q.refetch()} />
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

  return (
    <>
      <PageHeader title="Brand profile"
        subtitle="Every AI prompt carries this profile, so it should sound like you."
        actions={q.data.is_confirmed && !dirty
          ? <Badge tone="green" icon={<BadgeCheck className="size-3" />}>Confirmed</Badge>
          : <Badge tone="amber" icon={<CircleAlert className="size-3" />}>{q.data.is_confirmed ? 'Unsaved changes' : 'Not confirmed'}</Badge>} />

      <AnimatePresence>
        {!q.data.is_confirmed && (
          <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }}
            className="mb-4 overflow-hidden">
            <p className="rounded-card border border-warning/40 bg-warning/10 p-3">
              These are starter values prefilled from your headline. Review each field, then press <strong>Confirm profile</strong>.
            </p>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="grid gap-6 lg:grid-cols-5">
        <form className="space-y-4 lg:col-span-3" onSubmit={(e) => { e.preventDefault(); void submit(true) }}>
          <Card className="space-y-4 p-5">
            <Input label="Name" value={d.display_name} onChange={(e) => set('display_name', e.target.value)} maxLength={120} />
            <Textarea label="Headline" value={d.headline} onChange={(e) => set('headline', e.target.value)} maxLength={500} />
            <Textarea label="Bio" hint="Optional longer description." value={d.bio} onChange={(e) => set('bio', e.target.value)} maxLength={4000} />
          </Card>
          <Card className="space-y-4 p-5">
            <Textarea label="Target audience" value={d.audience} onChange={(e) => set('audience', e.target.value)} maxLength={1000}
              placeholder="Who are you trying to reach and help?" />
            <Textarea label="Tone of voice" value={d.tone} onChange={(e) => set('tone', e.target.value)} maxLength={1000}
              placeholder="e.g. Direct, practical, no hype." />
          </Card>
          <Card className="space-y-4 p-5">
            <TagInput label="Services" hint="Press Enter to add." values={d.services} onChange={(v) => set('services', v)} placeholder="Add a service" />
            <TagInput label="Content pillars" values={d.pillars} onChange={(v) => set('pillars', v)} placeholder="Add a pillar" />
            <TagInput label="Offers and calls to action" values={d.ctas} onChange={(v) => set('ctas', v)} placeholder="e.g. Book a 20-minute call" />
            <TagInput label="Banned topics" hint="AI will never write about these." values={d.banned_topics} onChange={(v) => set('banned_topics', v)} placeholder="Add a topic" />
            <TagInput label="Links" values={d.links} onChange={(v) => set('links', v)} placeholder="https://..." />
          </Card>
          <div className="sticky bottom-16 z-10 flex justify-end gap-2 rounded-card border border-border bg-surface/90 p-3 backdrop-blur md:bottom-3">
            <Button type="button" variant="secondary" disabled={!dirty} onClick={() => setD(toDraft(q.data))}>Reset</Button>
            <Button type="button" variant="secondary" disabled={!dirty} loading={save.isPending} icon={<Save className="size-4" />} onClick={() => void submit(q.data.is_confirmed)}>
              Save draft
            </Button>
            <Button type="submit" loading={save.isPending} disabled={q.data.is_confirmed && !dirty}>Confirm profile</Button>
          </div>
        </form>

        <aside className="lg:col-span-2" aria-label="Live preview">
          <div className="sticky top-4">
            <p className="mb-2 text-xs font-medium uppercase tracking-wide text-muted">Live preview: what the AI sees</p>
            <Card interactive className="space-y-3 p-5">
              <div className="flex items-center gap-3">
                <span className="grid size-11 place-items-center rounded-full bg-accent text-lg font-semibold text-accent-fg">
                  {d.display_name[0]?.toUpperCase() ?? '?'}
                </span>
                <div className="min-w-0"><p className="truncate font-semibold">{d.display_name || 'Your name'}</p></div>
              </div>
              <p className="text-muted">{d.headline || 'Your headline appears here.'}</p>
              <Preview title="Audience" text={d.audience} />
              <Preview title="Tone" text={d.tone} />
              <Chips title="Services" items={d.services} />
              <Chips title="Pillars" items={d.pillars} />
              <Chips title="Never discuss" items={d.banned_topics} tone="red" />
            </Card>
          </div>
        </aside>
      </div>
    </>
  )
}

function Preview({ title, text }: { title: string; text: string }) {
  return (
    <div><p className="text-xs font-medium text-muted">{title}</p><p>{text || <span className="text-muted">Not set</span>}</p></div>
  )
}
function Chips({ title, items, tone = 'indigo' }: { title: string; items: string[]; tone?: 'indigo' | 'red' }) {
  return (
    <div>
      <p className="mb-1 text-xs font-medium text-muted">{title}</p>
      <div className="flex flex-wrap gap-1.5">
        <AnimatePresence initial={false}>
          {items.length === 0 && <span className="text-muted">Not set</span>}
          {items.map((i) => <motion.span key={i} layout initial={{ opacity: 0, scale: 0.8 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }}><Badge tone={tone}>{i}</Badge></motion.span>)}
        </AnimatePresence>
      </div>
    </div>
  )
}
