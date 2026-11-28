import { AnimatePresence, motion } from 'framer-motion'
import { BadgeCheck, Plus, Trash2 } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { Button } from '../../components/ui/Button'
import { Card, PageHeader } from '../../components/ui/Card'
import { SearchInput, Switch } from '../../components/ui/Controls'
import { Badge, EmptyState, ErrorState, Skeleton } from '../../components/ui/Feedback'
import { Input } from '../../components/ui/Field'
import { ConfirmDialog } from '../../components/ui/Modal'
import { useToast } from '../../components/ui/Toast'
import { ApiError, type Fact } from '../../lib/api'
import { cn } from '../../lib/cn'
import { useFactMutations, useFacts } from '../../lib/queries'

export function FactsPage() {
  const q = useFacts()
  const m = useFactMutations()
  const toast = useToast()
  const [statement, setStatement] = useState('')
  const [source, setSource] = useState('')
  const [filter, setFilter] = useState('')
  const [toDelete, setToDelete] = useState<Fact | null>(null)

  const fail = (e: unknown) => toast.error(e instanceof ApiError ? e.message : 'Something went wrong')

  const add = async (e: FormEvent) => {
    e.preventDefault()
    try {
      await m.add.mutateAsync({ statement: statement.trim(), source_note: source.trim() })
      setStatement(''); setSource('')
      toast.success('Fact added. The AI can now reference it.')
    } catch (err) { fail(err) }
  }

  if (q.isError) return <ErrorState message="Could not load facts" error={q.error} onRetry={() => void q.refetch()} />

  const list = (q.data ?? []).filter((f) => f.statement.toLowerCase().includes(filter.toLowerCase()))
  const activeCount = (q.data ?? []).filter((f) => f.is_active).length

  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Verified facts" title="The only claims the AI may make"
        subtitle="If it is not listed here, it is not stated. Every draft is checked against this ledger."
        actions={q.data ? (
          <div className="flex divide-x divide-line overflow-hidden rounded-card border border-line bg-surface shadow-xs">
            <div className="px-4 py-2"><p className="eyebrow">Active</p><p className="tabular font-display text-metric-sm text-success-ink">{activeCount}</p></div>
            <div className="px-4 py-2"><p className="eyebrow">Total</p><p className="tabular font-display text-metric-sm">{q.data.length}</p></div>
          </div>
        ) : undefined} />

      <Card className="overflow-hidden">
        <form onSubmit={add}>
          <div className="grid gap-4 p-5 sm:grid-cols-2">
            <Input label="Fact" required minLength={3} maxLength={1000} value={statement} onChange={(e) => setStatement(e.target.value)}
              placeholder="e.g. I have built production AI agent systems for clients" />
            <Input label="Source note" maxLength={1000} value={source} onChange={(e) => setSource(e.target.value)} placeholder="Where can this be verified?" />
          </div>
          <div className="flex items-center justify-between gap-3 border-t border-line bg-surface-sunken/50 px-5 py-3">
            <p className="text-caption text-ink-muted">Only add things you can back up. Unverified claims block auto-publishing.</p>
            <Button type="submit" loading={m.add.isPending} disabled={statement.trim().length < 3} icon={<Plus className="size-4" />}>Add fact</Button>
          </div>
        </form>
      </Card>

      {q.data && q.data.length > 0 && <SearchInput label="Filter facts" value={filter} onChange={setFilter} placeholder="Filter facts..." className="max-w-xs" />}

      {!q.data ? <Skeleton className="h-40" /> : q.data.length === 0 ? (
        <Card><EmptyState title="No verified facts yet" body="Add real results, years of experience, technologies and client outcomes. Drafts will only claim what is listed here." /></Card>
      ) : list.length === 0 ? (
        <Card><EmptyState title="No matches" body="No fact contains that text." /></Card>
      ) : (
        <ul className="space-y-2.5">
          <AnimatePresence initial={false}>
            {list.map((f) => (
              <motion.li key={f.id} layout initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, x: -24 }} transition={{ duration: 0.2 }}>
                <Card interactive className="group flex items-start gap-4 p-4">
                  <span className={cn('mt-0.5 grid size-9 shrink-0 place-items-center rounded-full transition-colors', f.is_active ? 'bg-success-soft text-success-ink' : 'bg-surface-sunken text-ink-muted')}>
                    <BadgeCheck className="size-4.5" aria-hidden />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className={cn('text-body-lg', !f.is_active && 'text-ink-muted line-through')}>{f.statement}</p>
                    <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-caption text-ink-muted">
                      <span className="rounded-full bg-surface-sunken px-2 py-0.5">{f.source_note ? `Source: ${f.source_note}` : 'No source noted'}</span>
                      <span>Verified {new Date(f.verified_at).toLocaleDateString()}</span>
                      {!f.is_active && <Badge>Disabled</Badge>}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Switch checked={f.is_active} label={`${f.is_active ? 'Disable' : 'Enable'} fact`} onChange={() => m.toggle.mutate(f, { onError: fail })} />
                    <button aria-label="Delete fact" onClick={() => setToDelete(f)}
                      className="grid size-8 place-items-center rounded-full text-ink-muted transition-colors hover:bg-danger-soft hover:text-danger-ink">
                      <Trash2 className="size-4" />
                    </button>
                  </div>
                </Card>
              </motion.li>
            ))}
          </AnimatePresence>
        </ul>
      )}

      <ConfirmDialog open={!!toDelete} onClose={() => setToDelete(null)} title="Delete this fact?"
        body="The AI will no longer be able to reference it. This cannot be undone; disable it instead to keep it."
        confirmLabel="Delete fact"
        onConfirm={() => { if (toDelete) m.remove.mutate(toDelete.id, { onSuccess: () => toast.success('Fact deleted'), onError: fail }) }} />
    </div>
  )
}
