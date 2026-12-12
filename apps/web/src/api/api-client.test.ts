// @vitest-environment node

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, request, resolveApiOrigin } from './api-client'

const origin = 'http://localhost:3000'
const eventId = '3cc05d95-b0ef-498e-80b0-edb6af4eb7c8'
const token = 'synthetic-access-token'
const fetchMock = vi.fn<typeof fetch>()

beforeEach(() => {
  vi.stubEnv('VITE_API_BASE_URL', origin)
  fetchMock.mockReset()
  fetchMock.mockRejectedValue(new Error('Unexpected fetch call'))
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

function sentRequest() {
  expect(fetchMock).toHaveBeenCalledTimes(1)
  const [input, init] = fetchMock.mock.calls[0]
  return new Request(input, init)
}

async function expectApiError(promise: Promise<unknown>, details: object) {
  await expect(promise).rejects.toBeInstanceOf(ApiError)
  await expect(promise).rejects.toMatchObject(details)
}

describe('API configuration', () => {
  it.each([
    [origin, origin],
    ['https://api.example.invalid///', 'https://api.example.invalid'],
  ])('uses the configured origin %s and handles trailing slashes', (configured, expected) => {
    vi.stubEnv('VITE_API_BASE_URL', configured)

    expect(resolveApiOrigin()).toBe(expected)
  })

  it('reports a missing base URL before making a request', async () => {
    vi.stubEnv('VITE_API_BASE_URL', undefined)

    await expect(request('/api/events')).rejects.toThrow(/VITE_API_BASE_URL/i)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it.each(['not-a-url', 'ftp://api.example.invalid'])(
    'reports an invalid base URL (%s) before making a request',
    async (configured) => {
      vi.stubEnv('VITE_API_BASE_URL', configured)

      await expect(request('/api/events')).rejects.toThrow(/VITE_API_BASE_URL/i)
      expect(fetchMock).not.toHaveBeenCalled()
    },
  )
})

describe('HTTP requests', () => {
  it('uses GET for an explicit API path and returns the parsed result', async () => {
    vi.stubEnv('VITE_API_BASE_URL', `${origin}/`)
    const body = { data: [], meta: { total: 0, page: 1, limit: 20, totalPages: 0 } }
    fetchMock.mockResolvedValueOnce(Response.json(body))

    const result = await request<typeof body>('/api/events', { accessToken: token })
    const sent = sentRequest()

    expect(result).toEqual(body)
    expect(sent.url).toBe(`${origin}/api/events`)
    expect(sent.method).toBe('GET')
    expect(sent.headers.get('Content-Type')).toBeNull()
    expect(sent.body).toBeNull()
  })

  it.each([
    { method: 'POST', path: '/api/auth/login', body: { email: 'test@example.invalid', password: 'synthetic-password' } },
    { method: 'PUT', path: `/api/events/${eventId}`, body: {
      eventCode: 'CONCERT-001',
      name: 'Evening Concert',
      venue: 'Civic Hall',
      category: 'Music',
      eventDate: '2090-05-01T19:30:00+05:30',
      ticketPrice: 19.95,
      totalSeats: 10,
    } },
    { method: 'PATCH', path: `/api/v1/events/${eventId}`, body: { venue: 'Main Hall' } },
  ] as const)('sends a JSON body with $method $path', async ({ method, path, body }) => {
    fetchMock.mockResolvedValueOnce(Response.json({ id: eventId }))

    await request(path, { method, body })
    const sent = sentRequest()

    expect(sent.url).toBe(origin + path)
    expect(sent.method).toBe(method)
    expect(sent.headers.get('Content-Type')).toMatch(/^application\/json(?:;|$)/i)
    expect(await sent.json()).toEqual(body)
  })

  it('sends a bodyless DELETE and handles 204 without reading JSON', async () => {
    const response = new Response(null, { status: 204 })
    const json = vi.spyOn(response, 'json')
    fetchMock.mockResolvedValueOnce(response)

    await expect(request<void>(`/api/events/${eventId}`, { method: 'DELETE' })).resolves.toBeUndefined()
    const sent = sentRequest()

    expect(sent.method).toBe('DELETE')
    expect(sent.url).toBe(`${origin}/api/events/${eventId}`)
    expect(sent.headers.get('Content-Type')).toBeNull()
    expect(sent.body).toBeNull()
    expect(json).not.toHaveBeenCalled()
  })

  it('encodes search text and retains the literal plus in timezone offsets', async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ data: [] }))
    const query = { name: 'Evening Concert', startDate: '2090-05-01T19:30:00+05:30', page: 2 }

    await request('/api/events/search', { query })
    const url = new URL(sentRequest().url)

    expect(url.pathname).toBe('/api/events/search')
    expect(url.searchParams.get('name')).toBe(query.name)
    expect(url.searchParams.get('startDate')).toBe(query.startDate)
    expect(url.searchParams.get('page')).toBe('2')
    expect(url.search).toContain('%2B05')
  })

  it('passes the caller’s cancellation signal to Fetch', async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ data: [] }))
    const controller = new AbortController()

    await request('/api/events', { signal: controller.signal })
    const signal = sentRequest().signal
    expect(signal.aborted).toBe(false)
    controller.abort()
    expect(signal.aborted).toBe(true)
  })
})

