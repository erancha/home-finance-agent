import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { ReviewEvent } from '../../api/types.ts'
import { CollapsibleSection } from '../../components/CollapsibleSection.tsx'
import { formatTimestamp } from '../../format.ts'
import { i18n } from '../../i18n/index.ts'

/** A state the page has no wording for reads as a generic label, never as its key. */
function agentState(state: string): string {
  const key = `agentState.${state}`
  return i18n.exists(key) ? i18n.t(key) : i18n.t('agentState.unknown')
}

function describe(event: ReviewEvent): string {
  switch (event.type) {
    case 'agent.discovered':
      return i18n.t('feed.agentDiscovered', { agent: event.data.agent })
    case 'agent.status':
      return `${event.data.agent}: ${agentState(event.data.state)}`
    case 'transactions.batch':
      return i18n.t('feed.transactionsBatch', { n: event.data.count, agent: event.data.agent })
    case 'review.question':
      return i18n.t('feed.questionPosed', { n: event.data.questions.length })
    case 'review.totals':
      return i18n.t('feed.totalsUpdated')
    case 'review.writing':
      return i18n.t('feed.writing')
    case 'review.report':
      return i18n.t('feed.reportReady')
    case 'review.failed':
      return i18n.t('feed.failed')
    case 'review.status':
      return i18n.t(`feed.status.${event.data.status}`)
  }
}

interface Props {
  events: ReviewEvent[]
  /** The review is busy on the server, so the last event's line ends with a spinner. */
  working: boolean
  /** The review has not ended, so the feed stays unfolded; it folds once the review ended. */
  inProgress: boolean
}

/** Its lines are worded by `describe` in the current language, so the feed re-renders on a
 * switch. */
export function EventFeed({ events, working, inProgress }: Props) {
  const { t } = useTranslation()
  const spinner = <span className="spinner" role="status" aria-label={t('feed.working')} />
  return (
    <CollapsibleSection key={String(inProgress)} title={t('feed.title')} defaultCollapsed={!inProgress}>
      <FeedList length={events.length}>
        {events.map((event, index) => (
          <li key={index}>
            <time className="feed-time" dateTime={event.data.at}>
              {formatTimestamp(event.data.at)}
            </time>{' '}
            {describe(event)}
            {working && index === events.length - 1 && <> {spinner}</>}
          </li>
        ))}
        {working && events.length === 0 && <li className="feed-bare">{spinner}</li>}
      </FeedList>
    </CollapsibleSection>
  )
}

/** The feed scrolls within its own height, so it keeps its latest line in view: when it unfolds
 * and whenever a line is added. Only the list scrolls, never the page around it. */
function FeedList({ length, children }: { length: number; children: ReactNode }) {
  const list = useRef<HTMLUListElement>(null)
  useLayoutEffect(() => {
    list.current!.scrollTop = list.current!.scrollHeight
  }, [length])
  return (
    <ul ref={list} className="feed">
      {children}
    </ul>
  )
}
