import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AuthProvider } from '../auth/AuthProvider'
import { useAuth } from '../auth/auth-context'
import { accessToken, credentials, pending, profile } from '../auth/auth-test-helpers'
import { AppRoutes } from '../routes/AppRoutes'

const origin = 'http://localhost:3000'
const listing = '/api/events'
const search = '/api/events/search'
const event = {
  id: '3cc05d95-b0ef-498e-80b0-edb6af4eb7c8',
  eventCode: 'CONCERT-001',
  name: 'Evening Concert',
  description: 'A chamber music performance',
  venue: 'Civic Hall',
  category: 'Music',
  eventDate: '2090-05-01T14:00:00.000Z',
  ticketPrice: '19.95',
  totalSeats: 10,
  availableSeats: 7,
  createdAt: '2030-04-01T12:00:00.000Z',
  updatedAt: '2030-04-01T12:00:00.000Z',
}
const details = '/api/v1/events/' + event.id
const detailsRoute = '/events/' + event.id
const second = { ...event, id: '1087681b-35ea-47de-b70a-8b48b46b8748', name: 'Matinee' }
const past = { ...event, eventDate: '2030-05-01T14:00:00.000Z' }
const fetchMock = vi.fn<typeof fetch>()
const requests: Request[] = []
const signals: (AbortSignal | undefined | null)[] = []
const privateDiagnostic = 'Synthetic private diagnostic'

beforeEach(() => {
  vi.setSystemTime(new Date('2050-01-01T12:00:00Z'))
  vi.stubEnv('VITE_API_BASE_URL', origin)
  requests.length = 0
  signals.length = 0
  fetchMock.mockReset()
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const sent = new Request(input, { ...init, signal: undefined })
    if (sent.url === origin + '/api/auth/login') {
      return Response.json({ ...profile, accessToken })
    }
    requests.push(sent)
    signals.push(init?.signal ?? (input instanceof Request ? input.signal : undefined))
    return fetchMock(input, init)
  })
  fetchMock.mockRejectedValue(new Error('Unexpected mocked Fetch request'))
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

function page(data = [event], number = 1, total = data.length, limit = 20) {
  return Response.json({ data, meta: { page: number, limit, total, totalPages: Math.ceil(total / limit) } })
}

function SessionFixture({ path }: { path: string }) {
  const { login } = useAuth()
  const [ready, setReady] = useState(false)
  if (!ready) {
    return <button onClick={async () => { await login(credentials); setReady(true) }}>Start test session</button>
  }
  return <MemoryRouter initialEntries={[path]}><AppRoutes /></MemoryRouter>
}

async function renderDiscovery(path = '/events', signedIn = true) {
  const user = userEvent.setup()
  const view = await act(async () => render(
    <AuthProvider>
      {signedIn ? <SessionFixture path={path} />
        : <MemoryRouter initialEntries={[path]}><AppRoutes /></MemoryRouter>}
    </AuthProvider>,
  ))
  if (signedIn) {
    await act(async () => user.click(screen.getByRole('button', { name: 'Start test session' })))
  }
  return { user, ...view }
}

function expectGet(index: number, pathname: string, params: Record<string, string> = {}, signedIn = true) {
  const sent = requests[index]
  expect(sent, 'expected discovery request #' + (index + 1)).toBeDefined()
  const url = new URL(sent.url)
  expect(url.origin).toBe(origin)
  expect(url.pathname).toBe(pathname)
  expect([...url.searchParams].sort()).toEqual(Object.entries(params).sort())
  expect(sent.method).toBe('GET')
  expect(sent.headers.get('Authorization')).toBe(signedIn ? 'Bearer ' + accessToken : null)
  return url
}

const initial = { page: '1', limit: '20' }
const navButton = (name: RegExp) => screen.getByRole('button', { name })
const apply = (user: ReturnType<typeof userEvent.setup>) => user.click(navButton(/search|apply filters/i))

