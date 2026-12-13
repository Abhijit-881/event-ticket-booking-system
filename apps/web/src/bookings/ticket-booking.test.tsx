import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Link, MemoryRouter, useLocation } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AuthProvider } from '../auth/AuthProvider'
import { useAuth } from '../auth/auth-context'
import { accessToken, credentials, pending, profile, syntheticToken } from '../auth/auth-test-helpers'
import { eventFixture } from '../events/event-test-fixtures'
import type { TicketEvent } from '../events/event-types'
import { AppRoutes } from '../routes/AppRoutes'

const origin = 'https://booking-api.example.invalid'
const now = '2050-05-01T14:00:00.000Z'
const event = eventFixture('3cc05d95-b0ef-498e-80b0-edb6af4eb7c8')
const otherEvent = eventFixture('1087681b-35ea-47de-b70a-8b48b46b8748')
const booking = {
  id: '1d6b5d0c-1a62-4011-9766-8d9c141ecba2',
  bookingCode: '72757b72-204c-4cac-82e8-db12d34b9e3a',
  userId: profile.id,
  eventId: event.id,
  quantity: 2,
  ticketPrice: '21.37',
  totalAmount: '42.74',
  status: 'CONFIRMED',
  createdAt: now,
  updatedAt: now,
}
const otherToken = syntheticToken(undefined, 'other-fixture')
const diagnostics = 'Synthetic private diagnostic'
const detailPath = (id = event.id) => '/api/v1/events/' + id
const detailRoute = (id = event.id) => '/events/' + id
const bookPath = '/api/events/' + event.id + '/book'
const details = vi.fn<(id: string) => Promise<Response>>()
const mutate = vi.fn<(request: Request) => Promise<Response>>()
const requests: Request[] = []

beforeEach(() => {
  vi.setSystemTime(new Date(now))
  vi.stubEnv('VITE_API_BASE_URL', origin)
  requests.length = 0
  details.mockReset()
  mutate.mockReset()
  details.mockImplementation(async (id) => {
    if (id === event.id) return Response.json(event)
    if (id === otherEvent.id) return Response.json(otherEvent)
    throw new Error('Unexpected event fixture')
  })
  mutate.mockRejectedValue(new Error('Unexpected booking submission'))
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    // Reconstruct the request without mixing jsdom and Node AbortSignal types.
    const sent = new Request(input, { ...init, signal: undefined })
    const url = new URL(sent.url)
    requests.push(sent)
    if (url.origin !== origin) throw new Error('Unexpected mocked origin')
    if (url.pathname === '/api/auth/login' && sent.method === 'POST') {
      const { email } = await sent.json()
      return email === profile.email
        ? Response.json({ ...profile, accessToken })
        : Response.json({ ...profile, id: '2b084042-f227-4fee-a098-e3c4d8225fe7', email, accessToken: otherToken })
    }
    if (sent.method === 'GET' && url.pathname.startsWith('/api/v1/events/')) {
      return details(url.pathname.slice('/api/v1/events/'.length))
    }
    if (sent.method === 'POST' && url.pathname === bookPath) return mutate(sent)
    throw new Error('Unexpected mocked endpoint')
  })
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

function Fixtures() {
  const { login } = useAuth()
  const { pathname } = useLocation()
  return (
    <>
      <button onClick={() => void login(credentials)}>Seed first session</button>
      <button onClick={() => void login({ ...credentials, email: 'other@example.invalid' })}>Seed second session</button>
      <Link to={detailRoute(otherEvent.id)}>Open the other event</Link>
      <Link to={detailRoute()}>Return to the original event</Link>
      <output aria-label="Current path">{pathname}</output>
    </>
  )
}

async function renderBooking({ signedIn = true, record = event }: { signedIn?: boolean; record?: TicketEvent } = {}) {
  details.mockResolvedValueOnce(Response.json(record))
  const user = userEvent.setup()
  const view = render(
    <MemoryRouter initialEntries={[detailRoute()]}>
      <AuthProvider><Fixtures /><AppRoutes /></AuthProvider>
    </MemoryRouter>,
  )
  if (signedIn) {
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Seed first session' })))
  }
  expect(await screen.findByRole('heading', { level: 1, name: record.name })).toBeVisible()
  return { user, ...view }
}

