import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  del, get, patch, post, put,
  type AITestResult, type AuditEntry, type BrandProfile, type Fact, type Platform, type PlatformsResponse, type PlatformConfig,
  type SocialAccount, type Workspace, type ContentItem, type Variant, type PlatformRule, type GenerateRequest, type AIUsage,
  type MediaAsset, type ReviewEntry, type CalendarEntry, type Attempt, type Automation, upload,
  type AnalyticsOverview, type PostMetricsRow, type BestTimes, type SyncSummary,
  type InboxItem, type InboxDetail, type InboxSummary, type InboxSyncResult, type InboxStatus, type InboxIntent, type Reply,
  type AppNotification, type AutoStatus, type DailyPlan, type NotificationList, type ReportPreview, type ReportSettings, type StrategyReport,
  type IdeasResult, type ImageModels, type AiConfig, type AiModelInfo, type AiRouteInfo, type AvailableModel, type AiTestResult, type PlannerAccount, type PlannerPageData, type PlanItemInfo, type ContentPlanInfo, type PageSnapshotInfo, type PageAnalysisInfo, type PlannedCalendarEntry, type PostsComparison, type PlanFormat, type Lead, type LeadDetail, type LeadKpis, type LeadStage, type LeadChannel, type Attribution,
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

export function usePlatformConfig() {
  return useQuery({ queryKey: ['platform-config'], queryFn: () => get<PlatformConfig>('/platform-config') })
}

