/**
 * Pauses and resumes the run when the visitor clicks the stage or presses the space bar. The
 * stage is held while the run plays, so the visitor's click lands on the stage around the app or
 * on a card, never in the app or the agent's page, where only the player's own clicks land. The
 * bar keeps its own buttons, and a space on one of them presses it. Each toggle shows a sign for
 * a moment, since a paused page does not change by itself.
 */
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import type { DemoClock } from './clock.ts'

/** How long the sign of a pause or a resume stays over the stage, in wall-clock time. */
const SIGN_MS = 600
/** Where only the player's clicks land while the stage is held. */
const PLAYED = '.demo-app, .demo-agent'
/** Where a space types or presses, so it is not a pause. */
const TYPING = 'input, textarea, select, button, a, [contenteditable]'

/** Toggles the clock while the run plays; the sign to show, or null. */
export function useTapToPause(clock: DemoClock, playing: boolean): 'paused' | 'resumed' | null {
  const [sign, setSign] = useState<'paused' | 'resumed' | null>(null)
  useEffect(() => {
    if (!playing) return
    let hide: ReturnType<typeof setTimeout> | undefined
    const toggle = () => {
      if (clock.paused()) clock.resume()
      else clock.pause()
      setSign(clock.paused() ? 'paused' : 'resumed')
      clearTimeout(hide)
      hide = setTimeout(() => setSign(null), SIGN_MS)
    }
    const onClick = (event: MouseEvent) => {
      const target = event.target
      if (!(target instanceof Element) || target.closest('.demo-stage') === null) return
      if (target.closest(PLAYED) === null) toggle()
    }
    // In the capture phase, ahead of the held stage, which swallows the keys inside it.
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== ' ' || event.repeat) return
      if (event.target instanceof Element && event.target.closest(TYPING) !== null) return
      event.preventDefault()
      event.stopPropagation()
      toggle()
    }
    document.addEventListener('click', onClick)
    document.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('click', onClick)
      document.removeEventListener('keydown', onKey, true)
      clearTimeout(hide)
    }
  }, [clock, playing])
  return sign
}

/** The pause or play sign in the middle of the window. */
export function TapSign({ sign }: { sign: 'paused' | 'resumed' | null }) {
  if (sign === null) return null
  return createPortal(
    <div className="demo-tap-sign" aria-hidden="true">
      {sign === 'paused' ? '⏸' : '▶'}
    </div>,
    document.body,
  )
}
