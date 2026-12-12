import { useEffect, useState } from 'react'

const maxTimeout = 2_147_483_647

export function useEventStart(eventDate: string | undefined) {
  const [startedDate, setStartedDate] = useState<string>()

  useEffect(() => {
    if (!eventDate) return
    const start = Date.parse(eventDate)
    if (!Number.isFinite(start)) return
    let timer: ReturnType<typeof setTimeout>
    function schedule() {
      const remaining = start - Date.now()
      if (remaining <= 0) setStartedDate(eventDate)
      else timer = setTimeout(schedule, Math.min(remaining, maxTimeout))
    }
    timer = setTimeout(schedule, Math.min(Math.max(start - Date.now(), 0), maxTimeout))
    return () => clearTimeout(timer)
  }, [eventDate])

  return {
    started: eventDate !== undefined && startedDate === eventDate,
    markStarted: () => setStartedDate(eventDate),
  }
}
