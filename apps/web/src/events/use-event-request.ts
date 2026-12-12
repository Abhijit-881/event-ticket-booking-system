import { useEffect, useState } from 'react'
import { ApiError } from '../api/api-client'

type Ready<T> = { status: 'ready'; data: T; loadedAt: number }

type EventResult<T> =
  | Ready<T>
  | { status: 'error'; notFound: boolean }
  | { status: 'cancelled' }

export function useEventRequest<T>(load: (signal: AbortSignal) => Promise<T>) {
  const [attempt, setAttempt] = useState(0)
  const [settled, setSettled] = useState<{
    load: typeof load
    attempt: number
    result: EventResult<T>
    lastReady?: Ready<T>
  }>()

  useEffect(() => {
    const controller = new AbortController()
    function finish(result: EventResult<T>) {
      if (!controller.signal.aborted) {
        setSettled((previous) => ({
          load, attempt, result,
          lastReady: result.status === 'ready' ? result : previous?.load === load ? previous.lastReady : undefined,
        }))
      }
    }

    void (async () => {
      try {
        finish({ status: 'ready', data: await load(controller.signal), loadedAt: Date.now() })
      } catch (error) {
        if (error instanceof ApiError && error.kind === 'aborted') {
          finish({ status: 'cancelled' })
        } else {
          finish({ status: 'error', notFound: error instanceof ApiError && error.status === 404 })
        }
      }
    })()

    return () => controller.abort()
  }, [load, attempt])

  const result = settled?.load === load && settled.attempt === attempt ? settled.result : { status: 'loading' as const }
  return {
    result,
    lastReady: settled?.load === load ? settled.lastReady : undefined,
    retry: () => setAttempt((current) => current + 1),
  }
}
