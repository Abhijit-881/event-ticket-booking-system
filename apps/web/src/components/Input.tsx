import type { ComponentPropsWithoutRef, FC } from 'react'

type InputProps = ComponentPropsWithoutRef<'input'> & {
  label: string
  error?: string
}

export const Input: FC<InputProps> = () => null
