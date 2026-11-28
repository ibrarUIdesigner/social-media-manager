import { AnimatePresence, motion } from 'framer-motion'
import { Compass, LogOut, MoreHorizontal, Moon, PanelLeftClose, PanelLeftOpen, PauseCircle, PlayCircle, Search, Sun } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { cn } from '../../lib/cn'
import { useAutomation } from '../../lib/queries'
import { useWorkspace } from '../../lib/session'
import { useTheme } from '../../lib/theme'
import { Modal } from '../ui/Modal'
import { ErrorBoundary } from '../ui/States'
import { Tooltip } from '../ui/Tooltip'
import { CommandPalette } from './CommandPalette'
import { NAV } from './nav'
import { NotificationBell } from './NotificationBell'
import { WorkspaceSwitcher } from './WorkspaceSwitcher'

const COLLAPSE_KEY = 'bp-sidebar-collapsed'
const readCollapsed = () => { try { return localStorage.getItem(COLLAPSE_KEY) === '1' } catch { return false } }
const isMac = typeof navigator !== 'undefined' && /mac/i.test(navigator.platform)

export function AppShell() {
  const { user, active, logout } = useWorkspace()
  const { resolved, setPref } = useTheme()
  const nav = useNavigate()
  const loc = useLocation()
  const [collapsed, setCollapsed] = useState(readCollapsed)
  const [palette, setPalette] = useState(false)
  const [more, setMore] = useState(false)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setPalette((p) => !p) }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])

  const toggleCollapsed = () => {
    setCollapsed((c) => { try { localStorage.setItem(COLLAPSE_KEY, c ? '0' : '1') } catch { /* ignore */ } return !c })
  }
  const doLogout = async () => { await logout(); nav('/login') }
  const ThemeIcon = resolved === 'dark' ? Sun : Moon
  const MOBILE = ['/', '/studio', '/approvals', '/calendar']
  const groups = [...NAV.reduce((m, n) => m.set(n.group, [...(m.get(n.group) ?? []), n]), new Map<string, typeof NAV>())]
  const mobileTabs = NAV.filter((n) => MOBILE.includes(n.to))
  const moreItems = NAV.filter((n) => !MOBILE.includes(n.to))
  const automation = useAutomation()
  const paused = automation.data?.workspace.is_paused

  return (
    <div className="app-backdrop flex h-full">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-50 focus:rounded focus:bg-surface focus:p-2">Skip to content</a>

      <motion.aside animate={{ width: collapsed ? 68 : 244 }} transition={{ duration: 0.2, ease: 'easeOut' }}
        className="hidden shrink-0 flex-col border-r border-line bg-surface-sunken/60 md:flex" aria-label="Sidebar">
        <div className="flex h-16 items-center gap-2.5 px-4">
          <span className="hairline-top grid size-8 shrink-0 place-items-center rounded-lg bg-brand text-brand-on shadow-sm"><Compass className="size-4" /></span>
          {!collapsed && <span className="font-display text-[20px] font-medium tracking-tight">BrandPilot</span>}
        </div>
        <nav className="scroll-thin flex-1 overflow-y-auto px-3 pb-2" aria-label="Main">
          {groups.map(([group, items]) => (
            <div key={group} className="mt-4 first:mt-1">
              {!collapsed ? <p className="eyebrow mb-1.5 px-3">{group}</p> : <div className="mx-3 mb-2 h-px bg-line" aria-hidden />}
              <div className="space-y-0.5">
                {items.map((n) => (
                  <NavLink key={n.to} to={n.to} end={n.to === '/'} title={collapsed ? n.label : undefined}
                    className={({ isActive }) => cn(
                      'group relative flex h-9 items-center gap-3 rounded-input px-3 text-small font-medium text-ink-muted transition-colors duration-150 hover:text-ink',
                      isActive && 'text-ink')}>
                    {({ isActive }) => (
                      <>
                        {isActive
                          ? <motion.span layoutId="nav-active" className="absolute inset-0 rounded-input border border-line bg-surface shadow-xs" transition={{ type: 'spring', stiffness: 500, damping: 40 }} />
                          : <span className="absolute inset-0 rounded-input bg-transparent transition-colors group-hover:bg-surface" aria-hidden />}
                        {isActive && <span className="absolute -left-3 top-2 h-5 w-[3px] rounded-r-full bg-brand" aria-hidden />}
                        <n.icon className={cn('relative size-4 shrink-0 transition-colors', isActive && 'text-brand-ink')} aria-hidden />
                        {!collapsed && <span className="relative">{n.label}</span>}
                      </>
                    )}
                  </NavLink>
                ))}
              </div>
            </div>
          ))}
        </nav>
        <button onClick={toggleCollapsed} aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          className="m-3 flex h-9 items-center gap-3 rounded-input px-3 text-small text-ink-muted transition-colors hover:bg-surface hover:text-ink">
          {collapsed ? <PanelLeftOpen className="size-4" /> : <><PanelLeftClose className="size-4" /><span>Collapse</span></>}
        </button>
      </motion.aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-16 shrink-0 items-center gap-3 border-b border-line bg-canvas/70 px-4 backdrop-blur-md md:px-6">
          <WorkspaceSwitcher />
          <button onClick={() => setPalette(true)}
            className="ml-auto flex h-9 w-full max-w-sm items-center gap-2 rounded-input border border-line bg-surface px-3 text-ink-muted shadow-xs transition-colors hover:border-line-strong/60 sm:ml-4 sm:mr-auto"
            aria-label="Open command palette">
            <Search className="size-4" aria-hidden />
            <span className="hidden flex-1 text-left sm:inline">Search or jump to...</span>
            <kbd className="hidden rounded-xs border border-line bg-surface-sunken px-1.5 font-mono text-[11px] sm:inline">{isMac ? '⌘' : 'Ctrl'} K</kbd>
          </button>
          <Tooltip text={paused === undefined ? 'Loading publishing status' : paused ? 'Publishing is paused. Scheduled posts are held, not lost. Click to manage.' : 'Publishing is running. Click to manage.'}>
            <Link to="/publishing" className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-caption ${paused === false ? 'bg-success-soft text-success-ink' : paused ? 'bg-warning-soft text-warning-ink' : 'bg-surface-sunken text-ink-muted'}`}>
              {paused === false ? <PlayCircle className="size-3.5" aria-hidden /> : <PauseCircle className="size-3.5" aria-hidden />}
              {paused === undefined ? '...' : paused ? 'Paused' : 'Running'}
            </Link>
          </Tooltip>
          <NotificationBell />
          <button onClick={() => setPref(resolved === 'dark' ? 'light' : 'dark')} aria-label={`Switch to ${resolved === 'dark' ? 'light' : 'dark'} theme`}
            className="grid size-9 place-items-center rounded-input text-muted hover:bg-surface hover:text-ink">
            <AnimatePresence mode="wait" initial={false}>
              <motion.span key={resolved} initial={{ rotate: -60, opacity: 0 }} animate={{ rotate: 0, opacity: 1 }} exit={{ rotate: 60, opacity: 0 }} transition={{ duration: 0.15 }}>
                <ThemeIcon className="size-4" />
              </motion.span>
            </AnimatePresence>
          </button>
          <button onClick={doLogout} aria-label="Log out" title={user.email}
            className="hidden size-9 place-items-center rounded-input text-muted hover:bg-surface hover:text-ink md:grid">
            <LogOut className="size-4" />
          </button>
        </header>

        <main id="main" className="flex-1 overflow-y-auto pb-20 md:pb-0">
          <AnimatePresence mode="wait">
            <motion.div key={`${active.id}:${loc.pathname}`} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }} transition={{ duration: 0.2, ease: 'easeOut' }} className="mx-auto max-w-content p-4 sm:p-6 lg:px-8 lg:py-8">
              <ErrorBoundary resetKey={loc.pathname}><Outlet /></ErrorBoundary>
            </motion.div>
          </AnimatePresence>
        </main>

        <nav className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-line bg-surface/90 backdrop-blur-md md:hidden" aria-label="Mobile">
          {mobileTabs.map((n) => (
            <NavLink key={n.to} to={n.to} end={n.to === '/'}
              className={({ isActive }) => cn('flex h-14 flex-col items-center justify-center gap-0.5 text-xs text-ink-muted', isActive && 'text-brand-ink')}>
              <n.icon className="size-5" aria-hidden />{n.label.split(' ')[0]}
            </NavLink>
          ))}
          <button onClick={() => setMore(true)} className="flex h-14 flex-col items-center justify-center gap-0.5 text-xs text-muted">
            <MoreHorizontal className="size-5" aria-hidden />More
          </button>
        </nav>
      </div>

      <CommandPalette open={palette} onClose={() => setPalette(false)} />
      <Modal open={more} onClose={() => setMore(false)} title="More" size="sm">
        <div className="space-y-1">
          {moreItems.map((n) => (
            <button key={n.to} onClick={() => { setMore(false); nav(n.to) }} className="flex h-11 w-full items-center gap-3 rounded-input px-2 hover:bg-surface-sunken">
              <n.icon className="size-4 text-muted" aria-hidden />{n.label}
            </button>
          ))}
          <button onClick={doLogout} className="flex h-11 w-full items-center gap-3 rounded-input px-2 hover:bg-surface-sunken">
            <LogOut className="size-4 text-muted" aria-hidden />Log out
          </button>
        </div>
      </Modal>
    </div>
  )
}
