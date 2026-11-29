import { motion } from 'framer-motion'
import { CheckCircle2, Copy, ImagePlus, RefreshCw, Save, Sparkles, Wand2, X, XCircle } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Button } from '../../components/ui/Button'
import { Card } from '../../components/ui/Card'
import { Input } from '../../components/ui/Field'
import { controlCls } from '../../components/ui/Controls'
import { TagInput } from '../../components/ui/TagInput'
import { useToast } from '../../components/ui/Toast'
import { ApiError, type BrandProfile, type PlatformRule, type Variant } from '../../lib/api'
import { cn } from '../../lib/cn'
import { useAccounts, useAttachMedia, useImageModels, useStudioMutations } from '../../lib/queries'
import { MediaPicker } from '../media/MediaPage'
import { MediaThumb } from '../media/MediaThumb'
import { DecisionPanel } from './DecisionPanel'
import { Checklist, checksFor, Stepper } from './PostInsights'
import { CharRing, PostPreview } from './PostPreview'
import { ImportanceBadge, PLATFORM_DOT, PLATFORM_LABEL, StatusBadge } from './badges'

const areaCls = 'block w-full resize-y rounded-input border border-line bg-surface px-3.5 py-3 text-body leading-7 shadow-xs placeholder:text-ink-muted/60 focus:border-brand focus:outline-none focus:ring-4 focus:ring-brand/15'
const STYLES = ['Photographic', 'Clean illustration', 'Isometric diagram', 'Bold gradient background', 'Hand-drawn sketch']
const TWEAKS = ['Shorter', 'More practical', 'Stronger hook', 'Add a question', 'Less salesy']

function Section({ title, hint, action, children, className }: { title: string; hint?: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <Card className={cn('overflow-hidden', className)}>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-surface-sunken/40 px-5 py-3">
        <div className="min-w-0"><h3 className="text-small font-semibold">{title}</h3>{hint && <p className="text-caption text-ink-muted">{hint}</p>}</div>
        {action}
      </div>
      <div className="space-y-4 p-5">{children}</div>
    </Card>
  )
}

