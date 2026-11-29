import { ArrowDown, ArrowUp, Check, KeyRound, Plus, RefreshCw, Trash2, X, Zap } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Button } from '../../components/ui/Button'
import { Select, Switch, SearchInput } from '../../components/ui/Controls'
import { Badge, ErrorState, Skeleton } from '../../components/ui/Feedback'
import { Modal } from '../../components/ui/Modal'
import { useToast } from '../../components/ui/Toast'
import { ApiError, type AiModelInfo, type AiProviderInfo, type AiRouteInfo, type AiTestResult } from '../../lib/api'
import { cn } from '../../lib/cn'
import { useAiConfig, useAiMutations, usePlatformConfig, useProviderModels } from '../../lib/queries'
import { PlatformConfigModal } from '../accounts/PlatformConfigModal'

const errText = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong')
const STRATEGY = { manual: 'In my order', cheapest: 'Cheapest first (declared prices)', fastest: 'Fastest first (observed speed)' } as const
const money = (v: number | null) => (v === null ? 'n/a' : v === 0 ? 'free' : `$${v < 0.1 ? v.toFixed(3) : v.toFixed(2)}`)

function ModelPicker({ provider, taken, onClose }: { provider: AiProviderInfo; taken: Set<string>; onClose: () => void }) {
  const list = useProviderModels(provider.id)
  const m = useAiMutations()
  const toast = useToast()
  const [q, setQ] = useState('')
  const shown = useMemo(() => (list.data ?? []).filter((x) => `${x.id} ${x.label}`.toLowerCase().includes(q.toLowerCase())).slice(0, 80), [list.data, q])
  return (
    <Modal open onClose={onClose} size="lg" icon={Plus} title={`Add ${provider.label} models`} description="Straight from the provider's own list for your key. A model appearing here does not guarantee your plan can use it: use Test after adding.">
      <div className="space-y-3">
        <SearchInput label="Search models" placeholder="Search by name or id" value={q} onChange={setQ} />
        {list.isError ? <ErrorState message={`Could not load ${provider.label}'s models`} error={list.error} onRetry={() => void list.refetch()} /> : !list.data ? <Skeleton className="h-48" /> : (
          <ul className="max-h-[22rem] divide-y divide-line overflow-y-auto rounded-card border border-line">
            {shown.map((x) => {
              const have = taken.has(x.id)
              return (
                <li key={x.id} className="flex items-center gap-3 px-3.5 py-2.5">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-small font-medium">{x.label}</p>
                    <p className="truncate font-mono text-[11px] text-ink-muted">{x.id}{x.context ? ` · ${(x.context / 1000).toFixed(0)}k context` : ''}{x.price_in != null ? ` · in ${money(x.price_in)}/1M, out ${money(x.price_out ?? null)}/1M` : ''}</p>
                  </div>
                  {x.free && <Badge tone="green">free</Badge>}
                  <Button variant="secondary" className="h-8" disabled={have} loading={m.addModel.isPending && m.addModel.variables?.model_id === x.id}
                    onClick={() => m.addModel.mutate({ provider: provider.id, model_id: x.id, label: x.label === x.id ? '' : x.label, price_in_per_mtok: x.price_in ?? null, price_out_per_mtok: x.price_out ?? null },
                      { onSuccess: () => toast.success('Added'), onError: (e) => toast.error(errText(e)) })}>{have ? 'Added' : 'Add'}</Button>
                </li>
              )
            })}
            {shown.length === 0 && <li className="px-4 py-6 text-center text-small text-ink-muted">No models match.</li>}
          </ul>
        )}
        {list.data && list.data.length > 80 && <p className="text-caption text-ink-muted">Showing the first 80 of {list.data.length}. Search to narrow down.</p>}
      </div>
    </Modal>
  )
}

