import { useState, type FormEvent } from 'react'
import { CalendarClock, ClipboardPaste } from 'lucide-react'
import { Button } from '../../components/ui/Button'
import { Select } from '../../components/ui/Controls'
import { Input, Textarea } from '../../components/ui/Field'
import { Modal, ModalActions } from '../../components/ui/Modal'
import type { PlanFormat, PlanItemInfo } from '../../lib/api'

const FORMATS: { value: PlanFormat; label: string }[] = [
  { value: 'text', label: 'Text' }, { value: 'photo', label: 'Photo' }, { value: 'link', label: 'Link' },
  { value: 'question', label: 'Question' }, { value: 'list', label: 'List' }, { value: 'behind_the_scenes', label: 'Behind the scenes' },
]
const pad = (n: number) => String(n).padStart(2, '0')
const toLocal = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`

export function PasteModal({ open, onClose, onSave, loading }: { open: boolean; onClose: () => void; onSave: (text: string) => void; loading: boolean }) {
  const [text, setText] = useState('')
  const submit = (e: FormEvent) => { e.preventDefault(); onSave(text) }
  return (
    <Modal open={open} onClose={onClose} icon={ClipboardPaste} title="Paste existing posts" description="Paste a few real posts from this Page so the analysis can learn its voice. Separate posts with a blank line.">
      <form onSubmit={submit} className="space-y-4">
        <Textarea label="Posts" value={text} onChange={(e) => setText(e.target.value)} className="min-h-56" maxLength={60000}
          placeholder={'First post text...\n\nSecond post text...'} hint="Up to 40 posts. They stay in BrandPilot and are only used to understand and plan for this Page." />
        <ModalActions>
          <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" loading={loading} disabled={text.trim().length < 20}>Save posts</Button>
        </ModalActions>
      </form>
    </Modal>
  )
}

export function ItemModal({ item, pillars, onClose, onSave, loading }: {
  item: PlanItemInfo; pillars: string[]; onClose: () => void; loading: boolean
  onSave: (f: Partial<{ title: string; brief: string; caption: string; description: string; pillar: string; format: PlanFormat; scheduled_for: string }>) => void
}) {
  const [title, setTitle] = useState(item.title)
  const [pillar, setPillar] = useState(item.pillar)
  const [format, setFormat] = useState<PlanFormat>(item.format)
  const [when, setWhen] = useState(toLocal(new Date(item.scheduled_for)))
  const [brief, setBrief] = useState(item.brief)
  const [caption, setCaption] = useState(item.caption)
  const [description, setDescription] = useState(item.description)
  const changedTime = when !== toLocal(new Date(item.scheduled_for))
  const submit = (e: FormEvent) => {
    e.preventDefault()
    onSave({ title, pillar, format, brief, caption, description, ...(changedTime ? { scheduled_for: new Date(when).toISOString() } : {}) })
  }
  const options = [...new Set([...pillars, ...(item.pillar ? [item.pillar] : [])])]
  return (
    <Modal open onClose={onClose} size="lg" icon={CalendarClock} title="Edit idea" description="Changing an approved idea sends it back for approval.">
      <form onSubmit={submit} className="space-y-4">
        <Input label="Title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} required />
        <div className="grid gap-4 sm:grid-cols-3">
          <Select label="Pillar" value={pillar} onChange={(e) => setPillar(e.target.value)}><option value="">None</option>{options.map((p) => <option key={p} value={p}>{p}</option>)}</Select>
          <Select label="Format" value={format} onChange={(e) => setFormat(e.target.value as PlanFormat)}>{FORMATS.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}</Select>
          <Input label="Planned time" type="datetime-local" value={when} min={toLocal(new Date())} onChange={(e) => setWhen(e.target.value)} />
        </div>
        <Textarea label="Angle" value={brief} onChange={(e) => setBrief(e.target.value)} className="min-h-24" hint="What the post should say and the reader's takeaway. The draft is written from this." />
        <Textarea label="Suggested opening or caption" value={caption} onChange={(e) => setCaption(e.target.value)} className="min-h-20" />
        <Input label="What it delivers" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={600} />
        <ModalActions>
          <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" loading={loading} disabled={!title.trim()}>Save idea</Button>
        </ModalActions>
      </form>
    </Modal>
  )
}