/** Saving credentials changes which platforms count as configured, so both lists refresh. */
export function usePlatformConfigMutations() {
  const qc = useQueryClient()
  const done = (data: PlatformConfig) => {
    qc.setQueryData(['platform-config'], data)
    void qc.invalidateQueries({ queryKey: ['platforms'] })
  }
  return {
    save: useMutation({ mutationFn: (v: { group: string; values: Record<string, string | boolean> }) => put<PlatformConfig>(`/platform-config/${v.group}`, { values: v.values }), onSuccess: done }),
    clear: useMutation({ mutationFn: (v: { group: string; key: string }) => del<PlatformConfig>(`/platform-config/${v.group}/${v.key}`), onSuccess: done }),
    verifyMeta: useMutation({ mutationFn: () => post<{ ok: boolean; message: string }>('/platform-config/meta/verify') }),
  }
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
    saveProfile: useMutation({
      mutationFn: (v: { id: string; audience: string; pillars: string[]; focus: string; visual_style: string; brand_colors: string[] }) => put<SocialAccount>(`/accounts/${v.id}/profile`, { audience: v.audience, pillars: v.pillars, focus: v.focus, visual_style: v.visual_style, brand_colors: v.brand_colors }),
      onSuccess: (a) => { done(); try { localStorage.removeItem(`bp-ideas:${active.id}:${a.id}`) } catch { /* ignore */ } void qc.invalidateQueries({ queryKey: ['ideas-default', active.id] }) },
    }),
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
    ideas: useMutation({ mutationFn: (b: { platforms: Platform[]; focus: string; count?: number }) => post<IdeasResult>('/studio/ideas', { count: 5, ...b }), onSettled: () => void qc.invalidateQueries({ queryKey: ['usage', active.id] }) }),
    save: useMutation({
      mutationFn: (v: { id: string; body: string; hashtags: string[]; cta: string; media_suggestion: string }) =>
        patch<Variant>(`/variants/${v.id}`, { body: v.body, hashtags: v.hashtags, cta: v.cta, media_suggestion: v.media_suggestion }),
      onSuccess: refresh,
    }),
    regenerate: useMutation({
      mutationFn: (v: { id: string; instruction: string }) => post<Variant>(`/variants/${v.id}/regenerate`, { instruction: v.instruction }),
      onSettled: refresh,
    }),
    // Only the image prompt changes, so no refetch of the draft is needed beyond the usage counters.
    imagePrompt: useMutation({
      mutationFn: (v: { id: string; instruction: string; body?: string; cta?: string; hashtags?: string[]; includeText?: boolean }) =>
        post<Variant>(`/variants/${v.id}/image-prompt`, { instruction: v.instruction, body: v.body, cta: v.cta, hashtags: v.hashtags, include_text: v.includeText ?? true }),
      onSuccess: refresh,
    }),
    generateImage: useMutation({
      mutationFn: (v: { id: string; provider: string; model_id: string; aspect: string; prompt?: string }) =>
        post<Variant>(`/variants/${v.id}/generate-image`, { provider: v.provider, model_id: v.model_id, aspect: v.aspect, prompt: v.prompt }),
      onSuccess: refresh,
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
      mutationFn: (v: { file: File; category: string; alt_text: string; tags: string; onProgress?: (f: number) => void }) => {
        const f = new FormData()
        f.append('file', v.file); f.append('category', v.category); f.append('alt_text', v.alt_text); f.append('tags', v.tags)
        return upload<MediaAsset>('/media', f, v.onProgress)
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
export function usePostRows(days: number, platform: string, sort: string, accountId = '') {
  const { active } = useWorkspace()
  const qs = new URLSearchParams({ days: String(days), sort, ...(platform ? { platform } : {}), ...(accountId ? { account_id: accountId } : {}) }).toString()
  return useQuery({ queryKey: ['analytics', active.id, 'posts', qs], queryFn: () => get<{ sort: string; rows: PostMetricsRow[]; comparison: PostsComparison }>(`/analytics/posts?${qs}`), placeholderData: (p) => p })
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

// ---------------------------------------------------------------- engagement (inbox, leads)
export interface InboxFilters { status: string; intent: string; platform: string; q: string }

export function useInbox(f: InboxFilters) {
  const { active } = useWorkspace()
  const qs = new URLSearchParams()
  if (f.status) qs.set('status', f.status)
  if (f.intent) qs.set('intent', f.intent)
  if (f.platform) qs.set('platform', f.platform)
  if (f.q) qs.set('q', f.q)
  return useQuery({ queryKey: ['inbox', active.id, f], queryFn: () => get<InboxItem[]>(`/inbox?${qs.toString()}`), refetchInterval: 60_000 })
}
export function useInboxSummary() {
  const { active } = useWorkspace()
  return useQuery({ queryKey: ['inbox-summary', active.id], queryFn: () => get<InboxSummary>('/inbox/summary'), refetchInterval: 60_000 })
}
export function useInboxItem(id: string | null) {
  const { active } = useWorkspace()
  return useQuery({ queryKey: ['inbox-item', active.id, id], queryFn: () => get<InboxDetail>(`/inbox/${id}`), enabled: !!id })
}

export function useEngagement() {
  const { active } = useWorkspace()
  const qc = useQueryClient()
  const done = () => {
    for (const k of ['inbox', 'inbox-summary', 'inbox-item', 'leads', 'lead', 'lead-kpis', 'attribution', 'follow-ups', 'analytics', 'audit'])
      void qc.invalidateQueries({ queryKey: [k, active.id] })
  }
  return {
    sync: useMutation({ mutationFn: () => post<InboxSyncResult>('/inbox/sync'), onSuccess: done }),
    log: useMutation({
      mutationFn: (b: { platform: Platform; kind: string; author_name: string; author_handle: string; body: string }) => post<InboxItem>('/inbox/manual', b),
      onSuccess: done,
    }),
    patchItem: useMutation({ mutationFn: (v: { id: string; status?: InboxStatus; intent?: InboxIntent }) => patch<InboxDetail>(`/inbox/${v.id}`, { status: v.status, intent: v.intent }), onSuccess: done }),
    suggest: useMutation({ mutationFn: (v: { id: string; instruction: string; replace: boolean }) => post<Reply>(`/inbox/${v.id}/suggest`, { instruction: v.instruction, replace: v.replace }), onSuccess: done }),
    write: useMutation({ mutationFn: (v: { id: string; body: string }) => post<Reply>(`/inbox/${v.id}/replies`, { body: v.body }), onSuccess: done }),
    edit: useMutation({ mutationFn: (v: { id: string; body: string }) => put<Reply>(`/replies/${v.id}`, { body: v.body }), onSuccess: done }),
    remove: useMutation({ mutationFn: (id: string) => del(`/replies/${id}`), onSuccess: done }),
    approve: useMutation({ mutationFn: (v: { id: string; flags: string[] }) => post<Reply>(`/replies/${v.id}/approve`, { acknowledged_flags: v.flags }), onSuccess: done }),
    send: useMutation({ mutationFn: (v: { id: string; confirm: boolean }) => post<Reply>(`/replies/${v.id}/send`, { confirm_unknown: v.confirm }), onSettled: done }),
    markSent: useMutation({ mutationFn: (id: string) => post<Reply>(`/replies/${id}/mark-sent`), onSuccess: done }),
    toLead: useMutation({ mutationFn: (id: string) => post<{ lead_id: string; created: boolean; stage: LeadStage }>(`/inbox/${id}/lead`), onSuccess: done }),
  }
}

export function useLeads() {
  const { active } = useWorkspace()
  return useQuery({ queryKey: ['leads', active.id], queryFn: () => get<Lead[]>('/leads') })
}
export function useLead(id: string | null) {
  const { active } = useWorkspace()
  return useQuery({ queryKey: ['lead', active.id, id], queryFn: () => get<LeadDetail>(`/leads/${id}`), enabled: !!id })
}
export function useLeadKpis(days = 30) {
  const { active } = useWorkspace()
  return useQuery({ queryKey: ['lead-kpis', active.id, days], queryFn: () => get<LeadKpis>(`/leads/kpis?days=${days}`) })
}
export function useAttribution(days = 180) {
  const { active } = useWorkspace()
  return useQuery({ queryKey: ['attribution', active.id, days], queryFn: () => get<Attribution>(`/leads/attribution?days=${days}`) })
}
export function useFollowUps() {
  const { active } = useWorkspace()
  return useQuery({ queryKey: ['follow-ups', active.id], queryFn: () => get<Lead[]>('/leads/follow-ups') })
}

export function useLeadMutations() {
  const { active } = useWorkspace()
  const qc = useQueryClient()
  const done = () => {
    for (const k of ['inbox', 'inbox-item', 'leads', 'lead', 'lead-kpis', 'attribution', 'follow-ups', 'analytics', 'audit'])
      void qc.invalidateQueries({ queryKey: [k, active.id] })
  }
  return {
    create: useMutation({ mutationFn: (b: Partial<Lead> & { name: string; attribution_channel?: LeadChannel | '' }) => post<LeadDetail>('/leads', b), onSuccess: done }),
    patch: useMutation({ mutationFn: (v: { id: string; body: Record<string, unknown> }) => patch<LeadDetail>(`/leads/${v.id}`, v.body), onSuccess: done }),
    stage: useMutation({ mutationFn: (v: { id: string; stage: LeadStage; note?: string; lost_reason?: string; value_amount?: number | null }) => post<LeadDetail>(`/leads/${v.id}/stage`, { stage: v.stage, note: v.note ?? '', lost_reason: v.lost_reason ?? '', value_amount: v.value_amount ?? null }), onSuccess: done }),
    note: useMutation({ mutationFn: (v: { id: string; note: string }) => post<LeadDetail>(`/leads/${v.id}/notes`, { note: v.note }), onSuccess: done }),
  }
}

// ---------------------------------------------------------------- automation (phase 7)
export function useNotifications() {
  const { active } = useWorkspace()
  return useQuery({ queryKey: ['notifications', active.id], queryFn: () => get<NotificationList>('/notifications'), refetchInterval: 60_000 })
}
export function useNotificationActions() {
  const { active } = useWorkspace()
  const qc = useQueryClient()
  const done = () => void qc.invalidateQueries({ queryKey: ['notifications', active.id] })
  return {
    read: useMutation({ mutationFn: (id: string) => post<{ unread: number }>(`/notifications/${id}/read`), onSuccess: done }),
    readAll: useMutation({ mutationFn: () => post<{ unread: number }>('/notifications/read-all'), onSuccess: done }),
    refresh: useMutation({ mutationFn: () => post<{ created: number; unread: number }>('/notifications/refresh'), onSuccess: done }),
  }
}
export type { AppNotification }

export function usePlan() {
  const { active } = useWorkspace()
  return useQuery({ queryKey: ['plan', active.id], queryFn: () => get<DailyPlan>('/plan/today'), refetchInterval: 120_000 })
}

export function useAutoStatus() {
  const { active } = useWorkspace()
  return useQuery({ queryKey: ['auto', active.id], queryFn: () => get<AutoStatus>('/automation/auto') })
}
export function useAutoActions() {
  const { active } = useWorkspace()
  const qc = useQueryClient()
  const done = (data: AutoStatus) => { qc.setQueryData(['auto', active.id], data); void qc.invalidateQueries({ queryKey: ['audit', active.id] }) }
  return {
    platform: useMutation({ mutationFn: (v: { platform: Platform; enabled?: boolean; daily_cap?: number }) => patch<AutoStatus>(`/automation/auto/${v.platform}`, { enabled: v.enabled, daily_cap: v.daily_cap }), onSuccess: done }),
    queue: useMutation({ mutationFn: (v: { id: string; queued: boolean }) => post<AutoStatus>(`/variants/${v.id}/auto-queue`, { queued: v.queued }), onSuccess: done }),
  }
}

export function useStrategies() {
  const { active } = useWorkspace()
  return useQuery({ queryKey: ['strategy', active.id], queryFn: () => get<StrategyReport[]>('/strategy') })
}
export function useStrategyGenerate() {
  const { active } = useWorkspace()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (days: number) => post<StrategyReport>('/strategy/generate', { days }),
    onSettled: () => { void qc.invalidateQueries({ queryKey: ['strategy', active.id] }); void qc.invalidateQueries({ queryKey: ['usage', active.id] }) },
  })
}

export function useReportSettings() {
  const { active } = useWorkspace()
  return useQuery({ queryKey: ['report-settings', active.id], queryFn: () => get<ReportSettings>('/reports/settings') })
}
export function useReportPreview(enabled: boolean) {
  const { active } = useWorkspace()
  return useQuery({ queryKey: ['report-preview', active.id], queryFn: () => get<ReportPreview>('/reports/preview'), enabled })
}
export function useReportActions() {
  const { active } = useWorkspace()
  const qc = useQueryClient()
  const done = () => { void qc.invalidateQueries({ queryKey: ['report-settings', active.id] }); void qc.invalidateQueries({ queryKey: ['report-preview', active.id] }) }
  return {
    save: useMutation({ mutationFn: (b: { enabled?: boolean; weekday?: number; include_strategy?: boolean }) => put<ReportSettings>('/reports/settings', b), onSuccess: done }),
    sendNow: useMutation({ mutationFn: () => post<{ sent_to: string }>('/reports/send-now'), onSettled: done }),
  }
}


// ---------------------------------------------------------------- content planner
export function usePlannerOverview() {
  const { active } = useWorkspace()
  return useQuery({ queryKey: ['planner-overview', active.id], queryFn: () => get<{ accounts: PlannerAccount[] }>('/planner') })
}
export function usePlannerPage(id: string | null) {
  const { active } = useWorkspace()
  return useQuery({ queryKey: ['planner', active.id, id], queryFn: () => get<PlannerPageData>(`/planner/${id}`), enabled: !!id })
}
export function usePlannedCalendar(start: string, end: string) {
  const { active } = useWorkspace()
  const qs = new URLSearchParams({ start, end }).toString()
  return useQuery({ queryKey: ['planner-cal', active.id, qs], queryFn: () => get<PlannedCalendarEntry[]>(`/planner/calendar/range?${qs}`), placeholderData: (p) => p })
}
export function usePlannerMutations(accountId: string) {
  const { active } = useWorkspace()
  const qc = useQueryClient()
  const refresh = () => {
    for (const k of ['planner', 'planner-overview', 'planner-cal', 'plan', 'content', 'review-queue', 'accounts', 'usage'])
      void qc.invalidateQueries({ queryKey: [k, active.id] })
  }
  return {
    read: useMutation({ mutationFn: () => post<PageSnapshotInfo>(`/planner/${accountId}/read`), onSuccess: refresh }),
    paste: useMutation({ mutationFn: (text: string) => post<PageSnapshotInfo>(`/planner/${accountId}/manual-posts`, { text }), onSuccess: refresh }),
    analyse: useMutation({ mutationFn: () => post<PageAnalysisInfo>(`/planner/${accountId}/analyse`), onSettled: refresh }),
    apply: useMutation({ mutationFn: () => post<{ audience: string; pillars: string[]; focus: string }>(`/planner/${accountId}/apply-profile`), onSuccess: refresh }),
    createPlan: useMutation({
      mutationFn: (b: { period: 'week' | 'month'; start: string; posts_per_week: number; focus: string }) => post<ContentPlanInfo>(`/planner/${accountId}/plans`, b),
      onSettled: refresh,
    }),
    deletePlan: useMutation({ mutationFn: (id: string) => del(`/planner/plans/${id}`), onSuccess: refresh }),
    patchItem: useMutation({
      mutationFn: (v: { id: string; fields: Partial<{ title: string; brief: string; caption: string; description: string; pillar: string; format: PlanFormat; scheduled_for: string }> }) =>
        patch<PlanItemInfo>(`/planner/items/${v.id}`, v.fields),
      onSuccess: refresh,
    }),
    regenerate: useMutation({ mutationFn: (v: { id: string; instruction: string }) => post<PlanItemInfo>(`/planner/items/${v.id}/regenerate`, { instruction: v.instruction }), onSettled: refresh }),
    setStatus: useMutation({ mutationFn: (v: { id: string; status: 'suggested' | 'approved' | 'skipped' }) => post<PlanItemInfo>(`/planner/items/${v.id}/status/${v.status}`), onSuccess: refresh }),
    draft: useMutation({ mutationFn: (id: string) => post<PlanItemInfo>(`/planner/items/${id}/draft`), onSettled: refresh }),
  }
}


// ---------------------------------------------------------------- AI models and routing
export function useImageModels() {
  return useQuery({ queryKey: ['image-models'], queryFn: () => get<ImageModels>('/image-models'), staleTime: 60_000 })
}
export function useAiConfig() {
  return useQuery({ queryKey: ['ai-config'], queryFn: () => get<AiConfig>('/ai-config'), refetchInterval: 30_000 })
}
export function useProviderModels(provider: string | null) {
  return useQuery({ queryKey: ['ai-provider-models', provider], queryFn: () => get<AvailableModel[]>(`/ai-config/providers/${provider}/models`), enabled: !!provider, staleTime: 5 * 60_000, retry: false })
}
export function useAiMutations() {
  const qc = useQueryClient()
  const refresh = () => { void qc.invalidateQueries({ queryKey: ['ai-config'] }); void qc.invalidateQueries({ queryKey: ['usage'] }) }
  return {
    addModel: useMutation({ mutationFn: (b: { provider: string; model_id: string; label?: string; price_in_per_mtok?: number | null; price_out_per_mtok?: number | null }) => post<AiModelInfo>('/ai-config/models', b), onSuccess: refresh }),
    patchModel: useMutation({ mutationFn: (v: { id: string; fields: Record<string, unknown> }) => patch<AiModelInfo>(`/ai-config/models/${v.id}`, v.fields), onSuccess: refresh }),
    removeModel: useMutation({ mutationFn: (id: string) => del(`/ai-config/models/${id}`), onSuccess: refresh }),
    setRoute: useMutation({ mutationFn: (v: { task: string; model_ids: string[]; strategy: string; fallback: boolean }) => put<AiRouteInfo>(`/ai-config/routes/${v.task}`, { model_ids: v.model_ids, strategy: v.strategy, fallback: v.fallback }), onSuccess: refresh }),
    test: useMutation({ mutationFn: (id: string) => post<AiTestResult>('/ai-config/test', { model_id: id }), onSettled: refresh }),
  }
}
