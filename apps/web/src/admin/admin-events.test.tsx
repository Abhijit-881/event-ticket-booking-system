import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { Link, MemoryRouter, useLocation } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AuthProvider } from '../auth/AuthProvider'
import { useAuth, type AuthUser } from '../auth/auth-context'
import { accessToken, credentials, pending, profile, syntheticToken } from '../auth/auth-test-helpers'
import { eventFixture } from '../events/event-test-fixtures'
import type { TicketEvent } from '../events/event-types'
import { AppRoutes } from '../routes/AppRoutes'

const origin = 'https://admin-api.example.invalid'
const event = { ...eventFixture('3cc05d95-b0ef-498e-80b0-edb6af4eb7c8'), name: 'Evening Concert' }
const other = { ...eventFixture('1087681b-35ea-47de-b70a-8b48b46b8748'), name: 'Matinee' }
const editRoute = '/admin/events/' + event.id + '/edit'
const eventApi = '/api/events/' + event.id
const detailApi = '/api/v1/events/' + event.id
const diagnostic = 'Synthetic private diagnostic'
const events = vi.fn<(sent: Request) => Promise<Response>>()
const details = vi.fn<(sent: Request) => Promise<Response>>()
const mutate = vi.fn<(sent: Request) => Promise<Response>>()
const reads: Request[] = []
const signals: (AbortSignal | null | undefined)[] = []

function page(data = [event], current = 1, total = data.length) {
  return Response.json({ data, meta: { page: current, limit: 20, total, totalPages: Math.ceil(total / 20) } })
}

beforeEach(() => {
  vi.setSystemTime(new Date('2050-05-01T12:00:00Z'))
  vi.stubEnv('VITE_API_BASE_URL', origin)
  reads.length = 0
  signals.length = 0
  events.mockReset().mockImplementation(async () => page())
  details.mockReset().mockImplementation(async () => Response.json(event))
  mutate.mockReset().mockRejectedValue(new Error('Unexpected admin mutation'))
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const sent = new Request(input, { ...init, signal: undefined })
    const url = new URL(sent.url)
    if (url.origin !== origin) throw new Error('Unexpected mocked origin')
    if (url.pathname === '/api/auth/login' && sent.method === 'POST') {
      const { email } = await sent.json()
      const role = email === profile.email ? 'ADMIN' : 'USER'
      return Response.json({
        ...profile, email, role, accessToken: role === 'ADMIN' ? accessToken : syntheticToken(undefined, 'customer-fixture'),
      })
    }
    if (sent.method === 'GET') {
      reads.push(sent)
      signals.push(init?.signal)
      if (url.pathname === '/api/events' || url.pathname === '/api/events/search') return events(sent)
      if (url.pathname === detailApi) return details(sent)
    }
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(sent.method)) return mutate(sent)
    throw new Error('Unexpected mocked admin endpoint')
  })
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

function FixtureNavigation() {
  const { login } = useAuth()
  const { pathname } = useLocation()
  return <>
    <button onClick={() => void login(credentials)}>Seed administrator</button>
    <button onClick={() => void login({ ...credentials, email: 'user@example.invalid' })}>Seed regular user</button>
    <Link to="/unauthorized">Leave admin</Link>
    <Link to="/admin">Return to admin</Link>
    <output aria-label="Current path">{pathname}</output>
  </>
}

type User = ReturnType<typeof userEvent.setup>
const main = () => within(screen.getByRole('main'))
const currentPath = () => screen.getByLabelText('Current path')

async function renderAdmin(path = '/admin', role: AuthUser['role'] | null = 'ADMIN') {
  const user = userEvent.setup()
  if (role) return renderSignedInRoute(path, user, role)
  return { user, ...render(<MemoryRouter initialEntries={[path]}>
    <AuthProvider><FixtureNavigation /><AppRoutes /></AuthProvider>
  </MemoryRouter>) }
}

function SeededRoute({ path, role }: { path: string; role: AuthUser['role'] }) {
  const { login } = useAuth()
  const [ready, setReady] = useState(false)
  if (!ready) {
    return <button onClick={async () => {
      await login(role === 'ADMIN' ? credentials : { ...credentials, email: 'user@example.invalid' })
      setReady(true)
    }}>Start fixture session</button>
  }
  return <MemoryRouter initialEntries={[path]}><FixtureNavigation /><AppRoutes /></MemoryRouter>
}

async function renderSignedInRoute(path: string, user: User, role: AuthUser['role'] = 'ADMIN') {
  const view = render(<AuthProvider><SeededRoute path={path} role={role} /></AuthProvider>)
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Start fixture session' })))
  return { user, ...view }
}

