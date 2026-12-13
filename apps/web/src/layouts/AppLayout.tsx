import type { FC, ReactNode } from 'react'

type AppLayoutProps = {
  header?: ReactNode
  children: ReactNode
  portal?: 'public' | 'customer' | 'admin'
  holographicLogin?: boolean
}

export const AppLayout: FC<AppLayoutProps> = ({ header, children, portal = 'public', holographicLogin }) => (
  <div data-portal={portal} data-holographic-login={holographicLogin || undefined} className={portal === 'public' ? 'app-frame public-frame' : 'app-frame workspace-frame'}>
    <a href="#main-content" className="skip-link">Skip to content</a>
    {header != null && (
      <header className="app-rail">{header}</header>
    )}
    <main id="main-content" tabIndex={-1} className="app-content">{children}</main>
  </div>
)
