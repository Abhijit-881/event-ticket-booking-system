import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Link, MemoryRouter, useLocation } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AuthProvider } from '../auth/AuthProvider'
import { useAuth, type AuthUser } from '../auth/auth-context'
import { accessToken, credentials, pending, profile, syntheticToken } from '../auth/auth-test-helpers'
import { eventFixture } from '../events/event-test-fixtures'
import { AppRoutes } from '../routes/AppRoutes'
import type { Booking } from './booking-types'

type HistoryBooking = Omit<Booking, 'userId' | 'updatedAt'> & {
  event: { id: string; name: string; venue: string; eventDate: string }
}

const origin = 'https://dashboard-api.example.invalid'
const now = '2050-05-01T14:00:00.000Z'
const event = { ...eventFixture('3cc05d95-b0ef-498e-80b0-edb6af4eb7c8'), name: 'Evening Concert' }
const record: HistoryBooking = {
  id: '1d6b5d0c-1a62-4011-9766-8d9c141ecba2',
  bookingCode: '72757b72-204c-4cac-82e8-db12d34b9e3a',
  eventId: event.id,
  event: { id: event.id, name: event.name, venue: event.venue, eventDate: event.eventDate },
  quantity: 2,
  ticketPrice: '0.10',
  totalAmount: '0.2',
  status: 'CONFIRMED',
  createdAt: '2049-04-03T16:25:00.000Z',
}
const matineeId = '1087681b-35ea-47de-b70a-8b48b46b8748'
const older: HistoryBooking = {
  ...record,
  id: '8d97eb87-51a3-458e-b464-0334d6b65896',
  bookingCode: 'e2009ef5-ab4c-4074-8a89-ef0aa092e131',
  eventId: matineeId,
  event: { ...record.event, id: matineeId, name: 'Saturday Matinee' },
  status: 'CANCELLED',
  createdAt: '2048-08-09T10:15:00.000Z',
}
const otherUser: AuthUser = {
  ...profile, id: 'f651911e-77a4-40bd-843c-ea64d79d2aeb',
  name: 'Second Reviewer', email: 'second@example.invalid', role: 'ADMIN',
}
const secondToken = syntheticToken(undefined, 'second-fixture')
const detailRoute = '/events/' + event.id
const historyPath = '/api/bookings/me'
const cancelPath = '/api/bookings/' + record.id + '/cancel'
const diagnostic = 'Synthetic private diagnostic'
const history = vi.fn<(request: Request) => Promise<Response>>()
const cancel = vi.fn<(request: Request) => Promise<Response>>()
const book = vi.fn<() => Promise<Response>>()
const requests: Request[] = []
const historySignals: (AbortSignal | undefined | null)[] = []

function mutationResponse(status: Booking['status']): Booking {
  return {
    id: record.id, bookingCode: record.bookingCode, eventId: record.eventId,
    quantity: record.quantity, ticketPrice: record.ticketPrice, totalAmount: record.totalAmount,
    status, userId: profile.id, createdAt: record.createdAt, updatedAt: now,
  }
}

beforeEach(() => {
  vi.setSystemTime(new Date(now))
  vi.stubEnv('VITE_API_BASE_URL', origin)
  requests.length = 0
  historySignals.length = 0
  history.mockReset().mockImplementation(async () => Response.json([record, older]))
  cancel.mockReset().mockRejectedValue(new Error('Unexpected cancellation'))
  book.mockReset().mockRejectedValue(new Error('Unexpected booking'))
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const sent = new Request(input, { ...init, signal: undefined })
    const url = new URL(sent.url)
    requests.push(sent)
    if (url.origin !== origin) throw new Error('Unexpected mocked origin')
    if (url.pathname === '/api/auth/login' && sent.method === 'POST') {
      const { email } = await sent.json()
      return Response.json(email === profile.email
        ? { ...profile, accessToken }
        : { ...otherUser, accessToken: secondToken })
    }
    if (url.pathname === historyPath && sent.method === 'GET') {
      historySignals.push(init?.signal)
      return history(sent)
    }
    if (url.pathname === cancelPath && sent.method === 'POST') return cancel(sent)
    if (url.pathname === '/api/events/' + event.id + '/book' && sent.method === 'POST') return book()
    if (url.pathname === '/api/v1/events/' + event.id && sent.method === 'GET') return Response.json(event)
    throw new Error('Unexpected mocked endpoint')
  })
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