const card = (record = event) => within(main().getByRole('article', { name: record.name }))
const findCard = () => main().findByRole('article', { name: event.name })
const action = (name: RegExp) => card().getByRole('button', { name })
const modal = (name: RegExp) => within(screen.getByRole('dialog', { name }))
const adminLink = () => screen.queryByRole('navigation', { name: 'Primary navigation' })?.querySelector('a[href="/admin"]') ?? null
const logout = () => screen.getByRole('button', { name: /log out/i })
const body = (index = 0) => mutate.mock.calls[index][0].clone().json()

function expectMutation(method: string, path: string, index = 0) {
  const sent = mutate.mock.calls[index][0]
  expect(sent.url).toBe(origin + path)
  expect(sent.method).toBe(method)
  expect(sent.headers.get('Authorization')).toBe('Bearer ' + accessToken)
  return sent
}

const fieldLabels = {
  eventCode: /event code/i, name: /^(event )?name$/i, description: /description/i,
  venue: /venue/i, category: /category/i, eventDate: /event date/i,
  ticketPrice: /ticket price/i, totalSeats: /total seats/i,
}
type FormValues = Record<keyof typeof fieldLabels, string>
const values: FormValues = {
  eventCode: 'CONCERT-NEW', name: 'New Concert', description: '', venue: 'Town Hall',
  category: 'Music', eventDate: '2090-05-02T14:00:00.000Z', ticketPrice: '0', totalSeats: '12',
}
const field = (key: keyof FormValues) => main().getByLabelText(fieldLabels[key])

function fill(formValues: Partial<FormValues>) {
  for (const [name, value] of Object.entries(formValues)) {
    const input = field(name as keyof FormValues)
    if (name !== 'eventDate' || !Number.isFinite(Date.parse(value))) {
      fireEvent.change(input, { target: { value } })
      continue
    }
    const local = new Date(Date.parse(value) + (5 * 60 + 30) * 60_000).toISOString()
    const hour = Number(local.slice(11, 13))
    fireEvent.change(input, { target: { value: local.slice(0, 10) } })
    fireEvent.change(main().getByLabelText('Hours'), { target: { value: String(hour % 12 || 12).padStart(2, '0') } })
    fireEvent.change(main().getByLabelText('Minutes'), { target: { value: local.slice(14, 16) } })
    fireEvent.change(main().getByLabelText('AM/PM'), { target: { value: hour < 12 ? 'AM' : 'PM' } })
  }
}

async function submitForm(key: keyof FormValues = 'name') {
  const form = field(key).closest('form')
  if (!form) throw new Error('Expected event form')
  await act(async () => fireEvent.submit(form))
}

function expectInstant(value: unknown, instant: string) {
  expect(value).toMatch(/(?:Z|[+-]\d{2}:\d{2})$/)
  expect(new Date(String(value)).toISOString()).toBe(instant)
}

