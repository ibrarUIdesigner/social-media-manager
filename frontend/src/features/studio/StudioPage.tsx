import { AnimatePresence, motion } from 'framer-motion'
import { AlertCircle, ArrowRight, Check, ChevronDown, History, Link2, PenLine, Plus, Sparkles } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Button } from '../../components/ui/Button'
import { Card } from '../../components/ui/Card'
import { Segmented } from '../../components/ui/Controls'
import { ErrorState, Skeleton } from '../../components/ui/Feedback'
import { ProgressBar } from '../../components/ui/States'
import { ApiError, type ContentItem, type GenerateRequest, type Platform } from '../../lib/api'
import { cn, timeAgo } from '../../lib/cn'
import { useAccounts, useContentItem, useContentList, usePlatformRules, useProfile, useFacts, useStudioMutations } from '../../lib/queries'
import { ImportanceBadge, ALL_PLATFORMS, PLATFORM_DOT, PLATFORM_LABEL } from './badges'
import { IdeaPills, useDefaultIdeas } from './IdeaPills'
import { VariantEditor } from './VariantEditor'

const selectCls = 'h-9 w-full rounded-input border border-line bg-surface px-2 text-sm shadow-xs focus:border-brand focus:outline-none focus:ring-4 focus:ring-brand/15'
const inputCls = 'h-9 w-full rounded-input border border-line bg-surface px-3 text-sm shadow-xs focus:border-brand focus:outline-none focus:ring-4 focus:ring-brand/15'

/** Numbered section header used to walk through the composer. */
function Step({ n, title, hint, done }: { n: number; title: string; hint?: string; done?: boolean }) {
  return (
    <div className="flex items-start gap-3">
      <span className={cn('mt-0.5 grid size-6 shrink-0 place-items-center rounded-full text-caption font-semibold transition-colors',
        done ? 'bg-success text-white' : 'bg-brand-soft text-brand-ink')}>{done ? <Check className="size-3.5" aria-hidden /> : n}</span>
      <div className="min-w-0">
        <h2 className="text-body-lg font-semibold leading-6">{title}</h2>
        {hint && <p className="text-caption text-ink-muted">{hint}</p>}
      </div>
    </div>
  )
}

