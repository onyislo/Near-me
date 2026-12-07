import { useEffect, useRef, useState } from 'react'
import { Plus, Trash2, X } from 'lucide-react'
import { cents, db, methods, money, result, saleNumber } from './data'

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

function Form({ save, done, label, disabled, onError, children }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function submit(event) {
    event.preventDefault()
    if (busy || disabled) return
    const values = new FormData(event.currentTarget)
    setBusy(true)
    setError('')
    try {
      await save(values)
      done?.()
    } catch (cause) {
      setError(cause.message)
      onError?.()
    } finally {
      setBusy(false)
    }
  }
  return <form onSubmit={submit}>
    <fieldset disabled={busy || disabled} className="min-w-0 space-y-4">
      {children}
      {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{error}</p>}
      <button type="submit" className="primary w-full sm:w-auto">{busy ? 'Please wait…' : label}</button>
    </fieldset>
  </form>
}

function Field({ label, children, ...props }) {
  return <label className="label"><span>{label}</span>{children || <input className="field" {...props} />}</label>
}

function MethodField() {
  return <Field label="Payment method"><select className="field" name="method">{methods.map((method) => <option key={method}>{method}</option>)}</select></Field>
}

export function SignInPage({ authReady }) {
  useEffect(() => {
    if (authReady) document.title = 'Staff sign-in | Near Me Pharmacy'
  }, [authReady])

  return <main className="grid min-h-dvh place-items-center bg-slate-50 px-4 py-8">
    <section className="panel w-full max-w-md space-y-5 p-6 sm:p-8">
      <div className="flex items-center gap-3">
        <img src="/mark.svg" alt="" width="44" height="44" className="size-11" />
        <p className="text-lg font-bold tracking-tight">Near Me Pharmacy</p>
      </div>
      {!authReady ? <p className="text-slate-600" role="status">Checking your session…</p> : <>
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Staff sign-in</h1>
          <p className="mt-1 text-slate-600">Sign in to open the pharmacy dashboard.</p>
        </div>
        {!db && <p role="alert" className="rounded-lg bg-blue-50 p-3 text-slate-700">Sign-in is unavailable until the Supabase project URL and publishable key are configured.</p>}
        <Form label="Sign in" disabled={!db} save={(values) => result(db.auth.signInWithPassword({ email: values.get('email').trim(), password: values.get('password') }))}>
          <Field label="Email" name="email" type="email" autoComplete="username" defaultValue="admin@nearme.co.ke" required />
          <Field label="Password" name="password" type="password" autoComplete="current-password" required />
        </Form>
      </>}
    </section>
  </main>
}

export function ProductForm({ product, done }) {
  async function save(values) {
    const name = values.get('name').trim()
    const sku = values.get('sku').trim() || null
    const price = Number(values.get('price'))
    const stock = Number(values.get('stock'))
    const reorder = Number(values.get('reorder'))
    if (product) {
      return result(db.rpc('update_product', { p_product_id: product.id, p_name: name, p_sku: sku, p_price: price, p_reorder_level: reorder, p_stock_change: stock }))
    }
    return result(db.from('products').insert({ name, sku, price, stock, reorder_level: reorder }))
  }
  return <Form label={product ? 'Save changes' : 'Add product'} save={save} done={done}>
    <Field label="Product name" name="name" maxLength={100} defaultValue={product?.name} required />
    <Field label="SKU (optional)" name="sku" maxLength={40} defaultValue={product?.sku || ''} />
    <Field label="Unit price (KSh)" name="price" type="number" min="0" max="99999999.99" step="0.01" defaultValue={product?.price} required />
    <div className="grid grid-cols-2 gap-3">
      <Field label={product ? 'Stock change' : 'Opening stock'} name="stock" type="number" min={product ? -product.stock : 0} max="10000000" defaultValue="0" required />
      <Field label="Reorder level" name="reorder" type="number" min="0" max="10000000" defaultValue={product?.reorder_level ?? 5} required />
    </div>
    {product && <p className="text-xs text-slate-600">Currently {product.stock} in stock. Enter a positive amount to add stock or a negative amount to remove it.</p>}
  </Form>
}