describe('administrator access and upcoming event dashboard', () => {
  it('redirects anonymous visitors to sign-in without making admin requests', async () => {
    await renderAdmin('/admin', null)
    expect(await main().findByRole('heading', { name: 'Admin Login' })).toBeVisible()
    expect(adminLink()).toBeNull()
    expect(reads).toHaveLength(0)
    expect(mutate).not.toHaveBeenCalled()
  })

  it.each(['/admin', '/admin/events/new', editRoute])('denies a regular USER access to %s', async (path) => {
    await renderAdmin(path, 'USER')
    expect(await main().findByRole('heading', { name: 'Access denied' })).toBeVisible()
    expect(currentPath()).toHaveTextContent(/^\/unauthorized$/)
    expect(adminLink()).toBeNull()
    expect(reads).toHaveLength(0)
    expect(mutate).not.toHaveBeenCalled()
  })

  it('shows admin navigation only with admin access and removes it on logout', async () => {
    const { user } = await renderAdmin()
    expect(main().getByRole('heading', { name: 'Admin dashboard' })).toBeVisible()
    expect(adminLink()).toHaveAttribute('href', '/admin')
    await user.click(logout())
    expect(await main().findByRole('heading', { name: 'Admin Login' })).toBeVisible()
    expect(adminLink()).toBeNull()
    expect(mutate).not.toHaveBeenCalled()
  })

  it('lists upcoming events with their management actions and navigates to create', async () => {
    const { user } = await renderAdmin()
    await findCard()
    const sent = events.mock.calls[0][0]
    expect(sent.method).toBe('GET')
    expect(new URL(sent.url).pathname).toBe('/api/events')
    expect(sent.headers.get('Authorization')).toBe('Bearer ' + accessToken)
    expect(card().getByRole('link', { name: /edit/i })).toHaveAttribute('href', editRoute)
    expect(action(/delete/i)).toBeEnabled()
    expect(action(/add seats/i)).toBeEnabled()
    await user.click(main().getByRole('link', { name: /create event/i }))
    expect(currentPath()).toHaveTextContent(/^\/admin\/events\/new$/)
    expect(main().getByRole('heading', { name: 'Create event' })).toBeVisible()
  })

  it('uses the backend page metadata and navigates in both directions', async () => {
    events.mockResolvedValueOnce(page([event], 1, 21)).mockResolvedValueOnce(page([other], 2, 21))
    const { user } = await renderAdmin()
    await findCard()
    expect(main().getByRole('button', { name: /previous/i })).toBeDisabled()
    await user.click(main().getByRole('button', { name: /next/i }))
    expect(await main().findByRole('article', { name: other.name })).toBeVisible()
    expect(main().getByText(/page 2 of 2/i)).toBeVisible()
    expect(main().getByRole('button', { name: /next/i })).toBeDisabled()
    await user.click(main().getByRole('button', { name: /previous/i }))
    await findCard()
    expect(events.mock.calls.map(([r]) => new URL(r.url).searchParams.get('page'))).toEqual(['1', '2', '1'])
  })

  it.each([
    [20, [event]],
    [0, []],
  ] as const)('recovers from page two when a refresh reports %i remaining events', async (total, remaining) => {
    const recovered = pending<Response>()
    events.mockResolvedValueOnce(page([event], 1, 21))
      .mockResolvedValueOnce(page([other], 2, 21))
      .mockResolvedValueOnce(page([], 2, total))
      .mockReturnValueOnce(recovered.promise)
    const { user } = await renderAdmin()
    await findCard()
    await user.click(main().getByRole('button', { name: 'Next' }))
    expect(await main().findByRole('article', { name: other.name })).toBeVisible()
    await user.click(main().getByRole('button', { name: 'Refresh events' }))

    await waitFor(() => expect(events.mock.calls.map(([request]) => new URL(request.url).searchParams.get('page')))
      .toEqual(['1', '2', '2', '1']))
    expect(main().getByText(/loading upcoming events/i)).toBeVisible()
    expect(main().queryByText('No upcoming events')).not.toBeInTheDocument()
    await act(async () => recovered.resolve(page([...remaining], 1, total)))

    if (total) {
      expect(await findCard()).toBeVisible()
      expect(main().getByText('Page 1 of 1')).toBeVisible()
    } else {
      expect(await main().findByText('No upcoming events')).toBeVisible()
      expect(main().queryByRole('navigation', { name: 'Event pagination' })).not.toBeInTheDocument()
    }
    expect(events).toHaveBeenCalledTimes(4)
    expect(mutate).not.toHaveBeenCalled()
  })

  it('shows a loading state and then an empty state when no upcoming events exist', async () => {
    const result = pending<Response>()
    events.mockReturnValueOnce(result.promise)
    await renderAdmin()
    expect(main().getByRole('status')).toHaveTextContent(/loading.*events/i)
    await act(async () => result.resolve(page([])))
    expect(await main().findByText(/no (upcoming )?events/i)).toBeVisible()
    expect(main().queryByRole('article')).toBeNull()
  })

  it('retries a failed listing without exposing diagnostics or sending mutations', async () => {
    events.mockResolvedValueOnce(Response.json({ message: diagnostic }, { status: 500 }))
    const { user } = await renderAdmin()
    expect(await main().findByRole('alert')).toHaveTextContent(/could not|unable|try again/i)
    expect(main().queryByText(diagnostic)).toBeNull()
    await user.click(main().getByRole('button', { name: /retry|try again/i }))
    await findCard()
    expect(events).toHaveBeenCalledTimes(2)
    expect(mutate).not.toHaveBeenCalled()
  })
})

