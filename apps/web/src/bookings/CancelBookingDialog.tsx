import { useId, useLayoutEffect, useRef, type RefObject } from 'react'
import { Button } from '../components/Button'
import type { HistoryBooking } from './booking-types'

type Props = {
  booking: HistoryBooking
  trigger: HTMLButtonElement
  fallbackFocus: RefObject<HTMLHeadingElement | null>
  pending: boolean
  onDismiss: () => void
  onConfirm: () => void
  onEventStarted: () => void
}

export function CancelBookingDialog({ booking, trigger, fallbackFocus, pending, onDismiss, onConfirm, onEventStarted }: Props) {
  const title = useId()
  const description = useId()
  const ref = useRef<HTMLDialogElement>(null)
  const keep = useRef<HTMLButtonElement>(null)

  useLayoutEffect(() => {
    const modal = ref.current
    const fallback = fallbackFocus.current
    if (!modal) return
    if (typeof modal.showModal === 'function') modal.showModal()
    else modal.setAttribute('open', '')
    keep.current?.focus()

    return () => {
      if (typeof modal.close === 'function') modal.close()
      else modal.removeAttribute('open')
      if (trigger.isConnected && !trigger.disabled) trigger.focus()
      else fallback?.focus()
    }
  }, [fallbackFocus, trigger])

  return (
    <dialog ref={ref} aria-modal="true" aria-labelledby={title} aria-describedby={description}
      onCancel={(event) => { event.preventDefault(); if (!pending) onDismiss() }}
      className="m-auto max-h-[calc(100%-2rem)] w-[calc(100%-2rem)] max-w-md overflow-y-auto rounded-xl border border-divider bg-surface p-5 text-ink shadow-xl backdrop:bg-ink/50 sm:p-6">
      <h2 id={title} className="text-xl font-bold">Cancel booking</h2>
      <p id={description} className="my-4 text-sm wrap-anywhere">
        Cancel your booking for {booking.event.name}? You will release the reserved tickets and cannot undo this cancellation.
      </p>
      <form className="flex flex-wrap justify-end gap-3" onSubmit={(event) => {
        event.preventDefault()
        if (!(Date.parse(booking.event.eventDate) > Date.now())) onEventStarted()
        else onConfirm()
      }}>
        <button ref={keep} type="button" disabled={pending} onClick={onDismiss}
          className="min-h-11 rounded-lg border border-divider px-4 text-sm font-semibold hover:bg-background focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-60">
          Keep booking
        </button>
        <Button type="submit" isLoading={pending}>Confirm cancellation</Button>
      </form>
    </dialog>
  )
}
