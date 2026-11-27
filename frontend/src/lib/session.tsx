import { useQuery, useQueryClient } from '@tanstack/react-query'
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react'
import { get, post, setActiveWorkspace, type User, type Workspace } from './api'

export function useMe() {
  return useQuery({
    queryKey: ['me'],
    queryFn: () => get<User>('/auth/me'),
    retry: false,
    staleTime: 60_000,
  })
}

interface WsCtx {
  user: User
  workspaces: Workspace[]
  active: Workspace
  switchTo: (id: string) => void
  addWorkspace: (name: string, type: 'personal' | 'agency') => Promise<Workspace>
  logout: () => Promise<void>
}
const Ctx = createContext<WsCtx | null>(null)

const KEY = 'bp-workspace'
function stored(): string | null {
  try { return localStorage.getItem(KEY) } catch { return null }
}

export function WorkspaceProvider({ user, workspaces, children }: {
  user: User; workspaces: Workspace[]; children: ReactNode
}) {
  const qc = useQueryClient()
  const [id, setId] = useState<string | null>(stored)
  const active = workspaces.find((w) => w.id === id) ?? workspaces[0]
  // Set synchronously so child queries in this render already send the right header.
  setActiveWorkspace(active.id)

  const switchTo = useCallback((next: string) => {
    try { localStorage.setItem(KEY, next) } catch { /* ignore */ }
    setActiveWorkspace(next)
    setId(next)
  }, [])

  const addWorkspace = useCallback(async (name: string, type: 'personal' | 'agency') => {
    const ws = await post<Workspace>('/workspaces', { name, type })
    await qc.invalidateQueries({ queryKey: ['workspaces'] })
    switchTo(ws.id)
    return ws
  }, [qc, switchTo])

  const logout = useCallback(async () => {
    await post('/auth/logout').catch(() => undefined)
    setActiveWorkspace(null)
    qc.clear()
  }, [qc])

  const value = useMemo(
    () => ({ user, workspaces, active, switchTo, addWorkspace, logout }),
    [user, workspaces, active, switchTo, addWorkspace, logout],
  )
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useWorkspace(): WsCtx {
  const c = useContext(Ctx)
  if (!c) throw new Error('useWorkspace outside WorkspaceProvider')
  return c
}
