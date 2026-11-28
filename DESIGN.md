# DESIGN — BrandPilot

## 1. Direction
Premium SaaS: calm, dense where useful, generous whitespace elsewhere. Clear hierarchy, restrained color, subtle motion. Closer to Linear/Vercel than to a colorful social tool.

## 2. Design tokens
Defined as CSS variables, consumed through Tailwind.

**Color (light / dark)**
| Token | Light | Dark |
|---|---|---|
| `--bg` | #FAFAFB | #0B0D12 |
| `--surface` | #FFFFFF | #12151C |
| `--surface-2` | #F3F4F7 | #1A1E27 |
| `--border` | #E3E6EC | #262B36 |
| `--text` | #12141A | #ECEEF3 |
| `--text-muted` | #5B6272 | #9AA2B3 |
| `--accent` | #4F46E5 | #7C83FF |
| `--accent-fg` | #FFFFFF | #0B0D12 |
| `--success` | #16A34A | #4ADE80 |
| `--warning` | #D97706 | #FBBF24 |
| `--danger` | #DC2626 | #F87171 |

Platform accents are used only for small identifying badges: LinkedIn blue, X neutral, Facebook blue, Instagram gradient dot.

**Typography:** Inter (UI), JetBrains Mono (IDs, code). Scale: 12 / 14 / 16 / 20 / 24 / 32. Body 14, line height 1.5; headings 600 weight.

**Spacing:** 4px base grid (4, 8, 12, 16, 24, 32, 48).
**Radius:** 6 (inputs), 10 (cards), 14 (modals). **Shadows:** very soft in light, none/border-only in dark.
**Icons:** one set only (Lucide), 16/20px, 1.5 stroke.

## 3. Themes
- Light and dark are both complete; every component is checked in both.
- Default follows system; the toggle persists the choice. No flash on load (theme class set before paint).
- Charts and status colors have dark variants and meet AA contrast.

## 4. Layout
- **Desktop:** left sidebar (collapsible), top bar with workspace switcher, global search, theme toggle, automation status pill (Running / Paused). Content max width 1280.
- **Mobile:** bottom tab bar for the five core areas (Home, Studio, Calendar, Inbox, More); sheets instead of modals; tables become stacked cards.
- Breakpoints: 640 / 1024 / 1280.

## 5. Navigation
Grouped by the daily loop: Today (Command Center, Analytics), Create (Content Studio, Drafts, Calendar, Media), Publish (Approvals, Publishing), Engage (Inbox, Leads), Grow (Strategist, Automation), Setup (Accounts, Brand profile, Verified facts), System. Campaigns and Revenue are not built yet.

## 6. Component library (`components/ui`)
Button (primary, secondary, ghost, danger; loading state), IconButton, Input, Textarea, Select, Combobox, Checkbox, Switch, Tabs, Card, Badge/StatusPill, Tooltip, Dropdown menu, Modal, Sheet, Toast, Table (sortable, empty state), Skeleton, EmptyState, ErrorState, ConfirmDialog, DatePicker/TimePicker, MetricCard (supports "Unavailable" state), PlatformBadge, PostPreview (per-platform rendering), Calendar grid.

## 7. States (required for every screen)
- **Loading:** skeletons matching final layout.
- **Empty:** short explanation plus one clear action (for example "Connect LinkedIn").
- **Error:** what failed, whether data is safe, a retry action.
- **Success:** toast plus visible state change.
- **Unavailable metric:** muted "Unavailable" with tooltip stating the reason (not "0", not blank).

## 8. Status vocabulary
Draft (gray), Needs review (amber), Approved (blue), Scheduled (indigo), Published (green), Failed (red), Paused (slate). Same colors in calendar, tables, and badges.

## 9. Motion
150–200ms ease-out for hovers, dropdowns, sheets; 250ms for page transitions. Respect `prefers-reduced-motion`. No decorative looping animation.

## 10. Accessibility
- Keyboard reachable everything; logical tab order; visible focus ring (2px accent).
- Labels tied to inputs; error text linked via `aria-describedby`.
- Modals trap focus and restore it on close.
- Status never conveyed by color alone (icon or text too).
- Touch targets at least 40px on mobile.

## 11. Key screen notes
- **Home (Command Center):** Needs you, Create next, This week strip, business tiles, Opportunities, What is working, and a collapsed Performance details section. Every item links to the action that resolves it.
- **Content Studio:** left brief panel (pillar, platform, goal), right per-platform draft tabs with live preview, claim-check panel showing which facts were used.
- **Calendar:** month/week toggle, drag to reschedule, platform filter, status colors.
- **Analytics:** top toggle "Platform metrics" vs "Business KPIs"; missing metrics clearly marked.
- **Automation settings:** per-platform switches, rules list, big Pause all button.
