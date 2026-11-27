import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  del, get, patch, post, put,
  type AITestResult, type AuditEntry, type BrandProfile, type Fact, type Platform, type PlatformsResponse,
  type SocialAccount, type Workspace, type ContentItem, type Variant, type PlatformRule, type GenerateRequest, type AIUsage,
  type MediaAsset, type ReviewEntry, type CalendarEntry, type Attempt, type Automation, upload,
  type AnalyticsOverview, type PostMetricsRow, type BestTimes, type SyncSummary,
} from './api'
import { useWorkspace } from './session'

export function useWorkspaces(enabled = true) {
  return useQuery({ queryKey: ['workspaces'], queryFn: () => get<Workspace[]>('/workspaces'), enabled })
}

export function useProfile() {
  const { active } = useWorkspace()
  return useQuery({ queryKey: ['profile', active.id], queryFn: () => get<BrandProfile>('/brand-profile') })
}

export function useSaveProfile() {
  const { active } = useWorkspace()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (p: Omit<BrandProfile, 'is_confirmed' | 'updated_at'> & { confirm: boolean }) =>
      put<BrandProfile>('/brand-profile', p),
    onSuccess: (data) => {
      qc.setQueryData(['profile', active.id], data)
      void qc.invalidateQueries({ queryKey: ['audit', active.id] })
    },
  })
}

export function useFacts() {
  const { active } = useWorkspace()
  return useQuery({ queryKey: ['facts', active.id], queryFn: () => get<Fact[]>('/facts') })
}

export function useFactMutations() {
  const { active } = useWorkspace()
  const qc = useQueryClient()
  const done = () => {
    void qc.invalidateQueries({ queryKey: ['facts', active.id] })
    void qc.invalidateQueries({ queryKey: ['audit', active.id] })
  }
  return {
    add: useMutation({ mutationFn: (b: { statement: string; source_note: string }) => post<Fact>('/facts', b), onSuccess: done }),
    toggle: useMutation({ mutationFn: (f: Fact) => patch<Fact>(`/facts/${f.id}`, { is_active: !f.is_active }), onSuccess: done }),
    remove: useMutation({ mutationFn: (id: string) => del(`/facts/${id}`), onSuccess: done }),
  }
}

export function useAudit() {
  const { active } = useWorkspace()
  return useQuery({ queryKey: ['audit', active.id], queryFn: () => get<AuditEntry[]>('/audit') })
}

export function useAiTest() {
  return useMutation({ mutationFn: (prompt: string) => post<AITestResult>('/ai/test', { prompt }) })
}

export function usePlatforms() {
  return useQuery({ queryKey: ['platforms'], queryFn: () => get<PlatformsResponse>('/platforms') })
}

export function useAccounts() {
  const { active } = useWorkspace()
  return useQuery({ queryKey: ['accounts', active.id], queryFn: () => get<SocialAccount[]>('/accounts') })
}

export function useAccountMutations() {
  const { active } = useWorkspace()
  const qc = useQueryClient()
  const done = () => {
    void qc.invalidateQueries({ queryKey: ['accounts', active.id] })
    void qc.invalidateQueries({ queryKey: ['audit', active.id] })
  }
  return {
    connect: useMutation({ mutationFn: (p: Platform) => post<{ auth_url: string }>(`/accounts/${p}/connect`) }),
    check: useMutation({ mutationFn: (id: string) => post<SocialAccount>(`/accounts/${id}/check`), onSuccess: done }),
    disconnect: useMutation({ mutationFn: (id: string) => post<SocialAccount>(`/accounts/${id}/disconnect`), onSuccess: done }),
    remove: useMutation({ mutationFn: (id: string) => del(`/accounts/${id}`), onSuccess: done }),
    fallback: useMutation({
      mutationFn: (b: { platform: Platform; handle: string }) => post<SocialAccount>('/accounts-fallback', b),
      onSuccess: done,
    }),
  }
}

export function usePlatformRules() {
  return useQuery({
    queryKey: ['platform-rules'],
    queryFn: () => get<Record<Platform, PlatformRule>>('/studio/platform-rules'),
    staleTime: Infinity,
  })
}

export interface ContentFilters { status?: string; platform?: string; pillar?: string }

