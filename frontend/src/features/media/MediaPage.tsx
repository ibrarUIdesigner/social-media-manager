import { AnimatePresence, motion } from 'framer-motion'
import { Search, Trash2, UploadCloud } from 'lucide-react'
import { useRef, useState, type DragEvent } from 'react'
import { Button } from '../../components/ui/Button'
import { Card, PageHeader } from '../../components/ui/Card'
import { Badge, EmptyState, ErrorState, Skeleton } from '../../components/ui/Feedback'
import { Input, Textarea } from '../../components/ui/Field'
import { ConfirmDialog, Modal } from '../../components/ui/Modal'
import { TagInput } from '../../components/ui/TagInput'
import { useToast } from '../../components/ui/Toast'
import { ApiError, type MediaAsset } from '../../lib/api'
import { cn, fmtBytes, fmtDuration } from '../../lib/cn'
import { useMedia, useMediaMutations } from '../../lib/queries'
import { CATEGORY_LABEL, MediaThumb } from './MediaThumb'

const sel = 'h-9 rounded-input border border-border bg-surface px-2 text-sm focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/30'

export function MediaPage() {
  const toast = useToast()
  const m = useMediaMutations()
  const [category, setCategory] = useState('')
  const [kind, setKind] = useState('')
  const [q, setQ] = useState('')
  const [uploadCat, setUploadCat] = useState('uploaded')
  const [drag, setDrag] = useState(false)
  const [busy, setBusy] = useState<string[]>([])
  const [open, setOpen] = useState<MediaAsset | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const list = useMedia({ category, kind, q })
  const filtered = !!(category || kind || q)

  const send = async (files: FileList | File[]) => {
    for (const file of Array.from(files)) {
      setBusy((b) => [...b, file.name])
      try {
        await m.upload.mutateAsync({ file, category: uploadCat, alt_text: '', tags: '' })
        toast.success(`${file.name} uploaded`)
      } catch (e) {
        toast.error(`${file.name}: ${e instanceof ApiError ? e.message : 'upload failed'}`)
      } finally {
        setBusy((b) => b.filter((n) => n !== file.name))
      }
    }
  }
  const onDrop = (e: DragEvent) => { e.preventDefault(); setDrag(false); if (e.dataTransfer.files.length) void send(e.dataTransfer.files) }

  return (
    <>
      <PageHeader title="Media library" subtitle="Images and video for this workspace. File type and size are checked from the file itself." />

      <div onDragOver={(e) => { e.preventDefault(); setDrag(true) }} onDragLeave={() => setDrag(false)} onDrop={onDrop}
        className={cn('mb-5 rounded-card border-2 border-dashed p-6 text-center transition-colors', drag ? 'border-accent bg-accent/8' : 'border-border bg-surface')}>
        <UploadCloud className="mx-auto mb-2 size-7 text-muted" aria-hidden />
        <p className="font-medium">Drop files here, or</p>
        <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
          <Button onClick={() => input.current?.click()}>Choose files</Button>
          <label className="flex items-center gap-2 text-sm text-muted">Save as
            <select aria-label="Upload category" className={sel} value={uploadCat} onChange={(e) => setUploadCat(e.target.value)}>
              {Object.entries(CATEGORY_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </label>
        </div>
        <input ref={input} type="file" multiple accept="image/png,image/jpeg,image/gif,image/webp,video/mp4,video/quicktime" className="sr-only" aria-label="Choose files to upload"
          onChange={(e) => { if (e.target.files) void send(e.target.files); e.target.value = '' }} />
        <p className="mt-3 text-xs text-muted">PNG, JPEG, GIF, WebP up to 10 MB. MP4 or MOV up to 100 MB. Video thumbnails are not generated; the browser previews the file.</p>
        {busy.length > 0 && <p role="status" className="mt-2 text-sm">Uploading {busy.join(', ')}...</p>}
      </div>

      <div className="mb-4 flex flex-wrap gap-2">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-muted" aria-hidden />
          <input aria-label="Search media" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, tag or alt text"
            className="h-9 w-64 rounded-input border border-border bg-surface pl-8 pr-3 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/30" />
        </div>
        <select aria-label="Filter by category" className={sel} value={category} onChange={(e) => setCategory(e.target.value)}>
          <option value="">All categories</option>{Object.entries(CATEGORY_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <select aria-label="Filter by type" className={sel} value={kind} onChange={(e) => setKind(e.target.value)}>
          <option value="">Images and video</option><option value="image">Images</option><option value="video">Video</option>
        </select>
        {filtered && <Button variant="ghost" onClick={() => { setCategory(''); setKind(''); setQ('') }}>Clear filters</Button>}
      </div>

      {list.isError ? <ErrorState message="Could not load media" onRetry={() => void list.refetch()} /> : !list.data ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-5">{Array.from({ length: 5 }, (_, i) => <Skeleton key={i} className="aspect-square" />)}</div>
      ) : list.data.length === 0 ? (
        <Card><EmptyState title={filtered ? 'No files match' : 'No media yet'} body={filtered ? 'Try clearing a filter.' : 'Upload graphics, screenshots or videos to attach to posts.'} /></Card>
      ) : (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-5">
          <AnimatePresence initial={false}>
            {list.data.map((a) => (
              <motion.li key={a.id} layout initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.96 }}>
                <button onClick={() => setOpen(a)} className="group block w-full overflow-hidden rounded-card border border-border bg-surface text-left shadow-card transition-transform duration-200 hover:-translate-y-0.5">
                  <MediaThumb id={a.id} mime={a.mime_type} alt={a.alt_text || a.original_name} className="aspect-square w-full" />
                  <div className="p-2">
                    <p className="truncate text-sm font-medium">{a.original_name}</p>
                    <p className="truncate text-xs text-muted">{CATEGORY_LABEL[a.category]}</p>
                    {a.in_use > 0 && <Badge tone="indigo">Used in {a.in_use}</Badge>}
                  </div>
                </button>
              </motion.li>
            ))}
          </AnimatePresence>
        </ul>
      )}
      {open && <MediaDetail key={open.id} asset={open} onClose={() => setOpen(null)} />}
    </>
  )
}

function MediaDetail({ asset, onClose }: { asset: MediaAsset; onClose: () => void }) {
  const toast = useToast()
  const m = useMediaMutations()
  const [alt, setAlt] = useState(asset.alt_text)
  const [tags, setTags] = useState(asset.tags)
  const [cat, setCat] = useState<string>(asset.category)
  const [confirm, setConfirm] = useState(false)
  const dirty = alt !== asset.alt_text || cat !== asset.category || tags.join() !== asset.tags.join()
  const fail = (e: unknown) => toast.error(e instanceof ApiError ? e.message : 'Something went wrong')
  const video = asset.mime_type.startsWith('video/')

  return (
    <Modal open onClose={onClose} title={asset.original_name}>
      <div className="space-y-4">
        <MediaThumb id={asset.id} mime={asset.mime_type} alt={alt || asset.original_name} controls className="max-h-72 w-full rounded-card object-contain" />
        <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs text-muted">
          <div><dt>Type</dt><dd className="text-text">{asset.mime_type}</dd></div>
          <div><dt>Size</dt><dd className="text-text">{fmtBytes(asset.size_bytes)}</dd></div>
          <div><dt>Dimensions</dt><dd className="text-text">{asset.width && asset.height ? `${asset.width} x ${asset.height}` : 'Unavailable'}</dd></div>
          {video && <div><dt>Duration</dt><dd className="text-text">{fmtDuration(asset.duration_seconds)}</dd></div>}
          <div><dt>Used in posts</dt><dd className="text-text">{asset.in_use}</dd></div>
        </dl>
        <Textarea label="Alt text" value={alt} onChange={(e) => setAlt(e.target.value)} className="min-h-16" hint="Describes the image for accessibility. Sent to LinkedIn with the post." maxLength={1000} />
        <div className="space-y-1.5">
          <label htmlFor="cat" className="block text-sm font-medium">Category</label>
          <select id="cat" className={cn(sel, 'w-full')} value={cat} onChange={(e) => setCat(e.target.value)}>
            {Object.entries(CATEGORY_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </div>
        <TagInput label="Tags" values={tags} onChange={setTags} placeholder="Add a tag" />
        <div className="flex justify-between gap-2">
          <Button variant="ghost" className="hover:text-danger" icon={<Trash2 className="size-4" />} onClick={() => setConfirm(true)}>Delete</Button>
          <Button disabled={!dirty} loading={m.patch.isPending}
            onClick={() => m.patch.mutate({ id: asset.id, alt_text: alt, category: cat, tags }, { onSuccess: () => { toast.success('Saved'); onClose() }, onError: fail })}>
            Save changes
          </Button>
        </div>
      </div>
      <ConfirmDialog open={confirm} onClose={() => setConfirm(false)} title="Delete this file?"
        body="The file is removed from storage. It cannot be deleted while attached to a scheduled post, or after use in a published post."
        confirmLabel="Delete file"
        onConfirm={() => m.remove.mutate(asset.id, { onSuccess: () => { toast.success('File deleted'); onClose() }, onError: fail })} />
    </Modal>
  )
}

export function MediaPicker({ open, onClose, selected, onSave, saving }: {
  open: boolean; onClose: () => void; selected: string[]; onSave: (ids: string[]) => void; saving?: boolean
}) {
  const [pick, setPick] = useState<string[]>(selected)
  const [q, setQ] = useState('')
  const list = useMedia({ q })
  const toggle = (id: string) => setPick((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]))
  return (
    <Modal open={open} onClose={onClose} title="Attach media">
      <Input label="Search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, tag or alt text" />
      <div className="mt-3 max-h-72 overflow-y-auto">
        {!list.data ? <Skeleton className="h-24" /> : list.data.length === 0 ? (
          <p className="py-6 text-center text-muted">No media. Upload files in the Media library first.</p>
        ) : (
          <ul className="grid grid-cols-3 gap-2">
            {list.data.map((a) => {
              const on = pick.includes(a.id)
              return (
                <li key={a.id}>
                  <button role="checkbox" aria-checked={on} onClick={() => toggle(a.id)}
                    className={cn('block w-full overflow-hidden rounded-card border-2 text-left', on ? 'border-accent' : 'border-transparent')}>
                    <MediaThumb id={a.id} mime={a.mime_type} alt={a.alt_text || a.original_name} className="aspect-square w-full" />
                    <span className="block truncate px-1 py-0.5 text-xs">{a.original_name}</span>
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </div>
      <p className="mt-2 text-xs text-muted">One image per post is supported so far.</p>
      <div className="mt-3 flex justify-end gap-2">
        <Button variant="secondary" onClick={onClose}>Cancel</Button>
        <Button loading={saving} onClick={() => onSave(pick)}>Attach {pick.length || ''}</Button>
      </div>
    </Modal>
  )
}
