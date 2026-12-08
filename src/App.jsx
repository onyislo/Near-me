import { useEffect, useMemo, useState } from 'react'
import { CalendarDays, Database, Plus, WifiOff } from 'lucide-react'
import { CustomerDetails, CustomerForm, Customers, SupplierBill, SupplierBillForm, SupplierDetails, SupplierForm, SupplierPaymentForm, Suppliers } from './accounts'
import { billNumber, customerRecordLabel, db, loadRecords, rememberedAccountId, result, todayLabel, writeLiveRecord } from './data'
import { DeleteRecordForm, LinkCustomerForm, Modal, PaymentForm, ProductForm, RecordWriteAccess, SaleForm, SignInPage, StockForm } from './forms'
import { Invoices } from './invoices'
import { Layout, pages } from './layout'
import { clearOfflineCopy, queueOfflineEdit, resolveSyncBlock, saveOfflineCopy, syncOfflineEdits, useOfflineCopy } from './offline'
import { editLabels, projectRecords } from './offline-records'
import { Overview } from './overview'
import { RecordToast } from './record-toast'
import { Inventory, Payments, Receipt, Sales } from './records'

const descriptions = {
  overview: 'Track your sales, payments, and inventory in one place.',
  sales: 'Record a sale, see what was paid, and find past sales.',
  invoices: 'Create, find, and print customer invoices.',
  inventory: 'Add a new medicine or add units to one you already sell.',
  payments: 'Record money received from customers and see what they still owe.',
  suppliers: 'Keep track of supplier bills, what you paid, and what is still due.',
  customers: 'See who owes money and check each customer’s sales and payments.',
}
const actions = {
  overview: ['Record sale', 'sale'], sales: ['Record sale', 'sale'],
  invoices: ['Create invoice', 'sale'],
  inventory: ['Add medicine', 'product'], payments: ['Record customer payment', 'payment'],
  suppliers: ['Add supplier', 'supplier'],
  customers: ['Add customer', 'customer'],
}
const readPage = () => pages.find(({ key }) => `#${key}` === window.location.hash)?.key || 'overview'
const readDialogs = new Set(['receipt', 'customerDetails', 'supplierDetails', 'supplierBill'])
const syncedTime = new Intl.DateTimeFormat('en-KE', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Africa/Nairobi' })

export default function App() {
  const [session, setSession] = useState(db ? undefined : null)
  const [connection, setConnection] = useState(() => ({ online: navigator.onLine }))
  const accountId = session?.user.id ?? rememberedAccountId()
  const offlineCopy = useOfflineCopy(accountId)
  const { online } = connection
  const offlineUser = !online && offlineCopy?.user.id === accountId ? offlineCopy?.user : null
  const user = session?.user ?? offlineUser
  const authReady = online ? session !== undefined : offlineCopy !== undefined
  const signedIn = Boolean(user)

  useEffect(() => {
    const updateConnection = () => setConnection((previous) => previous.online === navigator.onLine ? previous : { online: navigator.onLine })
    window.addEventListener('online', updateConnection)
    window.addEventListener('offline', updateConnection)
    updateConnection()
    return () => {
      window.removeEventListener('online', updateConnection)
      window.removeEventListener('offline', updateConnection)
    }
  }, [])

  useEffect(() => {
    if (!db) return
    let active = true
    let authVersion = 0
    let lastAccount = rememberedAccountId()
    const { data: { subscription } } = db.auth.onAuthStateChange((event, next) => {
      authVersion += 1
      if (lastAccount && (event === 'SIGNED_OUT' || (next && next.user.id !== lastAccount))) clearOfflineCopy(lastAccount).catch(() => {})
      if (event === 'SIGNED_OUT' || next) lastAccount = next?.user.id
      setSession(next)
    })
    async function restoreSession() {
      const version = ++authVersion
      try {
        const { data, error } = await db.auth.getSession()
        if (active && version === authVersion && !error) setSession(data.session)
      } catch {}
    }
    window.addEventListener('online', restoreSession)
    return () => {
      active = false
      subscription.unsubscribe()
      window.removeEventListener('online', restoreSession)
    }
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

  if (!user) return <SignInPage authReady={authReady} online={online} />
  return <Dashboard key={user.id} user={user} connection={connection} offlineCopy={offlineCopy} />
}

function Dashboard({ user, connection, offlineCopy }) {
  const [page, setPage] = useState(readPage)
  const [invoiceId, setInvoiceId] = useState(null)
  const [workspace, setWorkspace] = useState(null)
  const [version, setVersion] = useState(0)
  const [modal, setModal] = useState(null)
  const [notice, setNotice] = useState(null)
  const [savingOfflineCopy, setSavingOfflineCopy] = useState(false)
  const [syncIssue, setSyncIssue] = useState('')
  const { online } = connection
  const offline = !online || workspace?.unreachable === true
  const local = useMemo(() => offlineCopy ? projectRecords(offlineCopy) : null, [offlineCopy])
  const records = local ?? workspace?.records
  const syncedAt = offlineCopy?.syncedAt ?? workspace?.syncedAt
  const keepOffline = Boolean(offlineCopy)
  const pending = offlineCopy?.changes.length ?? 0
  const hasPending = pending > 0
  const blocked = offlineCopy?.blocked
  const canWriteLive = online && offlineCopy !== undefined && workspace?.connection === connection && workspace.version === version && !workspace.error
  const canWrite = keepOffline || canWriteLive
  const canToggleOfflineCopy = !savingOfflineCopy && !hasPending && (keepOffline || Boolean(workspace?.records))
  const write = (operation, payload, expected) => keepOffline ? queueOfflineEdit(user.id, operation, payload, expected) : writeLiveRecord(operation, payload)
  const refresh = () => setVersion((current) => current + 1)

  useEffect(() => {
    const followHash = () => {
      if (window.location.hash === '#workspace') return
      const nextPage = readPage()
      setPage(nextPage)
      if (nextPage !== 'invoices') setInvoiceId(null)
      window.scrollTo(0, 0)
    }
    window.addEventListener('hashchange', followHash)
    return () => window.removeEventListener('hashchange', followHash)
  }, [])

  useEffect(() => {
    if (!online || hasPending) return
    let current = true
    loadRecords().then((data) => {
      if (current) setWorkspace({ records: data, syncedAt: Date.now(), connection, version })
    }).catch((error) => {
      if (current) setWorkspace((previous) => ({ ...previous, error: error.message, unreachable: error.status === 0 || error.status >= 500 }))
    })
    return () => { current = false }
  }, [connection, online, version, hasPending])

  useEffect(() => {
    if (!canWriteLive || !keepOffline || hasPending) return
    saveOfflineCopy(user, workspace).catch(() => setNotice({ text: 'Could not update the offline copy on this device.', error: true }))
  }, [canWriteLive, keepOffline, hasPending, user, workspace])

  useEffect(() => {
    if (!online || !hasPending || blocked) return
    let active = true
    async function sync() {
      try {
        await syncOfflineEdits(user.id)
        if (active) setSyncIssue('')
      } catch {
        if (active) setSyncIssue('Could not reach Supabase. Your changes are still saved on this device.')
      }
    }
    sync()
    const timer = window.setInterval(sync, 10000)
    return () => { active = false; window.clearInterval(timer) }
  }, [user.id, online, hasPending, blocked])

  const title = pages.find((item) => item.key === page).title
  const invoicePage = page === 'invoices'
  const [actionLabel, actionType] = actions[page]
  const open = (type, value) => {
    if (!canWrite && !readDialogs.has(type)) return
    setModal({ type, value })
  }
  const close = () => setModal(null)
  const showSale = (id) => open('receipt', id)
  const showProduct = (product) => open('product', product)
  const showStock = (id) => open('stock', id)
  const showSupplier = (id) => open('supplierDetails', id)
  const requestDelete = canWriteLive && !hasPending ? (target) => open('delete', target) : null

  useEffect(() => { document.title = `${title} | Near Me Pharmacy` }, [title])

  async function signOut() {
    if (hasPending) {
      setNotice({ text: 'Sync your pending changes before signing out.', error: true })
      return
    }
    clearOfflineCopy(user.id).catch(() => {})
    try {
      await result(db.auth.signOut({ scope: 'local' }))
    } catch (error) {
      setNotice({ text: error.message, error: true })
    }
  }

  async function toggleOfflineCopy() {
    if (!canToggleOfflineCopy) return
    setSavingOfflineCopy(true)
    try {
      if (keepOffline) await clearOfflineCopy(user.id)
      else await saveOfflineCopy(user, workspace, true)
      setNotice({ text: keepOffline ? 'Offline copy removed.' : 'Offline editing is ready on this device.' })
    } catch {
      setNotice({ text: 'Could not change offline storage on this device.', error: true })
    } finally {
      setSavingOfflineCopy(false)
    }
  }

  function saved(text) {
    return (outcome) => {
      setModal((current) => current === modal ? null : current)
      setNotice({ text: outcome?.queued ? 'Saved on this device. It will sync when connected.' : text })
      if (!outcome?.queued) refresh()
    }
  }

  function savedSale(outcome) {
    if (invoicePage) setInvoiceId(outcome?.queued ? null : outcome)
    saved(invoicePage ? 'Invoice created.' : 'Sale recorded.')(outcome)
  }

  function selectInvoice(id) {
    setInvoiceId(id)
    window.scrollTo(0, 0)
  }

  async function reviewSync(discard = false) {
    if (discard && !window.confirm('Remove this rejected change from this device? It was not saved to the server.')) return
    try {
      if (blocked) await resolveSyncBlock(user.id, blocked.id, discard)
      if (online && !discard) await syncOfflineEdits(user.id)
      setSyncIssue('')
    } catch {
      setSyncIssue('Sync could not complete. Your changes are still saved on this device.')
    }
  }

  const emptyTitle = offline ? 'No saved records available' : workspace?.error ? 'Records unavailable' : 'Loading records…'
  const bill = ['supplierBill', 'supplierPayment'].includes(modal?.type) ? records?.bills.find(({ id }) => id === modal.value) : null
  const supplier = records?.suppliers.find(({ id }) => id === (bill?.supplier_id ?? modal?.value))
  const customer = modal?.type === 'customerDetails' ? records?.customers.find(({ id }) => id === modal.value) : null
  const receipt = modal?.type === 'receipt' ? records?.sales.find(({ id }) => id === modal.value) : null
  const dialogTitle = {
    sale: invoicePage ? 'New invoice' : 'New sale', product: modal?.value ? 'Edit medicine' : 'Add medicine', stock: 'Change stock',
    payment: 'Record customer payment', receipt: receipt ? customerRecordLabel(receipt) : 'Sale details', linkCustomer: 'Link customer to sale', delete: 'Delete record',
    customer: 'Add customer', customerDetails: customer?.name || 'Customer',
    supplier: 'Add supplier', supplierDetails: supplier?.name || 'Supplier',
    newBill: 'Record supplier bill', supplierBill: billNumber(modal?.value), supplierPayment: 'Record supplier payment',
  }

  return <><Layout page={page} user={user} onSignOut={signOut} offlineAccess={{ checked: keepOffline, disabled: !canToggleOfflineCopy, toggle: toggleOfflineCopy }}>
    <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4 pb-1">
      <div>
        <p className="section-label mb-1.5">{page === 'overview' ? 'Operations dashboard' : 'Pharmacy workspace'}</p>
        <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">{title}</h1>
        <p className="mt-1.5 text-slate-600">{descriptions[page]}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {page === 'overview' && <span className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-slate-200 px-2.5 text-xs font-semibold text-slate-600 sm:px-3 sm:text-sm"><CalendarDays size={16} className="shrink-0 text-brand" aria-hidden="true" />{todayLabel()}</span>}
        <button type="button" className="primary" onClick={() => open(actionType)} disabled={!canWrite}><Plus size={18} />{actionLabel}</button>
        {page === 'suppliers' && records?.suppliers.length > 0 && <button type="button" className="secondary" disabled={!canWrite} onClick={() => open('newBill')}>Record supplier bill</button>}
      </div>
    </div>

    {offline && <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3" role="status">
      <div className="flex min-w-0 items-start gap-3"><WifiOff size={19} className="mt-0.5 shrink-0 text-amber-800" aria-hidden="true" /><div>
        <p className="font-semibold">Offline{keepOffline ? ' · Edits save on this device' : ''}</p>
        {keepOffline ? <p className="text-sm text-slate-700">Last synced {syncedTime.format(syncedAt)} (Nairobi time). Changes sync when the connection returns.</p>
          : <p className="text-sm text-slate-700">Choose <strong>Keep an offline copy</strong> in your account menu after records have loaded to edit offline.</p>}
      </div></div>
      {online && !hasPending && <button type="button" className="text-link min-h-9" onClick={refresh}>Retry connection</button>}
    </section>}
    {hasPending && <section className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-3" aria-label="Pending sync">
      <p role="status" className="font-semibold">{pending} {pending === 1 ? 'change' : 'changes'} waiting to sync{blocked ? ' · Needs attention' : ''}</p>
      <p className="text-sm text-slate-700">Totals include pending changes and may change after syncing.</p>
      {blocked && <p role="alert" className="mt-1 text-sm text-red-800">{editLabels[offlineCopy.changes.find(({ id }) => id === blocked.id)?.operation]}: {blocked.message}</p>}
      {syncIssue && !blocked && <p className="mt-1 text-sm text-slate-700">{syncIssue}</p>}
      <div className="mt-1 flex flex-wrap gap-x-4">
        {online && <button type="button" className="text-link min-h-9" onClick={() => reviewSync()}>Retry sync</button>}
        {blocked?.rejected && <button type="button" className="text-link min-h-9" onClick={() => reviewSync(true)}>Remove rejected change</button>}
      </div>
    </section>}
    {!offline && workspace?.error && <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-blue-200 bg-blue-50/80 px-4 py-3" role="alert">
      <div className="flex min-w-0 items-start gap-3"><Database size={19} className="mt-0.5 shrink-0 text-brand" /><div className="min-w-0"><p className="font-semibold">Could not load records</p><p className="break-words text-sm text-slate-700">{workspace.error}</p></div></div>
      <button type="button" className="text-link min-h-9" onClick={refresh}>Retry</button>
    </section>}
    {page === 'overview' && <Overview records={records} emptyTitle={emptyTitle} onSale={showSale} onProduct={canWrite ? showProduct : undefined} readOnly={!canWriteLive || hasPending} />}
    {page === 'sales' && <Sales records={records} emptyTitle={emptyTitle} onSale={showSale} />}
    {invoicePage && <Invoices records={records} emptyTitle={emptyTitle} selectedId={invoiceId} onSelect={selectInvoice} onPayment={canWrite ? (id) => open('payment', id) : undefined} />}
    {page === 'inventory' && <Inventory records={records} emptyTitle={emptyTitle} onProduct={canWrite ? showProduct : undefined} onStock={canWrite ? showStock : undefined} />}
    {page === 'payments' && <Payments records={records} emptyTitle={emptyTitle} onSale={showSale} />}
    {page === 'suppliers' && <Suppliers records={records} emptyTitle={emptyTitle} onSupplier={showSupplier} />}
    {page === 'customers' && <Customers records={records} emptyTitle={emptyTitle} onCustomer={(id) => open('customerDetails', id)} />}

    {modal && <RecordWriteAccess.Provider value={{ canWrite, write, requestDelete }}><Modal key={modal.type} title={dialogTitle[modal.type]} close={close}>
      {modal.type === 'delete' && <DeleteRecordForm target={modal.value} done={saved('Record deleted.')} close={close} />}
      {modal.type === 'sale' && records && <SaleForm label={invoicePage ? 'Create invoice' : undefined} products={records.products} customers={records.customers} done={savedSale} addProduct={() => open('product')} close={close} refresh={refresh} />}
      {modal.type === 'product' && records && <ProductForm product={modal.value} done={saved('Medicine saved.')} />}
      {modal.type === 'stock' && records && <StockForm product={records.products.find(({ id }) => id === modal.value)} done={saved('Stock updated.')} refresh={refresh} />}
      {modal.type === 'payment' && records && <PaymentForm sales={records.sales} saleId={modal.value} done={saved('Payment recorded.')} refresh={refresh} />}
      {modal.type === 'receipt' && records && <Receipt sale={receipt} onPayment={canWrite ? () => open('payment', modal.value) : undefined} onLinkCustomer={canWrite ? () => open('linkCustomer', modal.value) : undefined} />}
      {modal.type === 'linkCustomer' && records && <LinkCustomerForm customers={records.customers} saleId={modal.value} done={saved('Customer linked to sale.')} close={close} />}
      {modal.type === 'customer' && <CustomerForm products={records?.products} done={saved('Customer added.')} />}
      {modal.type === 'customerDetails' && <CustomerDetails customer={customer} onSale={showSale} />}
      {modal.type === 'supplier' && <SupplierForm products={records?.products} done={saved('Supplier added.')} />}
      {modal.type === 'supplierDetails' && <SupplierDetails supplier={supplier} onAddBill={canWrite ? () => open('newBill', modal.value) : undefined} onBill={(id) => open('supplierBill', id)} />}
      {modal.type === 'newBill' && records && <SupplierBillForm suppliers={records.suppliers} products={records.products} supplierId={modal.value} done={saved('Supplier bill recorded.')} />}
      {modal.type === 'supplierBill' && <SupplierBill bill={bill} supplier={supplier} onPayment={canWrite ? () => open('supplierPayment', modal.value) : undefined} />}
      {modal.type === 'supplierPayment' && <SupplierPaymentForm bill={bill} supplier={supplier} done={saved('Supplier payment recorded.')} refresh={refresh} />}
    </Modal></RecordWriteAccess.Provider>}
  </Layout><RecordToast notice={notice} setNotice={setNotice} /></>
}