async function setFilter(user: ReturnType<typeof userEvent.setup>, label: string, value: string) {
  const field = screen.getByLabelText(label)
  if (field instanceof HTMLInputElement && field.type === 'date') {
    // Date controls have no portable keyboard input sequence in jsdom.
    fireEvent.change(field, { target: { value } })
  } else {
    await user.clear(field)
    await user.type(field, value)
  }
}

function expectEventDate(container: HTMLElement) {
  const date = container.querySelector('time')
  expect(date).toHaveAttribute('datetime', event.eventDate)
  expect(date).toHaveTextContent(/2090/)
}

describe('upcoming event listing', () => {
  it('opens and focuses the existing booking section from an available event card', async () => {
    fetchMock.mockResolvedValueOnce(page()).mockResolvedValueOnce(Response.json(event))
    const { user } = await renderDiscovery()
    const card = within(await screen.findByRole('article', { name: event.name }))
    const book = card.getByRole('link', { name: 'Book ' + event.name })
    expect(book).toBeVisible()
    expect(card.getByRole('link', { name: 'View details for ' + event.name })).toHaveAttribute('href', detailsRoute)

    await user.click(book)

    const booking = await screen.findByRole('region', { name: 'Book tickets' })
    expect(booking).toHaveFocus()
    expect(within(booking).getByLabelText('Ticket quantity')).toBeEnabled()
    expectGet(1, details, {}, false)
    expect(requests.every(request => request.method === 'GET')).toBe(true)
  })

  it('uses the authenticated default request and renders an event card from the response', async () => {
    fetchMock.mockResolvedValueOnce(page())
    await renderDiscovery()

    expectGet(0, listing, initial)
    const card = screen.getByRole('article', { name: event.name })
    const item = within(card)
    expect(item.getByText(event.name)).toBeVisible()
    expect(item.getByText(event.category)).toBeVisible()
    expect(item.getByText(event.venue)).toBeVisible()
    expect(item.getByText(/19[.,]95/)).toBeVisible()
    expect(item.getByText(/7.*(?:seats|available)/i)).toBeVisible()
    expectEventDate(card)
  })

  it('opens the matching public details route from the card link', async () => {
    fetchMock.mockResolvedValueOnce(page()).mockResolvedValueOnce(Response.json(event))
    const { user } = await renderDiscovery()

    const link = within(screen.getByRole('article', { name: event.name })).getByRole('link', { name: 'View details for ' + event.name })
    expect(link).toHaveAttribute('href', detailsRoute)
    await user.click(link)
    expect(new URL(requests[1].url).pathname).toBe(details)
    expect(screen.getByRole('heading', { name: event.name, level: 1 })).toBeVisible()
  })

  it('labels sold-out and zero-price events using their own card data', async () => {
    fetchMock.mockResolvedValueOnce(page([
      { ...event, availableSeats: 0 }, { ...second, ticketPrice: '0.00' },
    ]))
    await renderDiscovery()

    expect(within(screen.getByRole('article', { name: event.name })).getByText(/sold out/i)).toBeVisible()
    expect(within(screen.getByRole('article', { name: second.name })).getByText(/free|0[.,]00/i)).toBeVisible()
  })

  it('shows loading while awaiting the page and replaces it after success', async () => {
    const response = pending<Response>()
    fetchMock.mockReturnValueOnce(response.promise)
    await renderDiscovery()

    expect(screen.getByRole('status')).toHaveTextContent(/loading.*events/i)
    await act(async () => response.resolve(page()))
    expect(screen.getByRole('article', { name: event.name })).toBeVisible()
    expect(screen.queryByText(/loading.*events/i)).not.toBeInTheDocument()
  })

  it('shows an empty state and offers no usable page controls on empty results', async () => {
    fetchMock.mockResolvedValueOnce(page([]))
    await renderDiscovery()

    expect(screen.getByText(/no (upcoming )?events/i)).toBeVisible()
    for (const control of screen.queryAllByRole('button', { name: /^(next|previous)/i })) {
      expect(control).toBeDisabled()
    }
    expect(screen.queryByText(/page 1 of 0/i)).not.toBeInTheDocument()
  })

  it('offers a retry with the same query and suppresses private 4xx text', async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ message: privateDiagnostic }, { status: 400 }))
      .mockResolvedValueOnce(page())
    const { user } = await renderDiscovery()

    expect(screen.getByRole('alert')).toHaveTextContent(/could not|unable|try again/i)
    expect(screen.queryByText(privateDiagnostic)).not.toBeInTheDocument()
    await user.click(navButton(/retry|try again/i))
    expectGet(1, listing, initial)
    expect(screen.getByRole('article', { name: event.name })).toBeVisible()
  })
})