describe('create and edit event', () => {
  it.each([
    ['required code', { eventCode: '' }],
    ['required name', { name: '' }],
    ['required venue', { venue: '' }],
    ['required category', { category: '' }],
    ['blank name', { name: '   ' }],
    ['missing date', { eventDate: '' }],
    ['invalid date', { eventDate: 'not a date' }],
    ['past date', { eventDate: '2049-05-02T14:00:00Z' }],
    ['missing price', { ticketPrice: '' }],
    ['negative price', { ticketPrice: '-1' }],
    ['nonfinite price', { ticketPrice: 'Infinity' }],
    ['price precision', { ticketPrice: '1.001' }],
    ['price limit', { ticketPrice: '10000000000' }],
    ['missing capacity', { totalSeats: '' }],
    ['zero capacity', { totalSeats: '0' }],
    ['fractional capacity', { totalSeats: '1.5' }],
    ['capacity limit', { totalSeats: '2147483648' }],
  ] as [string, Partial<FormValues>][])('blocks an invalid create form (%s)', async (_, override) => {
    await renderAdmin('/admin/events/new')
    fill({ ...values, ...override })
    await submitForm()

    expect(mutate).not.toHaveBeenCalled()
    expect(main().getByText(/required|enter|must|valid|future|decimal|positive|limit/i, {
      selector: '[role="alert"], [aria-invalid="true"] + p',
    })).toBeVisible()
  })

  it('creates a free event with only writable fields, prevents duplicate submits, and returns to the dashboard', async () => {
    const response = pending<Response>()
    mutate.mockReturnValueOnce(response.promise)
    await renderAdmin('/admin/events/new')
    fill(values)
    expect(main().queryByLabelText(/available seats/i)).toBeNull()
    await submitForm()
    await submitForm()

    expect(mutate).toHaveBeenCalledTimes(1)
    expectMutation('POST', '/api/events')
    const payload = await body()
    expectInstant(payload.eventDate, values.eventDate)
    const expected = { ...values, eventDate: payload.eventDate, ticketPrice: 0, totalSeats: 12 }
    if (!('description' in payload)) {
      const { description, ...required } = expected
      expect(description).toBe('')
      expect(payload).toEqual(required)
    } else {
      expect(payload).toEqual(expected)
    }
    expect(main().getByRole('button', { name: /save|create event/i })).toBeDisabled()

    await act(async () => response.resolve(Response.json({ ...event, ...payload, ticketPrice: '0', availableSeats: 12 }, { status: 201 })))
    await waitFor(() => expect(currentPath()).toHaveTextContent(/^\/admin$/))
    expect(await main().findByText(/event (?:was )?(?:successfully )?created/i)).toBeVisible()
  })

  it('accepts the maximum supported ticket price and event capacity', async () => {
    mutate.mockResolvedValueOnce(Response.json(event, { status: 201 }))
    await renderAdmin('/admin/events/new')
    fill({ ...values, ticketPrice: '9999999999.99', totalSeats: '2147483647' })
    await submitForm()

    expectMutation('POST', '/api/events')
    expect(await body()).toMatchObject({ ticketPrice: 9_999_999_999.99, totalSeats: 2_147_483_647 })
    expect(await main().findByText('Event created.')).toBeVisible()
  })

  it.each([
    [400, /invalid|check|correct|review/i],
    [403, /permission|forbidden|not allowed/i],
    [409, /code.*(?:use|exists|already)|duplicate/i],
    [429, /too many|try again later/i],
    [500, /could not|unable|verify|refresh/i],
  ] as const)('handles create HTTP %i safely and retains form values', async (status, message) => {
    mutate.mockResolvedValueOnce(Response.json({ message: diagnostic }, { status }))
    await renderAdmin('/admin/events/new')
    fill(values)
    await submitForm()
    expect(await main().findByRole('alert')).toHaveTextContent(message)
    expect(main().queryByText(diagnostic, { exact: false })).toBeNull()
    expect(field('name')).toHaveDisplayValue(values.name)
    expect(adminLink()).toBeVisible()
    expect(mutate).toHaveBeenCalledTimes(1)
  })

  it('routes to login when a protected create request returns 401', async () => {
    mutate.mockResolvedValueOnce(Response.json({ message: diagnostic }, { status: 401 }))
    await renderAdmin('/admin/events/new')
    fill(values)
    await submitForm()
    expect(await main().findByRole('heading', { name: 'Admin Login' })).toBeVisible()
    expect(adminLink()).toBeNull()
    expect(mutate).toHaveBeenCalledTimes(1)
  })

  it('prepopulates the editor and sends a full PUT preserving the event instant', async () => {
    mutate.mockResolvedValueOnce(Response.json({ ...event, name: 'Updated concert', description: '' }))
    await renderAdmin(editRoute)
    await waitFor(() => expect(field('name')).toHaveDisplayValue(event.name))
    expect(new URL(details.mock.calls[0][0].url).pathname).toBe(detailApi)
    for (const key of ['eventCode', 'venue', 'category', 'description'] as const) {
      expect(field(key)).toHaveDisplayValue(event[key] ?? '')
    }
    expect(field('totalSeats')).toHaveDisplayValue(String(event.totalSeats))
    expect(Number((field('ticketPrice') as HTMLInputElement).value)).toBe(19.95)
    expect(main().queryByLabelText(/available seats/i)).toBeNull()
    fill({ name: 'Updated concert', description: '' })
    await submitForm()

    expectMutation('PUT', eventApi)
    const payload = await body()
    expectInstant(payload.eventDate, event.eventDate)
    const { description, ...required } = payload
    expect(description ?? '').toBe('')
    expect(required).toEqual({
      eventCode: event.eventCode, name: 'Updated concert', venue: event.venue,
      category: event.category, eventDate: payload.eventDate, ticketPrice: 19.95, totalSeats: 10,
    })
    await waitFor(() => expect(currentPath()).toHaveTextContent(/^\/admin$/))
    expect(await main().findByText(/event (?:was )?(?:successfully )?updated/i)).toBeVisible()
  })

  it('preserves milliseconds and the instant of an offset timestamp when editing other fields', async () => {
    const eventDate = '2090-05-02T19:30:00.123+05:30'
    details.mockResolvedValueOnce(Response.json({ ...event, eventDate }))
    mutate.mockResolvedValueOnce(Response.json(event))
    await renderAdmin(editRoute)
    await waitFor(() => expect(field('name')).toHaveDisplayValue(event.name))
    fill({ name: 'Updated concert' })
    await submitForm()

    expectMutation('PUT', eventApi)
    expectInstant((await body()).eventDate, '2090-05-02T14:00:00.123Z')
    expect(await main().findByText('Event updated.')).toBeVisible()
  })

  it.each([
    [{ totalSeats: '2' }, /seats|capacity/i],
    [{ name: ' ' }, /name|required/i],
    [{ eventDate: '2049-01-01T14:00:00Z' }, /date|future/i],
    [{ ticketPrice: '1.001' }, /price|decimal/i],
  ] as const)('prevents invalid edits %# before sending a PUT', async (edits, message) => {
    await renderAdmin(editRoute)
    await waitFor(() => expect(field('name')).toHaveDisplayValue(event.name))
    fill(edits)
    await submitForm()
    expect(mutate).not.toHaveBeenCalled()
    expect(main().getByText(message, { selector: '[role="alert"], [aria-invalid="true"] + p' })).toBeVisible()
  })

  it('shows not-found feedback for an event removed before editing', async () => {
    details.mockResolvedValueOnce(Response.json({ message: diagnostic }, { status: 404 }))
    await renderAdmin(editRoute)
    expect(await main().findByText(/event.*(?:not found|unavailable|no longer)/i)).toBeVisible()
    expect(main().queryByLabelText(fieldLabels.name)).toBeNull()
    expect(mutate).not.toHaveBeenCalled()
  })

  it('shows safe capacity feedback and preserves edits when current inventory rejects a PUT', async () => {
    mutate.mockResolvedValueOnce(Response.json({ message: diagnostic }, { status: 400 }))
    await renderAdmin(editRoute)
    await waitFor(() => expect(field('name')).toHaveDisplayValue(event.name))
    fill({ name: 'Renamed event', totalSeats: '4' })
    await submitForm()

    expectMutation('PUT', eventApi)
    expect(await main().findByRole('alert')).toHaveTextContent(/capacity|seats/i)
    expect(main().queryByText(diagnostic, { exact: false })).toBeNull()
    expect(field('name')).toHaveDisplayValue('Renamed event')
    expect(field('totalSeats')).toHaveDisplayValue('4')
    expect(mutate).toHaveBeenCalledTimes(1)
  })
})

