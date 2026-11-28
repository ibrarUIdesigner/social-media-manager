import { AnimatePresence, motion } from 'framer-motion'
import { AlertCircle, ChevronDown, Lightbulb, PenLine, Sparkles } from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Button } from '../../components/ui/Button'
import { Card } from '../../components/ui/Card'
import { EmptyState, ErrorState, Skeleton } from '../../components/ui/Feedback'
import { ProgressBar } from '../../components/ui/States'
import { ApiError, type GenerateRequest, type Platform } from '../../lib/api'
import { cn } from '../../lib/cn'
import { useAccounts, useContentItem, usePlatformRules, useProfile, useFacts, useStudioMutations } from '../../lib/queries'
import { ImportanceBadge, ALL_PLATFORMS, PLATFORM_DOT, PLATFORM_LABEL } from './badges'
import { VariantEditor } from './VariantEditor'

const selectCls = 'h-9 w-full rounded-input border border-line bg-surface px-2 text-sm shadow-xs focus:border-brand focus:outline-none focus:ring-4 focus:ring-brand/15'
const inputCls = 'h-9 w-full rounded-input border border-line bg-surface px-3 text-sm shadow-xs focus:border-brand focus:outline-none focus:ring-4 focus:ring-brand/15'

export function StudioPage() {
  const [params, setParams] = useSearchParams()
  const itemId = params.get('item')
  const profile = useProfile()
  const facts = useFacts()
  const rules = usePlatformRules()
  const item = useContentItem(itemId)
  const accounts = useAccounts()
  const { generate, ideas } = useStudioMutations()

  const [mode, setMode] = useState<'generate' | 'repurpose'>('generate')
  const [brief, setBrief] = useState('')
  const [pillar, setPillar] = useState('')
  const [audience, setAudience] = useState('')
  const [picked, setPicked] = useState<Platform[] | null>(null) // null = every connected platform
  const [instruction, setInstruction] = useState('')
  const [tab, setTab] = useState<Platform | null>(null)
  const [composerOpen, setComposerOpen] = useState(true)
  const [options, setOptions] = useState(false)

  useEffect(() => { if (profile.data && !audience) setAudience(profile.data.audience) }, [profile.data]) // eslint-disable-line react-hooks/exhaustive-deps
  // A draft opened from elsewhere (?item=) starts with the composer folded away.
  useEffect(() => { if (itemId) setComposerOpen(false) }, [itemId])
  // Drafts are written only for platforms with a connected (or manual-mode) account.
  const available = ALL_PLATFORMS.filter((p) => (accounts.data ?? []).some((a) => a.platform === p && (a.status === 'connected' || a.status === 'fallback')))
  const platforms = (picked ?? available).filter((p) => available.includes(p))
  const variants = item.data?.variants ?? []
  const activeTab = variants.find((v) => v.platform === tab) ?? variants[0]

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const req: GenerateRequest = { mode, brief: brief.trim(), pillar, audience: audience.trim(), platforms, instruction: instruction.trim() }
    generate.mutate(req, { onSuccess: (it) => { setTab(null); setParams({ item: it.id }); setComposerOpen(false) } })
  }
  const toggle = (p: Platform) => setPicked(platforms.includes(p) ? platforms.filter((x) => x !== p) : [...platforms, p])
  const genErr = generate.error instanceof ApiError ? generate.error : null

  if (profile.isError || rules.isError) return <ErrorState message="Could not load the studio" onRetry={() => { void profile.refetch(); void rules.refetch() }} />
  if (!profile.data || !rules.data) return <div className="space-y-3"><Skeleton className="h-8 w-56" /><Skeleton className="h-96" /></div>

  const noFacts = (facts.data ?? []).filter((f) => f.is_active).length === 0
  const folded = !composerOpen && !generate.isPending

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow">Content Studio</p>
          <h1 className="mt-1.5 text-display-md">One idea, a native version for every platform</h1>
        </div>
        <div className="flex flex-wrap gap-2">
          {!profile.data.is_confirmed && (
            <Link to="/brand" className="inline-flex items-center gap-1.5 rounded-full bg-warning-soft px-3 py-1 text-caption text-warning-ink hover:underline">
              <AlertCircle className="size-3.5" aria-hidden />Brand profile not confirmed</Link>
          )}
          {noFacts && (
            <Link to="/facts" className="inline-flex items-center gap-1.5 rounded-full bg-surface-sunken px-3 py-1 text-caption text-ink-muted hover:text-ink hover:underline">
              No verified facts: drafts avoid result claims</Link>
          )}
        </div>
      </header>

      {/* Composer: a wide writing surface that folds away once a draft is open */}
      <form onSubmit={submit}>
        <Card className="overflow-hidden">
          <AnimatePresence initial={false} mode="wait">
            {folded ? (
              <motion.div key="folded" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.12 }}
                className="flex flex-wrap items-center gap-3 px-4 py-3">
                <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-brand-soft text-brand-ink"><PenLine className="size-4" aria-hidden /></span>
                <div className="min-w-0 flex-1">
                  <p className="eyebrow">{mode === 'generate' ? 'Brief' : 'Source'}</p>
                  <p className="truncate text-small">{brief.trim() || item.data?.title || 'Open draft'}</p>
                </div>
                <Button type="button" variant="secondary" onClick={() => setComposerOpen(true)}>Write a new brief</Button>
              </motion.div>
            ) : (
              <motion.div key="open" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.12 }}>
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2.5">
                  <div role="radiogroup" aria-label="Mode" className="flex rounded-input bg-surface-sunken p-1">
                    {(['generate', 'repurpose'] as const).map((m) => (
                      <button key={m} type="button" role="radio" aria-checked={mode === m} onClick={() => setMode(m)}
                        className={cn('relative rounded-xs px-3.5 py-1 text-small font-medium', mode === m ? 'text-ink' : 'text-ink-muted hover:text-ink')}>
                        {mode === m && <motion.span layoutId="mode-pill" className="absolute inset-0 rounded-xs bg-surface shadow-xs" transition={{ type: 'spring', stiffness: 500, damping: 40 }} />}
                        <span className="relative">{m === 'generate' ? 'New idea' : 'Repurpose'}</span>
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center gap-1">
                    {mode === 'generate' && (
                      <Button type="button" variant="secondary" icon={<Lightbulb className="size-4" />} loading={ideas.isPending} disabled={available.length === 0}
                        onClick={() => ideas.mutate({ platforms, focus: brief.trim().slice(0, 300) })}>
                        {ideas.data ? 'More ideas' : 'Suggest ideas'}
                      </Button>
                    )}
                    {itemId && <Button type="button" variant="ghost" onClick={() => setComposerOpen(false)}>Fold away</Button>}
                  </div>
                </div>

                {ideas.isError && (
                  <p role="alert" className="border-b border-line bg-danger-soft px-4 py-2 text-small text-danger-ink">
                    {ideas.error instanceof ApiError ? ideas.error.message : 'Could not get ideas.'}
                  </p>
                )}
                {ideas.data && mode === 'generate' && (
                  <div className="border-b border-line bg-surface-sunken/40 px-4 py-3" aria-label="Post ideas">
                    <p className="mb-2 text-caption text-ink-muted">
                      Based on your brand profile, {ideas.data.based_on.verified_facts} verified fact(s), {ideas.data.based_on.recent_posts} earlier post(s)
                      {ideas.data.based_on.measured_top_posts > 0 ? `, ${ideas.data.based_on.measured_top_posts} measured top post(s)` : ''}
                      {ideas.data.based_on.audience_questions > 0 ? ` and ${ideas.data.based_on.audience_questions} audience question(s)` : ''}. Pick one to fill the brief. Nothing is saved yet. Any text you typed in the brief steered these ideas.
                    </p>
                    <ul className="grid gap-2 md:grid-cols-2">
                      {ideas.data.ideas.map((i) => (
                        <li key={i.title}>
                          <button type="button" onClick={() => { setBrief(i.brief); setPicked(null); if (i.pillar && profile.data.pillars.includes(i.pillar)) setPillar(i.pillar) }}
                            className="h-full w-full rounded-input border border-line bg-surface p-3 text-left shadow-xs transition-[border-color,box-shadow] hover:border-brand/50 hover:shadow-md">
                            <p className="font-medium">{i.title}</p>
                            <p className="mt-1 line-clamp-3 text-small text-ink-muted">{i.brief}</p>
                            {i.why && <p className="mt-1.5 text-caption text-brand-ink">{i.why}</p>}
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                <textarea aria-label={mode === 'generate' ? 'Topic or brief' : 'Source to repurpose'} required minLength={3} maxLength={8000}
                  value={brief} onChange={(e) => setBrief(e.target.value)}
                  placeholder={mode === 'generate' ? 'What do you want to say? e.g. Building an AI-powered business automation workflow' : 'Paste a long post, article or notes. Each platform gets a native rewrite, not a trim.'}
                  className="block min-h-36 w-full resize-y bg-transparent px-5 py-4 font-display text-[19px] leading-8 placeholder:text-ink-muted/60 focus:outline-none" />

                <div className="flex flex-wrap items-center gap-2 border-t border-line bg-surface-sunken/50 px-4 py-3">
                  <fieldset className="flex flex-wrap items-center gap-1.5">
                    <legend className="sr-only">Platforms</legend>
                    {available.length === 0 && (
                      <span className="text-small text-ink-muted">
                        {accounts.data ? <>No platform connected. <Link to="/accounts" className="font-medium text-brand-ink hover:underline">Connect an account</Link> to write drafts.</> : 'Loading accounts...'}
                      </span>
                    )}
                    {available.map((p) => {
                      const on = platforms.includes(p)
                      const r = rules.data[p]
                      return (
                        <button key={p} type="button" role="checkbox" aria-checked={on} onClick={() => toggle(p)}
                          title={`${r.max_chars > 10000 ? 'long form' : `${r.max_chars} chars`}${r.thread ? ' · threads' : ''}${r.media_required ? ' · media required' : ''}`}
                          className={cn('inline-flex h-8 items-center gap-2 rounded-full border px-3 text-small font-medium transition-colors',
                            on ? 'border-brand/40 bg-brand-soft text-brand-ink' : 'border-line bg-surface text-ink-muted hover:border-line-strong/60 hover:text-ink')}>
                          <span className="size-2 rounded-full" style={{ background: PLATFORM_DOT[p] }} aria-hidden />{PLATFORM_LABEL[p]}
                        </button>
                      )
                    })}
                  </fieldset>
                  <button type="button" aria-expanded={options} onClick={() => setOptions((o) => !o)}
                    className="ml-1 inline-flex h-8 items-center gap-1 rounded-full px-2.5 text-small text-ink-muted hover:text-ink">
                    Options<ChevronDown className={cn('size-3.5 transition-transform', options && 'rotate-180')} aria-hidden />
                  </button>
                  <Button type="submit" className="ml-auto" loading={generate.isPending} disabled={brief.trim().length < 3 || platforms.length === 0} icon={<Sparkles className="size-4" />}>
                    {generate.isPending ? 'Writing drafts...' : `Generate ${platforms.length} ${platforms.length === 1 ? 'draft' : 'drafts'}`}
                  </Button>
                </div>

                <AnimatePresence initial={false}>
                  {options && (
                    <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.18 }} className="overflow-hidden">
                      <div className="grid gap-4 border-t border-line px-4 py-4 sm:grid-cols-3">
                        <div className="space-y-1.5">
                          <label htmlFor="pillar" className="block text-small font-medium">Content pillar</label>
                          <select id="pillar" value={pillar} onChange={(e) => setPillar(e.target.value)} className={selectCls}>
                            <option value="">No specific pillar</option>
                            {profile.data.pillars.map((p) => <option key={p} value={p}>{p}</option>)}
                          </select>
                        </div>
                        <div className="space-y-1.5">
                          <label htmlFor="aud" className="block text-small font-medium">Target audience</label>
                          <input id="aud" value={audience} onChange={(e) => setAudience(e.target.value)} maxLength={1000} className={inputCls} />
                        </div>
                        <div className="space-y-1.5">
                          <label htmlFor="ins" className="block text-small font-medium">Extra instruction</label>
                          <input id="ins" value={instruction} onChange={(e) => setInstruction(e.target.value)} maxLength={500} placeholder="e.g. practical tone, end with a question" className={inputCls} />
                        </div>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </motion.div>
            )}
          </AnimatePresence>
        </Card>
      </form>

      <section aria-live="polite" className="min-w-0">
        {genErr && (
          <div role="alert" className="mb-4 rounded-card border border-line bg-surface-sunken p-4">
            <p className="font-medium">{genErr.status === 503 ? 'AI is not configured' : 'Could not generate drafts'}</p>
            <p className="mt-1 text-ink-muted">{genErr.message}</p>
            <p className="mt-2 text-xs text-ink-muted">{genErr.status === 503
              ? 'Set AI_PROVIDER=claude and ANTHROPIC_API_KEY in backend/.env and restart the backend. Your brief is kept.'
              : 'Nothing was saved. Your brief is kept; try again.'}</p>
          </div>
        )}

        {generate.isPending ? (
          <Card className="space-y-4 p-6" aria-label="Generating">
            <div className="flex items-center gap-3">
              <span className="grid size-9 place-items-center rounded-full bg-brand-soft text-brand-ink"><Sparkles className="size-4 animate-pulse" aria-hidden /></span>
              <div className="min-w-0 flex-1">
                <p className="font-semibold">Writing {platforms.length} {platforms.length === 1 ? 'draft' : 'drafts'}</p>
                <p className="truncate text-caption text-ink-muted">{platforms.map((p) => PLATFORM_LABEL[p]).join(' · ')}, then checking every claim against your verified facts</p>
              </div>
            </div>
            <ProgressBar label="Generating drafts" />
            <Skeleton className="h-40" /><Skeleton className="h-24" />
          </Card>
        ) : !itemId ? (
          <Card>
            <EmptyState title="Your drafts will appear here"
              body="Write a brief above and pick platforms. You get one editable draft per platform, each with its own length, hashtags, call to action and media guidance, checked against your verified facts." />
          </Card>
        ) : item.isError ? (
          <ErrorState message="Could not open that draft" error={item.error} onRetry={() => void item.refetch()} />
        ) : !item.data ? (
          <Card className="space-y-3 p-6"><Skeleton className="h-6 w-1/3" /><Skeleton className="h-72" /></Card>
        ) : (
          <div>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-h2">{item.data.title}</h2>
                <p className="text-caption text-ink-muted">{item.data.mode === 'repurpose' ? 'Repurposed' : 'New idea'}{item.data.pillar ? ` · ${item.data.pillar}` : ''}</p>
              </div>
              <ImportanceBadge importance={item.data.importance} />
            </div>
            {item.data.missing_platforms.length > 0 && (
              <p role="status" className="mb-3 rounded-card border border-warning/40 bg-warning-soft p-3 text-small text-warning-ink">
                The AI did not return a version for {item.data.missing_platforms.map((p) => PLATFORM_LABEL[p]).join(', ')}. Generate again for those platforms.</p>
            )}
            <div role="tablist" aria-label="Platform versions" className="mb-4 inline-flex max-w-full gap-1 overflow-x-auto rounded-full border border-line bg-surface p-1 shadow-xs">
              {variants.map((v) => {
                const on = activeTab?.id === v.id
                return (
                  <button key={v.id} role="tab" aria-selected={on} onClick={() => setTab(v.platform)}
                    className={cn('relative flex shrink-0 items-center gap-2 rounded-full px-4 py-1.5 text-small font-medium', on ? 'text-brand-on' : 'text-ink-muted hover:text-ink')}>
                    {on && <motion.span layoutId="variant-tab" className="absolute inset-0 rounded-full bg-brand" transition={{ type: 'spring', stiffness: 500, damping: 40 }} />}
                    <span className="relative size-2 rounded-full ring-2 ring-white/70" style={{ background: PLATFORM_DOT[v.platform] }} aria-hidden />
                    <span className="relative">{PLATFORM_LABEL[v.platform]}</span>
                    {v.status === 'needs_review' && <span className="relative size-1.5 rounded-full bg-warning" aria-label="Needs review" />}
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
  )
}