describe('event search and pagination', () => {
  it.each([
    ['Event name', 'Jazz + Blues & Co', 'name'],
    ['Venue', 'Civic Hall', 'venue'],
    ['Category', 'Live Music', 'category'],
    ['Start date', '2090-05-01', 'startDate'],
    ['End date', '2090-05-02', 'endDate'],
    ['Minimum price', '0', 'minPrice'],
    ['Maximum price', '0', 'maxPrice'],
  ])('sends only the supplied %s filter, preserving its value', async (label, value, key) => {
    fetchMock.mockResolvedValueOnce(page()).mockResolvedValueOnce(page([second]))
    const { user } = await renderDiscovery()

    await setFilter(user, label, value)
    expect(requests).toHaveLength(1)
    await apply(user)
    const url = expectGet(1, search, { ...initial, [key]: value })
    if (key === 'name') {
      expect(url.search).toContain('%2B')
      expect(url.search).toContain('%26')
    }
    expect(screen.getByRole('article', { name: second.name })).toBeVisible()
  })

  it('combines filters and preserves date-only bounds and exact category casing', async () => {
    fetchMock.mockResolvedValueOnce(page()).mockResolvedValueOnce(page([past]))
    const { user } = await renderDiscovery()

    await setFilter(user, 'Venue', 'civic')
    await setFilter(user, 'Category', 'Music')
    await setFilter(user, 'Start date', '2030-05-01')
    await setFilter(user, 'End date', '2030-05-01')
    await setFilter(user, 'Minimum price', '12.50')
    await setFilter(user, 'Maximum price', '25.25')
    await apply(user)

    expectGet(1, search, {
      ...initial, venue: 'civic', category: 'Music', startDate: '2030-05-01', endDate: '2030-05-01',
      minPrice: '12.50', maxPrice: '25.25',
    })
    expect(within(screen.getByRole('article', { name: past.name })).getByText(/past event|already started/i)).toBeVisible()
  })

  it.each([
    [['Start date', '2090-05-03'], ['End date', '2090-05-01']],
    [['Minimum price', '40'], ['Maximum price', '20']],
    [['Minimum price', '-1']],
    [['Maximum price', '-1']],
  ].map((fields) => ({ fields })))('rejects invalid filter values before requesting results %#', async ({ fields }) => {
    fetchMock.mockResolvedValueOnce(page())
    const { user } = await renderDiscovery()

    for (const [label, value] of fields) await setFilter(user, label, value)
    await apply(user)
    expect(requests).toHaveLength(1)
    expect(screen.getByText(/must|cannot|enter a valid/i)).toBeVisible()
  })

  it('rejects a reversed price range even when the decimals round to the same number', async () => {
    fetchMock.mockResolvedValueOnce(page())
    const { user } = await renderDiscovery()

    await setFilter(user, 'Minimum price', '1.00000000000000002')
    await setFilter(user, 'Maximum price', '1.00000000000000001')
    await apply(user)

    expect(screen.getByRole('alert')).toHaveTextContent(/minimum price.*maximum price/i)
    expect(requests).toHaveLength(1)
  })

  it('uses metadata for page controls, preserves filters, and resets the page on filter changes and clearing', async () => {
    fetchMock.mockResolvedValueOnce(page())
      .mockResolvedValueOnce(page([event], 1, 41))
      .mockResolvedValueOnce(page([second], 2, 41))
      .mockResolvedValueOnce(page([event], 1, 41))
      .mockResolvedValueOnce(page([second], 2, 41))
      .mockResolvedValueOnce(page([second], 1, 1))
      .mockResolvedValueOnce(page())
    const { user } = await renderDiscovery()

    await setFilter(user, 'Event name', 'Concert')
    await apply(user)
    expectGet(1, search, { ...initial, name: 'Concert' })
    expect(navButton(/^previous/i)).toBeDisabled()
    await user.click(navButton(/^next/i))
    expectGet(2, search, { page: '2', limit: '20', name: 'Concert' })
    expect(screen.getByText(/page 2 of 3/i)).toBeVisible()
    await user.click(navButton(/^previous/i))
    expectGet(3, search, { ...initial, name: 'Concert' })
    await user.click(navButton(/^next/i))
    await setFilter(user, 'Event name', 'Matinee')
    await apply(user)
    expectGet(5, search, { ...initial, name: 'Matinee' })
    expect(navButton(/^next/i)).toBeDisabled()
    await user.click(navButton(/clear filters/i))
    expectGet(6, listing, initial)
    expect(screen.getByLabelText('Event name')).toHaveValue('')
  })
})