describe('IST event schedule picker', () => {
  const hour = () => main().getByLabelText('Hours')
  const minute = () => main().getByLabelText('Minutes')
  const period = () => main().getByLabelText('AM/PM')

  function pick(date: string, h: string, m: string, half: string) {
    fireEvent.change(main().getByLabelText('Event date'), { target: { value: date } })
    fireEvent.change(hour(), { target: { value: h } })
    fireEvent.change(minute(), { target: { value: m } })
    fireEvent.change(period(), { target: { value: half } })
  }

  it.each([
    ['06', '00', 'PM', '6:00 PM', '2090-03-15T12:30:00.000Z'],
    ['12', '00', 'AM', '12:00 AM', '2090-03-14T18:30:00.000Z'],
    ['12', '00', 'PM', '12:00 PM', '2090-03-15T06:30:00.000Z'],
  ])('previews %s:%s %s in IST and sends its UTC instant with zero seconds', async (h, m, half, display, iso) => {
    mutate.mockResolvedValueOnce(Response.json(event, { status: 201 }))
    await renderAdmin('/admin/events/new')
    fill({ ...values, eventDate: '' })
    pick('2090-03-15', h, m, half)
    expect(main().getByLabelText('Event date')).toHaveAttribute('type', 'date')
    expect(within(hour()).getAllByRole('option')).toHaveLength(13)
    expect(within(minute()).getAllByRole('option')).toHaveLength(61)
    expect(main().getByText('15 March 2090, ' + display + ' IST')).toBeVisible()
    await submitForm()
    expectMutation('POST', '/api/events')
    expectInstant((await body()).eventDate, iso)
  })

  it('disables past dates and the current elapsed IST minute and blocks a forced past selection', async () => {
    vi.setSystemTime(new Date('2050-05-01T19:00:30Z'))
    await renderAdmin('/admin/events/new')
    fill({ ...values, eventDate: '' })
    expect(main().getByLabelText('Event date')).toHaveAttribute('min', '2050-05-02')
    pick('2050-05-02', '12', '31', 'AM')
    expect(within(minute()).getByRole('option', { name: '30' })).toBeDisabled()
    expect(within(minute()).getByRole('option', { name: '31' })).toBeEnabled()
    fireEvent.change(minute(), { target: { value: '30' } })
    await submitForm()
    expect(mutate).not.toHaveBeenCalled()
    expect(main().getByRole('alert')).toHaveTextContent(/future/i)
  })

  it('prefills the IST selection and preserves the original seconds when a different field is edited', async () => {
    details.mockResolvedValueOnce(Response.json({ ...event, eventDate: '2090-05-02T19:30:47.123+05:30' }))
    mutate.mockResolvedValueOnce(Response.json(event))
    await renderAdmin(editRoute)
    expect(await main().findByLabelText('Event date')).toHaveValue('2090-05-02')
    expect(hour()).toHaveValue('07')
    expect(minute()).toHaveValue('30')
    expect(period()).toHaveValue('PM')
    fill({ name: 'Updated concert' })
    await submitForm()
    expectMutation('PUT', eventApi)
    expectInstant((await body()).eventDate, '2090-05-02T14:00:47.123Z')
  })

  it('clears sub-minute precision when the editor changes the schedule', async () => {
    details.mockResolvedValueOnce(Response.json({ ...event, eventDate: '2090-05-02T19:30:47.123+05:30' }))
    mutate.mockResolvedValueOnce(Response.json(event))
    await renderAdmin(editRoute)
    await main().findByLabelText('Minutes')
    fireEvent.change(minute(), { target: { value: '31' } })
    await submitForm()
    expectMutation('PUT', eventApi)
    expectInstant((await body()).eventDate, '2090-05-02T14:01:00.000Z')
  })
})

