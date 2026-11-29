import { AnimatePresence, motion } from 'framer-motion'
import { AlertCircle, ArrowRight, ChevronDown, History, Link2, PenLine, Plus, Sparkles } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Button } from '../../components/ui/Button'
import { Card } from '../../components/ui/Card'
import { ErrorState, Skeleton } from '../../components/ui/Feedback'
import { ProgressBar } from '../../components/ui/States'
import { ApiError, type ContentItem, type GenerateRequest, type Platform, type SocialAccount } from '../../lib/api'
import { cn, timeAgo } from '../../lib/cn'
import { useAccounts, useContentItem, useContentList, usePlatformRules, useProfile, useFacts, useStudioMutations } from '../../lib/queries'
import { ImportanceBadge, ALL_PLATFORMS, PLATFORM_DOT, PLATFORM_LABEL } from './badges'
import { Composer } from './Composer'
import { PageProfileModal } from './PageProfileModal'
import { useDefaultIdeas } from './IdeaPills'
import { VariantEditor } from './VariantEditor'


const STATUS_TEXT: Record<string, string> = {
  draft: 'Draft', needs_review: 'Needs review', approved: 'Approved', scheduled: 'Scheduled',
  publishing: 'Publishing', published: 'Published', failed: 'Failed', cancelled: 'Cancelled',
}
const STATUS_DOT: Record<string, string> = {
  draft: 'bg-line-strong', cancelled: 'bg-line-strong', needs_review: 'bg-warning', approved: 'bg-brand/60',
  scheduled: 'bg-brand', publishing: 'bg-brand', published: 'bg-success', failed: 'bg-danger',
}

