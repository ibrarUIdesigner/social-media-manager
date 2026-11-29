import { Check, Link2, Pencil, Sparkles } from 'lucide-react'
import type { FormEvent, RefObject } from 'react'
import { Link } from 'react-router-dom'
import { Button } from '../../components/ui/Button'
import { Segmented } from '../../components/ui/Controls'
import type { BrandProfile, Platform, PlatformRule, PostIdea, SocialAccount } from '../../lib/api'
import { cn } from '../../lib/cn'
import { IdeaPills, type useDefaultIdeas } from './IdeaPills'
import { PLATFORM_DOT, PLATFORM_LABEL } from './badges'
import { useAiConfig } from '../../lib/queries'
import type { AiRouteInfo } from '../../lib/api'

/** The model that will answer, from the route the owner configured (never guessed). */
function ModelNote({ task }: { task: string }) {
  const cfg = useAiConfig()
  const route: AiRouteInfo | undefined = cfg.data?.routes.find((r) => r.task === task) ?? cfg.data?.routes.find((r) => r.task === 'default')
  const chain = route?.effective.chain ?? []
  const first = chain.find((c) => c.role === 'primary')
  const fb = chain.filter((c) => c.role === 'fallback').length
  if (!cfg.data) return null
  return (
    <p className="basis-full text-caption text-ink-muted">
      {first ? <>Written by <span className="font-medium text-ink">{first.model}</span> via {first.provider}{fb ? ` · ${fb} fallback${fb > 1 ? 's' : ''}` : ''}</> : <>No AI model is ready. <Link to="/ai" className="font-medium text-brand-ink hover:underline">Set one up</Link></>}
    </p>
  )
}


const TONES = ['Practical', 'Story-led', 'Contrarian', 'Beginner-friendly', 'Ends with a question']
const chip = (on: boolean) => cn(
  'inline-flex h-8 items-center rounded-full border px-3 text-small transition-colors',
  on ? 'border-brand/50 bg-brand-soft font-medium text-brand-ink' : 'border-line bg-surface text-ink-muted hover:border-line-strong hover:text-ink')
const field = 'h-9 w-full rounded-input border border-line bg-surface px-3 text-small shadow-xs transition-[border-color,box-shadow] hover:border-line-strong/60 focus:border-brand focus:outline-none focus:ring-4 focus:ring-brand/15'

export const pageName = (a: SocialAccount) => a.display_name || a.handle || 'Account'

function Row({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-2 sm:grid-cols-[8.5rem_minmax(0,1fr)] sm:gap-5">
      <div className="pt-1"><p className="text-small font-medium">{label}</p>{hint && <p className="text-caption text-ink-muted">{hint}</p>}</div>
      <div className="min-w-0">{children}</div>
    </div>
  )
}

export interface ComposerProps {
  profile: BrandProfile
  pillars: string[]
  page: SocialAccount | null
  onEditPage: () => void
  rules: Record<Platform, PlatformRule>
  usable: SocialAccount[]
  available: Platform[]
  notConnected: Platform[]
  platforms: Platform[]
  toggle: (p: Platform) => void
  acct: Partial<Record<Platform, string>>
  setAcct: (p: Platform, id: string) => void
  mode: 'generate' | 'repurpose'
  setMode: (m: 'generate' | 'repurpose') => void
  brief: string
  setBrief: (v: string) => void
  briefRef: RefObject<HTMLTextAreaElement | null>
  pillar: string
  setPillar: (v: string) => void
  audience: string
  setAudience: (v: string) => void
  instruction: string
  setInstruction: (v: string) => void
  ideas: ReturnType<typeof useDefaultIdeas>
  onPickIdea: (i: PostIdea) => void
  busy: boolean
  canCancel: boolean
  onCancel: () => void
  onSubmit: (e: FormEvent) => void
}