const main = () => within(screen.getByRole('main'))
const quantity = () => main().getByLabelText(/ticket quantity|number of tickets|^tickets$/i)
const bookButton = () => main().getByRole('button', { name: /book tickets|confirm booking/i })
const currentPath = () => screen.getByLabelText('Current path')
const fetchesForEvent = () => requests.filter((sent) => sent.method === 'GET' && new URL(sent.url).pathname === detailPath())
const bookingPosts = () => requests.filter((sent) => sent.method === 'POST' && new URL(sent.url).pathname.endsWith('/book'))
const isBlocked = () => {
  const button = main().queryByRole('button', { name: /book tickets|confirm booking/i })
  if (button) expect(button).toBeDisabled()
  expect(bookingPosts()).toHaveLength(0)
}

async function select(value: string, user: ReturnType<typeof userEvent.setup>) {
  const input = quantity()
  await user.clear(input)
  if (value) await user.type(input, value)
}

function confirm(success = booking) {
  expect(main().getByText(/booking (confirmed|successful)|tickets (booked|confirmed)/i)).toBeVisible()
  expect(main().getByText(new RegExp(success.bookingCode))).toBeVisible()
  expect(main().getByText(new RegExp(success.totalAmount.replace('.', '\\.')))).toBeVisible()
  expect(main().getByText(new RegExp(success.quantity + '\\s+tickets|tickets\\s*:?\\s*' + success.quantity, 'i'))).toBeVisible()
  expect(main().getByRole('link', { name: /my bookings/i })).toHaveAttribute('href', '/bookings')
}

describe('quantity and eligibility', () => {
  it('shows the available seats and defaults to one ticket with exact decimal totals', async () => {
    const { user } = await renderBooking({ record: { ...event, ticketPrice: '0.10' } })

    expect(main().getByRole('heading', { name: /book tickets/i })).toBeVisible()
    expect(main().getAllByText(/7 seats available/i).length).toBeGreaterThan(0)
    expect(quantity()).toHaveDisplayValue('1')
    expect(main().getByText(/total.*0\.10/i)).toBeVisible()
    await select('3', user)
    expect(main().getByText(/total.*0\.30/i)).toBeVisible()
    await select('2', user)
    expect(main().getByText(/total.*0\.20/i)).toBeVisible()
  })

  it('shows a zero total for a free event at more than one ticket', async () => {
    const { user } = await renderBooking({ record: { ...event, ticketPrice: '0.00' } })
    await select('2', user)
    expect(main().getByText(/total.*(?:0\.00|free)/i)).toBeVisible()
    expect(bookButton()).toBeEnabled()
  })

  it.each([
    ['zero', '0', 7],
    ['negative', '-1', 7],
    ['fractional', '1.5', 7],
    ['empty', '', 7],
    ['nonnumeric', 'abc', 7],
    ['more than the available seats', '8', 7],
    ['above the PostgreSQL integer limit', '2147483648', 2147483647],
  ])('rejects a %s ticket quantity before sending a request', async (_, value, capacity) => {
    const { user } = await renderBooking({ record: { ...event, totalSeats: capacity, availableSeats: capacity } })
    await select(value, user)
    const form = quantity().closest('form')
    expect(form).not.toBeNull()
    if (form) fireEvent.submit(form)

    expect(bookingPosts()).toHaveLength(0)
    expect(main().queryByText(/booking confirmed/i)).not.toBeInTheDocument()
  })

  it('lets an anonymous visitor read details without a token', async () => {
    await renderBooking({ signedIn: false })
    expect(fetchesForEvent()).toHaveLength(1)
    expect(fetchesForEvent()[0].headers.get('Authorization')).toBeNull()
    expect(main().getByText(event.description ?? '')).toBeVisible()
    isBlocked()
  })

  it('prompts an anonymous visitor to sign in and returns them to the same event', async () => {
    const { user } = await renderBooking({ signedIn: false })
    const link = main().getByRole('link', { name: /(?:log|sign) in.*(?:book|tickets)/i })
    expect(new URL(link.getAttribute('href') ?? '', 'https://frontend.example.invalid').pathname).toBe('/login')
    await user.click(link)
    await user.type(main().getByLabelText(/email/i), credentials.email)
    await user.type(main().getByLabelText(/password/i), credentials.password)
    await act(async () => fireEvent.click(main().getByRole('button', { name: 'Log in' })))

    expect(currentPath()).toHaveTextContent(detailRoute())
    expect(await main().findByRole('heading', { name: event.name, level: 1 })).toBeVisible()
    expect(quantity()).toHaveDisplayValue('1')
    expect(bookingPosts()).toHaveLength(0)
  })

  it.each([
    [{ ...event, availableSeats: 0 }, /sold out/i],
    [{ ...event, eventDate: '2050-05-01T13:59:59.999Z' }, /past event|already started/i],
    [{ ...event, eventDate: now }, /past event|already started/i],
  ] as const)('prevents bookings for an unavailable event %#', async (record, status) => {
    await renderBooking({ record })
    expect(main().getByText(status)).toBeVisible()
    isBlocked()
  })

  it('rechecks eligibility at the exact start time without reloading the already-open page', async () => {
    const start = '2050-05-01T14:00:00.001Z'
    await renderBooking({ record: { ...event, eventDate: start } })
    expect(bookButton()).toBeEnabled()
    const form = quantity().closest('form')
    expect(form).not.toBeNull()

    vi.setSystemTime(new Date(start))
    if (form) await act(async () => fireEvent.submit(form))

    expect(fetchesForEvent()).toHaveLength(1)
    expect(bookingPosts()).toHaveLength(0)
    expect(main().getByText(/started|no longer bookable|past event/i)).toBeVisible()
  })
})

