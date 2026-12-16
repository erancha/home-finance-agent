import { act, render, renderHook } from '@testing-library/react'
import { expect, test } from 'vitest'
import { createDemoClock } from './clock.ts'
import { useTapToPause } from './tapToPause.tsx'

/** The held stage: the app, where the player clicks, inside the area a visitor clicks. */
function stage() {
  const { container, unmount } = render(
    <div className="demo-stage">
      <p>around the app</p>
      <div className="demo-app">
        <button type="button">Start</button>
      </div>
    </div>,
  )
  const around = container.querySelector('p') as HTMLElement
  const control = container.querySelector('button') as HTMLElement
  return { around, control, unmount }
}

test('a click on the stage pauses the playing run, and another resumes it', () => {
  const clock = createDemoClock()
  const hook = renderHook(() => useTapToPause(clock, true))
  const { around, unmount } = stage()

  act(() => around.click())
  expect(clock.paused()).toBe(true)
  expect(hook.result.current).toBe('paused')
  act(() => around.click())
  expect(clock.paused()).toBe(false)
  expect(hook.result.current).toBe('resumed')
  hook.unmount()
  unmount()
})

test("the player's click on a control of the app is no pause", () => {
  const clock = createDemoClock()
  const hook = renderHook(() => useTapToPause(clock, true))
  const { control, unmount } = stage()

  act(() => control.click())
  expect(clock.paused()).toBe(false)
  hook.unmount()
  unmount()
})

test('the space bar toggles too, but presses a focused button instead', () => {
  const clock = createDemoClock()
  const hook = renderHook(() => useTapToPause(clock, true))
  const button = document.body.appendChild(document.createElement('button'))

  act(() => {
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }))
  })
  expect(clock.paused()).toBe(true)
  act(() => {
    button.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }))
  })
  expect(clock.paused()).toBe(true)
  hook.unmount()
  button.remove()
})

test('once the run has stopped, a click on the stage leaves the clock alone', () => {
  const clock = createDemoClock()
  const hook = renderHook(() => useTapToPause(clock, false))
  const { around, unmount } = stage()

  act(() => around.click())
  expect(clock.paused()).toBe(false)
  hook.unmount()
  unmount()
})
