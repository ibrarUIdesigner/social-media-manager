import { AnimatePresence, motion } from 'framer-motion'
import { Plus, Search, Trash2 } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { Button } from '../../components/ui/Button'
import { Card, PageHeader } from '../../components/ui/Card'
import { Badge, EmptyState, ErrorState, Skeleton } from '../../components/ui/Feedback'
import { Input } from '../../components/ui/Field'
import { ConfirmDialog } from '../../components/ui/Modal'
import { useToast } from '../../components/ui/Toast'
import { ApiError, type Fact } from '../../lib/api'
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

  if (q.isError) return <ErrorState message="Could not load facts" onRetry={() => void q.refetch()} />

  const list = (q.data ?? []).filter((f) => f.statement.toLowerCase().includes(filter.toLowerCase()))
  const activeCount = (q.data ?? []).filter((f) => f.is_active).length

  return (
    <>
      <PageHeader title="Verified facts"
        subtitle="The only factual claims the AI may make about you. If it is not here, it is not stated." />

      <Card className="mb-6 p-5">
        <form onSubmit={add} className="grid gap-3 sm:grid-cols-[2fr_1fr_auto] sm:items-end">
          <Input label="Fact" required minLength={3} maxLength={1000} value={statement} onChange={(e) => setStatement(e.target.value)}
            placeholder="e.g. I have built production AI agent systems for clients" />
          <Input label="Source note" maxLength={1000} value={source} onChange={(e) => setSource(e.target.value)} placeholder="Where can this be verified?" />
          <Button type="submit" loading={m.add.isPending} disabled={statement.trim().length < 3} icon={<Plus className="size-4" />}>Add fact</Button>
        </form>
      </Card>

      <div className="mb-3 flex items-center justify-between gap-3">
        <p className="text-muted">{q.data ? `${activeCount} active of ${q.data.length}` : ' '}</p>
        <div className="relative w-full max-w-60">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-muted" aria-hidden />
          <input aria-label="Filter facts" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter..."
            className="h-9 w-full rounded-input border border-border bg-surface pl-8 pr-3 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/30" />
        </div>
      </div>

      {!q.data ? <Skeleton className="h-40" /> : q.data.length === 0 ? (
        <Card><EmptyState title="No verified facts yet" body="Add real results, years of experience, technologies and client outcomes. Drafts will only claim what is listed here." /></Card>
      ) : list.length === 0 ? (
        <Card><EmptyState title="No matches" body="No fact contains that text." /></Card>
      ) : (
        <ul className="space-y-2">
          <AnimatePresence initial={false}>
            {list.map((f) => (
              <motion.li key={f.id} layout initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, x: -24 }} transition={{ duration: 0.2 }}>
                <Card interactive className="flex items-start gap-3 p-4">
                  <button role="switch" aria-checked={f.is_active} aria-label={`${f.is_active ? 'Disable' : 'Enable'} fact`}
                    onClick={() => m.toggle.mutate(f, { onError: fail })}
                    className={`relative mt-0.5 h-5 w-9 shrink-0 rounded-full transition-colors duration-150 ${f.is_active ? 'bg-accent' : 'bg-border'}`}>
                    <motion.span layout transition={{ type: 'spring', stiffness: 600, damping: 35 }}
                      className={`absolute top-0.5 size-4 rounded-full bg-white ${f.is_active ? 'right-0.5' : 'left-0.5'}`} />
                  </button>
                  <div className="min-w-0 flex-1">
                    <p className={f.is_active ? '' : 'text-muted line-through'}>{f.statement}</p>
                    <p className="mt-1 text-xs text-muted">
                      {f.source_note ? `Source: ${f.source_note}` : 'No source noted'} · verified {new Date(f.verified_at).toLocaleDateString()}
                    </p>
                  </div>
                  {!f.is_active && <Badge>Disabled</Badge>}
                  <button aria-label="Delete fact" onClick={() => setToDelete(f)}
                    className="grid size-8 place-items-center rounded-input text-muted hover:bg-danger/10 hover:text-danger">
                    <Trash2 className="size-4" />
                  </button>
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
    </>
  )
}
