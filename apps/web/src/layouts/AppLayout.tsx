import type { FC, ReactNode } from 'react'

type AppLayoutProps = {
  header?: ReactNode
  children: ReactNode
  workspace?: boolean
}

export const AppLayout: FC<AppLayoutProps> = ({ header, children, workspace = false }) => (
  <div className={workspace ? 'app-frame workspace-frame' : 'app-frame public-frame'}>
    <a href="#main-content" className="skip-link">Skip to content</a>
    {header != null && (
      <header className="app-rail">{header}</header>
    )}
    <main id="main-content" tabIndex={-1} className="app-content">{children}</main>
  </div>
)
