import { useSyncExternalStore } from 'react'

/** App-wide connection state: browser offline, backend unreachable, or just recovered.
 *  Fed by the query/mutation caches (see main.tsx) and the window online/offline events. */
export interface Connectivity { online: boolean; serverDown: boolean; recovered: boolean }

let state: Connectivity = { online: typeof navigator === 'undefined' ? true : navigator.onLine, serverDown: false, recovered: false }
const subs = new Set<() => void>()
let recoveredTimer: ReturnType<typeof setTimeout> | undefined
let pollTimer: ReturnType<typeof setInterval> | undefined
let onRecover: (() => void) | undefined

function set(patch: Partial<Connectivity>) {
  state = { ...state, ...patch }
  subs.forEach((f) => f())
}

function flashRecovered() {
  set({ recovered: true })
  clearTimeout(recoveredTimer)
  recoveredTimer = setTimeout(() => set({ recovered: false }), 3200)
}

async function ping(): Promise<boolean> {
  try { return (await fetch('/api/health', { cache: 'no-store' })).ok } catch { return false }
}

/** While the server is unreachable, probe /api/health so recovery is noticed without user action. */
function startPolling() {
  if (pollTimer) return
  pollTimer = setInterval(() => { if (state.online) void ping().then((ok) => { if (ok) markServerUp() }) }, 5000)
}
function stopPolling() { clearInterval(pollTimer); pollTimer = undefined }

export function markServerDown() {
  if (state.serverDown || !state.online) return
  set({ serverDown: true, recovered: false })
  startPolling()
}

export function markServerUp() {
  if (!state.serverDown) return
  stopPolling()
  set({ serverDown: false })
  flashRecovered()
  onRecover?.()
}

/** Manual retry from the banner. */
export async function retryNow(): Promise<boolean> {
  const ok = await ping()
  if (ok) markServerUp()
  return ok
}

export function initConnectivity(recover: () => void) {
  onRecover = recover
  window.addEventListener('offline', () => { set({ online: false, recovered: false }) })
  window.addEventListener('online', () => {
    set({ online: true })
    flashRecovered()
    recover()
  })
}

const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f) } }
export const getConnectivity = () => state
export const useConnectivity = () => useSyncExternalStore(subscribe, getConnectivity)
