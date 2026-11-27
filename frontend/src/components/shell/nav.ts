import { Activity, BadgeCheck, FileText, Home, Map, Palette, PenLine, Plug, Sparkles, type LucideIcon } from 'lucide-react'

export interface NavItem { to: string; label: string; icon: LucideIcon; keywords: string }

export const NAV: NavItem[] = [
  { to: '/', label: 'Dashboard', icon: Home, keywords: 'home overview kpi analytics performance' },
  { to: '/studio', label: 'Content Studio', icon: PenLine, keywords: 'write generate post repurpose linkedin x facebook instagram caption hashtags' },
  { to: '/drafts', label: 'Drafts', icon: FileText, keywords: 'content posts review saved' },
  { to: '/accounts', label: 'Accounts', icon: Plug, keywords: 'connect linkedin x facebook instagram oauth social' },
  { to: '/brand', label: 'Brand profile', icon: Palette, keywords: 'identity tone pillars services audience' },
  { to: '/facts', label: 'Verified facts', icon: BadgeCheck, keywords: 'claims truth evidence' },
  { to: '/playground', label: 'AI playground', icon: Sparkles, keywords: 'claude generate test prompt' },
  { to: '/activity', label: 'Activity log', icon: Activity, keywords: 'audit history changes' },
  { to: '/roadmap', label: 'Roadmap', icon: Map, keywords: 'phases plan status' },
]