async function openAction(user: User, name: RegExp) {
  await findCard()
  await user.click(action(name))
  return modal(name)
}

const deleteName = /delete.*event|delete/i
const seatsName = /add seats/i
const dismiss = (withinDialog: ReturnType<typeof within>) =>
  withinDialog.getByRole('button', { name: /keep|cancel|go back/i })
const deleteConfirm = () => modal(deleteName).getByRole('button', { name: /delete|confirm/i })

async function openSeats(user: User) {
  await findCard()
  await user.click(action(seatsName))
  const input = await screen.findByLabelText(/additional seats|seats to add/i)
  const form = input.closest('form')
  if (!form) throw new Error('Expected a seat form')
  return within(form)
}

async function fillSeats(form: ReturnType<typeof within>, value: string) {
  const input = form.getByLabelText(/additional seats|seats to add/i)
  fireEvent.change(input, { target: { value } })
  const element = input.closest('form')
  if (!element) throw new Error('Expected a seat form')
  await act(async () => fireEvent.submit(element))
}

describe('delete event', () => {
  it('identifies the event in the dialog and restores focus after keyboard dismissal', async () => {
    const { user } = await renderAdmin()
    await findCard()
    const trigger = action(/delete/i)
    trigger.focus()
    await user.keyboard('{Enter}')
    const dialog = screen.getByRole('dialog', { name: deleteName })
    expect(dialog).toHaveTextContent(event.name)
    const keep = dismiss(within(dialog))
    expect(dialog).toContainElement(document.activeElement as HTMLElement)
    keep.focus()
    await user.keyboard('{Enter}')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(trigger).toHaveFocus()
    expect(mutate).not.toHaveBeenCalled()
  })

  it('sends one bodyless DELETE, handles 204 and returns to a valid page', async () => {
    events.mockResolvedValueOnce(page([other], 1, 21))
      .mockResolvedValueOnce(page([event], 2, 21))
    const response = pending<Response>()
    mutate.mockReturnValueOnce(response.promise)
    const { user } = await renderAdmin()
    expect(await main().findByRole('article', { name: other.name })).toBeVisible()
    await user.click(main().getByRole('button', { name: /next/i }))
    await openAction(user, deleteName)
    const confirm = deleteConfirm()
    await user.click(confirm)
    expect(confirm).toBeDisabled()
    await user.click(confirm)
    expect(mutate).toHaveBeenCalledTimes(1)
    expect(expectMutation('DELETE', eventApi).body).toBeNull()

    events.mockImplementation(async (sent) => new URL(sent.url).searchParams.get('page') === '2'
      ? page([], 2, 20) : page([other], 1, 20))
    await act(async () => response.resolve(new Response(null, { status: 204 })))
    expect(await main().findByRole('article', { name: other.name })).toBeVisible()
    expect(main().queryByRole('article', { name: event.name })).toBeNull()
    expect(main().queryByText(/page 2 of 1/i)).toBeNull()
    expect(new URL(events.mock.calls.at(-1)![0].url).searchParams.get('page')).toBe('1')
    expect(mutate).toHaveBeenCalledTimes(1)
  })

  it('keeps a successful deletion visible when the follow-up listing fails', async () => {
    events.mockResolvedValueOnce(page([event, other]))
      .mockResolvedValueOnce(Response.json({ message: diagnostic }, { status: 500 }))
    mutate.mockResolvedValueOnce(new Response(null, { status: 204 }))
    const { user } = await renderAdmin()
    await openAction(user, deleteName)
    await user.click(deleteConfirm())

    expect(await main().findByRole('alert')).toHaveTextContent('Could not load events.')
    expect(main().getByRole('status')).toHaveTextContent('Event deleted.')
    expect(main().queryByRole('article', { name: event.name })).toBeNull()
    expect(main().getByRole('article', { name: other.name })).toBeVisible()
    expect(mutate).toHaveBeenCalledTimes(1)
  })

  it.each([
    [409, /booking records|existing bookings|referenced.*bookings/i],
    [404, /event.*(?:not found|unavailable|no longer)/i],
  ] as const)('keeps the event visible and shows safe delete feedback for HTTP %i', async (status, feedback) => {
    mutate.mockResolvedValueOnce(Response.json({ message: diagnostic }, { status }))
    const { user } = await renderAdmin()
    await openAction(user, deleteName)
    await user.click(deleteConfirm())
    expect(await screen.findByRole('alert')).toHaveTextContent(feedback)
    expect(screen.queryByText(diagnostic)).toBeNull()
    expect(await findCard()).toBeVisible()
    expect(mutate).toHaveBeenCalledTimes(1)
  })
})