export function useContentList(f: ContentFilters) {
  const { active } = useWorkspace()
  const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v) as [string, string][]).toString()
  return useQuery({
    queryKey: ['content', active.id, qs],
    queryFn: () => get<ContentItem[]>(`/content${qs ? `?${qs}` : ''}`),
  })
}

export function useContentItem(id: string | null) {
  const { active } = useWorkspace()
  return useQuery({
    queryKey: ['content-item', active.id, id],
    queryFn: () => get<ContentItem>(`/content/${id}`),
    enabled: !!id,
  })
}

export function useStudioMutations() {
  const { active } = useWorkspace()
  const qc = useQueryClient()
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['content', active.id] })
    void qc.invalidateQueries({ queryKey: ['content-item', active.id] })
    void qc.invalidateQueries({ queryKey: ['usage', active.id] })
    void qc.invalidateQueries({ queryKey: ['audit', active.id] })
  }
  return {
    generate: useMutation({ mutationFn: (b: GenerateRequest) => post<ContentItem>('/studio/generate', b), onSettled: refresh }),
    save: useMutation({
      mutationFn: (v: { id: string; body: string; hashtags: string[]; cta: string; media_suggestion: string }) =>
        patch<Variant>(`/variants/${v.id}`, { body: v.body, hashtags: v.hashtags, cta: v.cta, media_suggestion: v.media_suggestion }),
      onSuccess: refresh,
    }),
    regenerate: useMutation({
      mutationFn: (v: { id: string; instruction: string }) => post<Variant>(`/variants/${v.id}/regenerate`, { instruction: v.instruction }),
      onSettled: refresh,
    }),
    remove: useMutation({ mutationFn: (id: string) => del(`/content/${id}`), onSuccess: refresh }),
  }
}

export function useUsage() {
  const { active } = useWorkspace()
  return useQuery({ queryKey: ['usage', active.id], queryFn: () => get<AIUsage>('/ai/usage') })
}

// ---------------------------------------------------------------- Phase 4: media, workflow, publishing
export interface MediaFilters { category?: string; kind?: string; q?: string }

export function useMedia(f: MediaFilters) {
  const { active } = useWorkspace()
  const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v) as [string, string][]).toString()
  return useQuery({ queryKey: ['media', active.id, qs], queryFn: () => get<MediaAsset[]>(`/media${qs ? `?${qs}` : ''}`) })
}

function useInvalidate() {
  const { active } = useWorkspace()
  const qc = useQueryClient()
  return (...keys: string[]) => keys.forEach((k) => void qc.invalidateQueries({ queryKey: [k, active.id] }))
}

export function useMediaMutations() {
  const inv = useInvalidate()
  return {
    upload: useMutation({
      mutationFn: (v: { file: File; category: string; alt_text: string; tags: string }) => {
        const f = new FormData()
        f.append('file', v.file); f.append('category', v.category); f.append('alt_text', v.alt_text); f.append('tags', v.tags)
        return upload<MediaAsset>('/media', f)
      },
      onSuccess: () => inv('media'),
    }),
    patch: useMutation({
      mutationFn: (v: { id: string; category?: string; alt_text?: string; tags?: string[] }) => {
        const { id, ...rest } = v
        return patch<MediaAsset>(`/media/${id}`, rest)
      },
      onSuccess: () => inv('media'),
    }),
    remove: useMutation({ mutationFn: (id: string) => del(`/media/${id}`), onSuccess: () => inv('media') }),
  }
}

const WORKFLOW_KEYS = ['review-queue', 'publishing-queue', 'calendar', 'content', 'content-item', 'history', 'audit']

export function useAttachMedia() {
  const inv = useInvalidate()
  return useMutation({
    mutationFn: (v: { variantId: string; mediaIds: string[] }) => put<Variant>(`/variants/${v.variantId}/media`, { media_ids: v.mediaIds }),
    onSuccess: () => inv(...WORKFLOW_KEYS),
  })
}