describe('bearer authentication', () => {
  it('uses the Authorization header for the explicit versioned identity path', async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ id: 'example-user' }))

    await request('/api/v1/auth/me', { accessToken: token })
    const sent = sentRequest()

    expect(sent.url).toBe(`${origin}/api/v1/auth/me`)
    expect(sent.headers.get('Authorization')).toBe(`Bearer ${token}`)
    expect(sent.body).toBeNull()
  })

  it('does not inject the token into mutation bodies or query parameters', async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ id: 'example-booking' }, { status: 201 }))
    const path = `/api/events/${eventId}/book`

    await request(path, { method: 'POST', body: { tickets: 2 }, accessToken: token })
    const sent = sentRequest()

    expect(sent.headers.get('Authorization')).toBe(`Bearer ${token}`)
    expect(new URL(sent.url).search).toBe('')
    expect(await sent.json()).toEqual({ tickets: 2 })
  })

  it('omits Authorization when the caller supplies no token', async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ id: eventId }))

    await request(`/api/v1/events/${eventId}`)

    expect(sentRequest().headers.get('Authorization')).toBeNull()
  })

  it.each(['https://other.example.invalid/api/auth/me', '//other.example.invalid/api/auth/me'])(
    'rejects an external request path (%s) before making a request',
    async (path) => {
      await expect(request(path, { accessToken: token })).rejects.toThrow(/relative|same.origin|request path/i)
      expect(fetchMock).not.toHaveBeenCalled()
    },
  )
})

describe('API errors', () => {
  it('preserves the status and individual backend validation messages on 400', async () => {
    const messages = ['email must be an email', 'password should not be empty']
    fetchMock.mockResolvedValueOnce(Response.json({
      statusCode: 400,
      message: messages,
      error: 'Bad Request',
    }, { status: 400 }))

    await expectApiError(request('/api/auth/login', { method: 'POST', body: {} }), {
      kind: 'http',
      status: 400,
      messages,
      message: expect.stringContaining(messages[0]),
    })
  })

  it.each([
    [401, '/api/auth/login', 'POST', 'Invalid credentials'],
    [403, '/api/v1/admin/me', 'GET', 'Forbidden resource'],
    [404, `/api/v1/events/${eventId}`, 'GET', 'Event not found'],
    [409, `/api/events/${eventId}/book`, 'POST', 'Not enough seats available'],
  ] as const)('preserves HTTP %i and safe backend text for %s', async (status, path, method, message) => {
    fetchMock.mockResolvedValueOnce(Response.json({ statusCode: status, message }, { status }))

    await expectApiError(request(path, { method }), { kind: 'http', status, message })
  })

  it('preserves Retry-After for a 429 response when it is readable', async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ message: 'Too many requests' }, {
      status: 429,
      headers: { 'Retry-After': '42' },
    }))

    await expectApiError(request('/api/auth/login', { method: 'POST' }), {
      kind: 'http',
      status: 429,
      message: expect.stringMatching(/too many requests/i),
      retryAfter: '42',
    })
  })

  it('reports a safe 429 error when Retry-After is unavailable', async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 429 }))

    const result = request('/api/auth/register', { method: 'POST' })

    await expectApiError(result, { kind: 'http', status: 429, message: expect.stringMatching(/too many requests/i) })
    await expect(result).rejects.not.toHaveProperty('retryAfter', expect.anything())
  })

  it.each([
    {
      label: 'HTML error page',
      response: () => new Response('<html>upstream-host.example.invalid</html>', {
        status: 404,
        headers: { 'Content-Type': 'text/html' },
      }),
      status: 404,
    },
    {
      label: 'HTML in a JSON message',
      response: () => Response.json({ message: '<html>synthetic-error-page</html>' }, { status: 400 }),
      status: 400,
    },
    {
      label: 'malformed JSON',
      response: () => new Response('{"message":synthetic-parser-detail', {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      }),
      status: 400,
    },
    {
      label: 'unsuitable message field',
      response: () => Response.json({ message: { detail: 'synthetic-internal-detail' } }, { status: 400 }),
      status: 400,
    },
    {
      label: 'server exception with private details',
      response: () => Response.json({
        message: 'Query failed: synthetic-internal-detail',
        stack: 'at privateModule (synthetic-path.ts:1:1)',
      }, { status: 500 }),
      status: 500,
    },
  ])('uses a safe fallback for $label and preserves HTTP $status', async ({ response, status }) => {
    fetchMock.mockResolvedValueOnce(response())

    const result = request('/api/events')

    await expectApiError(result, { kind: 'http', status, message: expect.stringMatching(/\S/) })
    await expect(result).rejects.not.toHaveProperty(
      'message',
      expect.stringMatching(/<html>|upstream-host|synthetic-|\[object Object\]/i),
    )
  })

  it('reports a network failure without treating it as an HTTP response', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('socket error: synthetic-private-host'))

    const result = request('/api/events')

    await expectApiError(result, { kind: 'network', message: expect.stringMatching(/\S/) })
    await expect(result).rejects.not.toHaveProperty('status', expect.any(Number))
    await expect(result).rejects.not.toHaveProperty('message', expect.stringContaining('synthetic-private-host'))
  })

  it('distinguishes an aborted request from a network failure', async () => {
    const controller = new AbortController()
    fetchMock.mockImplementationOnce(async () => {
      controller.abort()
      throw new DOMException('The operation was aborted', 'AbortError')
    })

    await expectApiError(request('/api/events', { signal: controller.signal }), { kind: 'aborted' })
  })

  it('rejects a failed mutation with the HTTP status and makes one attempt', async () => {
    fetchMock.mockResolvedValue(Response.json({ message: 'Request failed' }, { status: 500 }))

    await expectApiError(request(`/api/events/${eventId}/book`, {
      method: 'POST',
      body: { tickets: 2 },
      accessToken: token,
    }), { kind: 'http', status: 500 })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})

