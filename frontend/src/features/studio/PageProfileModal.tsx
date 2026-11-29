import { useState, type FormEvent } from 'react'
import { UserRound } from 'lucide-react'
import { Button } from '../../components/ui/Button'
import { Input, Textarea } from '../../components/ui/Field'
import { Modal, ModalActions } from '../../components/ui/Modal'
import { TagInput } from '../../components/ui/TagInput'
import { useToast } from '../../components/ui/Toast'
import { ApiError, type SocialAccount } from '../../lib/api'
import { useAccountMutations } from '../../lib/queries'
import { PLATFORM_LABEL } from './badges'
import { VisualIdentityFields } from './VisualIdentityFields'

/** What this page is about, in the owner's words. Studio uses it to tailor ideas, audience and drafts. */
export function PageProfileModal({ account, brandAudience, onClose }: { account: SocialAccount | null; brandAudience: string; onClose: () => void }) {
  const m = useAccountMutations()
  const toast = useToast()
  const [audience, setAudience] = useState(account?.audience ?? '')
  const [pillars, setPillars] = useState<string[]>(account?.pillars ?? [])
  const [focus, setFocus] = useState(account?.focus ?? '')
  const [colors, setColors] = useState<string[]>(account?.brand_colors ?? [])
  const [style, setStyle] = useState(account?.visual_style ?? '')
  if (!account) return <Modal open={false} onClose={onClose} title="Page profile">{null}</Modal>

  const submit = (e: FormEvent) => {
    e.preventDefault()
    m.saveProfile.mutate({ id: account.id, audience, pillars, focus, visual_style: style, brand_colors: colors }, {
      onSuccess: () => { toast.success('Saved. Ideas and drafts now follow this page.'); onClose() },
      onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Something went wrong'),
    })
  }

  return (
    <Modal open onClose={onClose} icon={UserRound} title={account.display_name || account.handle}
      description={`${PLATFORM_LABEL[account.platform]} page profile. Leave a field empty to use your brand profile.`}>
      <form onSubmit={submit} className="space-y-4">
        <Textarea label="What this page is about" value={focus} onChange={(e) => setFocus(e.target.value)} maxLength={1000} className="min-h-24"
          placeholder="e.g. The agency page: delivery stories, process and client-facing updates, a bit more formal." hint="Voice, purpose, what belongs here. Ideas and drafts follow it." />
        <Input label="Who follows it" value={audience} onChange={(e) => setAudience(e.target.value)} maxLength={1000}
          placeholder={brandAudience || 'Who is this page for?'} hint="Replaces the brand audience when you write for this page." />
        <TagInput label="Topics for this page" values={pillars} onChange={setPillars} placeholder="Add a topic" hint="These replace your brand pillars in Studio while this page is selected." />
        <div className="border-t border-line pt-4">
          <p className="eyebrow mb-2">Look of this page's images</p>
          <VisualIdentityFields colors={colors} onColors={setColors} style={style} onStyle={setStyle} inheritedHint="None set: the brand colours are used." />
        </div>
        <ModalActions>
          <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" loading={m.saveProfile.isPending}>Save page profile</Button>
        </ModalActions>
      </form>
    </Modal>
  )
}
