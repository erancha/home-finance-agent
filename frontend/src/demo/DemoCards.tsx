/**
 * The plain cards the demo lays over the stage for what happens off the page: Google's account
 * chooser at sign-in, the card's website where the statement is downloaded, and the days that
 * pass before the second statement arrives.
 */
import { displayName } from '../auth/displayName.ts'
import { formatTimestamp } from '../format.ts'
import type { DemoCard as Card } from './acts.ts'
import type { Fixture } from './fixture.ts'
import { StatementPreview } from './StatementPreview.tsx'
import { DEMO_TEXT } from './strings.ts'

const TEXT = DEMO_TEXT.cards

export function DemoCard({ card, fixture }: { card: Card; fixture: Fixture }) {
  switch (card.kind) {
    case 'google':
      return (
        <div className="demo-card" role="dialog" aria-label={TEXT.google}>
          <p className="demo-card-caption">{TEXT.standIn}</p>
          <h2>{TEXT.google}</h2>
          <div className="demo-account">
            <span className="demo-account-avatar" aria-hidden="true">
              {displayName(fixture.user).charAt(0)}
            </span>
            <span>
              <strong>{displayName(fixture.user)}</strong>
              <span className="demo-account-email">{fixture.user.email}</span>
            </span>
          </div>
          <p className="demo-card-caption">{TEXT.sampleAccount}</p>
        </div>
      )
    case 'source':
      return (
        <div
          className="demo-card demo-card-wide"
          role="dialog"
          aria-label={TEXT.sourceTitle(card.agent)}
        >
          <h2>{TEXT.sourceTitle(card.agent)}</h2>
          <ol className="demo-card-path">
            {TEXT.sourceSteps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
          <StatementPreview agent={card.agent} rows={fixture.statements[card.agent].rows} />
          <p className="muted">{TEXT.sourceNote}</p>
        </div>
      )
    case 'later': {
      const second = fixture.agents[1]
      return (
        <div className="demo-card" role="dialog" aria-label={TEXT.laterTitle}>
          <h2>{TEXT.laterTitle}</h2>
          <p>{TEXT.laterText(formatTimestamp(fixture.laterAt), second)}</p>
        </div>
      )
    }
  }
}
