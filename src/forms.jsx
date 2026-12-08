import { createContext, useContext, useEffect, useId, useRef, useState } from 'react'
import { LazyMotion, domAnimation, m, useReducedMotion } from 'framer-motion'
import { Eye, EyeOff, Plus, Trash2, X } from 'lucide-react'
import { cents, db, methods, money, result, saleNumber, writeLiveRecord } from './data'
import { InstallApp } from './install'

export const RecordWriteAccess = createContext({ canWrite: true, write: writeLiveRecord })
export const useRecordWrite = () => useContext(RecordWriteAccess).write

export function Modal({ title, close, children }) {
  const dialog = useRef(null)
  useEffect(() => {
    const element = dialog.current
    element.showModal()
    return () => element.close()
  }, [])
  return <dialog ref={dialog} onClose={close} aria-labelledby="modal-title" className="m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-lg overflow-y-auto rounded-2xl p-0 text-ink shadow-xl backdrop:bg-slate-950/45">
    <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-3.5">
      <h2 id="modal-title" className="text-lg font-bold">{title}</h2>
      <button type="button" className="grid size-9 place-items-center rounded-lg text-slate-600 hover:bg-slate-100" aria-label="Close dialog" onClick={() => dialog.current.close()}><X size={19} /></button>
    </div>
    <div className="p-5">{children}</div>
  </dialog>
}

export function Form({ save, done, label, disabled, onError, children }) {
  const { canWrite } = useContext(RecordWriteAccess)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function submit(event) {
    event.preventDefault()
    if (busy || disabled || !canWrite) return
    const values = new FormData(event.currentTarget)
    setBusy(true)
    setError('')
    try {
      const saved = await save(values)
      done?.(saved)
    } catch (cause) {
      setError(cause.message)
      onError?.()
    } finally {
      setBusy(false)
    }
  }
  return <form onSubmit={submit}>
    {!canWrite && <p role="status" className="mb-3 rounded-lg bg-amber-50 p-3 text-amber-900">Load live records or enable an offline copy before saving.</p>}
    <fieldset disabled={busy || disabled || !canWrite} className="min-w-0 space-y-4">
      {children}
      {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{error}</p>}
      <button type="submit" className="primary w-full sm:w-auto">{busy ? 'Please wait…' : label}</button>
    </fieldset>
  </form>
}

export function Field({ label, hint, children, ...props }) {
  return <label className="label">
    <span>{label}</span>{children || <input className="field" {...props} />}
    {hint && <span className="block text-xs font-normal text-slate-600">{hint}</span>}
  </label>
}

export function MethodField() {
  return <Field label="Payment method"><select className="field" name="method">{methods.map((method) => <option key={method}>{method}</option>)}</select></Field>
}

export function ContactFields({ kind }) {
  return <>
    <Field label={`${kind} name`} name="name" maxLength={100} required />
    <Field label="Phone number (optional)" name="phone" type="tel" maxLength={40} />
  </>
}

function CustomerField({ customers, selected, onChange, required, allowNew }) {
  return <Field label={required ? 'Customer' : 'Customer (optional)'} hint={required ? 'Choose a customer so you can track what they owe.' : undefined}>
    <select className="field" value={selected} onChange={(event) => onChange(event.target.value)} required={required}>
      <option value="">{required ? 'Choose a customer' : 'Walk-in (no name)'}</option>
      {allowNew && <option value="new">Add a new customer</option>}
      {customers.map((customer) => <option key={customer.id} value={customer.id}>{customer.name}{customer.phone ? ` · ${customer.phone}` : ''}</option>)}
    </select>
  </Field>
}

function PasswordField() {
  const id = useId()
  const [visible, setVisible] = useState(false)
  const Icon = visible ? EyeOff : Eye
  const label = visible ? 'Hide password' : 'Show password'

  return <div className="label">
    <label htmlFor={id}>Password</label>
    <div className="relative">
      <input id={id} className="field min-h-11 pr-12 [&::-ms-reveal]:hidden" name="password" type={visible ? 'text' : 'password'} autoComplete="current-password" required />
      <button type="button" aria-label={label} aria-controls={id} title={label} onClick={() => setVisible(!visible)}
        className="absolute inset-y-0 right-0 grid w-11 place-items-center rounded-r-lg text-slate-600 hover:bg-blue-50 hover:text-brand">
        <Icon size={19} aria-hidden="true" />
      </button>
    </div>
  </div>
}

