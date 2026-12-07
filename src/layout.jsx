import { useRef, useState } from 'react'
import { Box, LayoutGrid, LogIn, LogOut, Menu, ReceiptText, Wallet, X } from 'lucide-react'

export const pages = [
  { key: 'overview', title: 'Overview', icon: LayoutGrid },
  { key: 'sales', title: 'Sales & Records', icon: ReceiptText },
  { key: 'inventory', title: 'Inventory', icon: Box },
  { key: 'payments', title: 'Payments', icon: Wallet },
]

function Brand({ onNavigate }) {
  return <a href="#overview" onClick={onNavigate} className="inline-flex shrink-0 items-center gap-2.5" aria-label="Near Me Pharmacy overview">
    <img src="/mark.svg" alt="" width="36" height="36" className="size-9 shrink-0 sm:size-10" />
    <span className="whitespace-nowrap leading-tight">
      <strong className="block text-base font-bold tracking-tight sm:text-lg">Near Me</strong>
      <small className="block text-[0.6rem] font-bold uppercase tracking-[0.18em] text-brand">Pharmacy</small>
    </span>
  </a>
}

function Navigation({ page, onNavigate }) {
  return <nav aria-label="Main navigation" className="space-y-1.5">
    {pages.map(({ key, title, icon: Icon }) => <a key={key} href={`#${key}`} onClick={onNavigate} aria-current={page === key ? 'page' : undefined}
      className={`flex min-h-12 items-center gap-3 rounded-lg px-3 font-semibold transition-colors ${page === key ? 'bg-blue-50 text-brand' : 'text-slate-700 hover:bg-slate-50 hover:text-brand'}`}>
      <Icon size={19} strokeWidth={1.8} aria-hidden="true" />{title}
    </a>)}
  </nav>
}

export function Layout({ page, session, authReady, configured, onAccount, children }) {
  const menu = useRef(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const email = session?.user.email
  const accountLabel = !configured ? 'Connect' : session ? 'Sign out' : 'Sign in'
  const AccountIcon = session ? LogOut : LogIn

  function openMenu() {
    if (menu.current.open) return
    menu.current.showModal()
    setMenuOpen(true)
  }

  function closeMenu() {
    menu.current.close()
    setMenuOpen(false)
  }

  return <>
    <a href="#workspace" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-30 focus:rounded-lg focus:bg-white focus:p-3">Skip to workspace</a>
    <header className="sticky top-0 z-10 border-b border-slate-200 bg-white">
      <div className="workspace-width flex min-h-16 items-center justify-between gap-2 sm:min-h-[4.5rem]">
        <div className="flex items-center gap-2.5 sm:gap-4">
          <button type="button" className="icon-button" aria-label="Open navigation menu" aria-haspopup="dialog"
            aria-controls="workspace-menu" aria-expanded={menuOpen} onClick={openMenu}>
            <Menu size={21} aria-hidden="true" />
          </button>
          <Brand />
        </div>
        <div className="flex shrink-0 items-center gap-4">
          <span className="hidden items-center gap-2 text-xs font-semibold text-slate-600 md:inline-flex">
            {session && <span className="size-2 rounded-full bg-emerald-500" />}{session ? 'Signed in' : 'Staff workspace'}
          </span>
          <button type="button" className="secondary" onClick={onAccount} disabled={!authReady}>
            <AccountIcon size={16} aria-hidden="true" />{accountLabel}
          </button>
        </div>
      </div>
    </header>
    <dialog ref={menu} id="workspace-menu" aria-labelledby="workspace-menu-title" className="navigation-drawer"
      onClose={() => setMenuOpen(false)} onClick={(event) => { if (event.target === event.currentTarget) closeMenu() }}>
      <div className="flex min-h-full flex-col gap-7 p-5 sm:p-6">
        <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-5">
          <Brand onNavigate={closeMenu} />
          <button type="button" className="icon-button" aria-label="Close navigation menu" onClick={closeMenu}><X size={20} aria-hidden="true" /></button>
        </div>
        <div>
          <h2 id="workspace-menu-title" className="section-label mb-3 px-3">Workspace</h2>
          <Navigation page={page} onNavigate={closeMenu} />
        </div>
        <div className="mt-auto flex min-w-0 items-center gap-3 border-t border-slate-100 pt-5">
          <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-full bg-blue-50 text-xs font-bold text-brand">{email ? email[0].toUpperCase() : 'NM'}</span>
          <div className="min-w-0"><p className="truncate text-xs font-semibold" title={email}>{email || 'Near Me Pharmacy'}</p><p className="mt-0.5 text-xs text-slate-600">{session ? 'Signed in' : 'Staff workspace'}</p></div>
        </div>
      </div>
    </dialog>
    <main id="workspace" tabIndex={-1} className="workspace-width scroll-mt-20 space-y-5 py-6 sm:space-y-6 sm:py-9">
      {children}
      <footer className="flex flex-wrap justify-between gap-2 border-t border-slate-200 pt-4 text-xs text-slate-600">
        <span>Near Me Pharmacy</span><span>Sales, payments &amp; inventory</span>
      </footer>
    </main>
  </>
}
