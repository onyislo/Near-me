import { useState } from 'react'
import { Box, Pencil, Plus, ReceiptText, Search, Wallet } from 'lucide-react'
import { buyingPriceLabel, cents, customerRecordLabel, dateLabel, isLow, isOpeningRecord, marginLabel, money, saleNumber } from './data'
import { DeleteRecordButton } from './forms'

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
      <td className="font-medium tabular-nums">{money(cents(sale.total))}
        <span className={`block text-xs ${sale.margin < 0 ? 'text-red-800' : 'text-slate-600'}`}>{marginLabel(sale.margin)}</span>
      </td>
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
  return <SearchList title="Recorded sales" placeholder="Search sales or customer" rows={records?.sales.filter((sale) => !isOpeningRecord(sale)) ?? []} match={match} locked={!records} emptyTitle={records ? 'No sales recorded yet' : emptyTitle} icon={ReceiptText}>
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
        <td><p className="min-w-20 break-words font-semibold">{product.name}</p><p className="break-all text-xs text-slate-600">{product.sku}</p>
          <p className="mt-0.5 text-xs text-slate-600 sm:hidden">{money(cents(product.price))} / unit selling price</p>
          <p className="mt-0.5 text-xs text-slate-600">Avg. buying cost: {buyingPriceLabel(product.buying_price)}{product.buying_price != null && ' / unit'}</p>
        </td>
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
  const [search, setSearch] = useState('')
  const [query, setQuery] = useState('')
  const due = records?.sales.filter((sale) => sale.balance > 0) ?? []
  const salesById = new Map(records?.sales.map((sale) => [sale.id, sale]))
  const history = records?.payments ?? []
  const matches = (...values) => values.some((value) => value?.toLowerCase().includes(query))
  const matchesSale = (sale) => sale && matches(sale.customer?.name, sale.customer?.phone, customerRecordLabel(sale), sale.reference)
  const visibleDue = query ? due.filter((sale) => matchesSale(sale) || sale.entries?.some((entry) => matches(entry.method))) : due
  const visiblePayments = query ? history.filter((payment) => matches(payment.method, saleNumber(payment.sale_id)) || matchesSale(salesById.get(payment.sale_id))) : history
  return <>
    <form role="search" aria-label="Search payments and balances" className="panel flex flex-wrap items-center gap-2 px-4 py-3 sm:px-5" onSubmit={(event) => {
      event.preventDefault()
      setQuery(search.trim().toLowerCase())
    }}>
      <input type="search" aria-label="Search by customer, receipt, or payment method" placeholder="Customer, receipt, or method" className="field min-h-11 min-w-0 flex-1 disabled:bg-slate-50"
        value={search} disabled={!records} onChange={(event) => {
          setSearch(event.target.value)
          if (!event.target.value.trim()) setQuery('')
        }} />
      <button type="submit" className="primary" disabled={!records}><Search size={16} aria-hidden="true" />Search</button>
      {query && <button type="button" className="secondary" onClick={() => { setSearch(''); setQuery('') }}>Clear</button>}
    </form>
    {due.length > 0 && <section className="panel overflow-hidden">
      <PanelHead title="Money customers owe" subtitle="Open a sale or opening balance to record a payment." />
      {visibleDue.length ? <ul className="divide-y divide-slate-100">{visibleDue.map((sale) => <li key={sale.id} className="flex items-center justify-between gap-3 px-4 py-3 sm:px-5">
        <div className="min-w-0">
          <button type="button" className="text-link break-words text-left" onClick={() => onSale(sale.id)}>{sale.customer?.name || customerRecordLabel(sale)}</button>
          <p className="text-xs text-slate-600">{sale.customer ? customerRecordLabel(sale) : 'No customer recorded'}</p>
        </div><span className="shrink-0 font-semibold tabular-nums">{money(sale.balance)} owed</span>
      </li>)}</ul> : <p role="status" className="px-4 py-4 text-slate-600 sm:px-5">No matching balances.</p>}
    </section>}
    <section className="panel overflow-hidden">
      <PanelHead title="Payment history" subtitle="Every recorded payment, including installments." />
      {visiblePayments.length ? <div className="overflow-x-auto"><table className="records" aria-label="Payment history"><thead><tr>
        <th scope="col">Sale or balance</th><th scope="col" className="hidden sm:table-cell">Date</th><th scope="col">Method</th><th scope="col">Amount</th>
      </tr></thead><tbody>
        {visiblePayments.map((payment) => {
          const sale = salesById.get(payment.sale_id)
          return <tr key={payment.id}>
            <td><button type="button" className="text-link text-left" onClick={() => onSale(payment.sale_id)}>{sale ? customerRecordLabel(sale) : saleNumber(payment.sale_id)}</button>
              {sale?.customer && <p className="break-words text-xs text-slate-600">{sale.customer.name}</p>}
            </td>
            <td className="hidden whitespace-nowrap text-slate-600 sm:table-cell">{dateLabel(payment.created_at)}</td>
            <td>{payment.method}</td><td className="whitespace-nowrap font-medium tabular-nums">{money(cents(payment.amount))}</td>
          </tr>
        })}
      </tbody></table></div> : <Empty icon={Wallet} title={!records ? emptyTitle : history.length ? 'No matching payments' : 'No payments recorded yet'} />}
    </section>
  </>
}

