import { useRef, useState } from 'react'
import { Box, FileText, LayoutGrid, LogOut, Menu, ReceiptText, Truck, UserRound, UsersRound, Wallet, X } from 'lucide-react'
import { InstallApp } from './install'

export const pages = [
  { key: 'overview', title: 'Overview', icon: LayoutGrid },
  { key: 'sales', title: 'Sales', icon: ReceiptText },
  { key: 'invoices', title: 'Invoices', icon: FileText },
  { key: 'inventory', title: 'Stock', icon: Box },
  { key: 'customers', title: 'Customers', icon: UsersRound },
  { key: 'suppliers', title: 'Suppliers', icon: Truck },
  { key: 'payments', title: 'Payments', icon: Wallet },
]

function Brand({ onNavigate }) {
  return <a href="#overview" onClick={onNavigate} className="inline-flex shrink-0 items-center gap-2.5" aria-label="Near Me Pharmacy overview">
    <img src={`${import.meta.env.BASE_URL}mark.svg`} alt="" width="36" height="36" className="size-9 shrink-0 sm:size-10" />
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

export function Layout({ page, user, onSignOut, offlineAccess, children }) {
  const menu = useRef(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const { email } = user
  const handle = email?.split(/[@._+-]/)[0] || 'Staff'
  const name = handle.charAt(0).toUpperCase() + handle.slice(1)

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
        <details className="relative shrink-0">
          <summary className="secondary cursor-pointer list-none px-2.5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand sm:px-3.5 [&::-webkit-details-marker]:hidden" aria-label={`${name} account`}>
            <UserRound size={17} className="shrink-0" aria-hidden="true" /><span className="max-w-16 truncate sm:max-w-28">{name}</span>
          </summary>
          <div className="panel absolute right-0 top-full mt-2 w-52 space-y-2 p-2 shadow-lg">
            {email && <p className="break-words border-b border-slate-100 px-2 pb-2 pt-1 text-xs text-slate-600">{email}</p>}
            <div className="space-y-1 border-b border-slate-100 px-2 pb-2">
              <label className="flex items-start gap-2 text-xs font-semibold">
                <input type="checkbox" className="size-4 shrink-0 accent-brand" checked={offlineAccess.checked} disabled={offlineAccess.disabled}
                  aria-describedby="offline-copy-help" onChange={offlineAccess.toggle} />
                Keep an offline copy
              </label>
              <p id="offline-copy-help" className="text-xs text-slate-600">Lets you edit offline and sync later. Use only on a trusted device.</p>
            </div>
            <button type="button" className="flex min-h-10 w-full items-center gap-2 rounded-lg px-2 text-left font-semibold text-slate-700 hover:bg-blue-50 hover:text-brand" onClick={onSignOut}>
              <LogOut size={16} aria-hidden="true" />Sign out
            </button>
          </div>
        </details>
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
          <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-full bg-blue-50 text-brand"><UserRound size={17} /></span>
          <div className="min-w-0"><p className="truncate text-xs font-semibold">{name}</p>{email && <p className="mt-0.5 truncate text-xs text-slate-600" title={email}>{email}</p>}</div>
        </div>
      </div>
    </dialog>
    <main id="workspace" tabIndex={-1} className="workspace-width scroll-mt-20 space-y-5 py-6 sm:space-y-6 sm:py-9">
      {children}
      <footer className="flex flex-wrap justify-between gap-2 border-t border-slate-200 pt-4 text-xs text-slate-600">
        <span>Near Me Pharmacy</span><span>Sales, payments &amp; inventory</span>
        <InstallApp />
      </footer>
    </main>
  </>
}
