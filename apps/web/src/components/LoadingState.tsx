import type { FC } from 'react'

export const LoadingState: FC<{ message: string }> = ({ message }) => (
  <div role="status" className="flex items-center gap-3 py-4 text-sm text-ink">
    <span
      aria-hidden="true"
      className="size-5 shrink-0 rounded-full border-2 border-primary border-r-transparent motion-safe:animate-spin"
    />
    <span>{message}</span>
  </div>
)
