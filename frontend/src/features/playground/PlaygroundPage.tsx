import { motion } from 'framer-motion'
import { ArrowUp, Sparkles } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Button } from '../../components/ui/Button'
import { Card } from '../../components/ui/Card'
import { ApiError } from '../../lib/api'
import { cn } from '../../lib/cn'
import { useAiTest } from '../../lib/queries'
import { UsageCard } from './UsageCard'
import { useWorkspace } from '../../lib/session'

const PRESETS = [
  'Write a LinkedIn post about a lesson from building an AI automation.',
  'Write a short X post about choosing a tech stack for an MVP.',
  'Suggest three content ideas for this week, one per pillar.',
]

export function PlaygroundPage() {
  const { active } = useWorkspace()
  const run = useAiTest()
  const [prompt, setPrompt] = useState(PRESETS[0])

  const err = run.error instanceof ApiError ? run.error : null
  const go = () => { if (prompt.trim() && !run.isPending) run.mutate(prompt) }

  return (
    <div className="space-y-6">
      <header>
        <p className="eyebrow">AI playground</p>
        <h1 className="mt-1.5 text-display-md">Try a prompt as {active.name}</h1>
        <p className="mt-1.5 max-w-2xl text-ink-muted">Every prompt carries this workspace's brand profile and verified facts, exactly as the Studio sends them.</p>
      </header>

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="space-y-4">
          {/* Console: prompt on top, answer beneath, one continuous surface */}
          <Card className="overflow-hidden">
            <div className="p-4 pb-3">
              <label htmlFor="prompt" className="eyebrow">Prompt</label>
              <textarea id="prompt" value={prompt} onChange={(e) => setPrompt(e.target.value)} maxLength={2000}
                onKeyDown={(e) => { if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') { e.preventDefault(); go() } }}
                className="mt-2 block min-h-28 w-full resize-y bg-transparent font-display text-[18px] leading-8 placeholder:text-ink-muted/60 focus:outline-none" />
            </div>
            <div className="flex flex-wrap items-center gap-2 border-t border-line bg-surface-sunken/50 px-4 py-2.5">
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="Example prompts">
                {PRESETS.map((p) => (
                  <button key={p} onClick={() => setPrompt(p)}
                    className={cn('rounded-full border px-3 py-1 text-caption transition-colors',
                      prompt === p ? 'border-brand/40 bg-brand-soft text-brand-ink' : 'border-line bg-surface text-ink-muted hover:border-line-strong/60 hover:text-ink')}>
                    {p.length > 34 ? `${p.slice(0, 34)}...` : p}
                  </button>
                ))}
              </div>
              <Button className="ml-auto" loading={run.isPending} disabled={!prompt.trim()} icon={<ArrowUp className="size-4" />} onClick={go}>Generate</Button>
            </div>
          </Card>

          <Card className="min-h-60 p-5" aria-live="polite">
            <div className="mb-3 flex items-center gap-2">
              <span className="grid size-6 place-items-center rounded-md bg-brand-soft text-brand-ink"><Sparkles className="size-3.5" aria-hidden /></span>
              <h2 className="text-h3">Result</h2>
            </div>
            {run.isPending && <div className="space-y-2.5" aria-label="Generating">{[90, 100, 70, 85].map((w) => <div key={w} className="skeleton h-4 rounded" style={{ width: `${w}%` }} />)}</div>}
            {!run.isPending && !run.data && !err && (
              <p className="text-ink-muted">Your generated text appears here. Press <kbd className="rounded-xs border border-line bg-surface-sunken px-1.5 font-mono text-[11px]">Ctrl</kbd> + <kbd className="rounded-xs border border-line bg-surface-sunken px-1.5 font-mono text-[11px]">Enter</kbd> to run.</p>
            )}
            {err && (
              <div role="alert" className="rounded-card border border-line bg-surface-sunken p-4">
                <p className="font-medium">{err.status === 503 ? 'AI is not configured' : 'Generation failed'}</p>
                <p className="mt-1 text-ink-muted">{err.message}</p>
                {err.status === 503 && <p className="mt-2 text-xs text-ink-muted">Set <code className="font-mono">AI_PROVIDER=claude</code> and <code className="font-mono">ANTHROPIC_API_KEY</code> in <code className="font-mono">backend/.env</code>, then restart the backend. Your prompt is kept.</p>}
              </div>
            )}
            {run.data && (
              <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }}>
                <p className="whitespace-pre-wrap text-body-lg">{run.data.text}</p>
                <dl className="mt-5 grid grid-cols-2 gap-3 border-t border-line pt-4 sm:grid-cols-4">
                  <div><dt className="eyebrow">Model</dt><dd className="mt-0.5 font-mono text-small">{run.data.model}</dd></div>
                  <div><dt className="eyebrow">Facts in context</dt><dd className="mt-0.5 text-small">{run.data.facts_in_context}{run.data.facts_in_context === 0 && <> · <Link to="/facts" className="font-medium text-brand-ink hover:underline">add some</Link></>}</dd></div>
                  <div><dt className="eyebrow">Input tokens</dt><dd className="tabular mt-0.5 text-small">{run.data.input_tokens ?? 'Unavailable'}</dd></div>
                  <div><dt className="eyebrow">Output tokens</dt><dd className="tabular mt-0.5 text-small">{run.data.output_tokens ?? 'Unavailable'}</dd></div>
                </dl>
              </motion.div>
            )}
          </Card>
        </div>

        <UsageCard />
      </div>
    </div>
  )
}
