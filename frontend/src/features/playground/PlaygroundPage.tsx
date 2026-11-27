import { motion } from 'framer-motion'
import { Sparkles } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Button } from '../../components/ui/Button'
import { Card, PageHeader } from '../../components/ui/Card'
import { Textarea } from '../../components/ui/Field'
import { ApiError } from '../../lib/api'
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

  return (
    <>
      <PageHeader title="AI playground"
        subtitle={`Test the AI with the ${active.name} brand profile and verified facts attached to every prompt.`} />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="space-y-4 p-5">
          <div className="flex flex-wrap gap-2" role="group" aria-label="Example prompts">
            {PRESETS.map((p) => (
              <button key={p} onClick={() => setPrompt(p)}
                className={`rounded-full border px-3 py-1 text-xs transition-colors duration-150 ${prompt === p ? 'border-accent bg-accent/10 text-accent' : 'border-border text-muted hover:bg-surface-2'}`}>
                {p.length > 38 ? `${p.slice(0, 38)}...` : p}
              </button>
            ))}
          </div>
          <Textarea label="Prompt" value={prompt} onChange={(e) => setPrompt(e.target.value)} className="min-h-40" maxLength={2000} />
          <Button loading={run.isPending} disabled={!prompt.trim()} icon={<Sparkles className="size-4" />} onClick={() => run.mutate(prompt)}>
            Generate
          </Button>
        </Card>

        <Card className="p-5" aria-live="polite">
          <h2 className="mb-3 text-base">Result</h2>
          {run.isPending && <div className="space-y-2" aria-label="Generating">{[90, 100, 70].map((w) => <div key={w} className="h-4 animate-pulse rounded bg-surface-2" style={{ width: `${w}%` }} />)}</div>}
          {!run.isPending && !run.data && !err && <p className="text-muted">Your generated text appears here.</p>}
          {err && (
            <div role="alert" className="rounded-card border border-border bg-surface-2 p-4">
              <p className="font-medium">{err.status === 503 ? 'AI is not configured' : 'Generation failed'}</p>
              <p className="mt-1 text-muted">{err.message}</p>
              {err.status === 503 && <p className="mt-2 text-xs text-muted">Set <code className="font-mono">AI_PROVIDER=claude</code> and <code className="font-mono">ANTHROPIC_API_KEY</code> in <code className="font-mono">backend/.env</code>, then restart the backend. Your prompt is kept.</p>}
            </div>
          )}
          {run.data && (
            <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }}>
              <p className="whitespace-pre-wrap">{run.data.text}</p>
              <dl className="mt-4 grid grid-cols-2 gap-2 border-t border-border pt-3 text-xs text-muted">
                <div><dt>Model</dt><dd className="font-mono text-text">{run.data.model}</dd></div>
                <div><dt>Verified facts in context</dt><dd className="text-text">{run.data.facts_in_context}{run.data.facts_in_context === 0 && <> · <Link to="/facts" className="text-accent hover:underline">add some</Link></>}</dd></div>
                <div><dt>Input tokens</dt><dd className="text-text">{run.data.input_tokens ?? 'Unavailable'}</dd></div>
                <div><dt>Output tokens</dt><dd className="text-text">{run.data.output_tokens ?? 'Unavailable'}</dd></div>
              </dl>
            </motion.div>
          )}
        </Card>
      </div>
      <UsageCard />
    </>
  )
}