export function SignInPage({ authReady, online }) {
  const reduceMotion = useReducedMotion()
  useEffect(() => {
    if (authReady) document.title = 'Staff sign-in | Near Me Pharmacy'
  }, [authReady])

  return <main className="grid min-h-dvh place-items-center bg-slate-50 px-4 py-8">
    <LazyMotion features={domAnimation}><m.section className="panel w-full max-w-md space-y-5 p-6 sm:p-8"
      initial={reduceMotion ? false : { opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.18 }}>
      <div className="flex items-center gap-3">
        <img src={`${import.meta.env.BASE_URL}mark.svg`} alt="" width="44" height="44" className="size-11" />
        <p className="text-lg font-bold tracking-tight">Near Me Pharmacy</p>
      </div>
      {!authReady ? <p className="text-slate-600" role="status">Checking your session…</p> : <>
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Staff sign-in</h1>
          <p className="mt-1 text-slate-600">Sign in to open the pharmacy dashboard.</p>
        </div>
        {!db && <p role="alert" className="rounded-lg bg-blue-50 p-3 text-slate-700">Sign-in is unavailable until the Supabase project URL and publishable key are configured.</p>}
        {db && online === false && <p role="status" className="rounded-lg bg-blue-50 p-3 text-slate-700">You’re offline. Connect to the internet to sign in.</p>}
        <Form label="Sign in" disabled={!db || online === false} save={(values) => result(db.auth.signInWithPassword({ email: values.get('email').trim(), password: values.get('password') }))}>
          <Field label="Email" name="email" type="email" autoComplete="username" defaultValue="admin@nearme.co.ke" required />
          <PasswordField />
        </Form>
      </>}
      <InstallApp />
    </m.section></LazyMotion>
  </main>
}

export function ProductForm({ product, done }) {
  const write = useRecordWrite()
  async function save(values) {
    const name = values.get('name').trim()
    if (!name) throw new Error('Enter the medicine name.')
    const sku = values.get('sku').trim() || null
    const price = Number(values.get('price'))
    const reorder = Number(values.get('reorder'))
    if (product) {
      return write('update_product', { p_product_id: product.id, p_name: name, p_sku: sku, p_price: price, p_reorder_level: reorder, p_stock_change: 0 },
        { name: product.name, sku: product.sku, price: product.price, reorder_level: product.reorder_level })
    }
    return write('add_product', { name, sku, price, stock: Number(values.get('stock')), reorder_level: reorder })
  }
  return <Form label={product ? 'Save changes' : 'Add medicine'} save={save} done={done}>
    <Field label="Medicine name" name="name" placeholder="e.g. Paracetamol 500 mg" maxLength={100} defaultValue={product?.name} required />
    <Field label="Selling price per unit (KSh)" name="price" type="number" min="0" max="99999999.99" step="0.01" defaultValue={product?.price} required />
    {!product && <Field label="Units in stock now" name="stock" type="number" min="0" max="10000000" defaultValue="0" hint="Count stock the way you sell it: by tablet, pack or bottle." required />}
    <details className="space-y-3 rounded-lg border border-slate-200 p-3">
      <summary className="cursor-pointer font-medium text-slate-700">Item code and low-stock reminder</summary>
      <Field label="Item code (optional)" name="sku" maxLength={40} defaultValue={product?.sku || ''} />
      <Field label="Show a low-stock alert when this many units are left" name="reorder" type="number" min="0" max="10000000" defaultValue={product?.reorder_level ?? 5} required />
    </details>
  </Form>
}