function RouteFixture() {
  const { login } = useAuth()
  const { pathname } = useLocation()
  return (
    <>
      <button onClick={() => void login({ ...credentials, email: otherUser.email })}>Sign in as fixture second user</button>
      <Link to="/unauthorized">Leave the dashboard</Link>
      <Link to={detailRoute}>Open booking fixture event</Link>
      <Link to="/bookings">Return to the dashboard</Link>
      <output aria-label="Current path">{pathname}</output>
    </>
  )
}

function renderApp(path = '/bookings') {
  const user = userEvent.setup()
  const view = render(
    <MemoryRouter initialEntries={[path]}>
      <AuthProvider><RouteFixture /><AppRoutes /></AuthProvider>
    </MemoryRouter>,
  )
  return { user, ...view }
}

const main = () => within(screen.getByRole('main'))
const currentPath = () => screen.getByLabelText('Current path')
type User = ReturnType<typeof userEvent.setup>

async function signIn(user: User) {
  await user.type(await main().findByLabelText('Email'), credentials.email)
  await user.type(main().getByLabelText('Password'), credentials.password)
  await act(async () => fireEvent.click(main().getByRole('button', { name: 'Log in' })))
}

async function renderDashboard() {
  const view = renderApp()
  await signIn(view.user)
  expect(await main().findByRole('heading', { name: 'My bookings', level: 1 })).toBeVisible()
  return view
}

const card = (booking: HistoryBooking = record) =>
  within(main().getByRole('article', { name: new RegExp(booking.event.name, 'i') }))
const cancelButton = (booking: HistoryBooking = record) =>
  card(booking).getByRole('button', { name: /cancel booking/i })
const dialog = () => within(screen.getByRole('dialog', { name: /cancel booking/i }))
const confirmButton = () => dialog().getByRole('button', { name: /confirm cancellation|yes.*cancel|cancel booking/i })

async function askToCancel(user: User) {
  await main().findByRole('article', { name: /Evening Concert/i })
  await user.click(cancelButton())
  return confirmButton()
}

const writes = () => requests.filter((request) => request.method !== 'GET' && new URL(request.url).pathname !== '/api/auth/login')
const logout = () => screen.getByRole('button', { name: /log out/i })