describe('API client safety regressions', () => {
  it.each([
    ['embedded credentials', 'https://synthetic:example@example.invalid'],
    ['empty user information', 'https://@example.invalid'],
    ['path normalized away by the URL parser', 'https://example.invalid/a/..'],
    ['empty query', 'https://example.invalid/?'],
    ['empty fragment', 'https://example.invalid/#'],
    ['trailing control character', 'https://example.invalid/\u0001'],
    ['normalized wildcard hostname', 'https://\uFF0A.example.invalid'],
  ])('rejects an origin with %s without echoing the configuration', async (_, value) => {
    vi.stubEnv('VITE_API_BASE_URL', value)

    await expect(request('/api/events')).rejects.toThrow(
      /^VITE_API_BASE_URL must be an HTTP or HTTPS origin\.$/,
    )
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it.each([
    ['backslash', '/\\other.example.invalid/'],
    ['tab', '/\t/other.example.invalid/'],
    ['leading whitespace', ' /api/events'],
  ])('rejects a path containing a %s before sending a bearer token', async (_, path) => {
    await expect(request(path, { accessToken: token })).rejects.toThrow(/request path/i)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('instructs Fetch to reject redirects when sending a bearer token', async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ id: 'example-user' }))

    await request('/api/v1/auth/me', { accessToken: token })

    const sent = sentRequest()
    expect(sent.redirect).toBe('error')
    expect(sent.headers.get('Authorization')).toBe('Bearer ' + token)
    expect(sent.credentials).toBe('omit')
  })

  it('instructs Fetch to reject redirects when submitting login credentials', async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ id: 'example-user' }))
    const body = { email: 'test@example.invalid', password: 'synthetic-password' }

    await request('/api/auth/login', { method: 'POST', body })

    const sent = sentRequest()
    expect(sent.redirect).toBe('error')
    expect(await sent.json()).toEqual(body)
  })

  it('reports an invalid success body without including the raw response', async () => {
    fetchMock.mockResolvedValueOnce(new Response('<html>synthetic-content</html>', { status: 200 }))

    await expectApiError(request('/api/events'), {
      kind: 'http',
      status: 200,
      message: 'The API returned an invalid response.',
    })
  })

  it('keeps database diagnostics out of both user-facing error fields', async () => {
    fetchMock.mockResolvedValueOnce(Response.json({
      message: 'duplicate key value violates unique constraint "synthetic_table"',
    }, { status: 409 }))

    const result = request('/api/events')
    await expectApiError(result, {
      kind: 'http',
      status: 409,
      message: 'The request conflicts with the current state.',
    })
    await expect(result).rejects.not.toHaveProperty('messages', expect.anything())
  })

  it('classifies cancellation during response parsing without echoing the abort reason', async () => {
    const controller = new AbortController()
    const response = Response.json({ data: [] })
    vi.spyOn(response, 'json').mockImplementationOnce(async () => {
      controller.abort(new Error('synthetic-private-reason'))
      throw controller.signal.reason
    })
    fetchMock.mockResolvedValueOnce(response)

    await expectApiError(request('/api/events', { signal: controller.signal }), {
      kind: 'aborted',
      message: 'The request was cancelled.',
    })
  })
})
