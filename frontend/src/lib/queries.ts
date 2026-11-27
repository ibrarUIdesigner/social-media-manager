import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  del, get, patch, post, put,
  type AITestResult, type AuditEntry, type BrandProfile, type Fact, type Platform, type PlatformsResponse,
  type SocialAccount, type Workspace,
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