export function SaleForm({ products, done, addProduct, close, refresh }) {
  const [lines, setLines] = useState([{ key: 1, id: '', quantity: '1' }])
  const nextKey = useRef(2)
  const [payment, setPayment] = useState('full')
  const available = products.filter((product) => product.stock > 0)
  const total = lines.reduce((sum, line) => sum + cents(available.find((product) => product.id === line.id)?.price ?? 0) * Number(line.quantity), 0)
  const changeLine = (key, values) => setLines((previous) => previous.map((line) => line.key === key ? { ...line, ...values } : line))

  async function save(values) {
    const items = lines.map((line) => ({ product_id: line.id, quantity: Number(line.quantity), unit_price: available.find((product) => product.id === line.id)?.price }))
    const paid = payment === 'full' ? total / 100 : payment === 'part' ? Number(values.get('paid')) : 0
    return result(db.rpc('create_sale', { p_items: items, p_reference: values.get('reference').trim(), p_paid: paid, p_method: values.get('method') }))
  }

  if (!available.length) return <div className="space-y-3">
    <p className="text-slate-600">Add a product with stock or restock an existing product before recording a sale.</p>
    {products.length ? <a href="#inventory" className="text-link" onClick={close}>Open inventory</a> : <button type="button" className="primary" onClick={addProduct}>Add a product</button>}
  </div>

  return <Form label="Save sale" done={done} save={save} onError={refresh}>
    <Field label="Reference (optional)" name="reference" maxLength={80} placeholder="Order or receipt reference" />
    {lines.map((line, index) => <div key={line.key} className="grid grid-cols-[minmax(0,1fr)_4.25rem_auto] items-end gap-2">
      <Field label={`Product ${index + 1}`}>
        <select className="field" value={line.id} onChange={(event) => changeLine(line.key, { id: event.target.value })} required>
          <option value="">Choose product</option>
          {available.map((product) => <option key={product.id} value={product.id}>{product.name}{product.sku ? ` · ${product.sku}` : ''} ({product.stock} in stock)</option>)}
        </select>
      </Field>
      <Field label="Qty" type="number" min="1" max={Math.min(10000, available.find((product) => product.id === line.id)?.stock ?? 10000)} value={line.quantity} onChange={(event) => changeLine(line.key, { quantity: event.target.value })} required />
      <button type="button" className="grid size-10 place-items-center rounded-lg text-slate-600 hover:bg-slate-100" disabled={lines.length === 1} aria-label={`Remove product ${index + 1}`} onClick={() => setLines(lines.filter((item) => item.key !== line.key))}><Trash2 size={17} /></button>
    </div>)}
    <div className="flex items-center justify-between gap-3 rounded-lg bg-slate-50 px-3 py-2">
      <button type="button" className="text-link" disabled={lines.length >= 30} onClick={() => setLines([...lines, { key: nextKey.current++, id: '', quantity: '1' }])}><Plus size={16} /> Add line</button>
      <strong>Total: {money(total)}</strong>
    </div>
    <Field label="Payment status"><select className="field" value={payment} onChange={(event) => setPayment(event.target.value)}>
      <option value="full">Paid in full</option><option value="part">Part payment</option><option value="none">Unpaid</option>
    </select></Field>
    {payment === 'part' && <Field label="Amount received (KSh)" name="paid" type="number" min="0.01" max={(total - 1) / 100} step="0.01" required />}
    {payment !== 'none' && total > 0 && <MethodField />}
  </Form>
}

export function PaymentForm({ sales, saleId, done, refresh }) {
  const due = sales.filter((sale) => sale.balance > 0)
  const [selected, setSelected] = useState(String(saleId || ''))
  const sale = due.find((item) => String(item.id) === selected)
  if (!due.length) return <p className="text-slate-600">There are no sales with an outstanding balance.</p>
  return <Form label="Save payment" done={done} onError={refresh} save={(values) => result(db.rpc('record_payment', { p_sale_id: selected, p_amount: Number(values.get('amount')), p_method: values.get('method') }))}>
    <Field label="Sale"><select className="field" required value={selected} onChange={(event) => setSelected(event.target.value)}>
      <option value="">Choose an outstanding sale</option>
      {due.map((item) => <option key={item.id} value={item.id}>{saleNumber(item.id)} · {money(item.balance)} due</option>)}
    </select></Field>
    {sale && <p className="rounded-lg bg-blue-50 p-3 text-brand">Remaining balance: <strong>{money(sale.balance)}</strong></p>}
    <Field label="Amount received (KSh)" name="amount" type="number" min="0.01" max={sale ? sale.balance / 100 : undefined} step="0.01" required />
    <MethodField />
  </Form>
}
