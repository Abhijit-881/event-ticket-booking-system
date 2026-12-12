import type { FC } from 'react'
import { Button } from './Button'

type ErrorStateProps = {
  message: string
  retry?: { label: string; onClick: () => void }
}

export const ErrorState: FC<ErrorStateProps> = ({ message, retry }) => (
  <div className="flex flex-col items-start gap-3 rounded-lg border border-divider border-l-4 border-l-danger bg-surface p-4 text-left text-ink">
    <p role="alert" className="text-sm font-medium">
      {message}
    </p>
    {retry && (
      <Button type="button" onClick={retry.onClick}>
        {retry.label}
      </Button>
    )}
  </div>
)