function ModelRow({ m, label }: { m: AiModelInfo; label: string }) {
  const api = useAiMutations()
  const toast = useToast()
  const [res, setRes] = useState<AiTestResult | null>(null)
  const [pin, setPin] = useState(m.price_in_per_mtok?.toString() ?? '')
  const [pout, setPout] = useState(m.price_out_per_mtok?.toString() ?? '')
  const patch = (fields: Record<string, unknown>) => api.patchModel.mutate({ id: m.id, fields }, { onError: (e) => toast.error(errText(e)) })
  const savePrices = () => {
    const a = pin.trim() === '' ? null : Number(pin), b = pout.trim() === '' ? null : Number(pout)
    if ((a !== null && !(a >= 0)) || (b !== null && !(b >= 0))) { toast.error('Prices must be numbers, 0 or more.'); return }
    if (a !== m.price_in_per_mtok || b !== m.price_out_per_mtok) patch({ price_in_per_mtok: a, price_out_per_mtok: b })
  }
  return (
    <li className="grid gap-x-4 gap-y-2 px-4 py-3 lg:grid-cols-[minmax(0,1fr)_auto_auto]">
      <div className="min-w-0">
        <p className="flex items-center gap-2 text-small font-medium"><span className="truncate">{m.label}</span><Badge tone={m.ready ? 'gray' : 'amber'}>{label}{m.ready ? '' : ' · key missing'}</Badge></p>
        <p className="truncate font-mono text-[11px] text-ink-muted">{m.model_id}{m.observed_ms ? ` · about ${(m.observed_ms / 1000).toFixed(1)} s` : ''}</p>
        <div className="mt-1.5 flex flex-wrap items-center gap-2 text-caption text-ink-muted">
          <span>$ per 1M tokens, in</span>
          <input aria-label="Input price per million tokens" value={pin} onChange={(e) => setPin(e.target.value)} onBlur={savePrices} inputMode="decimal" placeholder="unknown" className="h-7 w-20 rounded-input border border-line bg-surface px-2 text-small" />
          <span>out</span>
          <input aria-label="Output price per million tokens" value={pout} onChange={(e) => setPout(e.target.value)} onBlur={savePrices} inputMode="decimal" placeholder="unknown" className="h-7 w-20 rounded-input border border-line bg-surface px-2 text-small" />
          <span title="Used for cost tracking and the cheapest-first strategy. Leave empty if you do not know.">(optional)</span>
        </div>
        {res && <p role="status" className={cn('mt-1.5 text-caption', res.ok ? 'text-success-ink' : 'text-danger-ink')}>{res.ok ? `Works: replied "${res.reply}" in ${((res.latency_ms ?? 0) / 1000).toFixed(1)} s, ${res.input_tokens ?? '?'} in / ${res.output_tokens ?? '?'} out tokens.` : res.error}</p>}
      </div>
      <div className="flex flex-wrap items-center gap-4 text-small">
        <label className="flex items-center gap-2">On <Switch checked={m.enabled} onChange={() => patch({ enabled: !m.enabled })} label={`Enable ${m.label}`} /></label>
        <label className="flex items-center gap-2" title="Only a model marked as fallback is ever used when another model fails.">Fallback <Switch checked={m.allow_fallback} onChange={() => patch({ allow_fallback: !m.allow_fallback })} label={`Allow ${m.label} as a fallback`} /></label>
      </div>
      <div className="flex items-center gap-1">
        <Button variant="secondary" className="h-8" loading={api.test.isPending && api.test.variables === m.id} icon={<Zap className="size-3.5" />}
          onClick={() => api.test.mutate(m.id, { onSuccess: setRes, onError: (e) => toast.error(errText(e)) })}>Test</Button>
        <Button variant="ghost" className="h-8 px-2 hover:text-danger" aria-label={`Remove ${m.label}`} onClick={() => api.removeModel.mutate(m.id, { onSuccess: () => toast.success('Removed'), onError: (e) => toast.error(errText(e)) })}><Trash2 className="size-3.5" /></Button>
      </div>
    </li>
  )
}

