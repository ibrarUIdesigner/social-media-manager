import { Navigate, Route, Routes } from 'react-router-dom'
import { AppShell } from './components/shell/AppShell'
import { ErrorState, Skeleton } from './components/ui/Feedback'
import { AccountsPage } from './features/accounts/AccountsPage'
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
import { PlaygroundPage } from './features/playground/PlaygroundPage'
import { RoadmapPage } from './features/roadmap/RoadmapPage'
import { ApiError } from './lib/api'
import { useWorkspaces } from './lib/queries'
import { useMe, WorkspaceProvider } from './lib/session'

function Authed() {
  const me = useMe()
  const ws = useWorkspaces(!!me.data)

  if (me.isPending) return <div className="p-8"><Skeleton className="h-8 w-48" /></div>
  if (me.isError) {
    if (me.error instanceof ApiError && me.error.status === 401) return <Navigate to="/login" replace />
    return <ErrorState message="Cannot reach the BrandPilot backend. Is it running on port 8000?" onRetry={() => void me.refetch()} />
  }
  if (ws.isError) return <ErrorState message="Could not load workspaces" onRetry={() => void ws.refetch()} />
  if (!ws.data) return <div className="p-8"><Skeleton className="h-8 w-48" /></div>

  return (
    <WorkspaceProvider user={me.data} workspaces={ws.data}>
      <Routes>
        <Route element={<AppShell />}>
          <Route index element={<HomePage />} />
          <Route path="studio" element={<StudioPage />} />
          <Route path="drafts" element={<DraftsPage />} />
          <Route path="analytics" element={<AnalyticsPage />} />
          <Route path="approvals" element={<ApprovalsPage />} />
          <Route path="calendar" element={<CalendarPage />} />
          <Route path="media" element={<MediaPage />} />
          <Route path="publishing" element={<PublishingPage />} />
          <Route path="accounts" element={<AccountsPage />} />
          <Route path="brand" element={<BrandPage />} />
          <Route path="facts" element={<FactsPage />} />
          <Route path="playground" element={<PlaygroundPage />} />
          <Route path="activity" element={<ActivityPage />} />
          <Route path="roadmap" element={<RoadmapPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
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
