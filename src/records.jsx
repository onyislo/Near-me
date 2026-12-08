import { useState } from 'react'
import { Box, Pencil, Plus, ReceiptText, Search, Wallet } from 'lucide-react'
import { cents, dateLabel, isLow, money, saleNumber } from './data'

export function PanelHead({ title, subtitle, children }) {
  return <div className="panel-head">
    <div><h2 className="text-base font-bold">{title}</h2>{subtitle && <p className="mt-0.5 text-sm text-slate-600">{subtitle}</p>}</div>
    {children}
  </div>
}

export function Empty({ icon: Icon, title, detail }) {
  return <div className="grid min-h-36 place-items-center px-4 py-6 text-center">
    <div>
      <span className="mx-auto mb-2.5 grid size-10 place-items-center rounded-xl bg-slate-100 text-slate-500"><Icon size={20} strokeWidth={1.7} /></span>
      <p className="font-semibold">{title}</p>{detail && <p className="mx-auto mt-1 max-w-xs text-sm text-slate-600">{detail}</p>}
    </div>
  </div>
}

const statusStyles = {
  Paid: 'bg-emerald-50 text-emerald-800',
  'Part-paid': 'bg-amber-50 text-amber-800',
  Unpaid: 'bg-slate-100 text-slate-700',
}

export function StatusBadge({ status }) {
  return <span className={`badge ${statusStyles[status]}`}>{status}</span>
}

export function SalesTable({ sales, onSale }) {
  return <div className="overflow-x-auto"><table className="records" aria-label="Sales records"><thead><tr>
    <th scope="col">Sale</th><th scope="col" className="hidden sm:table-cell">Date</th><th scope="col">Total</th><th scope="col">Status</th>
  </tr></thead><tbody>
    {sales.map((sale) => <tr key={sale.id}>
      <td><button type="button" className="text-link whitespace-nowrap" onClick={() => onSale(sale.id)}>{saleNumber(sale.id)}</button>
        {(sale.customer || sale.balance > 0) && <span className="mt-0.5 block break-words text-xs text-slate-700">{sale.customer?.name || 'No customer recorded'}</span>}
        {sale.reference && <span className="mt-0.5 block max-w-36 truncate text-xs text-slate-600" title={sale.reference}>{sale.reference}</span>}
        <span className="mt-0.5 block whitespace-nowrap text-xs text-slate-600 sm:hidden">{dateLabel(sale.created_at)}</span>
      </td><td className="hidden whitespace-nowrap text-slate-600 sm:table-cell">{dateLabel(sale.created_at)}</td>
      <td className="whitespace-nowrap font-medium tabular-nums">{money(cents(sale.total))}</td>
      <td><StatusBadge status={sale.status} />
        {sale.balance > 0 && <span className="mt-0.5 block whitespace-nowrap text-xs text-slate-600">{money(sale.balance)} owed</span>}
      </td>
    </tr>)}
  </tbody></table></div>
}

export function SearchList({ title, placeholder, rows, match, emptyTitle, emptyDetail, locked, icon, children }) {
  const [query, setQuery] = useState('')
  const filtered = rows.filter((row) => match(row, query.toLowerCase().trim()))
  return <section className="panel overflow-hidden">
    <PanelHead title={title}>
      <label className="relative w-full sm:w-64">
        <Search size={17} className="pointer-events-none absolute left-3 top-3 text-slate-500" />
        <input type="search" aria-label={placeholder} placeholder={placeholder} value={query} onChange={(event) => setQuery(event.target.value)} disabled={locked} className="field pl-9 disabled:bg-slate-50" />
      </label>
    </PanelHead>
    {filtered.length ? children(filtered) : <Empty icon={icon} title={rows.length ? 'No matching records' : emptyTitle} detail={!rows.length ? emptyDetail : undefined} />}
  </section>
}

export function Sales({ records, emptyTitle, onSale }) {
  const match = (sale, query) => [saleNumber(sale.id), sale.customer?.name, sale.reference, sale.status, ...sale.sale_items.map((item) => item.product_name)].some((value) => value?.toLowerCase().includes(query))
  return <SearchList title="Recorded sales" placeholder="Search sales or customer" rows={records?.sales ?? []} match={match} locked={!records} emptyTitle={records ? 'No sales recorded yet' : emptyTitle} icon={ReceiptText}>
    {(sales) => <SalesTable sales={sales} onSale={onSale} />}
  </SearchList>
}