function RouteRow({ r, models, providers }: { r: AiRouteInfo; models: AiModelInfo[]; providers: Record<string, string> }) {
  const api = useAiMutations()
  const toast = useToast()
  const byId = new Map(models.map((m) => [m.id, m]))
  const save = (patch: Partial<{ model_ids: string[]; strategy: string; fallback: boolean }>) =>
    api.setRoute.mutate({ task: r.task, model_ids: r.model_ids, strategy: r.strategy, fallback: r.fallback, ...patch }, { onError: (e) => toast.error(errText(e)) })
  const move = (i: number, d: number) => { const a = [...r.model_ids];[a[i], a[i + d]] = [a[i + d], a[i]]; save({ model_ids: a }) }
  const free = models.filter((m) => !r.model_ids.includes(m.id))
  const eff = r.effective
  return (
    <li className="space-y-2.5 px-4 py-3.5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
        <div><p className="text-small font-semibold">{r.label}</p><p className="text-caption text-ink-muted">{r.hint}</p></div>
        <p className="text-caption text-ink-muted">
          {eff.source === 'none' ? <span className="text-warning-ink">No model available</span>
            : eff.source === 'legacy' ? 'Using the provider from .env' : eff.source === 'default' ? 'Using the "Everything else" route' : 'Using this route'}
        </p>
      </div>
      <ol className="space-y-1.5">
        {r.model_ids.map((id, i) => {
          const m = byId.get(id)
          if (!m) return null
          return (
            <li key={id} className="flex items-center gap-2 rounded-input border border-line bg-surface-sunken/40 py-1 pl-3 pr-1.5 text-small">
              <span className="tabular w-5 text-caption text-ink-muted">{i + 1}</span>
              <span className="min-w-0 flex-1 truncate"><span className="font-medium">{m.label}</span> <span className="text-caption text-ink-muted">{providers[m.provider]}{!m.enabled ? ' · off' : !m.ready ? ' · key missing' : ''}{i > 0 && !m.allow_fallback ? ' · will not be used (not marked as fallback)' : ''}</span></span>
              <Button variant="ghost" className="h-7 px-1.5" aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp className="size-3.5" /></Button>
              <Button variant="ghost" className="h-7 px-1.5" aria-label="Move down" disabled={i === r.model_ids.length - 1} onClick={() => move(i, 1)}><ArrowDown className="size-3.5" /></Button>
              <Button variant="ghost" className="h-7 px-1.5 hover:text-danger" aria-label="Remove from this route" onClick={() => save({ model_ids: r.model_ids.filter((x) => x !== id) })}><X className="size-3.5" /></Button>
            </li>
          )
        })}
      </ol>
      <div className="flex flex-wrap items-end gap-3">
        <div className="w-60"><Select aria-label={`Add a model for ${r.label}`} value="" disabled={free.length === 0} onChange={(e) => e.target.value && save({ model_ids: [...r.model_ids, e.target.value] })}>
          <option value="">{free.length ? 'Add a model...' : models.length ? 'All models added' : 'Add models above first'}</option>
          {free.map((m) => <option key={m.id} value={m.id}>{m.label} ({providers[m.provider]})</option>)}
        </Select></div>
        {r.model_ids.length > 1 && (
          <>
            <div className="w-64"><Select aria-label="Order" value={r.strategy} onChange={(e) => save({ strategy: e.target.value })}>{Object.entries(STRATEGY).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></div>
            <label className="flex items-center gap-2 text-small">Allow fallback <Switch checked={r.fallback} onChange={() => save({ fallback: !r.fallback })} label="Allow fallback for this task" /></label>
          </>
        )}
      </div>
      {eff.chain.length > 0 && (
        <p className="text-caption text-ink-muted">
          Right now: {eff.chain.map((c, i) => <span key={c.provider + c.model}>{i > 0 && ' then '}<span className={cn(c.role === 'unused' && 'line-through')}>{providers[c.provider]} · {c.model}</span>{c.role === 'fallback' ? ' (only if the first fails)' : ''}</span>)}
        </p>
      )}
    </li>
  )
}

export function AiModelsPage() {
  const q = useAiConfig()
  const cfg = usePlatformConfig()
  const [setup, setSetup] = useState<string | null>(null)
  const [adding, setAdding] = useState<AiProviderInfo | null>(null)
  if (q.isError) return <ErrorState message="Could not load AI settings" error={q.error} onRetry={() => void q.refetch()} />
  if (!q.data) return <div className="mx-auto max-w-4xl space-y-4"><Skeleton className="h-10 w-64" /><Skeleton className="h-64" /><Skeleton className="h-64" /></div>
  const d = q.data
  const names = Object.fromEntries(d.providers.map((p) => [p.id, p.label]))
  const taken = (pid: string) => new Set(d.models.filter((m) => m.provider === pid).map((m) => m.model_id))
  const ready = d.providers.filter((p) => p.configured && p.id !== 'claude').length

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <header>
        <p className="eyebrow">Setup</p>
        <h1 className="mt-1 text-display-md">AI models</h1>
        <p className="mt-1.5 max-w-2xl text-ink-muted">Keep your keys here, pick the models you want, and say which model should do which job. One model answers each request. Another is tried only when the first fails, and only if you allowed it.</p>
      </header>

      {d.cooldowns.length > 0 && (
        <p role="status" className="rounded-card border border-warning/40 bg-warning-soft px-4 py-2.5 text-small text-warning-ink">
          Resting for a moment: {d.cooldowns.map((c) => `${names[c.provider]} ${c.model} (${c.reason}, ${c.seconds}s)`).join(', ')}.
        </p>
      )}

      <section aria-label="Providers" className="overflow-hidden rounded-card border border-line bg-surface shadow-xs">
        <div className="border-b border-line bg-surface-sunken/50 px-4 py-2.5"><h2 className="text-small font-semibold">Providers <span className="font-normal text-ink-muted">· {ready} ready</span></h2></div>
        <ul className="divide-y divide-line">
          {d.providers.filter((p) => p.id !== 'claude').map((p) => (
            <li key={p.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
              <span className={cn('size-2 rounded-full', p.configured ? 'bg-success' : 'bg-line-strong')} aria-hidden />
              <div className="min-w-0 flex-1 basis-48">
                <p className="text-small font-medium">{p.label} {p.is_legacy_default && <Badge tone="indigo">default from .env</Badge>}</p>
                <p className="text-caption text-ink-muted">{p.configured
                  ? `Ready${Object.values(p.sources).includes('app') ? ' · saved in BrandPilot' : ' · from .env'}`
                  : `Needs: ${p.missing.join(', ') || 'a key'}`}</p>
              </div>
              <Button variant={p.configured ? 'secondary' : 'primary'} className="h-8" icon={<KeyRound className="size-3.5" />} onClick={() => setSetup(p.group)}>{p.configured ? 'Key' : 'Add key'}</Button>
              <Button variant="secondary" className="h-8" disabled={!p.configured} icon={<Plus className="size-3.5" />} onClick={() => setAdding(p)}>Add models</Button>
            </li>
          ))}
        </ul>
      </section>

      <section aria-label="Models" className="overflow-hidden rounded-card border border-line bg-surface shadow-xs">
        <div className="border-b border-line bg-surface-sunken/50 px-4 py-2.5"><h2 className="text-small font-semibold">Your models <span className="font-normal text-ink-muted">· {d.models.length}</span></h2></div>
        {d.models.length === 0 ? (
          <p className="px-4 py-6 text-small text-ink-muted">No models yet. {d.legacy ? <>Everything currently runs on <strong>{names[d.legacy.provider]} · {d.legacy.model}</strong> from your .env file. </> : null}Add a key above, then <strong>Add models</strong> to choose from the provider's own list.</p>
        ) : <ul className="divide-y divide-line">{d.models.map((m) => <ModelRow key={m.id + m.price_in_per_mtok + m.price_out_per_mtok} m={m} label={names[m.provider]} />)}</ul>}
      </section>

      <section aria-label="Routing" className="overflow-hidden rounded-card border border-line bg-surface shadow-xs">
        <div className="border-b border-line bg-surface-sunken/50 px-4 py-2.5">
          <h2 className="text-small font-semibold">Which model for which job</h2>
          <p className="text-caption text-ink-muted">A job with no route uses "Everything else", then the provider from .env. The order is yours; BrandPilot does not assume which model is best at what.</p>
        </div>
        <ul className="divide-y divide-line">{d.routes.map((r) => <RouteRow key={r.task} r={r} models={d.models} providers={names} />)}</ul>
      </section>

      {d.legacy && <p className="flex items-center gap-1.5 text-caption text-ink-muted"><RefreshCw className="size-3" aria-hidden />Existing setup kept: <Check className="size-3 text-success" aria-hidden /> {names[d.legacy.provider]} · {d.legacy.model} answers anything without a route.</p>}

      <PlatformConfigModal key={setup ?? 'none'} group={cfg.data?.groups.find((g) => g.id === setup) ?? null} encryptionReady={cfg.data?.encryption_ready ?? false} onClose={() => setSetup(null)} />
      {adding && <ModelPicker key={adding.id} provider={adding} taken={taken(adding.id)} onClose={() => setAdding(null)} />}
    </div>
  )
}
