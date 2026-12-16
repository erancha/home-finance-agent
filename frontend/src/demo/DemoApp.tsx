/**
 * The demo page: the real app over the in-page stand-in server, driven by the player through
 * the four recorded acts, under the demo's playback bar.
 *
 * - On mount it installs the server's fetch and EventSource and the stand-in for Google's
 *   button on window, and restores them on unmount.
 * - The stage shows the app, and beside it the card agent's page that is open. A click on a card
 *   agent's statements link in the app opens that agent's page beside it instead of a new tab.
 * - While the run plays, the stage is held so only the player acts on it: class demo-held turns
 *   the mouse away, and the stage swallows every key but Tab. The bar stays usable, and a click
 *   on the stage or the space bar pauses and resumes the run (tapToPause.tsx).
 * - A write the run does not hold shows "not available in the demo" for a few seconds.
 * - Every act opens in Hebrew, the run's language, with the app remounted on the reset server.
 */
import { useEffect, useLayoutEffect, useState, useSyncExternalStore } from 'react'
import type { KeyboardEvent, MouseEvent } from 'react'
import { flushSync } from 'react-dom'
import { App } from '../App.tsx'
import { i18n } from '../i18n/index.ts'
import { actsOf, type ActScript, type DemoCard as Card } from './acts.ts'
import { CardAgentPage } from './CardAgentPage.tsx'
import { createDemoClock } from './clock.ts'
import { DemoCard } from './DemoCards.tsx'
import { DemoGoogle } from './demoGoogle.ts'
import type { Fixture } from './fixture.ts'
import { START_RATE, type Pace } from './pace.ts'
import { PlaybackBar } from './PlaybackBar.tsx'
import { createPlayer, type Stage } from './player.ts'
import { createDemoServer, UNAVAILABLE_EVENT } from './server.ts'
import { DEMO_TEXT } from './strings.ts'
import { TapSign, useTapToPause } from './tapToPause.tsx'
import { actLengths } from './timeline.ts'
import '../styles/global.css'
import './demo.css'

/** How long the "not available in the demo" notice stays, in wall-clock time. */
const NOTICE_MS = 4000

/** The month the app shows comes from the URL, as a shared link of the app carries it. */
function showMonth(month: string) {
  const url = new URL(window.location.href)
  url.searchParams.set('month', month)
  window.history.replaceState(window.history.state, '', url)
}

/** Swallows every key of a held stage except Tab, so focus can still leave it for the bar. */
function refuseKey(event: KeyboardEvent<HTMLDivElement>): void {
  if (event.key === 'Tab') return
  event.preventDefault()
  event.stopPropagation()
}

export function DemoApp({
  fixture,
  pace,
  autoplay,
}: {
  fixture: Fixture
  pace: Pace
  autoplay: boolean
}) {
  const [card, setCard] = useState<Card | null>(null)
  const [panel, setPanel] = useState<string | null>(null)
  const [loaded, setLoaded] = useState<string[]>([])
  const [mountKey, setMountKey] = useState(0)
  const [failure, setFailure] = useState<string | null>(null)
  const [unavailable, setUnavailable] = useState(false)
  const [{ clock, server, google, acts, lengths, player }] = useState(() => {
    void i18n.changeLanguage('he')
    const clock = createDemoClock()
    clock.setRate(START_RATE)
    const server = createDemoServer(fixture, clock, pace)
    const google = new DemoGoogle()
    const acts = actsOf(fixture)
    const lengths = actLengths(acts, fixture, pace)
    // A lookup on a closed agent page searches an empty element, so it waits for the page.
    const nowhere = document.createElement('div')
    const stage: Stage = {
      appRoot() {
        const app = document.querySelector<HTMLElement>('.demo-app')
        if (app === null) throw new Error('The demo app is not rendered')
        return app
      },
      agentRoot: () => document.querySelector<HTMLElement>('.demo-agent') ?? nowhere,
      openPanel(agent) {
        flushSync(() => setPanel(agent))
      },
      showCard: setCard,
      reset(script: ActScript) {
        void i18n.changeLanguage('he')
        showMonth(fixture.month)
        flushSync(() => {
          setCard(null)
          setPanel(null)
          setLoaded(script.loaded)
          setMountKey((key) => key + 1)
        })
      },
    }
    const player = createPlayer({
      fixture,
      server,
      clock,
      pace,
      acts,
      stage,
      google,
      onError: (error) => setFailure(error.message),
    })
    return { clock, server, google, acts, lengths, player }
  })
  const playing = useSyncExternalStore(player.subscribe, player.playing)

  // A layout effect, so the server is in place before the app's first requests, which its
  // components send from their own (later) passive effects.
  useLayoutEffect(() => {
    const replaced = { fetch: window.fetch, EventSource: window.EventSource }
    window.fetch = server.fetch
    window.EventSource = server.EventSource
    google.install()
    return () => {
      Object.assign(window, replaced)
      delete window.google
    }
  }, [server, google])

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const show = () => {
      setUnavailable(true)
      clearTimeout(timer)
      timer = setTimeout(() => setUnavailable(false), NOTICE_MS)
    }
    window.addEventListener(UNAVAILABLE_EVENT, show)
    return () => {
      window.removeEventListener(UNAVAILABLE_EVENT, show)
      clearTimeout(timer)
    }
  }, [])

  useEffect(() => {
    if (autoplay) void player.play()
    return () => player.stop()
  }, [player, autoplay])

  /** A card agent's statements link opens that agent's page beside the app. */
  function catchAgentLinks(event: MouseEvent<HTMLDivElement>): void {
    const href = (event.target as Element).closest('a')?.getAttribute('href')
    const agent = fixture.agents.find((name) => fixture.links[name] === href)
    if (agent === undefined) return
    event.preventDefault()
    setPanel(agent)
  }

  const statement = panel === null ? null : fixture.statements[panel]
  const sign = useTapToPause(clock, playing)
  return (
    <div className="demo-page">
      <div className="demo-chrome">
        <PlaybackBar clock={clock} player={player} acts={acts} lengths={lengths} />
        <TapSign sign={sign} />
        {/* A run played again clears the failure of the one before it. */}
        {failure !== null && !playing && (
          <p role="alert" className="error demo-notice">
            {DEMO_TEXT.failed}
            {failure}
          </p>
        )}
        {unavailable && (
          <p role="status" className="demo-notice">
            {DEMO_TEXT.unavailable}
          </p>
        )}
      </div>
      <div
        className={[
          'demo-stage',
          panel === null ? '' : 'demo-stage-split',
          playing ? 'demo-held' : '',
        ].join(' ')}
        onKeyDownCapture={playing ? refuseKey : undefined}
        onKeyUpCapture={playing ? refuseKey : undefined}
      >
        <div className="demo-app" onClickCapture={catchAgentLinks}>
          <App key={mountKey} />
        </div>
        {panel !== null && statement !== null && (
          <div className="demo-agent">
            <CardAgentPage
              key={panel}
              agent={panel}
              fileName={statement.fileName}
              rows={statement.rows.length}
              loaded={loaded.includes(panel)}
              read={() => clock.wait(pace.uploadMs)}
              onLoaded={() => setLoaded((agents) => [...agents, panel])}
            />
          </div>
        )}
        {card !== null && (
          <div className="demo-card-layer">
            <DemoCard card={card} fixture={fixture} />
          </div>
        )}
      </div>
    </div>
  )
}