/** Header dropdown: jump to any recent piece of work without giving up page width. */
function RecentMenu({ items, activeId, onOpen }: { items: ContentItem[]; activeId: string | null; onOpen: (id: string) => void }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const off = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false) }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', off); document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('mousedown', off); document.removeEventListener('keydown', esc) }
  }, [open])
  return (
    <div ref={ref} className="relative">
      <Button type="button" variant="secondary" aria-haspopup="true" aria-expanded={open} onClick={() => setOpen((o) => !o)} icon={<History className="size-4" />}>
        Recent<ChevronDown className={cn('size-3.5 transition-transform', open && 'rotate-180')} aria-hidden />
      </Button>
      {open && (
        <div className="absolute right-0 z-30 mt-2 w-80 max-w-[calc(100vw-2rem)] overflow-hidden rounded-card border border-line bg-surface shadow-lg">
          <div className="flex items-center justify-between border-b border-line px-3 py-2">
            <p className="eyebrow">Recent drafts</p>
            <Link to="/drafts" onClick={() => setOpen(false)} className="text-caption font-medium text-brand-ink hover:underline">View all</Link>
          </div>
          {items.length === 0 ? <p className="px-3 py-4 text-small text-ink-muted">Nothing written yet.</p> : (
            <ul className="scroll-thin max-h-80 overflow-y-auto p-1">
              {items.map((it) => (
                <li key={it.id}>
                  <button type="button" aria-current={it.id === activeId ? 'true' : undefined} onClick={() => { setOpen(false); onOpen(it.id) }}
                    className={cn('w-full rounded-input px-2.5 py-2 text-left transition-colors', it.id === activeId ? 'bg-brand-soft' : 'hover:bg-surface-sunken')}>
                    <span className={cn('block truncate text-small', it.id === activeId ? 'font-semibold text-brand-ink' : 'font-medium')}>{it.title}</span>
                    <span className="mt-0.5 flex items-center gap-1.5 text-caption text-ink-muted">
                      <span className="flex gap-0.5">{it.variants.map((v) => <span key={v.id} className="size-1.5 rounded-full" style={{ background: PLATFORM_DOT[v.platform] }} aria-hidden />)}</span>
                      {timeAgo(it.created_at)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}

/** Shown under the composer when no draft is open: the last few drafts, one click to resume. */
function ResumeStrip({ items, onOpen }: { items: ContentItem[]; onOpen: (id: string) => void }) {
  if (items.length === 0) {
    return (
      <Card className="border-dashed px-6 py-8 text-center shadow-none">
        <p className="font-medium">Your drafts will appear here</p>
        <p className="mx-auto mt-1 max-w-sm text-small text-ink-muted">Pick an idea or write a brief, choose platforms and generate. You get one editable version per platform; an image prompt is one click away on each.</p>
      </Card>
    )
  }
  return (
    <section aria-label="Pick up where you left off" className="space-y-2.5">
      <div className="flex items-center justify-between">
        <h2 className="eyebrow">Pick up where you left off</h2>
        <Link to="/drafts" className="inline-flex items-center gap-1 text-small font-medium text-brand-ink hover:underline">All drafts <ArrowRight className="size-3.5" aria-hidden /></Link>
      </div>
      <ul className="grid gap-2.5 md:grid-cols-3">
        {items.slice(0, 3).map((it) => (
          <li key={it.id}>
            <button type="button" onClick={() => onOpen(it.id)} className="group flex h-full w-full flex-col rounded-card border border-line bg-surface p-3.5 text-left shadow-xs transition-[border-color,box-shadow] hover:border-line-strong hover:shadow-sm">
              <span className="line-clamp-1 text-small font-semibold">{it.title}</span>
              <span className="mt-1 line-clamp-2 text-caption text-ink-muted">{it.variants[0]?.body}</span>
              <span className="mt-3 flex items-center gap-1.5 text-caption text-ink-muted">
                <span className="flex gap-0.5">{it.variants.map((v) => <span key={v.id} className="size-2 rounded-full" style={{ background: PLATFORM_DOT[v.platform] }} aria-hidden />)}</span>
                {timeAgo(it.created_at)}
                <ArrowRight className="ml-auto size-3.5 opacity-0 transition-opacity group-hover:opacity-100" aria-hidden />
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}

export function StudioPage() {
  const [params, setParams] = useSearchParams()
  const itemId = params.get('item')
  const profile = useProfile()
  const facts = useFacts()
  const rules = usePlatformRules()
  const item = useContentItem(itemId)
  const accounts = useAccounts()
  const recent = useContentList({})
  const { generate } = useStudioMutations()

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
  // Other pages launch the studio with context (?brief=&pillar=&platform=&mode=&from=), so insight becomes a draft in one click.
  const qBrief = params.get('brief')
  const qPillar = params.get('pillar')
  const qPlatform = params.get('platform')
  const qMode = params.get('mode')
  const from = params.get('from')
  useEffect(() => {
    if (itemId) return
    if (qBrief) { setBrief(qBrief.slice(0, 8000)); setComposerOpen(true) }
    if (qMode === 'repurpose' || qMode === 'generate') setMode(qMode)
    if (qPlatform) {
      const want = qPlatform.split(',').filter((p): p is Platform => (ALL_PLATFORMS as string[]).includes(p))
      if (want.length) setPicked(want)
    }
  }, [qBrief, qMode, qPlatform, itemId])
  useEffect(() => {
    if (itemId || !qPillar || !profile.data) return
    if (profile.data.pillars.includes(qPillar)) { setPillar(qPillar); setOptions(true) }
  }, [qPillar, profile.data, itemId])
  // A draft opened from elsewhere (?item=) starts with the composer folded away.
  useEffect(() => { if (itemId) setComposerOpen(false) }, [itemId])

  // Drafts are written only for platforms with a connected (or manual-mode) account.
  const usable = (accounts.data ?? []).filter((a) => a.status === 'connected' || a.status === 'fallback')
  const available = ALL_PLATFORMS.filter((p) => usable.some((a) => a.platform === p))
  const notConnected = ALL_PLATFORMS.filter((p) => !available.includes(p))
  const platforms = (picked ?? available).filter((p) => available.includes(p))
  const ideas = useDefaultIdeas(available, !!accounts.data && !!profile.data && !itemId)
  const briefRef = useRef<HTMLTextAreaElement>(null)
  const variants = item.data?.variants ?? []
  const activeTab = variants.find((v) => v.platform === tab) ?? variants[0]
  const accountFor = (p: Platform) => usable.find((a) => a.platform === p)
  const goNext = () => {
    const i = variants.findIndex((x) => x.id === activeTab?.id)
    const order = [...variants.slice(i + 1), ...variants.slice(0, Math.max(i, 0))]
    const next = order.find((x) => x.status !== 'scheduled' && x.status !== 'published')
    if (next) setTab(next.platform)
  }

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const req: GenerateRequest = { mode, brief: brief.trim(), pillar, audience: audience.trim(), platforms, instruction: instruction.trim() }
    generate.mutate(req, { onSuccess: (it) => { setTab(null); setParams({ item: it.id }); setComposerOpen(false) } })
  }
  const toggle = (p: Platform) => setPicked(platforms.includes(p) ? platforms.filter((x) => x !== p) : [...platforms, p])
  const startNew = () => { setParams({}); setComposerOpen(true); setBrief(''); generate.reset() }
  const genErr = generate.error instanceof ApiError ? generate.error : null

  if (profile.isError || rules.isError) return <ErrorState message="Could not load the studio" error={profile.error ?? rules.error} onRetry={() => { void profile.refetch(); void rules.refetch() }} />
  if (!profile.data || !rules.data) return <div className="space-y-3"><Skeleton className="h-8 w-56" /><Skeleton className="h-96" /></div>

  const noFacts = (facts.data ?? []).filter((f) => f.is_active).length === 0
  const folded = !composerOpen && !generate.isPending
  const noAccounts = !!accounts.data && available.length === 0
  const briefOk = brief.trim().length >= 3
  const recentItems = (recent.data ?? []).slice(0, 8)

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow">Content Studio</p>
          <h1 className="mt-1.5 text-display-md">Write once, post natively everywhere</h1>
          <p className="mt-1 text-small text-ink-muted">Describe the idea, pick where it goes, then review each platform version.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!profile.data.is_confirmed && (
            <Link to="/brand" className="inline-flex items-center gap-1.5 rounded-full bg-warning-soft px-3 py-1 text-caption text-warning-ink hover:underline">
              <AlertCircle className="size-3.5" aria-hidden />Brand profile not confirmed</Link>
          )}
          {noFacts && (
            <Link to="/facts" className="inline-flex items-center gap-1.5 rounded-full bg-surface-sunken px-3 py-1 text-caption text-ink-muted hover:text-ink hover:underline">
              No verified facts: drafts avoid result claims</Link>
          )}
          <RecentMenu items={recentItems} activeId={itemId} onOpen={(id) => { setTab(null); setParams({ item: id }) }} />
          {folded && <Button onClick={startNew} icon={<Plus className="size-4" />}>New post</Button>}
        </div>
      </header>

      {from && !itemId && (
        <p role="status" className="rounded-card border border-brand/25 bg-brand-soft px-4 py-2.5 text-small text-brand-ink">
          Started from {from}. Edit the brief if you want, then generate.
        </p>
      )}

      <div>
        <div className="min-w-0 space-y-5">
          {/* No connected platform: nothing can be written, so say so plainly */}
          {noAccounts ? (
            <Card className="overflow-hidden">
              <div className="flex flex-col items-center gap-3 px-6 py-14 text-center">
                <span className="grid size-12 place-items-center rounded-full bg-brand-soft text-brand-ink"><Link2 className="size-5" aria-hidden /></span>
                <h2 className="font-display text-xl">Connect a platform to start writing</h2>
                <p className="max-w-sm text-small text-ink-muted">Drafts are written only for platforms you have connected, so every version fits an account you can actually post to.</p>
                <Link to="/accounts"><Button icon={<Link2 className="size-4" />}>Connect an account</Button></Link>
              </div>
            </Card>
          ) : (
            <form onSubmit={submit}>
              <Card className="overflow-hidden">
                <AnimatePresence initial={false} mode="wait">
                  {folded ? (
                    <motion.div key="folded" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.12 }}
                      className="flex flex-wrap items-center gap-3 px-4 py-3">
                      <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-brand-soft text-brand-ink"><PenLine className="size-4" aria-hidden /></span>
                      <div className="min-w-0 flex-1">
                        <p className="eyebrow">{(item.data?.mode ?? mode) === 'generate' ? 'Brief' : 'Source'}</p>
                        <p className="truncate text-small">{item.data?.brief || brief.trim() || item.data?.title || 'Open draft'}</p>
                      </div>
                      <Button type="button" variant="secondary" onClick={() => setComposerOpen(true)}>Edit brief</Button>
                    </motion.div>
                  ) : (
                    <motion.div key="open" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.12 }} className="divide-y divide-line">
                      {/* 1 · Brief */}
                      <section className="space-y-3 p-5" aria-label="Step 1: brief">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <Step n={1} done={briefOk} title={mode === 'generate' ? 'What do you want to say?' : 'What should be repurposed?'}
                            hint={mode === 'generate' ? 'A topic, a point of view, or rough notes.' : 'Paste a long post or article. Each platform gets a native rewrite.'} />
                          <div className="flex flex-wrap items-center gap-2">
                            <Segmented name="studio-mode" label="Mode" value={mode} onChange={setMode}
                              options={[{ value: 'generate', label: 'New idea' }, { value: 'repurpose', label: 'Repurpose' }]} />
                          </div>
                        </div>

                        {mode === 'generate' && (
                          <IdeaPills ideas={ideas} pillars={profile.data.pillars} audience={profile.data.audience} selectedBrief={brief}
                            onPick={(i) => { setBrief(i.brief); setPicked(null); if (i.pillar && profile.data.pillars.includes(i.pillar)) setPillar(i.pillar); briefRef.current?.focus() }} />
                        )}

                        <textarea ref={briefRef} aria-label={mode === 'generate' ? 'Topic or brief' : 'Source to repurpose'} required minLength={3} maxLength={8000}
                          value={brief} onChange={(e) => setBrief(e.target.value)}
                          placeholder={mode === 'generate' ? 'e.g. Building an AI-powered business automation workflow' : 'Paste your long post, article or notes here...'}
                          className="block min-h-32 w-full resize-y rounded-card border border-line bg-surface px-4 py-3 font-display text-[18px] leading-7 shadow-xs placeholder:text-ink-muted/60 focus:border-brand focus:outline-none focus:ring-4 focus:ring-brand/15" />
                      </section>

                      {/* 2 · Platforms (connected only) */}
                      <section className="space-y-3 p-5" aria-label="Step 2: platforms">
                        <Step n={2} done={platforms.length > 0} title="Where will it be posted?" hint="Only your connected platforms are listed. One native version is written for each." />
                        {!accounts.data ? <Skeleton className="h-16" /> : (
                          <fieldset>
                            <legend className="sr-only">Platforms</legend>
                            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                              {available.map((p) => {
                                const on = platforms.includes(p)
                                const r = rules.data[p]
                                const a = accountFor(p)
                                return (
                                  <button key={p} type="button" role="checkbox" aria-checked={on} onClick={() => toggle(p)}
                                    title={`${r.max_chars > 10000 ? 'long form' : `${r.max_chars} chars`}${r.thread ? ' · threads' : ''}${r.media_required ? ' · media required' : ''}`}
                                    className={cn('relative flex flex-col items-start gap-0.5 rounded-card border p-3 text-left transition-colors',
                                      on ? 'border-brand/50 bg-brand-soft/60' : 'border-line bg-surface hover:border-line-strong')}>
                                    <span className="flex w-full items-center gap-2 text-small font-medium">
                                      <span className="size-2.5 rounded-full" style={{ background: PLATFORM_DOT[p] }} aria-hidden />{PLATFORM_LABEL[p]}
                                      <span className={cn('ml-auto grid size-4.5 place-items-center rounded-full border transition-colors', on ? 'border-brand bg-brand text-brand-on' : 'border-line-strong/60')} aria-hidden>
                                        {on && <Check className="size-3" />}
                                      </span>
                                    </span>
                                    <span className="max-w-full truncate text-caption text-ink-muted">{a?.mode === 'fallback' ? 'Manual posting' : a?.handle || a?.display_name || 'Connected'}</span>
                                    <span className="text-caption text-ink-muted">{r.max_chars > 10000 ? 'Long form' : `${r.max_chars} chars`}{r.media_required ? ' · media needed' : ''}</span>
                                  </button>
                                )
                              })}
                            </div>
                            {notConnected.length > 0 && (
                              <p className="mt-2 text-caption text-ink-muted">
                                Not connected: {notConnected.map((p) => PLATFORM_LABEL[p]).join(', ')}.{' '}
                                <Link to="/accounts" className="font-medium text-brand-ink hover:underline">Connect more</Link>
                              </p>
                            )}
                          </fieldset>
                        )}
                      </section>

                      {/* 3 · Generate */}
                      <section className="space-y-3 bg-surface-sunken/40 p-5" aria-label="Step 3: generate">
                        <div className="flex flex-wrap items-center gap-3">
                          <Step n={3} title="Generate drafts" hint="One native version per platform. Image prompts are one click away on each." />
                          <button type="button" aria-expanded={options} onClick={() => setOptions((o) => !o)}
                            className="inline-flex h-8 items-center gap-1 rounded-full px-2.5 text-small text-ink-muted hover:text-ink">
                            Options<ChevronDown className={cn('size-3.5 transition-transform', options && 'rotate-180')} aria-hidden />
                          </button>
                          <div className="ml-auto flex items-center gap-2">
                            {itemId && <Button type="button" variant="ghost" onClick={() => setComposerOpen(false)}>Cancel</Button>}
                            <Button type="submit" loading={generate.isPending} disabled={!briefOk || platforms.length === 0} icon={<Sparkles className="size-4" />}>
                              {generate.isPending ? 'Writing drafts...' : `Generate ${platforms.length} ${platforms.length === 1 ? 'draft' : 'drafts'}`}
                            </Button>
                          </div>
                        </div>
                        <AnimatePresence initial={false}>
                          {options && (
                            <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.18 }} className="overflow-hidden">
                              <div className="grid gap-4 pt-1 sm:grid-cols-3">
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
                      </section>
                    </motion.div>
                  )}
                </AnimatePresence>
              </Card>
            </form>
          )}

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
              noAccounts ? null : (
                <ResumeStrip items={recentItems} onOpen={(id) => { setTab(null); setParams({ item: id }) }} />
              )
            ) : item.isError ? (
              <ErrorState message="Could not open that draft" error={item.error} onRetry={() => void item.refetch()} />
            ) : !item.data ? (
              <Card className="space-y-3 p-6"><Skeleton className="h-6 w-1/3" /><Skeleton className="h-72" /></Card>
            ) : (
              <div>
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-h2">{item.data.title}</h2>
                    <p className="text-caption text-ink-muted">{item.data.mode === 'repurpose' ? 'Repurposed' : 'New idea'}{item.data.pillar ? ` · ${item.data.pillar}` : ''} · {variants.length} {variants.length === 1 ? 'version' : 'versions'}</p>
                  </div>
                  <ImportanceBadge importance={item.data.importance} />
                </div>
                {item.data.missing_platforms.length > 0 && (
                  <p role="status" className="mb-3 rounded-card border border-warning/40 bg-warning-soft p-3 text-small text-warning-ink">
                    The AI did not return a version for {item.data.missing_platforms.map((p) => PLATFORM_LABEL[p]).join(', ')}. Generate again for those platforms.</p>
                )}
                {variants.length > 1 && <div role="tablist" aria-label="Platform versions" className="mb-4 inline-flex max-w-full gap-1 overflow-x-auto rounded-full border border-line bg-surface p-1 shadow-xs">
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
                </div>}
                <AnimatePresence mode="wait">
                  {activeTab && (
                    <motion.div key={`${activeTab.id}:${activeTab.body}:${activeTab.cta}:${activeTab.hashtags.join(',')}:${activeTab.media_suggestion}`} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }}>
                      <VariantEditor v={activeTab} rule={rules.data[activeTab.platform]} profile={profile.data} onNext={goNext} />
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            )}
          </section>
        </div>

      </div>
    </div>
  )
}