describe('public event details', () => {
  it('requests the documented public endpoint and displays the full event', async () => {
    fetchMock.mockResolvedValueOnce(Response.json(event))
    await renderDiscovery(detailsRoute, false)

    expectGet(0, details, {}, false)
    const main = screen.getByRole('main')
    const content = within(main)
    expect(content.getByRole('heading', { name: event.name, level: 1 })).toBeVisible()
    for (const text of [event.description, event.venue, event.category]) {
      expect(content.getByText(text)).toBeVisible()
    }
    expect(content.getByText(/19[.,]95/)).toBeVisible()
    expect(content.getByText(/7.*(?:seats|available)/i)).toBeVisible()
    expectEventDate(main)
  })

  it('shows loading before the details response and omits a blank description', async () => {
    const response = pending<Response>()
    fetchMock.mockReturnValueOnce(response.promise)
    await renderDiscovery(detailsRoute, false)

    expect(screen.getByRole('status')).toHaveTextContent(/loading.*event/i)
    await act(async () => response.resolve(Response.json({ ...event, description: '' })))
    expect(screen.getByRole('heading', { name: event.name, level: 1 })).toBeVisible()
    expect(screen.queryByText(/undefined|null/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/loading.*event/i)).not.toBeInTheDocument()
  })

  it('distinguishes a missing event from a general request failure', async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ message: privateDiagnostic }, { status: 404 }))
    await renderDiscovery(detailsRoute, false)

    expect(screen.getByText(/event not found/i)).toBeVisible()
    expect(screen.queryByText(privateDiagnostic)).not.toBeInTheDocument()
  })

  it('shows a safe error with retry on a failed details request', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError(privateDiagnostic)).mockResolvedValueOnce(Response.json(event))
    const { user } = await renderDiscovery(detailsRoute, false)

    expect(screen.getByRole('alert')).toHaveTextContent(/could not|unable|try again/i)
    expect(screen.queryByText(privateDiagnostic)).not.toBeInTheDocument()
    await user.click(navButton(/retry|try again/i))
    expectGet(1, details, {}, false)
    expect(screen.getByRole('heading', { name: event.name, level: 1 })).toBeVisible()
  })

  it('marks an event as started at its exact start instant even with seats remaining', async () => {
    const startingNow = { ...event, eventDate: new Date().toISOString() }
    fetchMock.mockResolvedValueOnce(Response.json(startingNow))
    await renderDiscovery(detailsRoute, false)

    const main = within(screen.getByRole('main'))
    expect(main.getByText('Past event')).toBeVisible()
    expect(main.queryByText('Available', { exact: true })).not.toBeInTheDocument()
    expect(main.getByText('7 seats available')).toBeVisible()
  })

  it('labels a past, sold-out event and links back to the listing', async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ ...past, availableSeats: 0 })).mockResolvedValueOnce(page())
    const { user } = await renderDiscovery(detailsRoute)

    const main = within(screen.getByRole('main'))
    expect(main.getByText(/past event|already started/i)).toBeVisible()
    expect(main.getByText(/sold out/i)).toBeVisible()
    const back = main.getByRole('link', { name: /back.*events/i })
    expect(back).toHaveAttribute('href', '/events')
    await user.click(back)
    expectGet(1, listing, initial)
    expect(screen.getByRole('heading', { name: 'Events', level: 1 })).toBeVisible()
  })
})

