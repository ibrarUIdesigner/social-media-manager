import { useState } from 'react'
import { PageHeader } from '../../components/ui/Card'
import { Segmented } from '../../components/ui/Controls'
import { AutoPublishTab } from './AutoPublishTab'
import { PlanTab } from './PlanTab'
import { ReportsTab } from './ReportsTab'
import { StrategistTab } from './StrategistTab'

const TABS = [
  { value: 'today', label: 'Today' },
  { value: 'auto', label: 'Auto-publish' },
  { value: 'strategist', label: 'AI strategist' },
  { value: 'reports', label: 'Email report' },
] as const
type Tab = (typeof TABS)[number]['value']

export function AutomationPage() {
  const [tab, setTab] = useState<Tab>('today')
  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Automation"
        title="Let the routine run itself"
        subtitle="BrandPilot plans your day, publishes routine posts you queued and reports on what the data shows. Anything important still waits for you."
      />
      <Segmented name="automation-tab" label="Automation view" value={tab} onChange={setTab} options={TABS} />
      {tab === 'today' && <PlanTab />}
      {tab === 'auto' && <AutoPublishTab />}
      {tab === 'strategist' && <StrategistTab />}
      {tab === 'reports' && <ReportsTab />}
    </div>
  )
}