export function Inventory({ records, emptyTitle, onProduct, onStock }) {
  const match = (product, query) => [product.name, product.sku].some((value) => value?.toLowerCase().includes(query))
  const showActions = Boolean(onStock || onProduct)
  return <SearchList title="Medicines in stock" placeholder="Search name or item code" rows={records?.products ?? []} match={match} locked={!records} emptyTitle={records ? 'No medicines added yet' : emptyTitle} icon={Box}>
    {(products) => <div className="overflow-x-auto"><table className="records" aria-label="Medicine stock"><thead><tr>
      <th scope="col">Medicine</th><th scope="col" className="hidden sm:table-cell">Selling price</th><th scope="col">Units left</th>{showActions && <th scope="col"><span className="sr-only">Actions</span></th>}
    </tr></thead><tbody>
      {products.map((product) => <tr key={product.id}>
        <td><p className="min-w-20 break-words font-semibold">{product.name}</p><p className="break-all text-xs text-slate-600">{product.sku}</p><p className="mt-0.5 text-xs text-slate-600 sm:hidden">{money(cents(product.price))} / unit</p></td>
        <td className="hidden whitespace-nowrap sm:table-cell">{money(cents(product.price))}</td>
        <td><span className={`badge ${isLow(product) ? 'bg-amber-50 text-amber-800' : 'bg-slate-100 text-slate-700'}`}>{product.stock}{isLow(product) ? ' · Low' : ''}</span></td>
        {showActions && <td><div className="flex flex-wrap items-center justify-end gap-1 sm:gap-2">
          {onStock && <button type="button" className="text-link min-h-9 whitespace-nowrap" aria-label={`Add stock for ${product.name}`} onClick={() => onStock(product.id)}><Plus size={15} aria-hidden="true" />Add stock</button>}
          {onProduct && <button type="button" className="text-link p-2" aria-label={`Edit ${product.name}`} onClick={() => onProduct(product)}><Pencil size={16} /></button>}
        </div></td>}
      </tr>)}
    </tbody></table></div>}
  </SearchList>
}

export function Payments({ records, emptyTitle, onSale }) {
  const due = records?.sales.filter((sale) => sale.balance > 0) ?? []
  return <>
    {due.length > 0 && <section className="panel overflow-hidden">
      <PanelHead title="Money customers owe" subtitle="Open a sale to record a payment or see what is still owed." />
      <ul className="divide-y divide-slate-100">{due.map((sale) => <li key={sale.id} className="flex items-center justify-between gap-3 px-4 py-3 sm:px-5">
        <div className="min-w-0">
          <button type="button" className="text-link break-words text-left" onClick={() => onSale(sale.id)}>{sale.customer?.name || saleNumber(sale.id)}</button>
          <p className="text-xs text-slate-600">{sale.customer ? saleNumber(sale.id) : 'No customer recorded'}</p>
        </div><span className="shrink-0 font-semibold tabular-nums">{money(sale.balance)} owed</span>
      </li>)}</ul>
    </section>}
    <section className="panel overflow-hidden">
      <PanelHead title="Payment history" subtitle="Every recorded payment, including installments." />
      {records?.payments.length ? <div className="overflow-x-auto"><table className="records" aria-label="Payment history"><thead><tr>
        <th scope="col">Sale</th><th scope="col" className="hidden sm:table-cell">Date</th><th scope="col">Method</th><th scope="col">Amount</th>
      </tr></thead><tbody>
        {records.payments.map((payment) => <tr key={payment.id}>
          <td><button type="button" className="text-link whitespace-nowrap" onClick={() => onSale(payment.sale_id)}>{saleNumber(payment.sale_id)}</button></td>
          <td className="hidden whitespace-nowrap text-slate-600 sm:table-cell">{dateLabel(payment.created_at)}</td>
          <td>{payment.method}</td><td className="whitespace-nowrap font-medium tabular-nums">{money(cents(payment.amount))}</td>
        </tr>)}
      </tbody></table></div> : <Empty icon={Wallet} title={records ? 'No payments recorded yet' : emptyTitle} />}
    </section>
  </>
}

export function Receipt({ sale, onPayment, onLinkCustomer }) {
  if (!sale) return <p>This sale is no longer available. Refresh the workspace and try again.</p>
  return <div className="space-y-4">
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0"><p className="break-words font-semibold">{sale.customer?.name || (sale.balance > 0 ? 'No customer recorded' : 'Walk-in sale')}</p>
        <p className="break-words text-slate-600">{dateLabel(sale.created_at)}{sale.reference && ` · ${sale.reference}`}</p>
      </div>
      <StatusBadge status={sale.status} />
    </div>
    <ul className="divide-y divide-slate-100">
      {sale.sale_items.map((item) => <li key={item.id} className="flex justify-between gap-3 py-2"><span className="min-w-0 break-words">{item.quantity} × {item.product_name}</span><span className="shrink-0">{money(item.quantity * cents(item.unit_price))}</span></li>)}
    </ul>
    <dl className="space-y-2 rounded-lg bg-slate-50 p-3">
      <div className="flex justify-between gap-3"><dt>Total</dt><dd className="font-semibold">{money(cents(sale.total))}</dd></div>
      <div className="flex justify-between gap-3"><dt>Amount paid</dt><dd className="font-semibold">{money(sale.paid)}</dd></div>
      <div className="flex justify-between gap-3 border-t border-slate-200 pt-2"><dt>Still owed</dt><dd className="font-semibold">{money(sale.balance)}</dd></div>
    </dl>
    {sale.entries.length > 0 && <div>
      <h3 className="font-bold">Payment history</h3>
      <ul className="divide-y divide-slate-100">{sale.entries.map((entry) => <li key={entry.id} className="flex justify-between gap-3 py-2">
        <span className="text-slate-600">{entry.method} · {dateLabel(entry.created_at)}</span><strong className="whitespace-nowrap">{money(cents(entry.amount))}</strong>
      </li>)}</ul>
    </div>}
    {sale.balance > 0 && (onPayment || (!sale.customer_id && onLinkCustomer)) && <div className="flex flex-wrap gap-2">
      {onPayment && <button type="button" className="primary" onClick={onPayment}>Record customer payment</button>}
      {!sale.customer_id && onLinkCustomer && <button type="button" className="secondary" onClick={onLinkCustomer}>Link customer</button>}
    </div>}
  </div>
}
