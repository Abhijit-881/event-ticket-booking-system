export type ApiRequestOptions = {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  body?: unknown
  query?: Record<string, string | number | boolean>
  accessToken?: string
  signal?: AbortSignal
}

type ApiErrorDetails = {
  kind: 'http' | 'network' | 'aborted'
  status?: number
  messages?: readonly string[]
  retryAfter?: string
}

export class ApiError extends Error {
  readonly kind: ApiErrorDetails['kind']
  readonly status?: number
  readonly messages?: readonly string[]
  readonly retryAfter?: string

  constructor(message: string, details: ApiErrorDetails) {
    super(message)
    this.name = 'ApiError'
    this.kind = details.kind
    this.status = details.status
    this.messages = details.messages
    this.retryAfter = details.retryAfter
  }
}

const httpFallbacks: Record<number, string> = {
  400: 'The request is invalid.',
  401: 'Authentication is required.',
  403: 'You do not have permission to do that.',
  404: 'The requested resource was not found.',
  409: 'The request conflicts with the current state.',
  429: 'Too many requests. Please try again later.',
}

export function resolveApiOrigin(): string {
  const value: string | undefined = import.meta.env.VITE_API_BASE_URL
  if (!value?.trim()) {
    throw new Error('VITE_API_BASE_URL is required.')
  }

  const authority = /^https?:\/\/([^/?#@\\%]+)\/*$/i.exec(value)?.[1]
  if (authority && !authority.endsWith(':') && !/[\p{Cc}\s]/u.test(value) && URL.canParse(value)) {
    const url = new URL(value)
    if (!url.hostname.includes('*')) {
      return url.origin
    }
  }

  throw new Error('VITE_API_BASE_URL must be an HTTP or HTTPS origin.')
}

function isPublicMessage(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 300 || !value.trim()) {
    return false
  }

  return !/[<>\p{Cc}]/u.test(value)
    && !/\b(?:prisma\w*|postgres(?:ql)?|sqlstate|database|stack trace|internal server error|query failed|duplicate key|unique constraint|foreign key constraint|syntaxerror|typeerror|referenceerror)\b/i.test(value)
    && !/:\/\/|\b(?:password|secret|token)\s*[:=]|\bbearer\s+\S/i.test(value)
}

function publicMessages(payload: unknown): string[] {
  if (typeof payload !== 'object' || payload === null || !('message' in payload) || 'stack' in payload) {
    return []
  }

  const { message } = payload
  return (Array.isArray(message) ? message : [message]).filter(isPublicMessage).map((text) => text.trim())
}

function aborted(error: unknown, signal?: AbortSignal): boolean {
  return signal?.aborted === true || (typeof error === 'object' && error !== null && 'name' in error && error.name === 'AbortError')
}

export async function request<T = unknown>(
  path: string,
  options: ApiRequestOptions = {},
): Promise<T> {
  const origin = resolveApiOrigin()
  const invalidPath = 'API request path must be relative to the configured origin.'
  if (!path.startsWith('/') || path.startsWith('//') || /[\\#\p{Cc}\s]/u.test(path)) {
    throw new Error(invalidPath)
  }

  const url = new URL(path, origin)
  if (url.origin !== origin) {
    throw new Error(invalidPath)
  }

  for (const [key, value] of Object.entries(options.query ?? {})) {
    url.searchParams.set(key, String(value))
  }

  const headers: Record<string, string> = {}
  if (options.accessToken) {
    headers.Authorization = 'Bearer ' + options.accessToken
  }

  let body: string | undefined
  if (options.body !== undefined) {
    const invalidBody = 'API request body must be JSON serializable.'
    try {
      body = JSON.stringify(options.body)
    } catch {
      throw new Error(invalidBody)
    }
    if (body === undefined) {
      throw new Error(invalidBody)
    }
    headers['Content-Type'] = 'application/json'
  }

  let response: Response
  try {
    response = await fetch(url, {
      method: options.method ?? 'GET',
      headers,
      body,
      signal: options.signal,
      redirect: 'error',
      credentials: 'omit',
    })
  } catch (error) {
    if (aborted(error, options.signal)) {
      throw new ApiError('The request was cancelled.', { kind: 'aborted' })
    }
    throw new ApiError('Could not reach the API. Please try again.', { kind: 'network' })
  }

  if (response.status === 204) {
    return undefined as T
  }

  let payload: unknown
  if (response.status < 500) {
    try {
      payload = await response.json()
    } catch (error) {
      if (aborted(error, options.signal)) {
        throw new ApiError('The request was cancelled.', { kind: 'aborted' })
      }
      if (response.ok) {
        throw new ApiError('The API returned an invalid response.', {
          kind: 'http',
          status: response.status,
        })
      }
    }
  }
  if (response.ok) {
    return payload as T
  }

  const { status } = response
  const messages = status >= 400 && status < 500 ? publicMessages(payload) : []
  const fallback = httpFallbacks[status] ?? 'The API could not complete the request.'

  throw new ApiError(messages.join(' ') || fallback, {
    kind: 'http',
    status,
    messages: messages.length ? messages : undefined,
    retryAfter: status === 429 ? response.headers.get('Retry-After')?.trim() || undefined : undefined,
  })
}
