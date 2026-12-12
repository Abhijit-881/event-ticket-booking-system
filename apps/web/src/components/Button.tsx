import type { ComponentPropsWithRef, FC } from 'react'

type ButtonProps = ComponentPropsWithRef<'button'> & {
  isLoading?: boolean
}

export const Button: FC<ButtonProps> = ({
  children,
  className = '',
  disabled,
  isLoading,
  ref,
  'aria-busy': ariaBusy,
  ...props
}) => (
  <button
    {...props}
    ref={ref}
    disabled={disabled || isLoading}
    aria-busy={isLoading ? true : ariaBusy}
    className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white enabled:hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60 ${className}`}
  >
    {isLoading && (
      <span
        aria-hidden="true"
        className="size-4 shrink-0 rounded-full border-2 border-current border-r-transparent motion-safe:animate-spin"
      />
    )}
    {children}
  </button>
)
