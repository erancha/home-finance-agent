import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { expect, test } from 'vitest'
import { CardAgentPage } from './CardAgentPage.tsx'
import { assertFixture } from './fixture.ts'
import recorded from './fixture.json'
import { StatementPreview } from './StatementPreview.tsx'
import { DEMO_TEXT } from './strings.ts'

const fixture = assertFixture(recorded)

test('the card agent page lists the statement once it is uploaded and read', async () => {
  let loaded = false
  const { rerender } = render(
    <CardAgentPage
      agent="amex"
      fileName="amex-statement-2026-12.pdf"
      rows={24}
      loaded={loaded}
      read={() => Promise.resolve()}
      onLoaded={() => {
        loaded = true
      }}
    />,
  )
  expect(screen.getByText(DEMO_TEXT.agentPage.none)).toBeInTheDocument()
  expect(screen.getByRole('button', { name: DEMO_TEXT.agentPage.upload })).toBeDisabled()

  const file = new File(['demo'], 'amex-statement-2026-12.pdf', { type: 'application/pdf' })
  fireEvent.change(screen.getByLabelText(DEMO_TEXT.agentPage.file), { target: { files: [file] } })
  fireEvent.click(screen.getByRole('button', { name: DEMO_TEXT.agentPage.upload }))
  await waitFor(() => expect(loaded).toBe(true))
  rerender(
    <CardAgentPage
      agent="amex"
      fileName="amex-statement-2026-12.pdf"
      rows={24}
      loaded={loaded}
      read={() => Promise.resolve()}
      onLoaded={() => {}}
    />,
  )

  expect(screen.getByText(/amex-statement-2026-12\.pdf/)).toBeInTheDocument()
  expect(screen.getByText(/24 חיובים/)).toBeInTheDocument()
})

test('the statement preview is captioned a sample and names no card provider', () => {
  const { container } = render(
    <StatementPreview agent="cal" rows={fixture.statements.cal.rows} />,
  )

  expect(screen.getByText(DEMO_TEXT.statement.caption)).toBeInTheDocument()
  expect(container.textContent).not.toMatch(/American Express|אמריקן|כאל|Cal /i)
  expect(container.querySelectorAll('tbody tr').length).toBeLessThanOrEqual(8)
})