export function Receipt({ sale, onPayment, onLinkCustomer }) {
  if (!sale) return <p>This sale is no longer available. Refresh the workspace and try again.</p>
  const opening = isOpeningRecord(sale)
  const historyOnly = opening && cents(sale.total) === 0
  const items = sale.opening_medicines ?? sale.sale_items
  return <div className="space-y-4">
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0"><p className="break-words font-semibold">{sale.customer?.name || (sale.balance > 0 ? 'No customer recorded' : 'Walk-in sale')}</p>
        <p className="break-words text-slate-600">{opening && 'Recorded '}{dateLabel(sale.created_at)}{sale.reference && ` · ${sale.reference}`}</p>
      </div>
      {!historyOnly && <StatusBadge status={sale.status} />}
    </div>
    {items.length > 0 && <ul className="divide-y divide-slate-100">
      {items.map((item, index) => <li key={item.id ?? index} className="flex justify-between gap-3 py-2"><span className="min-w-0 break-words">{item.quantity} × {item.product_name ?? item.name}</span>
        {!opening && <span className="shrink-0">{money(item.quantity * cents(item.unit_price))}</span>}
      </li>)}
    </ul>}
    {!historyOnly && <dl className="space-y-2 rounded-lg bg-slate-50 p-3">
      <div className="flex justify-between gap-3"><dt>{opening ? 'Opening debt' : 'Total'}</dt><dd className="font-semibold">{money(cents(sale.total))}</dd></div>
      <div className="flex justify-between gap-3"><dt>Amount paid</dt><dd className="font-semibold">{money(sale.paid)}</dd></div>
      <div className="flex justify-between gap-3 border-t border-slate-200 pt-2"><dt>Still owed</dt><dd className="font-semibold">{money(sale.balance)}</dd></div>
    </dl>}
    {!opening && <p className={`text-sm font-semibold ${sale.margin < 0 ? 'text-red-800' : 'text-slate-600'}`}>{marginLabel(sale.margin)}</p>}
    {sale.entries.length > 0 && <div>
      <h3 className="font-bold">Payment history</h3>
      <ul className="divide-y divide-slate-100">{sale.entries.map((entry) => <li key={entry.id} className="flex justify-between gap-3 py-2">
        <span className="text-slate-600">{entry.method} · {dateLabel(entry.created_at)}</span>
        <div className="text-right"><strong className="block whitespace-nowrap">{money(cents(entry.amount))}</strong>
          <DeleteRecordButton kind="payment" id={entry.id} name={`${money(cents(entry.amount))} · ${customerRecordLabel(sale)}`} />
        </div>
      </li>)}</ul>
    </div>}
    <div className="flex flex-wrap items-center gap-2">
      {sale.balance > 0 && onPayment && <button type="button" className="primary" onClick={onPayment}>Record customer payment</button>}
      {sale.balance > 0 && !sale.customer_id && onLinkCustomer && <button type="button" className="secondary" onClick={onLinkCustomer}>Link customer</button>}
      <DeleteRecordButton kind={opening ? 'opening_balance' : 'sale'} id={sale.id} name={opening ? sale.customer?.name ?? customerRecordLabel(sale) : saleNumber(sale.id)} />
    </div>
  </div>
}