describe('add seats', () => {
  it.each([
    ['zero', '0', 10], ['negative', '-1', 10], ['fractional', '1.5', 10],
    ['empty', '', 10], ['nonnumeric', 'abc', 10], ['integer overflow', '2147483648', 10],
    ['resulting capacity overflow', '2', 2147483646],
  ] as const)('blocks %s before submitting add seats', async (_, value, totalSeats) => {
    events.mockResolvedValueOnce(page([{ ...event, totalSeats }]))
    const { user } = await renderAdmin()
    const form = await openSeats(user)
    await fillSeats(form, value)
    expect(mutate).not.toHaveBeenCalled()
  })

  it('shows current capacity and reconciles a single request using server-provided seats', async () => {
    const response = pending<Response>()
    mutate.mockReturnValueOnce(response.promise)
    const { user } = await renderAdmin()
    const form = await openSeats(user)
    const capacity = screen.queryByRole('dialog', { name: seatsName })
    const panel = capacity ? within(capacity) : form
    expect(panel.getByText(/total.*10|^10$/i)).toBeVisible()
    expect(panel.getByText(/available.*7|7.*available|^7$/i)).toBeVisible()
    await fillSeats(form, '10')
    await fillSeats(form, '10')

    expectMutation('POST', eventApi + '/add-seats')
    expect(await body()).toEqual({ seats: 10 })
    expect(mutate).toHaveBeenCalledTimes(1)
    expect(form.getByRole('button', { name: /add seats|save|confirm/i })).toBeDisabled()

    const updated = { ...event, totalSeats: 25, availableSeats: 22 }
    events.mockImplementation(async () => page([updated]))
    await act(async () => response.resolve(Response.json(updated)))
    await waitFor(() => {
      expect(card().getByText(/total.*25|^25$/i)).toBeVisible()
      expect(card().getByText(/available.*22|22.*available|^22$/i)).toBeVisible()
    })
    expect(mutate).toHaveBeenCalledTimes(1)
  })

  it('preserves current seats when the backend rejects the resulting capacity', async () => {
    mutate.mockResolvedValueOnce(Response.json({ message: diagnostic }, { status: 400 }))
    const { user } = await renderAdmin()
    await fillSeats(await openSeats(user), '10')
    expect(await screen.findByRole('alert')).toHaveTextContent(/capacity|seats|limit/i)
    expect(screen.queryByText(diagnostic)).toBeNull()
    expect(card().getByText(/total.*10|^10$/i)).toBeVisible()
    expect(card().getByText(/available.*7|7.*available|^7$/i)).toBeVisible()
    expect(mutate).toHaveBeenCalledTimes(1)
  })

  it.each(['network', 'server', 'abort'] as const)('requires verification after an uncertain %s add-seats outcome', async (failure) => {
    if (failure === 'server') mutate.mockResolvedValueOnce(Response.json({ message: diagnostic }, { status: 500 }))
    else mutate.mockRejectedValueOnce(failure === 'abort'
      ? new DOMException('Cancelled', 'AbortError') : new TypeError(diagnostic))
    const { user } = await renderAdmin()
    await fillSeats(await openSeats(user), '10')
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent(/refresh|verify/i)
    expect(alert).not.toHaveTextContent(/network error|synthetic private diagnostic/i)
    const add = card().queryByRole('button', { name: seatsName })
    if (add) expect(add).toBeDisabled()
    expect(mutate).toHaveBeenCalledTimes(1)
    const refresh = screen.getByRole('button', { name: /refresh.*events|refresh.*inventory|verify.*seats/i })
    await user.click(refresh)
    await waitFor(() => expect(action(seatsName)).toBeEnabled())
    expect(mutate).toHaveBeenCalledTimes(1)
    expect(events).toHaveBeenCalledTimes(2)
  })

  it('keeps seat addition blocked through a failed refresh and uses the next successful inventory', async () => {
    mutate.mockRejectedValueOnce(new TypeError(diagnostic))
    events.mockResolvedValueOnce(page())
      .mockResolvedValueOnce(Response.json({ message: diagnostic }, { status: 500 }))
      .mockResolvedValueOnce(page([{ ...event, totalSeats: 20, availableSeats: 17 }]))
    const { user } = await renderAdmin()
    await fillSeats(await openSeats(user), '10')
    await waitFor(() => expect(action(seatsName)).toBeDisabled())
    const refresh = main().getByRole('button', { name: 'Refresh events' })
    await user.click(refresh)

    expect(await main().findByText('Could not load events.')).toBeVisible()
    expect(card().getByText('Available seats: 7')).toBeVisible()
    expect(action(seatsName)).toBeDisabled()
    await user.click(refresh)
    await waitFor(() => expect(action(seatsName)).toBeEnabled())
    expect(card().getByText('Available seats: 17')).toBeVisible()
    expect(mutate).toHaveBeenCalledTimes(1)
    expect(events).toHaveBeenCalledTimes(3)
  })
})

