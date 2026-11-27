import { motion } from 'framer-motion'
import { CheckCircle2, Copy, ImagePlus, RefreshCw, Save, X, XCircle } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Button } from '../../components/ui/Button'
import { Card } from '../../components/ui/Card'
import { Input, Textarea } from '../../components/ui/Field'
import { TagInput } from '../../components/ui/TagInput'
import { useToast } from '../../components/ui/Toast'
import { ApiError, type BrandProfile, type PlatformRule, type Variant } from '../../lib/api'
import { useAttachMedia, useStudioMutations } from '../../lib/queries'
import { MediaPicker } from '../media/MediaPage'
import { MediaThumb } from '../media/MediaThumb'
import { ImportanceBadge, StatusBadge } from './badges'
import { CharRing, PostPreview } from './PostPreview'

/** Editor + live preview + claim panel for one platform version. Remount on server change. */
export function VariantEditor({ v, rule, profile }: { v: Variant; rule: PlatformRule; profile: BrandProfile }) {
  const m = useStudioMutations()
  const attach = useAttachMedia()
  const [picker, setPicker] = useState(false)
  const toast = useToast()
  const [body, setBody] = useState(v.body)
  const [tags, setTags] = useState(v.hashtags)
  const [cta, setCta] = useState(v.cta)
  const [media, setMedia] = useState(v.media_suggestion)
  const [instruction, setInstruction] = useState('')
  const dirty = body !== v.body || cta !== v.cta || media !== v.media_suggestion || tags.join() !== v.hashtags.join()
  const longest = rule.thread ? Math.max(...body.split('\n---\n').map((p) => p.trim().length)) : body.length
  const fail = (e: unknown) => toast.error(e instanceof ApiError ? e.message : 'Something went wrong')

  const copy = async () => {
    const text = [body, tags.length ? tags.map((t) => `#${t}`).join(' ') : ''].filter(Boolean).join('\n\n')
    try { await navigator.clipboard.writeText(text); toast.success('Copied for manual posting') } catch { toast.error('Clipboard is not available here') }
  }

  return (
    <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge status={v.status} />
          <ImportanceBadge importance={v.importance} />
        </div>

        <Card className="space-y-4 p-5">
        <Textarea label={rule.thread ? 'Post text (separate thread posts with a line containing ---)' : 'Post text'}
          value={body} onChange={(e) => setBody(e.target.value)} className="min-h-56 font-sans"
          hint={`${rule.label}: ${rule.style}`} />
        <div className="flex items-center justify-between"><CharRing used={longest} max={rule.max_chars} />
          <span className="text-xs text-muted">Ideal: {rule.ideal_length}</span></div>

        <TagInput label="Hashtags" values={tags} onChange={setTags} hint={`${rule.label} works best with ${rule.ideal_hashtags}. Max ${rule.max_hashtags}.`} placeholder="Add a hashtag" />
        <Input label="Call to action" value={cta} onChange={(e) => setCta(e.target.value)} hint={rule.cta_style} />
        <Textarea label={`Media (${rule.media_required ? 'required' : 'optional'})`} value={media} onChange={(e) => setMedia(e.target.value)}
          className="min-h-16" hint={rule.media_format} />
        </Card>
        <Card className="p-4">
          <p className="eyebrow mb-3">Attached media</p>
          <div className="flex flex-wrap items-center gap-3">
            {v.media.map((a) => (
              <div key={a.id} className="relative">
                <MediaThumb id={a.id} mime={a.mime} alt={a.alt || a.name} className="size-20 rounded-card" />
                <button aria-label={`Remove ${a.name}`} onClick={() => attach.mutate({ variantId: v.id, mediaIds: v.media.filter((x) => x.id !== a.id).map((x) => x.id) }, { onSuccess: () => toast.success('Media removed'), onError: fail })}
                  className="absolute -right-2 -top-2 grid size-6 place-items-center rounded-full border border-line bg-surface shadow-sm hover:text-danger"><X className="size-3.5" /></button>
              </div>
            ))}
            <Button variant="secondary" icon={<ImagePlus className="size-4" />} onClick={() => setPicker(true)}>{v.media.length ? 'Change media' : 'Attach media'}</Button>
          </div>
          {(v.status === 'approved' || v.status === 'scheduled') && <p className="mt-2 text-xs text-muted">Changing media on an approved or scheduled post sends it back for review.</p>}
        </Card>
        <MediaPicker key={String(picker)} open={picker} onClose={() => setPicker(false)} selected={v.media.map((a) => a.id)} saving={attach.isPending}
          onSave={(ids) => attach.mutate({ variantId: v.id, mediaIds: ids }, { onSuccess: () => { toast.success('Media updated'); setPicker(false) }, onError: fail })} />

        {v.problems.length > 0 && (
          <ul role="alert" className="space-y-1 rounded-card border border-warning/40 bg-warning-soft p-3 text-sm text-warning-ink">
            {v.problems.map((p) => <li key={p}>{p}</li>)}
          </ul>
        )}

        <div className="flex flex-wrap gap-2">
          <Button loading={m.save.isPending} disabled={!dirty} icon={<Save className="size-4" />}
            onClick={() => m.save.mutate({ id: v.id, body, hashtags: tags, cta, media_suggestion: media }, {
              onSuccess: () => toast.success('Saved. Safety checks re-ran on your edits.'), onError: fail })}>
            Save changes
          </Button>
          <Button variant="secondary" icon={<Copy className="size-4" />} onClick={() => void copy()}>Copy for manual posting</Button>
        </div>

        <Card className="p-3">
          <div className="flex flex-wrap items-end gap-2">
            <div className="min-w-48 flex-1"><Input label="Regenerate this version" value={instruction} maxLength={500}
              onChange={(e) => setInstruction(e.target.value)} placeholder="e.g. shorter, more practical, add a question" /></div>
            <Button variant="secondary" loading={m.regenerate.isPending} icon={<RefreshCw className="size-4" />}
              onClick={() => m.regenerate.mutate({ id: v.id, instruction }, { onSuccess: () => toast.success('Regenerated'), onError: fail })}>
              Regenerate
            </Button>
          </div>
          {dirty && <p className="mt-2 text-xs text-muted">Regenerating replaces your unsaved edits for this platform.</p>}
        </Card>
      </div>

      <div className="space-y-4 xl:sticky xl:top-4">
        <PostPreview platform={v.platform} name={profile.display_name || 'Your name'} headline={profile.headline}
          body={body} hashtags={tags} cta={cta} mediaSuggestion={media} />

        <Card className="p-4" aria-label="Claim check">
          <h3 className="eyebrow mb-3">Claim check</h3>
          {v.claims.length === 0 ? (
            <p className="text-muted">No statements about you or your work were made. Nothing needs a fact.</p>
          ) : (
            <ul className="space-y-2">
              {v.claims.map((c, i) => (
                <motion.li key={`${c.text}-${i}`} initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: i * 0.04 }} className="flex gap-2">
                  {c.verified ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" aria-label="Verified" /> : <XCircle className="mt-0.5 size-4 shrink-0 text-danger" aria-label="Unverified" />}
                  <span><span>{c.text}</span>
                    <span className="block text-xs text-muted">{c.verified ? `Backed by: ${c.fact_statement}` : 'No matching verified fact. This draft cannot auto-publish.'}</span></span>
                </motion.li>
              ))}
            </ul>
          )}
          {v.flags.length > 0 && (
            <ul className="mt-3 space-y-1 border-t border-line pt-3 text-sm text-warning-ink">
              {v.flags.map((f) => <li key={f}>{f}</li>)}
            </ul>
          )}
          {v.claims.some((c) => !c.verified) && (
            <p className="mt-3 text-xs text-muted">If a claim is true, <Link to="/facts" className="text-accent hover:underline">add it as a verified fact</Link>, then regenerate or edit this draft.</p>
          )}
          <p className="mt-3 border-t border-line pt-3 text-xs text-ink-muted">
            Generated by {String(v.ai_metadata.model ?? 'AI')} · prompt {String(v.ai_metadata.prompt_version ?? '')} ·{' '}
            {v.ai_metadata.input_tokens != null ? `${String(v.ai_metadata.input_tokens)} in / ${String(v.ai_metadata.output_tokens)} out tokens` : 'tokens Unavailable'}
          </p>
        </Card>
      </div>
    </div>
  )
}