export function StockForm({ product, done, refresh }) {
  const write = useRecordWrite()
  const [direction, setDirection] = useState('add')
  const [quantity, setQuantity] = useState('')
  if (!product) return <p className="text-slate-600">This medicine is no longer available.</p>
  const removing = direction === 'remove'
  const limit = removing ? product.stock : 10000000 - product.stock
  const after = product.stock + (removing ? -1 : 1) * Number(quantity)
  return <Form label={removing ? 'Remove stock' : 'Add stock'} done={done} onError={refresh} save={() => write('change_stock', {
    p_product_id: product.id, p_change: (removing ? -1 : 1) * Number(quantity),
  })}>
    <p className="break-words text-slate-600"><strong className="text-ink">{product.name}</strong> · {product.stock} units in stock now</p>
    <Field label="What do you want to do?"><select className="field" value={direction} onChange={(event) => { setDirection(event.target.value); setQuantity('') }}>
      <option value="add">Add units</option><option value="remove" disabled={!product.stock}>Remove units</option>
    </select></Field>
    <Field label={removing ? 'Units to remove' : 'Units to add'} type="number" min="1" max={limit} step="1" value={quantity} onChange={(event) => setQuantity(event.target.value)} required />
    {Number.isInteger(Number(quantity)) && Number(quantity) > 0 && Number(quantity) <= limit && <p className="rounded-lg bg-blue-50 p-3 text-brand">In stock after saving: <strong>{after} units</strong></p>}
  </Form>
}

export function SaleForm({ products, customers, done, addProduct, close, refresh }) {
  const write = useRecordWrite()
  const [lines, setLines] = useState([{ key: 1, id: '', quantity: '1' }])
  const nextKey = useRef(2)
  const [payment, setPayment] = useState('full')
  const [customer, setCustomer] = useState('')
  const [paid, setPaid] = useState('')
  const available = products.filter((product) => product.stock > 0)
  const inStock = new Map(available.map((product) => [product.id, product]))
  const selectedProducts = new Set(lines.map((line) => line.id))
  const total = lines.reduce((sum, line) => sum + cents(inStock.get(line.id)?.price ?? 0) * Number(line.quantity), 0)
  const paymentChoice = total === 0 || (payment === 'part' && total < 2) ? 'full' : payment
  const amountPaid = paymentChoice === 'full' ? total : paymentChoice === 'part' ? cents(paid) : 0
  const balance = total - amountPaid
  const changeLine = (key, values) => setLines((previous) => previous.map((line) => line.key === key ? { ...line, ...values } : line))

  async function save(values) {
    const items = lines.map((line) => ({ product_id: line.id, quantity: Number(line.quantity), unit_price: inStock.get(line.id)?.price }))
    const newName = customer === 'new' ? values.get('name').trim() : null
    if (customer === 'new' && !newName) throw new Error('Enter the customer name.')
    return write('create_sale', {
      p_items: items, p_reference: values.get('reference').trim(), p_paid: amountPaid / 100, p_method: values.get('method'),
      p_customer_id: customer && customer !== 'new' ? customer : null,
      p_customer_name: newName, p_customer_phone: newName ? values.get('phone').trim() || null : null,
    })
  }

  if (!available.length) return <div className="space-y-3">
    <p className="text-slate-600">There are no medicines to sell yet. Add a medicine with stock or add units to a medicine you already have.</p>
    {products.length ? <a href="#inventory" className="text-link" onClick={close}>Go to Stock</a> : <button type="button" className="primary" onClick={addProduct}>Add medicine</button>}
  </div>

  return <Form label="Record sale" done={done} save={save} onError={refresh}>
    {lines.map((line, index) => <div key={line.key} className="grid grid-cols-[minmax(0,1fr)_4.75rem_auto] items-end gap-2">
      <Field label={`Medicine ${index + 1}`}>
        <select className="field" value={line.id} onChange={(event) => changeLine(line.key, { id: event.target.value, quantity: '1' })} required>
          <option value="">Choose medicine</option>
          {available.filter((product) => product.id === line.id || !selectedProducts.has(product.id))
            .map((product) => <option key={product.id} value={product.id}>{product.name}{product.sku ? ` · ${product.sku}` : ''} ({product.stock} left)</option>)}
        </select>
      </Field>
      <Field label="Units" type="number" min="1" max={Math.min(10000, inStock.get(line.id)?.stock ?? 10000)} value={line.quantity} onChange={(event) => changeLine(line.key, { quantity: event.target.value })} required />
      <button type="button" className="grid size-10 place-items-center rounded-lg text-slate-600 hover:bg-slate-100" disabled={lines.length === 1} aria-label={`Remove medicine ${index + 1}`} onClick={() => setLines(lines.filter((item) => item.key !== line.key))}><Trash2 size={17} /></button>
    </div>)}
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-slate-50 px-3 py-2">
      <button type="button" className="text-link" disabled={lines.length >= Math.min(30, available.length) || lines.some((line) => !line.id)} onClick={() => setLines([...lines, { key: nextKey.current++, id: '', quantity: '1' }])}><Plus size={16} /> Add another medicine</button>
      <strong>Total: {money(total)}</strong>
    </div>
    <Field label="How much did the customer pay?"><select className="field" value={paymentChoice} onChange={(event) => setPayment(event.target.value)}>
      <option value="full">Paid in full</option><option value="part" disabled={total < 2}>Paid some</option><option value="none" disabled={!total}>Will pay later</option>
    </select></Field>
    {paymentChoice === 'part' && <Field label="Amount paid now (KSh)" type="number" min="0.01" max={(total - 1) / 100} step="0.01" value={paid} onChange={(event) => setPaid(event.target.value)} required />}
    {amountPaid > 0 && <MethodField />}
    {balance > 0 && <p className="rounded-lg bg-amber-50 p-3 text-amber-900">Customer owes: <strong>{money(balance)}</strong></p>}
    <CustomerField customers={customers} selected={customer} onChange={setCustomer} required={balance > 0} allowNew />
    {customer === 'new' && <ContactFields kind="Customer" />}
    <details className="space-y-2">
      <summary className="cursor-pointer font-medium text-slate-700">Add a receipt note (optional)</summary>
      <Field label="Receipt note" name="reference" maxLength={80} />
    </details>
  </Form>
}

