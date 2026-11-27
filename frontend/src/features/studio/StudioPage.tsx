import { AnimatePresence, motion } from 'framer-motion'
import { AlertCircle, Sparkles } from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Button } from '../../components/ui/Button'
import { Card, PageHeader } from '../../components/ui/Card'
import { EmptyState, ErrorState, Skeleton } from '../../components/ui/Feedback'
import { Input, Textarea } from '../../components/ui/Field'
import { ApiError, type GenerateRequest, type Platform } from '../../lib/api'
import { cn } from '../../lib/cn'
import { useContentItem, usePlatformRules, useProfile, useFacts, useStudioMutations } from '../../lib/queries'
import { ImportanceBadge, ALL_PLATFORMS, PLATFORM_DOT, PLATFORM_LABEL } from './badges'
import { VariantEditor } from './VariantEditor'

export function StudioPage() {
  const [params, setParams] = useSearchParams()
  const itemId = params.get('item')
  const profile = useProfile()
  const facts = useFacts()
  const rules = usePlatformRules()
  const item = useContentItem(itemId)
  const { generate } = useStudioMutations()

  const [mode, setMode] = useState<'generate' | 'repurpose'>('generate')
  const [brief, setBrief] = useState('')
  const [pillar, setPillar] = useState('')
  const [audience, setAudience] = useState('')
  const [platforms, setPlatforms] = useState<Platform[]>(ALL_PLATFORMS)
  const [instruction, setInstruction] = useState('')
  const [tab, setTab] = useState<Platform | null>(null)

  useEffect(() => { if (profile.data && !audience) setAudience(profile.data.audience) }, [profile.data]) // eslint-disable-line react-hooks/exhaustive-deps
  const variants = item.data?.variants ?? []
  const activeTab = variants.find((v) => v.platform === tab) ?? variants[0]

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const req: GenerateRequest = { mode, brief: brief.trim(), pillar, audience: audience.trim(), platforms, instruction: instruction.trim() }
    generate.mutate(req, { onSuccess: (it) => { setTab(null); setParams({ item: it.id }) } })
  }
  const toggle = (p: Platform) => setPlatforms((s) => (s.includes(p) ? s.filter((x) => x !== p) : [...s, p]))
  const genErr = generate.error instanceof ApiError ? generate.error : null

  if (profile.isError || rules.isError) return <ErrorState message="Could not load the studio" onRetry={() => { void profile.refetch(); void rules.refetch() }} />
  if (!profile.data || !rules.data) return <div className="space-y-3"><Skeleton className="h-8 w-56" /><Skeleton className="h-96" /></div>

  const noFacts = (facts.data ?? []).filter((f) => f.is_active).length === 0

  return (
    <>
      <PageHeader title="Content Studio" subtitle="One idea in, a native version for each platform out. Every draft is checked against your verified facts." />
      <div className="grid gap-6 lg:grid-cols-[340px_1fr]">
        <form onSubmit={submit} className="space-y-4 lg:sticky lg:top-4 lg:self-start">
          <Card className="space-y-4 p-4">
            <div role="radiogroup" aria-label="Mode" className="grid grid-cols-2 rounded-input bg-surface-2 p-1">
              {(['generate', 'repurpose'] as const).map((m) => (
                <button key={m} type="button" role="radio" aria-checked={mode === m} onClick={() => setMode(m)}
                  className={cn('relative rounded-[5px] py-1.5 text-sm font-medium capitalize', mode === m ? 'text-text' : 'text-muted')}>
                  {mode === m && <motion.span layoutId="mode-pill" className="absolute inset-0 rounded-[5px] bg-surface shadow-card" transition={{ type: 'spring', stiffness: 500, damping: 40 }} />}
                  <span className="relative">{m === 'generate' ? 'New idea' : 'Repurpose'}</span>
                </button>
              ))}
            </div>
            <Textarea label={mode === 'generate' ? 'Topic or brief' : 'Source to repurpose'} required minLength={3} maxLength={8000}
              value={brief} onChange={(e) => setBrief(e.target.value)} className="min-h-32"
              placeholder={mode === 'generate' ? 'e.g. Building an AI-powered business automation workflow' : 'Paste a long post, article or notes. Each platform gets a native rewrite, not a trim.'} />
            <div className="space-y-1.5">
              <label htmlFor="pillar" className="block text-sm font-medium">Content pillar</label>
              <select id="pillar" value={pillar} onChange={(e) => setPillar(e.target.value)}
                className="h-9 w-full rounded-input border border-border bg-surface px-2 text-sm focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/30">
                <option value="">No specific pillar</option>
                {profile.data.pillars.map((p) => <option key={p} value={p}>{p}</option>)}
              </select>
            </div>
            <Input label="Target audience" value={audience} onChange={(e) => setAudience(e.target.value)} maxLength={1000} />
            <fieldset>
              <legend className="mb-1.5 text-sm font-medium">Platforms</legend>
              <div className="grid grid-cols-2 gap-2">
                {ALL_PLATFORMS.map((p) => {
                  const on = platforms.includes(p)
                  return (
                    <button key={p} type="button" role="checkbox" aria-checked={on} onClick={() => toggle(p)}
                      className={cn('rounded-input border px-3 py-2 text-left transition-colors', on ? 'border-accent bg-accent/8' : 'border-border hover:bg-surface-2')}>
                      <span className="flex items-center gap-2 text-sm font-medium"><span className="size-2 rounded-full" style={{ background: PLATFORM_DOT[p] }} aria-hidden />{PLATFORM_LABEL[p]}</span>
                      <span className="text-xs text-muted">{rules.data[p].max_chars > 10000 ? 'long form' : `${rules.data[p].max_chars} chars`}{rules.data[p].thread ? ' · threads' : ''}{rules.data[p].media_required ? ' · media' : ''}</span>
                    </button>
                  )
                })}
              </div>
            </fieldset>
            <Input label="Extra instruction (optional)" value={instruction} onChange={(e) => setInstruction(e.target.value)} maxLength={500} placeholder="e.g. practical tone, end with a question" />
            <Button type="submit" className="w-full" loading={generate.isPending} disabled={brief.trim().length < 3 || platforms.length === 0} icon={<Sparkles className="size-4" />}>
              {generate.isPending ? 'Writing drafts...' : `Generate ${platforms.length} ${platforms.length === 1 ? 'draft' : 'drafts'}`}
            </Button>
          </Card>

          {!profile.data.is_confirmed && (
            <p className="rounded-card border border-warning/40 bg-warning/10 p-3 text-sm"><AlertCircle className="mr-1 inline size-4" aria-hidden />
              Your brand profile is not confirmed. <Link to="/brand" className="text-accent hover:underline">Review it</Link> so drafts sound like you.</p>
          )}
          {noFacts && (
            <p className="rounded-card border border-border bg-surface-2 p-3 text-sm text-muted">
              No verified facts yet, so drafts will avoid claims about your results. <Link to="/facts" className="text-accent hover:underline">Add facts</Link> to allow them.</p>
          )}
        </form>

        <section aria-live="polite" className="min-w-0">
          {genErr && (
            <div role="alert" className="mb-4 rounded-card border border-border bg-surface-2 p-4">
              <p className="font-medium">{genErr.status === 503 ? 'AI is not configured' : 'Could not generate drafts'}</p>
              <p className="mt-1 text-muted">{genErr.message}</p>
              <p className="mt-2 text-xs text-muted">{genErr.status === 503
                ? 'Set AI_PROVIDER=claude and ANTHROPIC_API_KEY in backend/.env and restart the backend. Your brief is kept.'
                : 'Nothing was saved. Your brief is kept; try again.'}</p>
            </div>
          )}

          {generate.isPending ? (
            <Card className="space-y-3 p-6" aria-label="Generating"><Skeleton className="h-6 w-1/3" /><Skeleton className="h-40" /><Skeleton className="h-24" /></Card>
          ) : !itemId ? (
            <Card><EmptyState title="No draft open" body="Write a topic on the left and choose platforms. You will get one editable draft per platform, each with its own length, hashtags, call to action and media guidance." /></Card>
          ) : item.isError ? (
            <ErrorState message="Could not open that draft" onRetry={() => void item.refetch()} />
          ) : !item.data ? (
            <Card className="space-y-3 p-6"><Skeleton className="h-6 w-1/3" /><Skeleton className="h-72" /></Card>
          ) : (
            <div>
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <div><h2 className="text-lg">{item.data.title}</h2>
                  <p className="text-xs text-muted">{item.data.mode === 'repurpose' ? 'Repurposed' : 'New idea'}{item.data.pillar ? ` · ${item.data.pillar}` : ''}</p></div>
                <ImportanceBadge importance={item.data.importance} />
              </div>
              {item.data.missing_platforms.length > 0 && (
                <p role="status" className="mb-3 rounded-card border border-warning/40 bg-warning/10 p-3 text-sm">
                  The AI did not return a version for {item.data.missing_platforms.map((p) => PLATFORM_LABEL[p]).join(', ')}. Generate again for those platforms.</p>
              )}
              <div role="tablist" aria-label="Platform versions" className="mb-4 flex gap-1 overflow-x-auto border-b border-border">
                {variants.map((v) => {
                  const on = activeTab?.id === v.id
                  return (
                    <button key={v.id} role="tab" aria-selected={on} onClick={() => setTab(v.platform)}
                      className={cn('relative flex shrink-0 items-center gap-2 px-4 py-2.5 text-sm', on ? 'font-medium text-text' : 'text-muted hover:text-text')}>
                      <span className="size-2 rounded-full" style={{ background: PLATFORM_DOT[v.platform] }} aria-hidden />{PLATFORM_LABEL[v.platform]}
                      {v.status === 'needs_review' && <span className="size-1.5 rounded-full bg-warning" aria-label="Needs review" />}
                      {on && <motion.span layoutId="variant-tab" className="absolute inset-x-0 -bottom-px h-0.5 bg-accent" />}
                    </button>
                  )
                })}
              </div>
              <AnimatePresence mode="wait">
                {activeTab && (
                  <motion.div key={activeTab.id + activeTab.updated_at} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }}>
                    <VariantEditor v={activeTab} rule={rules.data[activeTab.platform]} profile={profile.data} />
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          )}
        </section>
      </div>
    </>
  )
}