describe('booking history and account information', () => {
  it('redirects an anonymous visitor to login before fetching history', async () => {
    renderApp()
    expect(await main().findByRole('heading', { name: 'Customer Login', level: 1 })).toBeVisible()
    expect(currentPath()).toHaveTextContent(/^\/login$/)
    expect(history).not.toHaveBeenCalled()
  })

  it('returns to My Bookings on login and loads the authenticated history array in server order', async () => {
    history.mockResolvedValueOnce(Response.json([{ ...older, createdAt: record.createdAt }, record]))
    await renderDashboard()

    expect(currentPath()).toHaveTextContent(/^\/bookings$/)
    expect(await main().findByRole('article', { name: /Saturday Matinee/i })).toBeVisible()
    expect(main().getAllByRole('article')).toEqual([
      main().getByRole('article', { name: /Saturday Matinee/i }),
      main().getByRole('article', { name: /Evening Concert/i }),
    ])
    expect(history).toHaveBeenCalledTimes(1)
    const sent = history.mock.calls[0][0]
    expect(sent.method).toBe('GET')
    expect(sent.url).toBe(origin + historyPath)
    expect(sent.headers.get('Authorization')).toBe('Bearer ' + accessToken)
    expect(sent.body).toBeNull()
    expect(card().getByText('Confirmed', { exact: true })).toBeVisible()
    expect(card(older).getByText('Cancelled', { exact: true })).toBeVisible()
  })

  it('shows context-derived account details in a read-only region without credentials or account requests', async () => {
    await renderDashboard()

    const account = within(main().getByRole('region', { name: /account/i }))
    for (const value of [profile.name, profile.email, profile.role]) {
      expect(account.getByText(value, { exact: false })).toBeVisible()
    }
    expect(account.queryByRole('textbox')).not.toBeInTheDocument()
    expect(main().queryByText(accessToken, { exact: false })).not.toBeInTheDocument()
    expect(main().queryByText(credentials.password, { exact: false })).not.toBeInTheDocument()
    expect(requests.filter((request) => request.method === 'GET').map((request) => new URL(request.url).pathname)).toEqual([historyPath])
  })

  it('renders booking snapshots, both UTC timestamps and a link to the real event details', async () => {
    const { user } = await renderDashboard()
    const booking = card()
    expect(booking.getByText(record.bookingCode, { exact: false })).toBeVisible()
    expect(booking.getByText(record.event.venue, { exact: false })).toBeVisible()
    expect(booking.getByText(/^2$|2 tickets/i)).toBeVisible()
    expect(booking.getByText(/0\.10/)).toBeVisible()
    expect(booking.getByText(/0\.20?/)).toBeVisible()
    const article = main().getByRole('article', { name: /Evening Concert/i })
    for (const timestamp of [record.event.eventDate, record.createdAt]) {
      const time = article.querySelector('time[datetime="' + timestamp + '"]')
      expect(time).toBeVisible()
      expect(time).toHaveTextContent(/UTC/i)
    }
    const link = booking.getByRole('link', { name: /view.*event|event details|evening concert/i })
    expect(link).toHaveAttribute('href', detailRoute)
    await user.click(link)
    expect(await main().findByRole('heading', { name: event.name, level: 1 })).toBeVisible()
  })

  it('shows loading until the history request completes, then offers event discovery for an empty array', async () => {
    const response = pending<Response>()
    history.mockReturnValueOnce(response.promise)
    await renderDashboard()

    expect(main().getByRole('status')).toHaveTextContent(/loading.*bookings/i)
    await act(async () => response.resolve(Response.json([])))
    expect(await main().findByText(/no bookings|haven.t booked/i)).toBeVisible()
    expect(main().getByRole('link', { name: /discover|browse|explore events/i })).toHaveAttribute('href', '/events')
    expect(main().queryByRole('article')).not.toBeInTheDocument()
  })

  it('retries a failed history read without exposing diagnostics or making mutations', async () => {
    history.mockResolvedValueOnce(Response.json({ message: diagnostic }, { status: 403 }))
    const { user } = await renderDashboard()

    expect(await main().findByRole('alert')).toHaveTextContent(/could not|unable|try again|permission/i)
    expect(main().queryByText(diagnostic, { exact: false })).not.toBeInTheDocument()
    expect(logout()).toBeVisible()
    await user.click(main().getByRole('button', { name: /try again|retry/i }))
    expect(await main().findByRole('article', { name: /Evening Concert/i })).toBeVisible()
    expect(history).toHaveBeenCalledTimes(2)
    expect(writes()).toHaveLength(0)
  })
})

