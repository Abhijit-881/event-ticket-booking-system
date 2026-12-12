import type { FC } from 'react'

type EmptyStateProps = {
  title: string
  description: string
  action?: { label: string; onClick: () => void }
}

export const EmptyState: FC<EmptyStateProps> = () => null
