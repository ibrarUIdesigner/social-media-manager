import { Navigate, Route, Routes } from 'react-router-dom'
import { AppShell } from './components/shell/AppShell'
import { AppSplash, ErrorState, NotFoundState } from './components/ui/States'
import { AiModelsPage } from './features/ai/AiModelsPage'
import { AccountsPage } from './features/accounts/AccountsPage'
import { AutomationPage } from './features/automation/AutomationPage'
import { StrategistPage } from './features/automation/StrategistPage'
import { AnalyticsPage } from './features/analytics/AnalyticsPage'
import { ApprovalsPage } from './features/approvals/ApprovalsPage'
import { CalendarPage } from './features/calendar/CalendarPage'
import { MediaPage } from './features/media/MediaPage'
import { PublishingPage } from './features/publishing/PublishingPage'
import { ActivityPage } from './features/activity/ActivityPage'
import { ForgotPage, LoginPage, RegisterPage, ResetPage } from './features/auth/AuthPages'
import { BrandPage } from './features/brand/BrandPage'
import { DraftsPage } from './features/studio/DraftsPage'
import { StudioPage } from './features/studio/StudioPage'
import { FactsPage } from './features/facts/FactsPage'
import { HomePage } from './features/home/HomePage'
import { InboxPage } from './features/inbox/InboxPage'
import { LeadsPage } from './features/leads/LeadsPage'
import { PlannerPage } from './features/planner/PlannerPage'
import { PlaygroundPage } from './features/playground/PlaygroundPage'
import { RoadmapPage } from './features/roadmap/RoadmapPage'
import { ApiError } from './lib/api'
import { useWorkspaces } from './lib/queries'
import { useMe, WorkspaceProvider } from './lib/session'

function Authed() {
  const me = useMe()
  const ws = useWorkspaces(!!me.data)

  if (me.isPending) return <AppSplash />
  if (me.isError) {
    if (me.error instanceof ApiError && me.error.status === 401) return <Navigate to="/login" replace />
    return <div className="app-backdrop grid h-full place-items-center"><ErrorState error={me.error} message={me.error instanceof Error ? me.error.message : 'Cannot reach the BrandPilot backend. Is it running on port 8000?'} onRetry={() => void me.refetch()} /></div>
  }
  if (ws.isError) return <div className="app-backdrop grid h-full place-items-center"><ErrorState error={ws.error} message="Could not load workspaces" onRetry={() => void ws.refetch()} /></div>
  if (!ws.data) return <AppSplash />

  return (
    <WorkspaceProvider user={me.data} workspaces={ws.data}>
      <Routes>
        <Route element={<AppShell />}>
          <Route index element={<HomePage />} />
          <Route path="studio" element={<StudioPage />} />
          <Route path="planner" element={<PlannerPage />} />
          <Route path="drafts" element={<DraftsPage />} />
          <Route path="analytics" element={<AnalyticsPage />} />
          <Route path="approvals" element={<ApprovalsPage />} />
          <Route path="calendar" element={<CalendarPage />} />
          <Route path="media" element={<MediaPage />} />
          <Route path="automation" element={<AutomationPage />} />
          <Route path="strategist" element={<StrategistPage />} />
          <Route path="inbox" element={<InboxPage />} />
          <Route path="leads" element={<LeadsPage />} />
          <Route path="publishing" element={<PublishingPage />} />
          <Route path="accounts" element={<AccountsPage />} />
          <Route path="brand" element={<BrandPage />} />
          <Route path="facts" element={<FactsPage />} />
          <Route path="ai" element={<AiModelsPage />} />
          <Route path="playground" element={<PlaygroundPage />} />
          <Route path="activity" element={<ActivityPage />} />
          <Route path="roadmap" element={<RoadmapPage />} />
          <Route path="*" element={<NotFoundState />} />
        </Route>
      </Routes>
    </WorkspaceProvider>
  )
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/register" element={<RegisterPage />} />
      <Route path="/forgot" element={<ForgotPage />} />
      <Route path="/reset" element={<ResetPage />} />
      <Route path="/*" element={<Authed />} />
    </Routes>
  )
}