/** A text-to-image prompt written for this exact post. Generated on demand by its own AI call, so it works for any draft. */
function ImagePromptCard({ v, body, cta, tags }: { v: Variant; body: string; cta: string; tags: string[] }) {
  const toast = useToast()
  const m = useStudioMutations()
  const saved = typeof v.ai_metadata.image_prompt === 'string' ? v.ai_metadata.image_prompt : ''
  const [text, setText] = useState(saved)
  const [style, setStyle] = useState('')
  const [extra, setExtra] = useState('')
  const [withText, setWithText] = useState(true)
  useEffect(() => setText(saved), [saved])
  const models = useImageModels()
  const [pick, setPick] = useState('')
  const [aspect, setAspect] = useState(v.platform === 'x' || v.platform === 'linkedin' ? '16:9' : '4:5')
  const chosen = (models.data?.models ?? []).find((o) => `${o.provider}|${o.model_id}` === pick) ?? models.data?.models[0]
  const imgErr = m.generateImage.error instanceof ApiError ? m.generateImage.error : m.generateImage.error ? new ApiError(0, 'Something went wrong') : null
  const render = () => {
    if (!chosen) return
    m.generateImage.mutate({ id: v.id, provider: chosen.provider, model_id: chosen.model_id, aspect, prompt: text }, { onSuccess: () => toast.success('Image generated and attached below') })
  }
  const err = m.imagePrompt.error instanceof ApiError ? m.imagePrompt.error : m.imagePrompt.error ? new ApiError(0, 'Something went wrong') : null

  const generate = () => {
    const instruction = [style && `Visual style: ${style}.`, extra.trim()].filter(Boolean).join(' ')
    m.imagePrompt.mutate({ id: v.id, instruction, body, cta, hashtags: tags, includeText: withText }, { onSuccess: () => toast.success(saved ? 'New image prompt written' : 'Image prompt written') })
  }
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); toast.success('Image prompt copied') } catch { toast.error('Clipboard is not available here') }
  }

  return (
    <div className="space-y-3">
      {saved ? (
        <div>
          <textarea aria-label="Image generation prompt" value={text} onChange={(e) => setText(e.target.value)} className={cn(areaCls, 'min-h-32 text-small leading-6')} />
          <p className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-caption text-ink-muted">
            <span>Paste into your image generator, then attach the result below. Edits here are not saved.</span>
            <Button variant="secondary" className="h-8" icon={<Copy className="size-3.5" />} onClick={() => void copy()}>Copy prompt</Button>
          </p>
        </div>
      ) : (
        <div className="rounded-card border border-dashed border-line bg-surface-sunken/40 px-4 py-5 text-center">
          <span className="mx-auto grid size-10 place-items-center rounded-full bg-brand-soft text-brand-ink"><Wand2 className="size-4" aria-hidden /></span>
          <p className="mt-2 text-small font-medium">No image prompt yet</p>
          <p className="mx-auto mt-0.5 max-w-sm text-caption text-ink-muted">Written from this post's full text, topic, pillar, CTA and hashtags (including unsaved edits), with on-image headline and CTA, ready to paste into Midjourney, DALL·E, Imagen or any image model.</p>
        </div>
      )}

      {saved && (
        <div className="rounded-card border border-line bg-surface-sunken/40 p-3">
          <p className="text-small font-medium">Generate the image here</p>
          {models.data && models.data.models.length === 0 ? (
            <p className="mt-1 text-caption text-ink-muted">No configured provider can generate images yet. Add a Gemini, OpenRouter, AI/ML API or Cloudflare key on the <Link to="/accounts" className="font-medium text-brand-ink hover:underline">Accounts</Link> page, or paste the prompt into any image tool.</p>
          ) : (
            <>
              <div className="mt-2 flex flex-wrap items-end gap-2">
                <select aria-label="Image model" value={chosen ? `${chosen.provider}|${chosen.model_id}` : ''} onChange={(e) => setPick(e.target.value)} className={cn(controlCls, 'min-w-52 flex-1')}>
                  {(models.data?.models ?? []).map((o) => <option key={`${o.provider}|${o.model_id}`} value={`${o.provider}|${o.model_id}`}>{o.label} · {o.provider}</option>)}
                </select>
                <select aria-label="Aspect ratio" value={aspect} onChange={(e) => setAspect(e.target.value)} className={cn(controlCls, 'w-24')}>
                  {['1:1', '4:5', '16:9', '9:16'].map((r) => <option key={r} value={r}>{r}</option>)}
                </select>
                <Button loading={m.generateImage.isPending} disabled={!chosen || text.trim().length < 20} icon={<ImagePlus className="size-4" />} onClick={render}>
                  {m.generateImage.isPending ? 'Generating...' : 'Generate image'}
                </Button>
              </div>
              <p className="mt-1.5 text-caption text-ink-muted">Uses the prompt above (including your edits) and attaches the result to this version. {models.data?.note} Check spelling on the image before approving.</p>
            </>
          )}
          {imgErr && <p role="alert" className="mt-2 rounded-input bg-danger-soft px-3 py-2 text-small text-danger-ink">{imgErr.status === 402 ? 'This provider has no credit or the key is rejected: ' : ''}{imgErr.message}</p>}
        </div>
      )}

      <div className="space-y-2.5">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Visual style">
          {STYLES.map((s) => (
            <button key={s} type="button" aria-pressed={style === s} onClick={() => setStyle(style === s ? '' : s)}
              className={cn('rounded-full border px-2.5 py-1 text-caption transition-colors', style === s ? 'border-brand/50 bg-brand-soft text-brand-ink' : 'border-line text-ink-muted hover:text-ink')}>{s}</button>
          ))}
        </div>
        <label className="flex items-start gap-2 text-small">
          <input type="checkbox" checked={withText} onChange={(e) => setWithText(e.target.checked)} className="mt-1 size-4 accent-[var(--brand)]" />
          <span>Put a headline, subline and call to action on the image<span className="block text-caption text-ink-muted">Taken from your post. Needs an image model that renders text well (GPT Image, Imagen, Ideogram, Nano Banana). Check the spelling in the result.</span></span>
        </label>
        <div className="flex flex-wrap items-end gap-2">
          <div className="min-w-48 flex-1"><input aria-label="Image direction" value={extra} maxLength={300} onChange={(e) => setExtra(e.target.value)} placeholder="Optional: colours, mood, what must appear" className={cn(controlCls, "w-full")} /></div>
          <Button variant={saved ? 'secondary' : 'primary'} loading={m.imagePrompt.isPending} icon={saved ? <RefreshCw className="size-4" /> : <Sparkles className="size-4" />} onClick={generate}>
            {m.imagePrompt.isPending ? 'Writing...' : saved ? 'Write a new one' : 'Generate image prompt'}
          </Button>
        </div>
        {err && (
          <p role="alert" className="rounded-input bg-danger-soft px-3 py-2 text-small text-danger-ink">
            {err.status === 503 ? 'AI is not configured, so an image prompt cannot be written. Set the provider key in backend/.env.' : err.message}
          </p>
        )}
      </div>
    </div>
  )
}