describe('admin request lifecycle', () => {
  it('ignores an earlier listing after a newer dashboard visit', async () => {
    const earlier = pending<Response>()
    events.mockReturnValueOnce(earlier.promise).mockResolvedValueOnce(page([other]))
    const { user } = await renderAdmin()
    await waitFor(() => expect(events).toHaveBeenCalledTimes(1))
    await user.click(screen.getByRole('link', { name: 'Leave admin' }))
    expect(signals[0]?.aborted).toBe(true)
    await user.click(screen.getByRole('link', { name: 'Return to admin' }))
    expect(await main().findByRole('article', { name: other.name })).toBeVisible()
    await act(async () => earlier.resolve(page()))
    expect(main().queryByRole('article', { name: event.name })).toBeNull()
    expect(mutate).not.toHaveBeenCalled()
  })

  it.each(['delete', 'add seats'] as const)('ignores a stale listing after a %s mutation changes the event', async (change) => {
    const stale = pending<Response>()
    events.mockReturnValueOnce(stale.promise)
    const response = pending<Response>()
    mutate.mockReturnValueOnce(response.promise)
    const { user } = await renderAdmin()
    await waitFor(() => expect(events).toHaveBeenCalledTimes(1))
    await user.click(screen.getByRole('link', { name: 'Leave admin' }))
    await user.click(screen.getByRole('link', { name: 'Return to admin' }))
    await findCard()

    if (change === 'delete') {
      await openAction(user, deleteName)
      await user.click(deleteConfirm())
      events.mockImplementation(async () => page([other]))
      await act(async () => response.resolve(new Response(null, { status: 204 })))
      expect(await main().findByRole('article', { name: other.name })).toBeVisible()
    } else {
      await fillSeats(await openSeats(user), '10')
      const updated: TicketEvent = { ...event, totalSeats: 20, availableSeats: 17 }
      events.mockImplementation(async () => page([updated]))
      await act(async () => response.resolve(Response.json(updated)))
      await waitFor(() => expect(card().getByText(/available.*17|17.*available|^17$/i)).toBeVisible())
    }

    await act(async () => stale.resolve(page()))
    if (change === 'delete') expect(main().queryByRole('article', { name: event.name })).toBeNull()
    else expect(card().getByText(/available.*17|17.*available|^17$/i)).toBeVisible()
    expect(mutate).toHaveBeenCalledTimes(1)
  })

  it('keeps previous-session mutation responses out of the next admin dashboard', async () => {
    const response = pending<Response>()
    mutate.mockReturnValueOnce(response.promise)
    const { user } = await renderAdmin()
    await openAction(user, deleteName)
    await user.click(deleteConfirm())
    expect(mutate).toHaveBeenCalledTimes(1)

    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Seed regular user' })))
    expect(await main().findByRole('heading', { name: 'Access denied' })).toBeVisible()
    expect(adminLink()).toBeNull()
    events.mockResolvedValueOnce(page([other]))
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Seed administrator' })))
    await user.click(screen.getByRole('link', { name: 'Return to admin' }))
    expect(await main().findByRole('article', { name: other.name })).toBeVisible()
    await act(async () => response.resolve(new Response(null, { status: 204 })))

    expect(main().getByRole('article', { name: other.name })).toBeVisible()
    expect(main().queryByText(/event (?:was )?(?:successfully )?deleted/i)).toBeNull()
    expect(mutate).toHaveBeenCalledTimes(1)
  })
})
