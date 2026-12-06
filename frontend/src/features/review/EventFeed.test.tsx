import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { t } from 'i18next'
import { EventFeed } from './EventFeed.tsx'

describe('EventFeed', () => {
  it('prefixes each message with its local time; a status shows its translated state', () => {
    const at = new Date(2026, 9, 14, 9, 5, 7).toISOString()
    const status = { agent: 'amex', state: 'TASK_STATE_WORKING', text: null, at }
    render(
      <EventFeed events={[{ type: 'agent.status', data: status }]} working={false} inProgress />,
    )
    expect(screen.getByRole('listitem')).toHaveTextContent(
      `14.10.2026, 09:05:07 amex: ${t('agentState.TASK_STATE_WORKING')}`,
    )
    expect(screen.getByText('14.10.2026, 09:05:07')).toHaveClass('feed-time')
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })

  it("status line hides the agent's English text", () => {
    const at = new Date(2026, 9, 14, 9, 5, 7).toISOString()
    const text = 'No statement covers 2026-08. Load it on the statements page and continue.'
    const status = { agent: 'amex', state: 'TASK_STATE_INPUT_REQUIRED', text, at }
    render(
      <EventFeed events={[{ type: 'agent.status', data: status }]} working={false} inProgress />,
    )
    const line = screen.getByRole('listitem')
    expect(line).toHaveTextContent(`amex: ${t('agentState.TASK_STATE_INPUT_REQUIRED')}`)
    expect(line).not.toHaveTextContent('No statement')
  })

  it('words a state the page does not know with a generic label, not its key', () => {
    const at = new Date(2026, 9, 14, 9, 5, 7).toISOString()
    const status = { agent: 'amex', state: 'TASK_STATE_NEW', text: null, at }
    render(
      <EventFeed events={[{ type: 'agent.status', data: status }]} working={false} inProgress />,
    )
    expect(screen.getByRole('listitem')).toHaveTextContent(`amex: ${t('agentState.unknown')}`)
  })

  it('ends the last line with a spinner while the review is working', () => {
    const at = new Date(2026, 9, 14, 9, 5, 7).toISOString()
    const status = { agent: 'amex', state: 'TASK_STATE_WORKING', text: 'Parsing', at }
    render(<EventFeed events={[{ type: 'agent.status', data: status }]} working inProgress />)
    const [line] = screen.getAllByRole('listitem')
    expect(line).toHaveTextContent(`amex: ${t('agentState.TASK_STATE_WORKING')}`)
    expect(line).not.toHaveTextContent('Parsing')
    expect(line).toContainElement(screen.getByRole('status', { name: t('feed.working') }))
  })

  it('is unfolded while the review is in progress and folded once it ended', () => {
    const at = new Date(2026, 9, 14, 9, 5, 7).toISOString()
    const events = [{ type: 'review.report' as const, data: { text: 'Done', at } }]
    render(<EventFeed events={events} working={false} inProgress={false} />)
    const toggle = screen.getByRole('button', { name: t('feed.title') })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('listitem')).toBeNull()

    fireEvent.click(toggle)

    expect(screen.getByRole('listitem')).toHaveTextContent(t('feed.reportReady'))
  })

  it('keeps the latest line in view as lines are added', () => {
    // jsdom has no layout: the list reports a fixed content height and records where it scrolls.
    vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockReturnValue(500)
    const scrolled = vi.spyOn(Element.prototype, 'scrollTop', 'set')
    const at = new Date(2026, 9, 14, 9, 5, 7).toISOString()
    const line = { type: 'review.writing' as const, data: { at } }
    const { rerender } = render(<EventFeed events={[line]} working={false} inProgress />)
    scrolled.mockClear()

    rerender(<EventFeed events={[line, line]} working={false} inProgress />)

    expect(scrolled).toHaveBeenCalledWith(500)
    expect(scrolled.mock.contexts).toContain(screen.getByRole('list'))
    vi.restoreAllMocks()
  })
})