describe('cancellation eligibility and confirmation', () => {
  it('offers cancellation for a confirmed future booking only', async () => {
    await renderDashboard()
    expect(cancelButton()).toBeEnabled()
    expect(card(older).queryByRole('button', { name: /cancel booking/i })).toBeNull()
  })

  it.each(['2050-05-01T13:59:59.999Z', now])(
    'does not offer cancellation when the event is at or before the start boundary (%s)',
    async (eventDate) => {
      history.mockResolvedValueOnce(Response.json([{ ...record, event: { ...record.event, eventDate } }]))
      await renderDashboard()
      expect(await card().findByText('Confirmed', { exact: true })).toBeVisible()
      const action = card().queryByRole('button', { name: /cancel booking/i })
      if (action) expect(action).toBeDisabled()
      expect(writes()).toHaveLength(0)
    },
  )

  it('rechecks the exact start instant after opening the dialog without reloading history', async () => {
    const start = '2050-05-01T14:00:00.001Z'
    history.mockResolvedValueOnce(Response.json([{ ...record, event: { ...record.event, eventDate: start } }]))
    const { user } = await renderDashboard()
    const button = await askToCancel(user)
    expect(button).toBeEnabled()

    vi.setSystemTime(new Date(start))
    const form = button.closest('form')
    await act(async () => {
      if (form) fireEvent.submit(form, { submitter: button })
      else fireEvent.click(button)
    })

    expect(history).toHaveBeenCalledTimes(1)
    expect(writes()).toHaveLength(0)
    expect(main().getByText(/already started|cancellation (?:is )?closed|no longer cancellable/i)).toBeVisible()
  })

  it('identifies the booking in an accessible dialog and restores focus after keyboard dismissal', async () => {
    const { user } = await renderDashboard()
    const trigger = cancelButton()
    trigger.focus()
    await user.keyboard('{Enter}')

    const modal = screen.getByRole('dialog', { name: /cancel booking/i })
    expect(modal).toHaveTextContent(new RegExp(record.event.name + '|' + record.bookingCode))
    const keep = dialog().getByRole('button', { name: /keep booking|go back|dismiss/i })
    expect(modal).toContainElement(document.activeElement as HTMLElement)
    if (document.activeElement !== keep) await user.tab()
    expect(keep).toHaveFocus()
    await user.keyboard('{Enter}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(trigger).toHaveFocus()
    expect(writes()).toHaveLength(0)
  })

  it('submits exactly one bodyless authorized POST, then keeps the cancelled and unaffected records visible', async () => {
    const response = pending<Response>()
    cancel.mockReturnValueOnce(response.promise)
    const { user } = await renderDashboard()
    const confirm = await askToCancel(user)

    await user.click(confirm)
    expect(confirm).toBeDisabled()
    expect(confirm).toHaveAttribute('aria-busy', 'true')
    await user.click(confirm)
    expect(cancel).toHaveBeenCalledTimes(1)
    const sent = cancel.mock.calls[0][0]
    expect(sent.url).toBe(origin + cancelPath)
    expect(sent.method).toBe('POST')
    expect(sent.headers.get('Authorization')).toBe('Bearer ' + accessToken)
    expect(sent.headers.get('Content-Type')).toBeNull()
    expect(sent.body).toBeNull()

    history.mockImplementation(async () => Response.json([{ ...record, status: 'CANCELLED' }, older]))
    await act(async () => response.resolve(Response.json(mutationResponse('CANCELLED'))))
    expect(await card().findByText('Cancelled', { exact: true })).toBeVisible()
    expect(card().getByText(record.bookingCode, { exact: false })).toBeVisible()
    expect(card(older).getByText(older.bookingCode, { exact: false })).toBeVisible()
    expect(card(older).getByText('Cancelled', { exact: true })).toBeVisible()
    expect(main().getByText(/booking (?:was )?(?:successfully )?cancelled|cancellation confirmed/i)).toBeVisible()
    expect(card().queryByRole('button', { name: /cancel booking/i })).toBeNull()
    expect(writes()).toHaveLength(1)
  })
})

describe('cancellation errors and safe recovery', () => {
  it.each([
    [403, /permission|forbidden|not allowed/i],
    [404, /not found|no longer available|unavailable/i],
    [429, /too many|try again later/i],
    [500, /could not confirm|uncertain|refresh.*history/i],
  ] as const)('handles cancellation HTTP %i safely without retrying or logging out', async (status, message) => {
    cancel.mockResolvedValueOnce(Response.json({ message: diagnostic }, { status }))
    const { user } = await renderDashboard()
    const confirm = await askToCancel(user)
    await user.click(confirm)

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent(message)
    expect(alert).not.toHaveTextContent(diagnostic)
    expect(logout()).toBeVisible()
    if (status === 500) expect(alert).toHaveTextContent(/refresh.*history/i)
    expect(writes()).toHaveLength(1)
  })

  it.each(['history', 'cancellation'] as const)('invalidates an expired session when %s returns 401', async (operation) => {
    const error = Response.json({ message: diagnostic }, { status: 401 })
    if (operation === 'history') {
      history.mockResolvedValueOnce(error)
      const { user } = renderApp()
      await signIn(user)
      await waitFor(() => expect(history).toHaveBeenCalledTimes(1))
    } else {
      cancel.mockResolvedValueOnce(error)
      const { user } = await renderDashboard()
      await user.click(await askToCancel(user))
      expect(writes()).toHaveLength(1)
    }

    expect(await main().findByRole('heading', { name: 'Customer Login', level: 1 })).toBeVisible()
    expect(screen.queryByRole('button', { name: /log out/i })).not.toBeInTheDocument()
    expect(main().queryByText(record.bookingCode, { exact: false })).not.toBeInTheDocument()
    expect(screen.queryByText(diagnostic, { exact: false })).not.toBeInTheDocument()
  })

  it('reloads the authoritative history after a cancellation conflict', async () => {
    cancel.mockResolvedValueOnce(Response.json({ message: diagnostic }, { status: 409 }))
    const { user } = await renderDashboard()
    history.mockResolvedValueOnce(Response.json([{ ...record, status: 'CANCELLED' }, older]))

    await user.click(await askToCancel(user))

    expect(await card().findByText('Cancelled', { exact: true })).toBeVisible()
    expect(await screen.findByRole('alert')).toHaveTextContent(/already cancelled|already started|changed|conflict/i)
    expect(screen.queryByText(diagnostic, { exact: false })).not.toBeInTheDocument()
    expect(history).toHaveBeenCalledTimes(2)
    expect(writes()).toHaveLength(1)
  })

  it.each([false, true])('guides an uncertain cancellation toward a history refresh (aborted: %s)', async (aborted) => {
    const failure = aborted ? new DOMException('Cancelled', 'AbortError') : new TypeError(diagnostic)
    cancel.mockRejectedValueOnce(failure)
    const { user } = await renderDashboard()
    await user.click(await askToCancel(user))

    const feedback = await screen.findByText(/refresh.*(?:booking )?history.*(?:before|to|and)/i)
    expect(feedback).toBeVisible()
    expect(screen.queryByText(/network error|could not reach|synthetic private diagnostic/i)).not.toBeInTheDocument()
    expect(card().getByText('Confirmed', { exact: true })).toBeVisible()
    expect(writes()).toHaveLength(1)
  })

  it('preserves a server-confirmed cancellation when the next history read fails', async () => {
    cancel.mockResolvedValueOnce(Response.json(mutationResponse('CANCELLED')))
    const { user } = await renderDashboard()
    history.mockRejectedValueOnce(new TypeError(diagnostic))
    const confirm = await askToCancel(user)
    await act(async () => fireEvent.click(confirm))
    expect(await card().findByText('Cancelled', { exact: true })).toBeVisible()
    if (history.mock.calls.length === 1) {
      await user.click(main().getByRole('button', { name: /refresh.*(?:bookings|history)/i }))
    }

    expect(await main().findByText(/(?:could not|unable to).*(?:refresh|load).*bookings|history.*unavailable/i)).toBeVisible()
    expect(card().getByText('Cancelled', { exact: true })).toBeVisible()
    expect(main().getByText(/booking (?:was )?(?:successfully )?cancelled|cancellation confirmed/i)).toBeVisible()
    expect(main().queryByText(/cancellation failed|could not cancel/i)).not.toBeInTheDocument()
    expect(history).toHaveBeenCalledTimes(2)
    expect(writes()).toHaveLength(1)
  })
})

describe('history request and session isolation', () => {
  it('ignores an unmounted history request when a newer visit already shows different results', async () => {
    const oldResponse = pending<Response>()
    history.mockReturnValueOnce(oldResponse.promise).mockResolvedValueOnce(Response.json([older]))
    const { user } = await renderDashboard()
    await waitFor(() => expect(history).toHaveBeenCalledTimes(1))
    expect(historySignals[0]?.aborted).toBe(false)

    await user.click(screen.getByRole('link', { name: 'Leave the dashboard' }))
    expect(await main().findByRole('heading', { name: 'Access denied', level: 1 })).toBeVisible()
    expect(historySignals[0]?.aborted).toBe(true)
    await user.click(screen.getByRole('link', { name: 'Return to the dashboard' }))
    expect(await main().findByRole('article', { name: /Saturday Matinee/i })).toBeVisible()
    await act(async () => oldResponse.resolve(Response.json([record])))

    expect(card(older).getByText(older.bookingCode, { exact: false })).toBeVisible()
    expect(main().queryByText(record.bookingCode, { exact: false })).not.toBeInTheDocument()
    expect(writes()).toHaveLength(0)
  })

  it('keeps a successful cancellation when an earlier history response arrives with confirmed status', async () => {
    const oldResponse = pending<Response>()
    history.mockReturnValueOnce(oldResponse.promise)
      .mockResolvedValueOnce(Response.json([record, older]))
    const { user } = await renderDashboard()
    await waitFor(() => expect(history).toHaveBeenCalledTimes(1))
    await user.click(screen.getByRole('link', { name: 'Leave the dashboard' }))
    await user.click(screen.getByRole('link', { name: 'Return to the dashboard' }))
    expect(await main().findByRole('article', { name: /Evening Concert/i })).toBeVisible()

    cancel.mockResolvedValueOnce(Response.json(mutationResponse('CANCELLED')))
    history.mockImplementation(async () => Response.json([{ ...record, status: 'CANCELLED' }, older]))
    await user.click(await askToCancel(user))
    expect(await card().findByText('Cancelled', { exact: true })).toBeVisible()
    await act(async () => oldResponse.resolve(Response.json([record, older])))

    expect(card().getByText('Cancelled', { exact: true })).toBeVisible()
    expect(card().queryByText('Confirmed', { exact: true })).not.toBeInTheDocument()
    expect(writes()).toHaveLength(1)
  })

  it('clears displayed history on logout and ignores a late history response from the old session', async () => {
    const oldResponse = pending<Response>()
    const { user } = await renderDashboard()
    expect(await main().findByRole('article', { name: /Evening Concert/i })).toBeVisible()

    history.mockReturnValueOnce(oldResponse.promise).mockResolvedValueOnce(Response.json([older]))
    await user.click(screen.getByRole('link', { name: 'Leave the dashboard' }))
    await user.click(screen.getByRole('link', { name: 'Return to the dashboard' }))
    await waitFor(() => expect(history).toHaveBeenCalledTimes(2))
    await user.click(logout())
    expect(await main().findByRole('heading', { name: 'Customer Login', level: 1 })).toBeVisible()
    expect(main().queryByText(record.bookingCode, { exact: false })).not.toBeInTheDocument()
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Sign in as fixture second user' })))
    await user.click(screen.getByRole('link', { name: 'Return to the dashboard' }))
    expect(await main().findByRole('article', { name: /Saturday Matinee/i })).toBeVisible()
    expect(history.mock.calls[2][0].headers.get('Authorization')).toBe('Bearer ' + secondToken)
    await act(async () => oldResponse.resolve(Response.json([record])))

    expect(main().queryByText(record.bookingCode, { exact: false })).not.toBeInTheDocument()
    expect(card(older).getByText(older.bookingCode, { exact: false })).toBeVisible()
  })

  it('ignores a cancellation response after entering a newer authenticated session', async () => {
    const oldResponse = pending<Response>()
    cancel.mockReturnValueOnce(oldResponse.promise)
    const { user } = await renderDashboard()
    await user.click(await askToCancel(user))
    expect(cancel).toHaveBeenCalledTimes(1)
    await user.click(logout())
    expect(await main().findByRole('heading', { name: 'Customer Login', level: 1 })).toBeVisible()

    history.mockResolvedValueOnce(Response.json([older]))
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Sign in as fixture second user' })))
    await user.click(screen.getByRole('link', { name: 'Return to the dashboard' }))
    expect(await main().findByRole('article', { name: /Saturday Matinee/i })).toBeVisible()
    await act(async () => oldResponse.resolve(Response.json(mutationResponse('CANCELLED'))))

    expect(main().queryByText(record.bookingCode, { exact: false })).not.toBeInTheDocument()
    expect(main().queryByText(/booking (?:was )?(?:successfully )?cancelled|cancellation confirmed/i)).not.toBeInTheDocument()
    expect(history).toHaveBeenCalledTimes(2)
    expect(writes()).toHaveLength(1)
  })
})

describe('purchase flow links to actual history', () => {
  it.each(['confirmed booking', 'uncertain booking'] as const)('opens My Bookings after a %s', async (outcome) => {
    if (outcome === 'confirmed booking') {
      book.mockResolvedValueOnce(Response.json({ ...mutationResponse('CONFIRMED'), quantity: 1, totalAmount: '0.1' }, { status: 201 }))
    } else {
      book.mockRejectedValueOnce(new TypeError(diagnostic))
    }
    const { user } = renderApp('/bookings')
    await signIn(user)
    await act(async () => {
      fireEvent.click(screen.getByRole('link', { name: 'Open booking fixture event' }))
    })
    await user.click(await main().findByRole('button', { name: 'Book tickets' }))
    const link = await main().findByRole('link', { name: /my bookings/i })
    const earlierReads = history.mock.calls.length
    await user.click(link)

    expect(currentPath()).toHaveTextContent(/^\/bookings$/)
    expect(await card().findByText(record.bookingCode, { exact: false })).toBeVisible()
    expect(history).toHaveBeenCalledTimes(earlierReads + 1)
    expect(book).toHaveBeenCalledTimes(1)
    expect(cancel).not.toHaveBeenCalled()
  })
})

describe('cancellation reconciliation regressions', () => {
  it('keeps an uncertain cancellation blocked until a history refresh succeeds', async () => {
    cancel.mockRejectedValueOnce(new TypeError(diagnostic))
    const { user } = await renderDashboard()
    await user.click(await askToCancel(user))

    await screen.findByText(/could not confirm cancellation/i)
    expect(cancelButton()).toBeDisabled()
    const refresh = main().getByRole('button', { name: 'Refresh history' })

    history.mockRejectedValueOnce(new TypeError(diagnostic))
    await user.click(refresh)
    expect(await main().findByText('Could not refresh bookings.')).toBeVisible()
    expect(cancelButton()).toBeDisabled()
    expect(writes()).toHaveLength(1)

    await user.click(refresh)
    await waitFor(() => expect(cancelButton()).toBeEnabled())
    expect(card().getByText('Confirmed', { exact: true })).toBeVisible()
    expect(history).toHaveBeenCalledTimes(3)
    expect(writes()).toHaveLength(1)
  })

  it('keeps a confirmed cancellation after a stale history read in the same dashboard', async () => {
    cancel.mockResolvedValueOnce(Response.json(mutationResponse('CANCELLED')))
    const { user } = await renderDashboard()
    await user.click(await askToCancel(user))
    expect(await card().findByText('Cancelled', { exact: true })).toBeVisible()

    const refresh = pending<Response>()
    history.mockReturnValueOnce(refresh.promise)
    await user.click(main().getByRole('button', { name: 'Refresh history' }))
    expect(await main().findByText(/loading bookings/i)).toBeVisible()
    await act(async () => refresh.resolve(Response.json([record, older])))
    await waitFor(() => expect(main().queryByText(/loading bookings/i)).not.toBeInTheDocument())

    expect(card().getByText('Cancelled', { exact: true })).toBeVisible()
    expect(card().queryByRole('button', { name: /cancel booking/i })).not.toBeInTheDocument()
    expect(card(older).getByText(older.bookingCode, { exact: false })).toBeVisible()
    expect(history).toHaveBeenCalledTimes(2)
    expect(writes()).toHaveLength(1)
  })
})
