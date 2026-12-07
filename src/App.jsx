import { useEffect, useState } from 'react'
import { CalendarDays, Database, Plus } from 'lucide-react'
import { db, loadRecords, result, saleNumber, todayLabel } from './data'
import { Modal, PaymentForm, ProductForm, SaleForm, SignInPage } from './forms'
import { Layout, pages } from './layout'
import { Overview } from './overview'
import { Inventory, Payments, Receipt, Sales } from './records'

const descriptions = {
  overview: 'Track your sales, payments, and inventory in one place.',
  sales: 'Record sales and look up past transactions.',
  inventory: 'Manage products, stock counts, and reorder levels.',
  payments: 'Track money received and settle outstanding sales.',
}
const actions = {
  overview: ['New sale', 'sale'], sales: ['New sale', 'sale'],
  inventory: ['Add product', 'product'], payments: ['Record payment', 'payment'],
}
const readPage = () => pages.find(({ key }) => `#${key}` === window.location.hash)?.key || 'overview'

export default function App() {
  const [session, setSession] = useState(db ? undefined : null)
  const authReady = session !== undefined
  const signedIn = Boolean(session)

  useEffect(() => {
    if (!db) return
    const { data: { subscription } } = db.auth.onAuthStateChange((_event, next) => setSession(next))
    return () => subscription.unsubscribe()
  }, [])

  useEffect(() => {
    if (!authReady) return
    function guardPage() {
      const { hash } = window.location
      const destination = signedIn ? (hash === '#signin' ? '#overview' : null) : '#signin'
      if (destination && hash !== destination) {
        window.location.replace(destination)
        window.scrollTo(0, 0)
      }
    }
    guardPage()
    window.addEventListener('hashchange', guardPage)
    return () => window.removeEventListener('hashchange', guardPage)
  }, [authReady, signedIn])

  if (!session) return <SignInPage authReady={authReady} />
  return <Dashboard key={session.user.id} session={session} />
}

function Dashboard({ session }) {
  const [page, setPage] = useState(readPage)
  const [workspace, setWorkspace] = useState(null)
  const [version, setVersion] = useState(0)
  const [modal, setModal] = useState(null)
  const [notice, setNotice] = useState(null)
  const records = workspace?.records
  const refresh = () => setVersion((current) => current + 1)

  useEffect(() => {
    const followHash = () => {
      if (window.location.hash === '#workspace') return
      setPage(readPage())
      window.scrollTo(0, 0)
    }
    window.addEventListener('hashchange', followHash)
    return () => window.removeEventListener('hashchange', followHash)
  }, [])

  useEffect(() => {
    let current = true
    loadRecords().then((data) => {
      if (current) setWorkspace({ records: data })
    }).catch((error) => {
      if (current) setWorkspace((previous) => ({ ...previous, error: error.message }))
    })
    return () => { current = false }
  }, [version])

  const title = pages.find((item) => item.key === page).title
  const [actionLabel, actionType] = actions[page]
  const open = (type, value) => { setNotice(null); setModal({ type, value }) }
  const close = () => setModal(null)
  const showSale = (id) => open('receipt', id)
  const showProduct = (product) => open('product', product)

  useEffect(() => { document.title = `${title} | Near Me Pharmacy` }, [title])

  async function signOut() {
    try {
      await result(db.auth.signOut({ scope: 'local' }))
    } catch (error) {
      setNotice({ text: error.message, error: true })
    }
  }

  function saved(text) {
    setModal((current) => current === modal ? null : current)
    setNotice({ text })
    refresh()
  }

  const emptyTitle = workspace?.error ? 'Records unavailable' : 'Loading records…'
  const dialogTitle = { sale: 'New sale', product: modal?.value ? 'Edit product' : 'Add product', payment: 'Record payment', receipt: saleNumber(modal?.value) }

  return <Layout page={page} user={session.user} onSignOut={signOut}>
    <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4 pb-1">
      <div>
        <p className="section-label mb-1.5">{page === 'overview' ? 'Operations dashboard' : 'Pharmacy workspace'}</p>
        <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">{title}</h1>
        <p className="mt-1.5 text-slate-600">{descriptions[page]}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {page === 'overview' && <span className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-slate-200 px-2.5 text-xs font-semibold text-slate-600 sm:px-3 sm:text-sm"><CalendarDays size={16} className="shrink-0 text-brand" aria-hidden="true" />{todayLabel()}</span>}
        <button type="button" className="primary" onClick={() => open(actionType)} disabled={!records}><Plus size={18} />{actionLabel}</button>
      </div>
    </div>

    {workspace?.error && <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-blue-200 bg-blue-50/80 px-4 py-3" role="alert">
      <div className="flex min-w-0 items-start gap-3"><Database size={19} className="mt-0.5 shrink-0 text-brand" /><div className="min-w-0"><p className="font-semibold">Could not load records</p><p className="break-words text-sm text-slate-700">{workspace.error}</p></div></div>
      <button type="button" className="text-link min-h-9" onClick={refresh}>Retry</button>
    </section>}
    {notice && <div className={`flex items-center justify-between gap-2 rounded-lg p-3 ${notice.error ? 'bg-red-50 text-red-800' : 'bg-emerald-50 text-emerald-800'}`} role={notice.error ? 'alert' : 'status'}>
      <span>{notice.text}</span><button type="button" className="font-semibold hover:underline" onClick={() => setNotice(null)}>Dismiss</button>
    </div>}

    {page === 'overview' && <Overview records={records} emptyTitle={emptyTitle} onSale={showSale} onProduct={showProduct} />}
    {page === 'sales' && <Sales records={records} emptyTitle={emptyTitle} onSale={showSale} />}
    {page === 'inventory' && <Inventory records={records} emptyTitle={emptyTitle} onProduct={showProduct} />}
    {page === 'payments' && <Payments records={records} emptyTitle={emptyTitle} onSale={showSale} />}

    {modal && <Modal key={modal.type} title={dialogTitle[modal.type]} close={close}>
      {modal.type === 'sale' && records && <SaleForm products={records.products} done={() => saved('Sale recorded.')} addProduct={() => open('product')} close={close} refresh={refresh} />}
      {modal.type === 'product' && records && <ProductForm product={modal.value} done={() => saved('Product saved.')} />}
      {modal.type === 'payment' && records && <PaymentForm sales={records.sales} saleId={modal.value} done={() => saved('Payment recorded.')} refresh={refresh} />}
      {modal.type === 'receipt' && records && <Receipt sale={records.sales.find(({ id }) => id === modal.value)} onPayment={() => open('payment', modal.value)} />}
    </Modal>}
  </Layout>
}
