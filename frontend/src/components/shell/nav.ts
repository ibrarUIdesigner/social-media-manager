import { Activity, BarChart3, BadgeCheck, CalendarDays, FileText, Home, Image, Inbox, Map, Palette, PenLine, Plug, Send, ShieldCheck, Sparkles, Users, Zap, type LucideIcon } from 'lucide-react'

export interface NavItem { group: string; to: string; label: string; icon: LucideIcon; keywords: string }

export const NAV: NavItem[] = [
  { group: 'Overview', to: '/', label: 'Dashboard', icon: Home, keywords: 'home overview kpi analytics performance' },
  { group: 'Overview', to: '/analytics', label: 'Analytics', icon: BarChart3, keywords: 'metrics kpi reach impressions engagement followers performance ranking best time sync' },
  { group: 'Create', to: '/studio', label: 'Content Studio', icon: PenLine, keywords: 'write generate post repurpose linkedin x facebook instagram caption hashtags' },
  { group: 'Create', to: '/drafts', label: 'Drafts', icon: FileText, keywords: 'content posts review saved' },
  { group: 'Create', to: '/approvals', label: 'Approvals', icon: ShieldCheck, keywords: 'review approve reject schedule publish now' },
  { group: 'Create', to: '/calendar', label: 'Calendar', icon: CalendarDays, keywords: 'schedule month week day reschedule drag' },
  { group: 'Create', to: '/media', label: 'Media', icon: Image, keywords: 'images video upload library assets graphics' },
  { group: 'Engage', to: '/inbox', label: 'Inbox', icon: Inbox, keywords: 'comments mentions messages replies dm reply respond engagement enquiries' },
  { group: 'Engage', to: '/leads', label: 'Leads', icon: Users, keywords: 'pipeline crm clients prospects enquiries attribution revenue follow up won lost' },
  { group: 'Automate', to: '/automation', label: 'Automation', icon: Zap, keywords: 'plan today auto publish routine queue strategist ai recommendations email report weekly notifications' },
  { group: 'Distribute', to: '/publishing', label: 'Publishing', icon: Send, keywords: 'queue history pause resume retry failed attempts' },
  { group: 'Distribute', to: '/accounts', label: 'Accounts', icon: Plug, keywords: 'connect linkedin x facebook instagram oauth social' },
  { group: 'Brand', to: '/brand', label: 'Brand profile', icon: Palette, keywords: 'identity tone pillars services audience' },
  { group: 'Brand', to: '/facts', label: 'Verified facts', icon: BadgeCheck, keywords: 'claims truth evidence' },
  { group: 'System', to: '/playground', label: 'AI playground', icon: Sparkles, keywords: 'claude generate test prompt' },
  { group: 'System', to: '/activity', label: 'Activity log', icon: Activity, keywords: 'audit history changes' },
  { group: 'System', to: '/roadmap', label: 'Roadmap', icon: Map, keywords: 'phases plan status' },
]
