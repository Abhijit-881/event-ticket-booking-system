import type { FC } from 'react'

type StatusBadgeProps = {
  status: 'confirmed' | 'cancelled' | 'available' | 'sold-out'
}

export const StatusBadge: FC<StatusBadgeProps> = () => null
