import { useId, useState } from 'react'
import { Input } from '../components/Input'
import { scheduleFields, scheduleInstant, schedulePreview, type Schedule } from './event-schedule'

const options = (length: number, start = 0) => Array.from({ length }, (_, index) => String(index + start).padStart(2, '0'))
const timeFields = [
  { name: 'eventHour', label: 'Hours', placeholder: 'HH', values: options(12, 1) },
  { name: 'eventMinute', label: 'Minutes', placeholder: 'MM', values: options(60) },
  { name: 'eventPeriod', label: 'AM/PM', placeholder: '—', values: ['AM', 'PM'] },
] as const

export function EventSchedule({ original, error }: { original?: string; error?: string }) {
  const [schedule, setSchedule] = useState(() => scheduleFields(original))
  const [now, setNow] = useState(Date.now)
  const errorId = useId()
  const timezoneId = useId()
  const describedBy = error ? timezoneId + ' ' + errorId : timezoneId
  const today = scheduleFields(new Date(now).toISOString()).eventDate
  const preview = scheduleInstant(schedule, original)

  function hasFuture({ eventDate, eventHour, eventMinute, eventPeriod }: Schedule, reference: number) {
    if (!eventDate) return true
    const latest = scheduleInstant({
      eventDate,
      eventHour: eventHour || '11',
      eventMinute: eventMinute || '59',
      eventPeriod: eventPeriod || 'PM',
    }, original)
    return Boolean(latest && latest.getTime() > reference)
  }

  function update(key: keyof Schedule, value: string) {
    const reference = Date.now()
    const next = { ...schedule, [key]: value }
    if (key !== 'eventMinute' && !hasFuture(next, reference)) {
      next.eventMinute = ''
      if (!hasFuture(next, reference)) next.eventHour = ''
      if (!hasFuture(next, reference)) next.eventPeriod = ''
    }
    setNow(reference)
    setSchedule(next)
  }

  function canSelect(key: typeof timeFields[number]['name'], value: string) {
    const next = { ...schedule, [key]: value }
    if (key !== 'eventMinute') next.eventMinute = ''
    if (key === 'eventPeriod') next.eventHour = ''
    return hasFuture(next, now)
  }

  return (
    <fieldset className="min-w-0 space-y-3 rounded-xl border border-divider bg-background p-3 sm:col-span-2 sm:p-4"
      onFocus={() => setNow(Date.now())}>
      <legend className="px-1 text-sm font-semibold text-ink">Event schedule</legend>
      <p id={timezoneId} className="text-sm text-secondary">India Standard Time (IST, UTC+05:30)</p>
      <div className="grid gap-3 md:grid-cols-2">
        <Input label="Event date" name="eventDate" type="date" className="min-w-0" min={today} required
          value={schedule.eventDate} onChange={event => update('eventDate', event.target.value)}
          aria-describedby={describedBy} aria-invalid={Boolean(error)} />
        <div className="grid min-w-0 grid-cols-3 gap-2">
          {timeFields.map(({ name, label, placeholder, values }) => (
            <label key={name} className="grid min-w-0 gap-1.5 text-sm font-medium text-ink">
              {label}
              <select name={name} value={schedule[name]} onChange={event => update(name, event.target.value)}
                aria-describedby={describedBy} aria-invalid={Boolean(error)} required
                className="min-h-11 w-full min-w-0 rounded-lg border border-secondary bg-surface px-2 text-ink disabled:bg-background aria-invalid:border-danger">
                <option value="">{placeholder}</option>
                {values.map(value => <option key={value} value={value} disabled={!canSelect(name, value)}>{value}</option>)}
              </select>
            </label>
          ))}
        </div>
      </div>
      {preview && <p aria-live="polite" className="rounded-lg bg-primary/10 px-3 py-2 text-sm font-semibold text-primary-hover">
        {schedulePreview(preview)}
      </p>}
      {error && <p id={errorId} role="alert" className="text-sm text-danger">{error}</p>}
    </fieldset>
  )
}