describe('booking request and inventory refresh', () => {
  it('posts only the selected quantity with the current bearer token, blocks duplicate submits, and confirms the server total', async () => {
    const response = pending<Response>()
    mutate.mockReturnValueOnce(response.promise)
    const { user } = await renderBooking()
    details.mockResolvedValueOnce(Response.json({ ...event, availableSeats: 5 }))
    await select('2', user)

    const button = bookButton()
    await user.click(button)
    expect(button).toBeDisabled()
    expect(button).toHaveAttribute('aria-busy', 'true')
    await user.click(button)
    expect(bookingPosts()).toHaveLength(1)
    const sent = bookingPosts()[0]
    expect(sent.url).toBe(origin + bookPath)
    expect(sent.headers.get('Authorization')).toBe('Bearer ' + accessToken)
    expect(await sent.clone().json()).toEqual({ tickets: 2 })

    await act(async () => response.resolve(Response.json(booking, { status: 201 })))
    confirm()
    await waitFor(() => expect(main().getAllByText(/5 seats available/i).length).toBeGreaterThan(0))
    expect(fetchesForEvent()).toHaveLength(2)
    expect(bookingPosts()).toHaveLength(1)
    await select('6', user)
    const form = quantity().closest('form')
    expect(form).not.toBeNull()
    if (form) fireEvent.submit(form)
    expect(bookingPosts()).toHaveLength(1)
  })

  it('disables further purchase when the post-booking refresh reports sold out', async () => {
    mutate.mockResolvedValueOnce(Response.json(booking, { status: 201 }))
    const { user } = await renderBooking({ record: { ...event, availableSeats: 2 } })
    details.mockResolvedValueOnce(Response.json({ ...event, availableSeats: 0 }))
    await select('2', user)
    await act(async () => fireEvent.click(bookButton()))

    confirm()
    expect(await main().findByText(/sold out/i)).toBeVisible()
    const button = main().queryByRole('button', { name: /book tickets|confirm booking/i })
    if (button) expect(button).toBeDisabled()
    expect(fetchesForEvent()).toHaveLength(2)
    expect(bookingPosts()).toHaveLength(1)
  })

  it('keeps the successful confirmation if refreshing inventory fails', async () => {
    mutate.mockResolvedValueOnce(Response.json(booking, { status: 201 }))
    const { user } = await renderBooking()
    details.mockResolvedValueOnce(Response.json({ message: diagnostics }, { status: 500 }))
    await select('2', user)
    await act(async () => fireEvent.click(bookButton()))

    confirm()
    expect(await main().findByText(/could not (?:refresh|update)|availability.*(?:unavailable|could not)/i)).toBeVisible()
    expect(main().queryByText(/booking failed|could not book|synthetic private diagnostic/i)).not.toBeInTheDocument()
    expect(fetchesForEvent()).toHaveLength(2)
    expect(bookingPosts()).toHaveLength(1)
  })

  it('refreshes changed availability after a conflict and keeps an older refresh from overwriting new inventory', async () => {
    const older = pending<Response>()
    mutate.mockResolvedValueOnce(Response.json({ message: diagnostics }, { status: 409 }))
    const { user } = await renderBooking()
    details.mockReturnValueOnce(older.promise)
    await select('2', user)
    await act(async () => fireEvent.click(bookButton()))
    expect(fetchesForEvent()).toHaveLength(2)
    expect(main().getByRole('alert')).toHaveTextContent(/availability|seats|started|conflict/i)
    expect(main().queryByText(diagnostics)).not.toBeInTheDocument()

    await act(async () => fireEvent.click(screen.getByRole('link', { name: 'Open the other event' })))
    expect(await main().findByRole('heading', { name: otherEvent.name, level: 1 })).toBeVisible()
    details.mockResolvedValueOnce(Response.json({ ...event, availableSeats: 1 }))
    await act(async () => fireEvent.click(screen.getByRole('link', { name: 'Return to the original event' })))
    expect(await main().findByRole('heading', { name: event.name, level: 1 })).toBeVisible()
    await act(async () => older.resolve(Response.json({ ...event, availableSeats: 6 })))

    expect(main().getAllByText(/1 seat(?:s)? available/i).length).toBeGreaterThan(0)
    expect(main().queryByText(/6 seats available/i)).not.toBeInTheDocument()
    expect(fetchesForEvent()).toHaveLength(3)
    expect(bookingPosts()).toHaveLength(1)
  })
})

