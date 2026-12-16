import type { Rate } from './clock.ts'

/** The waits of the replay, in demo milliseconds. */
export interface Pace {
  /** A control carries the tap sign this long before it is clicked or chosen. */
  clickMs: number
  /** Between two events of the review's progress, as the backend's work takes time. */
  eventMs: number
  /** The stay of Google's sign-in card, which holds one account row. */
  signInMs: number
  /** A plain card's stay: where the statement comes from, three days later. */
  cardMs: number
  /** The card agent's page reading an uploaded statement. */
  uploadMs: number
  /** The stay of a screen the viewer should take in: an act's result, a list just filtered. */
  resultMs: number
}

/**
 * The pace at 1×, slow enough for a first-time viewer to follow: a progress line every 0.7 s, a
 * card long enough to read its few lines, and a result on screen for four seconds.
 */
export const PACE: Pace = {
  clickMs: 1000,
  eventMs: 700,
  signInMs: 2000,
  cardMs: 4500,
  uploadMs: 2000,
  resultMs: 4000,
}

/** The speed the demo starts at. */
export const START_RATE: Rate = 2