export function useWorkflow() {
  const inv = useInvalidate()
  const done = () => inv(...WORKFLOW_KEYS)
  return {
    approve: useMutation({ mutationFn: (v: { id: string; comment: string; acknowledge: boolean }) => post<Variant>(`/variants/${v.id}/approve`, { comment: v.comment, acknowledge_flags: v.acknowledge }), onSuccess: done }),
    reject: useMutation({ mutationFn: (v: { id: string; comment: string }) => post<Variant>(`/variants/${v.id}/reject`, { comment: v.comment }), onSuccess: done }),
    schedule: useMutation({ mutationFn: (v: { id: string; account_id: string; scheduled_for: string | null }) => post<Variant>(`/variants/${v.id}/schedule`, { account_id: v.account_id, scheduled_for: v.scheduled_for }), onSettled: done }),
    cancel: useMutation({ mutationFn: (id: string) => post<Variant>(`/variants/${id}/cancel`), onSuccess: done }),
    reopen: useMutation({ mutationFn: (id: string) => post<Variant>(`/variants/${id}/reopen`), onSuccess: done }),
    retry: useMutation({ mutationFn: (v: { id: string; confirm: boolean }) => post<Variant>(`/variants/${v.id}/retry`, { confirm_not_posted: v.confirm }), onSettled: done }),
    markPublished: useMutation({ mutationFn: (v: { id: string; note: string }) => post<Variant>(`/variants/${v.id}/mark-published`, { note: v.note }), onSuccess: done }),
  }
}

export function useReviewQueue() {
  const { active } = useWorkspace()
  return useQuery({ queryKey: ['review-queue', active.id], queryFn: () => get<ReviewEntry[]>('/review-queue') })
}
export function usePublishingQueue() {
  const { active } = useWorkspace()
  return useQuery({ queryKey: ['publishing-queue', active.id], queryFn: () => get<ReviewEntry[]>('/publishing/queue'), refetchInterval: 15_000 })
}
export function useHistory(outcome = '') {
  const { active } = useWorkspace()
  return useQuery({
    queryKey: ['history', active.id, outcome],
    queryFn: () => get<Attempt[]>(`/publishing/history${outcome ? `?outcome=${outcome}` : ''}`),
    refetchInterval: 15_000,
  })
}
export function useCalendar(start: string, end: string, platform: string) {
  const { active } = useWorkspace()
  const qs = new URLSearchParams({ start, end, ...(platform ? { platform } : {}) }).toString()
  return useQuery({ queryKey: ['calendar', active.id, qs], queryFn: () => get<CalendarEntry[]>(`/calendar?${qs}`), placeholderData: (p) => p })
}

export function useAutomation() {
  const { active } = useWorkspace()
  return useQuery({ queryKey: ['automation', active.id], queryFn: () => get<Automation>('/automation') })
}
export function useAutomationMutation() {
  const { active } = useWorkspace()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (v: { platform: Platform | null; patch: Record<string, unknown> }) =>
      patch<Automation>(v.platform ? `/automation/${v.platform}` : '/automation', v.patch),
    onSuccess: (data) => {
      qc.setQueryData(['automation', active.id], data)
      void qc.invalidateQueries({ queryKey: ['audit', active.id] })
    },
  })
}

// ---------------------------------------------------------------- Phase 5: analytics
export function useOverview(days = 30) {
  const { active } = useWorkspace()
  return useQuery({ queryKey: ['analytics', active.id, 'overview', days], queryFn: () => get<AnalyticsOverview>(`/analytics/overview?days=${days}`) })
}
export function usePostRows(days: number, platform: string, sort: string) {
  const { active } = useWorkspace()
  const qs = new URLSearchParams({ days: String(days), sort, ...(platform ? { platform } : {}) }).toString()
  return useQuery({ queryKey: ['analytics', active.id, 'posts', qs], queryFn: () => get<{ sort: string; rows: PostMetricsRow[] }>(`/analytics/posts?${qs}`), placeholderData: (p) => p })
}
export function useBestTimes() {
  const { active } = useWorkspace()
  return useQuery({ queryKey: ['analytics', active.id, 'best-times'], queryFn: () => get<BestTimes>('/analytics/best-times') })
}
export function useKpiHistory(name: string, enabled: boolean) {
  const { active } = useWorkspace()
  return useQuery({ queryKey: ['analytics', active.id, 'history', name], enabled, queryFn: () => get<{ date: string; value: number | null }[]>(`/analytics/kpi-history?name=${name}`) })
}
export function useSync() {
  const { active } = useWorkspace()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => post<SyncSummary>('/analytics/sync'),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ['analytics', active.id] })
      void qc.invalidateQueries({ queryKey: ['accounts', active.id] })
      void qc.invalidateQueries({ queryKey: ['audit', active.id] })
    },
  })
}