describe('booking failure and stale response handling', () => {
  it.each([
    [400, /invalid|quantity|check.*tickets/i],
    [403, /forbidden|not allowed|permission/i],
    [404, /not found|no longer (?:exists|available)/i],
    [429, /too many|try again later/i],
    [500, /could not|unable|try again|check my bookings/i],
  ] as const)('handles HTTP %i with safe feedback and one mutation attempt', async (status, message) => {
    mutate.mockResolvedValueOnce(Response.json({ message: diagnostics }, { status }))
    await renderBooking()

    await act(async () => fireEvent.click(bookButton()))

    expect(main().getByRole('alert')).toHaveTextContent(message)
    expect(main().queryByText(diagnostics)).not.toBeInTheDocument()
    expect(main().queryByText(new RegExp(booking.bookingCode))).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /log out/i })).toBeVisible()
    expect(bookingPosts()).toHaveLength(1)
  })

  it('clears only the expired session on HTTP 401 and leaves the user a sign-in path', async () => {
    mutate.mockResolvedValueOnce(Response.json({ message: diagnostics }, { status: 401 }))
    await renderBooking()

    await act(async () => fireEvent.click(bookButton()))

    expect(screen.queryByRole('button', { name: /log out/i })).not.toBeInTheDocument()
    if (currentPath().textContent === '/login') {
      expect(main().getByRole('heading', { name: 'Customer Login', level: 1 })).toBeVisible()
    } else {
      expect(currentPath()).toHaveTextContent(detailRoute())
      expect(main().getByRole('link', { name: /(?:log|sign) in.*(?:book|tickets)/i })).toBeVisible()
    }
    expect(main().queryByText(diagnostics)).not.toBeInTheDocument()
    expect(bookingPosts()).toHaveLength(1)
  })

  it('treats a network failure as an uncertain booking outcome and does not automatically retry', async () => {
    mutate.mockRejectedValueOnce(new TypeError(diagnostics))
    await renderBooking()

    await act(async () => fireEvent.click(bookButton()))

    expect(main().getByRole('alert')).toHaveTextContent(/could not (?:confirm|verify)|may have|check.*bookings/i)
    expect(main().getByRole('link', { name: /my bookings/i })).toHaveAttribute('href', '/bookings')
    expect(main().queryByText(/no booking (?:was|has been)|synthetic private diagnostic/i)).not.toBeInTheDocument()
    expect(bookingPosts()).toHaveLength(1)
  })

  it('does not show a misleading network error or confirmation for a cancelled submission', async () => {
    const response = pending<Response>()
    mutate.mockReturnValueOnce(response.promise)
    const { user } = await renderBooking()

    await user.click(bookButton())
    await act(async () => response.reject(new DOMException('Cancelled', 'AbortError')))

    expect(main().queryByText(/could not reach|network (?:error|failure)|booking confirmed/i)).not.toBeInTheDocument()
    expect(bookButton()).not.toHaveAttribute('aria-busy', 'true')
    expect(bookingPosts()).toHaveLength(1)
  })

  it('ignores a late booking response after navigating to a different event', async () => {
    const response = pending<Response>()
    mutate.mockReturnValueOnce(response.promise)
    const { user } = await renderBooking()
    await select('2', user)
    await user.click(bookButton())
    expect(bookingPosts()).toHaveLength(1)

    await act(async () => fireEvent.click(screen.getByRole('link', { name: 'Open the other event' })))
    expect(await main().findByRole('heading', { name: otherEvent.name, level: 1 })).toBeVisible()
    await act(async () => response.resolve(Response.json(booking, { status: 201 })))

    expect(currentPath()).toHaveTextContent(detailRoute(otherEvent.id))
    expect(main().queryByText(new RegExp(booking.bookingCode))).not.toBeInTheDocument()
    expect(bookingPosts()).toHaveLength(1)
  })

  it('ignores a late booking confirmation after a different user signs in on the same event', async () => {
    const response = pending<Response>()
    mutate.mockReturnValueOnce(response.promise)
    const { user } = await renderBooking()
    await select('2', user)
    await user.click(bookButton())
    expect(bookingPosts()).toHaveLength(1)

    await act(async () => fireEvent.click(screen.getByRole('button', { name: /log out/i })))
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Seed second session' })))
    details.mockResolvedValueOnce(Response.json(event))
    await act(async () => fireEvent.click(screen.getByRole('link', { name: 'Return to the original event' })))
    expect(await main().findByRole('heading', { name: event.name, level: 1 })).toBeVisible()
    await act(async () => response.resolve(Response.json(booking, { status: 201 })))

    expect(currentPath()).toHaveTextContent(detailRoute())
    expect(main().getByRole('heading', { name: event.name, level: 1 })).toBeVisible()
    expect(main().queryByText(new RegExp(booking.bookingCode))).not.toBeInTheDocument()
    expect(bookingPosts()).toHaveLength(1)
  })
})