/** The brief, where it goes (down to the page or profile), and how it should sound. All choices visible, none hidden behind a toggle. */
export function Composer(p: ComposerProps) {
  const briefOk = p.brief.trim().length >= 3
  const accountsOf = (pl: Platform) => p.usable.filter((a) => a.platform === pl)
  const chosen = (pl: Platform) => accountsOf(pl).find((a) => a.id === p.acct[pl]) ?? accountsOf(pl)[0]
  const brandAudience = p.profile.audience
  const summary = p.platforms.map((pl) => {
    const list = accountsOf(pl)
    return list.length > 1 ? `${PLATFORM_LABEL[pl]} (${pageName(chosen(pl))})` : PLATFORM_LABEL[pl]
  }).join(', ')

  return (
    <form onSubmit={p.onSubmit} className="divide-y divide-line">
      {/* Brief */}
      <section className="space-y-3 p-5" aria-label="Brief">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-body-lg font-semibold">{p.mode === 'generate' ? 'What do you want to say?' : 'What should be repurposed?'}</h2>
          <Segmented name="studio-mode" label="Mode" value={p.mode} onChange={p.setMode}
            options={[{ value: 'generate', label: 'New idea' }, { value: 'repurpose', label: 'Repurpose' }]} />
        </div>
        <textarea ref={p.briefRef} aria-label={p.mode === 'generate' ? 'Topic or brief' : 'Source to repurpose'} required minLength={3} maxLength={8000}
          value={p.brief} onChange={(e) => p.setBrief(e.target.value)}
          placeholder={p.mode === 'generate' ? 'A topic, a point of view, or rough notes...' : 'Paste your long post, article or notes here...'}
          onKeyDown={(e) => { if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') { e.preventDefault(); e.currentTarget.form?.requestSubmit() } }}
          className="block min-h-32 w-full resize-y rounded-card border border-line bg-surface px-4 py-3 font-display text-[18px] leading-7 shadow-xs placeholder:text-ink-muted/60 focus:border-brand focus:outline-none focus:ring-4 focus:ring-brand/15" />
        <div className="-mt-1 flex items-center justify-between text-caption text-ink-muted max-sm:justify-end">
          <span className="hidden sm:inline"><kbd className="rounded-xs border border-line bg-surface-sunken px-1.5 font-mono text-[11px]">Ctrl</kbd> + <kbd className="rounded-xs border border-line bg-surface-sunken px-1.5 font-mono text-[11px]">Enter</kbd> to generate</span>
          <span className="tabular">{p.brief.length.toLocaleString()} / 8,000</span>
        </div>
        {p.mode === 'generate' && (
          <IdeaPills ideas={p.ideas} pillars={p.pillars} audience={brandAudience} selectedBrief={p.brief} onPick={p.onPickIdea} />
        )}
      </section>

      {/* Where */}
      <section className="space-y-3 p-5" aria-label="Where it will be posted">
        <div>
          <h2 className="text-body-lg font-semibold">Post to</h2>
          <p className="text-caption text-ink-muted">Each platform gets its own native version, written for the account you pick.</p>
        </div>
        <fieldset>
          <legend className="sr-only">Platforms and pages</legend>
          <div className="grid items-start gap-2.5 sm:grid-cols-2">
            {p.available.map((pl) => {
              const on = p.platforms.includes(pl)
              const list = accountsOf(pl)
              const cur = chosen(pl)
              const r = p.rules[pl]
              return (
                <div key={pl} className={cn('rounded-card border transition-colors', on ? 'border-brand/50 bg-brand-soft/40' : 'border-line bg-surface')}>
                  <button type="button" role="checkbox" aria-checked={on} onClick={() => p.toggle(pl)} className="flex w-full items-center gap-3 p-3 text-left">
                    <span className="grid size-9 shrink-0 place-items-center rounded-lg font-display text-base text-white" style={{ background: PLATFORM_DOT[pl] }} aria-hidden>{PLATFORM_LABEL[pl][0]}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-small font-medium">{PLATFORM_LABEL[pl]}</span>
                      <span className="block truncate text-caption text-ink-muted">
                        {cur?.mode === 'fallback' ? 'Manual posting' : pageName(cur)}{list.length > 1 ? ` · ${list.length} pages` : ''}
                        {' · '}{r.max_chars > 10000 ? 'long form' : `${r.max_chars} chars`}{r.media_required ? ' · media needed' : ''}
                      </span>
                    </span>
                    <span className={cn('grid size-5 shrink-0 place-items-center rounded-full border transition-colors', on ? 'border-brand bg-brand text-brand-on' : 'border-line-strong/60')} aria-hidden>{on && <Check className="size-3" />}</span>
                  </button>
                  {on && list.length > 1 && (
                    <div className="border-t border-line/70 px-3 pb-3 pt-2.5" role="radiogroup" aria-label={`${PLATFORM_LABEL[pl]} page`}>
                      <p className="mb-1.5 text-caption text-ink-muted">Write this one for</p>
                      <div className="flex flex-wrap gap-1.5">
                        {list.map((a) => (
                          <button key={a.id} type="button" role="radio" aria-checked={cur?.id === a.id} onClick={() => p.setAcct(pl, a.id)} className={chip(cur?.id === a.id)}>
                            {pageName(a)}{a.mode === 'fallback' ? ' (manual)' : ''}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
          {p.notConnected.length > 0 && (
            <p className="mt-2.5 text-caption text-ink-muted">
              Not connected: {p.notConnected.map((x) => PLATFORM_LABEL[x]).join(', ')}.{' '}
              <Link to="/accounts" className="inline-flex items-center gap-1 font-medium text-brand-ink hover:underline"><Link2 className="size-3" aria-hidden />Connect more</Link>
            </p>
          )}
        </fieldset>
      </section>

      {/* Direction */}
      <section className="space-y-4 bg-surface-sunken/40 p-5" aria-label="Direction">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-body-lg font-semibold">Direction</h2>
            <p className="text-caption text-ink-muted">Optional. Defaults come from your brand profile, or from the selected page.</p>
          </div>
          {p.page && (
            <button type="button" onClick={p.onEditPage} className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-3 py-1 text-caption transition-colors hover:border-line-strong">
              <span className="size-2 rounded-full" style={{ background: PLATFORM_DOT[p.page.platform] }} aria-hidden />
              <span className="font-medium">{pageName(p.page)}</span>
              <span className="text-ink-muted">{p.page.audience || p.page.pillars.length || p.page.focus ? 'page profile applied' : 'add page profile'}</span>
              <Pencil className="size-3 text-ink-muted" aria-hidden />
            </button>
          )}
        </div>
        <Row label="Content pillar">
          <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Content pillar">
            <button type="button" role="radio" aria-checked={p.pillar === ''} onClick={() => p.setPillar('')} className={chip(p.pillar === '')}>Any</button>
            {p.pillars.map((x) => (
              <button key={x} type="button" role="radio" aria-checked={p.pillar === x} onClick={() => p.setPillar(p.pillar === x ? '' : x)} className={chip(p.pillar === x)}>{x}</button>
            ))}
            {p.pillars.length === 0 && <Link to="/brand" className="text-small text-brand-ink hover:underline">Add pillars on the Brand profile</Link>}
          </div>
        </Row>
        <Row label="Audience">
          <div className="flex items-center gap-2">
            <input aria-label="Target audience" value={p.audience} onChange={(e) => p.setAudience(e.target.value)} maxLength={1000} placeholder="Who is this for?" className={field} />
            {p.audience !== brandAudience && brandAudience && (
              <button type="button" onClick={() => p.setAudience(brandAudience)} className="shrink-0 text-caption font-medium text-brand-ink hover:underline">Use brand default</button>
            )}
          </div>
        </Row>
        <Row label="Tone and extras">
          <div className="space-y-2">
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Quick tone choices">
              {TONES.map((t) => {
                const on = p.instruction.split(/,\s*/).includes(t)
                return (
                  <button key={t} type="button" aria-pressed={on} className={chip(on)}
                    onClick={() => {
                      const parts = p.instruction.split(/,\s*/).filter(Boolean)
                      p.setInstruction((on ? parts.filter((x) => x !== t) : [...parts, t]).join(', '))
                    }}>{t}</button>
                )
              })}
            </div>
            <input aria-label="Extra instruction" value={p.instruction} onChange={(e) => p.setInstruction(e.target.value)} maxLength={500} placeholder="Anything else, for example: keep it under 120 words" className={field} />
          </div>
        </Row>
      </section>

      <footer className="flex flex-wrap items-center gap-3 p-4 sm:px-5">
        <span className="flex -space-x-1.5" aria-hidden>
          {p.platforms.map((pl) => <span key={pl} className="size-5 rounded-full ring-2 ring-surface" style={{ background: PLATFORM_DOT[pl] }} />)}
        </span>
        <p className="min-w-0 flex-1 truncate text-small text-ink-muted">
          {p.platforms.length === 0 ? 'Choose at least one platform.' : <>Writing <span className="font-medium text-ink">{p.platforms.length} {p.platforms.length === 1 ? 'version' : 'versions'}</span>: {summary}</>}
        </p>
        {p.canCancel && <Button type="button" variant="ghost" onClick={p.onCancel}>Cancel</Button>}
        <Button type="submit" loading={p.busy} disabled={!briefOk || p.platforms.length === 0} icon={<Sparkles className="size-4" />}>
          {p.busy ? 'Writing drafts...' : `Generate ${p.platforms.length || ''} ${p.platforms.length === 1 ? 'draft' : 'drafts'}`.replace('  ', ' ')}
        </Button>
        <ModelNote task={p.mode === 'repurpose' ? 'adapt' : 'content'} />
      </footer>
    </form>
  )
}