describe('event request lifecycle', () => {
  it('redirects to sign-in after a protected listing expires the session', async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ message: 'Unauthorized' }, { status: 401 }))
    await renderDiscovery()

    expectGet(0, listing, initial)
    expect(screen.getByRole('heading', { name: 'Customer Login', level: 1 })).toBeVisible()
    expect(screen.queryByRole('button', { name: /log out/i })).not.toBeInTheDocument()
  })

  it('shows a search 403 without clearing the session', async () => {
    fetchMock.mockResolvedValueOnce(page())
      .mockResolvedValueOnce(Response.json({ message: privateDiagnostic }, { status: 403 }))
    const { user } = await renderDiscovery()

    await setFilter(user, 'Event name', 'Concert')
    await apply(user)
    expectGet(1, search, { ...initial, name: 'Concert' })
    expect(screen.getByRole('alert')).toBeVisible()
    expect(screen.queryByText(privateDiagnostic)).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /log out/i })).toBeVisible()
  })

  it('keeps newer search results when an older search response arrives last', async () => {
    const older = pending<Response>()
    fetchMock.mockResolvedValueOnce(page()).mockReturnValueOnce(older.promise)
      .mockResolvedValueOnce(page([second]))
    const { user } = await renderDiscovery()

    await setFilter(user, 'Event name', 'Concert')
    await apply(user)
    expectGet(1, search, { ...initial, name: 'Concert' })
    await setFilter(user, 'Event name', 'Matinee')
    await apply(user)
    expectGet(2, search, { ...initial, name: 'Matinee' })
    await act(async () => older.resolve(page()))
    expect(screen.getByRole('article', { name: second.name })).toBeVisible()
    expect(screen.queryByRole('article', { name: event.name })).not.toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })


  it('keeps filtered page one when an earlier pagination response arrives late', async () => {
    const older = pending<Response>()
    fetchMock.mockResolvedValueOnce(page([event], 1, 40))
      .mockReturnValueOnce(older.promise)
      .mockResolvedValueOnce(page([second]))
    const { user } = await renderDiscovery()

    await user.click(navButton(/^next/i))
    expectGet(1, listing, { page: '2', limit: '20' })
    await setFilter(user, 'Event name', 'Matinee')
    await apply(user)
    expectGet(2, search, { ...initial, name: 'Matinee' })
    await act(async () => older.resolve(page([event], 2, 40)))
    expect(screen.getByRole('article', { name: second.name })).toBeVisible()
    expect(screen.queryByRole('article', { name: event.name })).not.toBeInTheDocument()
  })

  it('keeps anonymous visitors out of the listing without fetching event data', async () => {
    await renderDiscovery('/events', false)

    expect(screen.getByRole('heading', { name: 'Customer Login', level: 1 })).toBeVisible()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('aborts an in-flight details request when the page unmounts', async () => {
    const response = pending<Response>()
    fetchMock.mockReturnValueOnce(response.promise)
    const { unmount } = await renderDiscovery(detailsRoute, false)

    expectGet(0, details, {}, false)
    expect(signals[0]?.aborted).toBe(false)
    unmount()
    expect(signals[0]?.aborted).toBe(true)
    await act(async () => response.resolve(Response.json(event)))
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('does not display a network alert when a listing request is cancelled', async () => {
    const response = pending<Response>()
    fetchMock.mockReturnValueOnce(response.promise)
    await renderDiscovery()

    expectGet(0, listing, initial)
    await act(async () => response.reject(new DOMException('Cancelled', 'AbortError')))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.queryByText(/loading.*events/i)).not.toBeInTheDocument()
  })
})
