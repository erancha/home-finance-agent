/**
 * The run's expected length, act by act, in demo time, for the playback bar's time and progress.
 *
 * A step lasts what the player waits for at the given pace: a click's tap sign, a card, a hold, and
 * for a settle the events of the write it waits on, one eventMs each. An upload on a card agent's
 * page adds its reading time. The app's renders take no demo time worth counting, and the bar
 * restarts its count at each act's expected start, so the difference never accumulates.
 */
import type { ActScript, Step } from './acts.ts'
import type { Fixture } from './fixture.ts'
import type { Pace } from './pace.ts'

function stepMs(step: Step, pace: Pace, settledEvents: () => number): number {
  switch (step.do) {
    case 'file':
    case 'see':
      return 0
    case 'signIn':
      return pace.clickMs + pace.signInMs
    case 'click':
      return pace.clickMs + (step.in === 'agent' ? pace.uploadMs : 0)
    case 'choose':
    case 'panel':
      return pace.clickMs
    case 'hold':
      return pace.resultMs
    case 'card':
      return pace.cardMs
    case 'settle':
      return settledEvents() * pace.eventMs
  }
}

/** Each act's expected length in ms of demo time, in the order of the acts. */
export function actLengths(acts: ActScript[], fixture: Fixture, pace: Pace): number[] {
  return acts.map((script) => {
    // Each settle waits on the events of the run's next write.
    let step = script.startStep
    const settledEvents = () => {
      step += 1
      return fixture.steps[step].events.length
    }
    return script.steps.reduce((sum, s) => sum + stepMs(s, pace, settledEvents), 0)
  })
}
