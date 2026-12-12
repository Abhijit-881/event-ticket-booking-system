import type { FC } from 'react'
import { Button } from './Button'

type EmptyStateProps = {
  title: string
  description: string
  action?: { label: string; onClick: () => void }
}

export const EmptyState: FC<EmptyStateProps> = ({ title, description, action }) => (
  <section className="flex flex-col items-center gap-3 rounded-lg border border-divider bg-surface px-4 py-8 text-center sm:px-8">
    <h2 className="text-lg font-semibold text-ink">{title}</h2>
    <p className="text-sm text-secondary">{description}</p>
    {action && (
      <Button type="button" onClick={action.onClick}>
        {action.label}
      </Button>
    )}
  </section>
)
