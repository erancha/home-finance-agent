import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as api from '../../api/reviews.ts'
import { ApiException } from '../../api/client.ts'
import { i18n, type Language } from '../../i18n/index.ts'
import { useReportInLanguage } from './useReportInLanguage.ts'

vi.mock('../../api/reviews.ts')

const HEBREW = 'דוח החודש'
const ENGLISH = 'The month in review'

interface Props {
  streamed: string | null
  startLanguage: Language | null
  completed: boolean
}

function mount(initial: Props) {
  return renderHook(
    ({ streamed, startLanguage, completed }: Props) =>
      useReportInLanguage('r1', streamed, startLanguage, completed),
    { initialProps: initial },
  )
}

async function switchTo(language: Language) {
  await act(() => i18n.changeLanguage(language))
}

/** A fetch whose answer the test releases when it chooses. */
function deferred() {
  let resolve: (text: string) => void = () => {
    throw new Error('the promise was never created')
  }
  const promise = new Promise<string>((r) => {
    resolve = r
  })
  return { promise, resolve }
}

beforeEach(async () => {
  await i18n.changeLanguage('he')
  vi.mocked(api.fetchReport).mockImplementation((_id, language) =>
    Promise.resolve(language === 'en' ? ENGLISH : HEBREW),
  )
})
afterEach(() => vi.resetAllMocks())

describe('useReportInLanguage', () => {
  it('shows the streamed report in the start language without a request', () => {
    const { result } = mount({ streamed: HEBREW, startLanguage: 'he', completed: true })
    expect(result.current).toEqual({ text: HEBREW, translating: false, error: null })
    expect(api.fetchReport).not.toHaveBeenCalled()
  })

  it('switch during writing', async () => {
    const { result, rerender } = mount({ streamed: null, startLanguage: 'he', completed: false })
    await switchTo('en')
    expect(api.fetchReport).not.toHaveBeenCalled()

    rerender({ streamed: HEBREW, startLanguage: 'he', completed: false })
    // The server translates only a completed review's report.
    expect(api.fetchReport).not.toHaveBeenCalled()
    expect(result.current).toEqual({ text: null, translating: true, error: null })

    rerender({ streamed: HEBREW, startLanguage: 'he', completed: true })
    await waitFor(() => expect(result.current.text).toBe(ENGLISH))
    expect(api.fetchReport).toHaveBeenCalledExactlyOnceWith('r1', 'en')
  })

  it('switch back reuses', async () => {
    const { result } = mount({ streamed: HEBREW, startLanguage: 'he', completed: true })
    await switchTo('en')
    await waitFor(() => expect(result.current.text).toBe(ENGLISH))
    await switchTo('he')
    expect(result.current.text).toBe(HEBREW)
    await switchTo('en')
    expect(result.current).toEqual({ text: ENGLISH, translating: false, error: null })
    expect(api.fetchReport).toHaveBeenCalledExactlyOnceWith('r1', 'en')
  })

  it('stale translation ignored', async () => {
    const english = deferred()
    vi.mocked(api.fetchReport).mockReturnValue(english.promise)
    const { result } = mount({ streamed: HEBREW, startLanguage: 'he', completed: true })
    await switchTo('en')
    expect(result.current).toEqual({ text: null, translating: true, error: null })
    await switchTo('he')
    await act(async () => english.resolve(ENGLISH))
    expect(result.current).toEqual({ text: HEBREW, translating: false, error: null })

    // The late answer is kept, and a switch while it was in flight asked nothing more.
    await switchTo('en')
    expect(result.current.text).toBe(ENGLISH)
    expect(api.fetchReport).toHaveBeenCalledExactlyOnceWith('r1', 'en')
  })

  it('asks once while a request for the same language is in flight', async () => {
    const english = deferred()
    vi.mocked(api.fetchReport).mockReturnValue(english.promise)
    const { result } = mount({ streamed: HEBREW, startLanguage: 'he', completed: true })
    await switchTo('en')
    await switchTo('he')
    await switchTo('en')
    await act(async () => english.resolve(ENGLISH))
    expect(result.current.text).toBe(ENGLISH)
    expect(api.fetchReport).toHaveBeenCalledOnce()
  })

  it('reload in other language', async () => {
    await switchTo('en')
    const { result } = mount({ streamed: HEBREW, startLanguage: null, completed: true })
    // The replayed text may be in either language, so nothing shows until the server answers.
    expect(result.current).toEqual({ text: null, translating: true, error: null })
    await waitFor(() => expect(result.current.text).toBe(ENGLISH))
    expect(api.fetchReport).toHaveBeenCalledExactlyOnceWith('r1', 'en')
  })

  it('asks again for a report rewritten by a recategorize', async () => {
    const { result, rerender } = mount({ streamed: HEBREW, startLanguage: 'he', completed: true })
    await switchTo('en')
    await waitFor(() => expect(result.current.text).toBe(ENGLISH))

    vi.mocked(api.fetchReport).mockResolvedValue('Rewritten')
    rerender({ streamed: 'נכתב מחדש', startLanguage: 'he', completed: true })
    await waitFor(() => expect(result.current.text).toBe('Rewritten'))
    expect(api.fetchReport).toHaveBeenCalledTimes(2)
  })

  it('reports a failed translation for its language only', async () => {
    const failure = new ApiException(500, { code: 'internal-error', params: {}, message: 'x' })
    vi.mocked(api.fetchReport).mockRejectedValue(failure)
    const { result } = mount({ streamed: HEBREW, startLanguage: 'he', completed: true })
    await switchTo('en')
    await waitFor(() => expect(result.current.error).toBe(failure))
    expect(result.current).toEqual({ text: null, translating: false, error: failure })
    await switchTo('he')
    expect(result.current).toEqual({ text: HEBREW, translating: false, error: null })
  })
})