/** One card for the open draft: what it is, the brief it came from, and a tab per platform version with its state. */
function DraftHeader({ item, variants, activeId, accounts, onPick, onEditBrief }: {
  item: ContentItem; variants: ContentItem['variants']; activeId?: string; accounts: SocialAccount[]
  onPick: (p: Platform) => void; onEditBrief: () => void
}) {
  const pageOf = (v: ContentItem['variants'][number]) =>
    accounts.filter((a) => a.platform === v.platform).length > 1
      ? accounts.find((a) => a.id === v.social_account_id)?.display_name ?? '' : ''
  return (
    <Card className="overflow-hidden shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3 p-5">
        <div className="min-w-0 flex-1">
          <p className="eyebrow">{item.mode === 'repurpose' ? 'Repurposed' : 'New idea'}{item.pillar ? ` · ${item.pillar}` : ''} · {variants.length} {variants.length === 1 ? 'version' : 'versions'} · {timeAgo(item.created_at)}</p>
          <h2 className="mt-1.5 font-display text-[24px] font-medium leading-tight tracking-tight">{item.title}</h2>
          {item.brief && <p className="mt-2 line-clamp-2 max-w-3xl text-small text-ink-muted">{item.brief}</p>}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <ImportanceBadge importance={item.importance} />
          <Button type="button" variant="secondary" className="h-8" icon={<PenLine className="size-3.5" />} onClick={onEditBrief}>Edit brief</Button>
        </div>
      </div>
      {variants.length > 1 && (
        <div role="tablist" aria-label="Platform versions" className="scroll-thin flex gap-1.5 overflow-x-auto border-t border-line bg-surface-sunken/40 px-3 py-2.5">
          {variants.map((v) => {
            const on = activeId === v.id
            const page = pageOf(v)
            return (
              <button key={v.id} role="tab" aria-selected={on} onClick={() => onPick(v.platform)}
                className={cn('flex shrink-0 items-center gap-2.5 rounded-input border px-3 py-1.5 text-left transition-[background-color,border-color,box-shadow]',
                  on ? 'border-line-strong/50 bg-surface shadow-xs' : 'border-transparent hover:bg-surface/70')}>
                <span className="grid size-6 place-items-center rounded-md font-display text-[11px] text-white" style={{ background: PLATFORM_DOT[v.platform] }} aria-hidden>{PLATFORM_LABEL[v.platform][0]}</span>
                <span className="leading-tight">
                  <span className={cn('block text-small', on ? 'font-semibold' : 'font-medium text-ink-muted')}>{PLATFORM_LABEL[v.platform]}{page ? ` · ${page}` : ''}</span>
                  <span className="flex items-center gap-1.5 text-caption text-ink-muted"><span className={cn('size-1.5 rounded-full', STATUS_DOT[v.status])} aria-hidden />{STATUS_TEXT[v.status]}</span>
                </span>
              </button>
            )
          })}
        </div>
      )}
    </Card>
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
  const [acct, setAcct] = useState<Partial<Record<Platform, string>>>({})

  const [editPage, setEditPage] = useState<string | null>(null)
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
    if (profile.data.pillars.includes(qPillar)) setPillar(qPillar)
  }, [qPillar, profile.data, itemId])
  // A draft opened from elsewhere (?item=) starts with the composer folded away.
  useEffect(() => { if (itemId) setComposerOpen(false) }, [itemId])

  // Drafts are written only for platforms with a connected (or manual-mode) account.
  const usable = (accounts.data ?? []).filter((a) => a.status === 'connected' || a.status === 'fallback')
  const available = ALL_PLATFORMS.filter((p) => usable.some((a) => a.platform === p))
  const notConnected = ALL_PLATFORMS.filter((p) => !available.includes(p))
  const platforms = (picked ?? available).filter((p) => available.includes(p))
  // The account this post is being written for: the first selected platform with several pages, else the first selected platform.
  const accountsOf = (pl: Platform) => usable.filter((a) => a.platform === pl)
  const chosenOf = (pl: Platform) => accountsOf(pl).find((a) => a.id === acct[pl]) ?? accountsOf(pl)[0]
  const ctxPlatform = platforms.find((pl) => accountsOf(pl).length > 1) ?? platforms[0]
  const ctxPage = ctxPlatform ? chosenOf(ctxPlatform) ?? null : null
  const pagePillars = ctxPage?.pillars ?? []
  const effectivePillars = pagePillars.length ? pagePillars : (profile.data?.pillars ?? [])
  const ideas = useDefaultIdeas(available, !!accounts.data && !!profile.data && !itemId, ctxPage?.id ?? '')
  const briefRef = useRef<HTMLTextAreaElement>(null)
  const variants = item.data?.variants ?? []
  const activeTab = variants.find((v) => v.platform === tab) ?? variants[0]
  const goNext = () => {
    const i = variants.findIndex((x) => x.id === activeTab?.id)
    const order = [...variants.slice(i + 1), ...variants.slice(0, Math.max(i, 0))]
    const next = order.find((x) => x.status !== 'scheduled' && x.status !== 'published')
    if (next) setTab(next.platform)
  }

  // Selecting another page swaps in its audience and topics; a pillar that page does not use is cleared.
  const brandAudience = profile.data?.audience ?? ''
  const pageAudience = ctxPage?.audience ?? ''
  useEffect(() => { setAudience(pageAudience || brandAudience) }, [ctxPage?.id, pageAudience, brandAudience])
  const pillarKey = effectivePillars.join('|')
  useEffect(() => { if (pillar && !effectivePillars.includes(pillar)) setPillar('') }, [pillarKey]) // eslint-disable-line react-hooks/exhaustive-deps

  const submit = (e: FormEvent) => {
    e.preventDefault()
    // Each platform is written for one specific account (page or profile); default to the first.
    const accounts: Record<string, string> = {}
    for (const p of platforms) { const id = acct[p] ?? usable.find((a) => a.platform === p)?.id; if (id) accounts[p] = id }
    const req: GenerateRequest = { mode, brief: brief.trim(), pillar, audience: audience.trim(), platforms, instruction: instruction.trim(), accounts }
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
          <RecentMenu items={recentItems} activeId={itemId} onOpen={(id) => { setTab(null); setParams({ item: id }) }} />
          {folded && <Button onClick={startNew} icon={<Plus className="size-4" />}>New post</Button>}
        </div>
      </header>

      {!folded && (!profile.data.is_confirmed || noFacts) && (
        <div role="note" className="flex flex-wrap items-center gap-x-5 gap-y-1.5 rounded-card border border-line bg-surface-sunken/50 px-4 py-2.5 text-small">
          <span className="inline-flex items-center gap-1.5 font-medium text-ink-muted"><AlertCircle className="size-4" aria-hidden />Before you write</span>
          {!profile.data.is_confirmed && <Link to="/brand" className="text-brand-ink hover:underline">Confirm your brand profile so drafts sound like you</Link>}
          {noFacts && <Link to="/facts" className="text-brand-ink hover:underline">Add a verified fact; until then drafts avoid result claims</Link>}
        </div>
      )}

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
            folded ? null : (
              <Card className="overflow-hidden shadow-sm">
                    <motion.div key="open" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.12 }}>
                      <Composer profile={profile.data} pillars={effectivePillars} page={ctxPage} onEditPage={() => ctxPage && setEditPage(ctxPage.id)} rules={rules.data} usable={usable} available={available} notConnected={notConnected}
                        platforms={platforms} toggle={toggle} acct={acct} setAcct={(pl, id) => setAcct((m) => ({ ...m, [pl]: id }))}
                        mode={mode} setMode={setMode} brief={brief} setBrief={setBrief} briefRef={briefRef}
                        pillar={pillar} setPillar={setPillar} audience={audience} setAudience={setAudience}
                        instruction={instruction} setInstruction={setInstruction}
                        ideas={ideas} onPickIdea={(i) => { setBrief(i.brief); setPicked(null); if (i.pillar && effectivePillars.includes(i.pillar)) setPillar(i.pillar); briefRef.current?.focus() }}
                        busy={generate.isPending} canCancel={!!itemId} onCancel={() => setComposerOpen(false)} onSubmit={submit} />
                    </motion.div>
              </Card>
            )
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
                <DraftHeader item={item.data} variants={variants} activeId={activeTab?.id} accounts={usable} onPick={(p) => setTab(p)} onEditBrief={() => setComposerOpen(true)} />
                {item.data.missing_platforms.length > 0 && (
                  <p role="status" className="my-3 rounded-card border border-warning/40 bg-warning-soft p-3 text-small text-warning-ink">
                    The AI did not return a version for {item.data.missing_platforms.map((p) => PLATFORM_LABEL[p]).join(', ')}. Generate again for those platforms.</p>
                )}
                <div className="h-5" aria-hidden />
                <AnimatePresence mode="wait">
                  {activeTab && (
                    <motion.div key={`${activeTab.id}:${activeTab.body}:${activeTab.cta}:${activeTab.hashtags.join(',')}:${activeTab.media_suggestion}`} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }}>
                      <VariantEditor v={activeTab} rule={rules.data[activeTab.platform]} profile={profile.data} onNext={goNext} plannedAt={params.get('when') ?? undefined} solo={variants.length === 1} />
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            )}
          </section>
        </div>

      </div>
      <PageProfileModal key={editPage ?? 'none'} account={usable.find((a) => a.id === editPage) ?? null} brandAudience={brandAudience} onClose={() => setEditPage(null)} />
    </div>
  )
}
