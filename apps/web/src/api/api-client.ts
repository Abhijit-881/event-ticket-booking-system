export type ApiRequestOptions = {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  body?: unknown
  query?: Record<string, string | number | boolean>
  accessToken?: string
  signal?: AbortSignal
}

export class ApiError extends Error {
  declare readonly kind: 'http' | 'network' | 'aborted'
  declare readonly status?: number
  declare readonly messages?: readonly string[]
  declare readonly retryAfter?: string
}

export function resolveApiOrigin(): string {
  throw new Error('API origin resolution is not implemented')
}

export const request: <T = unknown>(
  path: string,
  options?: ApiRequestOptions,
) => Promise<T> = async () => {
  throw new Error('API requests are not implemented')
}
