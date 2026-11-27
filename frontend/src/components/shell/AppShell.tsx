import { AnimatePresence, motion } from 'framer-motion'
import { Compass, LogOut, MoreHorizontal, Moon, PanelLeftClose, PanelLeftOpen, PauseCircle, PlayCircle, Search, Sun } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { cn } from '../../lib/cn'
import { useAutomation } from '../../lib/queries'
import { useWorkspace } from '../../lib/session'
import { useTheme } from '../../lib/theme'
import { Modal } from '../ui/Modal'
import { Tooltip } from '../ui/Tooltip'
import { CommandPalette } from './CommandPalette'
import { NAV } from './nav'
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
  const mobileTabs = NAV.filter((n) => MOBILE.includes(n.to))
  const moreItems = NAV.filter((n) => !MOBILE.includes(n.to))
  const automation = useAutomation()
  const paused = automation.data?.workspace.is_paused

  return (
    <div className="flex h-full">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-50 focus:rounded focus:bg-surface focus:p-2">Skip to content</a>

      <motion.aside animate={{ width: collapsed ? 64 : 232 }} transition={{ duration: 0.2, ease: 'easeOut' }}
        className="hidden shrink-0 flex-col border-r border-border bg-surface md:flex" aria-label="Sidebar">
        <div className="flex h-14 items-center gap-2 px-4">
          <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-accent text-accent-fg"><Compass className="size-4" /></span>
          {!collapsed && <span className="text-base font-semibold">BrandPilot</span>}
        </div>
        <nav className="flex-1 space-y-0.5 px-2 py-2" aria-label="Main">
          {NAV.map((n) => (
            <NavLink key={n.to} to={n.to} end={n.to === '/'} title={collapsed ? n.label : undefined}
              className={({ isActive }) => cn(
                'relative flex h-9 items-center gap-3 rounded-input px-3 text-muted transition-colors duration-150 hover:bg-surface-2 hover:text-text',
                isActive && 'text-text')}>
              {({ isActive }) => (
                <>
                  {isActive && <motion.span layoutId="nav-active" className="absolute inset-0 rounded-input bg-surface-2" transition={{ type: 'spring', stiffness: 500, damping: 40 }} />}
                  <n.icon className="relative size-4 shrink-0" aria-hidden />
                  {!collapsed && <span className="relative">{n.label}</span>}
                </>
              )}
            </NavLink>
          ))}
        </nav>
        <button onClick={toggleCollapsed} aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          className="m-2 flex h-9 items-center gap-3 rounded-input px-3 text-muted hover:bg-surface-2 hover:text-text">
          {collapsed ? <PanelLeftOpen className="size-4" /> : <><PanelLeftClose className="size-4" /><span>Collapse</span></>}
        </button>
      </motion.aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 shrink-0 items-center gap-3 border-b border-border bg-surface px-4">
          <WorkspaceSwitcher />
          <button onClick={() => setPalette(true)}
            className="ml-auto flex h-9 w-full max-w-xs items-center gap-2 rounded-input border border-border bg-bg px-3 text-muted hover:bg-surface-2 sm:ml-4 sm:mr-auto"
            aria-label="Open command palette">
            <Search className="size-4" aria-hidden />
            <span className="hidden flex-1 text-left sm:inline">Search or jump to...</span>
            <kbd className="hidden rounded border border-border px-1.5 text-xs sm:inline">{isMac ? '⌘' : 'Ctrl'} K</kbd>
          </button>
          <Tooltip text={paused === undefined ? 'Loading publishing status' : paused ? 'Publishing is paused. Scheduled posts are held, not lost. Click to manage.' : 'Publishing is running. Click to manage.'}>
            <Link to="/publishing" className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${paused === false ? 'bg-success/15 text-success' : paused ? 'bg-warning/15 text-warning' : 'bg-surface-2 text-muted'}`}>
              {paused === false ? <PlayCircle className="size-3.5" aria-hidden /> : <PauseCircle className="size-3.5" aria-hidden />}
              {paused === undefined ? '...' : paused ? 'Paused' : 'Running'}
            </Link>
          </Tooltip>
          <button onClick={() => setPref(resolved === 'dark' ? 'light' : 'dark')} aria-label={`Switch to ${resolved === 'dark' ? 'light' : 'dark'} theme`}
            className="grid size-9 place-items-center rounded-input text-muted hover:bg-surface-2 hover:text-text">
            <AnimatePresence mode="wait" initial={false}>
              <motion.span key={resolved} initial={{ rotate: -60, opacity: 0 }} animate={{ rotate: 0, opacity: 1 }} exit={{ rotate: 60, opacity: 0 }} transition={{ duration: 0.15 }}>
                <ThemeIcon className="size-4" />
              </motion.span>
            </AnimatePresence>
          </button>
          <button onClick={doLogout} aria-label="Log out" title={user.email}
            className="hidden size-9 place-items-center rounded-input text-muted hover:bg-surface-2 hover:text-text md:grid">
            <LogOut className="size-4" />
          </button>
        </header>

        <main id="main" className="flex-1 overflow-y-auto pb-20 md:pb-0">
          <AnimatePresence mode="wait">
            <motion.div key={`${active.id}:${loc.pathname}`} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }} transition={{ duration: 0.2, ease: 'easeOut' }} className="mx-auto max-w-[1280px] p-4 sm:p-6">
              <Outlet />
            </motion.div>
          </AnimatePresence>
        </main>

        <nav className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-border bg-surface md:hidden" aria-label="Mobile">
          {mobileTabs.map((n) => (
            <NavLink key={n.to} to={n.to} end={n.to === '/'}
              className={({ isActive }) => cn('flex h-14 flex-col items-center justify-center gap-0.5 text-xs text-muted', isActive && 'text-accent')}>
              <n.icon className="size-5" aria-hidden />{n.label.split(' ')[0]}
            </NavLink>
          ))}
          <button onClick={() => setMore(true)} className="flex h-14 flex-col items-center justify-center gap-0.5 text-xs text-muted">
            <MoreHorizontal className="size-5" aria-hidden />More
          </button>
        </nav>
      </div>

      <CommandPalette open={palette} onClose={() => setPalette(false)} />
      <Modal open={more} onClose={() => setMore(false)} title="More">
        <div className="space-y-1">
          {moreItems.map((n) => (
            <button key={n.to} onClick={() => { setMore(false); nav(n.to) }} className="flex h-11 w-full items-center gap-3 rounded-input px-2 hover:bg-surface-2">
              <n.icon className="size-4 text-muted" aria-hidden />{n.label}
            </button>
          ))}
          <button onClick={doLogout} className="flex h-11 w-full items-center gap-3 rounded-input px-2 hover:bg-surface-2">
            <LogOut className="size-4 text-muted" aria-hidden />Log out
          </button>
        </div>
      </Modal>
    </div>
  )
}
