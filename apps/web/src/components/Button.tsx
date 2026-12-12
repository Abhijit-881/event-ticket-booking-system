import type { ComponentPropsWithoutRef, FC } from 'react'

type ButtonProps = ComponentPropsWithoutRef<'button'> & {
  isLoading?: boolean
}

export const Button: FC<ButtonProps> = () => null
