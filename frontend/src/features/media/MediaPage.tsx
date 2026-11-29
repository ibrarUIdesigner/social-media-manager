import { AnimatePresence, motion } from 'framer-motion'
import { Film, Image as ImageIcon, ImagePlus, Trash2, UploadCloud } from 'lucide-react'
import { useRef, useState, type ClipboardEvent, type DragEvent } from 'react'
import { Button } from '../../components/ui/Button'
import { Card, PageHeader } from '../../components/ui/Card'
import { Segmented, SearchInput, Select, controlCls } from '../../components/ui/Controls'
import { Badge, EmptyState, ErrorState, Skeleton } from '../../components/ui/Feedback'
import { Input, Textarea } from '../../components/ui/Field'
import { ConfirmDialog, Modal, ModalActions } from '../../components/ui/Modal'
import { ProgressBar } from '../../components/ui/States'
import { TagInput } from '../../components/ui/TagInput'
import { useToast } from '../../components/ui/Toast'
import { ApiError, type MediaAsset } from '../../lib/api'
import { cn, fmtBytes, fmtDuration } from '../../lib/cn'
import { useMedia, useMediaMutations } from '../../lib/queries'
import { CATEGORY_LABEL, MediaThumb } from './MediaThumb'

const sel = controlCls

export function MediaPage() {
  const toast = useToast()
  const m = useMediaMutations()
  const [category, setCategory] = useState('')
  const [kind, setKind] = useState('')
  const [q, setQ] = useState('')
  const [uploadCat, setUploadCat] = useState('uploaded')
  const [drag, setDrag] = useState(false)
  const [busy, setBusy] = useState<Record<string, number>>({})
  const [open, setOpen] = useState<MediaAsset | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const list = useMedia({ category, kind, q })
  const filtered = !!(category || kind || q)

  const send = async (files: FileList | File[]) => {
    for (const file of Array.from(files)) {
      setBusy((b) => ({ ...b, [file.name]: 0 }))
      try {
        await m.upload.mutateAsync({ file, category: uploadCat, alt_text: '', tags: '', onProgress: (f) => setBusy((b) => ({ ...b, [file.name]: f })) })
        toast.success(`${file.name} uploaded`)
      } catch (e) {
        toast.error(`${file.name}: ${e instanceof ApiError ? e.message : 'upload failed'}`)
      } finally {
        setBusy((b) => { const { [file.name]: _done, ...rest } = b; return rest })
      }
    }
  }
  const onDrop = (e: DragEvent) => { e.preventDefault(); setDrag(false); if (e.dataTransfer.files.length) void send(e.dataTransfer.files) }

  return (
    <div className="space-y-5">
      <PageHeader eyebrow="Media library" title="Assets for every post" subtitle="Images and video for this workspace. File type and size are checked from the file itself."
        actions={list.data ? <span className="rounded-full bg-surface-sunken px-3 py-1 text-caption text-ink-muted"><span className="tabular font-semibold text-ink">{list.data.length}</span> {list.data.length === 1 ? 'file' : 'files'}{filtered ? ' shown' : ''}</span> : undefined} />

      <div onDragOver={(e) => { e.preventDefault(); setDrag(true) }} onDragLeave={() => setDrag(false)} onDrop={onDrop}
        className={cn('relative overflow-hidden rounded-card border-2 border-dashed px-6 py-5 transition-colors', drag ? 'border-brand bg-brand-soft' : 'border-line-strong/40 bg-surface')}>
        <div className="flex flex-wrap items-center gap-4">
          <span className={cn('grid size-12 shrink-0 place-items-center rounded-xl transition-colors', drag ? 'bg-brand text-brand-on' : 'bg-brand-soft text-brand-ink')}><UploadCloud className="size-6" aria-hidden /></span>
          <div className="min-w-0 flex-1">
            <p className="font-semibold">{drag ? 'Release to upload' : 'Drop files here, or choose them'}</p>
            <p className="text-caption text-ink-muted">PNG, JPEG, GIF, WebP up to 10 MB. MP4 or MOV up to 100 MB. Video thumbnails are not generated; the browser previews the file.</p>
            {Object.keys(busy).length > 0 && (
              <ul role="status" className="mt-2 space-y-1.5">
                {Object.entries(busy).map(([name, f]) => (
                  <li key={name} className="flex items-center gap-3 text-caption">
                    <span className="w-40 truncate">{name}</span>
                    <ProgressBar className="max-w-48" value={f} label={`Uploading ${name}`} />
                    <span className="tabular text-ink-muted">{f >= 1 ? 'Processing' : `${Math.round(f * 100)}%`}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Select aria-label="Upload category" className="w-48" value={uploadCat} onChange={(e) => setUploadCat(e.target.value)}>
              {Object.entries(CATEGORY_LABEL).map(([k, v]) => <option key={k} value={k}>Save as: {v}</option>)}
            </Select>
            <Button onClick={() => input.current?.click()}>Choose files</Button>
          </div>
        </div>
        <input ref={input} type="file" multiple accept="image/png,image/jpeg,image/gif,image/webp,video/mp4,video/quicktime" className="sr-only" aria-label="Choose files to upload"
          onChange={(e) => { if (e.target.files) void send(e.target.files); e.target.value = '' }} />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <SearchInput label="Search media" value={q} onChange={setQ} placeholder="Search name, tag or alt text" className="w-72" />
        <Select aria-label="Filter by category" className="w-52" value={category} onChange={(e) => setCategory(e.target.value)}>
          <option value="">All categories</option>{Object.entries(CATEGORY_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </Select>
        <Segmented name="media-kind" label="Type" value={kind as '' | 'image' | 'video'} onChange={setKind}
          options={[{ value: '', label: 'All' }, { value: 'image', label: 'Images' }, { value: 'video', label: 'Video' }]} />
        {filtered && <Button variant="ghost" onClick={() => { setCategory(''); setKind(''); setQ('') }}>Clear filters</Button>}
      </div>

      {list.isError ? <ErrorState message="Could not load media" error={list.error} onRetry={() => void list.refetch()} /> : !list.data ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-5">{Array.from({ length: 5 }, (_, i) => <Skeleton key={i} className="aspect-square" />)}</div>
      ) : list.data.length === 0 ? (
        <Card><EmptyState title={filtered ? 'No files match' : 'No media yet'} body={filtered ? 'Try clearing a filter.' : 'Upload graphics, screenshots or videos to attach to posts.'} /></Card>
      ) : (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-5">
          <AnimatePresence initial={false}>
            {list.data.map((a) => (
              <motion.li key={a.id} layout initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.96 }}>
                <button onClick={() => setOpen(a)} className="group block w-full overflow-hidden rounded-card border border-line bg-surface text-left shadow-xs transition-[box-shadow,border-color] duration-150 hover:border-line-strong hover:shadow-sm">
                  <MediaThumb id={a.id} mime={a.mime_type} alt={a.alt_text || a.original_name} className="aspect-square w-full" />
                  <div className="p-2">
                    <p className="truncate text-sm font-medium">{a.original_name}</p>
                    <p className="truncate text-xs text-ink-muted">{CATEGORY_LABEL[a.category]}</p>
                    {a.in_use > 0 && <Badge tone="indigo">Used in {a.in_use}</Badge>}
                  </div>
                </button>
              </motion.li>
            ))}
          </AnimatePresence>
        </ul>
      )}
      {open && <MediaDetail key={open.id} asset={open} onClose={() => setOpen(null)} />}
    </div>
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
    <Modal open onClose={onClose} title={asset.original_name} size="lg" icon={video ? Film : ImageIcon}
      description={`${fmtBytes(asset.size_bytes)} · ${asset.mime_type}`}>
      <div className="grid gap-6 md:grid-cols-2">
        <div className="space-y-4">
        <MediaThumb id={asset.id} mime={asset.mime_type} alt={alt || asset.original_name} controls className="max-h-72 w-full rounded-card border border-line bg-surface-sunken object-contain" />
        <dl className="grid grid-cols-2 gap-x-4 gap-y-3 rounded-lg bg-surface-sunken px-3.5 py-3 text-xs [&_dd]:mt-0.5 [&_dd]:text-sm [&_dd]:text-ink [&_dt]:text-ink-muted">
          <div><dt>Type</dt><dd>{asset.mime_type}</dd></div>
          <div><dt>Size</dt><dd>{fmtBytes(asset.size_bytes)}</dd></div>
          <div><dt>Dimensions</dt><dd className="text-text">{asset.width && asset.height ? `${asset.width} x ${asset.height}` : 'Unavailable'}</dd></div>
          {video && <div><dt>Duration</dt><dd className="text-text">{fmtDuration(asset.duration_seconds)}</dd></div>}
          <div><dt>Used in posts</dt><dd className="text-text">{asset.in_use}</dd></div>
        </dl>
        </div>
        <div className="space-y-4">
        <Textarea label="Alt text" value={alt} onChange={(e) => setAlt(e.target.value)} className="min-h-16" hint="Describes the image for accessibility. Sent to LinkedIn with the post." maxLength={1000} />
        <div className="space-y-1.5">
          <label htmlFor="cat" className="block text-sm font-medium">Category</label>
          <select id="cat" className={cn(sel, 'w-full')} value={cat} onChange={(e) => setCat(e.target.value)}>
            {Object.entries(CATEGORY_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </div>
        <TagInput label="Tags" values={tags} onChange={setTags} placeholder="Add a tag" />
        </div>
      </div>
      <ModalActions>
          <Button variant="ghost" className="hover:text-danger sm:mr-auto" icon={<Trash2 className="size-4" />} onClick={() => setConfirm(true)}>Delete</Button>
          <Button disabled={!dirty} loading={m.patch.isPending}
            onClick={() => m.patch.mutate({ id: asset.id, alt_text: alt, category: cat, tags }, { onSuccess: () => { toast.success('Saved'); onClose() }, onError: fail })}>
            Save changes
          </Button>
      </ModalActions>
      <ConfirmDialog open={confirm} onClose={() => setConfirm(false)} title="Delete this file?"
        body="The file is removed from storage. It cannot be deleted while attached to a scheduled post, or after use in a published post."
        confirmLabel="Delete file"
        onConfirm={() => m.remove.mutate(asset.id, { onSuccess: () => { toast.success('File deleted'); onClose() }, onError: fail })} />
    </Modal>
  )
}

const UPLOAD_ACCEPT = 'image/png,image/jpeg,image/gif,image/webp,video/mp4,video/quicktime'

/** Choose from the library, or upload right here (drop, browse or paste) so the Media page is not a detour. */
export function MediaPicker({ open, onClose, selected, onSave, saving }: {
  open: boolean; onClose: () => void; selected: string[]; onSave: (ids: string[]) => void; saving?: boolean
}) {
  const toast = useToast()
  const up = useMediaMutations()
  const [pick, setPick] = useState<string[]>(selected)
  const [q, setQ] = useState('')
  const [drag, setDrag] = useState(false)
  const [busy, setBusy] = useState<Record<string, number>>({})
  const input = useRef<HTMLInputElement>(null)
  const list = useMedia({ q })
  const toggle = (id: string) => setPick((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]))

  const send = async (files: FileList | File[]) => {
    const added: string[] = []
    for (const file of Array.from(files)) {
      setBusy((b) => ({ ...b, [file.name]: 0 }))
      try {
        const a = await up.upload.mutateAsync({ file, category: 'uploaded', alt_text: '', tags: '', onProgress: (f) => setBusy((b) => ({ ...b, [file.name]: f })) })
        added.push(a.id)
      } catch (e) {
        toast.error(`${file.name}: ${e instanceof ApiError ? e.message : 'upload failed'}`)
      } finally {
        setBusy((b) => { const { [file.name]: _done, ...rest } = b; return rest })
      }
    }
    // What was just uploaded is what you want on this post, so it is selected for you.
    if (added.length) { setPick(added); setQ(''); toast.success(added.length === 1 ? 'Uploaded and selected' : `${added.length} files uploaded and selected`) }
  }
  const onDrop = (e: DragEvent) => { e.preventDefault(); setDrag(false); if (e.dataTransfer.files.length) void send(e.dataTransfer.files) }
  const onPaste = (e: ClipboardEvent<HTMLDivElement>) => {
    const files = Array.from(e.clipboardData.files).filter((f) => f.type.startsWith('image/'))
    if (files.length) { e.preventDefault(); void send(files) }
  }
  const uploading = Object.keys(busy).length > 0

  return (
    <Modal open={open} onClose={onClose} size="lg" title="Attach media" icon={ImagePlus} description="Upload an image, or pick one from your media library.">
      <div onPaste={onPaste} className="space-y-3">
        <div onDragOver={(e) => { e.preventDefault(); setDrag(true) }} onDragLeave={() => setDrag(false)} onDrop={onDrop}
          className={cn('flex flex-wrap items-center gap-3 rounded-card border-2 border-dashed px-4 py-3 transition-colors', drag ? 'border-brand bg-brand-soft' : 'border-line-strong/40 bg-surface-sunken/40')}>
          <span className={cn('grid size-10 shrink-0 place-items-center rounded-lg', drag ? 'bg-brand text-brand-on' : 'bg-brand-soft text-brand-ink')}><UploadCloud className="size-5" aria-hidden /></span>
          <div className="min-w-0 flex-1">
            <p className="text-small font-medium">{drag ? 'Release to upload' : 'Drop an image here, paste one, or browse'}</p>
            <p className="text-caption text-ink-muted">PNG, JPEG, GIF or WebP up to 10 MB. MP4 or MOV up to 100 MB. Checked from the file itself.</p>
          </div>
          <Button type="button" variant="secondary" loading={uploading} icon={<UploadCloud className="size-4" />} onClick={() => input.current?.click()}>Upload</Button>
          <input ref={input} type="file" multiple accept={UPLOAD_ACCEPT} className="sr-only" aria-label="Choose files to upload"
            onChange={(e) => { if (e.target.files?.length) void send(e.target.files); e.target.value = '' }} />
          {uploading && (
            <ul role="status" className="basis-full space-y-1.5">
              {Object.entries(busy).map(([name, f]) => (
                <li key={name} className="flex items-center gap-3 text-caption">
                  <span className="w-40 truncate">{name}</span>
                  <ProgressBar className="max-w-48" value={f} label={`Uploading ${name}`} />
                  <span className="tabular text-ink-muted">{f >= 1 ? 'Processing' : `${Math.round(f * 100)}%`}</span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <Input label="Search your library" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, tag or alt text" />
        <div className="max-h-72 overflow-y-auto">
          {!list.data ? <Skeleton className="h-24" /> : list.data.length === 0 ? (
            <p className="py-6 text-center text-small text-ink-muted">{q ? 'Nothing matches that search.' : 'No media yet. Upload your first image above.'}</p>
          ) : (
            <ul className="grid grid-cols-3 gap-2">
              {list.data.map((a) => {
                const on = pick.includes(a.id)
                return (
                  <li key={a.id}>
                    <button role="checkbox" aria-checked={on} onClick={() => toggle(a.id)}
                      className={cn('block w-full overflow-hidden rounded-card border-2 text-left', on ? 'border-brand shadow-sm' : 'border-transparent hover:border-line')}>
                      <MediaThumb id={a.id} mime={a.mime_type} alt={a.alt_text || a.original_name} className="aspect-square w-full" />
                      <span className="block truncate px-1 py-0.5 text-xs">{a.original_name}</span>
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
        <p className="text-xs text-ink-muted">One image per post is supported so far.</p>
      </div>
      <ModalActions>
        <Button variant="secondary" onClick={onClose}>Cancel</Button>
        <Button loading={saving} disabled={uploading} onClick={() => onSave(pick)}>Attach {pick.length || ''}</Button>
      </ModalActions>
    </Modal>
  )
}
