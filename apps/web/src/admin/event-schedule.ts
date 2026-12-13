export type Schedule = {
  eventDate: string
  eventHour: string
  eventMinute: string
  eventPeriod: string
}

const istOffsetMs = 330 * 60_000
const twoDigits = (value: number) => String(value).padStart(2, '0')

function istMinute(instant: Date) {
  return new Date(instant.getTime() + istOffsetMs).toISOString().slice(0, 16)
}

export function scheduleFields(timestamp?: string): Schedule {
  if (!timestamp) return { eventDate: '', eventHour: '', eventMinute: '', eventPeriod: '' }

  const local = istMinute(new Date(timestamp))
  const hour = Number(local.slice(11, 13))
  return {
    eventDate: local.slice(0, 10),
    eventHour: twoDigits(hour % 12 || 12),
    eventMinute: local.slice(14, 16),
    eventPeriod: hour < 12 ? 'AM' : 'PM',
  }
}

export function scheduleInstant({ eventDate, eventHour, eventMinute, eventPeriod }: Schedule, original?: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(eventDate) || !/^(0[1-9]|1[0-2])$/.test(eventHour) ||
    !/^[0-5]\d$/.test(eventMinute) || (eventPeriod !== 'AM' && eventPeriod !== 'PM')) return

  const hour = Number(eventHour) % 12 + (eventPeriod === 'PM' ? 12 : 0)
  const local = eventDate + 'T' + twoDigits(hour) + ':' + eventMinute
  const instant = new Date(local + ':00+05:30')
  if (!Number.isFinite(instant.getTime()) || istMinute(instant) !== local) return

  // The picker omits seconds. A minute that matches the original keeps the original precision.
  const previous = original ? new Date(original) : undefined
  return previous && istMinute(previous) === local ? previous : instant
}

const previewFormat = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric', month: 'long', year: 'numeric', hour: 'numeric', minute: '2-digit',
  hour12: true, timeZone: 'Asia/Kolkata',
})

export function schedulePreview(instant: Date) {
  return previewFormat.format(instant).replace(' at ', ', ').replace(/\b[ap]m\b/i, period => period.toUpperCase()) + ' IST'
}
