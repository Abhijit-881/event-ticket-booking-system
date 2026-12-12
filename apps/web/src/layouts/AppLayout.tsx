import type { FC, ReactNode } from 'react'

type AppLayoutProps = {
  header?: ReactNode
  children: ReactNode
}

const container = 'mx-auto w-full max-w-6xl px-4 sm:px-6 lg:px-8'

export const AppLayout: FC<AppLayoutProps> = ({ header, children }) => (
  <div className="min-h-svh bg-background text-left font-sans text-base text-ink scheme-light">
    {header != null && (
      <header className="border-b border-divider bg-surface">
        <div className={`${container} py-4`}>{header}</div>
      </header>
    )}
    <main className={`${container} py-6 sm:py-8`}>{children}</main>
  </div>
)
