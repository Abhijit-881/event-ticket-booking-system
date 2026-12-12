import { useId, useLayoutEffect, useRef, useState, type FormEvent, type RefObject } from 'react'
import { Button } from '../components/Button'
import { Input } from '../components/Input'
import type { TicketEvent } from '../events/event-types'
import { positiveSeats, seatLimit } from './event-admin'

export type EventAction = { type: 'delete' | 'seats'; event: TicketEvent; trigger: HTMLButtonElement }

export function EventActionDialog({ action, pending, onDismiss, onConfirm, fallback }: {
  action: EventAction
  pending: boolean
  onDismiss: () => void
  onConfirm: (seats?: number) => void
  fallback: RefObject<HTMLHeadingElement | null>
}) {
  const title = useId()
  const description = useId()
  const ref = useRef<HTMLDialogElement>(null)
  const keep = useRef<HTMLButtonElement>(null)
  const [error, setError] = useState<string>()
  const deleting = action.type === 'delete'

  useLayoutEffect(() => {
    const dialog = ref.current
    const heading = fallback.current
    if (!dialog) return
    if (typeof dialog.showModal === 'function') dialog.showModal()
    else dialog.setAttribute('open', '')
    keep.current?.focus()
    return () => {
      if (typeof dialog.close === 'function') dialog.close()
      else dialog.removeAttribute('open')
      if (action.trigger.isConnected && !action.trigger.disabled) action.trigger.focus()
      else heading?.focus()
    }
  }, [action, fallback])

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending) return
    if (deleting) {
      onConfirm()
      return
    }
    const value = String(new FormData(event.currentTarget).get('seats') ?? '')
    const seats = positiveSeats(value, seatLimit - action.event.totalSeats)
    if (!seats) {
      setError('Enter a positive whole number within the remaining capacity limit.')
      return
    }
    onConfirm(seats)
  }

  return (
    <dialog ref={ref} aria-modal="true" aria-labelledby={title} aria-describedby={description}
      onCancel={(event) => { event.preventDefault(); if (!pending) onDismiss() }}
      className="m-auto max-h-[calc(100%-2rem)] w-[calc(100%-2rem)] max-w-md overflow-y-auto rounded-xl border border-divider bg-surface p-5 text-ink shadow-xl backdrop:bg-ink/50">
      <h2 id={title} className="text-xl font-bold">{deleting ? 'Delete event' : 'Add seats'}</h2>
      <p id={description} className="my-4 text-sm wrap-anywhere">
        {deleting ? 'Permanently delete ' + action.event.name + '? This action cannot be undone.' : action.event.name}
      </p>
      <form className="space-y-4" noValidate onSubmit={submit}>
        {!deleting && (
          <>
            <div className="space-y-1 text-sm">
              <p>Total seats: {action.event.totalSeats}</p><p>Available seats: {action.event.availableSeats}</p>
            </div>
            <Input label="Additional seats" name="seats" inputMode="numeric" required error={error} disabled={pending} />
          </>
        )}
        <div className="flex flex-wrap justify-end gap-3">
          <button ref={keep} type="button" disabled={pending} onClick={onDismiss}
            className="min-h-11 rounded-lg border border-divider px-4 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-primary">
            {deleting ? 'Keep event' : 'Cancel'}
          </button>
          <Button type="submit" isLoading={pending}>{deleting ? 'Delete event' : 'Add seats'}</Button>
        </div>
      </form>
    </dialog>
  )
}
