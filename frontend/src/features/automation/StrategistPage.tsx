import { PageHeader } from '../../components/ui/Card'
import { StrategistTab } from './StrategistTab'

export function StrategistPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Strategist"
        title="What to create next"
        subtitle="AI reads your measured results and turns patterns into posts to write. Every suggestion shows its evidence, and one click starts the draft."
      />
      <StrategistTab />
    </div>
  )
}
