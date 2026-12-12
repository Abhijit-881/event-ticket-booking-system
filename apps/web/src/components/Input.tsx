import { useId, type ComponentPropsWithoutRef, type FC } from 'react'

type InputProps = ComponentPropsWithoutRef<'input'> & {
  label: string
  error?: string
}

export const Input: FC<InputProps> = ({
  id,
  label,
  error,
  className = '',
  'aria-describedby': describedBy,
  'aria-invalid': ariaInvalid,
  ...props
}) => {
  const generatedId = useId()
  const inputId = id ?? generatedId
  const errorId = `${generatedId}-error`
  const descriptionIds = error
    ? [describedBy, errorId].filter(Boolean).join(' ')
    : describedBy

  return (
    <div className="flex flex-col gap-1.5 text-left">
      <label htmlFor={inputId} className="text-sm font-medium text-ink">
        {label}
      </label>
      <input
        {...props}
        id={inputId}
        aria-invalid={error ? true : ariaInvalid}
        aria-describedby={descriptionIds}
        className={`min-h-11 w-full rounded-lg border border-secondary bg-surface px-3 py-2 text-base text-ink placeholder:text-secondary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:bg-background aria-invalid:border-danger ${className}`}
      />
      {error && (
        <p id={errorId} className="text-sm text-danger">
          {error}
        </p>
      )}
    </div>
  )
}
