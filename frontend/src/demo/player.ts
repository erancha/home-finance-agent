/**
 * Performs the acts' steps on the real page and on the card agents' pages, one at a time, paced
 * by the demo clock.
 *
 * Building blocks: createPlayer, with the play, jump, stop controls and the current-act and
 * playing state; the Stage it is given holds the app, opens and closes a card agent's page beside
 * it and shows the plain cards. A step's failure ends its run and goes to onError once; no run's
 * promise ever rejects.
 */
import { DemoCancelled, type DemoClock } from './clock.ts'
import type { Act, ActScript, DemoCard, Step, Where } from './acts.ts'
import type { DemoGoogle } from './demoGoogle.ts'
import { chooseFile, chooseOption, clickByRole, seeText } from './dom.ts'
import type { Fixture } from './fixture.ts'
import type { Pace } from './pace.ts'
import type { DemoServer } from './server.ts'
import { DEMO_TEXT } from './strings.ts'

export interface Player {
  /** Resolves when the last act ends, the run is cancelled or a step fails; never rejects. */
  play(from?: Act): Promise<void>
  /** Cancels the run, puts the run's state at the act's opening and plays from there. */
  jump(act: Act): void
  /** Cancels the run. */
  stop(): void
  current(): Act
  /** The demo time the current act has played for. */
  actElapsed(): number
  playing(): boolean
  /** Whether the run played to the end of the last act. */
  finished(): boolean
  subscribe(listener: () => void): () => void
}

export interface Stage {
  /** The element the app renders in. */
  appRoot(): HTMLElement
  /** The open card agent's page; an empty element while none is open, so a lookup waits. */
  agentRoot(): HTMLElement
  openPanel(agent: string | null): void
  showCard(card: DemoCard | null): void
  /** Puts the drawn pages at the act's opening and remounts the app on the reset server. */
  reset(script: ActScript): void
}

interface PlayerDeps {
  fixture: Fixture
  server: DemoServer
  clock: DemoClock
  pace: Pace
  acts: ActScript[]
  stage: Stage
  google: DemoGoogle
  onError(error: Error): void
}

const SETTLE_POLL_MS = 100

export function createPlayer(deps: PlayerDeps): Player {
  const { fixture, server, clock, pace, acts, stage, google, onError } = deps
  let current: Act = acts[0].act
  let actStart = 0
  let generation = 0
  let playing = false
  let finished = false
  const listeners = new Set<() => void>()

  const notify = () => {
    for (const listener of listeners) listener()
  }
  const root = (where: Where | undefined) => (where === 'agent' ? stage.agentRoot : stage.appRoot)

  async function showCard(card: DemoCard) {
    stage.showCard(card)
    try {
      await clock.wait(pace.cardMs)
    } finally {
      stage.showCard(null)
    }
  }

  async function signIn() {
    const press: { complete: (() => void) | null } = { complete: null }
    google.onPress = (complete) => {
      press.complete = complete
    }
    try {
      await clickByRole(clock, stage.appRoot, 'button', google.buttonText(), pace.clickMs)
    } finally {
      google.onPress = null
    }
    const { complete } = press
    if (complete === null) throw new Error('Pressing the Google button asked for no sign-in')
    stage.showCard({ kind: 'google' })
    try {
      await clock.wait(pace.signInMs)
    } finally {
      stage.showCard(null)
    }
    complete()
  }

  /** Waits until the events of the last accepted write have all arrived. */
  async function settle() {
    await clock.wait(SETTLE_POLL_MS)
    while (server.arriving()) await clock.wait(SETTLE_POLL_MS)
  }

  async function perform(step: Step): Promise<void> {
    switch (step.do) {
      case 'signIn':
        return signIn()
      case 'click':
        return clickByRole(clock, root(step.in), step.role, step.name, pace.clickMs)
      case 'choose':
        return chooseOption(clock, stage.appRoot, step.label, step.value, pace.clickMs)
      case 'file': {
        const { fileName } = fixture.statements[step.agent]
        const file = new File(['demo'], fileName, { type: 'application/pdf' })
        return chooseFile(clock, stage.agentRoot, DEMO_TEXT.agentPage.file, file)
      }
      case 'see':
        return seeText(clock, root(step.in), step.text)
      case 'hold':
        return clock.wait(pace.resultMs)
      case 'card':
        return showCard(step.card)
      case 'panel':
        stage.openPanel(step.agent)
        return clock.wait(pace.clickMs)
      case 'settle':
        return settle()
    }
  }

  async function run(from: Act, mine: number): Promise<void> {
    let reachedEnd = false
    try {
      for (const script of acts.filter((candidate) => candidate.act >= from)) {
        current = script.act
        actStart = clock.elapsed()
        notify()
        for (const step of script.steps) {
          if (mine !== generation) throw new DemoCancelled()
          await perform(step)
        }
      }
      reachedEnd = true
    } catch (error) {
      if (!(error instanceof DemoCancelled)) {
        onError(error instanceof Error ? error : new Error(String(error)))
      }
    } finally {
      if (mine === generation) {
        playing = false
        finished = reachedEnd
        notify()
      }
    }
  }

  function restartAt(act: Act): Promise<void> {
    generation += 1
    clock.cancelAll()
    const script = acts.find((candidate) => candidate.act === act)
    if (script === undefined) throw new Error(`The run has no act ${act}`)
    server.reset(script.startStep, script.signedIn)
    stage.reset(script)
    playing = true
    finished = false
    return run(act, generation)
  }

  return {
    play(from = finished ? 1 : current) {
      return restartAt(from)
    },
    jump(act) {
      void restartAt(act)
    },
    stop() {
      generation += 1
      playing = false
      clock.cancelAll()
      stage.showCard(null)
      notify()
    },
    current: () => current,
    actElapsed: () => clock.elapsed() - actStart,
    playing: () => playing,
    finished: () => finished,
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}
