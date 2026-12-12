import type { FC } from 'react'

type ErrorStateProps = {
  message: string
  retry?: { label: string; onClick: () => void }
}

export const ErrorState: FC<ErrorStateProps> = () => null