/** Editor, visual, checklist, preview and the decision for one platform version. Remounts when the editable text changes on the server. */
export function VariantEditor({ v, rule, profile, onNext, plannedAt, solo = true }: { v: Variant; rule: PlatformRule; profile: BrandProfile; onNext?: () => void; plannedAt?: string; solo?: boolean }) {
  const m = useStudioMutations()
  const accounts = useAccounts()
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
  const locked = v.status === 'publishing' || v.status === 'published'
  const page = (accounts.data ?? []).filter((a) => a.platform === v.platform).length > 1 ? (accounts.data ?? []).find((a) => a.id === v.social_account_id)?.display_name : ''

  const copy = async () => {
    const text = [body, tags.length ? tags.map((t) => `#${t}`).join(' ') : ''].filter(Boolean).join('\n\n')
    try { await navigator.clipboard.writeText(text); toast.success('Copied for manual posting') } catch { toast.error('Clipboard is not available here') }
  }

  return (
    <div className="space-y-5">
      {/* Identity + progress */}
      <Card className="relative overflow-hidden">
        <span aria-hidden className="absolute inset-y-0 left-0 w-1" style={{ background: PLATFORM_DOT[v.platform] }} />
        <div className="grid gap-4 p-4 pl-5 lg:grid-cols-[auto_minmax(0,1fr)] lg:items-center lg:gap-8">
          <div className="flex flex-wrap items-center gap-2">
            {!solo && <span className="text-caption font-medium text-ink-muted">Progress</span>}
            {solo && <span className="inline-flex items-center gap-2 text-body-lg font-semibold"><span className="size-2.5 rounded-full" style={{ background: PLATFORM_DOT[v.platform] }} aria-hidden />{PLATFORM_LABEL[v.platform]}{page && <span className="font-normal text-ink-muted"> · {page}</span>}</span>}
            <StatusBadge status={v.status} />{solo && <ImportanceBadge importance={v.importance} />}
          </div>
          <Stepper status={v.status} />
        </div>
      </Card>

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,25rem)]">
        <div className="min-w-0 space-y-5">
          <Section title="Post" hint={`${rule.label}: ${rule.style}`}
            action={<CharRing used={longest} max={rule.max_chars} />}>
            <div>
              <label htmlFor={`body-${v.id}`} className="sr-only">Post text</label>
              <textarea id={`body-${v.id}`} value={body} onChange={(e) => setBody(e.target.value)} disabled={locked} className={cn(areaCls, 'min-h-64 font-sans')} />
              <p className="mt-1.5 flex flex-wrap justify-between gap-x-4 text-caption text-ink-muted">
                <span>{rule.thread ? 'Separate thread posts with a line containing ---' : `Ideal length: ${rule.ideal_length}`}</span>
                {rule.thread && <span>Ideal: {rule.ideal_length}</span>}
              </p>
            </div>
            <div className="grid gap-4 md:grid-cols-2">
              <TagInput label="Hashtags" values={tags} onChange={setTags} hint={`${rule.label} works best with ${rule.ideal_hashtags}. Max ${rule.max_hashtags}.`} placeholder="Add a hashtag" />
              <Input label="Call to action" value={cta} onChange={(e) => setCta(e.target.value)} hint={rule.cta_style} />
            </div>
            {v.problems.length > 0 && (
              <ul role="alert" className="space-y-1 rounded-card border border-warning/40 bg-warning-soft p-3 text-small text-warning-ink">
                {v.problems.map((p) => <li key={p}>{p}</li>)}
              </ul>
            )}
            <div className="flex flex-wrap items-center gap-2 border-t border-line pt-4">
              <Button loading={m.save.isPending} disabled={!dirty || locked} icon={<Save className="size-4" />}
                onClick={() => m.save.mutate({ id: v.id, body, hashtags: tags, cta, media_suggestion: media }, {
                  onSuccess: () => toast.success('Saved. Safety checks re-ran on your edits.'), onError: fail })}>
                Save changes
              </Button>
              <Button variant="secondary" icon={<Copy className="size-4" />} onClick={() => void copy()}>Copy for manual posting</Button>
              {dirty && <span className="text-caption text-warning-ink">Unsaved edits</span>}
            </div>
          </Section>

          <Section title="Visual" hint={`Image or video for ${rule.label}: ${rule.media_format}`}>
            <div className="space-y-2">
              <p className="eyebrow">Image prompt</p>
              <ImagePromptCard v={v} body={body} cta={cta} tags={tags} />
            </div>
            <div className="space-y-2 border-t border-line pt-4">
              <p className="eyebrow">Attached media {rule.media_required ? '(required)' : '(optional)'}</p>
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
              <div>
                <label htmlFor={`media-${v.id}`} className="mb-1 block text-small font-medium">Media note</label>
                <textarea id={`media-${v.id}`} value={media} onChange={(e) => setMedia(e.target.value)} className={cn(areaCls, 'min-h-16 text-small leading-6')} />
                <p className="mt-1 text-caption text-ink-muted">What to attach, in your words. Saved with the post.</p>
              </div>
              {(v.status === 'approved' || v.status === 'scheduled') && <p className="text-caption text-ink-muted">Changing media on an approved or scheduled post sends it back for review.</p>}
            </div>
          </Section>
          <MediaPicker key={String(picker)} open={picker} onClose={() => setPicker(false)} selected={v.media.map((a) => a.id)} saving={attach.isPending}
            onSave={(ids) => attach.mutate({ variantId: v.id, mediaIds: ids }, { onSuccess: () => { toast.success('Media updated'); setPicker(false) }, onError: fail })} />

          {!locked && v.status !== 'scheduled' && (
            <Section title="Refine with AI" hint="Rewrite this version. Replaces the text above, then re-runs the safety checks.">
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="Quick rewrites">
                {TWEAKS.map((t) => (
                  <button key={t} type="button" onClick={() => setInstruction(t)}
                    className={cn('rounded-full border px-2.5 py-1 text-caption transition-colors', instruction === t ? 'border-brand/50 bg-brand-soft text-brand-ink' : 'border-line text-ink-muted hover:text-ink')}>{t}</button>
                ))}
              </div>
              <div className="flex flex-wrap items-end gap-2">
                <div className="min-w-48 flex-1"><input aria-label="Rewrite instruction" value={instruction} maxLength={500} onChange={(e) => setInstruction(e.target.value)} placeholder="e.g. shorter, more practical, add a question" className={cn(controlCls, "w-full")} /></div>
                <Button variant="secondary" loading={m.regenerate.isPending} icon={<RefreshCw className="size-4" />}
                  onClick={() => m.regenerate.mutate({ id: v.id, instruction }, { onSuccess: () => toast.success('Regenerated'), onError: fail })}>
                  Regenerate
                </Button>
              </div>
              {dirty && <p className="text-caption text-warning-ink">Regenerating replaces your unsaved edits for this platform.</p>}
            </Section>
          )}
        </div>

        <div className="min-w-0 space-y-5 xl:sticky xl:top-4">
          <PostPreview platform={v.platform} name={profile.display_name || 'Your name'} headline={profile.headline}
            body={body} hashtags={tags} cta={cta} mediaSuggestion={media} media={v.media} />

          <Checklist checks={checksFor(v, rule, body, tags, cta)} />

          <Card className="p-4" aria-label="Approve and schedule">
            <p className="eyebrow mb-3">Approve and schedule</p>
            {v.problems.length > 0 && <p className="mb-3 text-small text-warning-ink">Fix the problems listed first.</p>}
            {dirty ? (
              <p role="status" className="text-small text-ink-muted">You have unsaved edits. Save changes first so the approved text is the text you see.</p>
            ) : !accounts.data ? (
              <p className="text-small text-ink-muted">Loading accounts...</p>
            ) : (
              <DecisionPanel v={v} accounts={accounts.data} className="space-y-3" onScheduled={onNext} plannedAt={plannedAt} />
            )}
          </Card>

          <Card className="p-4" aria-label="Claim check">
            <h3 className="eyebrow mb-3">Claim check</h3>
            {v.claims.length === 0 ? (
              <p className="text-small text-ink-muted">No statements about you or your work were made. Nothing needs a fact.</p>
            ) : (
              <ul className="space-y-2">
                {v.claims.map((c, i) => (
                  <motion.li key={`${c.text}-${i}`} initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: i * 0.04 }} className="flex gap-2 text-small">
                    {c.verified ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" aria-label="Verified" /> : <XCircle className="mt-0.5 size-4 shrink-0 text-danger" aria-label="Unverified" />}
                    <span><span>{c.text}</span>
                      <span className="block text-caption text-ink-muted">{c.verified ? `Backed by: ${c.fact_statement}` : 'No matching verified fact. This draft cannot auto-publish.'}</span></span>
                  </motion.li>
                ))}
              </ul>
            )}
            {v.flags.length > 0 && (
              <ul className="mt-3 space-y-1 border-t border-line pt-3 text-small text-warning-ink">
                {v.flags.map((f) => <li key={f}>{f}</li>)}
              </ul>
            )}
            {v.claims.some((c) => !c.verified) && (
              <p className="mt-3 text-caption text-ink-muted">If a claim is true, <Link to="/facts" className="font-medium text-brand-ink hover:underline">add it as a verified fact</Link>, then regenerate or edit this draft.</p>
            )}
            <p className="mt-3 border-t border-line pt-3 text-caption text-ink-muted">
              Generated by {String(v.ai_metadata.model ?? 'AI')}{v.ai_metadata.provider ? ` (${String(v.ai_metadata.provider)})` : ''} · prompt {String(v.ai_metadata.prompt_version ?? '')} ·{' '}
              {v.ai_metadata.input_tokens != null ? `${String(v.ai_metadata.input_tokens)} in / ${String(v.ai_metadata.output_tokens)} out tokens` : 'tokens Unavailable'}
            </p>
          </Card>
        </div>
      </div>
    </div>
  )
}