export function LinkCustomerForm({ customers, saleId, done, close }) {
  const write = useRecordWrite()
  const [selected, setSelected] = useState('')
  if (!customers.length) return <div className="space-y-3">
    <p className="text-slate-600">Add the customer first, then open this sale again to link it.</p>
    <a href="#customers" className="text-link" onClick={close}>Go to Customers</a>
  </div>
  return <Form label="Link customer" done={done} save={() => write('link_sale_customer', { p_sale_id: saleId, p_customer_id: selected })}>
    <p className="text-slate-600">Link sale {saleNumber(saleId)} to the person who owes the balance.</p>
    <CustomerField customers={customers} selected={selected} onChange={setSelected} required />
  </Form>
}

export function PaymentForm({ sales, saleId, done, refresh }) {
  const write = useRecordWrite()
  const due = sales.filter((sale) => sale.balance > 0)
  const [selected, setSelected] = useState(String(saleId || ''))
  const sale = due.find((item) => String(item.id) === selected)
  if (!due.length) return <p className="text-slate-600">No customer payments are due.</p>
  return <Form label="Save payment" done={done} onError={refresh} save={(values) => write('record_payment', { p_sale_id: selected, p_amount: Number(values.get('amount')), p_method: values.get('method') })}>
    <Field label="Sale"><select className="field" required value={selected} onChange={(event) => setSelected(event.target.value)}>
      <option value="">Choose a sale that is not fully paid</option>
      {due.map((item) => <option key={item.id} value={item.id}>{item.customer?.name || 'No customer recorded'} · {saleNumber(item.id)} · {money(item.balance)} due</option>)}
    </select></Field>
    {sale && <p className="rounded-lg bg-blue-50 p-3 text-brand">Customer still owes: <strong>{money(sale.balance)}</strong></p>}
    <Field key={`${selected}:${sale?.balance}`} label="Amount received (KSh)" name="amount" type="number" min="0.01" max={sale ? sale.balance / 100 : undefined}
      defaultValue={sale ? sale.balance / 100 : undefined} step="0.01" disabled={!sale} required />
    <MethodField />
  </Form>
}
