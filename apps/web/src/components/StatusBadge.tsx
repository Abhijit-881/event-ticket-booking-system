import type { FC } from 'react'

type StatusBadgeProps = {
  status: 'confirmed' | 'cancelled' | 'available' | 'sold-out'
}

const treatments = {
  confirmed: {
    label: 'Confirmed',
    background: 'bg-success/10',
    dot: 'bg-success',
  },
  cancelled: {
    label: 'Cancelled',
    background: 'bg-divider',
    dot: 'bg-secondary',
  },
  available: {
    label: 'Available',
    background: 'bg-primary/10',
    dot: 'bg-primary',
  },
  'sold-out': { label: 'Sold out', background: 'bg-warning/10', dot: 'bg-warning' },
} satisfies Record<
  StatusBadgeProps['status'],
  { label: string; background: string; dot: string }
>

export const StatusBadge: FC<StatusBadgeProps> = ({ status }) => {
  const { label, background, dot } = treatments[status]

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium text-ink ${background}`}
    >
      <span aria-hidden="true" className={`size-1.5 rounded-full ${dot}`} />
      {label}
    </span>
  )
}
