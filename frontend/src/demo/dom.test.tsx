import { useState } from 'react'
import { act, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { createDemoClock } from './clock.ts'
import { chooseFile, chooseOption, clickByRole, TAP_CLASS, seeText } from './dom.ts'

const tapSigns = () => document.getElementsByClassName(TAP_CLASS).length

const body = () => document.body

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

function Form({ onFile }: { onFile: (file: File | undefined) => void }) {
  const [category, setCategory] = useState('')
  return (
    <>
      <label>
        Category
        <select value={category} onChange={(e) => setCategory(e.target.value)}>
          <option value="">Not sure</option>
          <option value="shopping">Shopping</option>
        </select>
      </label>
      <p>Chose {category}</p>
      <label>
        Upload document
        <input type="file" onChange={(e) => onFile(e.target.files?.[0])} />
      </label>
    </>
  )
}

test('chooseOption marks the list, then chooses the value and React sees it', async () => {
  const clock = createDemoClock()
  render(<Form onFile={() => {}} />)

  const choosing = chooseOption(clock, body, 'Category', 'shopping', 500)
  await act(() => vi.advanceTimersByTimeAsync(0))
  expect(tapSigns()).toBe(1)
  await act(() => vi.advanceTimersByTimeAsync(500))
  await choosing

  expect(tapSigns()).toBe(0)
  expect(screen.getByLabelText('Category')).toHaveValue('shopping')
  expect(screen.getByText('Chose shopping')).toBeInTheDocument()
})

test('chooseOption rejects a value the list does not offer', async () => {
  const clock = createDemoClock()
  render(<Form onFile={() => {}} />)

  await expect(chooseOption(clock, body, 'Category', 'travel', 0)).rejects.toThrow('no travel')
})

test('chooseFile sets a file on the input under a label', async () => {
  const clock = createDemoClock()
  const seen = vi.fn()
  render(<Form onFile={seen} />)
  const file = new File(['demo'], 'manual.pdf')

  await chooseFile(clock, body, 'Upload document', file)

  expect(seen).toHaveBeenCalledWith(file)
})

test('clickByRole waits for a disabled control to be enabled', async () => {
  const clock = createDemoClock()
  const clicked = vi.fn()
  const button = document.createElement('button')
  button.textContent = 'Save'
  button.disabled = true
  button.addEventListener('click', clicked)
  document.body.append(button)

  const clicking = clickByRole(clock, body, 'button', 'Save', 0)
  await vi.advanceTimersByTimeAsync(200)
  expect(clicked).not.toHaveBeenCalled()
  button.disabled = false
  await vi.advanceTimersByTimeAsync(51)
  await clicking

  expect(clicked).toHaveBeenCalledTimes(1)
  button.remove()
})

test('clickByRole shows a tap sign for markMs, then drops it and clicks', async () => {
  const clock = createDemoClock()
  const clicked = vi.fn()
  const button = document.createElement('button')
  button.textContent = 'Save'
  button.addEventListener('click', clicked)
  document.body.append(button)

  const clicking = clickByRole(clock, body, 'button', 'Save', 1000)
  await vi.advanceTimersByTimeAsync(999)
  expect(tapSigns()).toBe(1)
  expect(clicked).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(1)
  await clicking

  expect(clicked).toHaveBeenCalledTimes(1)
  expect(tapSigns()).toBe(0)
  button.remove()
})

test('clickByRole rejects with the control name when it never appears within 10 s', async () => {
  const clock = createDemoClock()
  const clicking = expect(clickByRole(clock, body, 'button', 'Approve', 0)).rejects.toThrow(
    'button named "Approve"',
  )

  await vi.advanceTimersByTimeAsync(10_100)

  await clicking
})

test('seeText finds a text that contains the words', async () => {
  const clock = createDemoClock()
  render(<p>✓ Google Calendar connected</p>)

  await seeText(clock, body, 'Google Calendar connected')
})