describe('booking boundary regressions', () => {
  it('preserves every cent at the maximum supported ticket price and quantity', async () => {
    const limit = 2_147_483_647
    const { user } = await renderBooking({
      record: { ...event, ticketPrice: '9999999999.99', totalSeats: limit, availableSeats: limit },
    })

    await select(String(limit), user)

    expect(main().getByText(/estimated total:\s*21474836469978525163\.53/i)).toBeVisible()
    expect(bookButton()).toBeEnabled()
    expect(bookingPosts()).toHaveLength(0)
  })

  it('blocks another submission from the same form after an uncertain outcome', async () => {
    mutate.mockRejectedValueOnce(new TypeError(diagnostics))
    await renderBooking()
    await act(async () => fireEvent.click(bookButton()))

    expect(main().getByRole('alert')).toHaveTextContent(/check my bookings/i)
    expect(bookButton()).toBeDisabled()
    const form = quantity().closest('form')
    if (!form) throw new Error('Expected a booking form')
    await act(async () => fireEvent.submit(form))
    expect(bookingPosts()).toHaveLength(1)
  })

  it('retries a failed inventory read without resubmitting the confirmed booking', async () => {
    mutate.mockResolvedValueOnce(Response.json(booking, { status: 201 }))
    const { user } = await renderBooking()
    details.mockRejectedValueOnce(new TypeError(diagnostics))
      .mockResolvedValueOnce(Response.json({ ...event, availableSeats: 5 }))
    await select('2', user)
    await act(async () => fireEvent.click(bookButton()))

    const retry = await main().findByRole('button', { name: /refresh availability/i })
    expect(bookButton()).toBeDisabled()
    await user.click(retry)
    await waitFor(() => expect(main().getAllByText(/5 seats available/i).length).toBeGreaterThan(0))

    confirm()
    expect(bookButton()).toBeEnabled()
    expect(fetchesForEvent()).toHaveLength(3)
    expect(bookingPosts()).toHaveLength(1)
  })
})
