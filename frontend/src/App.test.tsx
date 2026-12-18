import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { t } from 'i18next'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as auth from './api/auth.ts'
import { ApiException, NetworkError, SIGNED_OUT_EVENT } from './api/client.ts'
import type { User } from './api/types.ts'
import { App } from './App.tsx'
import { DEMO_SECONDS, DEMO_URL } from './features/landing/Landing.tsx'
import { FakeGoogleIdentity } from './test/fakeGoogle.ts'

vi.mock('./api/auth.ts')
vi.mock('./features/review/ReviewPage.tsx', () => ({
  ReviewPage: () => <p>the review page</p>,
}))

const dana: User = { id: '1001', email: 'dana@example.com', name: 'Dana' }
const notSignedIn = new ApiException(401, 'sign in to continue')

beforeEach(() => {
  vi.mocked(auth.getAuthConfig).mockResolvedValue({ clientId: 'hfm-test-client' })
  vi.mocked(auth.signIn).mockResolvedValue(dana)
  vi.mocked(auth.signOut).mockResolvedValue(undefined)
  window.history.replaceState(null, '', '/?month=2026-09')
})
afterEach(() => {
  vi.resetAllMocks()
  window.history.replaceState(null, '', '/')
})

describe('App', () => {
  it('shows the review page to a person the server knows', async () => {
    vi.mocked(auth.me).mockResolvedValue(dana)
    render(<App />)
    expect(await screen.findByText('the review page')).toBeInTheDocument()
  })

  it('heads the signed-in page with the app name and a menu holding the person, language and sign-out', async () => {
    vi.mocked(auth.me).mockResolvedValue(dana)
    const user = userEvent.setup()
    const { container } = render(<App />)
    await screen.findByText('the review page')

    const header = container.querySelector('header.app-header') as HTMLElement
    expect(within(header).getByText(t('app.title'))).toHaveClass('app-name')
    const menuButton = within(header).getByRole('button', { name: 'Dana' })
    expect(menuButton.querySelector('.avatar')).toHaveTextContent('D')
    expect(menuButton).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('group', { name: t('language.label') })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: t('session.signOut') })).not.toBeInTheDocument()

    await user.click(menuButton)
    expect(menuButton).toHaveAttribute('aria-expanded', 'true')
    const menu = container.querySelector('#app-menu') as HTMLElement
    expect(within(menu).getByText('Dana')).toHaveClass('menu-user-name')
    expect(within(menu).getByText('dana@example.com')).toHaveClass('menu-user-email')
    expect(within(menu).getByRole('group', { name: t('language.label') })).toHaveTextContent('ENעב')
    expect(within(menu).getByRole('button', { name: t('session.signOut') })).toBeInTheDocument()

    await user.keyboard('{Escape}')
    expect(container.querySelector('#app-menu')).toBeNull()
    await user.click(menuButton)
    await user.click(screen.getByText('the review page'))
    expect(container.querySelector('#app-menu')).toBeNull()
  })

  it("offers Google's button to a stranger and signs them in with its credential", async () => {
    vi.mocked(auth.me).mockRejectedValue(notSignedIn)
    const user = userEvent.setup()
    render(<App />)

    const button = await screen.findByRole('button', { name: 'Sign in with Google' })
    expect(screen.queryByText('the review page')).not.toBeInTheDocument()
    expect((window.google?.accounts.id as FakeGoogleIdentity).clientIds).toEqual(['hfm-test-client'])

    await user.click(button)
    expect(auth.signIn).toHaveBeenCalledExactlyOnceWith(FakeGoogleIdentity.credential)
    expect(await screen.findByText('the review page')).toBeInTheDocument()
    expect(window.location.search).toBe('?month=2026-09')
  })

  it("lays Google's button over the landing card's shared sign-in button", async () => {
    vi.mocked(auth.me).mockRejectedValue(notSignedIn)
    const { container } = render(<App />)

    const google = await screen.findByRole('button', { name: 'Sign in with Google' })
    const area = container.querySelector('main.landing > .landing-card > .sign-in') as HTMLElement
    const shared = area.querySelector(':scope > button.sign-in-button') as HTMLElement
    expect(shared).toHaveTextContent(`G${t('signIn.button')}`)
    // The shared button only shows; Google's own button, laid over it, takes the click.
    expect(shared).toHaveAttribute('aria-hidden', 'true')
    expect(shared).toHaveAttribute('tabindex', '-1')
    expect(google.closest('.sign-in-google')?.previousElementSibling).toBe(shared)
  })

  it('heads the signed-out card with the icon, the product name and the tagline', async () => {
    vi.mocked(auth.me).mockRejectedValue(notSignedIn)
    const { container } = render(<App />)

    const heading = await screen.findByRole('heading', { level: 1, name: t('app.title') })
    expect(heading.querySelector('img.app-icon')).toHaveAttribute('src', '/favicon.svg')
    expect(screen.getByText(t('landing.tagline'))).toHaveClass('app-tagline')
    // Of the card, only the demo link and the sign-in button flash.
    expect(screen.getByText(t('landing.tagline'))).not.toHaveClass('landing-flash')
    expect(screen.getByRole('button', { name: t('landing.more') })).not.toHaveClass('landing-flash')
    // The build makes no stamp, so no line names the build.
    expect(container.querySelector('.app-version')).toBeNull()
    expect(container.querySelectorAll('.landing-pitch')).toHaveLength(1)
    expect(container.querySelectorAll('.landing-steps > li')).toHaveLength(3)
    expect(container.querySelectorAll('.landing-steps > li')[2]).toHaveTextContent(
      /^קראו את הסיכום: עוגה של ההוצאות לפי קטגוריה/,
    )
  })

  it('adds the details under the pitch from the More toggle', async () => {
    vi.mocked(auth.me).mockRejectedValue(notSignedIn)
    const user = userEvent.setup()
    const { container } = render(<App />)

    const more = await screen.findByRole('button', { name: t('landing.more') })
    expect(more).toHaveAttribute('aria-expanded', 'false')
    expect(container.querySelector('.landing-card > .landing-details')).toBeNull()
    await user.click(more)

    const less = screen.getByRole('button', { name: t('landing.less') })
    expect(less).toHaveAttribute('aria-expanded', 'true')
    const details = container.querySelector('.landing-card > .landing-details') as HTMLElement
    expect(details.nextElementSibling).toBe(less)
    expect(within(details).getByText(/מנוחשים/)).toBeInTheDocument()
  })

  it('opening the sign-in explanation folds the details back', async () => {
    vi.mocked(auth.me).mockRejectedValue(notSignedIn)
    render(<App />)
    const more = await screen.findByRole('button', { name: t('landing.more') })
    fireEvent.click(more)
    fireEvent.click(document.querySelector('.sign-in-why') as HTMLElement)
    expect(document.querySelector('.landing-card > .landing-details')).toBeNull()
    expect(more).toHaveAttribute('aria-expanded', 'false')
  })

  it("marks a browser's first visit on the landing page, so the demo link flashes first", async () => {
    vi.mocked(auth.me).mockRejectedValue(notSignedIn)
    const { container } = render(<App />)
    await screen.findByRole('heading', { level: 1 })

    expect(container.querySelector('main.landing')).toHaveClass('landing-first-visit')
  })

  it('links the demo inside the card, at the end of the why-sign-in line', async () => {
    vi.mocked(auth.me).mockRejectedValue(notSignedIn)
    const { container } = render(<App />)
    await screen.findByRole('heading', { level: 1 })

    const demo = container.querySelector('.landing-card .sign-in-why-row > a') as HTMLElement
    expect(demo).toHaveAccessibleName(t('landing.demo'))
    expect(demo).toHaveClass('demo-link', 'landing-flash')
    expect(demo).toHaveAttribute('title', t('landing.demoHint', { seconds: DEMO_SECONDS }))
    expect(demo.getAttribute('title')).toContain('\n')
    expect(demo).toHaveAttribute('href', 'https://erancha.github.io/home-finance-agent/demo.html')
    expect(demo).toHaveAttribute('target', '_blank')
  })

  it('links under the card to the WhatsApp invite and the source', async () => {
    vi.mocked(auth.me).mockRejectedValue(notSignedIn)
    const { container } = render(<App />)
    await screen.findByRole('heading', { level: 1 })

    const footer = container.querySelector('main.landing > footer.landing-links') as HTMLElement
    const [invite, source, ...rest] = within(footer).getAllByRole('link')
    expect(rest).toHaveLength(0)
    expect(invite).toHaveAccessibleName(t('landing.inviteLink'))
    expect(invite.querySelector('.link-mark')).toHaveTextContent('💬')
    expect(invite).toHaveAttribute('target', '_blank')
    expect(invite).toHaveAttribute('rel', 'noreferrer')
    const url = new URL(invite.getAttribute('href') as string)
    expect(`${url.origin}${url.pathname}`).toBe('https://wa.me/')
    const paragraphs = (url.searchParams.get('text') as string).split('\n\n')
    expect(paragraphs[0]).toMatch(/^היי! 👋 קיבלתי המלצה על סוכן הכספים הביתי/)
    // Each address sits right under the line that leads into it, in a paragraph of its own.
    expect(paragraphs.slice(-2)).toEqual([
      `${t('landing.inviteSite')}\n${window.location.origin}`,
      `${t('landing.inviteDemo')}\n${DEMO_URL}`,
    ])
    expect(source).toHaveAccessibleName(t('landing.sourceLink'))
    expect(source).toHaveAttribute('href', 'https://github.com/erancha/home-finance-agent')
    expect(source).toHaveAttribute('target', '_blank')
    expect(source).toHaveAttribute('rel', 'noreferrer')
  })

  it('shows why a sign-in was refused', async () => {
    vi.mocked(auth.me).mockRejectedValue(notSignedIn)
    vi.mocked(auth.signIn).mockRejectedValue(new ApiException(401, { code: 'sign-in-expired', params: {}, message: 'expired' }))
    const user = userEvent.setup()
    render(<App />)

    await user.click(await screen.findByRole('button', { name: 'Sign in with Google' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(t('errors.sign-in-expired'))
  })

  it('signs out on request and drops to the button', async () => {
    vi.mocked(auth.me).mockResolvedValue(dana)
    const user = userEvent.setup()
    render(<App />)

    await user.click(await screen.findByRole('button', { name: 'Dana' }))
    await user.click(screen.getByRole('button', { name: t('session.signOut') }))
    expect(auth.signOut).toHaveBeenCalledOnce()
    expect(await screen.findByRole('button', { name: 'Sign in with Google' })).toBeInTheDocument()
  })

  it('drops to the button when any request answers 401, keeping the month in the URL', async () => {
    vi.mocked(auth.me).mockResolvedValue(dana)
    render(<App />)
    await screen.findByText('the review page')

    act(() => window.dispatchEvent(new Event(SIGNED_OUT_EVENT)))

    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Sign in with Google' })).toBeInTheDocument(),
    )
    expect(window.location.search).toBe('?month=2026-09')
  })

  it('reports a server that cannot say who is signed in', async () => {
    vi.mocked(auth.me).mockRejectedValue(
      new NetworkError('/api/auth/me', new TypeError('Failed to fetch')),
    )
    render(<App />)
    expect(await screen.findByRole('alert')).toHaveTextContent(
      t('app.sessionCheckFailed', { message: t('errors.network') }),
    )
    expect(screen.queryByRole('button', { name: 'Sign in with Google' })).not.toBeInTheDocument()
  })
})
