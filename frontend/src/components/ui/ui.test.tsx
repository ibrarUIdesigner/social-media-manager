import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useState } from 'react'
import { MetricCard } from './Feedback'
import { TagInput } from './TagInput'

function Harness() {
  const [v, setV] = useState<string[]>([])
  return <TagInput label="Pillars" values={v} onChange={setV} />
}

test('MetricCard shows Unavailable, never zero, when value is null', () => {
  render(<MetricCard label="Followers" value={null} unavailableReason="No account" />)
  expect(screen.getByText(/Unavailable/)).toBeInTheDocument()
  expect(screen.queryByText('0')).toBeNull()
})

test('MetricCard shows a real value', () => {
  render(<MetricCard label="Followers" value="1,204" />)
  expect(screen.getByText('1,204')).toBeInTheDocument()
})

test('TagInput adds on Enter, ignores duplicates, removes on click', async () => {
  render(<Harness />)
  const input = screen.getByLabelText('Pillars')
  fireEvent.change(input, { target: { value: 'AI' } })
  fireEvent.keyDown(input, { key: 'Enter' })
  fireEvent.change(input, { target: { value: 'AI' } })
  fireEvent.keyDown(input, { key: 'Enter' })
  expect(screen.getAllByText('AI')).toHaveLength(1)
  fireEvent.click(screen.getByLabelText('Remove AI'))
  await waitFor(() => expect(screen.queryByText('AI')).toBeNull())
})
