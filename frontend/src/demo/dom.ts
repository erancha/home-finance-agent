/**
 * Finds the real page's controls and acts on them the way a person would, waiting on the demo
 * clock for a control to appear.
 *
 * Building blocks: clickByRole, chooseOption, chooseFile and seeText, each of which polls the page
 * every 50 ms of demo time and rejects, naming what it looked for, after 10 s of it, which is
 * longer than any step of the run takes. Each scrolls what it finds into the device's view.
 */
import { queryAllByLabelText, queryAllByRole, queryAllByText } from '@testing-library/dom'
import type { ByRoleMatcher } from '@testing-library/dom'
import type { DemoClock } from './clock.ts'

const POLL_MS = 50
const GIVE_UP_MS = 10_000

/** The element a lookup searches, read again on every poll, since the app may move. */
type Root = () => HTMLElement

async function found<T>(clock: DemoClock, what: string, look: () => T | undefined): Promise<T> {
  for (let waited = 0; ; waited += POLL_MS) {
    const hit = look()
    if (hit !== undefined) return hit
    if (waited >= GIVE_UP_MS) {
      throw new Error(`The page has shown no ${what} within ${GIVE_UP_MS} ms of demo time`)
    }
    await clock.wait(POLL_MS)
  }
}

/**
 * Scrolls the element into the device's view, as a person scrolls to what they act on, so the
 * viewer sees every step: a device's screen is shorter than the page it shows.
 */
function bringIntoView(element: Element): void {
  element.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
}

/** The class of the tap sign demo.css draws on the control about to be acted on. */
export const TAP_CLASS = 'demo-tap'

/**
 * Brings the element into view and shows a tap sign on its middle for markMs, the way a screen
 * recording marks a tap, so the viewer sees what is about to be acted on. The sign's animation
 * lasts those markMs at the clock's rate, so the tap lands as the sign closes in. The sign lies
 * over the page rather than on the element, since a select or a file input draws no decoration of
 * its own, and it follows the element's middle every frame while the smooth scroll moves it.
 */
async function pointAt(clock: DemoClock, element: Element, markMs: number): Promise<void> {
  bringIntoView(element)
  const sign = document.createElement('div')
  sign.className = TAP_CLASS
  sign.setAttribute('aria-hidden', 'true')
  sign.style.animationDuration = `${markMs / clock.rate()}ms`
  document.body.append(sign)
  const follow = () => {
    if (!sign.isConnected) return
    const box = element.getBoundingClientRect()
    sign.style.left = `${box.left + box.width / 2}px`
    sign.style.top = `${box.top + box.height / 2}px`
    requestAnimationFrame(follow)
  }
  follow()
  try {
    await clock.wait(markMs)
  } finally {
    sign.remove()
  }
}

/**
 * Marks the enabled control of that role and name with a tap sign for markMs, then clicks it. The
 * control is looked up again only when the app has replaced or disabled it meanwhile, since a
 * lookup by role reads the whole page.
 */
export async function clickByRole(
  clock: DemoClock,
  root: Root,
  role: ByRoleMatcher,
  name: string,
  markMs: number,
): Promise<void> {
  const what = `${String(role)} named "${name}"`
  const look = () =>
    queryAllByRole(root(), role, { name }).find((candidate) => !candidate.matches(':disabled'))
  const control = await found(clock, what, look)
  await pointAt(clock, control, markMs)
  const usable = control.isConnected && !control.matches(':disabled')
  ;(usable ? control : await found(clock, what, look)).click()
}

/**
 * Marks the enabled select of that label with a tap sign for markMs, then chooses the option of
 * that value, as a person picking from the list would.
 */
export async function chooseOption(
  clock: DemoClock,
  root: Root,
  label: string,
  value: string,
  markMs: number,
): Promise<void> {
  const select = await found(clock, `list labelled "${label}"`, () =>
    queryAllByLabelText<HTMLSelectElement>(root(), label).find(
      (candidate) => !candidate.matches(':disabled'),
    ),
  )
  if (![...select.options].some((option) => option.value === value)) {
    throw new Error(`The list labelled "${label}" offers no ${value}`)
  }
  await pointAt(clock, select, markMs)
  const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set
  if (setter === undefined) throw new Error('The browser exposes no value setter')
  setter.call(select, value)
  select.dispatchEvent(new Event('change', { bubbles: true }))
}

/** Picks the file in the file input of that label. */
export async function chooseFile(
  clock: DemoClock,
  root: Root,
  label: string,
  file: File,
): Promise<void> {
  const input = await found(clock, `file input labelled "${label}"`, () =>
    queryAllByLabelText<HTMLInputElement>(root(), label).find(
      (candidate) => !candidate.matches(':disabled'),
    ),
  )
  Object.defineProperty(input, 'files', { value: [file], configurable: true })
  input.dispatchEvent(new Event('change', { bubbles: true }))
}

/** Waits until some element's text contains the text. */
export async function seeText(clock: DemoClock, root: Root, text: string): Promise<void> {
  const element = await found(clock, `text "${text}"`, () =>
    queryAllByText(root(), text, { exact: false })[0],
  )
  bringIntoView(element)
}
